import { chatWithTools } from './llm.js';
import { collectRepoData, computeChecks, parseRepoUrl, readRepoFile } from './githubRepo.js';
import { Resume } from '../models/Resume.model.js';
import { GithubAudit } from '../models/GithubAudit.model.js';

/**
 * Agent mode: the model decides which tools to call, one step at a time.
 *
 *   user task ──▶ LLM ──tool_calls──▶ run each tool ──results──▶ LLM ──▶ ... ──▶ final answer
 *
 * The loop stops when the model answers without calling a tool, or after MAX_STEPS rounds
 * (then it is asked to answer with what it has). Every step is reported through onEvent,
 * so the UI can show what the agent is doing while it works.
 */

export const MAX_STEPS = 8;
const MAX_FILE_READS = 6;
const MAX_TOOL_RESULT_CHARS = 5000;
// Every round resends the whole conversation, so results from earlier rounds are shortened
// to keep each request small (free AI plans allow only a few thousand tokens per minute).
const OLD_RESULT_CHARS = 1200;
const KEEP_FULL_ROUNDS = 1;

const repoParam = {
  repo: { type: 'string', description: 'GitHub repository as owner/name or a github.com URL' },
};

/** Tool definitions in the OpenAI "tools" format (also used by Groq). */
export const AGENT_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'get_repo_overview',
      description:
        'Fetch a public GitHub repository: description, stars, languages, file count, top-level folders, README excerpt and recent commit messages. Call this first for any repository question.',
      parameters: { type: 'object', properties: repoParam, required: ['repo'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_quality_checks',
      description:
        'Run 21 rule-based checks on a repository (documentation, testing, activity, structure, security) and return the score and the checks that failed.',
      parameters: { type: 'object', properties: repoParam, required: ['repo'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_files',
      description: 'List file paths in a repository, optionally only under a folder such as "src/".',
      parameters: {
        type: 'object',
        properties: { ...repoParam, path_prefix: { type: 'string', description: 'Folder prefix, e.g. "src/routes/"' } },
        required: ['repo'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: `Read the source of one file in a repository (first ${MAX_TOOL_RESULT_CHARS} characters, with line numbers). At most ${MAX_FILE_READS} reads per task.`,
      parameters: {
        type: 'object',
        properties: { ...repoParam, path: { type: 'string', description: 'File path from list_files, e.g. "src/app.js"' } },
        required: ['repo', 'path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_my_resume_review',
      description: "Get the user's most recent resume review from AIDevHub: score, target role, skills, missing keywords, skill gaps and tips.",
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_my_audits',
      description: "List the user's most recent repository audits in AIDevHub with their scores.",
      parameters: { type: 'object', properties: {} },
    },
  },
];

const SYSTEM_PROMPT = `You are the AIDevHub agent, a senior software engineer helping a student developer.
Solve the user's task by calling tools; do not guess what a repository contains.
- For repository questions, start with get_repo_overview, use run_quality_checks for an objective baseline, and read the most relevant files before judging code.
- Only state facts that came from tool results. Name the file (and line numbers when you have them) for every code claim.
- If a tool returns an error, adjust (for example fix the path) or explain the limitation.
- When you have enough information, stop calling tools and answer in concise Markdown with clear headings or a numbered list.
You can make at most ${MAX_STEPS} rounds of tool calls.`;

const truncate = (text, max = MAX_TOOL_RESULT_CHARS) =>
  text.length > max ? `${text.slice(0, max)}\n… [truncated, ${text.length - max} more characters]` : text;

const withLineNumbers = (text) =>
  text
    .split('\n')
    .map((line, i) => `${String(i + 1).padStart(4)}  ${line}`)
    .join('\n');

/**
 * Creates the tools for one agent run. Repository data is fetched once per run and reused,
 * which keeps GitHub API usage low when the agent calls several tools on the same repo.
 */
export function createToolbox({ userId }) {
  const repoCache = new Map();
  let fileReads = 0;

  const repoData = async (repo) => {
    const { owner, repo: name } = parseRepoUrl(repo);
    const key = `${owner}/${name}`.toLowerCase();
    if (!repoCache.has(key)) repoCache.set(key, collectRepoData(`${owner}/${name}`));
    return repoCache.get(key);
  };

  const tools = {
    async get_repo_overview({ repo }) {
      const d = await repoData(repo);
      const blobs = d.files.filter((f) => f.type === 'blob');
      const topLevel = [...new Set(d.files.map((f) => f.path.split('/')[0]))].slice(0, 40);
      const result = {
        repository: d.meta.full_name,
        description: d.meta.description || '',
        stars: d.meta.stargazers_count,
        default_branch: d.meta.default_branch,
        last_push: d.meta.pushed_at,
        languages: d.languageBreakdown,
        file_count: blobs.length,
        top_level_entries: topLevel,
        commits_sampled: d.commits.length,
        recent_commit_messages: d.commits.slice(0, 8).map((c) => c.commit?.message?.split('\n')[0]),
        readme_excerpt: (d.readme || '(no README)').slice(0, 800),
      };
      const main = d.languageBreakdown[0];
      return { result, summary: `${d.meta.full_name}: ${blobs.length} files${main ? `, ${main.name} ${main.percent}%` : ''}, ${d.commits.length} commits sampled` };
    },

    async run_quality_checks({ repo }) {
      const d = await repoData(repo);
      const c = computeChecks(d);
      const failed = c.checks.filter((x) => !x.passed);
      return {
        result: { score: c.qualityScore, metrics: c.metrics, failed_checks: failed, stats: c.stats },
        summary: `Score ${c.qualityScore}/100, ${failed.length} of ${c.checks.length} checks failed`,
      };
    },

    async list_files({ repo, path_prefix: prefix = '' }) {
      const d = await repoData(repo);
      const paths = d.files.filter((f) => f.type === 'blob' && f.path.startsWith(prefix)).map((f) => f.path);
      return {
        result: { total: paths.length, files: paths.slice(0, 120), truncated: paths.length > 120 },
        summary: `${paths.length} files${prefix ? ` under ${prefix}` : ''}`,
      };
    },

    async read_file({ repo, path }) {
      if (fileReads >= MAX_FILE_READS) {
        throw new Error(`File read limit reached (${MAX_FILE_READS} per task). Answer with what you have.`);
      }
      fileReads += 1;
      path = String(path || '').replace(/^\/+/, '');
      const content = await readRepoFile(repo, path);
      if (content == null) throw new Error(`File not found: ${path}. Use list_files to see valid paths.`);
      const lines = content.split('\n').length;
      return { result: truncate(withLineNumbers(content)), summary: `${path} (${lines} lines)` };
    },

    async get_my_resume_review() {
      const r = await Resume.findOne({ user: userId }).sort('-createdAt').lean();
      if (!r) return { result: { found: false, note: 'The user has not reviewed a resume yet.' }, summary: 'No resume review yet' };
      return {
        result: {
          found: true,
          file: r.fileName,
          target_role: r.targetRole || 'general software engineering internship',
          reviewed_at: r.createdAt,
          overall_score: r.overallScore,
          breakdown: r.breakdown,
          skills: r.detectedSkills,
          keywords_missing: r.atsScore?.keywordsMissing,
          skill_gaps: r.skillGaps?.map(({ skill, priority, demand }) => ({ skill, priority, why: demand })),
          tips: r.tips?.map(({ type, text }) => ({ type, text })),
        },
        summary: `${r.fileName}: ${r.overallScore}/100 for ${r.targetRole || 'general review'}`,
      };
    },

    async list_my_audits() {
      const audits = await GithubAudit.find({ user: userId }).sort('-createdAt').limit(5).select('repoName qualityScore metrics createdAt').lean();
      return {
        result: audits.map((a) => ({ repo: a.repoName, score: a.qualityScore, metrics: a.metrics, audited_at: a.createdAt })),
        summary: `${audits.length} recent audit${audits.length === 1 ? '' : 's'}`,
      };
    },
  };

  return {
    names: Object.keys(tools),
    async run(name, args) {
      if (!tools[name]) throw new Error(`Unknown tool "${name}". Available: ${Object.keys(tools).join(', ')}.`);
      return tools[name](args || {});
    },
  };
}

/** Shortens tool results from rounds before the last KEEP_FULL_ROUNDS (the model has already read them). */
function compactOldResults(messages, round) {
  for (const m of messages) {
    if (m.role === 'tool' && m.round <= round - 1 - KEEP_FULL_ROUNDS && m.content.length > OLD_RESULT_CHARS && !m.compacted) {
      m.content = `${m.content.slice(0, OLD_RESULT_CHARS)}\n… [shortened: you already read this result in an earlier step]`;
      m.compacted = true;
    }
  }
}

/** The provider only accepts its own fields, so drop the bookkeeping ones before sending. */
const forProvider = (messages) => messages.map(({ round, compacted, ...m }) => m);

const parseArgs = (raw) => {
  if (raw == null || raw === '') return {};
  if (typeof raw === 'object') return raw;
  return JSON.parse(raw);
};

/**
 * Runs the agent loop. `complete` and `toolbox` are injectable for tests.
 * Returns { answer, steps, status } where status is 'done', 'stopped' or 'limit'.
 */
export async function runAgent({ task, userId, onEvent = () => {}, signal, complete = chatWithTools, toolbox = createToolbox({ userId }), maxSteps = MAX_STEPS }) {
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: task },
  ];
  const steps = [];
  const onWait = (seconds) => onEvent({ type: 'waiting', seconds });
  const ask = async (tools) => {
    try {
      return await complete({ messages: forProvider(messages), tools, signal, onWait });
    } catch (error) {
      error.steps = steps; // keep what was done so far, so a failed run still shows its steps
      throw error;
    }
  };

  for (let round = 1; round <= maxSteps; round += 1) {
    if (signal?.aborted) return { answer: '', steps, status: 'stopped' };
    onEvent({ type: 'thinking', round });
    compactOldResults(messages, round);

    const message = await ask(AGENT_TOOLS);
    messages.push(message);

    if (!message.tool_calls) {
      onEvent({ type: 'answer', content: message.content });
      return { answer: message.content, steps, status: 'done' };
    }

    for (const call of message.tool_calls) {
      const name = call.function?.name;
      let args;
      let output;
      const step = { id: call.id, round, name, args: {}, ok: true, summary: '' };

      try {
        args = parseArgs(call.function?.arguments);
      } catch {
        args = null;
      }
      step.args = args || {};
      onEvent({ type: 'tool_call', id: call.id, name, args: step.args });

      try {
        if (!args) throw new Error('Tool arguments were not valid JSON.');
        const { result, summary } = await toolbox.run(name, args);
        step.summary = summary;
        output = typeof result === 'string' ? result : truncate(JSON.stringify(result));
      } catch (error) {
        step.ok = false;
        step.summary = error.message;
        output = JSON.stringify({ error: error.message });
      }

      steps.push(step);
      onEvent({ type: 'tool_result', id: call.id, name, ok: step.ok, summary: step.summary });
      messages.push({ role: 'tool', tool_call_id: call.id, content: output, round });
    }
  }

  // Out of rounds: ask for an answer with what has been gathered, without tools.
  onEvent({ type: 'thinking', round: maxSteps + 1 });
  messages.push({ role: 'user', content: 'You have used all tool calls. Answer the task now using only the information gathered so far.' });
  compactOldResults(messages, maxSteps + 1);
  const final = await ask(undefined);
  onEvent({ type: 'answer', content: final.content });
  return { answer: final.content, steps, status: 'limit' };
}

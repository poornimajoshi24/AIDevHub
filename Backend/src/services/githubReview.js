import { chatCompletionJSON, isLLMConfigured } from './llm.js';

/**
 * Asks the LLM to review the repository's README, file layout and a few real source files.
 * The model only sees what we send, so every suggestion must name one of those files.
 */

const SYSTEM_PROMPT = `You are a senior software engineer reviewing a student's GitHub repository before a job interview.
You are given the README, the file list, the results of automated checks and the full text of several source files.
Base every point on the code you were given; do not invent files, functions or problems.
Respond with JSON only:
{
  "summary": "3-4 sentences: what the project does and its overall engineering quality",
  "strengths": ["specific strengths visible in the code"],
  "suggestions": [
    {
      "title": "short title",
      "severity": "High|Medium|Low",
      "file": "path of one of the provided files",
      "description": "what is wrong or could be better, and why it matters",
      "codeSnippet": "a short corrected example (optional, may be empty)"
    }
  ],
  "fileNotes": {"path/of/provided/file": "one-line note about that file"}
}
Give 3-6 suggestions ordered by importance. High = bugs, security or data-loss risks.`;

export function buildReviewMessages(data, checks) {
  const fileList = data.files
    .filter((f) => f.type === 'blob')
    .map((f) => f.path)
    .filter((p) => !/(^|\/)(node_modules|dist|build)\//.test(p))
    .slice(0, 300)
    .join('\n');

  const failed = checks.checks.filter((c) => !c.passed).map((c) => `- ${c.label}${c.detail ? ` (${c.detail})` : ''}`).join('\n') || 'none';

  let budget = 24000;
  const sources = data.fetchedFiles
    .map((f) => {
      const content = f.content.slice(0, Math.min(8000, budget));
      budget -= content.length;
      return content ? `--- ${f.path} ---\n${content}` : '';
    })
    .filter(Boolean)
    .join('\n\n');

  return [
    { role: 'system', content: SYSTEM_PROMPT },
    {
      role: 'user',
      content: [
        `Repository: ${data.owner}/${data.repo}${data.meta.description ? ` (${data.meta.description})` : ''}`,
        `Languages: ${data.languageBreakdown.map((l) => `${l.name} ${l.percent}%`).join(', ') || 'unknown'}`,
        `Failed automated checks:\n${failed}`,
        `README (truncated):\n"""\n${(data.readme || '(no README)').slice(0, 4000)}\n"""`,
        `Files (truncated):\n${fileList}`,
        `Source files:\n${sources || '(no source files could be selected)'}`,
      ].join('\n\n'),
    },
  ];
}

export function normalizeReview(raw, allowedFiles) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const allowed = new Set(allowedFiles);
  const severity = (s) => ['High', 'Medium', 'Low'].find((x) => x.toLowerCase() === String(s || '').toLowerCase()) || 'Medium';
  const order = { High: 0, Medium: 1, Low: 2 };

  const suggestions = (Array.isArray(r.suggestions) ? r.suggestions : [])
    .map((s) => ({
      title: String(s?.title || '').trim().slice(0, 120),
      severity: severity(s?.severity),
      file: allowed.has(s?.file) ? s.file : '',
      description: String(s?.description || '').trim().slice(0, 1200),
      codeSnippet: String(s?.codeSnippet || '').trim().slice(0, 1500),
    }))
    .filter((s) => s.title && s.description)
    .sort((a, b) => order[a.severity] - order[b.severity])
    .slice(0, 8);

  const fileNotes = {};
  if (r.fileNotes && typeof r.fileNotes === 'object') {
    for (const [path, note] of Object.entries(r.fileNotes)) {
      if (allowed.has(path)) fileNotes[path] = String(note).slice(0, 300);
    }
  }

  return {
    summary: String(r.summary || '').trim().slice(0, 1200),
    strengths: (Array.isArray(r.strengths) ? r.strengths : []).map((x) => String(x).trim()).filter(Boolean).slice(0, 6),
    suggestions,
    fileNotes,
  };
}

/** Returns null when no LLM is configured, so audits still work with checks only. */
export async function reviewRepository(data, checks, complete = chatCompletionJSON) {
  if (complete === chatCompletionJSON && !isLLMConfigured()) return null;
  const raw = await complete({ messages: buildReviewMessages(data, checks), temperature: 0.2, maxTokens: 5000 });
  return normalizeReview(raw, data.fetchedFiles.map((f) => f.path));
}

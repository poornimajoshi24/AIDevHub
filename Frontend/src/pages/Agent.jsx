import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import clsx from 'clsx';
import {
  Check,
  X,
  Loader2,
  Square,
  Play,
  Trash2,
  FolderGit2,
  ListChecks,
  FolderTree,
  FileCode,
  FileText,
  History,
  Wrench,
} from 'lucide-react';
import { openAgentSocket } from '../services/chatSocket';
import { agentAPI } from '../services/agentAPI';
import { Markdown } from '../components/Markdown';
import { Alert, Button, PageHeader, Spinner, Tag, timeAgo } from '../components/ui';

const EXAMPLES = [
  'Audit poornimajoshi24/AIDevHub and tell me the 3 biggest problems, with file names.',
  'Does poornimajoshi24/Code-Execution-Visualizer-react.js have tests? Which file should be tested next and why?',
  'Compare my latest resume review with my repository audits. What should I build or fix next?',
];

const TOOL_ICONS = {
  get_repo_overview: FolderGit2,
  run_quality_checks: ListChecks,
  list_files: FolderTree,
  read_file: FileCode,
  get_my_resume_review: FileText,
  list_my_audits: History,
};

/** A short sentence for each step: present tense while it runs, past tense when it worked. */
function describeStep({ name, args = {}, state }) {
  const repo = args.repo || 'the repository';
  const folder = args.path_prefix ? `/${args.path_prefix.replace(/^\/|\/$/g, '')}` : '';
  const phrases = {
    get_repo_overview: [`Fetching ${repo}`, `Fetched ${repo}`, `Could not fetch ${repo}`],
    run_quality_checks: [`Running quality checks on ${repo}`, `Ran 21 quality checks on ${repo}`, `Could not run checks on ${repo}`],
    list_files: [`Listing files in ${repo}${folder}`, `Listed files in ${repo}${folder}`, `Could not list files in ${repo}${folder}`],
    read_file: [`Reading ${args.path || 'a file'}`, `Read ${args.path || 'a file'}`, `Could not read ${args.path || 'a file'}`],
    get_my_resume_review: ['Opening your latest resume review', 'Opened your latest resume review', 'Could not open your resume review'],
    list_my_audits: ['Looking up your recent audits', 'Looked up your recent audits', 'Could not look up your audits'],
  }[name] || [`Calling ${name}`, `Called ${name}`, `${name} failed`];
  return phrases[state === 'running' ? 0 : state === 'ok' ? 1 : 2];
}

const callSignature = (name, args = {}) =>
  `${name}(${Object.entries(args)
    .map(([k, v]) => `${k}: ${JSON.stringify(v)}`)
    .join(', ')})`;

const STATUS_TAG = {
  done: { tone: 'good', label: 'Done' },
  limit: { tone: 'warn', label: 'Step limit' },
  stopped: { tone: 'neutral', label: 'Stopped' },
  error: { tone: 'fail', label: 'Failed' },
  running: { tone: 'neutral', label: 'Running' },
};

const savedToView = (run) => ({
  id: run._id,
  task: run.task,
  status: run.status,
  steps: (run.steps || []).map((s, i) => ({ ...s, id: `${i}`, state: s.ok ? 'ok' : 'fail' })),
  thinking: false,
  answer: run.answer,
  error: run.error,
  durationMs: run.durationMs,
  createdAt: run.createdAt,
});

export default function Agent() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [task, setTask] = useState('');
  const [connection, setConnection] = useState('connecting'); // connecting | ready | offline
  const [aiConfigured, setAIConfigured] = useState(true);
  const [run, setRun] = useState(null);
  const [loadingRun, setLoadingRun] = useState(false);
  const [error, setError] = useState('');
  const [past, setPast] = useState(null);
  const [tools, setTools] = useState([]);
  const agent = useRef(null);
  const liveRunId = useRef(null);

  const loadPast = useCallback(() => {
    agentAPI.runs().then(setPast).catch(() => setPast([]));
  }, []);

  const onEvent = useCallback(
    (event) => {
      switch (event.type) {
        case 'started':
          liveRunId.current = event.runId;
          setRun({ id: event.runId, task: event.task, status: 'running', steps: [], thinking: true, answer: '' });
          break;
        case 'thinking':
          setRun((r) => r && { ...r, thinking: true, waiting: null });
          break;
        case 'waiting':
          setRun((r) => r && { ...r, thinking: true, waiting: event.seconds });
          break;
        case 'tool_call':
          setRun((r) => r && { ...r, thinking: false, waiting: null, steps: [...r.steps, { id: event.id, name: event.name, args: event.args, state: 'running' }] });
          break;
        case 'tool_result':
          setRun(
            (r) =>
              r && {
                ...r,
                steps: r.steps.map((s) => (s.id === event.id ? { ...s, state: event.ok ? 'ok' : 'fail', summary: event.summary } : s)),
              }
          );
          break;
        case 'answer':
          setRun((r) => r && { ...r, thinking: false, waiting: null, answer: event.content });
          break;
        case 'error':
          setError(event.message);
          // An error before the run started (e.g. hourly limit) means there is no run to show.
          setRun((r) => (!r ? r : event.runId ? { ...r, thinking: false } : r.id ? r : null));
          break;
        case 'finished':
          setRun((r) => r && { ...r, thinking: false, waiting: null, status: event.status, durationMs: event.durationMs });
          loadPast();
          if (event.runId) navigate(`/agent/${event.runId}`, { replace: true });
          break;
        default:
      }
    },
    [loadPast, navigate]
  );

  useEffect(() => {
    agent.current = openAgentSocket({
      onReady: (status) => {
        setConnection('ready');
        setAIConfigured(status.aiConfigured !== false);
      },
      onEvent,
      onError: setError,
      onDisconnect: () => setConnection('offline'),
    });
    loadPast();
    agentAPI
      .tools()
      .then((d) => setTools(d?.tools || []))
      .catch(() => {});
    return () => agent.current?.close();
  }, [onEvent, loadPast]);

  // Open a saved run from the URL (unless it is the run that is streaming right now).
  useEffect(() => {
    if (!id) return;
    if (id === liveRunId.current) return;
    setLoadingRun(true);
    setError('');
    agentAPI
      .get(id)
      .then((r) => setRun(savedToView(r)))
      .catch((e) => setError(e.message))
      .finally(() => setLoadingRun(false));
  }, [id]);

  const running = run?.status === 'running';

  const start = (text) => {
    const value = text.trim();
    if (!value || running || connection !== 'ready') return;
    setError('');
    setTask(value);
    liveRunId.current = null;
    if (id) navigate('/agent');
    setRun({ id: null, task: value, status: 'running', steps: [], thinking: true, answer: '' });
    agent.current.run(value);
  };

  const remove = async (runId) => {
    try {
      await agentAPI.remove(runId);
      setPast((p) => p.filter((r) => r._id !== runId));
      if (run?.id === runId) {
        setRun(null);
        navigate('/agent');
      }
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <div>
      <PageHeader
        title="Agent"
        description="Give it a task about a repository or your own results. It decides which tools to use, one step at a time, and shows each step as it works."
      />

      {!aiConfigured && (
        <div className="mb-6">
          <Alert tone="warn">The agent needs an AI provider. Set LLM_API_KEY on the server to use it.</Alert>
        </div>
      )}

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              start(task);
            }}
          >
            <label htmlFor="task" className="text-sm font-medium">
              Task
            </label>
            <div className="mt-1.5 rounded-md border border-line focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/20">
              <textarea
                id="task"
                rows={3}
                value={task}
                onChange={(e) => setTask(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    start(task);
                  }
                }}
                maxLength={1000}
                placeholder="For example: Audit owner/repo and tell me the 3 biggest problems."
                className="block w-full resize-y bg-transparent px-3 py-2.5 text-sm leading-relaxed focus:outline-none"
              />
              <div className="flex items-center justify-between gap-3 border-t border-line px-3 py-2">
                <span className="text-xs text-muted">
                  {connection === 'connecting' ? 'Connecting' : connection === 'offline' ? 'Disconnected. Refresh to reconnect.' : 'Ctrl + Enter to run'}
                </span>
                {running ? (
                  <Button type="button" variant="secondary" size="sm" onClick={() => agent.current.stop()}>
                    <Square className="h-3.5 w-3.5" aria-hidden /> Stop
                  </Button>
                ) : (
                  <Button type="submit" size="sm" disabled={!task.trim() || connection !== 'ready' || !aiConfigured}>
                    <Play className="h-3.5 w-3.5" aria-hidden /> Run agent
                  </Button>
                )}
              </div>
            </div>
          </form>

          {!run && !loadingRun && (
            <div className="mt-6">
              <p className="text-sm text-muted">Try one of these:</p>
              <div className="mt-2 flex flex-col gap-2">
                {EXAMPLES.map((example) => (
                  <button
                    key={example}
                    type="button"
                    onClick={() => start(example)}
                    disabled={connection !== 'ready' || !aiConfigured}
                    className="rounded-md border border-line px-3 py-2.5 text-left text-sm text-muted hover:border-accent hover:text-ink disabled:opacity-60"
                  >
                    {example}
                  </button>
                ))}
              </div>
            </div>
          )}

          {error && (
            <div className="mt-6">
              <Alert>{error}</Alert>
            </div>
          )}

          {loadingRun && (
            <div className="mt-8">
              <Spinner label="Loading run" />
            </div>
          )}

          {run && !loadingRun && <RunView run={run} />}
        </div>

        <aside className="flex flex-col gap-8">
          <section>
            <h2 className="text-sm font-semibold">Past runs</h2>
            {past === null ? (
              <div className="mt-3">
                <Spinner label="Loading" />
              </div>
            ) : past.length === 0 ? (
              <p className="mt-2 text-sm text-muted">Runs you start are saved here.</p>
            ) : (
              <ul className="mt-2 divide-y divide-line">
                {past.map((r) => (
                  <li key={r._id} className="group flex items-start gap-2 py-2.5">
                    <Link
                      to={`/agent/${r._id}`}
                      className={clsx('min-w-0 flex-1 text-sm hover:text-accent', run?.id === r._id && 'font-medium text-accent')}
                    >
                      <span className="line-clamp-2">{r.task}</span>
                      <span className="mt-0.5 block text-xs text-muted">
                        {STATUS_TAG[r.status]?.label || r.status}, {r.stepCount} {r.stepCount === 1 ? 'step' : 'steps'}, {timeAgo(r.createdAt)}
                      </span>
                    </Link>
                    <button
                      type="button"
                      onClick={() => remove(r._id)}
                      className="rounded p-1 text-muted opacity-60 hover:bg-fail-soft hover:text-fail group-hover:opacity-100"
                      aria-label={`Delete run: ${r.task}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {tools.length > 0 && (
            <section>
              <h2 className="flex items-center gap-1.5 text-sm font-semibold">
                <Wrench className="h-3.5 w-3.5" aria-hidden /> Tools it can use
              </h2>
              <ul className="mt-2 flex flex-col gap-2.5">
                {tools.map((t) => {
                  const Icon = TOOL_ICONS[t.name] || Wrench;
                  return (
                    <li key={t.name} className="flex gap-2 text-xs text-muted">
                      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink" aria-hidden />
                      <span>
                        <code className="text-ink">{t.name}</code>: {t.description.split('. ')[0].replace(/\.$/, '')}.
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}

function RunView({ run }) {
  const tag = STATUS_TAG[run.status] || STATUS_TAG.running;
  const toolCount = run.steps.length;

  return (
    <article className="mt-8" aria-live="polite">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Steps</h2>
        <div className="flex items-center gap-2 text-xs text-muted">
          {run.status !== 'running' && run.durationMs != null && (
            <span>
              {toolCount} tool {toolCount === 1 ? 'call' : 'calls'} in {Math.max(1, Math.round(run.durationMs / 1000))} s
            </span>
          )}
          <Tag tone={tag.tone}>{tag.label}</Tag>
        </div>
      </div>
      <p className="mt-1 text-sm text-muted">{run.task}</p>

      <ol className="mt-5 border-l border-line">
        {run.steps.map((step, i) => {
          const Icon = TOOL_ICONS[step.name] || Wrench;
          return (
            <li key={step.id || i} className="relative pb-5 pl-6 last:pb-2">
              <span
                className={clsx(
                  'absolute -left-[9px] top-0.5 flex h-[18px] w-[18px] items-center justify-center rounded-full border bg-paper',
                  step.state === 'ok' && 'border-accent text-accent',
                  step.state === 'fail' && 'border-fail text-fail',
                  step.state === 'running' && 'border-line text-muted'
                )}
                aria-hidden
              >
                {step.state === 'running' ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : step.state === 'ok' ? (
                  <Check className="h-3 w-3" strokeWidth={3} />
                ) : (
                  <X className="h-3 w-3" strokeWidth={3} />
                )}
              </span>
              <div className="flex items-start gap-2">
                <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden />
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    <span className="sr-only">Step {i + 1}: </span>
                    {describeStep(step)}
                  </p>
                  {step.summary && <p className={clsx('mt-0.5 text-sm', step.state === 'fail' ? 'text-fail' : 'text-muted')}>{step.summary}</p>}
                  <code className="mt-1 block truncate text-xs text-muted/80" title={callSignature(step.name, step.args)}>
                    {callSignature(step.name, step.args)}
                  </code>
                </div>
              </div>
            </li>
          );
        })}
        {run.thinking && (
          <li className="relative pl-6 pb-2">
            <span className="absolute -left-[9px] top-0.5 flex h-[18px] w-[18px] items-center justify-center rounded-full border border-line bg-paper text-muted" aria-hidden>
              <Loader2 className="h-3 w-3 animate-spin" />
            </span>
            <p className="text-sm text-muted">
              {run.waiting
                ? `Waiting ${run.waiting} s: the AI provider allows only a few requests per minute on the free plan`
                : run.steps.length
                  ? 'Deciding what to do next'
                  : 'Planning the first step'}
            </p>
          </li>
        )}
        {!run.thinking && run.steps.length === 0 && run.status !== 'running' && (
          <li className="pl-6 pb-2 text-sm text-muted">Answered without calling any tools.</li>
        )}
      </ol>

      {run.answer && (
        <section className="mt-6 rounded-md border border-line p-5">
          <h2 className="mb-3 text-lg font-semibold">Answer</h2>
          <Markdown>{run.answer}</Markdown>
        </section>
      )}
      {run.status === 'stopped' && !run.answer && <p className="mt-4 text-sm text-muted">You stopped this run before it answered.</p>}
      {run.status === 'error' && run.error && (
        <div className="mt-4">
          <Alert>{run.error}</Alert>
        </div>
      )}
    </article>
  );
}

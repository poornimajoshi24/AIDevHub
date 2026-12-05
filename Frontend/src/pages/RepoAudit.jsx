import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ExternalLink, Star, GitFork, Trash2 } from 'lucide-react';
import { githubAPI } from '../services/githubAPI';
import { useAuth } from '../hooks/useAuth';
import { Alert, Button, Input, PageHeader, Spinner, Tag, timeAgo } from '../components/ui';
import { Checklist, ScoreBars, ScoreHeading, SectionTitle, toneFor } from '../components/report';
import { Markdown } from '../components/Markdown';

export default function RepoAudit() {
  const { id } = useParams();
  return id ? <AuditReport id={id} /> : <AuditStart />;
}

function AuditStart() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [history, setHistory] = useState(null);

  useEffect(() => {
    githubAPI.list({ limit: 20 }).then((r) => setHistory(r.items)).catch(() => setHistory([]));
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    if (!url.trim()) {
      setError('Paste a repository link, for example https://github.com/you/project.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const audit = await githubAPI.audit(url);
      navigate(`/github/${audit.id}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title="Repository audit" description="See your repository the way an interviewer will: what is solid, what is missing, and what to fix first." />

      <form onSubmit={submit} className="flex flex-col gap-3 sm:flex-row">
        <label htmlFor="repo" className="sr-only">
          GitHub repository
        </label>
        <Input
          id="repo"
          placeholder={user?.githubUsername ? `https://github.com/${user.githubUsername}/project` : 'https://github.com/owner/repository'}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          className="sm:flex-1"
        />
        <Button type="submit" loading={busy}>
          {busy ? 'Auditing' : 'Audit repository'}
        </Button>
      </form>
      <p className="mt-2 text-xs text-muted">Public repositories only. Large repositories can take up to a minute.</p>
      {error && (
        <div className="mt-4">
          <Alert>{error}</Alert>
        </div>
      )}

      <section className="mt-14">
        <SectionTitle>Past audits</SectionTitle>
        {history === null ? (
          <Spinner label="Loading" />
        ) : history.length === 0 ? (
          <p className="text-sm text-muted">Your audits will appear here.</p>
        ) : (
          <ul className="divide-y divide-line border-y border-line">
            {history.map((a) => (
              <li key={a.id}>
                <Link to={`/github/${a.id}`} className="flex items-center justify-between gap-4 py-3 hover:bg-surface sm:px-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{a.repoName}</p>
                    <p className="text-xs text-muted">
                      {a.language || 'Unknown language'}, {timeAgo(a.createdAt)}
                    </p>
                  </div>
                  <Tag tone={toneFor(a.qualityScore)}>{a.qualityScore}</Tag>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

const CATEGORIES = [
  ['documentation', 'Documentation'],
  ['testing', 'Testing'],
  ['security', 'Security'],
  ['structure', 'Structure'],
  ['activity', 'Activity'],
];

const SEVERITY_TONE = { High: 'fail', Medium: 'warn', Low: 'neutral' };

function AuditReport({ id }) {
  const navigate = useNavigate();
  const [a, setA] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    githubAPI.get(id).then(setA).catch((err) => setError(err.message));
  }, [id]);

  const remove = async () => {
    if (!window.confirm('Delete this audit?')) return;
    await githubAPI.remove(id);
    navigate('/github');
  };

  if (error) return <Alert>{error}</Alert>;
  if (!a) return <Spinner label="Loading audit" />;

  const failed = a.checks.filter((c) => !c.passed).length;
  const maxCommits = Math.max(1, ...a.contributions.map((d) => d.count));

  return (
    <>
      <div className="mb-6 flex items-center justify-between">
        <Link to="/github" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
          <ArrowLeft className="h-4 w-4" aria-hidden /> All audits
        </Link>
        <Button variant="danger" size="sm" onClick={remove}>
          <Trash2 className="h-4 w-4" aria-hidden /> Delete
        </Button>
      </div>

      <header className="border-b border-line pb-8">
        <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
          <a href={a.repoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-ink hover:underline">
            {a.repoName} <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          </a>
          <span className="inline-flex items-center gap-1">
            <Star className="h-3.5 w-3.5" aria-hidden /> {a.stars}
          </span>
          <span className="inline-flex items-center gap-1">
            <GitFork className="h-3.5 w-3.5" aria-hidden /> {a.forks}
          </span>
          {a.license && <span>{a.license}</span>}
          {a.lastPushedAt && <span>Last pushed {timeAgo(a.lastPushedAt)}</span>}
        </div>
        <ScoreHeading score={a.qualityScore} label="Repository score" verdict={`${a.checks.length - failed} of ${a.checks.length} checks passed`}>
          {a.description && <p className="mt-2 text-sm">{a.description}</p>}
        </ScoreHeading>
        <div className="mt-8">
          <ScoreBars items={CATEGORIES.map(([key, label]) => ({ label, value: a.metrics?.[key] ?? 0 }))} />
        </div>
      </header>

      {a.aiReviewed ? (
        <>
          {a.summary && (
            <section className="border-b border-line py-8">
              <SectionTitle>Reviewer summary</SectionTitle>
              <p className="max-w-prose">{a.summary}</p>
              {a.strengths?.length > 0 && (
                <>
                  <h3 className="mt-5 text-sm font-semibold">Strengths</h3>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                    {a.strengths.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          )}

          {a.aiSuggestions?.length > 0 && (
            <section className="border-b border-line py-8">
              <SectionTitle aside={`${a.aiSuggestions.length} ${a.aiSuggestions.length === 1 ? 'suggestion' : 'suggestions'}`}>Code review</SectionTitle>
              <ol className="flex flex-col gap-6">
                {a.aiSuggestions.map((s, i) => (
                  <li key={i} className="flex gap-3">
                    <div className="w-16 shrink-0 pt-0.5">
                      <Tag tone={SEVERITY_TONE[s.severity]}>{s.severity}</Tag>
                    </div>
                    <div className="min-w-0 max-w-prose">
                      <p className="font-medium">{s.title}</p>
                      {s.file && <p className="font-mono text-xs text-muted">{s.file}</p>}
                      <div className="mt-1 text-sm">
                        <Markdown>{s.description}</Markdown>
                      </div>
                      {s.codeSnippet && (
                        <div className="mt-2">
                          <Markdown>{'```\n' + s.codeSnippet + '\n```'}</Markdown>
                        </div>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </>
      ) : (
        <section className="border-b border-line py-8">
          {a.aiError ? (
            <Alert tone="warn">
              The AI code review failed this time, so this report has the checks only. Run the audit again to retry.
            </Alert>
          ) : (
            <Alert tone="info">
              This audit ran without an AI code review because no AI provider is configured on the server. All checks below are complete.
            </Alert>
          )}
        </section>
      )}

      <section className="grid gap-10 border-b border-line py-8 md:grid-cols-[1.4fr_1fr]">
        <div>
          <SectionTitle aside={`${failed} to fix`}>Checks</SectionTitle>
          {CATEGORIES.map(([key, label]) => (
            <div key={key} className="mb-5">
              <h3 className="mb-1 text-sm font-semibold text-muted">{label}</h3>
              <Checklist checks={a.checks.filter((c) => c.category === key)} />
            </div>
          ))}
        </div>

        <div className="flex flex-col gap-10">
          {a.languages?.length > 0 && (
            <div>
              <SectionTitle>Languages</SectionTitle>
              <ul className="flex flex-col gap-1.5 text-sm">
                {a.languages.map((l) => (
                  <li key={l.name} className="flex justify-between">
                    <span>{l.name}</span>
                    <span className="tabular-nums text-muted">{l.percent}%</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <SectionTitle aside={`last ${a.stats?.commitsSampled ?? 0} commits`}>Commits by weekday</SectionTitle>
            <div className="flex h-28 items-end gap-2" role="img" aria-label="Commits per weekday">
              {a.contributions.map((d) => (
                <div key={d.day} className="flex flex-1 flex-col items-center gap-1">
                  <span className="text-xs tabular-nums text-muted">{d.count}</span>
                  <div className="w-full rounded-sm bg-accent" style={{ height: `${(d.count / maxCommits) * 72 + 2}px` }} />
                  <span className="text-xs text-muted">{d.day}</span>
                </div>
              ))}
            </div>
          </div>

          <div>
            <SectionTitle>Files reviewed</SectionTitle>
            {a.fileTree?.length ? (
              <ul className="flex flex-col gap-2.5">
                {a.fileTree.map((f) => (
                  <li key={f.name}>
                    <p className="font-mono text-xs">
                      <span className="break-all">{f.name}</span>{' '}
                      <span className="whitespace-nowrap text-muted">({f.lines} lines)</span>
                    </p>
                    {f.note && <p className="text-sm text-muted">{f.note}</p>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">No source files were selected for review.</p>
            )}
            <p className="mt-3 text-xs text-muted">
              {a.fileCount} files in the repository, {a.stats?.codeFiles ?? 0} source files, {a.stats?.testFiles ?? 0} test files.
              {a.treeTruncated && ' The file list was too large to read completely.'}
            </p>
          </div>
        </div>
      </section>

      <p className="py-6 text-xs text-muted">
        Audited {timeAgo(a.createdAt)}
        {a.model && `; code review by ${a.model}`}. Scores come from the checks above; the AI review does not change them.
      </p>
    </>
  );
}

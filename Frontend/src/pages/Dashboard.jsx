import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { resumeAPI } from '../services/resumeAPI';
import { githubAPI } from '../services/githubAPI';
import { Spinner, Tag, timeAgo } from '../components/ui';
import { toneFor } from '../components/report';

export default function Dashboard() {
  const { user } = useAuth();
  const [data, setData] = useState(null);

  useEffect(() => {
    Promise.all([resumeAPI.list({ limit: 5 }), githubAPI.list({ limit: 5 })])
      .then(([resumes, audits]) => setData({ resumes, audits }))
      .catch(() => setData({ resumes: { items: [] }, audits: { items: [] } }));
  }, []);

  const firstName = user?.name?.split(' ')[0];
  const latestResume = data?.resumes.items[0];
  const latestAudit = data?.audits.items[0];

  return (
    <>
      <header className="mb-10 border-b border-line pb-6">
        <h1 className="text-2xl font-semibold">Hi {firstName}</h1>
        <p className="mt-1 text-muted">
          {data && !latestResume && !latestAudit
            ? 'Start with a resume review or a repository audit. Each takes under a minute.'
            : 'Here is where your resume and repositories stand.'}
        </p>
      </header>

      {!data ? (
        <Spinner label="Loading" />
      ) : (
        <div className="grid gap-12 md:grid-cols-2">
          <Summary
            title="Resume"
            latest={
              latestResume && {
                to: `/resume/${latestResume.id}`,
                score: latestResume.overallScore,
                name: latestResume.fileName,
                meta: `${latestResume.targetRole || 'General review'}, ${timeAgo(latestResume.createdAt)}`,
                next: latestResume.tips?.find((t) => t.type === 'critical')?.text || latestResume.tips?.[0]?.text,
              }
            }
            items={data.resumes.items.slice(1).map((r) => ({ to: `/resume/${r.id}`, label: r.fileName, score: r.overallScore, date: r.createdAt }))}
            empty="You have not reviewed a resume yet."
            action={{ to: '/resume', label: latestResume ? 'Review another version' : 'Review your resume' }}
          />
          <Summary
            title="Repositories"
            latest={
              latestAudit && {
                to: `/github/${latestAudit.id}`,
                score: latestAudit.qualityScore,
                name: latestAudit.repoName,
                meta: timeAgo(latestAudit.createdAt),
                next:
                  latestAudit.aiSuggestions?.[0]?.title ||
                  (latestAudit.checks?.find((c) => !c.passed) && `Fix: ${latestAudit.checks.find((c) => !c.passed).label}`),
              }
            }
            items={data.audits.items.slice(1).map((a) => ({ to: `/github/${a.id}`, label: a.repoName, score: a.qualityScore, date: a.createdAt }))}
            empty="You have not audited a repository yet."
            action={{ to: '/github', label: latestAudit ? 'Audit another repository' : 'Audit a repository' }}
          />
        </div>
      )}
    </>
  );
}

function Summary({ title, latest, items, empty, action }) {
  return (
    <section>
      <h2 className="mb-4 text-lg font-semibold">{title}</h2>
      {latest ? (
        <Link to={latest.to} className="block rounded-md border border-line p-5 hover:border-accent">
          <div className="flex items-baseline justify-between gap-4">
            <p className="truncate font-medium">{latest.name}</p>
            <span className="text-2xl font-semibold tabular-nums">{latest.score}</span>
          </div>
          <p className="text-xs text-muted">{latest.meta}</p>
          {latest.next && (
            <p className="mt-4 border-t border-line pt-3 text-sm">
              <span className="text-muted">Next step: </span>
              {latest.next}
            </p>
          )}
        </Link>
      ) : (
        <p className="text-sm text-muted">{empty}</p>
      )}

      {items.length > 0 && (
        <ul className="mt-4 divide-y divide-line text-sm">
          {items.map((i) => (
            <li key={i.to}>
              <Link to={i.to} className="flex justify-between gap-4 py-2 hover:text-accent">
                <span className="truncate">{i.label}</span>
                <Tag tone={toneFor(i.score)}>{i.score}</Tag>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <Link to={action.to} className="mt-4 inline-block text-sm font-medium text-accent hover:underline">
        {action.label}
      </Link>
    </section>
  );
}

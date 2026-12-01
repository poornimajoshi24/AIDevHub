import React from 'react';
import clsx from 'clsx';
import { Check, X } from 'lucide-react';

export const toneFor = (score) => (score >= 75 ? 'good' : score >= 50 ? 'warn' : 'fail');

const toneText = { good: 'text-accent', warn: 'text-warn', fail: 'text-fail' };
const toneBar = { good: 'bg-accent', warn: 'bg-warn', fail: 'bg-fail' };

/** The headline of every report: one big number and what it means. */
export function ScoreHeading({ score, label, verdict, children }) {
  const tone = toneFor(score);
  return (
    <div className="flex flex-wrap items-start gap-x-8 gap-y-4">
      <div className="flex items-baseline gap-1">
        <span className={clsx('text-4xl font-semibold tabular-nums', toneText[tone])}>{score}</span>
        <span className="text-lg text-muted">/100</span>
      </div>
      <div className="min-w-0 flex-1 pt-1">
        <p className="font-medium">{label}</p>
        {verdict && <p className="text-sm text-muted">{verdict}</p>}
        {children}
      </div>
    </div>
  );
}

/** Horizontal bars, one per scored category. */
export function ScoreBars({ items }) {
  return (
    <dl className="grid gap-3 sm:grid-cols-2">
      {items.map(({ label, value, hint }) => {
        const tone = toneFor(value);
        return (
          <div key={label}>
            <div className="flex justify-between text-sm">
              <dt title={hint}>{label}</dt>
              <dd className={clsx('tabular-nums font-medium', toneText[tone])}>{value}</dd>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-surface" aria-hidden>
              <div className={clsx('h-1.5 rounded-full', toneBar[tone])} style={{ width: `${Math.max(2, value)}%` }} />
            </div>
          </div>
        );
      })}
    </dl>
  );
}

/** Pass/fail checklist: the core of the repository report. */
export function Checklist({ checks }) {
  return (
    <ul className="divide-y divide-line">
      {checks.map((c) => (
        <li key={c.label} className="flex items-start gap-3 py-2.5">
          <span
            className={clsx(
              'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full',
              c.passed ? 'bg-accent-soft text-accent' : 'bg-fail-soft text-fail'
            )}
            aria-label={c.passed ? 'Passed' : 'Failed'}
          >
            {c.passed ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : <X className="h-3.5 w-3.5" strokeWidth={3} />}
          </span>
          <div className="min-w-0 text-sm">
            <p className={c.passed ? 'text-ink' : 'font-medium text-ink'}>{c.label}</p>
            {c.detail && <p className="break-words text-xs text-muted">{c.detail}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function SectionTitle({ children, aside }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-4">
      <h2 className="text-lg font-semibold">{children}</h2>
      {aside && <span className="text-sm text-muted">{aside}</span>}
    </div>
  );
}

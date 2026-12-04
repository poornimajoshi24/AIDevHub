import React from 'react';
import clsx from 'clsx';
import { Loader2, AlertCircle } from 'lucide-react';

export function Button({ variant = 'primary', size = 'md', loading = false, className, children, ...props }) {
  return (
    <button
      className={clsx(
        'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60',
        size === 'sm' ? 'h-8 px-3 text-sm' : 'h-10 px-4 text-sm',
        variant === 'primary' && 'bg-accent text-white hover:bg-accent-hover',
        variant === 'secondary' && 'border border-line bg-paper text-ink hover:bg-surface',
        variant === 'ghost' && 'text-muted hover:bg-surface hover:text-ink',
        variant === 'danger' && 'text-fail hover:bg-fail-soft',
        variant === 'danger-outline' && 'border border-fail/40 bg-paper text-fail hover:bg-fail-soft',
        variant === 'danger-solid' && 'bg-fail text-white hover:bg-fail/90',
        className
      )}
      disabled={loading || props.disabled}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

export function Field({ label, hint, htmlFor, children }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium text-ink">
        {label}
      </label>
      {children}
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
}

const inputClass =
  'w-full rounded border border-line bg-paper px-3 text-sm text-ink placeholder:text-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20';

export const Input = React.forwardRef(function Input({ className, ...props }, ref) {
  return <input ref={ref} className={clsx(inputClass, 'h-10', className)} {...props} />;
});

export function Textarea({ className, ...props }) {
  return <textarea className={clsx(inputClass, 'py-2 leading-relaxed', className)} {...props} />;
}

export function Panel({ className, children, ...props }) {
  return (
    <section className={clsx('rounded-md border border-line bg-paper', className)} {...props}>
      {children}
    </section>
  );
}

export function PageHeader({ title, description, action }) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4 border-b border-line pb-6">
      <div className="max-w-prose">
        <h1 className="text-2xl font-semibold">{title}</h1>
        {description && <p className="mt-1 text-muted">{description}</p>}
      </div>
      {action}
    </header>
  );
}

export function Alert({ tone = 'fail', children }) {
  return (
    <div
      role="alert"
      className={clsx(
        'flex items-start gap-2 rounded border px-3 py-2.5 text-sm',
        tone === 'fail' && 'border-fail/30 bg-fail-soft text-fail',
        tone === 'warn' && 'border-warn/30 bg-warn-soft text-warn',
        tone === 'info' && 'border-line bg-surface text-ink'
      )}
    >
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div>{children}</div>
    </div>
  );
}

export function Spinner({ label }) {
  return (
    <div className="flex items-center gap-2 text-sm text-muted" role="status">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
      {label}
    </div>
  );
}

export function Tag({ tone = 'neutral', children }) {
  return (
    <span
      className={clsx(
        'inline-flex items-center rounded px-2 py-0.5 text-xs font-medium',
        tone === 'neutral' && 'bg-surface text-ink',
        tone === 'good' && 'bg-accent-soft text-accent',
        tone === 'warn' && 'bg-warn-soft text-warn',
        tone === 'fail' && 'bg-fail-soft text-fail'
      )}
    >
      {children}
    </span>
  );
}

export const timeAgo = (iso) => {
  if (!iso) return '';
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  if (diff < 86400 * 30) return `${Math.floor(diff / 86400)} days ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

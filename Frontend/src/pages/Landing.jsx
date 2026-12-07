import React from 'react';
import { Link } from 'react-router-dom';
import { Checklist, ScoreBars } from '../components/report';

const exampleChecks = [
  { label: 'README has setup / installation steps', passed: true },
  { label: 'Contains test files', passed: false, detail: '0 test files' },
  { label: 'No .env files committed', passed: false, detail: 'backend/.env' },
  { label: 'Descriptive commit messages', passed: false, detail: '9 of 14 say "update"' },
  { label: 'Has a .gitignore', passed: true },
];

const tools = [
  {
    title: 'Resume review',
    body: 'Upload a PDF or DOCX and name the role you are applying for. You get the skills a recruiter will see, the keywords you are missing, and specific lines to rewrite.',
  },
  {
    title: 'Repository audit',
    body: 'Paste a public GitHub link. AIDevHub reads the code through the GitHub API, runs 21 checks on documentation, tests, history, structure and security, and reviews your main source files.',
  },
  {
    title: 'Assistant',
    body: 'Ask about a bug, a design decision or an interview question. The assistant knows your latest resume and repository results.',
  },
  {
    title: 'Agent',
    body: 'Give it a task such as "find the 3 biggest problems in this repo". It fetches the repository, runs the checks and reads the files it needs on its own, and shows every step.',
  },
];

export default function Landing() {
  return (
    <div className="mx-auto max-w-5xl px-5">
      <section className="grid items-center gap-12 py-16 md:grid-cols-[1.1fr_1fr] md:py-24">
        <div>
          <h1 className="text-3xl font-semibold md:text-4xl">Find out what an interviewer will notice first.</h1>
          <p className="mt-5 max-w-prose text-lg text-muted">
            Upload your resume or paste a GitHub repository. AIDevHub reviews it the way a hiring engineer would and tells you exactly what
            to fix before you apply.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/signup" className="rounded bg-accent px-5 py-2.5 text-sm font-medium text-white hover:bg-accent-hover">
              Create a free account
            </Link>
            <Link to="/login" className="rounded border border-line px-5 py-2.5 text-sm font-medium hover:bg-surface">
              Log in
            </Link>
          </div>
        </div>

        <figure className="rounded-md border border-line bg-paper p-5 shadow-[0_1px_0_#DFE4DE,0_12px_32px_-16px_rgba(24,32,27,0.25)]">
          <figcaption className="mb-4 flex items-baseline justify-between text-sm">
            <span className="font-medium">student/expense-tracker</span>
            <span className="text-muted">Example report</span>
          </figcaption>
          <div className="mb-5 flex items-baseline gap-1">
            <span className="text-3xl font-semibold text-warn tabular-nums">58</span>
            <span className="text-muted">/100</span>
          </div>
          <ScoreBars
            items={[
              { label: 'Documentation', value: 80 },
              { label: 'Testing', value: 0 },
              { label: 'Security', value: 45 },
              { label: 'Structure', value: 86 },
            ]}
          />
          <div className="mt-5 border-t border-line pt-2">
            <Checklist checks={exampleChecks} />
          </div>
        </figure>
      </section>

      <section className="grid gap-10 border-t border-line py-14 sm:grid-cols-2 lg:grid-cols-4">
        {tools.map((t) => (
          <div key={t.title}>
            <h2 className="text-lg font-semibold">{t.title}</h2>
            <p className="mt-2 text-muted">{t.body}</p>
          </div>
        ))}
      </section>

      <section className="border-t border-line py-14">
        <h2 className="text-lg font-semibold">How the scores are calculated</h2>
        <p className="mt-2 max-w-prose text-muted">
          Repository scores come from fixed checks you can see one by one, not from an AI guess. Resume scores combine automatic checks
          (contact details, sections, length, measurable results) with a language model&rsquo;s review of keywords and impact. The AI
          only comments on files and text it was actually given.
        </p>
      </section>
    </div>
  );
}

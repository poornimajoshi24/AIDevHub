import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import clsx from 'clsx';
import { ArrowLeft, Upload, Trash2 } from 'lucide-react';
import { resumeAPI } from '../services/resumeAPI';
import { Alert, Button, Field, Input, PageHeader, Panel, Spinner, Tag, Textarea, timeAgo } from '../components/ui';
import { Checklist, ScoreBars, ScoreHeading, SectionTitle, toneFor } from '../components/report';

export default function ResumeReview() {
  const { id } = useParams();
  return id ? <ResumeReport id={id} /> : <ResumeUpload />;
}

function ResumeUpload() {
  const navigate = useNavigate();
  const fileInput = useRef(null);
  const [file, setFile] = useState(null);
  const [targetRole, setTargetRole] = useState('');
  const [jobDescription, setJobDescription] = useState('');
  const [showJD, setShowJD] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [history, setHistory] = useState(null);

  useEffect(() => {
    resumeAPI.list({ limit: 20 }).then((r) => setHistory(r.items)).catch(() => setHistory([]));
  }, []);

  const pickFile = (f) => {
    setError('');
    if (!f) return;
    if (!/\.(pdf|docx|txt)$/i.test(f.name)) {
      setError('Choose a PDF, DOCX or TXT file.');
      return;
    }
    if (f.size > 5 * 1024 * 1024) {
      setError('That file is larger than 5 MB.');
      return;
    }
    setFile(f);
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!file) {
      setError('Choose your resume file first.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await resumeAPI.analyze(file, { targetRole, jobDescription: showJD ? jobDescription : '' });
      navigate(`/resume/${result.id}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title="Resume review" description="Get the feedback a recruiter would give, specific to the role you want." />

      <form onSubmit={submit} className="flex flex-col gap-5">
        <div
          className={clsx(
            'flex flex-col items-center justify-center gap-2 rounded-md border border-dashed px-6 py-10 text-center',
            file ? 'border-accent bg-accent-soft/40' : 'border-line bg-surface'
          )}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            pickFile(e.dataTransfer.files?.[0]);
          }}
        >
          <Upload className="h-5 w-5 text-muted" aria-hidden />
          {file ? (
            <p className="text-sm">
              <span className="font-medium">{file.name}</span> <span className="text-muted">({Math.round(file.size / 1024)} KB)</span>
            </p>
          ) : (
            <p className="text-sm text-muted">Drop your resume here, or</p>
          )}
          <Button type="button" variant="secondary" size="sm" onClick={() => fileInput.current?.click()}>
            {file ? 'Choose a different file' : 'Choose file'}
          </Button>
          <p className="text-xs text-muted">PDF, DOCX or TXT, up to 5 MB. The file is read once and not stored.</p>
          <input
            ref={fileInput}
            type="file"
            accept=".pdf,.docx,.txt"
            className="sr-only"
            onChange={(e) => pickFile(e.target.files?.[0])}
            aria-label="Resume file"
          />
        </div>

        <Field label="Role you are applying for" htmlFor="role" hint="Leave empty for a general software engineering internship review.">
          <Input id="role" placeholder="e.g. Frontend Developer Intern" value={targetRole} onChange={(e) => setTargetRole(e.target.value)} maxLength={120} />
        </Field>

        {showJD ? (
          <Field label="Job description" htmlFor="jd" hint="Paste the posting to check your resume against its exact requirements.">
            <Textarea id="jd" rows={7} value={jobDescription} onChange={(e) => setJobDescription(e.target.value)} maxLength={6000} />
          </Field>
        ) : (
          <button type="button" onClick={() => setShowJD(true)} className="self-start text-sm font-medium text-accent hover:underline">
            Add a job description
          </button>
        )}

        {error && <Alert>{error}</Alert>}

        <div className="flex items-center gap-4">
          <Button type="submit" loading={busy}>
            {busy ? 'Reviewing' : 'Review resume'}
          </Button>
          {busy && <span className="text-sm text-muted">This usually takes 10 to 20 seconds.</span>}
        </div>
      </form>

      <section className="mt-14">
        <SectionTitle>Past reviews</SectionTitle>
        {history === null ? (
          <Spinner label="Loading" />
        ) : history.length === 0 ? (
          <p className="text-sm text-muted">Your reviews will appear here.</p>
        ) : (
          <ul className="divide-y divide-line border-y border-line">
            {history.map((r) => (
              <li key={r.id}>
                <Link to={`/resume/${r.id}`} className="flex items-center justify-between gap-4 py-3 hover:bg-surface sm:px-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{r.fileName}</p>
                    <p className="text-xs text-muted">
                      {r.targetRole || 'General review'}, {timeAgo(r.createdAt)}
                    </p>
                  </div>
                  <Tag tone={toneFor(r.overallScore)}>{r.overallScore}</Tag>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

const TIP_TONE = { critical: 'fail', warning: 'warn', suggestion: 'neutral' };
const TIP_LABEL = { critical: 'Fix first', warning: 'Improve', suggestion: 'Consider' };

function ResumeReport({ id }) {
  const navigate = useNavigate();
  const [r, setR] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    resumeAPI.get(id).then(setR).catch((err) => setError(err.message));
  }, [id]);

  const remove = async () => {
    if (!window.confirm('Delete this review?')) return;
    await resumeAPI.remove(id);
    navigate('/resume');
  };

  if (error) return <Alert>{error}</Alert>;
  if (!r) return <Spinner label="Loading review" />;

  const s = r.signals || {};
  const sections = s.sections || {};
  const quantifiedShare = s.bulletCount ? Math.round((s.quantifiedBullets / s.bulletCount) * 100) : 0;
  const checks = [
    { label: 'Email address', passed: !!s.hasEmail },
    { label: 'Phone number', passed: !!s.hasPhone },
    { label: 'LinkedIn or GitHub link', passed: !!(s.hasLinkedIn || s.hasGithub) },
    {
      label: 'Standard sections (experience, education, projects, skills)',
      passed: Object.values(sections).filter(Boolean).length >= 3,
      detail: ['experience', 'education', 'projects', 'skills'].some((k) => !sections[k])
        ? `Missing: ${['experience', 'education', 'projects', 'skills'].filter((k) => !sections[k]).join(', ')}`
        : '',
    },
    {
      label: 'At least a third of bullets include numbers',
      passed: quantifiedShare >= 33,
      detail: `${s.quantifiedBullets || 0} of ${s.bulletCount || 0} bullets`,
    },
    { label: 'Length suits a one-page resume (350 to 800 words)', passed: s.wordCount >= 350 && s.wordCount <= 800, detail: `${s.wordCount || 0} words` },
  ];
  const tips = [...(r.tips || [])].sort((a, b) => ['critical', 'warning', 'suggestion'].indexOf(a.type) - ['critical', 'warning', 'suggestion'].indexOf(b.type));

  return (
    <>
      <div className="mb-6 flex items-center justify-between">
        <Link to="/resume" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
          <ArrowLeft className="h-4 w-4" aria-hidden /> All reviews
        </Link>
        <Button variant="danger" size="sm" onClick={remove}>
          <Trash2 className="h-4 w-4" aria-hidden /> Delete
        </Button>
      </div>

      <header className="border-b border-line pb-8">
        <p className="mb-4 text-sm text-muted">
          {r.fileName}, reviewed for <span className="text-ink">{r.targetRole || 'a software engineering internship'}</span>
          {r.usedJobDescription && ' against a job description'}
        </p>
        <ScoreHeading score={r.overallScore} label="Overall score" verdict={r.atsScore?.status} />
        {r.summary && <p className="mt-5 max-w-prose">{r.summary}</p>}
        <div className="mt-8">
          <ScoreBars
            items={[
              { label: 'Impact', value: r.breakdown.impact, hint: 'How well your bullets show measurable results' },
              { label: 'Relevance to the role', value: r.breakdown.relevance },
              { label: 'Keyword match', value: r.atsScore.score, hint: 'Share of expected keywords found, plus formatting' },
              { label: 'Formatting', value: r.breakdown.formatting, hint: 'Contact details and standard sections' },
              { label: 'Length', value: r.breakdown.brevity },
            ]}
          />
        </div>
      </header>

      {tips.length > 0 && (
        <section className="border-b border-line py-8">
          <SectionTitle>What to change</SectionTitle>
          <ol className="flex flex-col gap-4">
            {tips.map((t, i) => (
              <li key={i} className="flex gap-3">
                <div className="w-20 shrink-0 pt-0.5">
                  <Tag tone={TIP_TONE[t.type]}>{TIP_LABEL[t.type]}</Tag>
                </div>
                <div className="max-w-prose">
                  <p className="text-xs text-muted">{t.category}</p>
                  <p>{t.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}

      <section className="grid gap-10 border-b border-line py-8 md:grid-cols-2">
        <div>
          <SectionTitle>Keywords found</SectionTitle>
          <TagList items={r.atsScore.keywordsFound} tone="good" empty="None detected." />
        </div>
        <div>
          <SectionTitle>Keywords missing</SectionTitle>
          <TagList items={r.atsScore.keywordsMissing} tone="fail" empty="Nothing important is missing." />
        </div>
      </section>

      {r.skillGaps?.length > 0 && (
        <section className="border-b border-line py-8">
          <SectionTitle>Skill gaps for this role</SectionTitle>
          <ul className="divide-y divide-line">
            {r.skillGaps.map((g) => (
              <li key={g.skill} className="flex gap-4 py-3">
                <div className="w-20 shrink-0">
                  <Tag tone={g.priority === 'High' ? 'fail' : g.priority === 'Medium' ? 'warn' : 'neutral'}>{g.priority}</Tag>
                </div>
                <div>
                  <p className="font-medium">{g.skill}</p>
                  {g.demand && <p className="text-sm text-muted">{g.demand}</p>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="grid gap-10 py-8 md:grid-cols-2">
        <div>
          <SectionTitle>Automatic checks</SectionTitle>
          <Checklist checks={checks} />
        </div>
        <div>
          <SectionTitle>Skills on your resume</SectionTitle>
          <TagList items={r.detectedSkills} empty="No skills detected." />
        </div>
      </section>

      <p className="text-xs text-muted">
        Reviewed {timeAgo(r.createdAt)}
        {r.model && ` with ${r.model}`}. AI feedback can be wrong; use your judgement.
      </p>
    </>
  );
}

function TagList({ items = [], tone = 'neutral', empty }) {
  if (!items.length) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((k) => (
        <Tag key={k} tone={tone}>
          {k}
        </Tag>
      ))}
    </div>
  );
}

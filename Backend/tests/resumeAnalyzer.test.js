import fs from 'fs';
import { computeSignals, normalizeAnalysis, analyzeResumeText, gradeFor, buildMessages } from '../src/services/resumeAnalyzer.js';
import { extractResumeText, detectType } from '../src/services/resumeText.js';

const resume = fs.readFileSync(new URL('./fixtures/resume.txt', import.meta.url), 'utf8');

describe('computeSignals', () => {
  const s = computeSignals(resume);

  test('finds contact details and sections', () => {
    expect(s.hasEmail).toBe(true);
    expect(s.hasPhone).toBe(true);
    expect(s.hasLinkedIn).toBe(true);
    expect(s.hasGithub).toBe(true);
    expect(s.sections).toEqual({ experience: true, education: true, projects: true, skills: true });
  });

  test('counts quantified and action-verb bullets', () => {
    expect(s.quantifiedBullets).toBeGreaterThanOrEqual(3);
    expect(s.actionVerbBullets).toBeGreaterThanOrEqual(5);
  });

  test('handles a bare resume', () => {
    const bare = computeSignals('John\nI like computers and coding.');
    expect(bare.hasEmail).toBe(false);
    expect(bare.sections.experience).toBe(false);
  });
});

describe('normalizeAnalysis', () => {
  const signals = computeSignals(resume);

  test('clamps scores, enforces enums and computes derived scores', () => {
    const out = normalizeAnalysis(
      {
        impactScore: 140,
        relevanceScore: '70',
        keywordsFound: ['React', 'react', 'Node.js'],
        keywordsMissing: ['SQL'],
        skillGaps: [{ skill: 'SQL', priority: 'urgent', reason: 'common' }, { skill: '' }],
        tips: [{ category: 'Impact', type: 'CRITICAL', text: 'Add numbers' }, { text: '' }],
      },
      signals
    );
    expect(out.breakdown.impact).toBe(100);
    expect(out.breakdown.relevance).toBe(70);
    expect(out.atsScore.keywordsFound).toEqual(['React', 'Node.js']); // case-insensitive dedupe
    expect(out.skillGaps).toEqual([{ skill: 'SQL', priority: 'Medium', demand: 'common' }]);
    expect(out.tips).toEqual([{ category: 'Impact', type: 'critical', text: 'Add numbers' }]);
    expect(out.overallScore).toBeGreaterThan(0);
    expect(out.overallScore).toBeLessThanOrEqual(100);
    expect(out.atsScore.grade).toBe(gradeFor(out.atsScore.score));
  });

  test('survives garbage from the model', () => {
    const out = normalizeAnalysis('not an object', signals);
    expect(out.detectedSkills).toEqual([]);
    expect(out.breakdown.impact).toBe(50);
  });
});

test('analyzeResumeText sends the resume and target role to the model', async () => {
  let sent;
  const fake = async ({ messages }) => {
    sent = messages;
    return { detectedSkills: ['React'], keywordsFound: ['React'], keywordsMissing: [], impactScore: 80, relevanceScore: 75, tips: [] };
  };
  const out = await analyzeResumeText({ text: resume, targetRole: 'Frontend Intern' }, fake);
  expect(sent[1].content).toContain('Target role: Frontend Intern');
  expect(sent[1].content).toContain('Riya Sharma');
  expect(out.detectedSkills).toEqual(['React']);
  expect(out.signals.wordCount).toBeGreaterThan(100);
});

test('buildMessages includes the job description when given', () => {
  const msgs = buildMessages({ text: resume, jobDescription: 'Must know GraphQL', signals: computeSignals(resume) });
  expect(msgs[1].content).toContain('Must know GraphQL');
});

describe('extractResumeText', () => {
  test('reads plain text', async () => {
    const text = await extractResumeText(Buffer.from(resume), 'text/plain', 'cv.txt');
    expect(text).toContain('Riya Sharma');
  });

  test('rejects files with almost no text', async () => {
    await expect(extractResumeText(Buffer.from('hello'), 'text/plain', 'cv.txt')).rejects.toThrow(/Very little text/);
  });

  test('rejects unsupported types', async () => {
    expect(detectType('image/png', 'cv.png')).toBeNull();
    await expect(extractResumeText(Buffer.from('x'), 'image/png', 'cv.png')).rejects.toThrow(/Unsupported/);
  });

  test('reports unreadable PDFs clearly', async () => {
    await expect(extractResumeText(Buffer.from('not really a pdf'), 'application/pdf', 'cv.pdf')).rejects.toThrow(/Could not read/);
  });
});

test.each([
  ['resume.pdf', 'application/pdf'],
  ['resume.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
])('extracts text from %s', async (file, type) => {
  const buffer = fs.readFileSync(new URL(`./fixtures/${file}`, import.meta.url));
  const text = await extractResumeText(buffer, type, file);
  expect(text).toContain('Riya Sharma');
  expect(text).toContain('Reduced API response time by 35%');
  expect(computeSignals(text).sections.projects).toBe(true);
});

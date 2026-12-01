import { chatCompletionJSON } from './llm.js';

/**
 * Resume analysis = deterministic checks (computed here, always the same for the same file)
 * + an LLM review (keywords, skill gaps, rewrite tips) validated against a fixed shape.
 */

const SECTION_PATTERNS = {
  experience: /^(work\s+)?experience|^employment|^internships?/im,
  education: /^education|^academic/im,
  projects: /^projects?|^personal projects|^academic projects/im,
  skills: /^(technical\s+)?skills|^technologies|^tech stack/im,
};

const ACTION_VERBS = [
  'built', 'developed', 'designed', 'implemented', 'created', 'led', 'improved', 'reduced',
  'increased', 'optimized', 'optimised', 'automated', 'deployed', 'migrated', 'launched',
  'integrated', 'refactored', 'architected', 'shipped', 'analyzed', 'analysed', 'trained',
  'tested', 'debugged', 'maintained', 'collaborated', 'mentored', 'wrote', 'engineered',
];

/** Checks that need no AI: contact info, sections, bullets, quantified impact, length. */
export function computeSignals(text) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const words = text.split(/\s+/).filter(Boolean);
  const bulletLines = lines.filter((l) => /^([•\-–*▪●◦]|\d+\.)\s*/.test(l) || l.length > 60);
  const quantified = bulletLines.filter((l) => /\d+(\.\d+)?\s*(%|x|k\b|\+|ms|users|requests|hours|days)|\b\d{2,}\b/i.test(l));
  const startsWithVerb = bulletLines.filter((l) => {
    const first = l.replace(/^([•\-–*▪●◦]|\d+\.)\s*/, '').split(/\s+/)[0]?.toLowerCase().replace(/[^a-z]/g, '');
    return ACTION_VERBS.includes(first);
  });

  const sections = Object.fromEntries(
    Object.entries(SECTION_PATTERNS).map(([name, re]) => [name, re.test(text)])
  );

  return {
    wordCount: words.length,
    hasEmail: /[\w.+-]+@[\w-]+\.[\w.]+/.test(text),
    hasPhone: /(\+?\d[\d\s().-]{8,}\d)/.test(text),
    hasLinkedIn: /linkedin\.com\/in\//i.test(text),
    hasGithub: /github\.com\/[\w-]+/i.test(text),
    sections,
    bulletCount: bulletLines.length,
    quantifiedBullets: quantified.length,
    actionVerbBullets: startsWithVerb.length,
  };
}

/** Formatting/brevity score from the deterministic signals (0–100). */
export function scoreFromSignals(signals) {
  let formatting = 40;
  if (signals.hasEmail) formatting += 10;
  if (signals.hasPhone) formatting += 5;
  if (signals.hasLinkedIn || signals.hasGithub) formatting += 10;
  formatting += Object.values(signals.sections).filter(Boolean).length * 8.75;

  // 350–800 words is a sensible range for a 1-page student / early-career resume.
  const wc = signals.wordCount;
  let brevity = 100;
  if (wc < 250) brevity = 45;
  else if (wc < 350) brevity = 75;
  else if (wc > 1100) brevity = 45;
  else if (wc > 800) brevity = 70;

  return { formatting: clampScore(formatting), brevity };
}

export function clampScore(n, fallback = 0) {
  const num = Number(n);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(100, Math.round(num)));
}

export function gradeFor(score) {
  if (score >= 90) return 'A+';
  if (score >= 80) return 'A';
  if (score >= 70) return 'B';
  if (score >= 60) return 'C';
  if (score >= 50) return 'D';
  return 'F';
}

function statusFor(score) {
  if (score >= 80) return 'Strong';
  if (score >= 65) return 'Good, needs polish';
  if (score >= 50) return 'Needs work';
  return 'Major gaps';
}

const strList = (value, max) =>
  (Array.isArray(value) ? value : [])
    .map((v) => String(v ?? '').trim())
    .filter(Boolean)
    .filter((v, i, arr) => arr.findIndex((x) => x.toLowerCase() === v.toLowerCase()) === i)
    .slice(0, max);

const pick = (value, allowed, fallback) => {
  const v = String(value || '').toLowerCase();
  const match = allowed.find((a) => a.toLowerCase() === v);
  return match || fallback;
};

/**
 * Validates whatever the model returned and fills in safe defaults,
 * so the database and UI never receive malformed data.
 */
export function normalizeAnalysis(raw, signals) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const { formatting, brevity } = scoreFromSignals(signals);

  const impact = clampScore(r.impactScore ?? r.breakdown?.impact, 50);
  const relevance = clampScore(r.relevanceScore ?? r.breakdown?.relevance, 50);
  const keywordsFound = strList(r.keywordsFound, 25);
  const keywordsMissing = strList(r.keywordsMissing, 15);

  // ATS keyword match: share of expected keywords that appear in the resume.
  const totalKeywords = keywordsFound.length + keywordsMissing.length;
  const keywordMatch = totalKeywords ? Math.round((keywordsFound.length / totalKeywords) * 100) : relevance;
  const atsScore = clampScore(0.6 * keywordMatch + 0.4 * formatting);

  const overallScore = clampScore(0.3 * impact + 0.3 * relevance + 0.2 * formatting + 0.2 * atsScore);

  const skillGaps = (Array.isArray(r.skillGaps) ? r.skillGaps : [])
    .map((g) => ({
      skill: String(g?.skill || '').trim(),
      priority: pick(g?.priority, ['High', 'Medium', 'Low'], 'Medium'),
      demand: String(g?.reason || g?.demand || '').trim().slice(0, 240),
    }))
    .filter((g) => g.skill)
    .slice(0, 8);

  const tips = (Array.isArray(r.tips) ? r.tips : [])
    .map((t) => ({
      category: String(t?.category || 'General').trim().slice(0, 40),
      type: pick(t?.type, ['critical', 'warning', 'suggestion'], 'suggestion'),
      text: String(t?.text || '').trim().slice(0, 600),
    }))
    .filter((t) => t.text)
    .slice(0, 10);

  return {
    overallScore,
    atsScore: {
      score: atsScore,
      grade: gradeFor(atsScore),
      status: statusFor(atsScore),
      keywordsFound,
      keywordsMissing,
    },
    breakdown: { impact, formatting, relevance, brevity },
    detectedSkills: strList(r.detectedSkills, 40),
    skillGaps,
    tips,
    summary: String(r.summary || '').trim().slice(0, 800),
  };
}

const SYSTEM_PROMPT = `You are an experienced technical recruiter reviewing resumes for software engineering roles.
Be specific and honest. Only list skills that actually appear in the resume as detectedSkills.
Never invent experience. Quote or reference the resume's real content in tips.
Respond with JSON only, matching exactly this shape:
{
  "summary": "2-3 sentence overall assessment",
  "detectedSkills": ["skills/technologies explicitly present in the resume"],
  "keywordsFound": ["role-relevant keywords present in the resume"],
  "keywordsMissing": ["important keywords for the target role that are absent"],
  "impactScore": 0-100 (how well bullets show concrete, measurable results),
  "relevanceScore": 0-100 (fit for the target role / job description),
  "skillGaps": [{"skill": "...", "priority": "High|Medium|Low", "reason": "why it matters for the target role"}],
  "tips": [{"category": "Impact|Wording|Structure|Skills|Projects|ATS", "type": "critical|warning|suggestion", "text": "specific, actionable advice referencing the resume"}]
}`;

export function buildMessages({ text, targetRole, jobDescription, signals }) {
  const role = targetRole?.trim() || 'Software Engineer (internship / entry level)';
  const jd = jobDescription?.trim();
  const facts = [
    `Word count: ${signals.wordCount}`,
    `Bullet-like lines: ${signals.bulletCount}, with numbers/metrics: ${signals.quantifiedBullets}, starting with an action verb: ${signals.actionVerbBullets}`,
    `Sections detected: ${Object.entries(signals.sections).filter(([, v]) => v).map(([k]) => k).join(', ') || 'none'}`,
  ].join('\n');

  return [
    { role: 'system', content: SYSTEM_PROMPT },
    {
      role: 'user',
      content: [
        `Target role: ${role}`,
        jd ? `Job description:\n"""\n${jd.slice(0, 4000)}\n"""` : 'No job description provided; judge against typical requirements for the target role.',
        `Automated checks:\n${facts}`,
        `Resume text:\n"""\n${text.slice(0, 12000)}\n"""`,
        'Give 4-8 tips, most important first.',
      ].join('\n\n'),
    },
  ];
}

/** Full analysis. `complete` is injectable for tests. */
export async function analyzeResumeText({ text, targetRole, jobDescription }, complete = chatCompletionJSON) {
  const signals = computeSignals(text);
  const raw = await complete({ messages: buildMessages({ text, targetRole, jobDescription, signals }), temperature: 0.2 });
  return { ...normalizeAnalysis(raw, signals), signals };
}

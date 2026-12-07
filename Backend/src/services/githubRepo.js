import { config } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

/**
 * Collects real data about a public GitHub repository through the GitHub REST API
 * and scores it with transparent, rule-based checks.
 */

const CODE_EXTENSIONS = /\.(js|jsx|ts|tsx|mjs|cjs|py|java|go|rb|rs|c|cc|cpp|h|hpp|cs|php|kt|swift|vue|svelte|sv|v|sql)$/i;
const TEST_PATH = /(^|\/)(__tests__|tests?|spec)(\/|$)|\.(test|spec)\.[a-z]+$/i;
const SKIP_PATH = /(^|\/)(node_modules|dist|build|out|vendor|coverage|\.next|\.git|public\/assets)(\/|$)|\.min\.js$|lock\.(json|yaml)$|package-lock\.json$|yarn\.lock$/i;
const SECRET_PATTERNS = [
  /AKIA[0-9A-Z]{16}/, // AWS access key
  /mongodb(\+srv)?:\/\/[^\s'"]+:[^\s'"@]+@/i, // MongoDB URI with password
  /sk-[A-Za-z0-9_-]{20,}/, // OpenAI-style key
  /gsk_[A-Za-z0-9]{20,}/, // Groq key
  /ghp_[A-Za-z0-9]{30,}/, // GitHub token
  /AIza[0-9A-Za-z_-]{30,}/, // Google API key
  /-----BEGIN (RSA |EC )?PRIVATE KEY-----/,
];

/** Accepts "owner/repo", "https://github.com/owner/repo", ".git" suffixes and deeper URLs. */
export function parseRepoUrl(input) {
  const value = String(input || '').trim();
  const match =
    value.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$/i) ||
    value.match(/^([\w.-]+)\/([\w.-]+?)(?:\.git)?$/);
  if (!match) {
    throw new ApiError(400, 'Enter a GitHub repository as a URL (https://github.com/owner/repo) or owner/repo.');
  }
  return { owner: match[1], repo: match[2] };
}

async function gh(path, { raw = false, allow404 = false } = {}) {
  const headers = {
    Accept: raw ? 'application/vnd.github.raw' : 'application/vnd.github+json',
    'User-Agent': 'AIDevHub',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (config.github.token) headers.Authorization = `Bearer ${config.github.token}`;

  let response;
  try {
    response = await fetch(`${config.github.apiBase}${path}`, { headers });
  } catch (error) {
    throw new ApiError(502, `Could not reach GitHub: ${error.message}`);
  }

  if (response.status === 404) {
    if (allow404) return null;
    throw new ApiError(404, 'Repository not found. It must be public, and the owner/name must be spelled correctly.');
  }
  if (response.status === 403 || response.status === 429) {
    const remaining = response.headers.get('x-ratelimit-remaining');
    if (remaining === '0' || response.status === 429) {
      throw new ApiError(429, 'GitHub API rate limit reached. Add a GITHUB_TOKEN to Backend/.env or try again later.');
    }
  }
  if (response.status === 401) {
    throw new ApiError(502, 'GitHub rejected the server\'s GITHUB_TOKEN (expired or revoked). Replace it or remove it.');
  }
  if (response.status === 409) return null; // empty repository
  if (!response.ok) throw new ApiError(502, `GitHub API error ${response.status} for ${path}`);
  return raw ? response.text() : response.json();
}

/** Picks a handful of meaningful source files to show the AI reviewer. */
export function pickFilesForReview(files, max = 6) {
  const candidates = files
    .filter((f) => f.type === 'blob' && !SKIP_PATH.test(f.path))
    .filter((f) => CODE_EXTENSIONS.test(f.path) && !TEST_PATH.test(f.path))
    .filter((f) => f.size > 200 && f.size < 30000);

  const priority = (f) => {
    const p = f.path.toLowerCase();
    let score = Math.min(f.size, 12000) / 1000; // larger files carry more logic
    if (/(controller|service|route|api|model|engine|store|hook|middleware|util)/.test(p)) score += 6;
    if (/(^|\/)(src|lib|app|server|backend)\//.test(p)) score += 3;
    if (/(config|setup|\.d\.ts$)/.test(p)) score -= 4;
    return score;
  };

  return candidates.sort((a, b) => priority(b) - priority(a)).slice(0, max);
}

const daysSince = (iso) => (iso ? (Date.now() - new Date(iso).getTime()) / 86400000 : Infinity);

/**
 * Rule-based checks. Every point comes from something visible in the repository,
 * so each score can be explained.
 */
export function computeChecks({ meta, files, readme, commits, packageJsons = [], fetchedFiles }) {
  const paths = files.map((f) => f.path);
  const has = (re) => paths.some((p) => re.test(p));
  const codeFiles = files.filter((f) => f.type === 'blob' && CODE_EXTENSIONS.test(f.path) && !SKIP_PATH.test(f.path));
  const testFiles = codeFiles.filter((f) => TEST_PATH.test(f.path));
  const readmeText = readme || '';
  const messages = commits.map((c) => c.commit?.message?.split('\n')[0] || '');
  const vagueMessages = messages.filter((m) => /^(update|fix|changes?|commit|wip|new commit|first commit|initial commit|\.+)\s*[\w.]*$/i.test(m.trim()) || m.trim().length < 8);
  const authors = new Set(commits.map((c) => c.author?.login || c.commit?.author?.email).filter(Boolean));
  const secretHits = fetchedFiles.filter((f) => SECRET_PATTERNS.some((re) => re.test(f.content))).map((f) => f.path);
  const envCommitted = paths.filter((p) => /(^|\/)\.env(\.[\w-]+)?$/.test(p) && !/\.example$|\.sample$|\.template$/.test(p));

  const checks = [
    // Documentation
    { category: 'documentation', label: 'Has a README', passed: readmeText.length > 0, weight: 3 },
    { category: 'documentation', label: 'README explains the project in detail (1,500+ characters)', passed: readmeText.length >= 1500, weight: 2 },
    { category: 'documentation', label: 'README has setup / installation steps', passed: /(install|getting started|setup|run locally|npm (i|install)|pip install)/i.test(readmeText), weight: 2 },
    { category: 'documentation', label: 'README shows screenshots or a demo', passed: /!\[[^\]]*\]\(|<img\s|demo/i.test(readmeText), weight: 1 },
    { category: 'documentation', label: 'Has a license', passed: Boolean(meta.license) || has(/^license(\.\w+)?$/i), weight: 1 },
    { category: 'documentation', label: 'Repository has a description', passed: Boolean(meta.description), weight: 1 },

    // Testing
    { category: 'testing', label: 'Contains test files', passed: testFiles.length > 0, weight: 3, detail: `${testFiles.length} test file(s)` },
    { category: 'testing', label: 'Tests make up at least 10% of code files', passed: codeFiles.length > 0 && testFiles.length / codeFiles.length >= 0.1, weight: 2 },
    { category: 'testing', label: 'Has a CI workflow', passed: has(/^\.github\/workflows\/.+\.ya?ml$/) || has(/^\.gitlab-ci\.yml$|^\.circleci\//), weight: 2 },
    {
      category: 'testing',
      label: 'Defines a test script',
      passed:
        packageJsons.some((p) => p?.scripts?.test && !/no test specified/.test(p.scripts.test)) ||
        has(/(pytest\.ini|conftest\.py|tox\.ini|pom\.xml|go\.mod)$/),
      weight: 1,
    },

    // Activity & history
    { category: 'activity', label: 'Updated in the last 90 days', passed: daysSince(meta.pushed_at) <= 90, weight: 2 },
    { category: 'activity', label: 'At least 15 commits', passed: commits.length >= 15, weight: 2, detail: `${commits.length}${commits.length === 100 ? '+' : ''} commits` },
    {
      category: 'activity',
      label: 'Descriptive commit messages (under 30% vague ones like "update")',
      passed: messages.length > 0 && vagueMessages.length / messages.length < 0.3,
      weight: 2,
      detail: `${vagueMessages.length} of ${messages.length} vague`,
    },
    { category: 'activity', label: 'Not archived', passed: !meta.archived, weight: 1 },

    // Structure & hygiene
    { category: 'structure', label: 'Has a .gitignore', passed: has(/(^|\/)\.gitignore$/), weight: 2 },
    { category: 'structure', label: 'No node_modules / build output committed', passed: !has(/(^|\/)(node_modules|dist|build)\//), weight: 3 },
    { category: 'structure', label: 'No OS / editor junk files (.DS_Store, .idea)', passed: !has(/(^|\/)(\.DS_Store|\.idea\/|__MACOSX\/|Thumbs\.db)/), weight: 1 },
    { category: 'structure', label: 'Source code organised in folders', passed: codeFiles.some((f) => f.path.includes('/')), weight: 1 },

    // Security
    { category: 'security', label: 'No .env files committed', passed: envCommitted.length === 0, weight: 3, detail: envCommitted.join(', ') },
    {
      category: 'security',
      label: 'No hard-coded secrets in reviewed files',
      passed: secretHits.length === 0,
      weight: 3,
      detail: secretHits.length ? `Possible secrets in: ${secretHits.join(', ')}` : `${fetchedFiles.length} files scanned`,
    },
    { category: 'security', label: 'Dependency lockfile committed', passed: packageJsons.length === 0 || has(/(package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/), weight: 1 },
  ];

  const metrics = {};
  for (const category of ['documentation', 'testing', 'activity', 'structure', 'security']) {
    const group = checks.filter((c) => c.category === category);
    const total = group.reduce((s, c) => s + c.weight, 0);
    const earned = group.filter((c) => c.passed).reduce((s, c) => s + c.weight, 0);
    metrics[category] = Math.round((earned / total) * 100);
  }

  const weights = { documentation: 0.25, testing: 0.25, activity: 0.15, structure: 0.15, security: 0.2 };
  const qualityScore = Math.round(Object.entries(weights).reduce((s, [k, w]) => s + metrics[k] * w, 0));

  return {
    checks: checks.map(({ weight, ...c }) => ({ ...c, detail: c.detail || '' })),
    metrics,
    qualityScore,
    stats: { codeFiles: codeFiles.length, testFiles: testFiles.length, contributors: authors.size },
  };
}

/** Commits per weekday, Monday first. */
export function weekdayActivity(commits) {
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const counts = Object.fromEntries(days.map((d) => [d, 0]));
  for (const c of commits) {
    const date = c.commit?.author?.date;
    if (!date) continue;
    const day = days[(new Date(date).getUTCDay() + 6) % 7];
    counts[day] += 1;
  }
  return days.map((day) => ({ day, count: counts[day] }));
}

/** Fetches everything needed for an audit. */
export async function collectRepoData(repoInput) {
  const { owner, repo } = parseRepoUrl(repoInput);
  const base = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  const meta = await gh(base);
  const branch = meta.default_branch;

  const [languages, tree, commits, readme] = await Promise.all([
    gh(`${base}/languages`).then((x) => x || {}),
    gh(`${base}/git/trees/${encodeURIComponent(branch)}?recursive=1`, { allow404: true }),
    gh(`${base}/commits?per_page=100`, { allow404: true }).then((x) => x || []),
    gh(`${base}/readme`, { raw: true, allow404: true }).then((x) => x || ''),
  ]);

  const files = (tree?.tree || []).map(({ path, type, size }) => ({ path, type, size: size || 0 }));

  // Root package.json plus up to two in sub-folders (monorepos such as frontend/ + backend/).
  const manifestPaths = files
    .filter((f) => /(^|\/)package\.json$/.test(f.path) && !SKIP_PATH.test(f.path) && f.path.split('/').length <= 3)
    .map((f) => f.path)
    .sort((a, b) => a.split('/').length - b.split('/').length)
    .slice(0, 3);
  const packageJsons = (
    await Promise.all(
      manifestPaths.map(async (p) => {
        try {
          return JSON.parse(await gh(`${base}/contents/${p.split('/').map(encodeURIComponent).join('/')}`, { raw: true }));
        } catch {
          return null;
        }
      })
    )
  ).filter(Boolean);

  const fetchedFiles = await Promise.all(
    pickFilesForReview(files).map(async (f) => ({
      path: f.path,
      content: (await gh(`${base}/contents/${f.path.split('/').map(encodeURIComponent).join('/')}`, { raw: true, allow404: true })) || '',
    }))
  );

  const totalBytes = Object.values(languages).reduce((s, n) => s + n, 0) || 1;
  const languageBreakdown = Object.entries(languages)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([name, bytes]) => ({ name, percent: Math.round((bytes / totalBytes) * 1000) / 10 }));

  return {
    owner,
    repo,
    meta,
    files,
    truncated: Boolean(tree?.truncated),
    readme,
    commits,
    packageJsons,
    fetchedFiles,
    languageBreakdown,
  };
}

/** Reads one file from a repository's default branch (raw text), or null if it does not exist. */
export async function readRepoFile(repoInput, path) {
  const { owner, repo } = parseRepoUrl(repoInput);
  const clean = String(path || '').replace(/^\/+/, '');
  if (!clean || clean.includes('..')) throw new ApiError(400, 'Invalid file path.');
  const encoded = clean.split('/').map(encodeURIComponent).join('/');
  return gh(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encoded}`, { raw: true, allow404: true });
}

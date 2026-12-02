import { parseRepoUrl, computeChecks, pickFilesForReview, weekdayActivity } from '../src/services/githubRepo.js';
import { normalizeReview } from '../src/services/githubReview.js';

describe('parseRepoUrl', () => {
  test.each([
    ['https://github.com/octo/hello-world', 'octo', 'hello-world'],
    ['https://github.com/octo/hello-world.git', 'octo', 'hello-world'],
    ['github.com/octo/hello.js/tree/main/src', 'octo', 'hello.js'],
    ['octo/hello-world', 'octo', 'hello-world'],
  ])('%s', (input, owner, repo) => {
    expect(parseRepoUrl(input)).toEqual({ owner, repo });
  });

  test('rejects other input', () => {
    expect(() => parseRepoUrl('https://gitlab.com/a/b')).toThrow(/GitHub repository/);
    expect(() => parseRepoUrl('')).toThrow();
  });
});

const baseData = (overrides = {}) => ({
  meta: { description: 'A demo', license: { spdx_id: 'MIT' }, pushed_at: new Date().toISOString(), archived: false },
  files: [
    { path: '.gitignore', type: 'blob', size: 20 },
    { path: 'src/app.js', type: 'blob', size: 3000 },
    { path: 'src/app.test.js', type: 'blob', size: 900 },
    { path: '.github/workflows/ci.yml', type: 'blob', size: 300 },
    { path: 'package-lock.json', type: 'blob', size: 90000 },
  ],
  readme: `# Demo\n${'Explains things. '.repeat(120)}\n## Getting started\nnpm install\n![screenshot](a.png)`,
  commits: Array.from({ length: 20 }, (_, i) => ({ commit: { message: `Add feature number ${i}`, author: { date: '2026-11-02T10:00:00Z' } }, author: { login: 'a' } })),
  packageJsons: [{ scripts: { test: 'jest' } }],
  fetchedFiles: [{ path: 'src/app.js', content: 'const x = 1;' }],
  ...overrides,
});

describe('computeChecks', () => {
  test('a well-kept repository scores high', () => {
    const result = computeChecks(baseData());
    expect(result.metrics.documentation).toBe(100);
    expect(result.metrics.security).toBe(100);
    expect(result.qualityScore).toBeGreaterThanOrEqual(85);
  });

  test('flags committed .env files, node_modules and secrets', () => {
    const result = computeChecks(
      baseData({
        files: [...baseData().files, { path: '.env', type: 'blob', size: 50 }, { path: 'node_modules/x/index.js', type: 'blob', size: 10 }],
        fetchedFiles: [{ path: 'src/db.js', content: 'mongoose.connect("mongodb+srv://user:hunter2@cluster0.x.mongodb.net/db")' }],
      })
    );
    const failed = result.checks.filter((c) => !c.passed).map((c) => c.label);
    expect(failed).toContain('No .env files committed');
    expect(failed).toContain('No hard-coded secrets in reviewed files');
    expect(failed).toContain('No node_modules / build output committed');
    expect(result.metrics.security).toBeLessThan(50);
  });

  test('flags vague commit messages and missing README', () => {
    const result = computeChecks(
      baseData({ readme: '', commits: [{ commit: { message: 'update' } }, { commit: { message: 'fix' } }, { commit: { message: 'Add login' } }] })
    );
    const failed = result.checks.filter((c) => !c.passed).map((c) => c.label);
    expect(failed).toContain('Has a README');
    expect(failed.some((l) => l.startsWith('Descriptive commit messages'))).toBe(true);
  });
});

test('pickFilesForReview prefers real source files and skips tests, builds and lockfiles', () => {
  const picked = pickFilesForReview([
    { path: 'src/controllers/user.js', type: 'blob', size: 5000 },
    { path: 'src/user.test.js', type: 'blob', size: 5000 },
    { path: 'dist/bundle.js', type: 'blob', size: 5000 },
    { path: 'package-lock.json', type: 'blob', size: 5000 },
    { path: 'README.md', type: 'blob', size: 5000 },
  ]).map((f) => f.path);
  expect(picked).toEqual(['src/controllers/user.js']);
});

test('weekdayActivity counts commits per day, Monday first', () => {
  const out = weekdayActivity([
    { commit: { author: { date: '2026-11-30T10:00:00Z' } } }, // Monday
    { commit: { author: { date: '2026-12-06T10:00:00Z' } } }, // Sunday
  ]);
  expect(out[0]).toEqual({ day: 'Mon', count: 1 });
  expect(out[6]).toEqual({ day: 'Sun', count: 1 });
});

test('normalizeReview drops suggestions for files the model was not shown', () => {
  const out = normalizeReview(
    {
      suggestions: [
        { title: 'Real', severity: 'low', file: 'src/app.js', description: 'ok' },
        { title: 'Invented', severity: 'HIGH', file: 'src/ghost.js', description: 'made up file' },
      ],
      fileNotes: { 'src/app.js': 'fine', 'src/ghost.js': 'nope' },
    },
    ['src/app.js']
  );
  expect(out.suggestions[0]).toMatchObject({ title: 'Invented', severity: 'High', file: '' });
  expect(out.suggestions[1]).toMatchObject({ title: 'Real', severity: 'Low', file: 'src/app.js' });
  expect(out.fileNotes).toEqual({ 'src/app.js': 'fine' });
});

test('finds the test script in a monorepo sub-folder package.json', () => {
  const result = computeChecks(baseData({ packageJsons: [{ scripts: { start: 'node .' } }, { scripts: { test: 'jest' } }] }));
  expect(result.checks.find((c) => c.label === 'Defines a test script').passed).toBe(true);
});

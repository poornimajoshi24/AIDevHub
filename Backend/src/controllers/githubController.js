import { AsyncHandler } from '../utils/AsyncHandler.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { GithubAudit } from '../models/GithubAudit.model.js';
import { clearUserCache } from '../middlewares/cache.middleware.js';
import { collectRepoData, computeChecks, weekdayActivity } from '../services/githubRepo.js';
import { reviewRepository } from '../services/githubReview.js';
import { llmInfo } from '../services/llm.js';
import { logger } from '../config/logger.js';

/**
 * POST /api/v1/github/audit  { repoUrl }
 * Fetches the repository from the GitHub API, runs rule-based checks and,
 * if an LLM is configured, an AI code review of selected source files.
 */
export const auditRepository = AsyncHandler(async (req, res) => {
  const data = await collectRepoData(req.body?.repoUrl);
  const checks = computeChecks(data);
  // The checks never depend on the AI; if the review fails, save the audit without it.
  let review = null;
  let aiError = '';
  try {
    review = await reviewRepository(data, checks);
  } catch (error) {
    aiError = error.message || 'The AI review failed.';
    logger.warn(`AI review failed for ${data.meta.full_name}: ${aiError}`);
  }

  const audit = await GithubAudit.create({
    user: req.user._id,
    repoName: data.meta.full_name,
    repoUrl: data.meta.html_url,
    description: data.meta.description || '',
    defaultBranch: data.meta.default_branch,
    stars: data.meta.stargazers_count,
    forks: data.meta.forks_count,
    openIssues: data.meta.open_issues_count,
    language: data.meta.language || '',
    languages: data.languageBreakdown,
    license: data.meta.license?.spdx_id || '',
    lastPushedAt: data.meta.pushed_at,
    fileCount: data.files.filter((f) => f.type === 'blob').length,
    treeTruncated: data.truncated,
    stats: { ...checks.stats, commitsSampled: data.commits.length },
    qualityScore: checks.qualityScore,
    metrics: checks.metrics,
    checks: checks.checks,
    aiReviewed: Boolean(review),
    aiError: aiError.slice(0, 300),
    model: review ? llmInfo().model : '',
    summary: review?.summary || '',
    strengths: review?.strengths || [],
    fileTree: data.fetchedFiles.map((f) => ({
      name: f.path,
      lines: f.content ? f.content.split('\n').length : 0,
      note: review?.fileNotes?.[f.path] || '',
    })),
    aiSuggestions: review?.suggestions || [],
    contributions: weekdayActivity(data.commits),
  });

  await clearUserCache(req.user._id);

  return res.status(201).json(new ApiResponse(201, { audit }, 'Repository audit completed.'));
});

/**
 * GET /api/v1/github
 * Advanced Paginated, Filtered, & Sorted query fetching user's repo audits
 */
export const getUserGithubAudits = AsyncHandler(async (req, res) => {
  const page = parseInt(req.query.page, 10) || 1;
  const limit = parseInt(req.query.limit, 10) || 10;
  const sort = req.query.sort || '-createdAt';
  const search = req.query.search || '';

  const skip = (page - 1) * limit;

  const queryFilter = { user: req.user._id };
  if (search) {
    queryFilter.repoName = { $regex: search, $options: 'i' };
  }

  const [audits, total] = await Promise.all([
    GithubAudit.find(queryFilter)
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .lean(),
    GithubAudit.countDocuments(queryFilter),
  ]);

  const totalPages = Math.ceil(total / limit) || 1;

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        audits,
        pagination: {
          total,
          page,
          limit,
          totalPages,
          hasNextPage: page < totalPages,
          hasPrevPage: page > 1,
        },
      },
      'GitHub audits fetched successfully.'
    )
  );
});

/**
 * GET /api/v1/github/:id
 * Fetches single GitHub audit report
 */
export const getGithubAuditById = AsyncHandler(async (req, res) => {
  const audit = await GithubAudit.findOne({ _id: req.params.id, user: req.user._id });
  if (!audit) {
    throw new ApiError(404, 'GitHub code audit report not found.');
  }

  return res.status(200).json(new ApiResponse(200, { audit }, 'GitHub code audit report retrieved.'));
});

/**
 * DELETE /api/v1/github/:id
 * Deletes single GitHub audit report
 */
export const deleteGithubAudit = AsyncHandler(async (req, res) => {
  const audit = await GithubAudit.findOneAndDelete({ _id: req.params.id, user: req.user._id });
  if (!audit) {
    throw new ApiError(404, 'GitHub audit report not found or unauthorized.');
  }

  // Flush stale user cache
  await clearUserCache(req.user._id);

  return res.status(200).json(new ApiResponse(200, {}, 'GitHub audit report deleted successfully.'));
});

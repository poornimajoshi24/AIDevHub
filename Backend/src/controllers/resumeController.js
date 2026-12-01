import { AsyncHandler } from '../utils/AsyncHandler.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { Resume } from '../models/Resume.model.js';
import { clearUserCache } from '../middlewares/cache.middleware.js';
import { extractResumeText } from '../services/resumeText.js';
import { analyzeResumeText } from '../services/resumeAnalyzer.js';
import { llmInfo } from '../services/llm.js';

/**
 * POST /api/v1/resumes/upload  (multipart: resume file, optional targetRole, jobDescription)
 * Extracts the resume text, runs the checks + LLM review and stores the result.
 */
export const uploadAndAnalyzeResume = AsyncHandler(async (req, res) => {
  if (!req.file) {
    throw new ApiError(400, 'Attach a resume file (PDF, DOCX or TXT) in the "resume" field.');
  }

  const targetRole = String(req.body?.targetRole || '').slice(0, 120);
  const jobDescription = String(req.body?.jobDescription || '').slice(0, 6000);

  const text = await extractResumeText(req.file.buffer, req.file.mimetype, req.file.originalname);
  const analysis = await analyzeResumeText({ text, targetRole, jobDescription });

  const resume = await Resume.create({
    user: req.user._id,
    fileName: req.file.originalname.slice(0, 200),
    targetRole,
    usedJobDescription: Boolean(jobDescription.trim()),
    model: llmInfo().model,
    ...analysis,
  });

  await clearUserCache(req.user._id);

  return res.status(201).json(new ApiResponse(201, { resume }, 'Resume analyzed.'));
});

/**
 * GET /api/v1/resumes
 * Advanced Paginated, Filtered, & Sorted query fetching user's resumes
 */
export const getUserResumes = AsyncHandler(async (req, res) => {
  const page = parseInt(req.query.page, 10) || 1;
  const limit = parseInt(req.query.limit, 10) || 10;
  const sort = req.query.sort || '-createdAt';
  const search = req.query.search || '';

  const skip = (page - 1) * limit;

  const queryFilter = { user: req.user._id };
  if (search) {
    queryFilter.fileName = { $regex: search, $options: 'i' };
  }

  const [resumes, total] = await Promise.all([
    Resume.find(queryFilter)
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .lean(),
    Resume.countDocuments(queryFilter),
  ]);

  const totalPages = Math.ceil(total / limit) || 1;

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        resumes,
        pagination: {
          total,
          page,
          limit,
          totalPages,
          hasNextPage: page < totalPages,
          hasPrevPage: page > 1,
        },
      },
      'User resumes fetched successfully.'
    )
  );
});

/**
 * GET /api/v1/resumes/:id
 * Fetches single resume document
 */
export const getResumeById = AsyncHandler(async (req, res) => {
  const resume = await Resume.findOne({ _id: req.params.id, user: req.user._id });
  if (!resume) {
    throw new ApiError(404, 'Resume analysis document not found.');
  }

  return res.status(200).json(new ApiResponse(200, { resume }, 'Resume details retrieved successfully.'));
});

/**
 * DELETE /api/v1/resumes/:id
 * Deletes a stored resume analysis
 */
export const deleteResume = AsyncHandler(async (req, res) => {
  const resume = await Resume.findOneAndDelete({ _id: req.params.id, user: req.user._id });
  if (!resume) {
    throw new ApiError(404, 'Resume analysis document not found or unauthorized.');
  }

  // Flush stale user cache
  await clearUserCache(req.user._id);

  return res.status(200).json(new ApiResponse(200, {}, 'Resume analysis deleted.'));
});

import { Router } from 'express';
import {
  auditRepository,
  getUserGithubAudits,
  getGithubAuditById,
  deleteGithubAudit,
} from '../controllers/githubController.js';
import { verifyJWT, requireVerified } from '../middlewares/auth.middleware.js';
import { cacheMiddleware } from '../middlewares/cache.middleware.js';
import { aiUsageLimiter } from '../middlewares/rateLimiter.middleware.js';

const router = Router();

router.use(verifyJWT, requireVerified);

// POST /api/v1/github/audit
router.post('/audit', aiUsageLimiter('repository audits'), auditRepository);

// GET /api/v1/github (Paginated, Filtered, Sorted, & Cached for 5 minutes)
router.get('/', cacheMiddleware(300), getUserGithubAudits);

// GET /api/v1/github/:id (Cached for 5 minutes)
router.get('/:id', cacheMiddleware(300), getGithubAuditById);

// DELETE /api/v1/github/:id
router.delete('/:id', deleteGithubAudit);

export default router;

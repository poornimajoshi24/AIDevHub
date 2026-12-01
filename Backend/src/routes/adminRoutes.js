import { Router } from 'express';
import { getAdminStats } from '../controllers/adminController.js';
import { verifyJWT, restrictTo } from '../middlewares/auth.middleware.js';

const router = Router();

// Protect all admin routes with verifyJWT and RBAC restriction
router.use(verifyJWT);

// GET /api/v1/admin/stats (admin only)
router.get('/stats', restrictTo('admin'), getAdminStats);

export default router;

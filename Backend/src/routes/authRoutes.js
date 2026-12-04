import { Router } from 'express';
import {
  registerUser,
  loginUser,
  logoutUser,
  refreshAccessToken,
  getCurrentUser,
  updateProfile,
  forgotPassword,
  resetPassword,
  verifyEmail,
  resendVerification,
  changePassword,
  deleteAccount,
} from '../controllers/authController.js';
import { verifyJWT } from '../middlewares/auth.middleware.js';

const router = Router();

// Unprotected Auth Routes
router.post('/register', registerUser);
router.post('/login', loginUser);
router.post('/refresh-token', refreshAccessToken);
router.post('/forgot-password', forgotPassword);
router.post('/reset-password', resetPassword);

// Protected Auth Routes (Require verifyJWT)
router.post('/logout', verifyJWT, logoutUser);
router.get('/me', verifyJWT, getCurrentUser);
router.patch('/me', verifyJWT, updateProfile);
router.delete('/me', verifyJWT, deleteAccount);
router.post('/change-password', verifyJWT, changePassword);
router.post('/verify-email', verifyJWT, verifyEmail);
router.post('/resend-verification', verifyJWT, resendVerification);

export default router;

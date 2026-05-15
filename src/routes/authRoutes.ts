import { Router } from 'express';
import {
  register,
  login,
  logout,
  refresh,
  me,
  updateMe,
  forgotPassword,
  resetPassword,
  acceptInvite,
} from '../controllers/authController';
import { requireAuth } from '../middlewares/authMiddleware';

const router = Router();

router.post('/register', register);
router.post('/login', login);
router.post('/logout', logout);
router.post('/refresh', refresh);
router.get('/me', requireAuth, me);
router.patch('/me', requireAuth, updateMe);
router.post('/forgot-password', forgotPassword);
router.post('/reset-password', resetPassword);
router.post('/accept-invite', acceptInvite);

export default router;

import { Router } from 'express';
import { getUsers } from '../controllers/userController';
import { requireAuth, requireAdminPanel, requireSuperAdmin } from '../middlewares/authMiddleware';

const router = Router();

router.get('/', requireAuth, requireAdminPanel, requireSuperAdmin, getUsers);

export default router;

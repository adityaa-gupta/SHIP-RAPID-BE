import { Router } from 'express';
import { getUsers } from '../controllers/userController';
import { requireAuth, requireRole } from '../middlewares/authMiddleware';
import { ROLES } from '../constants/roles';

const router = Router();

router.get('/', requireAuth, requireRole(ROLES.ADMIN), getUsers);

export default router;

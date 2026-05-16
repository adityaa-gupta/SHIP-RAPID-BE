import { Router } from 'express';
import { requireAuth, requireRole } from '../middlewares/authMiddleware';
import { ROLES } from '../constants/roles';
import {
  getSummary,
  getOrdersOverTime,
  getClientActivity,
  getClientGrowth,
  getClientStatusBreakdown,
  getOrdersPerClientOverTime,
} from '../controllers/reportController';

const router = Router();
router.use(requireAuth, requireRole(ROLES.ADMIN));

router.get('/summary',                    getSummary);
router.get('/orders-over-time',           getOrdersOverTime);
router.get('/client-activity',            getClientActivity);
router.get('/client-growth',              getClientGrowth);
router.get('/client-status-breakdown',    getClientStatusBreakdown);
router.get('/orders-per-client-over-time', getOrdersPerClientOverTime);

export default router;

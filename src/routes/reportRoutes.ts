import { Router } from 'express';
import { requireAuth, requireRole } from '../middlewares/authMiddleware';
import { ROLES } from '../constants/roles';
import {
  getSummary,
  getOrdersOverTime,
  getClientActivity,
  getClientGrowth,
  getClientStatusBreakdown,
  getDeliveryRateTrend,
  getStatePerformance,
  getStatusFunnel,
  getWeeklyPattern,
  getAdminVsClient,
} from '../controllers/reportController';

const router = Router();
router.use(requireAuth, requireRole(ROLES.ADMIN));

router.get('/summary',                getSummary);
router.get('/orders-over-time',       getOrdersOverTime);
router.get('/client-activity',        getClientActivity);
router.get('/client-growth',          getClientGrowth);
router.get('/client-status-breakdown', getClientStatusBreakdown);
router.get('/delivery-rate-trend',    getDeliveryRateTrend);
router.get('/state-performance',      getStatePerformance);
router.get('/status-funnel',          getStatusFunnel);
router.get('/weekly-pattern',         getWeeklyPattern);
router.get('/admin-vs-client',        getAdminVsClient);

export default router;

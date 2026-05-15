import { Router } from 'express';
import { requireAuth, requireRole } from '../middlewares/authMiddleware';
import { ROLES } from '../constants/roles';
import { listAuditLogs, listClientAuditLogs } from '../controllers/auditLogController';

const router = Router();

router.use(requireAuth, requireRole(ROLES.ADMIN));

router.get('/', listAuditLogs);
router.get('/client/:id', listClientAuditLogs);

export default router;

import { Router } from 'express';
import { requireAuth, requireAdminPanel, requirePermission } from '../middlewares/authMiddleware';
import { listAuditLogs, listClientAuditLogs } from '../controllers/auditLogController';

const router = Router();

router.use(requireAuth, requireAdminPanel);

router.get('/', requirePermission('audit_logs.view'), listAuditLogs);
router.get('/client/:id', requirePermission('audit_logs.view'), listClientAuditLogs);

export default router;

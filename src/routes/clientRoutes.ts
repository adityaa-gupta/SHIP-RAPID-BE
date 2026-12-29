import { Router } from 'express';
import { requireAuth, requireAdminPanel, requirePermission } from '../middlewares/authMiddleware';
import { createClient, inviteClient, listClients, getClient, resendInvite, exportClients, updateDeliveryType, updateClientStatus, assignRateCard } from '../controllers/clientController';

const router = Router();

router.use(requireAuth, requireAdminPanel);

router.post('/', requirePermission('clients.create'), createClient);
router.post('/invite', requirePermission('clients.create'), inviteClient);
router.post('/:id/resend-invite', requirePermission('clients.create'), resendInvite);
router.patch('/:id/delivery-type', requirePermission('clients.update'), updateDeliveryType);
router.patch('/:id/status', requirePermission('clients.update'), updateClientStatus);
router.patch('/:id/rate-card', requirePermission('clients.assign_rate_card'), assignRateCard);
router.get('/export', requirePermission('clients.export'), exportClients);
router.get('/', requirePermission('clients.view'), listClients);
router.get('/:id', requirePermission('clients.view'), getClient);

export default router;

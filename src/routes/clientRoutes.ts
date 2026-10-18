import { Router } from 'express';
import { requireAuth, requireRole } from '../middlewares/authMiddleware';
import { ROLES } from '../constants/roles';
import { createClient, inviteClient, listClients, getClient, resendInvite, exportClients, updateDeliveryType, updateClientStatus, assignRateCard } from '../controllers/clientController';

const router = Router();

router.use(requireAuth, requireRole(ROLES.ADMIN));

router.post('/', createClient);
router.post('/invite', inviteClient);
router.post('/:id/resend-invite', resendInvite);
router.patch('/:id/delivery-type', updateDeliveryType);
router.patch('/:id/status', updateClientStatus);
router.patch('/:id/rate-card', assignRateCard);
router.get('/export', exportClients);
router.get('/', listClients);
router.get('/:id', getClient);

export default router;

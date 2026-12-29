import { Router } from 'express';
import { requireAuth, requireAdminPanel, requirePermission } from '../middlewares/authMiddleware';
import {
  listPartners,
  createPartner,
  updatePartner,
  toggleActive,
  deletePartner,
} from '../controllers/deliveryPartnerController';

const router = Router();

router.use(requireAuth, requireAdminPanel);

router.get('/',        requirePermission('delivery_partners.view'), listPartners);
router.post('/',       requirePermission('delivery_partners.create'), createPartner);
router.patch('/:id',   requirePermission('delivery_partners.update'), updatePartner);
router.patch('/:id/toggle', requirePermission('delivery_partners.update'), toggleActive);
router.delete('/:id',  requirePermission('delivery_partners.delete'), deletePartner);

export default router;

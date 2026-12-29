import { Router } from 'express';
import { requireAuth, requireAdminPanel, requirePermission } from '../middlewares/authMiddleware';
import {
  listDeliveryTypes,
  getDeliveryType,
  updateDeliveryType,
  listPincodes,
  addPincode,
  updatePincode,
  removePincode,
} from '../controllers/deliveryTypeController';

const router = Router();
router.use(requireAuth, requireAdminPanel);

router.get('/',              requirePermission('delivery_types.view'), listDeliveryTypes);
router.get('/:key',          requirePermission('delivery_types.view'), getDeliveryType);
router.patch('/:key',        requirePermission('delivery_types.update'), updateDeliveryType);

// Serviceable pincodes for a delivery type
router.get('/:key/pincodes',           requirePermission('delivery_types.view'), listPincodes);
router.post('/:key/pincodes',          requirePermission('pincodes.create'), addPincode);
router.patch('/:key/pincodes/:pincode', requirePermission('pincodes.update'), updatePincode);
router.delete('/:key/pincodes/:pincode', requirePermission('pincodes.delete'), removePincode);

export default router;

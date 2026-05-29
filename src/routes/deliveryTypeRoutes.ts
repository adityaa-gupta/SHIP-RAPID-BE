import { Router } from 'express';
import { requireAuth, requireRole } from '../middlewares/authMiddleware';
import { ROLES } from '../constants/roles';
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
router.use(requireAuth, requireRole(ROLES.ADMIN));

router.get('/',              listDeliveryTypes);
router.get('/:key',          getDeliveryType);
router.patch('/:key',        updateDeliveryType);

// Serviceable pincodes for a delivery type
router.get('/:key/pincodes',           listPincodes);
router.post('/:key/pincodes',          addPincode);
router.patch('/:key/pincodes/:pincode', updatePincode);
router.delete('/:key/pincodes/:pincode', removePincode);

export default router;

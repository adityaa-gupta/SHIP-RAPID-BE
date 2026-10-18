import { Router } from 'express';
import { requireAuth, requireRole } from '../middlewares/authMiddleware';
import { ROLES } from '../constants/roles';
import {
  listPartners,
  createPartner,
  updatePartner,
  toggleActive,
  deletePartner,
} from '../controllers/deliveryPartnerController';

const router = Router();

router.use(requireAuth, requireRole(ROLES.ADMIN));

router.get('/',        listPartners);
router.post('/',       createPartner);
router.patch('/:id',   updatePartner);
router.patch('/:id/toggle', toggleActive);
router.delete('/:id',  deletePartner);

export default router;

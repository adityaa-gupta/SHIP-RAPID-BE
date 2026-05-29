import { Router } from 'express';
import { requireAuth, requireRole } from '../middlewares/authMiddleware';
import { ROLES } from '../constants/roles';
import {
  listRateCards,
  getRateCard,
  createRateCard,
  updateRateCard,
  deleteRateCard,
  addZone,
  updateZone,
  removeZone,
} from '../controllers/rateCardController';

const router = Router();
router.use(requireAuth, requireRole(ROLES.ADMIN));

router.get('/',    listRateCards);
router.post('/',   createRateCard);
router.get('/:id', getRateCard);
router.put('/:id', updateRateCard);
router.delete('/:id', deleteRateCard);

// Zone management within a rate card
router.post('/:id/zones',                addZone);
router.put('/:id/zones/:zoneName',       updateZone);
router.delete('/:id/zones/:zoneName',    removeZone);

export default router;

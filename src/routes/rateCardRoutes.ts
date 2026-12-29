import { Router } from 'express';
import { requireAuth, requireAdminPanel, requirePermission } from '../middlewares/authMiddleware';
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
router.use(requireAuth, requireAdminPanel);

router.get('/',    requirePermission('rate_cards.view'), listRateCards);
router.post('/',   requirePermission('rate_cards.create'), createRateCard);
router.get('/:id', requirePermission('rate_cards.view'), getRateCard);
router.put('/:id', requirePermission('rate_cards.update'), updateRateCard);
router.delete('/:id', requirePermission('rate_cards.delete'), deleteRateCard);

// Zone management within a rate card
router.post('/:id/zones',                requirePermission('rate_cards.update'), addZone);
router.put('/:id/zones/:zoneName',       requirePermission('rate_cards.update'), updateZone);
router.delete('/:id/zones/:zoneName',    requirePermission('rate_cards.update'), removeZone);

export default router;

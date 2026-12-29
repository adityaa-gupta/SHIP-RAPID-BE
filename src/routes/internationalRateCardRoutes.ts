import { Router } from 'express';
import { requireAuth, requireAdminPanel, requirePermission } from '../middlewares/authMiddleware';
import { ROLES } from '../constants/roles';
import {
  listIntlRateCards,
  getIntlRateCard,
  createIntlRateCard,
  updateIntlRateCard,
  setIntlRateCardActive,
  deleteIntlRateCard,
  getIntlQuotes,
  getServiceableCountries,
  listOda,
  createOda,
  deleteOda,
} from '../controllers/internationalRateCardController';

// ── Admin management router → mounted at /api/v1/admin/international-rate-cards ──
export const intlRateCardAdminRouter = Router();
intlRateCardAdminRouter.use(requireAuth, requireAdminPanel);

intlRateCardAdminRouter.get('/',    requirePermission('intl_rate_cards.view'), listIntlRateCards);
intlRateCardAdminRouter.post('/',   requirePermission('intl_rate_cards.create'), createIntlRateCard);
intlRateCardAdminRouter.get('/:id', requirePermission('intl_rate_cards.view'), getIntlRateCard);
intlRateCardAdminRouter.put('/:id', requirePermission('intl_rate_cards.update'), updateIntlRateCard);
intlRateCardAdminRouter.patch('/:id/active', requirePermission('intl_rate_cards.update'), setIntlRateCardActive);
intlRateCardAdminRouter.delete('/:id', requirePermission('intl_rate_cards.delete'), deleteIntlRateCard);

// ── ODA master router → mounted at /api/v1/admin/international-oda ──
export const intlOdaAdminRouter = Router();
intlOdaAdminRouter.use(requireAuth, requireAdminPanel);
intlOdaAdminRouter.get('/',     requirePermission('oda.view'), listOda);
intlOdaAdminRouter.post('/',    requirePermission('oda.create'), createOda);
intlOdaAdminRouter.delete('/:id', requirePermission('oda.delete'), deleteOda);

// ── Quotes router (client + admin) → mounted at /api/v1/orders/international ──
export const intlQuotesRouter = Router();
// Clients price their own orders; admin-panel users need to be able to place orders.
intlQuotesRouter.use(requireAuth, (req, res, next) => {
  if (req.user!.role === ROLES.END_CLIENT) { next(); return; }
  void requireAdminPanel(req, res, () => requirePermission('orders.create')(req, res, next));
});
intlQuotesRouter.post('/quotes', getIntlQuotes);
intlQuotesRouter.get('/countries', getServiceableCountries);

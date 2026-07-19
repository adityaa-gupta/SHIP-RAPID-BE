import { Router } from 'express';
import { requireAuth, requireRole } from '../middlewares/authMiddleware';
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
intlRateCardAdminRouter.use(requireAuth, requireRole(ROLES.ADMIN));

intlRateCardAdminRouter.get('/',    listIntlRateCards);
intlRateCardAdminRouter.post('/',   createIntlRateCard);
intlRateCardAdminRouter.get('/:id', getIntlRateCard);
intlRateCardAdminRouter.put('/:id', updateIntlRateCard);
intlRateCardAdminRouter.patch('/:id/active', setIntlRateCardActive);
intlRateCardAdminRouter.delete('/:id', deleteIntlRateCard);

// ── ODA master router → mounted at /api/v1/admin/international-oda ──
export const intlOdaAdminRouter = Router();
intlOdaAdminRouter.use(requireAuth, requireRole(ROLES.ADMIN));
intlOdaAdminRouter.get('/',     listOda);
intlOdaAdminRouter.post('/',    createOda);
intlOdaAdminRouter.delete('/:id', deleteOda);

// ── Quotes router (client + admin) → mounted at /api/v1/orders/international ──
export const intlQuotesRouter = Router();
intlQuotesRouter.use(requireAuth);
intlQuotesRouter.post('/quotes', getIntlQuotes);
intlQuotesRouter.get('/countries', getServiceableCountries);

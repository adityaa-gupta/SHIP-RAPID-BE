import mongoose from 'mongoose';
import { InternationalRateCard, IInternationalRateCard } from '../models/internationalRateCardModel';
import { AppError } from '../lib/AppError';
import { AuditLog } from '../models/auditLogModel';
import { AUDIT_ACTIONS } from '../constants/auditActions';
import {
  CreateIntlRateCardInput,
  UpdateIntlRateCardInput,
  IntlQuotesInput,
} from '../validators/internationalRateCardValidator';
import { calculateInternationalFreight } from '../lib/internationalFreightCalculator';
import { canonicalCountry } from '../lib/intlZoneResolver';
import odaService from './internationalOdaService';

const toPublic = (c: IInternationalRateCard) => ({
  id:            String(c._id),
  name:          c.name,
  partner:       c.partner,
  courierId:     c.courierId ? String(c.courierId) : null,
  description:   c.description,
  currency:      c.currency,
  isActive:      c.isActive,
  isDefault:     c.isDefault,
  effectiveFrom: c.effectiveFrom,
  effectiveTo:   c.effectiveTo,
  volumetricDivisor: c.volumetricDivisor,
  zones:         c.zones,
  products:      c.products,
  weightSlabs:   c.weightSlabs,
  rateMatrix:    c.rateMatrix,
  allInclusive:  c.allInclusive,
  fuelSurchargePercent: c.fuelSurchargePercent,
  gstPercent:    c.gstPercent,
  pss:                 c.pss,
  goGreen:             c.goGreen,
  commercialClearance: c.commercialClearance,
  csbVCharge:          c.csbVCharge,
  oddDimension:        c.oddDimension,
  usInboundFee:        c.usInboundFee,
  addressCorrection:   c.addressCorrection,
  createdAt:     c.createdAt,
  updatedAt:     c.updatedAt,
});

// Summary shape for the list page (omits the heavy rateMatrix).
const toSummary = (c: IInternationalRateCard) => ({
  id:            String(c._id),
  name:          c.name,
  partner:       c.partner,
  currency:      c.currency,
  isActive:      c.isActive,
  isDefault:     c.isDefault,
  effectiveFrom: c.effectiveFrom,
  effectiveTo:   c.effectiveTo,
  products:      c.products,
  zoneCount:     c.zones.length,
  createdAt:     c.createdAt,
  updatedAt:     c.updatedAt,
});

const writeAudit = (action: string, adminId: string, cardId: string, details: Record<string, unknown>) =>
  AuditLog.create({
    action,
    performedBy: new mongoose.Types.ObjectId(adminId),
    targetId: new mongoose.Types.ObjectId(cardId),
    targetModel: 'InternationalRateCard',
    details,
  });

class InternationalRateCardService {
  async list(partner?: string, activeOnly?: boolean) {
    const filter: Record<string, unknown> = { deletedAt: null };
    if (partner) filter.partner = partner;
    if (activeOnly) filter.isActive = true;
    const cards = await InternationalRateCard.find(filter).sort({ partner: 1, effectiveFrom: -1 });
    return cards.map(toSummary);
  }

  async getById(id: string) {
    const c = await InternationalRateCard.findOne({ _id: id, deletedAt: null });
    if (!c) throw AppError.notFound('International rate card');
    return toPublic(c);
  }

  async create(data: CreateIntlRateCardInput, adminId: string) {
    const conflict = await InternationalRateCard.findOne({ name: data.name, deletedAt: null });
    if (conflict) throw AppError.conflict('A rate card with this name already exists');
    const c = await InternationalRateCard.create(data);
    await writeAudit(AUDIT_ACTIONS.INTL_RATE_CARD_CREATED, adminId, String(c._id), { name: c.name, partner: c.partner });
    return toPublic(c);
  }

  async update(id: string, data: UpdateIntlRateCardInput, adminId: string) {
    if (data.name) {
      const conflict = await InternationalRateCard.findOne({ name: data.name, _id: { $ne: id }, deletedAt: null });
      if (conflict) throw AppError.conflict('A rate card with this name already exists');
    }
    const c = await InternationalRateCard.findOneAndUpdate(
      { _id: id, deletedAt: null },
      { $set: data },
      { new: true },
    );
    if (!c) throw AppError.notFound('International rate card');
    await writeAudit(AUDIT_ACTIONS.INTL_RATE_CARD_UPDATED, adminId, id, { fields: Object.keys(data) });
    return toPublic(c);
  }

  async setActive(id: string, isActive: boolean, adminId: string) {
    const card = await InternationalRateCard.findOne({ _id: id, deletedAt: null });
    if (!card) throw AppError.notFound('International rate card');

    // Activating a card deactivates any other currently-active card for the same partner.
    if (isActive) {
      await InternationalRateCard.updateMany(
        { partner: card.partner, _id: { $ne: id }, isActive: true, deletedAt: null },
        { $set: { isActive: false } },
      );
    }
    card.isActive = isActive;
    await card.save();
    await writeAudit(AUDIT_ACTIONS.INTL_RATE_CARD_ACTIVATED, adminId, id, { isActive });
    return toPublic(card);
  }

  async softDelete(id: string, adminId: string) {
    const c = await InternationalRateCard.findOneAndUpdate(
      { _id: id, deletedAt: null },
      { $set: { deletedAt: new Date(), isActive: false } },
      { new: true },
    );
    if (!c) throw AppError.notFound('International rate card');
    await writeAudit(AUDIT_ACTIONS.INTL_RATE_CARD_DELETED, adminId, id, { name: c.name });
    return { deleted: true };
  }

  /** All active cards valid at `atDate`, optionally filtered by partner. */
  async getActiveCardsForDate(atDate = new Date(), partner?: string) {
    const filter: Record<string, unknown> = {
      isActive: true,
      deletedAt: null,
      effectiveFrom: { $lte: atDate },
      $or: [{ effectiveTo: null }, { effectiveTo: { $gte: atDate } }],
    };
    if (partner) filter.partner = partner;
    return InternationalRateCard.find(filter);
  }

  /**
   * Compare-then-select core: price a single shipment against every applicable card.
   * Returns quotes sorted cheapest-first plus an `unpriced` list explaining any card
   * that couldn't produce a quote.
   */
  async quoteAll(input: IntlQuotesInput) {
    const cards = await this.getActiveCardsForDate(new Date(), input.partner ?? undefined);

    const quotes: Array<Record<string, unknown>> = [];
    const unpriced: Array<{ partner: string; rateCardId: string; name: string; reason: string }> = [];

    // Cache ODA lookups per partner+country (multiple cards may share a partner).
    const odaCache = new Map<string, (p?: string | null) => number>();

    for (const card of cards) {
      const cacheKey = `${card.partner}:${input.destinationCountry.trim().toLowerCase()}`;
      let odaLookup = odaCache.get(cacheKey);
      if (!odaLookup) {
        odaLookup = await odaService.buildLookup(card.partner, input.destinationCountry);
        odaCache.set(cacheKey, odaLookup);
      }

      // Which products to quote: the requested one (if the card offers it) or all of them.
      const products = input.product
        ? (card.products.includes(input.product) ? [input.product] : [])
        : card.products;

      let priced = false;
      let lastReason = 'destination country not mapped to any zone';

      for (const product of products) {
        const result = calculateInternationalFreight(
          {
            destinationCountry:        input.destinationCountry,
            destinationPostcode:       input.destinationPostcode ?? null,
            product,
            weightGrams:               input.weightGrams,
            lengthCm:                  input.lengthCm ?? null,
            widthCm:                   input.widthCm ?? null,
            heightCm:                  input.heightCm ?? null,
            isCommercial:              input.isCommercial,
            shipmentType:              input.shipmentType ?? null,
            hasOddDimension:           input.hasOddDimension,
            addressCorrectionRequired: input.addressCorrectionRequired,
          },
          card,
          odaLookup,
        );

        if (result.ok) {
          priced = true;
          quotes.push({
            rateCardId: String(card._id),
            name:       card.name,
            ...result.breakdown,
          });
        } else {
          lastReason = result.reason;
        }
      }

      if (!priced) {
        unpriced.push({
          partner: card.partner,
          rateCardId: String(card._id),
          name: card.name,
          reason: products.length === 0 ? `card does not offer product '${input.product}'` : lastReason,
        });
      }
    }

    quotes.sort((a, b) => (a.total as number) - (b.total as number));
    return { quotes, unpriced };
  }

  /**
   * Distinct destination countries serviceable across all active cards — powers
   * the booking/rate-comparison country dropdown so input always matches seeded data.
   */
  async listServiceableCountries(): Promise<string[]> {
    const cards = await this.getActiveCardsForDate();
    const byKey = new Map<string, string>(); // canonical key → display spelling (first seen)
    for (const card of cards) {
      for (const zone of card.zones) {
        for (const country of zone.countries) {
          const display = country.trim();
          if (!display) continue;
          const key = canonicalCountry(display);
          if (!byKey.has(key)) byKey.set(key, display);
        }
      }
    }
    return [...byKey.values()].sort((a, b) => a.localeCompare(b));
  }
}

export default new InternationalRateCardService();

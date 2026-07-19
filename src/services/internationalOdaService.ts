import { InternationalOdaPincode, IInternationalOdaPincode } from '../models/internationalOdaModel';
import { AppError } from '../lib/AppError';
import { IntlPartner } from '../constants/internationalRates';
import { CreateOdaInput } from '../validators/internationalRateCardValidator';

const toPublic = (o: IInternationalOdaPincode) => ({
  id:         String(o._id),
  partner:    o.partner,
  country:    o.country,
  postalCode: o.postalCode,
  charge:     o.charge,
  isActive:   o.isActive,
  createdAt:  o.createdAt,
});

class InternationalOdaService {
  async list(partner?: string) {
    const filter: Record<string, unknown> = { deletedAt: null };
    if (partner) filter.partner = partner;
    const rows = await InternationalOdaPincode.find(filter).sort({ country: 1, postalCode: 1 });
    return rows.map(toPublic);
  }

  async create(data: CreateOdaInput) {
    const row = await InternationalOdaPincode.create(data);
    return toPublic(row);
  }

  async softDelete(id: string) {
    const row = await InternationalOdaPincode.findOneAndUpdate(
      { _id: id, deletedAt: null },
      { $set: { deletedAt: new Date(), isActive: false } },
      { new: true },
    );
    if (!row) throw AppError.notFound('ODA pincode');
    return { deleted: true };
  }

  /**
   * Build a fast (postalCode → charge) lookup for one partner+country.
   * Used to inject an in-memory OdaLookup into the calculator so it stays pure.
   */
  async buildLookup(partner: IntlPartner, country: string): Promise<(postalCode?: string | null) => number> {
    const rows = await InternationalOdaPincode.find({
      partner,
      country: new RegExp(`^${country.trim()}$`, 'i'),
      isActive: true,
      deletedAt: null,
    }).lean();

    const map = new Map<string, number>();
    for (const r of rows) map.set(r.postalCode.trim().toLowerCase(), r.charge);

    return (postalCode?: string | null): number => {
      if (!postalCode) return 0;
      return map.get(postalCode.trim().toLowerCase()) ?? 0;
    };
  }
}

export default new InternationalOdaService();

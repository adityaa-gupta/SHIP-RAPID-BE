import { RateCard, IRateCard } from '../models/rateCardModel';
import { AppError } from '../lib/AppError';
import { CreateRateCardInput, UpdateRateCardInput, ZoneInput } from '../validators/rateCardValidator';

const toPublic = (rc: IRateCard) => ({
  id:           String(rc._id),
  name:         rc.name,
  description:  rc.description,
  isActive:     rc.isActive,
  rateCardType: rc.rateCardType,
  zones:        rc.zones,
  zoneMatrix:   rc.zoneMatrix,

  codChargeType:  rc.codChargeType,
  codChargeValue: rc.codChargeValue,
  codChargeMin:   rc.codChargeMin,
  codChargeMax:   rc.codChargeMax,
  rtoPercent:     rc.rtoPercent,

  hpJkNeSurcharge:     rc.hpJkNeSurcharge,
  minFreightPerDocket: rc.minFreightPerDocket,
  docketCharges:       rc.docketCharges,
  fovPercent:          rc.fovPercent,
  fovMin:              rc.fovMin,
  greenTaxPerKg:       rc.greenTaxPerKg,
  greenTaxMin:         rc.greenTaxMin,
  fuelSurchargePercent:rc.fuelSurchargePercent,
  oda1PerKg:           rc.oda1PerKg,
  oda1Min:             rc.oda1Min,
  oda2PerKg:           rc.oda2PerKg,
  oda2Min:             rc.oda2Min,
  handlingPerKg:       rc.handlingPerKg,
  mallDeliveryPerKg:   rc.mallDeliveryPerKg,
  mallDeliveryMin:     rc.mallDeliveryMin,
  csdDeliveryPerKg:    rc.csdDeliveryPerKg,
  csdMin:              rc.csdMin,
  higherFloorPerKg:    rc.higherFloorPerKg,
  higherFloorFlat:     rc.higherFloorFlat,
  reAttemptPerKg:      rc.reAttemptPerKg,
  reAttemptFlat:       rc.reAttemptFlat,
  demurragePerKg:      rc.demurragePerKg,
  demurrageMin:        rc.demurrageMin,

  rvpBaseFee:   rc.rvpBaseFee,
  qcChargeFlat: rc.qcChargeFlat,
  isDefault:    rc.isDefault,
  courierId:    rc.courierId,
  endClientId: rc.endClientId,
  createdAt:   rc.createdAt,
  updatedAt:   rc.updatedAt,
});

class RateCardService {
  async list() {
    const cards = await RateCard.find({ deletedAt: null }).sort({ createdAt: -1 });
    return cards.map(toPublic);
  }

  async getById(id: string) {
    const rc = await RateCard.findOne({ _id: id, deletedAt: null });
    if (!rc) throw AppError.notFound('Rate card');
    return toPublic(rc);
  }

  async create(data: CreateRateCardInput) {
    const conflict = await RateCard.findOne({ name: data.name, deletedAt: null });
    if (conflict) throw AppError.conflict('A rate card with this name already exists');
    const rc = await RateCard.create(data);
    return toPublic(rc);
  }

  async update(id: string, data: UpdateRateCardInput) {
    if (data.name) {
      const conflict = await RateCard.findOne({ name: data.name, _id: { $ne: id }, deletedAt: null });
      if (conflict) throw AppError.conflict('A rate card with this name already exists');
    }
    const rc = await RateCard.findOneAndUpdate(
      { _id: id, deletedAt: null },
      { $set: data },
      { new: true },
    );
    if (!rc) throw AppError.notFound('Rate card');
    return toPublic(rc);
  }

  async softDelete(id: string) {
    const rc = await RateCard.findOneAndUpdate(
      { _id: id, deletedAt: null },
      { $set: { deletedAt: new Date(), isActive: false } },
      { new: true },
    );
    if (!rc) throw AppError.notFound('Rate card');
    return { deleted: true };
  }

  async addZone(id: string, data: ZoneInput) {
    const rc = await RateCard.findOne({ _id: id, deletedAt: null });
    if (!rc) throw AppError.notFound('Rate card');

    const exists = rc.zones.some(z => z.name === data.name);
    if (exists) throw AppError.conflict(`Zone '${data.name}' already exists in this rate card`);

    rc.zones.push(data);

    // Expand matrix: add new zone row and column with 0 for all existing zones
    const matrix = (rc.zoneMatrix as Record<string, Record<string, number>>) || {};
    matrix[data.name] = {};
    for (const existing of rc.zones) {
      matrix[existing.name] = matrix[existing.name] || {};
      matrix[existing.name][data.name] = 0;
      matrix[data.name][existing.name] = 0;
    }
    rc.zoneMatrix = matrix;
    rc.markModified('zoneMatrix');

    await rc.save();
    return toPublic(rc);
  }

  async updateZone(id: string, zoneName: string, data: ZoneInput) {
    const rc = await RateCard.findOne({ _id: id, deletedAt: null });
    if (!rc) throw AppError.notFound('Rate card');

    const idx = rc.zones.findIndex(z => z.name === zoneName);
    if (idx === -1) throw AppError.notFound(`Zone '${zoneName}'`);

    // If zone is being renamed, check for conflict and rename in matrix
    const newName = data.name;
    if (newName !== zoneName) {
      const conflict = rc.zones.some((z, i) => i !== idx && z.name === newName);
      if (conflict) throw AppError.conflict(`Zone '${newName}' already exists in this rate card`);

      // Rename in matrix
      const matrix = (rc.zoneMatrix as Record<string, Record<string, number>>) || {};
      const oldRow = matrix[zoneName] || {};
      delete matrix[zoneName];
      const renamedRow: Record<string, number> = {};
      for (const [k, v] of Object.entries(oldRow)) {
        renamedRow[k === zoneName ? newName : k] = v;
      }
      matrix[newName] = renamedRow;
      for (const row of Object.values(matrix)) {
        if (zoneName in row) {
          (row as Record<string, number>)[newName] = (row as Record<string, number>)[zoneName];
          delete (row as Record<string, number>)[zoneName];
        }
      }
      rc.zoneMatrix = matrix;
      rc.markModified('zoneMatrix');
    }

    rc.zones[idx] = data;
    rc.markModified('zones');
    await rc.save();
    return toPublic(rc);
  }

  async removeZone(id: string, zoneName: string) {
    const rc = await RateCard.findOne({ _id: id, deletedAt: null });
    if (!rc) throw AppError.notFound('Rate card');

    const idx = rc.zones.findIndex(z => z.name === zoneName);
    if (idx === -1) throw AppError.notFound(`Zone '${zoneName}'`);

    rc.zones.splice(idx, 1);
    rc.markModified('zones');

    // Remove zone from matrix
    const matrix = (rc.zoneMatrix as Record<string, Record<string, number>>) || {};
    delete matrix[zoneName];
    for (const row of Object.values(matrix)) {
      delete (row as Record<string, number>)[zoneName];
    }
    rc.zoneMatrix = matrix;
    rc.markModified('zoneMatrix');

    await rc.save();
    return toPublic(rc);
  }
}

export default new RateCardService();

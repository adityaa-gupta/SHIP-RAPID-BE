import { DeliveryTypeModel, IDeliveryType } from '../models/deliveryTypeModel';
import { DeliveryTypePincode } from '../models/deliveryTypePincodeModel';
import { Pincode } from '../models/pincodeModel';
import { AppError } from '../lib/AppError';
import type { UpdateDeliveryTypeInput, AddPincodeInput, UpdatePincodeInput } from '../validators/deliveryTypeValidator';

const toPublic = (dt: IDeliveryType) => ({
  key:         dt.key,
  name:        dt.name,
  description: dt.description,
  isActive:    dt.isActive,
  config:      dt.config,
  createdAt:   dt.createdAt,
  updatedAt:   dt.updatedAt,
});

class DeliveryTypeService {
  async list() {
    const types = await DeliveryTypeModel.find({ deletedAt: null }).sort({ key: 1 });
    return types.map(toPublic);
  }

  async getByKey(key: string) {
    const dt = await DeliveryTypeModel.findOne({ key, deletedAt: null });
    if (!dt) throw AppError.notFound('Delivery type');
    return toPublic(dt);
  }

  async update(key: string, data: UpdateDeliveryTypeInput) {
    const update: Record<string, unknown> = {};
    if (data.isActive    !== undefined) update.isActive    = data.isActive;
    if (data.description !== undefined) update.description = data.description;
    if (data.config) {
      if (data.config.maxWeightKg !== undefined) update['config.maxWeightKg'] = data.config.maxWeightKg ?? null;
      if (data.config.minWeightKg !== undefined) update['config.minWeightKg'] = data.config.minWeightKg ?? null;
    }
    const dt = await DeliveryTypeModel.findOneAndUpdate(
      { key, deletedAt: null },
      { $set: update },
      { new: true },
    );
    if (!dt) throw AppError.notFound('Delivery type');
    return toPublic(dt);
  }

  // ── Pincode management ──

  async listPincodes(key: string, page: number, limit: number, search?: string, status?: 'active' | 'inactive') {
    await this.getByKey(key); // ensures key exists

    const filter: Record<string, unknown> = { deliveryTypeKey: key, deletedAt: null };
    if (status === 'active')   filter.isActive = true;
    if (status === 'inactive') filter.isActive = false;
    if (search) {
      const re = new RegExp(search, 'i');
      filter.$or = [{ pincode: re }, { state: re }, { city: re }, { district: re }];
    }

    const [data, total] = await Promise.all([
      DeliveryTypePincode.find(filter)
        .sort({ pincode: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      DeliveryTypePincode.countDocuments(filter),
    ]);

    return {
      data: data.map(p => ({
        pincode:        p.pincode,
        state:          p.state,
        city:           p.city,
        district:       p.district,
        isActive:       p.isActive,
        serviceability: (p.serviceability as string) ?? 'FM + LM',
        prepaid:        p.prepaid ?? true,
        cod:            p.cod ?? false,
        fmCenter:       p.fmCenter ?? '',
        lmCenter:       p.lmCenter ?? '',
      })),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async addPincode(key: string, data: AddPincodeInput) {
    await this.getByKey(key);

    // Check already exists (including soft-deleted — restore it)
    const existing = await DeliveryTypePincode.findOne({ deliveryTypeKey: key, pincode: data.pincode });
    if (existing) {
      if (!existing.deletedAt && existing.isActive) {
        throw AppError.conflict('This pincode is already in the serviceability list');
      }
      // Restore / reactivate
      existing.deletedAt = null;
      existing.isActive  = true;
      await existing.save();
      return { pincode: existing.pincode, state: existing.state, city: existing.city, district: existing.district, isActive: true };
    }

    // Look up pincode details from pincodes collection
    const pin = await Pincode.findOne({ pincode: data.pincode });
    if (!pin) throw AppError.badRequest('Pincode not found in the system. Please seed it first.');

    const record = await DeliveryTypePincode.create({
      deliveryTypeKey: key,
      pincode:         pin.pincode,
      state:           pin.state,
      city:            pin.city,
      district:        pin.district,
      isActive:        true,
    });

    return { pincode: record.pincode, state: record.state, city: record.city, district: record.district, isActive: true };
  }

  async updatePincode(key: string, pincode: string, data: UpdatePincodeInput) {
    const record = await DeliveryTypePincode.findOne({ deliveryTypeKey: key, pincode, deletedAt: null });
    if (!record) throw AppError.notFound('Pincode in serviceability list');
    if (data.isActive       !== undefined) record.isActive       = data.isActive;
    if (data.serviceability !== undefined) record.serviceability = data.serviceability;
    if (data.prepaid        !== undefined) record.prepaid        = data.prepaid;
    if (data.cod            !== undefined) record.cod            = data.cod;
    if (data.fmCenter       !== undefined) record.fmCenter       = data.fmCenter;
    if (data.lmCenter       !== undefined) record.lmCenter       = data.lmCenter;
    await record.save();
    return {
      pincode:        record.pincode,
      isActive:       record.isActive,
      serviceability: record.serviceability,
      prepaid:        record.prepaid,
      cod:            record.cod,
      fmCenter:       record.fmCenter,
      lmCenter:       record.lmCenter,
    };
  }

  async removePincode(key: string, pincode: string) {
    const record = await DeliveryTypePincode.findOne({ deliveryTypeKey: key, pincode, deletedAt: null });
    if (!record) throw AppError.notFound('Pincode in serviceability list');
    record.deletedAt = new Date();
    await record.save();
    return { removed: true };
  }
}

export default new DeliveryTypeService();

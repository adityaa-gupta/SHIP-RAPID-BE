import { Request, Response } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { DeliveryPartner } from '../models/deliveryPartnerModel';
import { Order } from '../models/orderModel';
import { AuditLog } from '../models/auditLogModel';
import { AUDIT_ACTIONS } from '../constants/auditActions';
import { DELIVERY_TYPES } from '../constants/deliveryTypes';
import { encryptJson } from '../lib/crypto';
import { successResponse, errorResponse } from '../helpers/responseHelper';
import { AppError } from '../lib/AppError';

const createSchema = z.object({
  name:                z.string().min(1).trim(),
  code:                z.string().min(1).trim().toLowerCase(),
  supportedOrderTypes: z.array(z.enum(DELIVERY_TYPES)).default([]),
  baseUrl:             z.string().url().nullish(),
  apiToken:            z.string().nullish(),          // plaintext → encrypted on save
  preferredCouriers:   z.array(z.string().trim()).default([]),
  hasApi:              z.boolean().default(true),
  isActive:            z.boolean().default(true),
});

const updateSchema = createSchema.partial();

function toPublic(p: InstanceType<typeof DeliveryPartner>, orderCount = 0) {
  return {
    id:                  String(p._id),
    name:                p.name,
    code:                p.code,
    isActive:            p.isActive,
    supportedOrderTypes: p.supportedOrderTypes,
    baseUrl:             p.baseUrl,
    preferredCouriers:   p.preferredCouriers,
    hasApi:              p.hasApi,
    orderCount,
    createdAt:           p.createdAt,
    updatedAt:           p.updatedAt,
  };
}

export const listPartners = async (_req: Request, res: Response): Promise<void> => {
  try {
    const partners = await DeliveryPartner.find({ deletedAt: null }).sort({ createdAt: -1 });

    const ids = partners.map(p => p._id);
    const counts = await Order.aggregate([
      { $match: { assignedPartnerId: { $in: ids }, deletedAt: null } },
      { $group: { _id: '$assignedPartnerId', count: { $sum: 1 } } },
    ]);
    const countMap: Record<string, number> = {};
    for (const c of counts) countMap[String(c._id)] = c.count;

    successResponse(res, { partners: partners.map(p => toPublic(p, countMap[String(p._id)] ?? 0)) });
  } catch (err) {
    errorResponse(res, 'INTERNAL_SERVER_ERROR', 'Failed to list delivery partners', null, 500);
  }
};

export const createPartner = async (req: Request, res: Response): Promise<void> => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) { errorResponse(res, 'VALIDATION_FAILED', 'Invalid input', parsed.error.format(), 400); return; }

  try {
    const existing = await DeliveryPartner.findOne({ code: parsed.data.code, deletedAt: null });
    if (existing) { errorResponse(res, 'CONFLICT', `A partner with code '${parsed.data.code}' already exists`, null, 409); return; }

    const { apiToken, ...rest } = parsed.data;
    const credentials = apiToken ? encryptJson({ token: apiToken }) : null;

    const partner = await DeliveryPartner.create({ ...rest, credentials });

    await AuditLog.create({
      action: AUDIT_ACTIONS.PARTNER_CREATED,
      performedBy: new mongoose.Types.ObjectId(req.user!.id),
      targetId: partner._id,
      targetModel: 'DeliveryPartner',
      details: { name: partner.name, code: partner.code },
    });

    successResponse(res, { partner: toPublic(partner) }, null, 201);
  } catch (err) {
    if (err instanceof AppError) { errorResponse(res, err.code, err.message, null, err.statusCode); return; }
    errorResponse(res, 'INTERNAL_SERVER_ERROR', 'Failed to create delivery partner', null, 500);
  }
};

export const updatePartner = async (req: Request, res: Response): Promise<void> => {
  const parsed = updateSchema.safeParse(req.body);
  if (!parsed.success) { errorResponse(res, 'VALIDATION_FAILED', 'Invalid input', parsed.error.format(), 400); return; }

  try {
    const partner = await DeliveryPartner.findOne({ _id: req.params.id, deletedAt: null });
    if (!partner) { errorResponse(res, 'NOT_FOUND', 'Delivery partner not found', null, 404); return; }

    const { apiToken, ...rest } = parsed.data;
    Object.assign(partner, rest);
    if (apiToken) partner.credentials = encryptJson({ token: apiToken });
    await partner.save();

    await AuditLog.create({
      action: AUDIT_ACTIONS.PARTNER_UPDATED,
      performedBy: new mongoose.Types.ObjectId(req.user!.id),
      targetId: partner._id,
      targetModel: 'DeliveryPartner',
      details: rest,
    });

    successResponse(res, { partner: toPublic(partner) });
  } catch (err) {
    if (err instanceof AppError) { errorResponse(res, err.code, err.message, null, err.statusCode); return; }
    errorResponse(res, 'INTERNAL_SERVER_ERROR', 'Failed to update delivery partner', null, 500);
  }
};

export const toggleActive = async (req: Request, res: Response): Promise<void> => {
  try {
    const partner = await DeliveryPartner.findOne({ _id: req.params.id, deletedAt: null });
    if (!partner) { errorResponse(res, 'NOT_FOUND', 'Delivery partner not found', null, 404); return; }

    partner.isActive = !partner.isActive;
    await partner.save();

    await AuditLog.create({
      action: AUDIT_ACTIONS.PARTNER_UPDATED,
      performedBy: new mongoose.Types.ObjectId(req.user!.id),
      targetId: partner._id,
      targetModel: 'DeliveryPartner',
      details: { isActive: partner.isActive },
    });

    successResponse(res, { partner: toPublic(partner) });
  } catch (err) {
    errorResponse(res, 'INTERNAL_SERVER_ERROR', 'Failed to toggle partner status', null, 500);
  }
};

export const deletePartner = async (req: Request, res: Response): Promise<void> => {
  try {
    const partner = await DeliveryPartner.findOne({ _id: req.params.id, deletedAt: null });
    if (!partner) { errorResponse(res, 'NOT_FOUND', 'Delivery partner not found', null, 404); return; }

    partner.deletedAt = new Date();
    await partner.save();

    await AuditLog.create({
      action: AUDIT_ACTIONS.PARTNER_DELETED,
      performedBy: new mongoose.Types.ObjectId(req.user!.id),
      targetId: partner._id,
      targetModel: 'DeliveryPartner',
      details: { name: partner.name, code: partner.code },
    });

    successResponse(res, { message: 'Delivery partner deleted' });
  } catch (err) {
    errorResponse(res, 'INTERNAL_SERVER_ERROR', 'Failed to delete delivery partner', null, 500);
  }
};

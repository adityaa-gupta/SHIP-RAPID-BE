import { Request, Response } from 'express';
import mongoose from 'mongoose';
import intlRateCardService from '../services/internationalRateCardService';
import intlOdaService from '../services/internationalOdaService';
import { successResponse, errorResponse } from '../helpers/responseHelper';
import { AppError } from '../lib/AppError';
import { AuditLog } from '../models/auditLogModel';
import { AUDIT_ACTIONS } from '../constants/auditActions';
import {
  createIntlRateCardSchema,
  updateIntlRateCardSchema,
  setActiveSchema,
  intlQuotesSchema,
  createOdaSchema,
} from '../validators/internationalRateCardValidator';

const handleError = (res: Response, error: unknown, ctx: string): Response => {
  if (error instanceof AppError) {
    return errorResponse(res, error.code, error.message, error.details, error.statusCode);
  }
  console.error(`${ctx}:`, error);
  return errorResponse(res, 'INTERNAL_SERVER_ERROR', 'An unexpected error occurred', null, 500);
};

// ── Rate cards ────────────────────────────────────────────────────────────────

export const listIntlRateCards = async (req: Request, res: Response): Promise<void> => {
  try {
    const partner = req.query.partner ? String(req.query.partner) : undefined;
    const activeOnly = req.query.active === 'true';
    const cards = await intlRateCardService.list(partner, activeOnly);
    successResponse(res, cards);
  } catch (e) { handleError(res, e, 'listIntlRateCards'); }
};

export const getIntlRateCard = async (req: Request, res: Response): Promise<void> => {
  try {
    const card = await intlRateCardService.getById(String(req.params.id));
    successResponse(res, card);
  } catch (e) { handleError(res, e, 'getIntlRateCard'); }
};

export const createIntlRateCard = async (req: Request, res: Response): Promise<void> => {
  const parsed = createIntlRateCardSchema.safeParse(req.body);
  if (!parsed.success) {
    errorResponse(res, 'VALIDATION_FAILED', 'Invalid input', parsed.error.format(), 400);
    return;
  }
  try {
    const card = await intlRateCardService.create(parsed.data, req.user!.id);
    successResponse(res, card, null, 201);
  } catch (e) { handleError(res, e, 'createIntlRateCard'); }
};

export const updateIntlRateCard = async (req: Request, res: Response): Promise<void> => {
  const parsed = updateIntlRateCardSchema.safeParse(req.body);
  if (!parsed.success) {
    errorResponse(res, 'VALIDATION_FAILED', 'Invalid input', parsed.error.format(), 400);
    return;
  }
  try {
    const card = await intlRateCardService.update(String(req.params.id), parsed.data, req.user!.id);
    successResponse(res, card);
  } catch (e) { handleError(res, e, 'updateIntlRateCard'); }
};

export const setIntlRateCardActive = async (req: Request, res: Response): Promise<void> => {
  const parsed = setActiveSchema.safeParse(req.body);
  if (!parsed.success) {
    errorResponse(res, 'VALIDATION_FAILED', 'Invalid input', parsed.error.format(), 400);
    return;
  }
  try {
    const card = await intlRateCardService.setActive(String(req.params.id), parsed.data.isActive, req.user!.id);
    successResponse(res, card);
  } catch (e) { handleError(res, e, 'setIntlRateCardActive'); }
};

export const deleteIntlRateCard = async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await intlRateCardService.softDelete(String(req.params.id), req.user!.id);
    successResponse(res, result);
  } catch (e) { handleError(res, e, 'deleteIntlRateCard'); }
};

// ── Quotes (compare-then-select) ──────────────────────────────────────────────

export const getIntlQuotes = async (req: Request, res: Response): Promise<void> => {
  const parsed = intlQuotesSchema.safeParse(req.body);
  if (!parsed.success) {
    errorResponse(res, 'VALIDATION_FAILED', 'Invalid input', parsed.error.format(), 400);
    return;
  }
  try {
    const result = await intlRateCardService.quoteAll(parsed.data);
    successResponse(res, result);
  } catch (e) { handleError(res, e, 'getIntlQuotes'); }
};

export const getServiceableCountries = async (_req: Request, res: Response): Promise<void> => {
  try {
    const countries = await intlRateCardService.listServiceableCountries();
    successResponse(res, countries);
  } catch (e) { handleError(res, e, 'getServiceableCountries'); }
};

// ── ODA master ────────────────────────────────────────────────────────────────

export const listOda = async (req: Request, res: Response): Promise<void> => {
  try {
    const partner = req.query.partner ? String(req.query.partner) : undefined;
    const rows = await intlOdaService.list(partner);
    successResponse(res, rows);
  } catch (e) { handleError(res, e, 'listOda'); }
};

export const createOda = async (req: Request, res: Response): Promise<void> => {
  const parsed = createOdaSchema.safeParse(req.body);
  if (!parsed.success) {
    errorResponse(res, 'VALIDATION_FAILED', 'Invalid input', parsed.error.format(), 400);
    return;
  }
  try {
    const row = await intlOdaService.create(parsed.data);
    await AuditLog.create({
      action: AUDIT_ACTIONS.INTL_ODA_CREATED,
      performedBy: new mongoose.Types.ObjectId(req.user!.id),
      targetId: new mongoose.Types.ObjectId(row.id),
      targetModel: 'InternationalOdaPincode',
      details: { partner: row.partner, country: row.country, postalCode: row.postalCode },
    });
    successResponse(res, row, null, 201);
  } catch (e) { handleError(res, e, 'createOda'); }
};

export const deleteOda = async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await intlOdaService.softDelete(String(req.params.id));
    await AuditLog.create({
      action: AUDIT_ACTIONS.INTL_ODA_DELETED,
      performedBy: new mongoose.Types.ObjectId(req.user!.id),
      targetId: new mongoose.Types.ObjectId(String(req.params.id)),
      targetModel: 'InternationalOdaPincode',
      details: null,
    });
    successResponse(res, result);
  } catch (e) { handleError(res, e, 'deleteOda'); }
};

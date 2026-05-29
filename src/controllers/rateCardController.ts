import { Request, Response } from 'express';
import rateCardService from '../services/rateCardService';
import { successResponse, errorResponse } from '../helpers/responseHelper';
import { createRateCardSchema, updateRateCardSchema, zoneSchema } from '../validators/rateCardValidator';
import { AppError } from '../lib/AppError';

const handleError = (res: Response, error: unknown, ctx: string): Response => {
  if (error instanceof AppError) {
    return errorResponse(res, error.code, error.message, error.details, error.statusCode);
  }
  console.error(`${ctx}:`, error);
  return errorResponse(res, 'INTERNAL_SERVER_ERROR', 'An unexpected error occurred', null, 500);
};

export const listRateCards = async (_req: Request, res: Response): Promise<void> => {
  try {
    const cards = await rateCardService.list();
    successResponse(res, cards);
  } catch (e) { handleError(res, e, 'listRateCards'); }
};

export const getRateCard = async (req: Request, res: Response): Promise<void> => {
  try {
    const card = await rateCardService.getById(String(req.params.id));
    successResponse(res, card);
  } catch (e) { handleError(res, e, 'getRateCard'); }
};

export const createRateCard = async (req: Request, res: Response): Promise<void> => {
  const parsed = createRateCardSchema.safeParse(req.body);
  if (!parsed.success) {
    errorResponse(res, 'VALIDATION_FAILED', 'Invalid input', parsed.error.format(), 400);
    return;
  }
  try {
    const card = await rateCardService.create(parsed.data);
    successResponse(res, card, null, 201);
  } catch (e) { handleError(res, e, 'createRateCard'); }
};

export const updateRateCard = async (req: Request, res: Response): Promise<void> => {
  const parsed = updateRateCardSchema.safeParse(req.body);
  if (!parsed.success) {
    errorResponse(res, 'VALIDATION_FAILED', 'Invalid input', parsed.error.format(), 400);
    return;
  }
  try {
    const card = await rateCardService.update(String(req.params.id), parsed.data);
    successResponse(res, card);
  } catch (e) { handleError(res, e, 'updateRateCard'); }
};

export const deleteRateCard = async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await rateCardService.softDelete(String(req.params.id));
    successResponse(res, result);
  } catch (e) { handleError(res, e, 'deleteRateCard'); }
};

export const addZone = async (req: Request, res: Response): Promise<void> => {
  const parsed = zoneSchema.safeParse(req.body);
  if (!parsed.success) {
    errorResponse(res, 'VALIDATION_FAILED', 'Invalid zone data', parsed.error.format(), 400);
    return;
  }
  try {
    const card = await rateCardService.addZone(String(req.params.id), parsed.data);
    successResponse(res, card, null, 201);
  } catch (e) { handleError(res, e, 'addZone'); }
};

export const updateZone = async (req: Request, res: Response): Promise<void> => {
  const parsed = zoneSchema.safeParse(req.body);
  if (!parsed.success) {
    errorResponse(res, 'VALIDATION_FAILED', 'Invalid zone data', parsed.error.format(), 400);
    return;
  }
  try {
    const card = await rateCardService.updateZone(String(req.params.id), String(req.params.zoneName), parsed.data);
    successResponse(res, card);
  } catch (e) { handleError(res, e, 'updateZone'); }
};

export const removeZone = async (req: Request, res: Response): Promise<void> => {
  try {
    const card = await rateCardService.removeZone(String(req.params.id), String(req.params.zoneName));
    successResponse(res, card);
  } catch (e) { handleError(res, e, 'removeZone'); }
};

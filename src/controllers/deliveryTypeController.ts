import { Request, Response } from 'express';
import deliveryTypeService from '../services/deliveryTypeService';
import { successResponse, errorResponse } from '../helpers/responseHelper';
import { updateDeliveryTypeSchema, addPincodeSchema, updatePincodeSchema } from '../validators/deliveryTypeValidator';
import { AppError } from '../lib/AppError';

const handleError = (res: Response, error: unknown, ctx: string): Response => {
  if (error instanceof AppError) {
    return errorResponse(res, error.code, error.message, error.details, error.statusCode);
  }
  console.error(`${ctx}:`, error);
  return errorResponse(res, 'INTERNAL_SERVER_ERROR', 'An unexpected error occurred', null, 500);
};

export const listDeliveryTypes = async (_req: Request, res: Response): Promise<void> => {
  try {
    const types = await deliveryTypeService.list();
    successResponse(res, types);
  } catch (e) { handleError(res, e, 'listDeliveryTypes'); }
};

export const getDeliveryType = async (req: Request, res: Response): Promise<void> => {
  try {
    const dt = await deliveryTypeService.getByKey(String(req.params.key));
    successResponse(res, dt);
  } catch (e) { handleError(res, e, 'getDeliveryType'); }
};

export const updateDeliveryType = async (req: Request, res: Response): Promise<void> => {
  const parsed = updateDeliveryTypeSchema.safeParse(req.body);
  if (!parsed.success) {
    errorResponse(res, 'VALIDATION_FAILED', 'Invalid input', parsed.error.format(), 400);
    return;
  }
  try {
    const dt = await deliveryTypeService.update(String(req.params.key), parsed.data);
    successResponse(res, dt);
  } catch (e) { handleError(res, e, 'updateDeliveryType'); }
};

export const listPincodes = async (req: Request, res: Response): Promise<void> => {
  try {
    const page   = Math.max(1, parseInt(String(req.query.page  ?? '1')));
    const limit  = Math.min(100, parseInt(String(req.query.limit ?? '50')));
    const search = req.query.search ? String(req.query.search) : undefined;
    const status = req.query.status as 'active' | 'inactive' | undefined;
    const result = await deliveryTypeService.listPincodes(String(req.params.key), page, limit, search, status);
    successResponse(res, result.data, result.meta);
  } catch (e) { handleError(res, e, 'listPincodes'); }
};

export const addPincode = async (req: Request, res: Response): Promise<void> => {
  const parsed = addPincodeSchema.safeParse(req.body);
  if (!parsed.success) {
    errorResponse(res, 'VALIDATION_FAILED', 'Invalid input', parsed.error.format(), 400);
    return;
  }
  try {
    const record = await deliveryTypeService.addPincode(String(req.params.key), parsed.data);
    successResponse(res, record, null, 201);
  } catch (e) { handleError(res, e, 'addPincode'); }
};

export const updatePincode = async (req: Request, res: Response): Promise<void> => {
  const parsed = updatePincodeSchema.safeParse(req.body);
  if (!parsed.success) {
    errorResponse(res, 'VALIDATION_FAILED', 'Invalid input', parsed.error.format(), 400);
    return;
  }
  try {
    const result = await deliveryTypeService.updatePincode(String(req.params.key), String(req.params.pincode), parsed.data);
    successResponse(res, result);
  } catch (e) { handleError(res, e, 'updatePincode'); }
};

export const removePincode = async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await deliveryTypeService.removePincode(String(req.params.key), String(req.params.pincode));
    successResponse(res, result);
  } catch (e) { handleError(res, e, 'removePincode'); }
};

import { Request, Response } from 'express';
import clientService from '../services/clientService';
import { successResponse, errorResponse } from '../helpers/responseHelper';
import { inviteClientSchema } from '../validators/clientValidator';
import { AppError } from '../lib/AppError';

const handleError = (res: Response, error: unknown, context: string): Response => {
  if (error instanceof AppError) {
    return errorResponse(res, error.code, error.message, error.details, error.statusCode);
  }
  console.error(`${context}:`, error);
  return errorResponse(res, 'INTERNAL_SERVER_ERROR', 'An unexpected error occurred', null, 500);
};

export const inviteClient = async (req: Request, res: Response): Promise<void> => {
  const parsed = inviteClientSchema.safeParse(req.body);
  if (!parsed.success) {
    errorResponse(res, 'VALIDATION_FAILED', 'Invalid input data', parsed.error.format(), 400);
    return;
  }
  try {
    const client = await clientService.inviteClient(parsed.data.name, parsed.data.email, req.user!.id);
    successResponse(res, { client }, null, 201);
  } catch (error) {
    handleError(res, error, 'inviteClient');
  }
};

export const listClients = async (req: Request, res: Response): Promise<void> => {
  try {
    const { data, meta } = await clientService.listClients(req.query as Record<string, string>);
    successResponse(res, data, meta);
  } catch (error) {
    handleError(res, error, 'listClients');
  }
};

export const getClient = async (req: Request, res: Response): Promise<void> => {
  try {
    const client = await clientService.getClientById(req.params.id as string);
    successResponse(res, { client });
  } catch (error) {
    handleError(res, error, 'getClient');
  }
};

export const updateClientStatus = async (req: Request, res: Response): Promise<void> => {
  const ALLOWED = ['pending', 'approved', 'rejected', 'on_hold', 'inactive'];
  const { status } = req.body as { status?: string };
  if (!status || !ALLOWED.includes(status)) {
    errorResponse(res, 'VALIDATION_FAILED', `status must be one of: ${ALLOWED.join(', ')}`, null, 400);
    return;
  }
  try {
    const client = await clientService.updateStatus(req.params.id, req.user!.id, status);
    successResponse(res, { client });
  } catch (error) {
    handleError(res, error, 'updateClientStatus');
  }
};

export const updateDeliveryType = async (req: Request, res: Response): Promise<void> => {
  const { deliveryType } = req.body as { deliveryType?: string };
  if (!deliveryType || !['manual', 'auto'].includes(deliveryType)) {
    errorResponse(res, 'VALIDATION_FAILED', 'deliveryType must be "manual" or "auto"', null, 400);
    return;
  }
  try {
    const client = await clientService.updateDeliveryType(
      req.params.id,
      req.user!.id,
      deliveryType as 'manual' | 'auto',
    );
    successResponse(res, { client });
  } catch (error) {
    handleError(res, error, 'updateDeliveryType');
  }
};

export const resendInvite = async (req: Request, res: Response): Promise<void> => {
  try {
    await clientService.resendInvite(req.params.id as string, req.user!.id);
    successResponse(res, { message: 'Invite resent successfully' });
  } catch (error) {
    handleError(res, error, 'resendInvite');
  }
};

export const exportClients = async (req: Request, res: Response): Promise<void> => {
  try {
    const csv = await clientService.exportClients(req.query as Record<string, string>);
    const date = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="clients-${date}.csv"`);
    res.send(csv);
  } catch (error) {
    handleError(res, error, 'exportClients');
  }
};

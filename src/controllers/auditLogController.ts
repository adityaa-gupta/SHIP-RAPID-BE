import { Request, Response } from 'express';
import auditLogService from '../services/auditLogService';
import { successResponse, errorResponse } from '../helpers/responseHelper';
import { AppError } from '../lib/AppError';

const handleError = (res: Response, error: unknown, context: string): Response => {
  if (error instanceof AppError) {
    return errorResponse(res, error.code, error.message, error.details, error.statusCode);
  }
  console.error(`${context}:`, error);
  return errorResponse(res, 'INTERNAL_SERVER_ERROR', 'An unexpected error occurred', null, 500);
};

export const listAuditLogs = async (req: Request, res: Response): Promise<void> => {
  try {
    const { data, meta } = await auditLogService.listLogs(
      req.query as Record<string, string>,
    );
    successResponse(res, data, meta);
  } catch (error) {
    handleError(res, error, 'listAuditLogs');
  }
};

export const listClientAuditLogs = async (req: Request, res: Response): Promise<void> => {
  try {
    const { data, meta } = await auditLogService.listLogs(
      req.query as Record<string, string>,
      req.params.id as string,
    );
    successResponse(res, data, meta);
  } catch (error) {
    handleError(res, error, 'listClientAuditLogs');
  }
};

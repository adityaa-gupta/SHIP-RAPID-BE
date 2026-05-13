import { Response } from 'express';
import { PaginationMeta } from '../lib/QueryBuilder';

interface ApiError {
  code: string;
  message: string;
  details?: unknown;
}

interface ApiResponse<T> {
  success: boolean;
  data: T | null;
  meta: PaginationMeta | null;
  error: ApiError | null;
}

export const successResponse = <T>(
  res: Response,
  data: T,
  meta: PaginationMeta | null = null,
  statusCode = 200,
): Response => {
  const body: ApiResponse<T> = { success: true, data, meta, error: null };
  return res.status(statusCode).json(body);
};

export const errorResponse = (
  res: Response,
  code: string,
  message: string,
  details: unknown = null,
  statusCode = 400,
): Response => {
  const body: ApiResponse<null> = {
    success: false,
    data: null,
    meta: null,
    error: { code, message, details: details ?? undefined },
  };
  return res.status(statusCode).json(body);
};

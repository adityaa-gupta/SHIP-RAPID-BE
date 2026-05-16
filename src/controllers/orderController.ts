import * as XLSX from 'xlsx';
import { Request, Response } from 'express';
import orderService from '../services/orderService';
import { successResponse, errorResponse } from '../helpers/responseHelper';
import { createOrderSchema, adminCreateOrderSchema, bulkOrderRowSchema } from '../validators/orderValidator';
import { AppError } from '../lib/AppError';

const MAX_BULK_ROWS = 1000;
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB

function parseExcelBuffer(buffer: Buffer): Record<string, unknown>[] {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellText: true, cellDates: false });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  return XLSX.utils.sheet_to_json(sheet, { defval: '' });
}

const BULK_FIELD_LABELS: Record<string, string> = {
  recipient_name:  'Recipient name',
  recipient_phone: 'Phone number',
  address_line1:   'Address line 1',
  address_line2:   'Address line 2',
  city:            'City',
  state:           'State',
  pincode:         'Pincode',
  weight_grams:    'Weight (grams)',
  order_type:      'Order type',
  order_amount:    'Order amount',
  cod_amount:      'COD amount',
  description:     'Description',
  notes:           'Notes',
};

function formatBulkError(field: string, message: string): string {
  const label = BULK_FIELD_LABELS[field] ?? field;
  const msg = message.toLowerCase();

  if (msg.includes('nan') || msg.includes('expected number') || msg.includes('invalid input')) {
    return `${label}: must be a valid number`;
  }
  if (msg.includes('invalid option') || msg.includes('expected one of')) {
    if (field === 'order_type') return 'Order type: must be "cod" or "prepaid"';
    return `${label}: invalid value`;
  }
  if (msg.includes('regex') || msg.includes('invalid_string')) {
    if (field === 'recipient_phone') return 'Phone number: must be exactly 10 digits';
    if (field === 'pincode') return 'Pincode: must be exactly 6 digits';
  }
  if (msg.includes('required') || msg.includes('min(1)') || msg.includes('at least 1')) {
    if (field === 'weight_grams') return 'Weight (grams): must be at least 1g';
    if (field === 'order_amount') return 'Order amount: must be greater than 0';
    return `${label}: this field is required`;
  }

  return `${label}: ${message}`;
}

const handleError = (res: Response, error: unknown, context: string): Response => {
  if (error instanceof AppError) {
    return errorResponse(res, error.code, error.message, error.details, error.statusCode);
  }
  console.error(`${context}:`, error);
  return errorResponse(res, 'INTERNAL_SERVER_ERROR', 'An unexpected error occurred', null, 500);
};

export const createOrder = async (req: Request, res: Response): Promise<void> => {
  const parsed = createOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    errorResponse(res, 'VALIDATION_FAILED', 'Invalid input data', parsed.error.format(), 400);
    return;
  }
  try {
    const order = await orderService.createOrder(req.user!.id, parsed.data);
    successResponse(res, { order }, null, 201);
  } catch (error) {
    handleError(res, error, 'createOrder');
  }
};

export const listMyOrders = async (req: Request, res: Response): Promise<void> => {
  try {
    const { data, meta } = await orderService.listClientOrders(
      req.user!.id,
      req.query as Record<string, string>,
    );
    successResponse(res, data, meta);
  } catch (error) {
    handleError(res, error, 'listMyOrders');
  }
};

export const getMyOrder = async (req: Request, res: Response): Promise<void> => {
  try {
    const order = await orderService.getOrderById(req.params.id as string, req.user!.id);
    successResponse(res, { order });
  } catch (error) {
    handleError(res, error, 'getMyOrder');
  }
};

export const adminListOrders = async (req: Request, res: Response): Promise<void> => {
  try {
    const { data, meta } = await orderService.listAllOrders(req.query as Record<string, string>);
    successResponse(res, data, meta);
  } catch (error) {
    handleError(res, error, 'adminListOrders');
  }
};

export const adminExportOrders = async (req: Request, res: Response): Promise<void> => {
  try {
    const csv = await orderService.exportAllOrders(req.query as Record<string, string>);
    const date = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="orders-${date}.csv"`);
    res.send(csv);
  } catch (error) {
    handleError(res, error, 'adminExportOrders');
  }
};

export const adminCreateOrder = async (req: Request, res: Response): Promise<void> => {
  const parsed = adminCreateOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    errorResponse(res, 'VALIDATION_FAILED', 'Invalid input data', parsed.error.format(), 400);
    return;
  }
  try {
    const order = await orderService.createOrderForClient(req.user!.id, parsed.data);
    successResponse(res, { order }, null, 201);
  } catch (error) {
    handleError(res, error, 'adminCreateOrder');
  }
};

export const adminGetOrder = async (req: Request, res: Response): Promise<void> => {
  try {
    const order = await orderService.getOrderById(req.params.id as string);
    successResponse(res, { order });
  } catch (error) {
    handleError(res, error, 'adminGetOrder');
  }
};

export const bulkCreateOrders = async (req: Request, res: Response): Promise<void> => {
  if (!req.file) {
    errorResponse(res, 'VALIDATION_FAILED', 'No file uploaded', null, 400);
    return;
  }
  if (req.file.size > MAX_FILE_SIZE) {
    errorResponse(res, 'VALIDATION_FAILED', 'File must not exceed 10 MB', null, 400);
    return;
  }

  let rawRows: Record<string, unknown>[];
  try {
    rawRows = parseExcelBuffer(req.file.buffer);
  } catch {
    errorResponse(res, 'BULK_FILE_INVALID', 'Could not parse the uploaded file', null, 400);
    return;
  }

  if (rawRows.length === 0) {
    errorResponse(res, 'VALIDATION_FAILED', 'The file contains no data rows', null, 400);
    return;
  }
  if (rawRows.length > MAX_BULK_ROWS) {
    errorResponse(res, 'VALIDATION_FAILED', `Maximum ${MAX_BULK_ROWS} rows allowed per upload`, null, 400);
    return;
  }

  const validRows: import('../validators/orderValidator').BulkOrderRow[] = [];
  const failed: { row: number; errors: string[] }[] = [];

  rawRows.forEach((raw, idx) => {
    const result = bulkOrderRowSchema.safeParse(raw);
    if (result.success) {
      validRows.push(result.data);
    } else {
      const errors = result.error.issues.map((i) => formatBulkError(String(i.path[0] ?? ''), i.message));
      failed.push({ row: idx + 2, errors });
    }
  });

  try {
    const bulkResult = await orderService.bulkCreateOrders(req.user!.id, validRows);
    successResponse(res, {
      successCount: bulkResult.successCount,
      failedCount:  bulkResult.failedCount + failed.length,
      created:      bulkResult.created,
      failed:       [...failed, ...bulkResult.failed],
    }, null, 201);
  } catch (error) {
    handleError(res, error, 'bulkCreateOrders');
  }
};

export const adminBulkCreateOrders = async (req: Request, res: Response): Promise<void> => {
  const { endClientId } = req.body as { endClientId?: string };
  if (!endClientId) {
    errorResponse(res, 'VALIDATION_FAILED', 'endClientId is required', null, 400);
    return;
  }
  if (!req.file) {
    errorResponse(res, 'VALIDATION_FAILED', 'No file uploaded', null, 400);
    return;
  }
  if (req.file.size > MAX_FILE_SIZE) {
    errorResponse(res, 'VALIDATION_FAILED', 'File must not exceed 10 MB', null, 400);
    return;
  }

  let rawRows: Record<string, unknown>[];
  try {
    rawRows = parseExcelBuffer(req.file.buffer);
  } catch {
    errorResponse(res, 'BULK_FILE_INVALID', 'Could not parse the uploaded file', null, 400);
    return;
  }

  if (rawRows.length === 0) {
    errorResponse(res, 'VALIDATION_FAILED', 'The file contains no data rows', null, 400);
    return;
  }
  if (rawRows.length > MAX_BULK_ROWS) {
    errorResponse(res, 'VALIDATION_FAILED', `Maximum ${MAX_BULK_ROWS} rows allowed per upload`, null, 400);
    return;
  }

  const validRows: import('../validators/orderValidator').BulkOrderRow[] = [];
  const failed: { row: number; errors: string[] }[] = [];

  rawRows.forEach((raw, idx) => {
    const result = bulkOrderRowSchema.safeParse(raw);
    if (result.success) {
      validRows.push(result.data);
    } else {
      const errors = result.error.issues.map((i) => formatBulkError(String(i.path[0] ?? ''), i.message));
      failed.push({ row: idx + 2, errors });
    }
  });

  try {
    const bulkResult = await orderService.adminBulkCreateOrders(req.user!.id, endClientId, validRows);
    successResponse(res, {
      successCount: bulkResult.successCount,
      failedCount:  bulkResult.failedCount + failed.length,
      created:      bulkResult.created,
      failed:       [...failed, ...bulkResult.failed],
    }, null, 201);
  } catch (error) {
    handleError(res, error, 'adminBulkCreateOrders');
  }
};

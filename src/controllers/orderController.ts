import * as XLSX from 'xlsx';
import { hasPermission, denyPermission } from '../middlewares/authMiddleware';
import { Request, Response } from 'express';
import orderService from '../services/orderService';
import dispatchService from '../services/dispatchService';
import trackingSyncService from '../services/trackingSyncService';
import { successResponse, errorResponse } from '../helpers/responseHelper';
import { signFileFields, getSignedFileUrl } from "../lib/storage";
import {
  createOrderSchema,
  adminCreateOrderSchema,
  bulkOrderRowSchema,
  bulkStatusRowSchema,
  estimateRateSchema,
  updateOrderStatusSchema,
  dispatchOrderSchema,
  internationalOrderSchema,
  adminInternationalOrderSchema,
  uploadDocumentSchema,
  mapBulkInternationalRow,
} from '../validators/orderValidator';
import { ORDER_STATUS, TRACKING_SOURCE, OrderStatus } from '../constants/order';
import { DocumentType } from '../constants/internationalShipment';
import { AppError } from '../lib/AppError';

const MAX_BULK_ROWS = 1000;
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB

function parseExcelBuffer(buffer: Buffer): Record<string, unknown>[] {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellText: true, cellDates: false });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  return XLSX.utils.sheet_to_json(sheet, { defval: '' });
}

const BULK_FIELD_LABELS: Record<string, string> = {
  delivery_type:       'Delivery type',
  pickup_company_name: 'Pickup company name',
  pickup_phone:        'Pickup phone',
  pickup_email:        'Pickup email',
  pickup_line1:        'Pickup address line 1',
  pickup_city:         'Pickup city',
  pickup_state:        'Pickup state',
  pickup_pincode:      'Pickup pincode',
  recipient_name:      'Consignee name',
  recipient_phone:     'Consignee phone',
  address_line1:       'Delivery address line 1',
  city:                'Delivery city',
  state:               'Delivery state',
  pincode:             'Delivery pincode',
  weight_grams:        'Dead weight (grams)',
  payment_mode:        'Mode of payment',
  product_value:       'Product value',
  cod_amount:          'COD value',
  description:         'Product description',
};

function formatBulkError(field: string, message: string): string {
  const label = BULK_FIELD_LABELS[field] ?? field;
  const msg = message.toLowerCase();

  if (msg.includes('nan') || msg.includes('expected number') || msg.includes('invalid input')) {
    return `${label}: must be a valid number`;
  }
  if (msg.includes('invalid option') || msg.includes('expected one of')) {
    if (field === 'payment_mode') return 'Mode of payment: must be "cod" or "prepaid"';
    if (field === 'delivery_type') return 'Delivery type: must be one of b2b, b2c, sdd, ndd, hyperlocal, international';
    return `${label}: invalid value`;
  }
  if (msg.includes('regex') || msg.includes('invalid_string')) {
    if (field === 'recipient_phone') return 'Consignee phone: must be exactly 10 digits';
    if (field === 'pickup_phone')    return 'Pickup phone: must be exactly 10 digits';
    if (field === 'pincode')         return 'Delivery pincode: must be exactly 6 digits';
    if (field === 'pickup_pincode')  return 'Pickup pincode: must be exactly 6 digits';
  }
  if (msg.includes('required') || msg.includes('min(1)') || msg.includes('at least 1')) {
    if (field === 'weight_grams')  return 'Dead weight: must be at least 1g';
    if (field === 'product_value') return 'Product value: must be greater than 0';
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
    successResponse(res, { order: await signFileFields(order) }, null, 201);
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

export const trackMyOrder = async (req: Request, res: Response): Promise<void> => {
  const orderNumber = (req.params.orderNumber as string ?? '').trim();
  if (!orderNumber) {
    errorResponse(res, 'VALIDATION_FAILED', 'Order number is required', null, 400);
    return;
  }
  try {
    const result = await orderService.getOrderByNumber(orderNumber, req.user!.id);
    successResponse(res, result);
  } catch (error) {
    handleError(res, error, 'trackMyOrder');
  }
};

export const getMyOrder = async (req: Request, res: Response): Promise<void> => {
  try {
    const { order, tracking } = await orderService.getOrderById(
      req.params.id as string,
      { endClientId: req.user!.id },
    );
    successResponse(res, { order: await signFileFields(order), tracking });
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
    successResponse(res, { order: await signFileFields(order) }, null, 201);
  } catch (error) {
    handleError(res, error, 'adminCreateOrder');
  }
};

export const adminGetOrder = async (req: Request, res: Response): Promise<void> => {
  try {
    const { order, tracking } = await orderService.getOrderById(
      req.params.id as string,
      { populateChangedBy: true, unmaskAadhaar: true },
    );
    successResponse(res, { order: await signFileFields(order), tracking });
  } catch (error) {
    handleError(res, error, 'adminGetOrder');
  }
};

// ── International booking ──────────────────────────────────────────────────

export const createInternationalOrder = async (req: Request, res: Response): Promise<void> => {
  const parsed = internationalOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    errorResponse(res, 'VALIDATION_FAILED', 'Invalid input data', parsed.error.format(), 400);
    return;
  }
  try {
    const order = await orderService.createInternationalOrder(req.user!.id, parsed.data);
    successResponse(res, { order: await signFileFields(order) }, null, 201);
  } catch (error) {
    handleError(res, error, 'createInternationalOrder');
  }
};

export const adminCreateInternationalOrder = async (req: Request, res: Response): Promise<void> => {
  const parsed = adminInternationalOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    errorResponse(res, 'VALIDATION_FAILED', 'Invalid input data', parsed.error.format(), 400);
    return;
  }
  try {
    const order = await orderService.createInternationalOrderForClient(req.user!.id, parsed.data);
    successResponse(res, { order: await signFileFields(order) }, null, 201);
  } catch (error) {
    handleError(res, error, 'adminCreateInternationalOrder');
  }
};

// Parse + per-row validate an international bulk file. Sends an error response
// and returns null on file-level problems; otherwise returns valid + failed rows.
function parseIntlBulkRows(req: Request, res: Response):
  { validRows: { row: number; data: import('../validators/orderValidator').InternationalOrderInput }[];
    failed: { row: number; errors: string[] }[] } | null {
  if (!req.file) { errorResponse(res, 'VALIDATION_FAILED', 'No file uploaded', null, 400); return null; }
  if (req.file.size > MAX_FILE_SIZE) { errorResponse(res, 'VALIDATION_FAILED', 'File must not exceed 10 MB', null, 400); return null; }

  let rawRows: Record<string, unknown>[];
  try { rawRows = parseExcelBuffer(req.file.buffer); }
  catch { errorResponse(res, 'BULK_FILE_INVALID', 'Could not parse the uploaded file', null, 400); return null; }

  if (rawRows.length === 0) { errorResponse(res, 'VALIDATION_FAILED', 'The file contains no data rows', null, 400); return null; }
  if (rawRows.length > MAX_BULK_ROWS) { errorResponse(res, 'VALIDATION_FAILED', `Maximum ${MAX_BULK_ROWS} rows allowed per upload`, null, 400); return null; }

  const validRows: { row: number; data: import('../validators/orderValidator').InternationalOrderInput }[] = [];
  const failed: { row: number; errors: string[] }[] = [];
  rawRows.forEach((raw, idx) => {
    const result = internationalOrderSchema.safeParse(mapBulkInternationalRow(raw));
    if (result.success) {
      validRows.push({ row: idx + 2, data: result.data });
    } else {
      const errors = result.error.issues.map((i) => formatBulkError(i.path.join('.') || 'row', i.message));
      failed.push({ row: idx + 2, errors });
    }
  });
  return { validRows, failed };
}

export const bulkCreateInternationalOrders = async (req: Request, res: Response): Promise<void> => {
  const parsed = parseIntlBulkRows(req, res);
  if (!parsed) return;
  try {
    const result = await orderService.bulkCreateInternationalOrders(req.user!.id, parsed.validRows, { placedByAdmin: false });
    successResponse(res, {
      successCount: result.successCount,
      failedCount:  result.failedCount + parsed.failed.length,
      created:      result.created,
      failed:       [...parsed.failed, ...result.failed].sort((a, b) => a.row - b.row),
    }, null, 201);
  } catch (error) { handleError(res, error, 'bulkCreateInternationalOrders'); }
};

export const adminBulkCreateInternationalOrders = async (req: Request, res: Response): Promise<void> => {
  const { endClientId } = req.body as { endClientId?: string };
  if (!endClientId) { errorResponse(res, 'VALIDATION_FAILED', 'endClientId is required', null, 400); return; }
  const parsed = parseIntlBulkRows(req, res);
  if (!parsed) return;
  try {
    const result = await orderService.bulkCreateInternationalOrders(endClientId, parsed.validRows, { placedByAdmin: true, placedBy: req.user!.id });
    successResponse(res, {
      successCount: result.successCount,
      failedCount:  result.failedCount + parsed.failed.length,
      created:      result.created,
      failed:       [...parsed.failed, ...result.failed].sort((a, b) => a.row - b.row),
    }, null, 201);
  } catch (error) { handleError(res, error, 'adminBulkCreateInternationalOrders'); }
};

function buildDocumentUploadHandler(scope: 'client' | 'admin') {
  return async (req: Request, res: Response): Promise<void> => {
    if (!req.file) {
      errorResponse(res, 'VALIDATION_FAILED', 'No file uploaded', null, 400);
      return;
    }
    const parsed = uploadDocumentSchema.safeParse(req.body);
    if (!parsed.success) {
      errorResponse(res, 'VALIDATION_FAILED', 'Invalid document type', parsed.error.format(), 400);
      return;
    }
    try {
      const doc = await orderService.addInternationalDocument(
        req.params.id as string,
        parsed.data.type as DocumentType,
        {
          buffer:       req.file.buffer,
          originalName: req.file.originalname,
          mimetype:     req.file.mimetype,
          size:         req.file.size,
        },
        req.user!.id,
        scope,
      );
      successResponse(res, { document: doc }, null, 201);
    } catch (error) {
      handleError(res, error, `${scope}UploadDocument`);
    }
  };
}

function buildDocumentRemoveHandler(scope: 'client' | 'admin') {
  return async (req: Request, res: Response): Promise<void> => {
    try {
      await orderService.removeInternationalDocument(
        req.params.id as string,
        req.params.type as DocumentType,
        req.user!.id,
        scope,
      );
      successResponse(res, { removed: true });
    } catch (error) {
      handleError(res, error, `${scope}RemoveDocument`);
    }
  };
}

function buildSubmitHandler(scope: 'client' | 'admin') {
  return async (req: Request, res: Response): Promise<void> => {
    try {
      const result = await orderService.submitInternationalOrder(
        req.params.id as string,
        req.user!.id,
        scope,
      );
      successResponse(res, result);
    } catch (error) {
      handleError(res, error, `${scope}SubmitInternational`);
    }
  };
}

export const uploadInternationalDocument      = buildDocumentUploadHandler('client');
export const adminUploadInternationalDocument = buildDocumentUploadHandler('admin');
export const removeInternationalDocument      = buildDocumentRemoveHandler('client');
export const adminRemoveInternationalDocument = buildDocumentRemoveHandler('admin');
export const submitInternationalOrder         = buildSubmitHandler('client');
export const adminSubmitInternationalOrder    = buildSubmitHandler('admin');

export const adminUpdateOrderStatus = async (req: Request, res: Response): Promise<void> => {
  const parsed = updateOrderStatusSchema.safeParse(req.body);
  if (!parsed.success) {
    errorResponse(res, 'VALIDATION_FAILED', 'Invalid input data', parsed.error.format(), 400);
    return;
  }
  // Cancelling and other status changes are separate permissions on the same endpoint.
  const needed = parsed.data.status === ORDER_STATUS.CANCELLED ? 'orders.cancel' : 'orders.update_status';
  if (!hasPermission(req, needed)) {
    denyPermission(res, needed);
    return;
  }
  try {
    // Cancelling must also reach the courier, so it has its own path.
    if (parsed.data.status === ORDER_STATUS.CANCELLED) {
      const { note, skipCourier } = parsed.data;
      successResponse(res, await dispatchService.cancelOrder(req.params.id as string, req.user!.id, { note, skipCourier }));
      return;
    }
    const result = await orderService.updateOrderStatus(
      req.params.id as string,
      parsed.data.status as OrderStatus,
      {
        source:    TRACKING_SOURCE.ADMIN,
        changedBy: req.user!.id,
        note:      parsed.data.note,
      },
    );
    successResponse(res, result);
  } catch (error) {
    handleError(res, error, 'adminUpdateOrderStatus');
  }
};

// ── Courier dispatch (M3) ──────────────────────────────────────────────────
export const adminGetDispatchOptions = async (req: Request, res: Response): Promise<void> => {
  try {
    successResponse(res, { partners: await dispatchService.getDispatchOptions(req.params.id as string) });
  } catch (error) { handleError(res, error, 'adminGetDispatchOptions'); }
};

export const adminDispatchOrder = async (req: Request, res: Response): Promise<void> => {
  const parsed = dispatchOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    errorResponse(res, 'VALIDATION_FAILED', 'Select a delivery partner', parsed.error.format(), 400);
    return;
  }
  try {
    await dispatchService.dispatchNow(req.params.id as string, req.user!.id, parsed.data);
    const { order } = await orderService.getOrderById(req.params.id as string, { populateChangedBy: true });
    successResponse(res, { order: await signFileFields(order) });
  } catch (error) { handleError(res, error, 'adminDispatchOrder'); }
};

export const adminRefreshTracking = async (req: Request, res: Response): Promise<void> => {
  try {
    successResponse(res, await trackingSyncService.refreshOrder(req.params.id as string, req.user!.id));
  } catch (error) { handleError(res, error, 'adminRefreshTracking'); }
};

export const adminGetOrderLabel = async (req: Request, res: Response): Promise<void> => {
  try {
    const labelUrl = await dispatchService.getLabel(req.params.id as string);
    successResponse(res, { labelUrl: await getSignedFileUrl(labelUrl) });
  } catch (error) { handleError(res, error, 'adminGetOrderLabel'); }
};

export const adminCancelOrder = async (req: Request, res: Response): Promise<void> => {
  try {
    await dispatchService.cancelOrder(req.params.id as string, req.user!.id);
    const { order } = await orderService.getOrderById(req.params.id as string, { populateChangedBy: true });
    successResponse(res, { order: await signFileFields(order) });
  } catch (error) { handleError(res, error, 'adminCancelOrder'); }
};

// Bulk order-status update via uploaded spreadsheet (order_number | status | note).
export const adminBulkUpdateOrderStatus = async (req: Request, res: Response): Promise<void> => {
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

  const validRows: { row: number; data: import('../validators/orderValidator').BulkStatusRow }[] = [];
  const failed: { row: number; errors: string[] }[] = [];

  rawRows.forEach((raw, idx) => {
    const result = bulkStatusRowSchema.safeParse(raw);
    if (result.success) {
      validRows.push({ row: idx + 2, data: result.data });
    } else {
      const errors = result.error.issues.map((i) => formatBulkError(String(i.path[0] ?? ''), i.message));
      failed.push({ row: idx + 2, errors });
    }
  });

  try {
    const bulkResult = await orderService.bulkUpdateOrderStatus(
      req.user!.id, validRows, async (id, note) => {
        if (!hasPermission(req, 'orders.cancel')) throw AppError.forbidden("You don't have permission to cancel orders");
        return dispatchService.cancelOrder(id, req.user!.id, { note });
      },
    );
    successResponse(res, {
      successCount: bulkResult.successCount,
      skippedCount: bulkResult.skippedCount,
      failedCount:  bulkResult.failedCount + failed.length,
      updated:      bulkResult.updated,
      failed:       [...failed, ...bulkResult.failed].sort((a, b) => a.row - b.row),
    }, null, 200);
  } catch (error) {
    handleError(res, error, 'adminBulkUpdateOrderStatus');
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

export const getServiceablePincodes = async (req: Request, res: Response): Promise<void> => {
  const { type, search, limit, context, paymentMode } = req.query as {
    type?: string; search?: string; limit?: string;
    context?: 'pickup' | 'delivery';
    paymentMode?: 'prepaid' | 'cod';
  };
  if (!type) {
    errorResponse(res, 'VALIDATION_FAILED', 'Delivery type is required', null, 400);
    return;
  }
  try {
    const results = await orderService.searchServiceablePincodes(
      type,
      search ?? '',
      Math.min(Number(limit) || 20, 50),
      context,
      paymentMode,
    );
    successResponse(res, results);
  } catch (error) {
    handleError(res, error, 'getServiceablePincodes');
  }
};

export const estimateRate = async (req: Request, res: Response): Promise<void> => {
  const parsed = estimateRateSchema.safeParse(req.body);
  if (!parsed.success) {
    errorResponse(res, 'VALIDATION_FAILED', 'Invalid input data', parsed.error.format(), 400);
    return;
  }
  try {
    const clientId = parsed.data.endClientId ?? req.user!.id;
    const { endClientId: _, orderType, ...freightInput } = parsed.data;
    const breakdown = await orderService.estimateRate(clientId, orderType, freightInput);
    successResponse(res, { breakdown });
  } catch (error) {
    handleError(res, error, 'estimateRate');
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

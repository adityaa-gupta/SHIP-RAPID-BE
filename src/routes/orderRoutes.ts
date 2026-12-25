import multer from 'multer';
import { Router, Request, Response, NextFunction } from 'express';
import { requireAuth, requireRole } from '../middlewares/authMiddleware';
import { errorResponse } from '../helpers/responseHelper';
import { ROLES } from '../constants/roles';
import {
  createOrder,
  listMyOrders,
  getMyOrder,
  trackMyOrder,
  adminListOrders,
  adminCreateOrder,
  adminGetOrder,
  adminUpdateOrderStatus,
  adminBulkUpdateOrderStatus,
  adminDispatchOrder,
  adminRefreshTracking,
  adminGetDispatchOptions,
  adminGetOrderLabel,
  adminCancelOrder,
  adminExportOrders,
  bulkCreateOrders,
  adminBulkCreateOrders,
  estimateRate,
  getServiceablePincodes,
  createInternationalOrder,
  adminCreateInternationalOrder,
  bulkCreateInternationalOrders,
  adminBulkCreateInternationalOrders,
  uploadInternationalDocument,
  adminUploadInternationalDocument,
  removeInternationalDocument,
  adminRemoveInternationalDocument,
  submitInternationalOrder,
  adminSubmitInternationalOrder,
} from '../controllers/orderController';

// Bulk order upload — spreadsheets only.
const upload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (_req, file, cb) => {
    const allowed = [
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-excel',
      'application/x-iwork-numbers-sffnumbers',
      'text/csv',
    ];
    // Apple Numbers (.numbers) is supported — SheetJS reads it fine.
    if (allowed.includes(file.mimetype) || file.originalname.match(/\.(xlsx|xls|csv|numbers)$/i)) {
      cb(null, true);
    } else {
      cb(new Error('Only .xlsx, .xls, .csv or .numbers files are allowed'));
    }
  },
});

// International shipment documents — PDF / JPG / PNG, max 10 MB.
const documentUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['application/pdf', 'image/png', 'image/jpeg'];
    if (allowed.includes(file.mimetype) || file.originalname.match(/\.(pdf|png|jpe?g)$/i)) {
      cb(null, true);
    } else {
      cb(new Error('Only PDF, JPG, or PNG files are allowed'));
    }
  },
});

// Wrap a multer single-file middleware so a rejected file returns a clean 400
// JSON response instead of Express's default HTML 500 page.
const singleFile = (m: multer.Multer, field = 'file') =>
  (req: Request, res: Response, next: NextFunction): void => {
    m.single(field)(req, res, (err: unknown) => {
      if (err instanceof Error) {
        errorResponse(res, 'VALIDATION_FAILED', err.message, null, 400);
        return;
      }
      next();
    });
  };

// End-client routes
export const orderRouter = Router();
orderRouter.use(requireAuth, requireRole(ROLES.END_CLIENT));
orderRouter.post('/estimate-rate', estimateRate);
orderRouter.post('/international/bulk', singleFile(upload), bulkCreateInternationalOrders);
orderRouter.post('/international', createInternationalOrder);
orderRouter.post('/', createOrder);
orderRouter.post('/bulk', singleFile(upload), bulkCreateOrders);
orderRouter.get('/', listMyOrders);
orderRouter.get('/serviceable-pincodes', getServiceablePincodes);
orderRouter.get('/track/:orderNumber', trackMyOrder);
orderRouter.post('/:id/documents', singleFile(documentUpload), uploadInternationalDocument);
orderRouter.delete('/:id/documents/:type', removeInternationalDocument);
orderRouter.post('/:id/submit', submitInternationalOrder);
orderRouter.get('/:id', getMyOrder);

// Admin routes
export const adminOrderRouter = Router();
adminOrderRouter.use(requireAuth, requireRole(ROLES.ADMIN));
adminOrderRouter.post('/estimate-rate', estimateRate);
adminOrderRouter.get('/export', adminExportOrders);
adminOrderRouter.get('/serviceable-pincodes', getServiceablePincodes);
adminOrderRouter.get('/', adminListOrders);
adminOrderRouter.post('/international/bulk', singleFile(upload), adminBulkCreateInternationalOrders);
adminOrderRouter.post('/international', adminCreateInternationalOrder);
adminOrderRouter.post('/', adminCreateOrder);
adminOrderRouter.post('/bulk', singleFile(upload), adminBulkCreateOrders);
adminOrderRouter.post('/bulk-status', singleFile(upload), adminBulkUpdateOrderStatus);
adminOrderRouter.post('/:id/documents', singleFile(documentUpload), adminUploadInternationalDocument);
adminOrderRouter.delete('/:id/documents/:type', adminRemoveInternationalDocument);
adminOrderRouter.post('/:id/submit', adminSubmitInternationalOrder);
adminOrderRouter.get('/:id', adminGetOrder);
adminOrderRouter.patch('/:id/status', adminUpdateOrderStatus);
adminOrderRouter.get('/:id/dispatch-options', adminGetDispatchOptions);  // partners + live rates
adminOrderRouter.post('/:id/dispatch', adminDispatchOrder);   // send to the chosen partner
adminOrderRouter.post('/:id/refresh-tracking', adminRefreshTracking);  // pull latest courier events
adminOrderRouter.post('/:id/label', adminGetOrderLabel);      // fetch + store label PDF
adminOrderRouter.post('/:id/cancel', adminCancelOrder);       // cancel shipment

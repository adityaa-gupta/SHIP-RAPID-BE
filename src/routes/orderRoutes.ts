import multer from 'multer';
import { Router } from 'express';
import { requireAuth, requireRole } from '../middlewares/authMiddleware';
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
  adminExportOrders,
  bulkCreateOrders,
  adminBulkCreateOrders,
  estimateRate,
  getServiceablePincodes,
} from '../controllers/orderController';

const upload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (_req, file, cb) => {
    const allowed = [
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-excel',
      'text/csv',
    ];
    if (allowed.includes(file.mimetype) || file.originalname.match(/\.(xlsx|xls|csv)$/i)) {
      cb(null, true);
    } else {
      cb(new Error('Only .xlsx, .xls, or .csv files are allowed'));
    }
  },
});

// End-client routes
export const orderRouter = Router();
orderRouter.use(requireAuth, requireRole(ROLES.END_CLIENT));
orderRouter.post('/estimate-rate', estimateRate);
orderRouter.post('/', createOrder);
orderRouter.post('/bulk', upload.single('file'), bulkCreateOrders);
orderRouter.get('/', listMyOrders);
orderRouter.get('/serviceable-pincodes', getServiceablePincodes);
orderRouter.get('/track/:orderNumber', trackMyOrder);
orderRouter.get('/:id', getMyOrder);

// Admin routes
export const adminOrderRouter = Router();
adminOrderRouter.use(requireAuth, requireRole(ROLES.ADMIN));
adminOrderRouter.post('/estimate-rate', estimateRate);
adminOrderRouter.get('/export', adminExportOrders);
adminOrderRouter.get('/serviceable-pincodes', getServiceablePincodes);
adminOrderRouter.get('/', adminListOrders);
adminOrderRouter.post('/', adminCreateOrder);
adminOrderRouter.post('/bulk', upload.single('file'), adminBulkCreateOrders);
adminOrderRouter.get('/:id', adminGetOrder);
adminOrderRouter.patch('/:id/status', adminUpdateOrderStatus);

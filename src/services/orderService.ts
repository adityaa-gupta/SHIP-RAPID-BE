import mongoose from 'mongoose';
import { Order, IOrder } from '../models/orderModel';
import { User } from '../models/userModel';
import { AppError } from '../lib/AppError';
import { ROLES } from '../constants/roles';
import { toCsv } from '../lib/csvHelper';
import { CreateOrderInput, AdminCreateOrderInput, BulkOrderRow } from '../validators/orderValidator';

const generateOrderNumber = async (): Promise<string> => {
  const count = await Order.countDocuments();
  return `SHL-${String(count + 1).padStart(5, '0')}`;
};

const toPublicOrder = (order: IOrder) => ({
  id:          String(order._id),
  orderNumber: order.orderNumber,
  status:      order.status,
  paymentMode: order.paymentMode,
  orderAmount: order.orderAmount,
  codAmount:   order.codAmount,
  recipient:   order.recipient,
  package:     order.package,
  placedByAdmin: order.placedByAdmin,
  notes:       order.notes,
  createdAt:   order.createdAt,
});

class OrderService {
  async createOrder(endClientId: string, data: CreateOrderInput) {
    const orderNumber = await generateOrderNumber();
    const order = await Order.create({
      orderNumber,
      endClientId:  new mongoose.Types.ObjectId(endClientId),
      paymentMode:  data.paymentMode,
      orderAmount:  data.orderAmount,
      codAmount:    data.paymentMode === 'cod' ? (data.codAmount ?? 0) : 0,
      recipient:    data.recipient,
      package:      data.package,
      notes:        data.notes ?? null,
      placedByAdmin: false,
    });
    return toPublicOrder(order);
  }

  async createOrderForClient(adminId: string, data: AdminCreateOrderInput) {
    const client = await User.findOne({
      _id: data.endClientId,
      role: ROLES.END_CLIENT,
      deletedAt: null,
    });
    if (!client) throw AppError.notFound('Client');

    const orderNumber = await generateOrderNumber();
    const order = await Order.create({
      orderNumber,
      endClientId:  new mongoose.Types.ObjectId(data.endClientId),
      paymentMode:  data.paymentMode,
      orderAmount:  data.orderAmount,
      codAmount:    data.paymentMode === 'cod' ? (data.codAmount ?? 0) : 0,
      recipient:    data.recipient,
      package:      data.package,
      notes:        data.notes ?? null,
      placedByAdmin: true,
      placedBy:     new mongoose.Types.ObjectId(adminId),
    });
    return toPublicOrder(order);
  }

  async listClientOrders(
    endClientId: string,
    query: Record<string, string>,
  ) {
    const page  = Math.max(1, parseInt(query.page  ?? '1',  10));
    const limit = Math.min(100, Math.max(1, parseInt(query.limit ?? '20', 10)));
    const skip  = (page - 1) * limit;
    const sortDir = query.sort === 'asc' ? 1 : -1;

    const filter: Record<string, unknown> = {
      endClientId: new mongoose.Types.ObjectId(endClientId),
      deletedAt: null,
    };
    if (query.status) filter.status = query.status;
    if (query.paymentMode) {
      const modes = query.paymentMode.split(',').filter(Boolean);
      if (modes.length === 1) filter.paymentMode = modes[0];
      else if (modes.length > 1) filter.paymentMode = { $in: modes };
    }
    if (query.source) {
      const sources = query.source.split(',').filter(Boolean);
      if (sources.length === 1) {
        if (sources[0] === 'admin')  filter.placedByAdmin = true;
        if (sources[0] === 'client') filter.placedByAdmin = false;
      }
    }

    const amountFilter: Record<string, number> = {};
    if (query.minAmount) amountFilter.$gte = Number(query.minAmount);
    if (query.maxAmount) amountFilter.$lte = Number(query.maxAmount);
    if (Object.keys(amountFilter).length) filter.orderAmount = amountFilter;

    const dateFilter: Record<string, Date> = {};
    if (query.fromDate) dateFilter.$gte = new Date(query.fromDate);
    if (query.toDate) { const d = new Date(query.toDate); d.setHours(23, 59, 59, 999); dateFilter.$lte = d; }
    if (Object.keys(dateFilter).length) filter.createdAt = dateFilter;

    const [orders, total] = await Promise.all([
      Order.find(filter).sort({ createdAt: sortDir }).skip(skip).limit(limit),
      Order.countDocuments(filter),
    ]);

    return {
      data: orders.map(toPublicOrder),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async listAllOrders(query: Record<string, string>) {
    const page  = Math.max(1, parseInt(query.page  ?? '1',  10));
    const limit = Math.min(100, Math.max(1, parseInt(query.limit ?? '20', 10)));
    const skip  = (page - 1) * limit;
    const sortDir = query.sort === 'asc' ? 1 : -1;

    const filter: Record<string, unknown> = { deletedAt: null };
    if (query.status)      filter.status      = query.status;
    if (query.paymentMode) {
      const modes = query.paymentMode.split(',').filter(Boolean);
      if (modes.length === 1) filter.paymentMode = modes[0];
      else if (modes.length > 1) filter.paymentMode = { $in: modes };
    }
    if (query.endClientId) filter.endClientId = new mongoose.Types.ObjectId(query.endClientId);
    if (query.source) {
      const sources = query.source.split(',').filter(Boolean);
      if (sources.length === 1) {
        if (sources[0] === 'admin')  filter.placedByAdmin = true;
        if (sources[0] === 'client') filter.placedByAdmin = false;
      }
    }

    const amountFilter: Record<string, number> = {};
    if (query.minAmount) amountFilter.$gte = Number(query.minAmount);
    if (query.maxAmount) amountFilter.$lte = Number(query.maxAmount);
    if (Object.keys(amountFilter).length) filter.orderAmount = amountFilter;

    const dateFilter: Record<string, Date> = {};
    if (query.fromDate) dateFilter.$gte = new Date(query.fromDate);
    if (query.toDate) { const d = new Date(query.toDate); d.setHours(23, 59, 59, 999); dateFilter.$lte = d; }
    if (Object.keys(dateFilter).length) filter.createdAt = dateFilter;

    const [orders, total] = await Promise.all([
      Order.find(filter)
        .populate('endClientId', 'name email')
        .sort({ createdAt: sortDir })
        .skip(skip)
        .limit(limit),
      Order.countDocuments(filter),
    ]);

    return {
      data: orders.map((o) => ({
        ...toPublicOrder(o),
        client: o.endClientId as unknown as { name: string; email: string },
      })),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async exportAllOrders(query: Record<string, string>): Promise<string> {
    const filter: Record<string, unknown> = { deletedAt: null };
    if (query.status)      filter.status      = query.status;
    if (query.paymentMode) {
      const modes = query.paymentMode.split(',').filter(Boolean);
      if (modes.length === 1) filter.paymentMode = modes[0];
      else if (modes.length > 1) filter.paymentMode = { $in: modes };
    }
    if (query.endClientId) filter.endClientId = new mongoose.Types.ObjectId(query.endClientId);
    if (query.source) {
      const sources = query.source.split(',').filter(Boolean);
      if (sources.length === 1) {
        if (sources[0] === 'admin')  filter.placedByAdmin = true;
        if (sources[0] === 'client') filter.placedByAdmin = false;
      }
    }

    const amountFilter: Record<string, number> = {};
    if (query.minAmount) amountFilter.$gte = Number(query.minAmount);
    if (query.maxAmount) amountFilter.$lte = Number(query.maxAmount);
    if (Object.keys(amountFilter).length) filter.orderAmount = amountFilter;

    const dateFilter: Record<string, Date> = {};
    if (query.fromDate) dateFilter.$gte = new Date(query.fromDate);
    if (query.toDate) { const d = new Date(query.toDate); d.setHours(23, 59, 59, 999); dateFilter.$lte = d; }
    if (Object.keys(dateFilter).length) filter.createdAt = dateFilter;

    const orders = await Order.find(filter)
      .populate('endClientId', 'name email')
      .sort({ createdAt: -1 })
      .limit(10_000);

    const headers = [
      'Order #', 'Client Name', 'Client Email',
      'Recipient Name', 'Recipient Phone',
      'Address Line 1', 'Address Line 2', 'City', 'State', 'Pincode',
      'Weight (g)', 'Order Amount (₹)', 'COD Amount (₹)', 'Payment Mode',
      'Status', 'Source', 'Date',
    ];

    const rows = orders.map((o) => {
      const client = o.endClientId as unknown as { name?: string; email?: string };
      return [
        o.orderNumber,
        client?.name ?? '',
        client?.email ?? '',
        o.recipient.name,
        o.recipient.phone,
        o.recipient.address.line1,
        o.recipient.address.line2 ?? '',
        o.recipient.address.city,
        o.recipient.address.state,
        o.recipient.address.pincode,
        o.package.weightGrams,
        o.orderAmount,
        o.codAmount,
        o.paymentMode,
        o.status,
        o.placedByAdmin ? 'Admin' : 'Client',
        o.createdAt.toISOString().slice(0, 10),
      ];
    });

    return toCsv(headers, rows);
  }

  async getOrderById(orderId: string, endClientId?: string) {
    const filter: Record<string, unknown> = { _id: orderId, deletedAt: null };
    if (endClientId) filter.endClientId = new mongoose.Types.ObjectId(endClientId);

    const order = await Order.findOne(filter).populate('endClientId', 'name email');
    if (!order) throw AppError.notFound('Order');
    return toPublicOrder(order);
  }

  async bulkCreateOrders(endClientId: string, rows: BulkOrderRow[]) {
    const results: { row: number; orderNumber: string }[] = [];
    const failed: { row: number; errors: string[] }[] = [];

    for (let i = 0; i < rows.length; i++) {
      try {
        const row = rows[i];
        const orderNumber = await generateOrderNumber();
        const order = await Order.create({
          orderNumber,
          endClientId:   new mongoose.Types.ObjectId(endClientId),
          paymentMode:   row.order_type,
          orderAmount:   row.order_amount,
          codAmount:     row.order_type === 'cod' ? (row.cod_amount ?? 0) : 0,
          recipient: {
            name:  row.recipient_name,
            phone: row.recipient_phone,
            address: {
              line1:   row.address_line1,
              line2:   row.address_line2 || undefined,
              city:    row.city,
              state:   row.state,
              pincode: row.pincode,
            },
          },
          package: {
            weightGrams: row.weight_grams,
            description: row.description || undefined,
          },
          notes:         row.notes || null,
          placedByAdmin: false,
        });
        results.push({ row: i + 2, orderNumber: order.orderNumber });
      } catch (err) {
        failed.push({ row: i + 2, errors: [(err as Error).message] });
      }
    }

    return { successCount: results.length, failedCount: failed.length, created: results, failed };
  }

  async adminBulkCreateOrders(adminId: string, endClientId: string, rows: BulkOrderRow[]) {
    const client = await User.findOne({ _id: endClientId, role: ROLES.END_CLIENT, deletedAt: null });
    if (!client) throw AppError.notFound('Client');

    const results: { row: number; orderNumber: string }[] = [];
    const failed: { row: number; errors: string[] }[] = [];

    for (let i = 0; i < rows.length; i++) {
      try {
        const row = rows[i];
        const orderNumber = await generateOrderNumber();
        const order = await Order.create({
          orderNumber,
          endClientId:   new mongoose.Types.ObjectId(endClientId),
          paymentMode:   row.order_type,
          orderAmount:   row.order_amount,
          codAmount:     row.order_type === 'cod' ? (row.cod_amount ?? 0) : 0,
          recipient: {
            name:  row.recipient_name,
            phone: row.recipient_phone,
            address: {
              line1:   row.address_line1,
              line2:   row.address_line2 || undefined,
              city:    row.city,
              state:   row.state,
              pincode: row.pincode,
            },
          },
          package: {
            weightGrams: row.weight_grams,
            description: row.description || undefined,
          },
          notes:         row.notes || null,
          placedByAdmin: true,
          placedBy:      new mongoose.Types.ObjectId(adminId),
        });
        results.push({ row: i + 2, orderNumber: order.orderNumber });
      } catch (err) {
        failed.push({ row: i + 2, errors: [(err as Error).message] });
      }
    }

    return { successCount: results.length, failedCount: failed.length, created: results, failed };
  }
}

export default new OrderService();

import mongoose from 'mongoose';
import { Order } from '../models/orderModel';
import { User } from '../models/userModel';
import { ORDER_STATUS } from '../constants/order';
import { ROLES } from '../constants/roles';

export type GroupBy = 'day' | 'week' | 'month';

const IN_TRANSIT_STATUSES = [
  ORDER_STATUS.MANIFESTED,
  ORDER_STATUS.PICKED_UP,
  ORDER_STATUS.IN_TRANSIT,
  ORDER_STATUS.OUT_FOR_DELIVERY,
];

function dateGroupExpr(field: string, groupBy: GroupBy) {
  const date = `$${field}`;
  if (groupBy === 'month') return { $dateToString: { format: '%Y-%m',       date } };
  if (groupBy === 'week')  return { $dateToString: { format: '%Y-W%V',      date } };
  return                          { $dateToString: { format: '%Y-%m-%d',    date } };
}

function autoGroupBy(from: Date, to: Date): GroupBy {
  const days = (to.getTime() - from.getTime()) / 86_400_000;
  if (days <= 90)  return 'day';
  if (days <= 365) return 'week';
  return 'month';
}

function orderMatch(from: Date, to: Date, clientId?: string): Record<string, unknown> {
  const m: Record<string, unknown> = { deletedAt: null, createdAt: { $gte: from, $lte: to } };
  if (clientId) m.endClientId = new mongoose.Types.ObjectId(clientId);
  return m;
}

class ReportService {
  resolveGroupBy(from: Date, to: Date, requested?: string): GroupBy {
    if (requested === 'day' || requested === 'week' || requested === 'month') return requested;
    return autoGroupBy(from, to);
  }

  async getSummary(from: Date, to: Date, clientId?: string) {
    const periodMs = to.getTime() - from.getTime();
    const prevFrom = new Date(from.getTime() - periodMs);
    const prevTo   = new Date(from.getTime() - 1);

    const [current, previous, clientStats] = await Promise.all([
      Order.aggregate([
        { $match: orderMatch(from, to, clientId) },
        {
          $group: {
            _id:        null,
            totalOrders: { $sum: 1 },
            delivered:   { $sum: { $cond: [{ $eq: ['$status', ORDER_STATUS.DELIVERED] }, 1, 0] } },
            rto:         { $sum: { $cond: [{ $eq: ['$status', ORDER_STATUS.RTO_DELIVERED] }, 1, 0] } },
            inTransit:   { $sum: { $cond: [{ $in: ['$status', IN_TRANSIT_STATUSES] }, 1, 0] } },
            revenue:     { $sum: '$orderAmount' },
            codPending:  {
              $sum: {
                $cond: [
                  { $and: [{ $gt: ['$codAmount', 0] }, { $ne: ['$status', ORDER_STATUS.DELIVERED] }] },
                  '$codAmount',
                  0,
                ],
              },
            },
          },
        },
      ]),
      Order.aggregate([
        { $match: orderMatch(prevFrom, prevTo, clientId) },
        { $group: { _id: null, totalOrders: { $sum: 1 } } },
      ]),
      // Client stats are platform-wide (ignore clientId filter)
      User.aggregate([
        { $match: { role: ROLES.END_CLIENT, deletedAt: null } },
        {
          $group: {
            _id:          null,
            total:        { $sum: 1 },
            active:       { $sum: { $cond: [{ $eq: ['$status', 'approved'] }, 1, 0] } },
            invited:      { $sum: { $cond: [{ $eq: ['$status', 'invited']  }, 1, 0] } },
            newInPeriod:  { $sum: { $cond: [{ $and: [{ $gte: ['$createdAt', from] }, { $lte: ['$createdAt', to] }] }, 1, 0] } },
            newInPrev:    { $sum: { $cond: [{ $and: [{ $gte: ['$createdAt', prevFrom] }, { $lte: ['$createdAt', prevTo] }] }, 1, 0] } },
          },
        },
      ]),
    ]);

    const cur = current[0]     ?? { totalOrders: 0, delivered: 0, rto: 0, inTransit: 0, revenue: 0, codPending: 0 };
    const prv = previous[0]    ?? { totalOrders: 0 };
    const cli = clientStats[0] ?? { total: 0, active: 0, invited: 0, newInPeriod: 0, newInPrev: 0 };

    const total = cur.totalOrders as number;
    return {
      totalOrders:    total,
      totalOrdersPrev: prv.totalOrders as number,
      delivered:      cur.delivered  as number,
      rto:            cur.rto        as number,
      inTransit:      cur.inTransit  as number,
      revenue:        cur.revenue    as number,
      codPending:     cur.codPending as number,
      deliveryRate:   total ? Math.round(((cur.delivered as number) / total) * 1000) / 10 : 0,
      rtoRate:        total ? Math.round(((cur.rto       as number) / total) * 1000) / 10 : 0,
      totalClients:   cli.total        as number,
      activeClients:  cli.active       as number,
      invitedClients: cli.invited      as number,
      newClients:     cli.newInPeriod  as number,
      newClientsPrev: cli.newInPrev    as number,
    };
  }

  async getOrdersOverTime(from: Date, to: Date, groupBy: GroupBy, clientId?: string) {
    return Order.aggregate([
      { $match: orderMatch(from, to, clientId) },
      { $group: { _id: dateGroupExpr('createdAt', groupBy), count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
      { $project: { _id: 0, date: '$_id', count: 1 } },
    ]);
  }

  async getClientActivity(from: Date, to: Date, limit = 10) {
    return Order.aggregate([
      { $match: orderMatch(from, to) },
      { $group: { _id: '$endClientId', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: limit },
      {
        $lookup: {
          from: 'users', localField: '_id', foreignField: '_id', as: 'user',
        },
      },
      { $unwind: { path: '$user', preserveNullAndEmptyArrays: false } },
      {
        $project: {
          _id: 0,
          clientId:    { $toString: '$_id' },
          clientName:  '$user.name',
          clientEmail: '$user.email',
          count: 1,
        },
      },
    ]);
  }

  async getClientGrowth(from: Date, to: Date, groupBy: GroupBy) {
    const series = await User.aggregate([
      { $match: { role: ROLES.END_CLIENT, deletedAt: null, createdAt: { $gte: from, $lte: to } } },
      { $group: { _id: dateGroupExpr('createdAt', groupBy), newClients: { $sum: 1 } } },
      { $sort: { _id: 1 } },
      { $project: { _id: 0, date: '$_id', newClients: 1 } },
    ]) as { date: string; newClients: number }[];

    let running = 0;
    return series.map((row) => {
      running += row.newClients;
      return { ...row, cumulative: running };
    });
  }

  async getClientStatusBreakdown() {
    return User.aggregate([
      { $match: { role: ROLES.END_CLIENT, deletedAt: null } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $project: { _id: 0, status: '$_id', count: 1 } },
    ]);
  }

  async getOrdersPerClientOverTime(from: Date, to: Date, groupBy: GroupBy, clientId?: string, limit = 5) {
    const baseMatch = orderMatch(from, to, clientId);

    if (clientId) {
      const [series, user] = await Promise.all([
        Order.aggregate([
          { $match: baseMatch },
          { $group: { _id: dateGroupExpr('createdAt', groupBy), count: { $sum: 1 } } },
          { $sort: { _id: 1 } },
          { $project: { _id: 0, date: '$_id', clientId: { $literal: clientId }, count: 1 } },
        ]),
        User.findById(clientId).select('name email').lean(),
      ]);
      return {
        clients: [{ clientId, clientName: user?.name ?? user?.email ?? 'Unknown' }],
        series,
      };
    }

    // Find top N clients then get their time series in one aggregation
    const topClients = await Order.aggregate([
      { $match: baseMatch },
      { $group: { _id: '$endClientId', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: limit },
      { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
      { $unwind: { path: '$user', preserveNullAndEmptyArrays: false } },
      { $project: { _id: 0, clientId: { $toString: '$_id' }, clientName: '$user.name', clientEmail: '$user.email' } },
    ]) as { clientId: string; clientName: string | null; clientEmail: string }[];

    if (topClients.length === 0) return { clients: [], series: [] };

    const topIds = topClients.map((c) => new mongoose.Types.ObjectId(c.clientId));

    const series = await Order.aggregate([
      { $match: { ...baseMatch, endClientId: { $in: topIds } } },
      {
        $group: {
          _id: { date: dateGroupExpr('createdAt', groupBy), clientId: '$endClientId' },
          count: { $sum: 1 },
        },
      },
      { $sort: { '_id.date': 1 } },
      {
        $project: {
          _id: 0, date: '$_id.date', clientId: { $toString: '$_id.clientId' }, count: 1,
        },
      },
    ]);

    return { clients: topClients, series };
  }
}

export default new ReportService();

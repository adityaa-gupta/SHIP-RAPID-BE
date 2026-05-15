import mongoose from 'mongoose';
import { AuditLog, IAuditLog } from '../models/auditLogModel';
import { PaginationMeta } from '../lib/QueryBuilder';

interface AuditLogEntry {
  id: string;
  action: string;
  performedBy: { id: string; name: string | null; email: string } | null;
  targetId: string | null;
  targetModel: string | null;
  details: Record<string, unknown> | null;
  createdAt: Date;
}

const toEntry = (log: IAuditLog & { performedBy: any }): AuditLogEntry => ({
  id: String(log._id),
  action: log.action,
  performedBy: log.performedBy
    ? { id: String(log.performedBy._id), name: log.performedBy.name ?? null, email: log.performedBy.email }
    : null,
  targetId: log.targetId ? String(log.targetId) : null,
  targetModel: log.targetModel,
  details: log.details,
  createdAt: log.createdAt,
});

class AuditLogService {
  async listLogs(
    query: Record<string, string>,
    targetId?: string,
  ): Promise<{ data: AuditLogEntry[]; meta: PaginationMeta }> {
    const page = Math.max(1, parseInt(query.page ?? '1', 10));
    const limit = Math.min(100, Math.max(1, parseInt(query.limit ?? '20', 10)));
    const skip = (page - 1) * limit;

    const filter: Record<string, unknown> = {};
    if (targetId) filter.targetId = new mongoose.Types.ObjectId(targetId);
    if (query.action) filter.action = query.action;

    const [logs, total] = await Promise.all([
      AuditLog.find(filter)
        .populate('performedBy', 'name email')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      AuditLog.countDocuments(filter),
    ]);

    return {
      data: (logs as any[]).map(toEntry),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }
}

export default new AuditLogService();

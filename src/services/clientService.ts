import crypto from 'crypto';
import mongoose from 'mongoose';
import { User, IUser } from '../models/userModel';
import { Kyc } from '../models/kycModel';
import { AuditLog } from '../models/auditLogModel';
import { hashPassword } from '../helpers/authHelper';
import { AppError } from '../lib/AppError';
import { ROLES } from '../constants/roles';
import { STATUS, type UserStatus } from '../constants/status';
import { AUDIT_ACTIONS } from '../constants/auditActions';
import { sendMail } from '../lib/mailer';
import { templates } from '../lib/emailTemplates';
import { toCsv } from '../lib/csvHelper';
import { type DeliveryType } from '../constants/deliveryTypes';

// Turn a mail-send failure into a readable reason (proxy status or message).
function mailErrorDetail(e: unknown): string {
  const err = e as { response?: { status?: number; data?: unknown }; message?: string };
  if (err?.response?.status) return `mail service responded ${err.response.status}`;
  return err?.message ?? 'unknown error';
}

interface PublicClient {
  id: string;
  email: string;
  name: string | null;
  status: string;
  deliveryType: string;
  rateCardAssignments: Record<string, string>;
  createdAt: Date;
  kycStatus: string | null;
}

const toPublicClient = (user: IUser, kycStatus: string | null = null): PublicClient => {
  const assignments: Record<string, string> = {};
  const raw = (user.rateCardAssignments ?? {}) as Record<string, unknown>;
  for (const [type, id] of Object.entries(raw)) {
    if (id) assignments[type] = String(id);
  }
  return {
    id: String(user._id),
    email: user.email,
    name: user.name ?? null,
    status: user.status,
    deliveryType: user.deliveryType,
    rateCardAssignments: assignments,
    createdAt: user.createdAt,
    kycStatus,
  };
};

class ClientService {
  async createClient(
    name: string,
    email: string,
    mobile: string,
    password: string,
    adminId: string,
  ): Promise<PublicClient> {
    const existing = await User.findOne({ email });
    if (existing) throw AppError.conflict('A user with this email already exists');

    const passwordHash = await hashPassword(password);

    const user = await User.create({
      email,
      name,
      mobile,
      passwordHash,
      role: ROLES.END_CLIENT,
      status: STATUS.PENDING,
    });

    await AuditLog.create({
      action: AUDIT_ACTIONS.CLIENT_CREATED,
      performedBy: new mongoose.Types.ObjectId(adminId),
      targetId: user._id as mongoose.Types.ObjectId,
      targetModel: 'User',
      details: { name, email },
    });

    return toPublicClient(user);
  }

  async inviteClient(name: string, email: string, adminId: string): Promise<PublicClient> {
    const existing = await User.findOne({ email });
    if (existing) throw AppError.conflict('A user with this email already exists');

    const plainToken = crypto.randomBytes(32).toString('hex');
    const hashedToken = crypto.createHash('sha256').update(plainToken).digest('hex');

    const user = await User.create({
      email,
      name,
      passwordHash: '',
      role: ROLES.END_CLIENT,
      status: STATUS.INVITED,
      inviteToken: hashedToken,
      inviteTokenExpiry: new Date(Date.now() + 48 * 60 * 60 * 1000),
    });

    await AuditLog.create({
      action: AUDIT_ACTIONS.CLIENT_INVITED,
      performedBy: new mongoose.Types.ObjectId(adminId),
      targetId: user._id as mongoose.Types.ObjectId,
      targetModel: 'User',
      details: { name, email },
    });

    const inviteUrl = `${process.env.FRONTEND_URL}/accept-invite?token=${plainToken}`;
    const { subject, html } = templates.clientInvite(name, inviteUrl);
    try {
      await sendMail({ to: email, subject, html });
    } catch (e) {
      console.error('[mailer] client invite failed:', e);
      throw new AppError(
        'INTERNAL_SERVER_ERROR',
        `The client was created but the invite email could not be sent (${mailErrorDetail(e)}). Please check the mailer configuration.`,
        502,
      );
    }

    return toPublicClient(user);
  }

  async listClients(
    query: Record<string, string>,
  ): Promise<{ data: PublicClient[]; meta: { page: number; limit: number; total: number; totalPages: number } }> {
    const page = Math.max(1, parseInt(query.page ?? '1', 10));
    const limit = Math.min(100, Math.max(1, parseInt(query.limit ?? '20', 10)));
    const skip = (page - 1) * limit;
    const sortField = typeof query.sort === 'string' && query.sort.replace(/^-/, '') ? query.sort.replace(/^-/, '') : 'createdAt';
    const sortDir = typeof query.sort === 'string' && !query.sort.startsWith('-') ? 1 : -1;

    const baseFilter: Record<string, unknown> = { role: ROLES.END_CLIENT, deletedAt: null };
    if (query.status) baseFilter.status = query.status;
    if (query.deliveryType) {
      const types = query.deliveryType.split(',').filter(Boolean);
      if (types.length === 1) baseFilter.deliveryType = types[0];
      else if (types.length > 1) baseFilter.deliveryType = { $in: types };
    }
    if (query.search) {
      baseFilter.$or = [
        { name: { $regex: query.search, $options: 'i' } },
        { email: { $regex: query.search, $options: 'i' } },
      ];
    }

    const [users, total] = await Promise.all([
      User.find(baseFilter).sort({ [sortField]: sortDir }).skip(skip).limit(limit),
      User.countDocuments(baseFilter),
    ]);

    const userIds = users.map((u) => u._id);
    const kycRecords = await Kyc.find({ endClientId: { $in: userIds }, deletedAt: null }).select('endClientId status');
    const kycMap: Record<string, string> = {};
    for (const k of kycRecords) kycMap[String(k.endClientId)] = k.status;

    return {
      data: users.map((u) => toPublicClient(u, kycMap[String(u._id)] ?? null)),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async resendInvite(clientId: string, adminId: string): Promise<void> {
    const user = await User.findOne({ _id: clientId, role: ROLES.END_CLIENT, deletedAt: null });
    if (!user) throw AppError.notFound('Client');
    if (user.status !== STATUS.INVITED) {
      throw AppError.badRequest('Invite can only be resent for clients with pending invite status');
    }

    const plainToken = crypto.randomBytes(32).toString('hex');
    const hashedToken = crypto.createHash('sha256').update(plainToken).digest('hex');

    user.inviteToken = hashedToken;
    user.inviteTokenExpiry = new Date(Date.now() + 48 * 60 * 60 * 1000);
    await user.save();

    await AuditLog.create({
      action: AUDIT_ACTIONS.CLIENT_INVITE_RESENT,
      performedBy: new mongoose.Types.ObjectId(adminId),
      targetId: user._id as mongoose.Types.ObjectId,
      targetModel: 'User',
      details: { email: user.email },
    });

    const inviteUrl = `${process.env.FRONTEND_URL}/accept-invite?token=${plainToken}`;
    const { subject, html } = templates.clientInvite(user.name ?? user.email, inviteUrl);
    // Await the send and surface failures — previously the error was swallowed,
    // so the API reported "resent successfully" even when no email went out.
    try {
      await sendMail({ to: user.email, subject, html });
    } catch (e) {
      console.error('resend invite mail failed:', e);
      throw new AppError(
        'INTERNAL_SERVER_ERROR',
        `The invite link was refreshed but the email could not be sent (${mailErrorDetail(e)}). Please check the mailer configuration.`,
        502,
      );
    }
  }

  async exportClients(query: Record<string, string>): Promise<string> {
    const filter: Record<string, unknown> = { role: ROLES.END_CLIENT, deletedAt: null };
    if (query.status) filter.status = query.status;
    if (query.deliveryType) {
      const types = query.deliveryType.split(',').filter(Boolean);
      if (types.length === 1) filter.deliveryType = types[0];
      else if (types.length > 1) filter.deliveryType = { $in: types };
    }
    if (query.search) {
      filter.$or = [
        { name:  { $regex: query.search, $options: 'i' } },
        { email: { $regex: query.search, $options: 'i' } },
      ];
    }

    const users = await User.find(filter).sort({ createdAt: -1 }).limit(10_000);

    const headers = ['Name', 'Email', 'Status', 'Delivery Type', 'Joined Date'];
    const rows = users.map((u) => [
      u.name ?? '',
      u.email,
      u.status,
      u.deliveryType,
      u.createdAt.toISOString().slice(0, 10),
    ]);

    return toCsv(headers, rows);
  }

  async getClientById(clientId: string): Promise<PublicClient> {
    const user = await User.findOne({ _id: clientId, role: ROLES.END_CLIENT, deletedAt: null });
    if (!user) throw AppError.notFound('Client');
    const kyc = await Kyc.findOne({ endClientId: user._id, deletedAt: null }).select('status');
    return toPublicClient(user, kyc?.status ?? null);
  }

  async updateClientStatus(
    clientId: string, adminId: string, status: UserStatus, canReviewKyc: boolean,
  ): Promise<PublicClient> {
    const user = await User.findOne({ _id: clientId, role: ROLES.END_CLIENT, deletedAt: null });
    if (!user) throw AppError.notFound('Client');

    const kyc = await Kyc.findOne({ endClientId: user._id, deletedAt: null }).select('status');
    // These statuses are KYC decisions. Re-enabling a client whose KYC is already approved is not.
    const isKycDecision = status === STATUS.REJECTED || status === STATUS.ON_HOLD
      || (status === STATUS.APPROVED && kyc?.status !== 'approved');
    if (isKycDecision && !canReviewKyc) {
      throw AppError.forbidden("You don't have permission to do this (Approve, reject or hold KYC).");
    }

    const previousStatus = user.status;
    user.status = status;
    await user.save();

    await AuditLog.create({
      action: AUDIT_ACTIONS.END_CLIENT_STATUS_CHANGED,
      performedBy: new mongoose.Types.ObjectId(adminId),
      targetId: user._id as mongoose.Types.ObjectId,
      targetModel: 'User',
      details: { previousStatus, status },
    });

    return toPublicClient(user, kyc?.status ?? null);
  }

  async updateDeliveryType(clientId: string, adminId: string, deliveryType: 'manual' | 'auto'): Promise<PublicClient> {
    const user = await User.findOne({ _id: clientId, role: ROLES.END_CLIENT, deletedAt: null });
    if (!user) throw AppError.notFound('Client');

    user.deliveryType = deliveryType;
    await user.save();

    await AuditLog.create({
      action: AUDIT_ACTIONS.END_CLIENT_DELIVERY_TYPE_CHANGED,
      performedBy: new mongoose.Types.ObjectId(adminId),
      targetId: user._id as mongoose.Types.ObjectId,
      targetModel: 'User',
      details: { deliveryType },
    });

    const kyc = await Kyc.findOne({ endClientId: user._id, deletedAt: null }).select('status');
    return toPublicClient(user, kyc?.status ?? null);
  }

  async assignRateCard(
    clientId: string,
    adminId: string,
    deliveryType: DeliveryType,
    rateCardId: string | null,
  ): Promise<PublicClient> {
    const user = await User.findOne({ _id: clientId, role: ROLES.END_CLIENT, deletedAt: null });
    if (!user) throw AppError.notFound('Client');

    const assignments = (user.rateCardAssignments ?? {}) as Record<string, mongoose.Types.ObjectId | null>;
    assignments[deliveryType] = rateCardId ? new mongoose.Types.ObjectId(rateCardId) : null;
    user.rateCardAssignments = assignments;
    user.markModified('rateCardAssignments');
    await user.save();

    await AuditLog.create({
      action: AUDIT_ACTIONS.END_CLIENT_DELIVERY_TYPE_CHANGED,
      performedBy: new mongoose.Types.ObjectId(adminId),
      targetId: user._id as mongoose.Types.ObjectId,
      targetModel: 'User',
      details: { deliveryType, rateCardId },
    });

    const kyc = await Kyc.findOne({ endClientId: user._id, deletedAt: null }).select('status');
    return toPublicClient(user, kyc?.status ?? null);
  }
}

export default new ClientService();

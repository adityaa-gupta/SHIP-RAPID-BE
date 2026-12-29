import crypto from 'crypto';
import mongoose from 'mongoose';
import { User, IUser } from '../models/userModel';
import { AdminRole } from '../models/adminRoleModel';
import { AuditLog } from '../models/auditLogModel';
import { AUDIT_ACTIONS, type AuditAction } from '../constants/auditActions';
import { ROLES } from '../constants/roles';
import { STATUS } from '../constants/status';
import { AppError } from '../lib/AppError';
import { sendMail } from '../lib/mailer';
import { templates } from '../lib/emailTemplates';
import type { InviteMemberInput } from '../validators/teamValidator';

const INVITE_TTL_MS = 48 * 60 * 60 * 1000;

const toMember = (user: IUser, roleName: string | null) => ({
  id: String(user._id),
  name: user.name,
  email: user.email,
  status: user.status,
  isSuperAdmin: user.role === ROLES.ADMIN,
  roleId: user.adminRoleId ? String(user.adminRoleId) : null,
  roleName: user.role === ROLES.ADMIN ? 'Super Admin' : roleName,
  lastLoginAt: user.lastLoginAt,
  createdAt: user.createdAt,
});

class TeamService {
  private audit(action: AuditAction, adminId: string, user: IUser, details: Record<string, unknown>) {
    return AuditLog.create({
      action,
      performedBy: new mongoose.Types.ObjectId(adminId),
      targetId: user._id as mongoose.Types.ObjectId,
      targetModel: 'User',
      details,
    });
  }

  private async findRole(roleId: unknown) {
    const role = await AdminRole.findOne({ _id: roleId, deletedAt: null });
    if (!role) throw AppError.badRequest('Select a valid role');
    return role;
  }

  // Only staff can be changed here — never super admins or clients.
  private async findMember(id: string): Promise<IUser> {
    const user = await User.findOne({ _id: id, role: ROLES.STAFF, deletedAt: null });
    if (!user) throw AppError.notFound('Team member');
    return user;
  }

  private async withRoleName(user: IUser) {
    const role = await AdminRole.findOne({ _id: user.adminRoleId, deletedAt: null });
    return toMember(user, role?.name ?? null);
  }

  private newInvite() {
    const token = crypto.randomBytes(32).toString('hex');
    return {
      token,
      fields: {
        inviteToken: crypto.createHash('sha256').update(token).digest('hex'),
        inviteTokenExpiry: new Date(Date.now() + INVITE_TTL_MS),
      },
    };
  }

  private async sendInvite(user: IUser, roleName: string, token: string): Promise<void> {
    const url = `${process.env.FRONTEND_URL}/accept-invite?token=${token}&team=1`;
    const { subject, html } = templates.teamInvite(user.name ?? user.email, roleName, url);
    try {
      await sendMail({ to: user.email, subject, html });
    } catch (e) {
      console.error('[mailer] team invite failed:', e);
      throw new AppError(
        'INTERNAL_SERVER_ERROR',
        'The team member was saved but the invite email could not be sent. Use "Resend invite" to try again.',
        502,
      );
    }
  }

  async list() {
    const users = await User.find({ role: { $in: [ROLES.ADMIN, ROLES.STAFF] }, deletedAt: null }).sort({ role: 1, createdAt: 1 });
    const roles = await AdminRole.find({ _id: { $in: users.map((u) => u.adminRoleId).filter(Boolean) } }).select('name');
    const names = new Map(roles.map((r) => [String(r._id), r.name]));
    return users.map((u) => toMember(u, names.get(String(u.adminRoleId)) ?? null));
  }

  async invite({ name, email, roleId }: InviteMemberInput, adminId: string) {
    const role = await this.findRole(roleId);
    if (await User.exists({ email })) throw AppError.conflict('A user with this email already exists');

    const { token, fields } = this.newInvite();
    const user = await User.create({
      name, email, role: ROLES.STAFF, adminRoleId: role._id, status: STATUS.INVITED, ...fields,
    });
    await this.audit(AUDIT_ACTIONS.TEAM_MEMBER_INVITED, adminId, user, { name, email, role: role.name });
    await this.sendInvite(user, role.name, token);
    return toMember(user, role.name);
  }

  async resendInvite(id: string, adminId: string): Promise<void> {
    const user = await this.findMember(id);
    if (user.status !== STATUS.INVITED) throw AppError.badRequest('This person has already joined');
    const role = await this.findRole(user.adminRoleId);

    const { token, fields } = this.newInvite();
    user.set(fields);
    await user.save();
    await this.audit(AUDIT_ACTIONS.TEAM_MEMBER_INVITE_RESENT, adminId, user, { email: user.email });
    await this.sendInvite(user, role.name, token);
  }

  async changeRole(id: string, roleId: string, adminId: string) {
    const user = await this.findMember(id);
    const role = await this.findRole(roleId);
    const previous = await AdminRole.findById(user.adminRoleId).select('name');
    user.adminRoleId = role._id as mongoose.Types.ObjectId;
    await user.save();
    await this.audit(AUDIT_ACTIONS.TEAM_MEMBER_ROLE_CHANGED, adminId, user, { from: previous?.name ?? null, to: role.name });
    return toMember(user, role.name);
  }

  async setActive(id: string, active: boolean, adminId: string) {
    const user = await this.findMember(id);
    const previousStatus = user.status;
    if (active) {
      // Someone who never set a password goes back to "invited" and needs a fresh invite.
      if (user.status === STATUS.INACTIVE) user.status = user.passwordHash ? STATUS.APPROVED : STATUS.INVITED;
    } else {
      user.status = STATUS.INACTIVE;
      user.inviteToken = null;          // an unused invite link must stop working too
      user.inviteTokenExpiry = null;
    }
    if (user.status !== previousStatus) {
      await user.save();
      await this.audit(AUDIT_ACTIONS.TEAM_MEMBER_STATUS_CHANGED, adminId, user, { previousStatus, status: user.status });
    }
    return this.withRoleName(user);
  }
}

export default new TeamService();

import crypto from 'crypto';
import mongoose from 'mongoose';
import { User, IUser } from '../models/userModel';
import { AuditLog } from '../models/auditLogModel';
import { hashPassword, comparePassword, generateTokens, Tokens } from '../helpers/authHelper';
import { ROLES } from '../constants/roles';
import { STATUS } from '../constants/status';
import { AUDIT_ACTIONS } from '../constants/auditActions';
import { AppError } from '../lib/AppError';
import { sendMail } from '../lib/mailer';
import { templates } from '../lib/emailTemplates';
import { getAccess, type Access } from './accessService';

interface PublicUser {
  id: string;
  email: string;
  name: string | null;
  mobile: string | null;
  role: string;
  status: string;
}

interface LoginResult {
  user: PublicUser & Access;
  tokens: Tokens;
}

const toPublicUser = (user: IUser): PublicUser => ({
  id: String(user._id),
  email: user.email,
  name: user.name ?? null,
  mobile: user.mobile ?? null,
  role: user.role,
  status: user.status,
});

class AuthService {
  async registerUser(email: string, password: string): Promise<PublicUser> {
    const existing = await User.findOne({ email });
    if (existing) {
      throw AppError.conflict('An account with this email already exists');
    }

    const passwordHash = await hashPassword(password);

    const user = await User.create({
      email,
      passwordHash,
      role: ROLES.END_CLIENT,
      status: STATUS.PENDING,
    });

    const { subject, html } = templates.userRegistered();
    sendMail({ to: email, subject, html }).catch((e) =>
      console.error('welcome mail failed:', e.message),
    );

    return toPublicUser(user);
  }

  async forgotPassword(email: string): Promise<void> {
    const user = await User.findOne({ email, deletedAt: null });
    if (!user) return; // silently succeed to avoid email enumeration

    const plainToken = crypto.randomBytes(32).toString('hex');
    const hashedToken = crypto.createHash('sha256').update(plainToken).digest('hex');

    user.passwordResetToken = hashedToken;
    user.passwordResetExpiry = new Date(Date.now() + 30 * 60 * 1000);
    await user.save();

    const resetUrl = `${process.env.FRONTEND_URL}/reset-password?token=${plainToken}`;
    const { subject, html } = templates.forgotPassword(user.name ?? '', resetUrl);
    sendMail({ to: user.email, subject, html }).catch((e) =>
      console.error('forgot password mail failed:', e.message),
    );
  }

  async resetPassword(token: string, newPassword: string): Promise<void> {
    const hashedToken = crypto.createHash('sha256').update(token).digest('hex');
    const user = await User.findOne({
      passwordResetToken: hashedToken,
      passwordResetExpiry: { $gt: new Date() },
      deletedAt: null,
    });

    if (!user) throw AppError.badRequest('Reset link is invalid or has expired.');

    user.passwordHash = await hashPassword(newPassword);
    user.passwordResetToken = null;
    user.passwordResetExpiry = null;
    await user.save();
  }

  async acceptInvite(token: string, password: string): Promise<LoginResult> {
    const hashedToken = crypto.createHash('sha256').update(token).digest('hex');
    const user = await User.findOne({
      inviteToken: hashedToken,
      inviteTokenExpiry: { $gt: new Date() },
      deletedAt: null,
    });

    if (!user) throw AppError.badRequest('Invite link is invalid or has expired.');

    user.passwordHash = await hashPassword(password);
    user.inviteToken = null;
    user.inviteTokenExpiry = null;
    // Clients still have KYC to do; team members are ready to work.
    const isStaff = user.role === ROLES.STAFF;
    user.status = isStaff ? STATUS.APPROVED : STATUS.PENDING;
    await user.save();

    AuditLog.create({
      action: isStaff ? AUDIT_ACTIONS.TEAM_MEMBER_JOINED : AUDIT_ACTIONS.CLIENT_ONBOARDED,
      performedBy: user._id as mongoose.Types.ObjectId,
      targetId: user._id as mongoose.Types.ObjectId,
      targetModel: 'User',
      details: { email: user.email },
    }).catch((e) => console.error('client onboarded audit log failed:', e.message));

    return {
      user: { ...toPublicUser(user), ...(await getAccess(user)) },
      tokens: generateTokens(user),
    };
  }

  async loginUser(email: string, password: string): Promise<LoginResult> {
    const user = await User.findOne({ email, deletedAt: null });

    if (!user) {
      throw AppError.unauthorized('Invalid email or password');
    }

    if (user.status === STATUS.INVITED) {
      throw AppError.forbidden('Please accept your invite email and set a password before logging in.');
    }
    if (user.status === STATUS.INACTIVE || user.status === STATUS.REJECTED) {
      throw AppError.forbidden(`Account is ${user.status}. Please contact support.`);
    }

    const isMatch = await comparePassword(password, user.passwordHash);
    if (!isMatch) {
      throw AppError.unauthorized('Invalid email or password');
    }

    user.lastLoginAt = new Date();
    await user.save();

    return {
      user: { ...toPublicUser(user), ...(await getAccess(user)) },
      tokens: generateTokens(user),
    };
  }
}

export default new AuthService();

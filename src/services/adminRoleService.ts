import mongoose from 'mongoose';
import { AdminRole, IAdminRole } from '../models/adminRoleModel';
import { User } from '../models/userModel';
import { AuditLog } from '../models/auditLogModel';
import { AUDIT_ACTIONS, type AuditAction } from '../constants/auditActions';
import { ROLES } from '../constants/roles';
import { AppError } from '../lib/AppError';
import type { RoleInput } from '../validators/teamValidator';

const toPublicRole = (role: IAdminRole, memberCount = 0) => ({
  id: String(role._id),
  name: role.name,
  description: role.description,
  permissions: role.permissions,
  memberCount,
  createdAt: role.createdAt,
  updatedAt: role.updatedAt,
});

const isDuplicateKey = (e: unknown): boolean => (e as { code?: number })?.code === 11000;

class AdminRoleService {
  private audit(action: AuditAction, adminId: string, role: IAdminRole, details: Record<string, unknown>) {
    return AuditLog.create({
      action,
      performedBy: new mongoose.Types.ObjectId(adminId),
      targetId: role._id as mongoose.Types.ObjectId,
      targetModel: 'AdminRole',
      details,
    });
  }

  private countMembers(roleId: unknown) {
    return User.countDocuments({ role: ROLES.STAFF, adminRoleId: roleId, deletedAt: null });
  }

  async list() {
    const [roles, counts] = await Promise.all([
      AdminRole.find({ deletedAt: null }).sort({ nameKey: 1 }),
      User.aggregate<{ _id: mongoose.Types.ObjectId; n: number }>([
        { $match: { role: ROLES.STAFF, deletedAt: null } },
        { $group: { _id: '$adminRoleId', n: { $sum: 1 } } },
      ]),
    ]);
    const byRole = new Map(counts.map((c) => [String(c._id), c.n]));
    return roles.map((r) => toPublicRole(r, byRole.get(String(r._id)) ?? 0));
  }

  async create(input: RoleInput, adminId: string) {
    try {
      const role = await AdminRole.create({ ...input, nameKey: input.name.toLowerCase() });
      await this.audit(AUDIT_ACTIONS.ROLE_CREATED, adminId, role, { name: role.name, permissions: input.permissions });
      return toPublicRole(role);
    } catch (e) {
      if (isDuplicateKey(e)) throw AppError.conflict('A role with this name already exists');
      throw e;
    }
  }

  async update(id: string, input: RoleInput, adminId: string) {
    const role = await AdminRole.findOne({ _id: id, deletedAt: null });
    if (!role) throw AppError.notFound('Role');

    const before = [...role.permissions];
    const previousName = role.name;
    role.set({ ...input, nameKey: input.name.toLowerCase() });
    try {
      await role.save();
    } catch (e) {
      if (isDuplicateKey(e)) throw AppError.conflict('A role with this name already exists');
      throw e;
    }

    await this.audit(AUDIT_ACTIONS.ROLE_UPDATED, adminId, role, {
      previousName,
      name: role.name,
      added: input.permissions.filter((p) => !before.includes(p)),
      removed: before.filter((p) => !input.permissions.includes(p)),
    });
    return toPublicRole(role, await this.countMembers(role._id));
  }

  async remove(id: string, adminId: string): Promise<void> {
    const role = await AdminRole.findOne({ _id: id, deletedAt: null });
    if (!role) throw AppError.notFound('Role');
    const members = await this.countMembers(role._id);
    if (members > 0) {
      throw AppError.conflict(`${members} team member${members === 1 ? ' has' : 's have'} this role. Give them another role first.`);
    }
    role.deletedAt = new Date();
    await role.save();
    await this.audit(AUDIT_ACTIONS.ROLE_DELETED, adminId, role, { name: role.name });
  }
}

export default new AdminRoleService();

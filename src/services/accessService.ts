import { User, IUser } from '../models/userModel';
import { AdminRole } from '../models/adminRoleModel';
import { ROLES } from '../constants/roles';
import { STATUS } from '../constants/status';
import { ALL_PERMISSIONS, isPermission, type Permission } from '../constants/permissions';

export interface Access {
  roleName: string | null;
  permissions: Permission[];
}

/** What this user may do in the admin panel. Clients get nothing. */
export async function getAccess(user: IUser): Promise<Access> {
  if (user.role === ROLES.ADMIN) return { roleName: 'Super Admin', permissions: ALL_PERMISSIONS };
  if (user.role !== ROLES.STAFF || !user.adminRoleId) return { roleName: null, permissions: [] };
  const role = await AdminRole.findOne({ _id: user.adminRoleId, deletedAt: null });
  return { roleName: role?.name ?? null, permissions: (role?.permissions ?? []).filter(isPermission) };
}

/** The signed-in admin-panel user, or null if the account is gone or disabled. */
export async function findActiveUser(id: string): Promise<IUser | null> {
  const user = await User.findOne({ _id: id, deletedAt: null });
  if (!user || user.status === STATUS.INACTIVE || user.status === STATUS.REJECTED) return null;
  return user;
}

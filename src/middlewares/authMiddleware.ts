import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { errorResponse } from '../helpers/responseHelper';
import { TokenPayload } from '../helpers/authHelper';
import { ROLES } from '../constants/roles';
import { permissionLabel, type Permission } from '../constants/permissions';
import { findActiveUser, getAccess } from '../services/accessService';

export const requireAuth = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith('Bearer ')) {
    errorResponse(res, 'UNAUTHORIZED', 'Authentication token is missing or invalid', null, 401);
    return;
  }

  const token = authHeader.split(' ')[1];

  try {
    const decoded = jwt.verify(token, process.env.JWT_ACCESS_SECRET) as TokenPayload;
    req.user = { id: decoded.id, role: decoded.role };
    next();
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) {
      errorResponse(res, 'UNAUTHORIZED', 'Token has expired', null, 401);
    } else {
      errorResponse(res, 'UNAUTHORIZED', 'Invalid token', null, 401);
    }
  }
};

export const requireRole = (role: string) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user || req.user.role !== role) {
      errorResponse(res, 'FORBIDDEN', `Access denied. Requires ${role} role.`, null, 403);
      return;
    }
    next();
  };
};

/**
 * Lets super admins and staff into the admin API and loads what they may do.
 * Read from the database on every request (not from the token), so changing a role
 * or disabling someone takes effect immediately.
 */
export const requireAdminPanel = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const user = await findActiveUser(req.user!.id);
    if (!user) {
      errorResponse(res, 'UNAUTHORIZED', 'Account not found or disabled', null, 401);
      return;
    }
    if (user.role !== ROLES.ADMIN && user.role !== ROLES.STAFF) {
      errorResponse(res, 'FORBIDDEN', 'Access denied. Requires admin access.', null, 403);
      return;
    }
    req.user = { id: String(user._id), role: user.role, permissions: (await getAccess(user)).permissions };
    next();
  } catch (error) {
    console.error('requireAdminPanel:', error);
    errorResponse(res, 'INTERNAL_SERVER_ERROR', 'An unexpected error occurred', null, 500);
  }
};

export const hasPermission = (req: Request, permission: Permission): boolean =>
  !!req.user?.permissions?.includes(permission);

export const denyPermission = (res: Response, permission: Permission): void => {
  errorResponse(res, 'FORBIDDEN', `You don't have permission to do this (${permissionLabel(permission)}).`, null, 403);
};

/** Passes if the user has ANY of the given permissions. Use after requireAdminPanel. */
export const requirePermission = (...permissions: [Permission, ...Permission[]]) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (permissions.some((p) => hasPermission(req, p))) next();
    else denyPermission(res, permissions[0]);
  };
};

/** Roles and team members. Never delegable, so nobody can raise their own access. */
export const requireSuperAdmin = (req: Request, res: Response, next: NextFunction): void => {
  if (req.user?.role === ROLES.ADMIN && req.user.permissions) next();
  else errorResponse(res, 'FORBIDDEN', 'Only a super admin can do this.', null, 403);
};

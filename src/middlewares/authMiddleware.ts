import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { errorResponse } from '../helpers/responseHelper';
import { TokenPayload } from '../helpers/authHelper';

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

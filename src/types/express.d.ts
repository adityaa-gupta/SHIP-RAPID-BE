import 'express';

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        role: string;
        permissions?: import('../constants/permissions').Permission[];   // set by requireAdminPanel
      };
    }
  }
}

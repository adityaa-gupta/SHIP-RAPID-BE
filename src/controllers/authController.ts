import { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import authService from '../services/authService';
import { successResponse, errorResponse } from '../helpers/responseHelper';
import {
  registerSchema,
  loginSchema,
  updateProfileSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  acceptInviteSchema,
} from '../validators/authValidator';
import { AUTH_CONSTANTS } from '../constants/auth';
import { AppError } from '../lib/AppError';
import { User, type IUser } from '../models/userModel';
import { generateTokens, TokenPayload } from '../helpers/authHelper';
import { getAccess } from '../services/accessService';

const PROFILE_FIELDS = '-passwordHash -__v -deletedAt -passwordResetToken -passwordResetExpiry -inviteToken -inviteTokenExpiry';

// Same shape as login, so the FE can refresh its stored user from either endpoint.
const toProfile = async (user: IUser) => ({ ...user.toObject(), id: String(user._id), ...(await getAccess(user)) });

const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  // 'none' required for cross-origin cookie (Vercel → Render); must pair with secure:true
  sameSite: (process.env.NODE_ENV === 'production' ? 'none' : 'lax') as 'none' | 'lax',
  maxAge: 7 * 24 * 60 * 60 * 1000,
};

const handleError = (res: Response, error: unknown, context: string): Response => {
  if (error instanceof AppError) {
    return errorResponse(res, error.code, error.message, error.details, error.statusCode);
  }
  console.error(`${context}:`, error);
  return errorResponse(res, 'INTERNAL_SERVER_ERROR', 'An unexpected error occurred', null, 500);
};

export const register = async (req: Request, res: Response): Promise<void> => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    errorResponse(res, 'VALIDATION_FAILED', 'Invalid input data', parsed.error.format(), 400);
    return;
  }

  try {
    const user = await authService.registerUser(parsed.data.email, parsed.data.password);
    successResponse(res, { user }, null, 201);
  } catch (error) {
    handleError(res, error, 'register');
  }
};

export const login = async (req: Request, res: Response): Promise<void> => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    errorResponse(res, 'VALIDATION_FAILED', 'Invalid input data', parsed.error.format(), 400);
    return;
  }

  try {
    const { user, tokens } = await authService.loginUser(parsed.data.email, parsed.data.password);
    res.cookie(AUTH_CONSTANTS.COOKIE_REFRESH_TOKEN, tokens.refreshToken, COOKIE_OPTIONS);
    successResponse(res, { user, accessToken: tokens.accessToken });
  } catch (error) {
    handleError(res, error, 'login');
  }
};

export const logout = (_req: Request, res: Response): void => {
  res.clearCookie(AUTH_CONSTANTS.COOKIE_REFRESH_TOKEN);
  successResponse(res, { message: 'Logged out successfully' });
};

export const refresh = async (req: Request, res: Response): Promise<void> => {
  const refreshToken = req.cookies[AUTH_CONSTANTS.COOKIE_REFRESH_TOKEN] as string | undefined;

  if (!refreshToken) {
    errorResponse(res, 'UNAUTHORIZED', 'Refresh token is missing', null, 401);
    return;
  }

  try {
    const decoded = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET) as TokenPayload;

    const user = await User.findById(decoded.id);
    if (!user || user.deletedAt !== null || user.status === 'inactive') {
      errorResponse(res, 'UNAUTHORIZED', 'User not found or account disabled', null, 401);
      return;
    }

    const tokens = generateTokens(user);
    res.cookie(AUTH_CONSTANTS.COOKIE_REFRESH_TOKEN, tokens.refreshToken, COOKIE_OPTIONS);
    successResponse(res, { accessToken: tokens.accessToken });
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) {
      errorResponse(res, 'UNAUTHORIZED', 'Invalid or expired refresh token', null, 401);
      return;
    }
    handleError(res, error, 'refresh');
  }
};

export const me = async (req: Request, res: Response): Promise<void> => {
  try {
    const user = await User.findById(req.user!.id).select(PROFILE_FIELDS);
    if (!user) {
      errorResponse(res, 'NOT_FOUND', 'User not found', null, 404);
      return;
    }
    successResponse(res, { user: await toProfile(user) });
  } catch (error) {
    handleError(res, error, 'me');
  }
};

export const forgotPassword = async (req: Request, res: Response): Promise<void> => {
  const parsed = forgotPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    errorResponse(res, 'VALIDATION_FAILED', 'Invalid input data', parsed.error.format(), 400);
    return;
  }

  try {
    await authService.forgotPassword(parsed.data.email);
    successResponse(res, { message: 'If that email is registered, a reset link has been sent.' });
  } catch (error) {
    handleError(res, error, 'forgotPassword');
  }
};

export const resetPassword = async (req: Request, res: Response): Promise<void> => {
  const parsed = resetPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    errorResponse(res, 'VALIDATION_FAILED', 'Invalid input data', parsed.error.format(), 400);
    return;
  }

  try {
    await authService.resetPassword(parsed.data.token, parsed.data.newPassword);
    successResponse(res, { message: 'Password updated successfully. You can now log in.' });
  } catch (error) {
    handleError(res, error, 'resetPassword');
  }
};

export const acceptInvite = async (req: Request, res: Response): Promise<void> => {
  const parsed = acceptInviteSchema.safeParse(req.body);
  if (!parsed.success) {
    errorResponse(res, 'VALIDATION_FAILED', 'Invalid input data', parsed.error.format(), 400);
    return;
  }
  try {
    const { user, tokens } = await authService.acceptInvite(parsed.data.token, parsed.data.password);
    res.cookie(AUTH_CONSTANTS.COOKIE_REFRESH_TOKEN, tokens.refreshToken, COOKIE_OPTIONS);
    successResponse(res, { user, accessToken: tokens.accessToken });
  } catch (error) {
    handleError(res, error, 'acceptInvite');
  }
};

export const updateMe = async (req: Request, res: Response): Promise<void> => {
  const parsed = updateProfileSchema.safeParse(req.body);
  if (!parsed.success) {
    errorResponse(res, 'VALIDATION_FAILED', 'Invalid input data', parsed.error.format(), 400);
    return;
  }

  try {
    const user = await User.findByIdAndUpdate(
      req.user!.id,
      { $set: parsed.data },
      { new: true, runValidators: true },
    ).select(PROFILE_FIELDS);

    if (!user) {
      errorResponse(res, 'NOT_FOUND', 'User not found', null, 404);
      return;
    }
    successResponse(res, { user: await toProfile(user) });
  } catch (error) {
    handleError(res, error, 'updateMe');
  }
};

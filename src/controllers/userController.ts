import { Request, Response } from 'express';
import userService from '../services/userService';
import { successResponse, errorResponse } from '../helpers/responseHelper';
import { AppError } from '../lib/AppError';

export const getUsers = async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await userService.getAllUsers(req.query);
    successResponse(res, result.data, result.meta);
  } catch (error) {
    if (error instanceof AppError) {
      errorResponse(res, error.code, error.message, error.details, error.statusCode);
      return;
    }
    console.error('getUsers:', error);
    errorResponse(res, 'INTERNAL_SERVER_ERROR', 'An unexpected error occurred', null, 500);
  }
};

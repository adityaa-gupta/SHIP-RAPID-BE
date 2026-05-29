import { Request, Response } from 'express';
import { Pincode } from '../models/pincodeModel';
import { successResponse, errorResponse } from '../helpers/responseHelper';

export const lookupPincode = async (req: Request, res: Response): Promise<void> => {
  const pincode = String(req.params.pincode);
  if (!/^\d{6}$/.test(pincode)) {
    errorResponse(res, 'VALIDATION_FAILED', 'Pincode must be exactly 6 digits', null, 400);
    return;
  }
  const record = await Pincode.findOne({ pincode });
  if (!record) {
    errorResponse(res, 'NOT_FOUND', 'Pincode not found', null, 404);
    return;
  }
  successResponse(res, { pincode: record.pincode, city: record.city, district: record.district, state: record.state });
};

export const listStates = async (_req: Request, res: Response): Promise<void> => {
  const states = await Pincode.distinct('state');
  successResponse(res, { states: states.sort() });
};

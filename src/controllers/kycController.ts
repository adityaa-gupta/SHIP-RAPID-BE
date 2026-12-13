import { Request, Response } from "express";
import { submitKycSchema, reviewKycSchema } from "../validators/kycValidator";
import { successResponse, errorResponse } from "../helpers/responseHelper";
import { signFileFields } from "../lib/storage";
import { AppError } from "../lib/AppError";
import * as kycService from "../services/kycService";

const handleError = (
  res: Response,
  error: unknown,
  context: string,
): Response => {
  if (error instanceof AppError) {
    return errorResponse(
      res,
      error.code,
      error.message,
      error.details,
      error.statusCode,
    );
  }
  console.error(`${context}:`, error);
  return errorResponse(
    res,
    "INTERNAL_SERVER_ERROR",
    "An unexpected error occurred",
    null,
    500,
  );
};

export const submitKyc = async (req: Request, res: Response): Promise<void> => {
  const parsed = submitKycSchema.safeParse(req.body);
  if (!parsed.success) {
    errorResponse(
      res,
      "VALIDATION_FAILED",
      "Invalid input data",
      parsed.error.format(),
      400,
    );
    return;
  }

  try {
    const files = (req.files as Express.Multer.File[]) ?? [];
    const kyc = await kycService.submitKyc(
      req.user!.id,
      req.body as Record<string, unknown>,
      files,
    );
    successResponse(res, { kyc: await signFileFields(kyc) }, null, 201);
  } catch (error) {
    handleError(res, error, "submitKyc");
  }
};

export const saveKycDraft = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const files = (req.files as Express.Multer.File[]) ?? [];
    const kyc = await kycService.saveKycDraft(
      req.user!.id,
      req.body as Record<string, unknown>,
      files,
    );
    successResponse(res, { kyc: await signFileFields(kyc) }, null, 201);
  } catch (error) {
    handleError(res, error, "saveKycDraft");
  }
};

export const getMyKyc = async (req: Request, res: Response): Promise<void> => {
  try {
    const kyc = await kycService.getMyKyc(req.user!.id);
    successResponse(res, { kyc: await signFileFields(kyc) });
  } catch (error) {
    handleError(res, error, "getMyKyc");
  }
};

export const listKyc = async (req: Request, res: Response): Promise<void> => {
  try {
    const { data, meta } = await kycService.listKyc(req.query);
    successResponse(res, data, meta);
  } catch (error) {
    handleError(res, error, "listKyc");
  }
};

export const getKycById = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const kyc = await kycService.getKycById(id);
    successResponse(res, { kyc: await signFileFields(kyc) });
  } catch (error) {
    handleError(res, error, "getKycById");
  }
};

export const getKycByClientId = async (req: Request, res: Response): Promise<void> => {
  try {
    const clientId = Array.isArray(req.params.clientId) ? req.params.clientId[0] : req.params.clientId;
    const kyc = await kycService.getKycByClientId(clientId);
    successResponse(res, { kyc: await signFileFields(kyc) });
  } catch (error) {
    handleError(res, error, "getKycByClientId");
  }
};

export const reviewKyc = async (req: Request, res: Response): Promise<void> => {
  const parsed = reviewKycSchema.safeParse(req.body);
  if (!parsed.success) {
    errorResponse(
      res,
      "VALIDATION_FAILED",
      "Invalid review data",
      parsed.error.format(),
      400,
    );
    return;
  }

  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const kyc = await kycService.reviewKyc(id, req.user!.id, parsed.data);
    successResponse(res, { kyc: await signFileFields(kyc) });
  } catch (error) {
    handleError(res, error, "reviewKyc");
  }
};

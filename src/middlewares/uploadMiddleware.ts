import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { Request, Response, NextFunction } from 'express';
import { errorResponse } from '../helpers/responseHelper';

const storage = multer.diskStorage({
  destination: (req, _file, cb) => {
    const dir = path.join('uploads', 'kyc', req.user!.id);
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${Date.now()}${ext}`);
  },
});

const fileFilter = (
  _req: Request,
  file: Express.Multer.File,
  cb: multer.FileFilterCallback,
) => {
  const allowed = ['image/jpeg', 'image/png', 'application/pdf'];
  if (allowed.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Only JPG, PNG and PDF files are allowed'));
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 5 * 1024 * 1024 },
});

export const kycUploadMiddleware = (req: Request, res: Response, next: NextFunction): void => {
  upload.any()(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      errorResponse(res, 'VALIDATION_FAILED', err.message, null, 400);
      return;
    }
    if (err instanceof Error) {
      errorResponse(res, 'VALIDATION_FAILED', err.message, null, 400);
      return;
    }
    next();
  });
};

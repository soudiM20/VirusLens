import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

const maxFileSizeBytes = Math.floor(env.MAX_FILE_SIZE_MB * 1024 * 1024);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: maxFileSizeBytes,
    files: 1
  }
});

export function uploadSinglePdf(req: Request, res: Response, next: NextFunction): void {
  const handler = upload.single('file');
  handler(req, res, (err: unknown) => {
    if (!err) {
      if (!req.file) {
        next(new ApiError(400, 'No PDF file provided in "file" field', 'FILE_REQUIRED'));
        return;
      }
      next();
      return;
    }

    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        next(
          new ApiError(
            413,
            `File exceeds maximum allowed size of ${env.MAX_FILE_SIZE_MB} MB`,
            'FILE_TOO_LARGE'
          )
        );
        return;
      }
      if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
        next(new ApiError(400, 'Upload exactly one PDF using the "file" field', 'INVALID_UPLOAD'));
        return;
      }
      next(new ApiError(400, err.message, 'UPLOAD_ERROR'));
      return;
    }

    next(err);
  });
}

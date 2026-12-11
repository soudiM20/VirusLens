import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';
import {
  deleteUserDocument,
  getUserDocumentById,
  getUserDocumentFile,
  getUserDocumentVersions,
  listUserDocuments,
  replaceUserDocument,
  retryUserDocumentIngestion,
  uploadNewDocument
} from '../services/document.service.js';
import { documentIdParamSchema } from '../validators/document.validator.js';

export async function uploadDocument(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;
    const result = await uploadNewDocument(userId, req.file!);
    res.status(202).json(result);
  } catch (error) {
    next(error);
  }
}

export async function replaceDocument(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;
    const { id } = documentIdParamSchema.parse(req.params);
    const result = await replaceUserDocument(userId, id, req.file!);
    res.status(202).json(result);
  } catch (error) {
    next(error);
  }
}

export async function retryDocument(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;
    const { id } = documentIdParamSchema.parse(req.params);
    const result = await retryUserDocumentIngestion(userId, id);
    res.status(202).json(result);
  } catch (error) {
    next(error);
  }
}

export async function listDocuments(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;
    const documents = await listUserDocuments(userId);
    res.status(200).json({ documents });
  } catch (error) {
    next(error);
  }
}

export async function getDocument(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;
    const { id } = documentIdParamSchema.parse(req.params);
    const document = await getUserDocumentById(userId, id);
    res.status(200).json({ document });
  } catch (error) {
    next(error);
  }
}

export async function getDocumentVersions(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;
    const { id } = documentIdParamSchema.parse(req.params);
    const versions = await getUserDocumentVersions(userId, id);
    res.status(200).json({ versions });
  } catch (error) {
    next(error);
  }
}

export async function getDocumentFile(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;
    const { id } = documentIdParamSchema.parse(req.params);
    const rawVersion = req.query.version;
    let requestedVersion: number | undefined;
    if (typeof rawVersion === 'string' && rawVersion.trim().length > 0) {
      const parsed = Number(rawVersion);
      if (Number.isInteger(parsed) && parsed >= 1) {
        requestedVersion = parsed;
      }
    }

    const { buffer, filename, mimeType } = await getUserDocumentFile(userId, id, requestedVersion);
    const safeDispositionName = filename.replace(/[^a-zA-Z0-9._ -]/g, '_');

    res.removeHeader('X-Frame-Options');
    res.setHeader('Content-Type', mimeType || 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${safeDispositionName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Content-Security-Policy', `frame-ancestors 'self' ${env.FRONTEND_URL}`);
    res.status(200).send(buffer);
  } catch (error) {
    next(error);
  }
}

export async function deleteDocument(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;
    const { id } = documentIdParamSchema.parse(req.params);
    const result = await deleteUserDocument(userId, id);
    const httpStatus = result.status === 'completed' ? 200 : 202;
    res.status(httpStatus).json({
      message:
        result.status === 'completed'
          ? 'Document deleted successfully'
          : 'Document marked deleted and queued for cleanup retry',
      ...result
    });
  } catch (error) {
    next(error);
  }
}

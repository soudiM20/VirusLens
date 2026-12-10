import type { NextFunction, Request, Response } from 'express';
import {
  deleteUserDocument,
  getUserDocumentById,
  getUserDocumentVersions,
  listUserDocuments,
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

export async function deleteDocument(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;
    const { id } = documentIdParamSchema.parse(req.params);
    const result = await deleteUserDocument(userId, id);
    res.status(200).json({ message: 'Document deleted successfully', ...result });
  } catch (error) {
    next(error);
  }
}

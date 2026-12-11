import { Router } from 'express';
import {
  deleteDocument,
  getDocument,
  getDocumentFile,
  getDocumentVersions,
  listDocuments,
  replaceDocument,
  retryDocument,
  uploadDocument
} from '../controllers/document.controller.js';
import { authMiddleware } from '../middleware/auth.middleware.js';
import { uploadSinglePdf } from '../middleware/upload.middleware.js';

const router = Router();

router.use(authMiddleware);

router.post('/upload', uploadSinglePdf, uploadDocument);
router.get('/', listDocuments);
router.get('/:id', getDocument);
router.get('/:id/versions', getDocumentVersions);
router.get('/:id/file', getDocumentFile);
router.post('/:id/replace', uploadSinglePdf, replaceDocument);
router.post('/:id/retry', retryDocument);
router.delete('/:id', deleteDocument);

export default router;

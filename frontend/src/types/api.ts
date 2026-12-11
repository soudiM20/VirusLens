export interface UserDto {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

export type DocumentStatus = 'pending' | 'processing' | 'ready' | 'failed' | 'deleting';

export type ProcessingStage =
  | 'queued'
  | 'extracting'
  | 'chunking'
  | 'embedding'
  | 'indexing'
  | null;

export interface ExtractionMetadataDto {
  pageCount: number;
  nonEmptyPageCount: number;
  emptyPageNumbers: number[];
  tablePagesCount: number;
  totalCharacters: number;
  chunkCount: number;
  extractor: string;
  isScannedLikely: boolean;
  ocrPagesUsed: number;
  ocrPageNumbers: number[];
}

export interface DocumentDto {
  id: string;
  userId: string;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  activeVersion: number | null;
  latestVersion: number;
  status: DocumentStatus;
  processingStage: ProcessingStage;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentVersionDto {
  id: string;
  documentId: string;
  versionNumber: number;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  sha256: string;
  status: 'pending' | 'processing' | 'ready' | 'superseded' | 'failed';
  extractionMetadata: ExtractionMetadataDto | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VerifiedCitationDto {
  citationId: string;
  documentId: string;
  documentName: string;
  documentVersion: number;
  pageNumber: number;
  chunkIndex: number;
  pointId: string;
  excerpt: string;
  score: number;
}

export interface ChatDto {
  id: string;
  userId: string;
  title: string;
  documentIds: string[];
  lastMessageAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessageDto {
  id: string;
  chatId: string;
  userId: string;
  role: 'user' | 'assistant';
  content: string;
  scopedDocumentIds: string[];
  citations: VerifiedCitationDto[];
  grounded: boolean;
  retrievalStats?: {
    retrievedCount: number;
    verifiedCitationCount: number;
    model: string;
  };
  createdAt: string;
}

export interface ApiErrorDetail {
  path?: string;
  message: string;
}

export interface ApiErrorBody {
  error?: {
    code?: string;
    message?: string;
    details?: ApiErrorDetail[];
  };
}

export interface DeleteDocumentResult {
  message: string;
  status: 'completed' | 'deleting';
  deletedDocumentId: string;
  deletedVersionsCount: number;
  deletionJobId: string;
  pendingReason?: string;
}

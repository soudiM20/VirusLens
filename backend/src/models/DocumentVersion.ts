import mongoose, { Document as MongooseDocument, Schema } from 'mongoose';

export type VersionStatus = 'pending' | 'processing' | 'ready' | 'superseded' | 'failed';

export interface IExtractionMetadata {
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

export interface IDocumentVersion extends MongooseDocument {
  _id: mongoose.Types.ObjectId;
  documentId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  versionNumber: number;
  originalFilename: string;
  storageRef: string;
  mimeType: string;
  fileSize: number;
  sha256: string;
  status: VersionStatus;
  extractionMetadata: IExtractionMetadata | null;
  errorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const extractionMetadataSchema = new Schema<IExtractionMetadata>(
  {
    pageCount: { type: Number, required: true, min: 0 },
    nonEmptyPageCount: { type: Number, required: true, min: 0 },
    emptyPageNumbers: { type: [Number], default: [] },
    tablePagesCount: { type: Number, required: true, min: 0 },
    totalCharacters: { type: Number, required: true, min: 0 },
    chunkCount: { type: Number, required: true, min: 0 },
    extractor: { type: String, required: true },
    isScannedLikely: { type: Boolean, required: true, default: false },
    ocrPagesUsed: { type: Number, required: true, min: 0, default: 0 },
    ocrPageNumbers: { type: [Number], default: [] }
  },
  { _id: false }
);

const documentVersionSchema = new Schema<IDocumentVersion>(
  {
    documentId: {
      type: Schema.Types.ObjectId,
      ref: 'Document',
      required: true,
      index: true
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    versionNumber: {
      type: Number,
      required: true,
      min: 1
    },
    originalFilename: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255
    },
    storageRef: {
      type: String,
      required: true,
      trim: true
    },
    mimeType: {
      type: String,
      required: true,
      trim: true
    },
    fileSize: {
      type: Number,
      required: true,
      min: 1
    },
    sha256: {
      type: String,
      required: true
    },
    status: {
      type: String,
      enum: ['pending', 'processing', 'ready', 'superseded', 'failed'],
      required: true,
      default: 'pending'
    },
    extractionMetadata: {
      type: extractionMetadataSchema,
      default: null
    },
    errorMessage: {
      type: String,
      default: null
    }
  },
  {
    timestamps: true
  }
);

documentVersionSchema.index({ documentId: 1, versionNumber: 1 }, { unique: true });
documentVersionSchema.index({ userId: 1, documentId: 1 });

export const DocumentVersion = mongoose.model<IDocumentVersion>(
  'DocumentVersion',
  documentVersionSchema
);

import mongoose, { Document as MongooseDocument, Schema } from 'mongoose';

export type DocumentStatus = 'pending' | 'processing' | 'ready' | 'failed' | 'deleting';
export type ProcessingStage =
  | 'queued'
  | 'extracting'
  | 'chunking'
  | 'embedding'
  | 'indexing'
  | null;

export interface IDocument extends MongooseDocument {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  originalFilename: string;
  storedFileRef: string;
  mimeType: string;
  fileSize: number;
  activeVersion: number | null;
  latestVersion: number;
  status: DocumentStatus;
  processingStage: ProcessingStage;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const documentSchema = new Schema<IDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    originalFilename: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255
    },
    storedFileRef: {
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
    activeVersion: {
      type: Number,
      default: null,
      min: 1
    },
    latestVersion: {
      type: Number,
      required: true,
      default: 1,
      min: 1
    },
    status: {
      type: String,
      enum: ['pending', 'processing', 'ready', 'failed', 'deleting'],
      required: true,
      default: 'pending'
    },
    processingStage: {
      type: String,
      enum: ['queued', 'extracting', 'chunking', 'embedding', 'indexing', null],
      default: null
    },
    lastError: {
      type: String,
      default: null
    }
  },
  {
    timestamps: true
  }
);

documentSchema.index({ userId: 1, status: 1, updatedAt: -1 });

export const DocumentModel = mongoose.model<IDocument>('Document', documentSchema);

import mongoose, { Document as MongooseDocument, Schema } from 'mongoose';

export interface IDocumentChunk extends MongooseDocument {
  _id: mongoose.Types.ObjectId;
  pointId: string;
  userId: string;
  documentId: string;
  documentVersion: number;
  isActiveVersion: boolean;
  chunkIndex: number;
  text: string;
  embedding: number[];
  pageNumber: number;
  documentName: string;
  hasTable: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const documentChunkSchema = new Schema<IDocumentChunk>(
  {
    pointId: {
      type: String,
      required: true,
      unique: true
    },
    userId: {
      type: String,
      required: true,
      index: true
    },
    documentId: {
      type: String,
      required: true,
      index: true
    },
    documentVersion: {
      type: Number,
      required: true,
      min: 1
    },
    isActiveVersion: {
      type: Boolean,
      required: true,
      default: false
    },
    chunkIndex: {
      type: Number,
      required: true,
      min: 0
    },
    text: {
      type: String,
      required: true
    },
    embedding: {
      type: [Number],
      required: true
    },
    pageNumber: {
      type: Number,
      required: true,
      min: 1
    },
    documentName: {
      type: String,
      required: true
    },
    hasTable: {
      type: Boolean,
      required: true,
      default: false
    }
  },
  {
    timestamps: true
  }
);

// Compound indexes for tenant isolation, active-version filtering, and lifecycle cleanup
documentChunkSchema.index({ userId: 1, isActiveVersion: 1, documentId: 1 });
documentChunkSchema.index({ userId: 1, documentId: 1, documentVersion: 1 });

export const DocumentChunkModel = mongoose.model<IDocumentChunk>(
  'DocumentChunk',
  documentChunkSchema,
  'documentchunks'
);

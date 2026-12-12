import mongoose, { Document as MongooseDocument, Schema } from 'mongoose';

export type DeletionJobStatus = 'pending' | 'completed' | 'failed';

export interface IDeletionJob extends MongooseDocument {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  documentId: mongoose.Types.ObjectId;
  storageRefs: string[];
  vectorsDeleted: boolean;
  filesDeleted: boolean;
  mongoDeleted: boolean;
  status: DeletionJobStatus;
  attempts: number;
  nextRetryAt: Date;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const deletionJobSchema = new Schema<IDeletionJob>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    documentId: {
      type: Schema.Types.ObjectId,
      ref: 'Document',
      required: true,
      unique: true
    },
    storageRefs: {
      type: [String],
      default: []
    },
    vectorsDeleted: {
      type: Boolean,
      required: true,
      default: false
    },
    filesDeleted: {
      type: Boolean,
      required: true,
      default: false
    },
    mongoDeleted: {
      type: Boolean,
      required: true,
      default: false
    },
    status: {
      type: String,
      enum: ['pending', 'completed', 'failed'],
      required: true,
      default: 'pending'
    },
    attempts: {
      type: Number,
      required: true,
      default: 0,
      min: 0
    },
    nextRetryAt: {
      type: Date,
      required: true,
      default: () => new Date()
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

deletionJobSchema.index({ status: 1, nextRetryAt: 1 });

export const DeletionJob = mongoose.model<IDeletionJob>('DeletionJob', deletionJobSchema);

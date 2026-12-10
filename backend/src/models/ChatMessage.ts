import mongoose, { Document as MongooseDocument, Schema } from 'mongoose';

export type ChatRole = 'user' | 'assistant';

export interface IVerifiedCitation {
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

export interface IChatMessage extends MongooseDocument {
  _id: mongoose.Types.ObjectId;
  chatId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  role: ChatRole;
  content: string;
  scopedDocumentIds: mongoose.Types.ObjectId[];
  citations: IVerifiedCitation[];
  grounded: boolean;
  retrievalStats?: {
    retrievedCount: number;
    verifiedCitationCount: number;
    model: string;
  };
  createdAt: Date;
  updatedAt: Date;
}

const verifiedCitationSchema = new Schema<IVerifiedCitation>(
  {
    citationId: { type: String, required: true },
    documentId: { type: String, required: true },
    documentName: { type: String, required: true },
    documentVersion: { type: Number, required: true, min: 1 },
    pageNumber: { type: Number, required: true, min: 1 },
    chunkIndex: { type: Number, required: true, min: 0 },
    pointId: { type: String, required: true },
    excerpt: { type: String, required: true },
    score: { type: Number, required: true }
  },
  { _id: false }
);

const chatMessageSchema = new Schema<IChatMessage>(
  {
    chatId: {
      type: Schema.Types.ObjectId,
      ref: 'Chat',
      required: true,
      index: true
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    role: {
      type: String,
      enum: ['user', 'assistant'],
      required: true
    },
    content: {
      type: String,
      required: true
    },
    scopedDocumentIds: {
      type: [Schema.Types.ObjectId],
      ref: 'Document',
      default: []
    },
    citations: {
      type: [verifiedCitationSchema],
      default: []
    },
    grounded: {
      type: Boolean,
      required: true,
      default: true
    },
    retrievalStats: {
      type: new Schema(
        {
          retrievedCount: { type: Number, required: true },
          verifiedCitationCount: { type: Number, required: true },
          model: { type: String, required: true }
        },
        { _id: false }
      ),
      default: undefined
    }
  },
  {
    timestamps: true
  }
);

chatMessageSchema.index({ chatId: 1, userId: 1, createdAt: 1 });

export const ChatMessage = mongoose.model<IChatMessage>('ChatMessage', chatMessageSchema);

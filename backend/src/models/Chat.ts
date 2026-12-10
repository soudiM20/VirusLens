import mongoose, { Document as MongooseDocument, Schema } from 'mongoose';

export interface IChat extends MongooseDocument {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  title: string;
  documentIds: mongoose.Types.ObjectId[];
  lastMessageAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const chatSchema = new Schema<IChat>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
      default: 'New Chat'
    },
    documentIds: {
      type: [Schema.Types.ObjectId],
      ref: 'Document',
      default: []
    },
    lastMessageAt: {
      type: Date,
      required: true,
      default: () => new Date()
    }
  },
  {
    timestamps: true
  }
);

chatSchema.index({ userId: 1, lastMessageAt: -1 });

export const Chat = mongoose.model<IChat>('Chat', chatSchema);

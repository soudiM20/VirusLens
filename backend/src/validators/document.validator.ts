import mongoose from 'mongoose';
import { z } from 'zod';

export const documentIdParamSchema = z.object({
  id: z.string().refine((val) => mongoose.Types.ObjectId.isValid(val), {
    message: 'Invalid document ID format'
  })
});

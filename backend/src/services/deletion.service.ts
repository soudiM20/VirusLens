import { getQdrantClient, type QdrantClientLike } from '../config/qdrant.js';
import { DeletionJob, type IDeletionJob } from '../models/DeletionJob.js';
import { DocumentModel } from '../models/Document.js';
import { DocumentVersion } from '../models/DocumentVersion.js';
import { ApiError } from '../utils/ApiError.js';
import { logger } from '../utils/logger.js';
import { deletePrivatePdf } from './storage.service.js';
import { deleteDocumentVectors } from './vector.service.js';

export interface DeletionDeps {
  qdrantClient?: QdrantClientLike;
  deleteFileFn?: (storageRef: string) => Promise<void>;
}

export interface DeletionResult {
  status: 'completed' | 'deleting';
  deletedDocumentId: string;
  deletedVersionsCount: number;
  deletionJobId: string;
  pendingReason?: string;
}

export async function executeDeletionJob(
  jobId: string,
  deps: DeletionDeps = {}
): Promise<IDeletionJob> {
  const job = await DeletionJob.findById(jobId);
  if (!job) {
    throw new ApiError(404, 'Deletion job not found', 'DELETION_JOB_NOT_FOUND');
  }

  if (job.status === 'completed') {
    return job;
  }

  const userId = job.userId.toString();
  const documentId = job.documentId.toString();
  const qdrantClient = deps.qdrantClient ?? getQdrantClient();
  const deleteFile = deps.deleteFileFn ?? deletePrivatePdf;

  try {
    if (!job.qdrantDeleted) {
      await deleteDocumentVectors({
        userId,
        documentId,
        client: qdrantClient
      });
      job.qdrantDeleted = true;
      await job.save();
    }

    if (!job.filesDeleted) {
      for (const ref of job.storageRefs) {
        if (ref) {
          await deleteFile(ref);
        }
      }
      job.filesDeleted = true;
      await job.save();
    }

    if (!job.mongoDeleted) {
      await DocumentVersion.deleteMany({ documentId, userId });
      await DocumentModel.deleteOne({ _id: documentId, userId });
      job.mongoDeleted = true;
    }

    job.status = 'completed';
    job.lastError = null;
    await job.save();
    return job;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Deletion synchronization failed';
    job.attempts += 1;
    job.status = 'failed';
    job.lastError = message;
    const backoffMs = Math.min(300_000, 2000 * Math.pow(2, Math.min(job.attempts, 7)));
    job.nextRetryAt = new Date(Date.now() + backoffMs);
    await job.save();

    logger.warn('Deletion job partial failure scheduled for retry', {
      jobId: job._id.toString(),
      documentId,
      attempts: job.attempts,
      qdrantDeleted: job.qdrantDeleted,
      filesDeleted: job.filesDeleted,
      error: message
    });

    return job;
  }
}

export async function coordinateDocumentDeletion(
  userId: string,
  documentId: string,
  deps: DeletionDeps = {}
): Promise<DeletionResult> {
  const doc = await DocumentModel.findOneAndUpdate(
    { _id: documentId, userId, status: { $ne: 'deleting' } },
    { $set: { status: 'deleting' } },
    { new: true }
  );

  if (!doc) {
    throw new ApiError(404, 'Document not found', 'DOCUMENT_NOT_FOUND');
  }

  const versions = await DocumentVersion.find({ documentId, userId });
  const storageRefs = new Set<string>([doc.storedFileRef]);
  for (const v of versions) {
    storageRefs.add(v.storageRef);
  }

  const job = await DeletionJob.findOneAndUpdate(
    { documentId: doc._id },
    {
      $setOnInsert: {
        userId: doc.userId,
        documentId: doc._id,
        storageRefs: Array.from(storageRefs),
        qdrantDeleted: false,
        filesDeleted: false,
        mongoDeleted: false,
        status: 'pending',
        attempts: 0,
        nextRetryAt: new Date(),
        lastError: null
      }
    },
    { upsert: true, new: true }
  );

  const executed = await executeDeletionJob(job._id.toString(), deps);

  return {
    status: executed.status === 'completed' ? 'completed' : 'deleting',
    deletedDocumentId: documentId,
    deletedVersionsCount: versions.length,
    deletionJobId: executed._id.toString(),
    ...(executed.lastError ? { pendingReason: executed.lastError } : {})
  };
}

export async function processPendingDeletionJobs(
  deps: DeletionDeps = {},
  options: { ignoreRetrySchedule?: boolean } = {}
): Promise<number> {
  const filter = options.ignoreRetrySchedule
    ? { status: { $in: ['pending', 'failed'] } }
    : { status: { $in: ['pending', 'failed'] }, nextRetryAt: { $lte: new Date() } };

  const jobs = await DeletionJob.find(filter).limit(25);
  let completedCount = 0;

  for (const job of jobs) {
    const result = await executeDeletionJob(job._id.toString(), deps);
    if (result.status === 'completed') {
      completedCount++;
    }
  }

  return completedCount;
}

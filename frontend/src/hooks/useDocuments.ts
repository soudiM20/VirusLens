'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiClientError } from '@/lib/apiClient';
import { documentService } from '@/services/document.service';
import type { DocumentDto } from '@/types/api';

export interface ActiveUploadState {
  filename: string;
  progress: number;
}

const POLL_INTERVAL_MS = 2500;

function needsPolling(doc: DocumentDto): boolean {
  return doc.status === 'pending' || doc.status === 'processing' || doc.status === 'deleting';
}

export function useDocuments(enabled = true) {
  const [documents, setDocuments] = useState<DocumentDto[]>([]);
  const [isLoading, setIsLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const [activeUpload, setActiveUpload] = useState<ActiveUploadState | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fetchDocuments = useCallback(async (silent = false) => {
    if (!silent) {
      setIsLoading(true);
    }
    try {
      const res = await documentService.list();
      if (!mountedRef.current) return;
      setDocuments(res.documents);
      setError(null);
    } catch (err) {
      if (!mountedRef.current) return;
      const msg =
        err instanceof ApiClientError ? err.message : 'Failed to load documents';
      setError(msg);
    } finally {
      if (mountedRef.current && !silent) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!enabled) {
      setIsLoading(false);
      return;
    }
    void fetchDocuments(false);
  }, [enabled, fetchDocuments]);

  const hasInFlight = useMemo(() => documents.some(needsPolling), [documents]);

  useEffect(() => {
    if (!enabled || !hasInFlight) return;

    const timer = window.setInterval(() => {
      void fetchDocuments(true);
    }, POLL_INTERVAL_MS);

    return () => {
      window.clearInterval(timer);
    };
  }, [enabled, hasInFlight, fetchDocuments]);

  const uploadDocument = useCallback(async (file: File): Promise<DocumentDto> => {
    setActiveUpload({ filename: file.name, progress: 0 });
    try {
      const res = await documentService.upload(file, (pct) => {
        if (mountedRef.current) {
          setActiveUpload({ filename: file.name, progress: pct });
        }
      });
      if (mountedRef.current) {
        setDocuments((prev) => [res.document, ...prev]);
        setError(null);
      }
      return res.document;
    } finally {
      if (mountedRef.current) {
        setActiveUpload(null);
      }
    }
  }, []);

  const replaceDocument = useCallback(
    async (id: string, file: File): Promise<DocumentDto> => {
      const res = await documentService.replace(id, file);
      if (mountedRef.current) {
        setDocuments((prev) =>
          prev.map((doc) => (doc.id === id ? res.document : doc))
        );
      }
      return res.document;
    },
    []
  );

  const retryDocument = useCallback(async (id: string): Promise<DocumentDto> => {
    const res = await documentService.retry(id);
    if (mountedRef.current) {
      setDocuments((prev) =>
        prev.map((doc) => (doc.id === id ? res.document : doc))
      );
    }
    return res.document;
  }, []);

  const deleteDocument = useCallback(async (id: string) => {
    const res = await documentService.delete(id);
    if (mountedRef.current) {
      setDocuments((prev) => prev.filter((doc) => doc.id !== id));
    }
    return res;
  }, []);

  const readyDocuments = useMemo(
    () => documents.filter((doc) => doc.status === 'ready' && doc.activeVersion !== null),
    [documents]
  );

  return {
    documents,
    readyDocuments,
    isLoading,
    hasInFlight,
    error,
    setError,
    activeUpload,
    refreshDocuments: () => fetchDocuments(false),
    uploadDocument,
    replaceDocument,
    retryDocument,
    deleteDocument
  };
}

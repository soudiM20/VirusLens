import { API_BASE_URL, apiRequest, uploadWithProgress } from '@/lib/apiClient';
import type {
  DeleteDocumentResult,
  DocumentDto,
  DocumentVersionDto
} from '@/types/api';

export interface UploadOrReplaceResponse {
  document: DocumentDto;
  version: DocumentVersionDto;
}

export const documentService = {
  list(): Promise<{ documents: DocumentDto[] }> {
    return apiRequest<{ documents: DocumentDto[] }>('/api/documents', {
      method: 'GET'
    });
  },

  get(id: string): Promise<{ document: DocumentDto }> {
    return apiRequest<{ document: DocumentDto }>(`/api/documents/${encodeURIComponent(id)}`, {
      method: 'GET'
    });
  },

  getVersions(id: string): Promise<{ versions: DocumentVersionDto[] }> {
    return apiRequest<{ versions: DocumentVersionDto[] }>(
      `/api/documents/${encodeURIComponent(id)}/versions`,
      { method: 'GET' }
    );
  },

  upload(file: File, onProgress?: (percent: number) => void): Promise<UploadOrReplaceResponse> {
    const formData = new FormData();
    formData.append('file', file);
    return uploadWithProgress<UploadOrReplaceResponse>('/api/documents/upload', formData, onProgress);
  },

  replace(
    id: string,
    file: File,
    onProgress?: (percent: number) => void
  ): Promise<UploadOrReplaceResponse> {
    const formData = new FormData();
    formData.append('file', file);
    return uploadWithProgress<UploadOrReplaceResponse>(
      `/api/documents/${encodeURIComponent(id)}/replace`,
      formData,
      onProgress
    );
  },

  retry(id: string): Promise<UploadOrReplaceResponse> {
    return apiRequest<UploadOrReplaceResponse>(
      `/api/documents/${encodeURIComponent(id)}/retry`,
      { method: 'POST' }
    );
  },

  delete(id: string): Promise<DeleteDocumentResult> {
    return apiRequest<DeleteDocumentResult>(`/api/documents/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
  },

  getFileUrl(id: string, version?: number, page?: number): string {
    const query = version ? `?version=${version}` : '';
    const hash = page ? `#page=${page}` : '';
    return `${API_BASE_URL}/api/documents/${encodeURIComponent(id)}/file${query}${hash}`;
  }
};

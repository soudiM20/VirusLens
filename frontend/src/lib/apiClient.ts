import type { ApiErrorBody, ApiErrorDetail } from '@/types/api';

export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000'
).replace(/\/+$/, '');

export class ApiClientError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: ApiErrorDetail[];

  constructor(
    statusCode: number,
    message: string,
    code = 'API_ERROR',
    details?: ApiErrorDetail[]
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

type UnauthorizedListener = () => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();

export function subscribeUnauthorized(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

function notifyUnauthorized(): void {
  for (const listener of unauthorizedListeners) {
    listener();
  }
}

export interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  skipUnauthorizedEvent?: boolean;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { body, headers, skipUnauthorizedEvent = false, ...rest } = options;

  const requestHeaders = new Headers(headers);
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
  if (body !== undefined && !isFormData && !requestHeaders.has('Content-Type')) {
    requestHeaders.set('Content-Type', 'application/json');
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...rest,
      credentials: 'include',
      headers: requestHeaders,
      body:
        body === undefined
          ? undefined
          : isFormData
            ? (body as FormData)
            : JSON.stringify(body)
    });
  } catch {
    throw new ApiClientError(
      0,
      'Unable to reach the ViralLens API server. Check that the backend is running.',
      'NETWORK_ERROR'
    );
  }

  const contentType = response.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const parsed: unknown = isJson ? await response.json().catch(() => null) : null;

  if (!response.ok) {
    const errBody = (parsed as ApiErrorBody | null)?.error;
    const message =
      errBody?.message || `Request failed with status ${response.status}`;
    const code = errBody?.code || 'HTTP_ERROR';

    if (response.status === 401 && !skipUnauthorizedEvent) {
      notifyUnauthorized();
    }

    throw new ApiClientError(response.status, message, code, errBody?.details);
  }

  return parsed as T;
}

export function uploadWithProgress<T>(
  path: string,
  formData: FormData,
  onProgress?: (percent: number) => void
): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_BASE_URL}${path}`, true);
    xhr.withCredentials = true;

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        const pct = Math.min(100, Math.round((event.loaded / event.total) * 100));
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      let parsed: unknown = null;
      try {
        parsed = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        parsed = null;
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(parsed as T);
        return;
      }

      const errBody = (parsed as ApiErrorBody | null)?.error;
      if (xhr.status === 401) {
        notifyUnauthorized();
      }
      reject(
        new ApiClientError(
          xhr.status,
          errBody?.message || `Upload failed with status ${xhr.status}`,
          errBody?.code || 'UPLOAD_ERROR',
          errBody?.details
        )
      );
    };

    xhr.onerror = () => {
      reject(
        new ApiClientError(
          0,
          'Network error while uploading file. Please verify the backend is running.',
          'NETWORK_ERROR'
        )
      );
    };

    xhr.send(formData);
  });
}

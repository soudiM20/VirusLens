import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ApiClientError,
  apiRequest,
  subscribeUnauthorized
} from '@/lib/apiClient';

describe('apiClient', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends credentials: include and parses JSON responses', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const data = await apiRequest<{ ok: boolean }>('/api/health');
    expect(data).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/health'),
      expect.objectContaining({ credentials: 'include' })
    );
  });

  it('notifies unauthorized subscribers on 401 and throws ApiClientError', async () => {
    const unauthSpy = vi.fn();
    const unsubscribe = subscribeUnauthorized(unauthSpy);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Token expired' } }),
          { status: 401, headers: { 'content-type': 'application/json' } }
        )
      )
    );

    await expect(apiRequest('/api/documents')).rejects.toMatchObject({
      name: 'ApiClientError',
      statusCode: 401,
      code: 'UNAUTHORIZED',
      message: 'Token expired'
    });
    expect(unauthSpy).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it('throws NETWORK_ERROR when fetch rejects', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Failed to fetch')));
    await expect(apiRequest('/api/documents')).rejects.toBeInstanceOf(ApiClientError);
    await expect(apiRequest('/api/documents')).rejects.toMatchObject({
      code: 'NETWORK_ERROR'
    });
  });
});

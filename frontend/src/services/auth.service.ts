import { apiRequest } from '@/lib/apiClient';
import type { UserDto } from '@/types/api';

export interface AuthResponse {
  user: UserDto;
  token: string;
}

export const authService = {
  register(input: { name: string; email: string; password: string }): Promise<AuthResponse> {
    return apiRequest<AuthResponse>('/api/auth/register', {
      method: 'POST',
      body: input,
      skipUnauthorizedEvent: true
    });
  },

  login(input: { email: string; password: string }): Promise<AuthResponse> {
    return apiRequest<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: input,
      skipUnauthorizedEvent: true
    });
  },

  logout(): Promise<{ message: string }> {
    return apiRequest<{ message: string }>('/api/auth/logout', {
      method: 'POST',
      skipUnauthorizedEvent: true
    });
  },

  me(): Promise<{ user: UserDto }> {
    return apiRequest<{ user: UserDto }>('/api/auth/me', {
      method: 'GET',
      skipUnauthorizedEvent: true
    });
  }
};

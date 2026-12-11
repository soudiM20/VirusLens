import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthForm } from '@/components/auth/AuthForm';
import { AuthGuard } from '@/components/auth/AuthGuard';
import { AuthProvider } from '@/contexts/AuthContext';
import { authService } from '@/services/auth.service';

const pushMock = vi.fn();
const replaceMock = vi.fn();
let searchParamMap = new Map<string, string>();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock }),
  useSearchParams: () => ({
    get: (k: string) => searchParamMap.get(k) ?? null
  })
}));

describe('AuthForm & AuthGuard', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    pushMock.mockReset();
    replaceMock.mockReset();
    searchParamMap = new Map();
  });

  it('redirects unauthenticated users from protected pages to /login', async () => {
    vi.spyOn(authService, 'me').mockRejectedValue(new Error('Unauthorized'));

    render(
      <AuthProvider>
        <AuthGuard>
          <div>Secret Dashboard</div>
        </AuthGuard>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/login');
    });
    expect(screen.queryByText('Secret Dashboard')).not.toBeInTheDocument();
  });

  it('renders expired session banner and logs in via cookie auth', async () => {
    searchParamMap.set('expired', '1');
    vi.spyOn(authService, 'me').mockRejectedValue(new Error('Unauthorized'));
    const loginSpy = vi.spyOn(authService, 'login').mockResolvedValue({
      user: { id: 'u1', name: 'Alice', email: 'alice@example.com', createdAt: new Date().toISOString() },
      token: 'unused-cookie-backed'
    });

    render(
      <AuthProvider>
        <AuthForm mode="login" />
      </AuthProvider>
    );

    expect(
      await screen.findByText(/Your session expired\. Please sign in again/i)
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Email address/i), {
      target: { value: 'alice@example.com' }
    });
    fireEvent.change(screen.getByLabelText(/^Password$/i), {
      target: { value: 'StrongPassword123!' }
    });
    fireEvent.click(screen.getByRole('button', { name: /Sign in/i }));

    await waitFor(() => {
      expect(loginSpy).toHaveBeenCalledWith({
        email: 'alice@example.com',
        password: 'StrongPassword123!'
      });
      expect(pushMock).toHaveBeenCalledWith('/dashboard');
    });
  });

  it('validates signup password length and submits registration', async () => {
    vi.spyOn(authService, 'me').mockRejectedValue(new Error('Unauthorized'));
    const regSpy = vi.spyOn(authService, 'register').mockResolvedValue({
      user: { id: 'u2', name: 'Bob', email: 'bob@example.com', createdAt: new Date().toISOString() },
      token: 'cookie'
    });

    render(
      <AuthProvider>
        <AuthForm mode="signup" />
      </AuthProvider>
    );

    fireEvent.change(screen.getByLabelText(/Full name/i), { target: { value: 'Bob' } });
    fireEvent.change(screen.getByLabelText(/Email address/i), {
      target: { value: 'bob@example.com' }
    });
    fireEvent.change(screen.getByLabelText(/^Password$/i), { target: { value: 'short' } });
    fireEvent.submit(screen.getByRole('button', { name: /Create account/i }).closest('form')!);

    expect(await screen.findByRole('alert')).toHaveTextContent(/at least 8 characters/i);
    expect(regSpy).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/^Password$/i), {
      target: { value: 'StrongPassword123!' }
    });
    fireEvent.click(screen.getByRole('button', { name: /Create account/i }));

    await waitFor(() => {
      expect(regSpy).toHaveBeenCalled();
      expect(pushMock).toHaveBeenCalledWith('/dashboard');
    });
  });
});

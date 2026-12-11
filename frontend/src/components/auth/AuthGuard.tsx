'use client';

import { Loader2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { useAuth } from '@/contexts/AuthContext';

export function AuthGuard({ children }: { children: ReactNode }) {
  const { user, isLoading, sessionExpired } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!isLoading && !user) {
      router.replace(sessionExpired ? '/login?expired=1' : '/login');
    }
  }, [isLoading, user, sessionExpired, router]);

  if (isLoading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="flex items-center gap-2.5 text-sm text-slate-600">
          <Loader2 className="h-4 w-4 animate-spin text-slate-900" aria-hidden="true" />
          <span>Verifying session...</span>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

import type { ReactNode } from 'react';
import { AuthGuard } from '@/components/auth/AuthGuard';
import { AppSidebar } from '@/components/layout/AppSidebar';
import { WorkspaceTopBar } from '@/components/layout/WorkspaceTopBar';
import { WorkspaceProvider } from '@/contexts/WorkspaceContext';

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGuard>
      <WorkspaceProvider>
        <div className="min-h-screen bg-slate-50 lg:flex">
          <AppSidebar />
          <div className="flex min-w-0 flex-1 flex-col">
            <WorkspaceTopBar />
            <main className="min-w-0 flex-1">{children}</main>
          </div>
        </div>
      </WorkspaceProvider>
    </AuthGuard>
  );
}

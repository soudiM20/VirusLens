'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useChats } from '@/hooks/useChats';
import { useDocuments } from '@/hooks/useDocuments';

interface WorkspaceContextValue {
  documentsState: ReturnType<typeof useDocuments>;
  chatsState: ReturnType<typeof useChats>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const enabled = Boolean(user);
  const documentsState = useDocuments(enabled);
  const chatsState = useChats(enabled);

  return (
    <WorkspaceContext.Provider value={{ documentsState, chatsState }}>
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used inside WorkspaceProvider');
  }
  return ctx;
}

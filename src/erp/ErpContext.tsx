import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { auth } from '../firebase';
import type { CompanyCode, FinanceSnapshotData } from './finance/types';
import { loadFinanceSnapshot } from './finance/firestoreLedgerRepo';

export enum ErpOperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: ErpOperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function logErpFirestoreError(
  error: unknown,
  operationType: ErpOperationType,
  path: string | null
): FirestoreErrorInfo {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  return errInfo;
}

export interface DebitNotePrefill {
  crmClientId?: string;
  clientName?: string;
  idCode?: string;
}

interface ErpContextValue {
  route: string;
  navigate: (path: string) => void;
  user: User | null;
  onExitErp: () => void;
  onOpenDebitNote?: (prefill?: DebitNotePrefill) => void;
  onOpenSourcing?: (tab?: string, projectId?: string) => void;
  onOpenProfile?: () => void;
  onLogout?: () => void;
  activeCompany: CompanyCode;
  setActiveCompany: (company: CompanyCode) => void;
  financeSnapshot: FinanceSnapshotData | null;
  financeLoading: boolean;
  financeError: string | null;
  refreshFinanceSnapshot: (overrideCompany?: CompanyCode) => Promise<void>;
}

const ErpContext = createContext<ErpContextValue>({
  route: '/',
  navigate: () => {},
  user: null,
  onExitErp: () => {},
  activeCompany: 'PRIMEWAY',
  setActiveCompany: () => {},
  financeSnapshot: null,
  financeLoading: false,
  financeError: null,
  refreshFinanceSnapshot: async () => {},
});

export const ErpProvider: React.FC<{
  user: User | null;
  initialRoute?: string;
  onExitErp: () => void;
  onOpenDebitNote?: (prefill?: DebitNotePrefill) => void;
  onOpenSourcing?: (tab?: string, projectId?: string) => void;
  onOpenProfile?: () => void;
  onLogout?: () => void;
  children: React.ReactNode;
}> = ({
  user,
  initialRoute,
  onExitErp,
  onOpenDebitNote,
  onOpenSourcing,
  onOpenProfile,
  onLogout,
  children,
}) => {
  const [route, setRoute] = useState<string>(initialRoute || '/');
  const [activeCompany, setActiveCompany] = useState<CompanyCode>('PRIMEWAY');
  const [financeSnapshot, setFinanceSnapshot] = useState<FinanceSnapshotData | null>(null);
  const [financeLoading, setFinanceLoading] = useState<boolean>(false);
  const [financeError, setFinanceError] = useState<string | null>(null);

  useEffect(() => {
    if (initialRoute) {
      setRoute(initialRoute.startsWith('/') ? initialRoute : `/${initialRoute}`);
    }
  }, [initialRoute]);

  const navigate = useCallback((path: string) => {
    setRoute(path.startsWith('/') ? path : `/${path}`);
  }, []);

  const refreshFinanceSnapshot = useCallback(
    async (overrideCompany?: CompanyCode) => {
      if (!user) return;
      const targetCompany = overrideCompany ?? activeCompany;
      setFinanceLoading(true);
      setFinanceError(null);
      try {
        const snapshot = await loadFinanceSnapshot(targetCompany);
        setFinanceSnapshot(snapshot);
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Falha ao carregar o razão financeiro no Firestore.';
        setFinanceError(message);
      } finally {
        setFinanceLoading(false);
      }
    },
    [user, activeCompany]
  );

  useEffect(() => {
    if (!user) {
      setFinanceSnapshot(null);
      return;
    }
    if (route === '/' || route.startsWith('/finance')) {
      void refreshFinanceSnapshot(activeCompany);
    }
  }, [user, activeCompany, route, refreshFinanceSnapshot]);

  return (
    <ErpContext.Provider
      value={{
        route,
        navigate,
        user,
        onExitErp,
        onOpenDebitNote,
        onOpenSourcing,
        onOpenProfile,
        onLogout,
        activeCompany,
        setActiveCompany,
        financeSnapshot,
        financeLoading,
        financeError,
        refreshFinanceSnapshot,
      }}
    >
      {children}
    </ErpContext.Provider>
  );
};

export const useErp = () => useContext(ErpContext);

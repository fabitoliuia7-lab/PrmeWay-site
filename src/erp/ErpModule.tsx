import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Lock,
  ArrowLeft,
  LogIn,
  Menu,
  FileText,
  ShoppingBag,
  LogOut,
  User as UserIcon,
  BookOpen,
} from 'lucide-react';
import { ErpProvider, useErp } from './ErpContext';
import ErpSidebar from './ErpSidebar';
import Dashboard from './pages/Dashboard';
import ClientsList from './pages/ClientsList';
import ClientDetail from './pages/ClientDetail';
import OpportunitiesList from './pages/OpportunitiesList';
import OpportunityDetail from './pages/OpportunityDetail';
import SalesList from './pages/SalesList';
import SaleDetail from './pages/SaleDetail';
import Tasks from './pages/Tasks';
import Reports from './pages/Reports';
import FinanceDashboardView from './pages/finance/FinanceDashboardView';
import ApArView from './pages/finance/ApArView';
import ReconciliationView from './pages/finance/ReconciliationView';
import LedgerView from './pages/finance/LedgerView';
import ReportsAndAuditView from './pages/finance/ReportsAndAuditView';
import ErpHandbookView from './pages/ErpHandbookView';
import { COMPANIES } from './finance/types';

interface ErpModuleProps {
  isAdmin: boolean;
  isAuthReady: boolean;
  user: User | null;
  onExitErp: () => void;
  onOpenLogin?: () => void;
  onOpenDebitNote?: () => void;
  onOpenSourcing?: () => void;
  onOpenProfile?: () => void;
  onLogout?: () => void;
}

function getRouteLabel(route: string): string {
  if (route === '/' || route === '') return 'Visão Geral';
  if (route.startsWith('/clients')) return 'CRM (Clientes)';
  if (route.startsWith('/opportunities')) return 'Oportunidades';
  if (route.startsWith('/sales')) return 'Importações';
  if (route === '/agenda') return 'Agenda & Follow-up';
  if (route === '/reports') return 'Relatórios CRM';
  if (route === '/finance') return 'Painel Financeiro';
  if (route === '/finance/ap-ar') return 'Contas a Pagar & Receber';
  if (route === '/finance/reconciliation') return 'Reconciliação Bancária';
  if (route === '/finance/ledger') return 'Razão & Diário Geral';
  if (route === '/finance/reports') return 'DRE, Balancete & Auditoria';
  if (route === '/handbook') return 'Mini-eBook de Formação ERP';
  return 'ERP Unificado';
}

function ErpRouteContent() {
  const { route } = useErp();

  if (route === '/' || route === '') {
    return <Dashboard />;
  }
  if (route === '/clients') {
    return <ClientsList />;
  }
  if (route.startsWith('/clients/')) {
    const id = route.slice('/clients/'.length);
    return <ClientDetail id={id} />;
  }
  if (route === '/opportunities') {
    return <OpportunitiesList />;
  }
  if (route.startsWith('/opportunities/')) {
    const id = route.slice('/opportunities/'.length);
    return <OpportunityDetail id={id} />;
  }
  if (route === '/sales') {
    return <SalesList />;
  }
  if (route.startsWith('/sales/')) {
    const id = route.slice('/sales/'.length);
    return <SaleDetail id={id} />;
  }
  if (route === '/agenda') {
    return <Tasks />;
  }
  if (route === '/reports') {
    return <Reports />;
  }
  if (route === '/finance') {
    return <FinanceDashboardView />;
  }
  if (route === '/finance/ap-ar') {
    return <ApArView />;
  }
  if (route === '/finance/reconciliation') {
    return <ReconciliationView />;
  }
  if (route === '/finance/ledger') {
    return <LedgerView />;
  }
  if (route === '/finance/reports') {
    return <ReportsAndAuditView />;
  }
  if (route === '/handbook') {
    return <ErpHandbookView />;
  }

  return <Dashboard />;
}

function ErpWorkspaceShell() {
  const {
    route,
    navigate,
    user,
    onOpenDebitNote,
    onOpenSourcing,
    onOpenProfile,
    onLogout,
  } = useErp();
  const [mobileOpen, setMobileOpen] = useState(false);

  const companyProfile = COMPANIES.PRIMEWAY;
  const displayName = user?.displayName || user?.email || 'Admin';

  return (
    <div className="min-h-screen bg-[#f7f7f3] text-[#16263c] font-sans flex">
      <ErpSidebar mobileOpen={mobileOpen} onCloseMobile={() => setMobileOpen(false)} />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Single Slim Workspace Top Bar */}
        <header className="h-14 bg-white border-b border-[#dfe3e6] px-4 sm:px-6 flex items-center justify-between gap-3 sticky top-0 z-20 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Abrir menu ERP"
              className="lg:hidden p-1.5 rounded-md border border-[#dfe3e6] text-[#16263c] hover:bg-[#f7f7f3] cursor-pointer shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>

            <div className="min-w-0">
              <div className="font-heading font-bold text-sm text-[#16263c] truncate">
                {getRouteLabel(route)}
              </div>
              <div className="text-[11px] text-slate-500 font-mono truncate hidden sm:block">
                {companyProfile.shortName} · NUIT {companyProfile.nuit} · MZN
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => navigate('/handbook')}
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                route === '/handbook'
                  ? 'border-[#16263c] bg-[#16263c] text-white'
                  : 'border-[#dfe3e6] bg-[#f7f7f3] hover:bg-slate-100 text-[#16263c]'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Mini-eBook ERP</span>
            </button>

            {onOpenDebitNote && (
              <button
                type="button"
                onClick={onOpenDebitNote}
                className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#dfe3e6] bg-white hover:bg-[#f7f7f3] text-xs font-semibold text-[#16263c] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-[#b94f22]" />
                <span>Nota de Débito</span>
              </button>
            )}

            {onOpenSourcing && (
              <button
                type="button"
                onClick={onOpenSourcing}
                className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#dfe3e6] bg-white hover:bg-[#f7f7f3] text-xs font-semibold text-[#16263c] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ShoppingBag className="w-3.5 h-3.5 text-[#3e83b8]" />
                <span>Sourcing</span>
              </button>
            )}

            <div className="h-5 w-px bg-[#dfe3e6] hidden sm:block shrink-0" />

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onOpenProfile}
                className="inline-flex items-center gap-2 px-2 py-1 rounded-md hover:bg-[#f7f7f3] text-xs font-medium text-[#16263c] cursor-pointer whitespace-nowrap"
                title="Perfil"
              >
                <span className="w-6 h-6 rounded bg-[#16263c] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                  {displayName.slice(0, 1).toUpperCase()}
                </span>
                <span className="hidden sm:inline max-w-[140px] truncate font-semibold">
                  {displayName}
                </span>
                <UserIcon className="w-3.5 h-3.5 text-slate-400 hidden sm:inline" />
              </button>

              {onLogout && (
                <button
                  type="button"
                  onClick={onLogout}
                  title="Terminar Sessão"
                  className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-xs font-medium text-slate-600 hover:text-red-700 hover:bg-red-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">Sair</span>
                </button>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1440px] w-full mx-auto">
          <ErpRouteContent />
        </main>
      </div>
    </div>
  );
}

export function ErpModule({
  isAdmin,
  isAuthReady,
  user,
  onExitErp,
  onOpenLogin,
  onOpenDebitNote,
  onOpenSourcing,
  onOpenProfile,
  onLogout,
}: ErpModuleProps) {
  if (!isAuthReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f7f7f3] px-6 py-16">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-[#16263c] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-medium text-slate-600">A verificar credenciais de acesso...</p>
        </div>
      </div>
    );
  }

  if (!isAdmin || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f7f7f3] px-6 py-16">
        <div className="max-w-md w-full bg-white rounded-lg border border-[#dfe3e6] shadow-sm p-8 text-center space-y-5">
          <div className="w-12 h-12 rounded-lg bg-[#16263c]/5 text-[#16263c] flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h1 className="font-heading text-xl font-bold text-[#16263c]">
              Acesso Restrito — PrimeWay ERP
            </h1>
            <p className="text-sm text-slate-600">
              O módulo interno de ERP, CRM e Contabilidade PGC-NIRF é reservado à equipa administrativa autenticada.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            {onOpenLogin && !user && (
              <button
                type="button"
                onClick={onOpenLogin}
                className="flex-1 flex items-center justify-center gap-2 bg-[#16263c] text-white px-4 py-2.5 rounded-md text-sm font-semibold hover:bg-[#233856] transition-colors cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                Iniciar Sessão
              </button>
            )}
            <button
              type="button"
              onClick={onExitErp}
              className="flex-1 flex items-center justify-center gap-2 border border-[#dfe3e6] text-[#16263c] px-4 py-2.5 rounded-md text-sm font-semibold hover:bg-[#f7f7f3] transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Voltar ao Site
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <ErpProvider
      user={user}
      onExitErp={onExitErp}
      onOpenDebitNote={onOpenDebitNote}
      onOpenSourcing={onOpenSourcing}
      onOpenProfile={onOpenProfile}
      onLogout={onLogout}
    >
      <ErpWorkspaceShell />
    </ErpProvider>
  );
}

import React, { useState, useEffect } from 'react';
import {
  LayoutDashboard,
  Users,
  Package,
  PieChart,
  BarChart,
  Calendar,
  ArrowLeft,
  Landmark,
  Receipt,
  GitCompare,
  BookOpen,
  FileSpreadsheet,
  GraduationCap,
  X,
} from 'lucide-react';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { ErpOperationType, logErpFirestoreError, useErp } from './ErpContext';

interface ErpSidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export default function ErpSidebar({ mobileOpen, onCloseMobile }: ErpSidebarProps) {
  const { user, route, navigate, onExitErp } = useErp();
  const [pendingCount, setPendingCount] = useState(0);

  useEffect(() => {
    if (!user) return;
    const q = query(collection(db, 'tasks'), where('status', '==', 'Pendente'));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        let overdueAndToday = 0;
        const todayEnd = new Date();
        todayEnd.setHours(23, 59, 59, 999);

        snapshot.forEach((docSnap) => {
          const date = docSnap.data().date?.toDate?.();
          if (date && date <= todayEnd) {
            overdueAndToday++;
          }
        });
        setPendingCount(overdueAndToday);
      },
      (error) => {
        logErpFirestoreError(error, ErpOperationType.LIST, 'tasks');
      }
    );
    return () => unsubscribe();
  }, [user]);

  const commercialItems = [
    { name: 'Dashboard', path: '/', icon: LayoutDashboard },
    { name: 'CRM (Clientes)', path: '/clients', icon: Users },
    { name: 'Oportunidades', path: '/opportunities', icon: BarChart },
    { name: 'Agenda & Follow-up', path: '/agenda', icon: Calendar, badge: pendingCount },
    { name: 'Importações', path: '/sales', icon: Package },
    { name: 'Relatórios CRM', path: '/reports', icon: PieChart },
  ];

  const financeItems = [
    { name: 'Painel Financeiro', path: '/finance', icon: Landmark },
    { name: 'Contas a Pagar / Receber', path: '/finance/ap-ar', icon: Receipt },
    { name: 'Reconciliação Bancária', path: '/finance/reconciliation', icon: GitCompare },
    { name: 'Razão & Diário (GL)', path: '/finance/ledger', icon: BookOpen },
    { name: 'DRE, Balancete & Auditoria', path: '/finance/reports', icon: FileSpreadsheet },
  ];

  const trainingItems = [
    { name: 'Mini-eBook (Guia ERP)', path: '/handbook', icon: GraduationCap },
  ];

  const isRouteActive = (itemPath: string) => {
    if (itemPath === '/') return route === '/';
    if (itemPath === '/finance') return route === '/finance';
    return route === itemPath || route.startsWith(`${itemPath}/`);
  };

  const handleNavClick = (path: string) => {
    navigate(path);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#16263c] text-white">
      {/* Brand Header */}
      <div className="h-14 px-4 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/IMG-20260215-WA0003.jpg"
            alt="PrimeWay Logo"
            className="w-8 h-8 rounded object-contain bg-[#050505] border border-white/20 shrink-0"
          />
          <div className="min-w-0">
            <div className="font-heading font-bold text-sm leading-tight tracking-tight truncate">
              PrimeWay ERP
            </div>
            <div className="text-[10px] uppercase tracking-[0.12em] text-slate-300 truncate">
              Invest &amp; Logística
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Fechar menu"
          className="lg:hidden p-1.5 rounded text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Navigation Sections */}
      <nav aria-label="Navegação ERP" className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        <div className="space-y-1">
          <div className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
            Comercial &amp; Operações
          </div>
          {commercialItems.map((item) => {
            const Icon = item.icon;
            const active = isRouteActive(item.path);
            return (
              <button
                key={item.path}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => handleNavClick(item.path)}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#b94f22] text-white font-semibold'
                    : 'text-slate-300 hover:text-white hover:bg-white/10'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-slate-400'}`} />
                  <span className="truncate">{item.name}</span>
                </span>
                {!!item.badge && item.badge > 0 && (
                  <span
                    className={`text-[10px] font-bold px-1.5 py-0.5 rounded leading-none tabular-nums shrink-0 ${
                      active ? 'bg-white text-[#b94f22]' : 'bg-[#b94f22] text-white'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="space-y-1">
          <div className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
            Contabilidade &amp; Tesouraria
          </div>
          {financeItems.map((item) => {
            const Icon = item.icon;
            const active = isRouteActive(item.path);
            return (
              <button
                key={item.path}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => handleNavClick(item.path)}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#b94f22] text-white font-semibold'
                    : 'text-slate-300 hover:text-white hover:bg-white/10'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-slate-400'}`} />
                <span className="truncate">{item.name}</span>
              </button>
            );
          })}
        </div>

        <div className="space-y-1">
          <div className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
            Formação &amp; Guia
          </div>
          {trainingItems.map((item) => {
            const Icon = item.icon;
            const active = isRouteActive(item.path);
            return (
              <button
                key={item.path}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => handleNavClick(item.path)}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#b94f22] text-white font-semibold'
                    : 'text-slate-300 hover:text-white hover:bg-white/10'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-slate-400'}`} />
                <span className="truncate">{item.name}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Bottom Return to Public Site */}
      <div className="p-3 border-t border-white/10 shrink-0">
        <button
          type="button"
          onClick={onExitErp}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-md bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
        >
          <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
          <span>Voltar ao Site</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col lg:sticky lg:top-0 lg:h-screen border-r border-slate-800">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative w-72 max-w-[85vw] h-full shadow-xl z-10">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}

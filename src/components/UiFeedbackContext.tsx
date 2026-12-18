import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Info,
  X,
} from 'lucide-react';

export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

interface ToastItem {
  id: number;
  variant: ToastVariant;
  title?: string;
  message: string;
}

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'warning' | 'primary';
}

interface ActiveConfirm extends ConfirmOptions {
  resolve: (confirmed: boolean) => void;
}

interface UiFeedbackContextValue {
  toast: (message: string, variant?: ToastVariant, title?: string) => void;
  toastSuccess: (message: string, title?: string) => void;
  toastError: (message: string, title?: string) => void;
  toastWarning: (message: string, title?: string) => void;
  toastInfo: (message: string, title?: string) => void;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
}

const UiFeedbackContext = createContext<UiFeedbackContextValue | null>(null);

export const UiFeedbackProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmState, setConfirmState] = useState<ActiveConfirm | null>(null);
  const nextIdRef = useRef(1);
  const timersRef = useRef<Map<number, number>>(new Map());

  const dismissToast = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  const toast = useCallback((message: string, variant: ToastVariant = 'info', title?: string) => {
    const id = nextIdRef.current++;
    setToasts(prev => [...prev.slice(-3), { id, variant, title, message }]);
    const duration = variant === 'error' ? 5500 : 3800;
    const timer = window.setTimeout(() => {
      dismissToast(id);
    }, duration);
    timersRef.current.set(id, timer);
  }, [dismissToast]);

  const toastSuccess = useCallback((message: string, title?: string) => toast(message, 'success', title), [toast]);
  const toastError = useCallback((message: string, title?: string) => toast(message, 'error', title), [toast]);
  const toastWarning = useCallback((message: string, title?: string) => toast(message, 'warning', title), [toast]);
  const toastInfo = useCallback((message: string, title?: string) => toast(message, 'info', title), [toast]);

  const confirm = useCallback((options: ConfirmOptions): Promise<boolean> => {
    return new Promise<boolean>((resolve) => {
      setConfirmState({
        ...options,
        resolve,
      });
    });
  }, []);

  const handleConfirmResult = useCallback((accepted: boolean) => {
    setConfirmState(prev => {
      if (prev) {
        prev.resolve(accepted);
      }
      return null;
    });
  }, []);

  useEffect(() => {
    if (!confirmState) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleConfirmResult(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmState, handleConfirmResult]);

  useEffect(() => {
    return () => {
      timersRef.current.forEach(t => window.clearTimeout(t));
      timersRef.current.clear();
    };
  }, []);

  const value = useMemo<UiFeedbackContextValue>(() => ({
    toast,
    toastSuccess,
    toastError,
    toastWarning,
    toastInfo,
    confirm,
  }), [toast, toastSuccess, toastError, toastWarning, toastInfo, confirm]);

  return (
    <UiFeedbackContext.Provider value={value}>
      {children}

      {/* Toast Stack */}
      <div
        aria-live="polite"
        aria-atomic="true"
        className="fixed top-4 right-4 z-[9998] flex flex-col gap-2.5 max-w-sm w-[calc(100vw-2rem)] pointer-events-none no-print"
      >
        {toasts.map(item => {
          const styles: Record<ToastVariant, { wrap: string; icon: React.ReactNode; bar: string }> = {
            success: {
              wrap: 'bg-white border-emerald-200 text-slate-800',
              icon: <CheckCircle2 size={18} className="text-emerald-600 shrink-0 mt-0.5" />,
              bar: 'bg-emerald-500',
            },
            error: {
              wrap: 'bg-white border-red-200 text-slate-800',
              icon: <AlertCircle size={18} className="text-red-600 shrink-0 mt-0.5" />,
              bar: 'bg-red-500',
            },
            warning: {
              wrap: 'bg-white border-amber-200 text-slate-800',
              icon: <AlertTriangle size={18} className="text-amber-600 shrink-0 mt-0.5" />,
              bar: 'bg-amber-500',
            },
            info: {
              wrap: 'bg-white border-blue-200 text-slate-800',
              icon: <Info size={18} className="text-[#16263c] shrink-0 mt-0.5" />,
              bar: 'bg-[#16263c]',
            },
          };
          const s = styles[item.variant];

          return (
            <div
              key={item.id}
              role="status"
              className={`pointer-events-auto relative overflow-hidden rounded-xl border shadow-lg px-3.5 py-3 flex items-start gap-2.5 animate-fadeIn ${s.wrap}`}
            >
              <span className={`absolute left-0 top-0 bottom-0 w-1 ${s.bar}`} aria-hidden="true" />
              {s.icon}
              <div className="flex-1 min-w-0 pl-0.5">
                {item.title && (
                  <p className="text-xs font-bold text-slate-900 leading-tight mb-0.5">
                    {item.title}
                  </p>
                )}
                <p className="text-xs text-slate-700 leading-relaxed break-words">
                  {item.message}
                </p>
              </div>
              <button
                type="button"
                onClick={() => dismissToast(item.id)}
                aria-label="Fechar notificação"
                className="text-slate-400 hover:text-slate-700 p-0.5 rounded transition-colors cursor-pointer shrink-0"
              >
                <X size={14} />
              </button>
            </div>
          );
        })}
      </div>

      {/* Confirmation Dialog */}
      {confirmState && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pw-confirm-title"
          onClick={() => handleConfirmResult(false)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  confirmState.tone === 'danger'
                    ? 'bg-red-50 text-red-600 border border-red-100'
                    : confirmState.tone === 'warning'
                      ? 'bg-amber-50 text-amber-600 border border-amber-100'
                      : 'bg-[#16263c]/10 text-[#16263c] border border-[#16263c]/15'
                }`}
              >
                <AlertTriangle size={20} />
              </div>
              <div className="min-w-0 flex-1">
                <h3 id="pw-confirm-title" className="font-heading font-bold text-base text-slate-900">
                  {confirmState.title}
                </h3>
                <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                  {confirmState.message}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => handleConfirmResult(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
              >
                {confirmState.cancelLabel || 'Cancelar'}
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => handleConfirmResult(true)}
                className={`px-4 py-2 rounded-xl text-xs font-bold text-white transition-colors shadow-sm cursor-pointer ${
                  confirmState.tone === 'danger'
                    ? 'bg-red-600 hover:bg-red-700'
                    : confirmState.tone === 'warning'
                      ? 'bg-[#b94f22] hover:bg-[#9c411b]'
                      : 'bg-[#16263c] hover:bg-[#1e3a5f]'
                }`}
              >
                {confirmState.confirmLabel || 'Confirmar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </UiFeedbackContext.Provider>
  );
};

export function useUiFeedback(): UiFeedbackContextValue {
  const ctx = useContext(UiFeedbackContext);
  if (!ctx) {
    throw new Error('useUiFeedback must be used within a UiFeedbackProvider');
  }
  return ctx;
}

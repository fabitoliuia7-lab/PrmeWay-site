import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import {
  FileText,
  Search,
  CheckCircle2,
  RefreshCw,
  ArrowDownToLine,
  X,
  Lock,
} from 'lucide-react';
import { db } from '../../../firebase';
import {
  DebitNoteRecord,
  ReceivableInvoiceItem,
  formatCurrencyDisplay,
} from '../../finance/types';

interface DebitNoteImportPickerProps {
  accountsReceivable: ReceivableInvoiceItem[];
  selectedDebitNote: DebitNoteRecord | null;
  onSelectDebitNote: (debitNote: DebitNoteRecord) => void;
  onClearDebitNote: () => void;
  defaultExpanded?: boolean;
}

function formatCreatedAtDate(createdAt: unknown): string {
  if (!createdAt) return '—';
  try {
    if (createdAt instanceof Date) {
      return Number.isNaN(createdAt.getTime()) ? '—' : createdAt.toISOString().slice(0, 10);
    }
    if (typeof createdAt === 'object' && createdAt !== null) {
      const tsObj = createdAt as { toDate?: () => Date; seconds?: number };
      if (typeof tsObj.toDate === 'function') {
        const d = tsObj.toDate();
        return d instanceof Date && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : '—';
      }
      if (typeof tsObj.seconds === 'number') {
        return new Date(tsObj.seconds * 1000).toISOString().slice(0, 10);
      }
    }
    if (typeof createdAt === 'string') {
      return createdAt.slice(0, 10);
    }
  } catch {
    return '—';
  }
  return '—';
}

function getPaymentTypeLabel(paymentType?: string): string {
  if (paymentType === 'SEPARATE_PAYMENT') return 'Pag. Separado';
  if (paymentType === 'ADVANCE') return 'Adiantamento';
  return 'Normal';
}

export default function DebitNoteImportPicker({
  accountsReceivable,
  selectedDebitNote,
  onSelectDebitNote,
  onClearDebitNote,
  defaultExpanded = false,
}: DebitNoteImportPickerProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [debitNotes, setDebitNotes] = useState<DebitNoteRecord[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'PENDING' | 'ALL' | 'POSTED'>('PENDING');

  const loadDebitNotes = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const snap = await getDocs(
        query(collection(db, 'debitNotes'), orderBy('createdAt', 'desc'), limit(120))
      );
      const list: DebitNoteRecord[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          userId: String(data.userId || ''),
          clientInfo: String(data.clientInfo || ''),
          crmClientId: data.crmClientId ? String(data.crmClientId) : null,
          operatorInfo: data.operatorInfo ? String(data.operatorInfo) : undefined,
          idCode: data.idCode ? String(data.idCode) : undefined,
          origin: data.origin ? String(data.origin) : undefined,
          shipMode: data.shipMode ? String(data.shipMode) : undefined,
          priceType: data.priceType ? String(data.priceType) : undefined,
          paymentType: data.paymentType ? String(data.paymentType) : 'NORMAL',
          items: Array.isArray(data.items) ? data.items : [],
          totalMZN: Number(data.totalMZN || 0),
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
        };
      });
      setDebitNotes(list);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Não foi possível carregar as Notas de Débito guardadas.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (expanded && debitNotes.length === 0 && !loading) {
      void loadDebitNotes();
    }
  }, [expanded, debitNotes.length, loading, loadDebitNotes]);

  const linkedArByDebitId = useMemo(() => {
    const byId = new Map<string, ReceivableInvoiceItem>();
    const byRef = new Map<string, ReceivableInvoiceItem>();
    for (const ar of accountsReceivable) {
      if (ar.status === 'CANCELLED') continue;
      if (ar.debitNoteId) {
        byId.set(ar.debitNoteId, ar);
      }
      if (ar.invoiceNumber) {
        byRef.set(ar.invoiceNumber.trim().toUpperCase(), ar);
      }
    }
    return { byId, byRef };
  }, [accountsReceivable]);

  const getLinkedAr = useCallback(
    (dn: DebitNoteRecord): ReceivableInvoiceItem | undefined => {
      const direct = linkedArByDebitId.byId.get(dn.id);
      if (direct) return direct;
      const code = (dn.idCode || '').trim().toUpperCase();
      if (!code) return undefined;
      return (
        linkedArByDebitId.byRef.get(code) ||
        linkedArByDebitId.byRef.get(`ND-${code}`)
      );
    },
    [linkedArByDebitId]
  );

  const filteredNotes = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return debitNotes.filter((dn) => {
      const linkedAr = getLinkedAr(dn);
      if (statusFilter === 'PENDING' && linkedAr) return false;
      if (statusFilter === 'POSTED' && !linkedAr) return false;

      if (!term) return true;
      const orderNumbers = (dn.items || [])
        .map((it) => `${it.orderNumber || ''} ${it.cargoDescription || ''}`)
        .join(' ')
        .toLowerCase();
      return (
        dn.clientInfo.toLowerCase().includes(term) ||
        (dn.idCode || '').toLowerCase().includes(term) ||
        (dn.operatorInfo || '').toLowerCase().includes(term) ||
        orderNumbers.includes(term)
      );
    });
  }, [debitNotes, searchTerm, statusFilter, getLinkedAr]);

  const pendingCount = useMemo(
    () => debitNotes.filter((dn) => !getLinkedAr(dn)).length,
    [debitNotes, getLinkedAr]
  );

  if (selectedDebitNote) {
    const linkedAr = getLinkedAr(selectedDebitNote);
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-md border border-[#3e83b8]/40 bg-[#3e83b8]/5 text-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <FileText className="w-4 h-4 text-[#3e83b8] shrink-0" />
          <div className="min-w-0">
            <div className="font-semibold text-[#16263c] truncate">
              Importado de Nota de Débito:{' '}
              <span className="font-mono text-[#3e83b8]">
                {selectedDebitNote.idCode || selectedDebitNote.id.slice(0, 8)}
              </span>{' '}
              — {selectedDebitNote.clientInfo || 'Cliente'}
            </div>
            <div className="text-[11px] text-slate-600">
              {formatCurrencyDisplay(selectedDebitNote.totalMZN.toFixed(2), 'MZN')} ·{' '}
              {getPaymentTypeLabel(selectedDebitNote.paymentType)}
              {linkedAr && (
                <span className="ml-1.5 text-amber-700 font-semibold">
                  · Nota já associada à factura {linkedAr.invoiceNumber} (lançamento adicional permitido para {getPaymentTypeLabel(selectedDebitNote.paymentType)})
                </span>
              )}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClearDebitNote}
          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-white border border-[#dfe3e6] hover:bg-slate-50 rounded cursor-pointer shrink-0"
        >
          <X className="w-3 h-3" />
          Desvincular
        </button>
      </div>
    );
  }

  return (
    <div className="border border-[#dfe3e6] rounded-md bg-[#f7f7f3]/70">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
        <div className="flex items-center gap-2 text-xs">
          <FileText className="w-4 h-4 text-[#b94f22] shrink-0" />
          <span className="font-semibold text-[#16263c]">
            Puxar dados directamente de uma Nota de Débito guardada
          </span>
          {debitNotes.length > 0 && (
            <span className="text-[11px] font-mono text-slate-500">
              ({pendingCount} por contabilizar)
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-[#16263c] bg-white border border-[#dfe3e6] hover:bg-slate-50 rounded cursor-pointer"
        >
          <ArrowDownToLine className="w-3.5 h-3.5 text-[#3e83b8]" />
          {expanded ? 'Ocultar Notas de Débito' : 'Pesquisar Nota de Débito'}
        </button>
      </div>

      {expanded && (
        <div className="border-t border-[#dfe3e6] p-3.5 bg-white rounded-b-md space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Pesquisar por cliente, código ID (ex: PW-4646) ou nº pedido..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-[#dfe3e6] rounded-md focus:outline-none focus:border-[#16263c]"
              />
            </div>

            <div className="inline-flex border border-[#dfe3e6] rounded-md p-0.5 bg-[#f7f7f3] text-[11px] font-semibold">
              {(
                [
                  { id: 'PENDING', label: 'Por Contabilizar' },
                  { id: 'ALL', label: 'Todas' },
                  { id: 'POSTED', label: 'Contabilizadas' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-2 py-1 rounded transition-colors cursor-pointer ${
                    statusFilter === tab.id
                      ? 'bg-[#16263c] text-white'
                      : 'text-slate-600 hover:text-[#16263c]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void loadDebitNotes()}
              disabled={loading}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#16263c] border border-[#dfe3e6] rounded-md hover:bg-slate-50 cursor-pointer"
              title="Actualizar lista de Notas de Débito"
            >
              <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
              Actualizar
            </button>
          </div>

          {error && (
            <div className="p-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded">
              {error}
            </div>
          )}

          {loading ? (
            <div className="py-6 text-center text-xs text-slate-500">
              A carregar Notas de Débito...
            </div>
          ) : filteredNotes.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500">
              {searchTerm
                ? 'Nenhuma Nota de Débito corresponde à pesquisa.'
                : statusFilter === 'PENDING'
                ? 'Todas as Notas de Débito recentes já foram contabilizadas.'
                : 'Nenhuma Nota de Débito encontrada.'}
            </div>
          ) : (
            <div className="max-h-60 overflow-y-auto divide-y divide-[#dfe3e6] border border-[#dfe3e6] rounded-md">
              {filteredNotes.slice(0, 30).map((dn) => {
                const linkedAr = getLinkedAr(dn);
                const isNormalPosted = Boolean(linkedAr && dn.paymentType === 'NORMAL');
                const orderRef = dn.items?.[0]?.orderNumber;
                return (
                  <div
                    key={dn.id}
                    className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 hover:bg-[#f7f7f3]/70 text-xs"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-bold text-[#16263c]">
                          {dn.idCode || `ND-${dn.id.slice(0, 6)}`}
                        </span>
                        <span className="font-semibold text-slate-800 truncate">
                          {dn.clientInfo || 'Cliente não indicado'}
                        </span>
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                          · {dn.shipMode === 'SEA' ? 'Marítimo' : 'Aéreo'} · {getPaymentTypeLabel(dn.paymentType)}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 flex items-center gap-2 flex-wrap">
                        <span className="font-mono">{formatCreatedAtDate(dn.createdAt)}</span>
                        {orderRef && <span>· Pedido: {orderRef}</span>}
                        {dn.items && dn.items.length > 0 && (
                          <span>· {dn.items.length} item(ns)</span>
                        )}
                        {linkedAr && (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                            <CheckCircle2 className="w-3 h-3" />
                            Já na Factura {linkedAr.invoiceNumber} ({linkedAr.status})
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono font-bold tabular-nums text-[#16263c]">
                        {formatCurrencyDisplay(dn.totalMZN.toFixed(2), 'MZN')}
                      </span>

                      {isNormalPosted ? (
                        <span
                          title="Nota Normal já contabilizada em Contas a Receber"
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-500 bg-slate-100 border border-[#dfe3e6] rounded"
                        >
                          <Lock className="w-3 h-3" />
                          Contabilizada
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            onSelectDebitNote(dn);
                            setExpanded(false);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#3e83b8] hover:bg-[#326c9a] rounded cursor-pointer whitespace-nowrap"
                        >
                          <ArrowDownToLine className="w-3 h-3" />
                          {linkedAr ? 'Lançar Parcela' : 'Puxar Dados'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

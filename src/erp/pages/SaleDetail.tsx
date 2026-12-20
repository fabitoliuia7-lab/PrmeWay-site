import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  serverTimestamp,
  deleteDoc,
  collection,
  getDocs,
  orderBy,
  query,
} from 'firebase/firestore';
import { db } from '../../firebase';
import {
  ArrowLeft,
  Save,
  Trash2,
  Ship,
  PackageCheck,
  MapPin,
  Copy,
  Sparkles,
  FileText,
  Receipt,
  Check,
  Send,
  Clock,
  AlertCircle,
  Container,
  Share2,
  FolderKanban,
  Loader2,
} from 'lucide-react';
import { ErpOperationType, logErpFirestoreError, useErp } from '../ErpContext';
import {
  SALE_STAGES,
  generateTrackingCode,
  syncSaleToPublicTracking,
} from '../../sourcing/utils/proposalConversion';
import { useUiFeedback } from '../../components/UiFeedbackContext';
import {
  createProcurementProjectFromErpSale,
  findLinkedProjectForSale,
} from '../../procurement/erpSync';
import type { ProcurementProject } from '../../procurement/types';

interface SaleDetailProps {
  id: string;
}

interface TrackingHistoryEntry {
  status: string;
  location: string;
  date: string;
  time?: string;
}

interface TrackingRecord {
  status: string;
  location: string;
  date: string;
  weight?: string;
  cbm?: string;
  history?: TrackingHistoryEntry[];
}

interface SaleFormState {
  title: string;
  clientId: string;
  type: string;
  status: string;
  amount: string;
  amountUSD: string;
  proposalId: string;
  proposalNumber: string;
  trackingCode: string;
  incoterm: string;
  loadingPort: string;
  destinationPort: string;
  containerOrBl: string;
  etd: string;
  eta: string;
  totalCbm: string;
  totalWeightKg: string;
  notes: string;
}

const EMPTY_FORM: SaleFormState = {
  title: '',
  clientId: '',
  type: 'Importação Completa',
  status: 'Pending',
  amount: '',
  amountUSD: '',
  proposalId: '',
  proposalNumber: '',
  trackingCode: '',
  incoterm: 'CIF',
  loadingPort: 'Guangzhou',
  destinationPort: 'Porto de Maputo (CFM)',
  containerOrBl: '',
  etd: '',
  eta: '',
  totalCbm: '',
  totalWeightKg: '',
  notes: '',
};

const clampStr = (val: string, max: number) => val.trim().slice(0, max);
const nonNegNum = (val: string) => {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

export default function SaleDetail({ id }: SaleDetailProps) {
  const { navigate, user, onOpenDebitNote, onOpenSourcing } = useErp();
  const { toastSuccess, toastError, toastInfo, confirm } = useUiFeedback();
  const isNew = id === 'new';

  const [formData, setFormData] = useState<SaleFormState>(EMPTY_FORM);
  const [clients, setClients] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Linked Procurement Project state
  const [linkedProject, setLinkedProject] = useState<ProcurementProject | null>(null);
  const [creatingProject, setCreatingProject] = useState(false);

  // Public Tracking live panel state
  const [trackingDoc, setTrackingDoc] = useState<TrackingRecord | null>(null);
  const [loadingTracking, setLoadingTracking] = useState(false);
  const [publishingTracking, setPublishingTracking] = useState(false);
  const [trackStatusInput, setTrackStatusInput] = useState('');
  const [trackLocationInput, setTrackLocationInput] = useState('');

  const loadPublicTracking = useCallback(async (code: string) => {
    const clean = code.trim().toUpperCase();
    if (!clean) {
      setTrackingDoc(null);
      return;
    }
    setLoadingTracking(true);
    try {
      const snap = await getDoc(doc(db, 'tracking', clean));
      if (snap.exists()) {
        setTrackingDoc(snap.data() as TrackingRecord);
      } else {
        setTrackingDoc(null);
      }
    } catch (err) {
      logErpFirestoreError(err, ErpOperationType.GET, `tracking/${clean}`);
    } finally {
      setLoadingTracking(false);
    }
  }, []);

  useEffect(() => {
    const fetchInitialData = async () => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const q = query(collection(db, 'clients'), orderBy('name'));
        const clientsSnap = await getDocs(q);
        const clientsData = clientsSnap.docs.map(d => ({ id: d.id, ...d.data() }));
        setClients(clientsData);

        if (!isNew && id) {
          const docRef = doc(db, 'sales', id);
          const docSnap = await getDoc(docRef);
          if (docSnap.exists()) {
            const d = docSnap.data();
            const loaded: SaleFormState = {
              title: d.title || '',
              clientId: d.clientId || '',
              type: d.type || 'Importação Completa',
              status: d.status || 'Pending',
              amount: d.amount !== undefined && d.amount !== null ? String(d.amount) : '',
              amountUSD: d.amountUSD !== undefined && d.amountUSD !== null ? String(d.amountUSD) : '',
              proposalId: d.proposalId || '',
              proposalNumber: d.proposalNumber || '',
              trackingCode: d.trackingCode || '',
              incoterm: d.incoterm || 'CIF',
              loadingPort: d.loadingPort || '',
              destinationPort: d.destinationPort || '',
              containerOrBl: d.containerOrBl || '',
              etd: d.etd || '',
              eta: d.eta || '',
              totalCbm: d.totalCbm !== undefined && d.totalCbm !== null ? String(d.totalCbm) : '',
              totalWeightKg:
                d.totalWeightKg !== undefined && d.totalWeightKg !== null ? String(d.totalWeightKg) : '',
              notes: d.notes || '',
            };
            setFormData(loaded);

            const stage = SALE_STAGES.find(s => s.code === loaded.status) || SALE_STAGES[0];
            setTrackStatusInput(stage.trackingMessage);
            setTrackLocationInput(
              loaded.status === 'Customs' || loaded.status === 'Delivered'
                ? loaded.destinationPort || stage.defaultLocation
                : loaded.loadingPort || stage.defaultLocation
            );

            if (loaded.trackingCode) {
              void loadPublicTracking(loaded.trackingCode);
            }

            // Look up linked Procurement Project in background
            void findLinkedProjectForSale({
              trackingCode: loaded.trackingCode,
              proposalId: loaded.proposalId,
            })
              .then((proj) => setLinkedProject(proj))
              .catch(() => setLinkedProject(null));
          }
        } else {
          setFormData(EMPTY_FORM);
          setTrackingDoc(null);
          setLinkedProject(null);
        }
      } catch (err) {
        logErpFirestoreError(err, ErpOperationType.GET, `sales/${id}`);
        setErrorMsg('Erro ao carregar detalhes da operação.');
      } finally {
        setLoading(false);
      }
    };
    void fetchInitialData();
  }, [id, isNew, loadPublicTracking]);

  const selectedClient = useMemo(
    () => clients.find(c => c.id === formData.clientId) || null,
    [clients, formData.clientId]
  );

  const currentStageIndex = useMemo(
    () => SALE_STAGES.findIndex(s => s.code === formData.status),
    [formData.status]
  );

  const handleSelectStage = (stageCode: string) => {
    setFormData(prev => ({ ...prev, status: stageCode }));
    const stage = SALE_STAGES.find(s => s.code === stageCode);
    if (stage) {
      setTrackStatusInput(stage.trackingMessage);
      if (stageCode === 'Purchased' || stageCode === 'Negotiating') {
        setTrackLocationInput(formData.loadingPort || stage.defaultLocation);
      } else if (stageCode === 'Customs' || stageCode === 'Delivered') {
        setTrackLocationInput(formData.destinationPort || stage.defaultLocation);
      } else {
        setTrackLocationInput(stage.defaultLocation);
      }
    }
  };

  const handleGenerateTracking = () => {
    const code = generateTrackingCode('PW');
    setFormData(prev => ({ ...prev, trackingCode: code }));
    toastInfo(`Código ${code} gerado. Salve a operação ou publique uma atualização.`);
  };

  const handleCopyTracking = async () => {
    const code = formData.trackingCode.trim();
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      toastSuccess(`Código ${code} copiado!`);
    } catch {
      toastInfo(`Código de rastreio: ${code}`);
    }
  };

  const handleCopyTrackingLink = async () => {
    const code = formData.trackingCode.trim().toUpperCase();
    if (!code) return;
    const shareUrl = `${window.location.origin}/?track=${encodeURIComponent(code)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      toastSuccess(`Link directo de rastreio copiado para enviar ao cliente!`);
    } catch {
      toastInfo(shareUrl);
    }
  };

  const handleOpenOrCreateProcurementProject = async () => {
    if (linkedProject) {
      onOpenSourcing?.('projetos', linkedProject.id);
      return;
    }
    setCreatingProject(true);
    try {
      const created = await createProcurementProjectFromErpSale({
        saleId: id,
        title: formData.title || 'Operação de Importação',
        type: formData.type,
        status: formData.status,
        amountMzn: nonNegNum(formData.amount),
        amountUsd: nonNegNum(formData.amountUSD),
        clientId: formData.clientId,
        clientName: selectedClient?.name || 'Cliente',
        clientCompany: selectedClient?.company || selectedClient?.name || 'Cliente',
        proposalId: formData.proposalId || undefined,
        proposalNumber: formData.proposalNumber || undefined,
        trackingCode: formData.trackingCode || undefined,
        incoterm: formData.incoterm || 'CIF',
        loadingPort: formData.loadingPort || 'China',
        destinationPort: formData.destinationPort || 'Porto de Maputo',
        containerOrBl: formData.containerOrBl || '',
        etd: formData.etd || undefined,
        eta: formData.eta || undefined,
      });
      setLinkedProject(created);
      if (created.trackingCode && !formData.trackingCode) {
        setFormData((prev) => ({ ...prev, trackingCode: created.trackingCode || '' }));
      }
      toastSuccess(`Projecto de Procurement ${created.code} criado e ligado a esta operação.`);
      onOpenSourcing?.('projetos', created.id);
    } catch (err) {
      console.error('Erro ao criar projecto a partir da venda ERP:', err);
      toastError('Não foi possível criar o Projecto de Procurement.');
    } finally {
      setCreatingProject(false);
    }
  };

  const buildPayload = () => {
    const cleanTracking = clampStr(formData.trackingCode.toUpperCase(), 64);
    return {
      title: clampStr(formData.title, 300),
      clientId: clampStr(formData.clientId, 128),
      type: clampStr(formData.type || 'Importação Completa', 150),
      status: formData.status,
      amount: nonNegNum(formData.amount),
      amountUSD: nonNegNum(formData.amountUSD),
      proposalId: formData.proposalId ? clampStr(formData.proposalId, 128) : null,
      proposalNumber: formData.proposalNumber ? clampStr(formData.proposalNumber, 64) : null,
      trackingCode: cleanTracking || null,
      incoterm: clampStr(formData.incoterm || 'CIF', 16),
      loadingPort: clampStr(formData.loadingPort, 150),
      destinationPort: clampStr(formData.destinationPort, 150),
      containerOrBl: clampStr(formData.containerOrBl, 120),
      etd: clampStr(formData.etd, 32),
      eta: clampStr(formData.eta, 32),
      totalCbm: nonNegNum(formData.totalCbm),
      totalWeightKg: nonNegNum(formData.totalWeightKg),
      notes: clampStr(formData.notes, 4000),
      updatedAt: serverTimestamp(),
    };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title.trim() || !formData.clientId) {
      toastError('Preencha a referência da carga e selecione o cliente.');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      const dataToSave = buildPayload();

      if (isNew) {
        const newId = crypto.randomUUID();
        await setDoc(doc(db, 'sales', newId), {
          ...dataToSave,
          createdAt: serverTimestamp(),
          ownerId: (user?.uid || '').slice(0, 128),
          userEmail: (user?.email || '').slice(0, 254),
        });

        if (dataToSave.trackingCode) {
          const stage = SALE_STAGES.find(s => s.code === dataToSave.status) || SALE_STAGES[0];
          await syncSaleToPublicTracking({
            trackingCode: dataToSave.trackingCode,
            status: stage.trackingMessage,
            location: dataToSave.loadingPort || stage.defaultLocation,
            weightKg: dataToSave.totalWeightKg,
            cbm: dataToSave.totalCbm,
          });
        }

        toastSuccess('Operação criada com sucesso!');
        navigate(`/sales/${newId}`);
      } else if (id) {
        await updateDoc(doc(db, 'sales', id), dataToSave);
        if (dataToSave.trackingCode) {
          await loadPublicTracking(dataToSave.trackingCode);
        }
        toastSuccess('Operação atualizada com sucesso!');
      }
    } catch (err) {
      logErpFirestoreError(err, isNew ? ErpOperationType.CREATE : ErpOperationType.UPDATE, `sales/${id}`);
      setErrorMsg('Erro ao guardar operação. Verifique os campos preenchidos.');
      toastError('Erro ao guardar operação.');
    } finally {
      setSaving(false);
    }
  };

  const handleActivateTrackingNow = async () => {
    if (isNew || !id) return;
    const code = formData.trackingCode.trim().toUpperCase() || generateTrackingCode('PW');
    setPublishingTracking(true);
    try {
      const stage = SALE_STAGES.find(s => s.code === formData.status) || SALE_STAGES[0];
      await updateDoc(doc(db, 'sales', id), {
        trackingCode: code.slice(0, 64),
        updatedAt: serverTimestamp(),
      });
      await syncSaleToPublicTracking({
        trackingCode: code,
        status: stage.trackingMessage,
        location: formData.loadingPort || stage.defaultLocation,
        weightKg: nonNegNum(formData.totalWeightKg),
        cbm: nonNegNum(formData.totalCbm),
      });
      setFormData(prev => ({ ...prev, trackingCode: code }));
      await loadPublicTracking(code);
      toastSuccess(`Rastreio público ${code} ativado!`);
    } catch (err) {
      logErpFirestoreError(err, ErpOperationType.UPDATE, `tracking/${code}`);
      toastError('Erro ao ativar rastreio público.');
    } finally {
      setPublishingTracking(false);
    }
  };

  const handlePublishTrackingEvent = async () => {
    const code = formData.trackingCode.trim().toUpperCase();
    if (!code) {
      toastError('Defina ou gere um código de rastreio primeiro.');
      return;
    }
    if (!trackStatusInput.trim()) {
      toastError('Informe a mensagem de status para o cliente.');
      return;
    }
    setPublishingTracking(true);
    try {
      // Also persist the current sale status & tracking code so ERP stays in sync with public tracking
      if (!isNew && id) {
        await updateDoc(doc(db, 'sales', id), {
          status: formData.status,
          trackingCode: code.slice(0, 64),
          updatedAt: serverTimestamp(),
        });
      }
      await syncSaleToPublicTracking({
        trackingCode: code,
        status: trackStatusInput.trim(),
        location: trackLocationInput.trim() || formData.destinationPort || 'PrimeWay Logistics',
        weightKg: nonNegNum(formData.totalWeightKg),
        cbm: nonNegNum(formData.totalCbm),
      });
      await loadPublicTracking(code);
      toastSuccess(`Rastreio público ${code} actualizado!`);
    } catch (err) {
      logErpFirestoreError(err, ErpOperationType.UPDATE, `tracking/${code}`);
      toastError('Erro ao publicar actualização no rastreio público.');
    } finally {
      setPublishingTracking(false);
    }
  };

  const handleDelete = async () => {
    if (!id || isNew) return;
    const accepted = await confirm({
      title: 'Eliminar Operação',
      message: `Deseja eliminar permanentemente a operação "${formData.title || id}"? Esta acção não pode ser desfeita.`,
      confirmLabel: 'Eliminar',
      cancelLabel: 'Cancelar',
      tone: 'danger',
    });
    if (!accepted) return;

    try {
      await deleteDoc(doc(db, 'sales', id));
      toastSuccess('Operação eliminada.');
      navigate('/sales');
    } catch (err) {
      logErpFirestoreError(err, ErpOperationType.DELETE, `sales/${id}`);
      setErrorMsg('Erro ao eliminar operação.');
      toastError('Erro ao eliminar operação.');
    }
  };

  const handleEmitDebitNote = () => {
    if (!onOpenDebitNote) return;
    onOpenDebitNote({
      crmClientId: formData.clientId || undefined,
      clientName: selectedClient?.company || selectedClient?.name || undefined,
      idCode: formData.trackingCode || undefined,
    });
  };

  if (loading) {
    return <div className="p-8 text-center text-slate-500 text-sm">Carregando operação...</div>;
  }

  const historyList = Array.isArray(trackingDoc?.history) ? [...trackingDoc.history].reverse() : [];

  return (
    <div className="max-w-5xl mx-auto mt-1 space-y-6 pb-10">
      {/* Top navigation & actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigate('/sales')}
          className="inline-flex items-center gap-2 text-slate-500 hover:text-[#16263c] transition-colors text-xs font-bold uppercase tracking-wider cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Voltar às Operações
        </button>

        {!isNew && (
          <div className="flex flex-wrap items-center gap-2">
            {formData.proposalNumber && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-slate-100 border border-slate-200 text-[#16263c] text-xs font-semibold">
                <FileText className="w-3.5 h-3.5 text-[#3e83b8]" />
                {formData.proposalNumber}
              </span>
            )}
            {onOpenDebitNote && (
              <button
                type="button"
                onClick={handleEmitDebitNote}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#b94f22] text-white text-xs font-semibold uppercase tracking-wider hover:bg-[#9c401a] transition-colors cursor-pointer"
              >
                <Receipt className="w-3.5 h-3.5" />
                Emitir Nota de Débito
              </button>
            )}
            {onOpenSourcing && (
              <button
                type="button"
                disabled={creatingProject}
                onClick={() => void handleOpenOrCreateProcurementProject()}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap ${
                  linkedProject
                    ? 'bg-[#16263c] hover:bg-[#233856] text-white'
                    : 'bg-[#b94f22] hover:bg-[#9c401a] text-white'
                }`}
                title={
                  linkedProject
                    ? `Abrir cronograma CPM/Gantt (${linkedProject.code})`
                    : 'Criar Projecto de Procurement (Gantt, Kanban, PO China) a partir desta operação'
                }
              >
                {creatingProject ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FolderKanban className="w-3.5 h-3.5" />
                )}
                <span>
                  {linkedProject ? `Projecto ${linkedProject.code}` : 'Criar Projecto CPM'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={handleDelete}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 text-xs font-semibold transition-colors cursor-pointer"
              title="Eliminar Operação"
            >
              <Trash2 className="w-4 h-4" />
              Eliminar
            </button>
          </div>
        )}
      </div>

      {/* Title Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#3e83b8] block mb-1">
            Gestão de Embarque &amp; Logística
          </span>
          <h1 className="font-heading text-2xl font-bold text-[#16263c]">
            {isNew ? 'Nova Operação de Importação' : formData.title || 'Detalhes da Operação'}
          </h1>
        </div>

        {formData.trackingCode && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyTracking}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-[#16263c] text-white text-xs font-mono font-semibold hover:bg-[#233856] transition-colors cursor-pointer"
              title="Copiar código de rastreio público"
            >
              <MapPin className="w-3.5 h-3.5 text-[#e88a5d]" />
              {formData.trackingCode}
              <Copy className="w-3 h-3 opacity-75" />
            </button>
            <button
              type="button"
              onClick={handleCopyTrackingLink}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white border border-[#dfe3e6] text-[#16263c] text-xs font-semibold hover:bg-slate-50 transition-colors cursor-pointer"
              title="Copiar link directo para enviar ao cliente por WhatsApp ou Email"
            >
              <Share2 className="w-3.5 h-3.5 text-[#3e83b8]" />
              Copiar Link Cliente
            </button>
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-lg text-sm font-medium flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          {errorMsg}
        </div>
      )}

      {/* Interactive Visual Logistics Timeline Stepper (China -> Moçambique) */}
      <div className="bg-white rounded-lg border border-[#dfe3e6] shadow-sm p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2">
            <Ship className="w-4 h-4 text-[#b94f22]" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#16263c]">
              Linha do Tempo do Embarque (China ➔ Moçambique)
            </h2>
          </div>
          <span className="text-[11px] text-slate-500">
            Clique numa etapa para avançar o status e preparar o aviso ao cliente
          </span>
        </div>

        {formData.status === 'Cancelled' && (
          <div className="mb-4 px-3 py-2 rounded-md bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-slate-500" />
            Esta operação está marcada como Cancelada. Clique numa etapa abaixo para reativá-la.
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {SALE_STAGES.map((stage, idx) => {
            const isCompleted = currentStageIndex > idx;
            const isActive = currentStageIndex === idx;
            return (
              <button
                key={stage.code}
                type="button"
                onClick={() => handleSelectStage(stage.code)}
                className={`text-left p-3 rounded-lg border transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                  isActive
                    ? 'bg-[#b94f22]/5 border-[#b94f22] ring-1 ring-[#b94f22]/30'
                    : isCompleted
                      ? 'bg-emerald-50/70 border-emerald-200 hover:border-emerald-300'
                      : 'bg-slate-50/60 border-slate-200 hover:border-slate-300 hover:bg-white'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span
                    className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold ${
                      isActive
                        ? 'bg-[#b94f22] text-white'
                        : isCompleted
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {isCompleted ? <Check className="w-3.5 h-3.5" /> : idx + 1}
                  </span>
                  {isActive && (
                    <span className="text-[9px] font-bold uppercase tracking-wider text-[#b94f22]">
                      Actual
                    </span>
                  )}
                </div>
                <div>
                  <div
                    className={`text-xs font-bold leading-tight ${
                      isActive
                        ? 'text-[#b94f22]'
                        : isCompleted
                          ? 'text-emerald-800'
                          : 'text-slate-700'
                    }`}
                  >
                    {stage.shortLabel}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5 line-clamp-1">
                    {stage.defaultLocation}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Operation Form */}
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-lg border border-[#dfe3e6] shadow-sm p-6 space-y-6"
      >
        {/* Section 1: Commercial Info */}
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#16263c] pb-2 mb-4 border-b border-slate-100">
            1. Dados Comerciais da Operação
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                Título / Referência da Carga *
              </label>
              <input
                required
                type="text"
                placeholder="Ex: PROP-2026-001 — Máquinas Industriais"
                value={formData.title}
                onChange={e => setFormData({ ...formData, title: e.target.value })}
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#3e83b8] text-sm"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                Cliente *
              </label>
              <select
                required
                value={formData.clientId}
                onChange={e => setFormData({ ...formData, clientId: e.target.value })}
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#3e83b8] text-sm"
              >
                <option value="" disabled>
                  Seleccione um cliente...
                </option>
                {clients.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.company ? `(${c.company})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                Tipo de Serviço
              </label>
              <select
                value={formData.type}
                onChange={e => setFormData({ ...formData, type: e.target.value })}
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#3e83b8] text-sm"
              >
                <option value="Importação Completa">Importação Completa</option>
                <option value="Importação Assistida">Importação Assistida</option>
                <option value="Transporte Regional">Transporte Regional</option>
                <option value="Consultoria">Consultoria em Importação</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                Status da Operação
              </label>
              <select
                value={formData.status}
                onChange={e => handleSelectStage(e.target.value)}
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#3e83b8] text-sm"
              >
                <option value="Pending">Pendente / Adjudicada</option>
                <option value="Negotiating">Em Negociação / Confirmação</option>
                <option value="Purchased">Comprado na China</option>
                <option value="In Transit">Em Trânsito (Frete Internacional)</option>
                <option value="Customs">Desembaraço (Alfândega MZ)</option>
                <option value="Delivered">Entregue ao Cliente</option>
                <option value="Cancelled">Cancelado</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                Valor Total (MZN)
              </label>
              <input
                type="number"
                min="0"
                step="any"
                placeholder="0.00"
                value={formData.amount}
                onChange={e => setFormData({ ...formData, amount: e.target.value })}
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#3e83b8] text-sm"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                Valor Total (USD)
              </label>
              <input
                type="number"
                min="0"
                step="any"
                placeholder="0.00"
                value={formData.amountUSD}
                onChange={e => setFormData({ ...formData, amountUSD: e.target.value })}
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#3e83b8] text-sm"
              />
            </div>
          </div>
        </div>

        {/* Section 2: Logistics & Shipment Details */}
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#16263c] pb-2 mb-4 border-b border-slate-100 flex items-center gap-2">
            <Container className="w-4 h-4 text-[#3e83b8]" />
            2. Logística &amp; Embarque (China ➔ Moçambique)
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="md:col-span-1">
              <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                Código de Rastreio Público
              </label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  placeholder="PW-2026-XXXXX"
                  value={formData.trackingCode}
                  onChange={e =>
                    setFormData({ ...formData, trackingCode: e.target.value.toUpperCase() })
                  }
                  className="flex-1 min-w-0 px-3 py-2 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#3e83b8] text-sm font-mono uppercase"
                />
                <button
                  type="button"
                  onClick={handleGenerateTracking}
                  className="px-2.5 py-2 rounded-md bg-slate-100 hover:bg-slate-200 text-[#16263c] text-xs font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                  title="Gerar código único"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#b94f22]" />
                  Gerar
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                Contentor / BL / AWB
              </label>
              <input
                type="text"
                placeholder="Ex: MSKU1234567 / BL-8890"
                value={formData.containerOrBl}
                onChange={e => setFormData({ ...formData, containerOrBl: e.target.value })}
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#3e83b8] text-sm"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                Incoterm
              </label>
              <select
                value={formData.incoterm}
                onChange={e => setFormData({ ...formData, incoterm: e.target.value })}
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#3e83b8] text-sm"
              >
                <option value="EXW">EXW — Ex Works</option>
                <option value="FOB">FOB — Free On Board</option>
                <option value="CFR">CFR — Cost &amp; Freight</option>
                <option value="CIF">CIF — Cost, Insurance &amp; Freight</option>
                <option value="DAP">DAP — Delivered At Place</option>
                <option value="DDP">DDP — Delivered Duty Paid</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                Porto / Origem (China)
              </label>
              <input
                type="text"
                placeholder="Ex: Guangzhou / Shenzhen / Ningbo"
                value={formData.loadingPort}
                onChange={e => setFormData({ ...formData, loadingPort: e.target.value })}
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#3e83b8] text-sm"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                Porto / Destino (Moçambique)
              </label>
              <input
                type="text"
                placeholder="Ex: Porto de Maputo / Beira / Nacala"
                value={formData.destinationPort}
                onChange={e => setFormData({ ...formData, destinationPort: e.target.value })}
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#3e83b8] text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                  ETD (Saída)
                </label>
                <input
                  type="date"
                  value={formData.etd}
                  onChange={e => setFormData({ ...formData, etd: e.target.value })}
                  className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#3e83b8] text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                  ETA (Chegada)
                </label>
                <input
                  type="date"
                  value={formData.eta}
                  onChange={e => setFormData({ ...formData, eta: e.target.value })}
                  className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#3e83b8] text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                Volume Total (CBM / m³)
              </label>
              <input
                type="number"
                min="0"
                step="any"
                placeholder="0.000"
                value={formData.totalCbm}
                onChange={e => setFormData({ ...formData, totalCbm: e.target.value })}
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#3e83b8] text-sm"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                Peso Bruto (kg)
              </label>
              <input
                type="number"
                min="0"
                step="any"
                placeholder="0.0"
                value={formData.totalWeightKg}
                onChange={e => setFormData({ ...formData, totalWeightKg: e.target.value })}
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#3e83b8] text-sm"
              />
            </div>
          </div>
        </div>

        {/* Section 3: Notes */}
        <div>
          <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
            Anotações, Itens e Detalhes da Carga
          </label>
          <textarea
            rows={5}
            placeholder="Descreva mercadoria, fornecedor, contentores, instruções aduaneiras..."
            value={formData.notes}
            onChange={e => setFormData({ ...formData, notes: e.target.value })}
            className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#3e83b8] text-sm"
          />
        </div>

        <div className="pt-4 border-t border-slate-100 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 bg-[#16263c] text-white px-6 py-2.5 rounded-md font-semibold text-xs uppercase tracking-wider hover:bg-[#233856] transition-colors disabled:opacity-50 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {saving ? 'A guardar...' : isNew ? 'Criar Operação' : 'Guardar Alterações'}
          </button>
        </div>
      </form>

      {/* Section 4: Live Customer Public Tracking Panel */}
      {!isNew && (
        <div className="bg-white rounded-lg border border-[#dfe3e6] shadow-sm overflow-hidden">
          <div className="px-6 py-4 bg-[#16263c] text-white flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <PackageCheck className="w-5 h-5 text-[#e88a5d]" />
              <div>
                <h2 className="text-sm font-bold tracking-wide">
                  Rastreio Público do Cliente (Ao Vivo)
                </h2>
                <p className="text-[11px] text-slate-300">
                  As actualizações publicadas aqui aparecem imediatamente no separador Rastreio do portal.
                </p>
              </div>
            </div>
            {formData.trackingCode && (
              <span className="font-mono text-xs bg-white/10 border border-white/20 px-2.5 py-1 rounded">
                {formData.trackingCode}
              </span>
            )}
          </div>

          <div className="p-6 space-y-5">
            {!formData.trackingCode ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-lg bg-slate-50 border border-dashed border-slate-300">
                <div className="text-sm text-slate-600">
                  Esta operação ainda não possui código de rastreio público atribuído.
                </div>
                <button
                  type="button"
                  disabled={publishingTracking}
                  onClick={handleActivateTrackingNow}
                  className="inline-flex items-center gap-2 bg-[#3e83b8] text-white px-4 py-2 rounded-md text-xs font-semibold uppercase tracking-wider hover:bg-[#316d9c] transition-colors disabled:opacity-50 cursor-pointer shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {publishingTracking ? 'Ativando...' : 'Gerar e Ativar Rastreio'}
                </button>
              </div>
            ) : (
              <>
                {/* Publish New Event Form */}
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end bg-slate-50 p-4 rounded-lg border border-slate-200">
                  <div className="md:col-span-5">
                    <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                      Mensagem de Status para o Cliente
                    </label>
                    <input
                      type="text"
                      placeholder="Ex: Carga embarcada no navio MSC em Nansha"
                      value={trackStatusInput}
                      onChange={e => setTrackStatusInput(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-[#3e83b8]"
                    />
                  </div>
                  <div className="md:col-span-4">
                    <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                      Localização Actual
                    </label>
                    <input
                      type="text"
                      placeholder="Ex: Porto de Maputo / Alfândegas MZ"
                      value={trackLocationInput}
                      onChange={e => setTrackLocationInput(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-[#3e83b8]"
                    />
                  </div>
                  <div className="md:col-span-3">
                    <button
                      type="button"
                      disabled={publishingTracking}
                      onClick={handlePublishTrackingEvent}
                      className="w-full inline-flex items-center justify-center gap-1.5 bg-[#3e83b8] text-white px-4 py-2 rounded-md text-xs font-semibold uppercase tracking-wider hover:bg-[#316d9c] transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {publishingTracking ? 'Publicando...' : 'Publicar Rastreio'}
                    </button>
                  </div>
                </div>

                {/* Published Timeline Preview */}
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Histórico Visível ao Cliente
                    </span>
                    {trackingDoc && (
                      <span className="text-xs text-emerald-700 font-semibold">
                        Último estado: {trackingDoc.status}
                      </span>
                    )}
                  </div>

                  {loadingTracking ? (
                    <div className="text-xs text-slate-500 py-3">A consultar rastreio...</div>
                  ) : historyList.length === 0 ? (
                    <div className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-md p-4">
                      Ainda não existe registo público para o código{' '}
                      <span className="font-mono font-bold text-slate-700">
                        {formData.trackingCode}
                      </span>
                      . Clique em &ldquo;Publicar Rastreio&rdquo; acima para criar o primeiro evento.
                    </div>
                  ) : (
                    <ol className="relative border-l-2 border-slate-200 ml-2.5 space-y-4 py-1">
                      {historyList.map((ev, index) => (
                        <li key={`${ev.date}-${ev.time || ''}-${index}`} className="ml-5">
                          <span
                            className={`absolute -left-[7px] w-3 h-3 rounded-full border-2 border-white ${
                              index === 0 ? 'bg-[#b94f22]' : 'bg-emerald-500'
                            }`}
                          />
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <p className="text-sm font-semibold text-[#16263c]">{ev.status}</p>
                            <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 font-mono">
                              <Clock className="w-3 h-3" />
                              {ev.date}
                              {ev.time ? ` • ${ev.time}` : ''}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                            <MapPin className="w-3 h-3 text-[#3e83b8]" />
                            {ev.location}
                          </p>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

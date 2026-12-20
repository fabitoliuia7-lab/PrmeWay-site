import React, { useEffect, useMemo, useState } from 'react';
import { doc, getDoc, getDocs, setDoc, updateDoc, serverTimestamp, deleteDoc, collection, onSnapshot, query, orderBy, addDoc, limit, where } from 'firebase/firestore';
import { db } from '../../firebase';
import { ArrowLeft, Save, Trash2, MessageCircle, Phone, Calendar, Mail, FileText, ArrowUpRight, Plus, CheckCircle2, Clock, Package, Link2, UserCheck, AlertTriangle, FileCheck2, Ship, Loader2 } from 'lucide-react';
import { ErpOperationType, logErpFirestoreError, useErp } from '../ErpContext';
import { DebitNoteRecord, ReceivableInvoiceItem, formatCurrencyDisplay } from '../finance/types';
import { persistProposal, SOURCING_COLLECTIONS, syncErpClientToSourcing } from '../../sourcing/storage';
import type { CommercialProposal, CommercialProposalStatus, SourcingClient, SourcingOrder } from '../../sourcing/types';
import { PROPOSAL_STATUS_META } from '../../sourcing/utils/proposalCalc';
import { convertProposalToOperation } from '../../sourcing/utils/proposalConversion';
import { CommercialProposalPdfModal } from '../../sourcing/components/CommercialProposalPdfModal';
import { useUiFeedback } from '../../components/UiFeedbackContext';
import { ACQUISITION_CHANNELS, ErpEmployeeRecord } from '../constants/commercial';

interface ClientDetailProps {
  id: string;
}

const SOURCING_STATUS_LABELS: Record<string, string> = {
  aberto: 'Aberto',
  em_pesquisa: 'Em Pesquisa',
  cotacoes_recebidas: 'Cotações Recebidas',
  proposta_enviada: 'Proposta Enviada',
  aprovado: 'Aprovado',
  concluido: 'Concluído',
  cancelado: 'Cancelado',
};

export default function ClientDetail({ id }: ClientDetailProps) {
  const { navigate, user, onOpenDebitNote, onOpenSourcing } = useErp();
  const { toastSuccess, toastError, confirm } = useUiFeedback();
  const isNew = id === 'new';

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    phone: '',
    company: '',
    nuit: '',
    city: '',
    sector: '',
    status: 'Novo',
    acquisitionChannel: '',
    acquisitionDetail: '',
    acquiredByEmployeeId: '',
    acquiredByEmployeeName: '',
    assignedEmployeeId: '',
    assignedEmployeeName: '',
  });
  const [sourcingClientId, setSourcingClientId] = useState<string | undefined>(undefined);
  const [employees, setEmployees] = useState<ErpEmployeeRecord[]>([]);
  const [otherClients, setOtherClients] = useState<Array<{ id: string; name: string; company?: string; nuit?: string; email?: string; phone?: string; acquiredByEmployeeName?: string; assignedEmployeeName?: string }>>([]);
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [interactions, setInteractions] = useState<any[]>([]);
  const [newInteraction, setNewInteraction] = useState({ type: 'Ligação', notes: '', date: '' });
  const [allDebitNotes, setAllDebitNotes] = useState<DebitNoteRecord[]>([]);
  const [allReceivables, setAllReceivables] = useState<ReceivableInvoiceItem[]>([]);
  const [allSourcingClients, setAllSourcingClients] = useState<SourcingClient[]>([]);
  const [allSourcingOrders, setAllSourcingOrders] = useState<SourcingOrder[]>([]);
  const [allProposals, setAllProposals] = useState<CommercialProposal[]>([]);
  const [previewProposal, setPreviewProposal] = useState<CommercialProposal | null>(null);
  const [convertingProposalId, setConvertingProposalId] = useState<string | null>(null);
  const [loadingDocs, setLoadingDocs] = useState(false);

  useEffect(() => {
    Promise.all([
      getDocs(query(collection(db, 'employees'), orderBy('name'))),
      getDocs(collection(db, 'clients')),
    ])
      .then(([empSnap, cliSnap]) => {
        setEmployees(
          empSnap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ErpEmployeeRecord, 'id'>),
          }))
        );
        setOtherClients(
          cliSnap.docs
            .filter((d) => d.id !== id)
            .map((d) => {
              const data = d.data();
              return {
                id: d.id,
                name: String(data.name || ''),
                company: String(data.company || ''),
                nuit: String(data.nuit || ''),
                email: String(data.email || ''),
                phone: String(data.phone || ''),
                acquiredByEmployeeName: String(data.acquiredByEmployeeName || ''),
                assignedEmployeeName: String(data.assignedEmployeeName || ''),
              };
            })
        );
      })
      .catch(() => {});
  }, [id]);

  useEffect(() => {
    if (!isNew && id) {
      const fetchClient = async () => {
        try {
          const docRef = doc(db, 'clients', id);
          const docSnap = await getDoc(docRef);
          if (docSnap.exists()) {
            const d = docSnap.data();
            setFormData({
              name: d.name || '',
              email: d.email || '',
              phone: d.phone || '',
              company: d.company || '',
              nuit: d.nuit || '',
              city: d.city || '',
              sector: d.sector || '',
              status: d.status || 'Novo',
              acquisitionChannel: d.acquisitionChannel || '',
              acquisitionDetail: d.acquisitionDetail || '',
              acquiredByEmployeeId: d.acquiredByEmployeeId || '',
              acquiredByEmployeeName: d.acquiredByEmployeeName || '',
              assignedEmployeeId: d.assignedEmployeeId || '',
              assignedEmployeeName: d.assignedEmployeeName || '',
            });
            setSourcingClientId(d.sourcingClientId || undefined);
          }
        } catch (err) {
          logErpFirestoreError(err, ErpOperationType.GET, `clients/${id}`);
          setErrorMsg('Erro ao carregar dados do cliente.');
        } finally {
          setLoading(false);
        }
      };

      const qInteractions = query(collection(db, `clients/${id}/interactions`), orderBy('date', 'desc'));
      const unsub = onSnapshot(
        qInteractions,
        (snap) => {
          setInteractions(snap.docs.map(d => ({ id: d.id, ...d.data() })));
        },
        (err) => {
          logErpFirestoreError(err, ErpOperationType.LIST, `clients/${id}/interactions`);
        }
      );

      setLoadingDocs(true);
      Promise.all([
        getDocs(query(collection(db, 'debitNotes'), orderBy('createdAt', 'desc'), limit(150))),
        getDocs(query(collection(db, 'fin_receivables'), where('companyCode', '==', 'PRIMEWAY'))),
        getDocs(collection(db, 'sourcing_clients')),
        getDocs(collection(db, 'sourcing_orders')),
        getDocs(collection(db, SOURCING_COLLECTIONS.proposals)),
      ])
        .then(([dnSnap, arSnap, scSnap, soSnap, propSnap]) => {
          setAllDebitNotes(
            dnSnap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<DebitNoteRecord, 'id'>),
            }))
          );
          setAllReceivables(
            arSnap.docs.map((d) => d.data() as ReceivableInvoiceItem).filter((r) => r.status !== 'CANCELLED')
          );
          setAllSourcingClients(scSnap.docs.map((d) => d.data() as SourcingClient));
          setAllSourcingOrders(soSnap.docs.map((d) => d.data() as SourcingOrder));
          setAllProposals(propSnap.docs.map((d) => d.data() as CommercialProposal));
        })
        .catch(() => {})
        .finally(() => setLoadingDocs(false));

      void fetchClient();
      return () => unsub();
    }
  }, [id, isNew]);

  const {
    clientDebitNotes,
    clientReceivables,
    linkedArByDebitId,
    linkedSourcingClient,
    clientSourcingOrders,
    clientProposals,
  } = useMemo(() => {
    const normName = formData.name.trim().toLowerCase();
    const normCompany = formData.company.trim().toLowerCase();

    const matchesText = (txt?: string | null) => {
      const val = (txt || '').trim().toLowerCase();
      if (!val) return false;
      if (normName && (val === normName || (normName.length >= 4 && val.includes(normName)))) return true;
      if (normCompany && (val === normCompany || (normCompany.length >= 4 && val.includes(normCompany)))) return true;
      return false;
    };

    const matchedDn = allDebitNotes.filter(
      (dn) => dn.crmClientId === id || matchesText(dn.clientInfo)
    );
    const matchedAr = allReceivables
      .filter((ar) => ar.crmClientId === id || matchesText(ar.customerName))
      .sort((a, b) => b.issueDate.localeCompare(a.issueDate));

    const arMap = new Map<string, ReceivableInvoiceItem>();
    for (const ar of allReceivables) {
      if (ar.debitNoteId) {
        arMap.set(ar.debitNoteId, ar);
      }
    }

    const matchedSourcingClients = allSourcingClients.filter(
      (sc) =>
        (sourcingClientId && sc.id === sourcingClientId) ||
        sc.crmClientId === id ||
        matchesText(sc.company) ||
        matchesText(sc.name)
    );
    const primarySourcingClient =
      matchedSourcingClients.find((sc) => sc.id === sourcingClientId || sc.crmClientId === id) ||
      matchedSourcingClients[0];
    const matchedScIds = new Set(matchedSourcingClients.map((sc) => sc.id));
    if (sourcingClientId) matchedScIds.add(sourcingClientId);

    const matchedOrders = allSourcingOrders
      .filter((ord) => matchedScIds.has(ord.clientId))
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

    const matchedProposals = allProposals
      .filter(
        (p) =>
          p.crmClientId === id ||
          (p.clientId && matchedScIds.has(p.clientId)) ||
          matchesText(p.clientCompany) ||
          matchesText(p.clientName)
      )
      .sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || ''));

    return {
      clientDebitNotes: matchedDn,
      clientReceivables: matchedAr,
      linkedArByDebitId: arMap,
      linkedSourcingClient: primarySourcingClient,
      clientSourcingOrders: matchedOrders,
      clientProposals: matchedProposals,
    };
  }, [allDebitNotes, allReceivables, allSourcingClients, allSourcingOrders, allProposals, formData.name, formData.company, id, sourcingClientId]);

  const handleProposalStatusChange = async (
    proposal: CommercialProposal,
    nextStatus: CommercialProposalStatus
  ) => {
    const updated: CommercialProposal = {
      ...proposal,
      status: nextStatus,
      crmClientId: proposal.crmClientId || id,
      updatedAt: new Date().toISOString(),
    };
    try {
      const saved = await persistProposal(updated);
      setAllProposals(prev => prev.map(p => (p.id === saved.id ? saved : p)));
      if (previewProposal?.id === saved.id) {
        setPreviewProposal(saved);
      }
      toastSuccess(`Estado da proposta ${saved.proposalNumber} actualizado para ${PROPOSAL_STATUS_META[nextStatus].label}.`);
    } catch {
      toastError('Não foi possível actualizar o estado da proposta.');
    }
  };

  const handleConvertProposalToOperation = async (proposal: CommercialProposal) => {
    if (proposal.convertedSaleId) {
      navigate(`/sales/${proposal.convertedSaleId}`);
      return;
    }
    const ok = await confirm({
      title: 'Converter Proposta em Operação Logística',
      message: `Deseja aprovar a proposta ${proposal.proposalNumber}, criar a Operação de Importação e gerar o código de rastreio público do cliente?`,
      confirmLabel: 'Converter em Operação',
      tone: 'primary',
    });
    if (!ok) return;

    setConvertingProposalId(proposal.id);
    try {
      const result = await convertProposalToOperation({
        ...proposal,
        crmClientId: proposal.crmClientId || id,
      });
      setAllProposals(prev => prev.map(p => (p.id === result.updatedProposal.id ? result.updatedProposal : p)));
      toastSuccess(`Operação criada! Código de rastreio: ${result.trackingCode}`);
      navigate(`/sales/${result.saleId}`);
    } catch {
      toastError('Não foi possível converter a proposta em operação.');
    } finally {
      setConvertingProposalId(null);
    }
  };

  const handleAddInteraction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id || !user) return;
    setErrorMsg(null);
    try {
      await addDoc(collection(db, `clients/${id}/interactions`), {
        type: newInteraction.type,
        notes: newInteraction.notes.trim(),
        date: newInteraction.date,
        clientId: id,
        userId: user.uid,
        createdAt: serverTimestamp(),
      });
      setNewInteraction({ type: 'Ligação', notes: '', date: '' });
    } catch (err) {
      logErpFirestoreError(err, ErpOperationType.CREATE, `clients/${id}/interactions`);
      setErrorMsg('Erro ao adicionar interação.');
    }
  };

  const duplicateWarning = useMemo(() => {
    const cleanNuit = formData.nuit.trim().replace(/\s+/g, '').toLowerCase();
    const cleanEmail = formData.email.trim().toLowerCase();
    const cleanPhone = formData.phone.replace(/\D/g, '');
    if (!cleanNuit && !cleanEmail && cleanPhone.length < 7) return null;

    return otherClients.find((c) => {
      if (cleanNuit && c.nuit && c.nuit.trim().replace(/\s+/g, '').toLowerCase() === cleanNuit) return true;
      if (cleanEmail && c.email && c.email.trim().toLowerCase() === cleanEmail) return true;
      if (cleanPhone.length >= 7 && c.phone && c.phone.replace(/\D/g, '') === cleanPhone) return true;
      return false;
    }) || null;
  }, [otherClients, formData.nuit, formData.email, formData.phone]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    try {
      const acquiredEmp = employees.find((emp) => emp.id === formData.acquiredByEmployeeId);
      const assignedEmp = employees.find((emp) => emp.id === formData.assignedEmployeeId);

      const payload = {
        name: formData.name.trim(),
        email: formData.email.trim(),
        phone: formData.phone.trim(),
        company: formData.company.trim(),
        nuit: formData.nuit.trim(),
        city: formData.city.trim(),
        sector: formData.sector.trim(),
        status: formData.status,
        acquisitionChannel: formData.acquisitionChannel || '',
        acquisitionDetail: formData.acquisitionDetail.trim().slice(0, 250),
        acquiredByEmployeeId: formData.acquiredByEmployeeId || null,
        acquiredByEmployeeName: acquiredEmp?.name || (formData.acquiredByEmployeeId ? formData.acquiredByEmployeeName : ''),
        assignedEmployeeId: formData.assignedEmployeeId || null,
        assignedEmployeeName: assignedEmp?.name || (formData.assignedEmployeeId ? formData.assignedEmployeeName : ''),
        updatedAt: serverTimestamp(),
      };

      if (isNew) {
        const newId = crypto.randomUUID();
        const linkedScId = await syncErpClientToSourcing({
          crmClientId: newId,
          name: payload.name,
          company: payload.company,
          email: payload.email,
          phone: payload.phone,
          nuit: payload.nuit,
          city: payload.city,
          sector: payload.sector,
        });
        await setDoc(doc(db, 'clients', newId), {
          ...payload,
          ...(linkedScId ? { sourcingClientId: linkedScId } : {}),
          createdAt: serverTimestamp(),
          ownerId: user?.uid || '',
          userEmail: user?.email || '',
        });
        navigate('/clients');
      } else if (id) {
        const linkedScId = await syncErpClientToSourcing({
          crmClientId: id,
          sourcingClientId: sourcingClientId || linkedSourcingClient?.id,
          name: payload.name,
          company: payload.company,
          email: payload.email,
          phone: payload.phone,
          nuit: payload.nuit,
          city: payload.city,
          sector: payload.sector,
        });
        await updateDoc(doc(db, 'clients', id), {
          ...payload,
          ...(linkedScId ? { sourcingClientId: linkedScId } : {}),
        });
        navigate('/clients');
      }
    } catch (err) {
      logErpFirestoreError(err, isNew ? ErpOperationType.CREATE : ErpOperationType.UPDATE, `clients/${id}`);
      setErrorMsg('Erro ao guardar cliente.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!id || isNew) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    try {
      await deleteDoc(doc(db, 'clients', id));
      navigate('/clients');
    } catch (err) {
      logErpFirestoreError(err, ErpOperationType.DELETE, `clients/${id}`);
      setErrorMsg('Erro ao eliminar cliente.');
    }
  };

  if (loading) return <div className="p-8 text-slate-500 text-sm">Carregando...</div>;

  return (
    <div className="max-w-4xl mx-auto mt-2 w-full">
      <button
        type="button"
        onClick={() => navigate('/clients')}
        className="flex items-center gap-2 text-slate-500 hover:text-[#16263c] mb-6 transition-colors text-sm font-medium cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        VOLTAR
      </button>

      <div className="flex items-center justify-between mb-6 gap-4">
        <h1 className="font-heading text-2xl font-bold text-[#16263c]">
          {isNew ? 'Novo Cliente' : 'Editar Cliente'}
        </h1>
        {!isNew && (
          <div className="flex items-center gap-2">
            {confirmDelete && (
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="px-3 py-1.5 text-xs font-semibold text-slate-600 bg-slate-100 rounded-md hover:bg-slate-200 cursor-pointer"
              >
                Cancelar
              </button>
            )}
            <button
              type="button"
              onClick={handleDelete}
              className={`px-3 py-2 rounded-md transition-colors border flex items-center gap-1.5 text-xs font-bold cursor-pointer ${
                confirmDelete
                  ? 'bg-rose-600 text-white border-rose-600 hover:bg-rose-700'
                  : 'text-rose-600 hover:bg-rose-50 border-transparent hover:border-rose-100'
              }`}
              title="Eliminar Cliente"
            >
              <Trash2 className="w-4 h-4" />
              {confirmDelete ? 'Confirmar Exclusão' : ''}
            </button>
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
          {errorMsg}
        </div>
      )}

      <form onSubmit={handleSubmit} className="bg-white rounded-lg border border-[#dfe3e6] shadow-sm p-6 space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="col-span-2 md:col-span-1">
            <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Nome Completo</label>
            <input
              required
              type="text"
              placeholder="Ex: João Silva"
              value={formData.name}
              onChange={e => setFormData({ ...formData, name: e.target.value })}
              className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all text-sm"
            />
          </div>

          <div className="col-span-2 md:col-span-1">
            <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">E-mail</label>
            <input
              type="email"
              placeholder="email@empresa.com"
              value={formData.email}
              onChange={e => setFormData({ ...formData, email: e.target.value })}
              className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all text-sm"
            />
          </div>

          <div className="col-span-2 md:col-span-1">
            <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Telefone / WhatsApp</label>
            <input
              type="text"
              placeholder="+258 84..."
              value={formData.phone}
              onChange={e => setFormData({ ...formData, phone: e.target.value })}
              className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all text-sm"
            />
          </div>

          <div className="col-span-2 md:col-span-1">
            <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Empresa</label>
            <input
              type="text"
              placeholder="Nome da empresa"
              value={formData.company}
              onChange={e => setFormData({ ...formData, company: e.target.value })}
              className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all text-sm"
            />
          </div>

          <div className="col-span-2 md:col-span-1">
            <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">NUIT</label>
            <input
              type="text"
              placeholder="Ex: 400123987"
              value={formData.nuit}
              onChange={e => setFormData({ ...formData, nuit: e.target.value })}
              className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all text-sm font-mono"
            />
          </div>

          <div className="col-span-2 md:col-span-1">
            <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Cidade</label>
            <input
              type="text"
              placeholder="Ex: Maputo, Beira, Nampula"
              value={formData.city}
              onChange={e => setFormData({ ...formData, city: e.target.value })}
              className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all text-sm"
            />
          </div>

          <div className="col-span-2 md:col-span-1">
            <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Sector</label>
            <input
              type="text"
              placeholder="Ex: Construção, Comércio"
              value={formData.sector}
              onChange={e => setFormData({ ...formData, sector: e.target.value })}
              className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all text-sm"
            />
          </div>

          <div className="col-span-2 md:col-span-1">
            <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Status</label>
            <select
              value={formData.status}
              onChange={e => setFormData({ ...formData, status: e.target.value })}
              className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all text-sm"
            >
              <option value="Novo">Novo (Lead)</option>
              <option value="Em Contato">Em Contacto</option>
              <option value="Qualificado">Qualificado</option>
              <option value="Perdido">Perdido</option>
              <option value="Ganho">Ganho / Cliente</option>
              <option value="Ativo">Activo (Em operações)</option>
              <option value="Inativo">Inactivo</option>
            </select>
          </div>
        </div>

        {/* Origem, Canal de Aquisição & Equipa Comercial */}
        <div className="pt-5 border-t border-slate-100 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-[#3e83b8]" />
              <h2 className="text-xs font-bold text-[#16263c] uppercase tracking-wider">
                Origem do Cliente &amp; Atribuição Comercial
              </h2>
            </div>
            <button
              type="button"
              onClick={() => navigate('/employees')}
              className="text-[11px] font-semibold text-[#3e83b8] hover:underline cursor-pointer"
            >
              Gerir Funcionários &amp; Vendedores
            </button>
          </div>

          {duplicateWarning && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <strong>Atenção — possível cliente duplicado:</strong> já existe o registo{' '}
                <strong>{duplicateWarning.company || duplicateWarning.name}</strong> com o mesmo NUIT, e-mail ou telefone
                {(duplicateWarning.assignedEmployeeName || duplicateWarning.acquiredByEmployeeName) && (
                  <span>
                    {' '}
                    (carteira de{' '}
                    <strong>
                      {duplicateWarning.assignedEmployeeName || duplicateWarning.acquiredByEmployeeName}
                    </strong>
                    )
                  </span>
                )}
                .
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                Vendedor que Trouxe (Origem)
              </label>
              <select
                value={formData.acquiredByEmployeeId}
                onChange={(e) => {
                  const empId = e.target.value;
                  const emp = employees.find((x) => x.id === empId);
                  setFormData((prev) => ({
                    ...prev,
                    acquiredByEmployeeId: empId,
                    acquiredByEmployeeName: emp?.name || '',
                    assignedEmployeeId: prev.assignedEmployeeId || empId,
                    assignedEmployeeName: prev.assignedEmployeeId ? prev.assignedEmployeeName : (emp?.name || ''),
                  }));
                }}
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
              >
                <option value="">Sem vendedor atribuído (Direto / Empresa)</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} — {emp.department} ({emp.commissionRate}%){emp.status === 'Inativo' ? ' [Inactivo]' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                Vendedor Responsável (Carteira Actual)
              </label>
              <select
                value={formData.assignedEmployeeId}
                onChange={(e) => {
                  const empId = e.target.value;
                  const emp = employees.find((x) => x.id === empId);
                  setFormData((prev) => ({
                    ...prev,
                    assignedEmployeeId: empId,
                    assignedEmployeeName: emp?.name || '',
                  }));
                }}
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
              >
                <option value="">Sem responsável atribuído</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} — {emp.department}{emp.status === 'Inativo' ? ' [Inactivo]' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                Canal de Aquisição
              </label>
              <select
                value={formData.acquisitionChannel}
                onChange={(e) => setFormData({ ...formData, acquisitionChannel: e.target.value })}
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
              >
                <option value="">Seleccionar canal...</option>
                {ACQUISITION_CHANNELS.map((ch) => (
                  <option key={ch} value={ch}>
                    {ch}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                Detalhe / Campanha / Quem Indicou
              </label>
              <input
                type="text"
                maxLength={250}
                placeholder="Ex: Indicado pela Delta Lda, Anúncio Instagram..."
                value={formData.acquisitionDetail}
                onChange={(e) => setFormData({ ...formData, acquisitionDetail: e.target.value })}
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
              />
            </div>
          </div>
        </div>

        <div className="pt-6 border-t border-slate-100 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="flex items-center gap-2 bg-[#16263c] text-white px-6 py-2.5 rounded-md font-semibold text-sm hover:bg-[#233856] transition-colors disabled:opacity-50 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {saving ? 'A GUARDAR...' : 'GUARDAR CLIENTE'}
          </button>
        </div>
      </form>

      {!isNew && (
        <div className="mt-8 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-5 sm:p-6 border-b border-slate-100 bg-slate-50/50 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-[#16263c]">Notas de Débito &amp; Contas a Receber</h2>
              <p className="text-xs text-slate-500">
                Sincronização automática por vínculo CRM ou correspondência de nome do cliente
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onOpenDebitNote && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenDebitNote({
                      crmClientId: id,
                      clientName: formData.name || formData.company,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#b94f22] hover:bg-[#a0431c] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Emitir Nota de Débito
                </button>
              )}
              <button
                type="button"
                onClick={() => navigate('/finance/ap-ar')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#dfe3e6] bg-white hover:bg-slate-50 text-[#16263c] text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <ArrowUpRight className="w-3.5 h-3.5 text-[#3e83b8]" />
                Ir para Contas a Receber
              </button>
            </div>
          </div>

          <div className="p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-500">
                <span className="flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-[#b94f22]" />
                  Notas de Débito ({clientDebitNotes.length})
                </span>
              </div>
              {loadingDocs ? (
                <div className="py-4 text-xs text-slate-500">A carregar documentos...</div>
              ) : clientDebitNotes.length === 0 ? (
                <div className="p-4 rounded-lg border border-dashed border-slate-200 text-xs text-slate-500">
                  Nenhuma Nota de Débito encontrada para este cliente.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-64 overflow-y-auto">
                  {clientDebitNotes.map((dn) => {
                    const linkedAr = linkedArByDebitId.get(dn.id);
                    return (
                      <div key={dn.id} className="p-3 text-xs flex items-center justify-between gap-3">
                        <div className="min-w-0 space-y-0.5">
                          <div className="font-mono font-bold text-[#16263c]">
                            {dn.idCode || `ND-${dn.id.slice(0, 6)}`}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {dn.shipMode === 'SEA' ? 'Marítimo' : 'Aéreo'} · {dn.items?.length || 0} item(ns)
                          </div>
                          <div>
                            {linkedAr ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                                <CheckCircle2 className="w-3 h-3" />
                                Contabilizada ({linkedAr.invoiceNumber})
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700">
                                <Clock className="w-3 h-3" />
                                Por puxar na Contabilidade
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="font-mono font-bold text-[#16263c] tabular-nums shrink-0">
                          {formatCurrencyDisplay(Number(dn.totalMZN || 0).toFixed(2), 'MZN')}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-500">
                <span>Facturas Contas a Receber ({clientReceivables.length})</span>
              </div>
              {loadingDocs ? (
                <div className="py-4 text-xs text-slate-500">A carregar facturas...</div>
              ) : clientReceivables.length === 0 ? (
                <div className="p-4 rounded-lg border border-dashed border-slate-200 text-xs text-slate-500">
                  Nenhuma factura contabilizada em Contas a Receber para este cliente.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-64 overflow-y-auto">
                  {clientReceivables.map((ar) => {
                    const openAmt = Math.max(
                      0,
                      Number(ar.originalAmount || 0) - Number(ar.receivedAmount || 0)
                    );
                    return (
                      <div key={ar.id} className="p-3 text-xs flex items-center justify-between gap-3">
                        <div className="min-w-0 space-y-0.5">
                          <div className="font-mono font-bold text-[#16263c]">{ar.invoiceNumber}</div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            Emissão {ar.issueDate} · Venc. {ar.dueDate}
                          </div>
                          <span
                            className={`inline-block text-[10px] font-bold ${
                              ar.status === 'PAID'
                                ? 'text-emerald-700'
                                : ar.status === 'PARTIAL'
                                ? 'text-[#3e83b8]'
                                : 'text-[#b94f22]'
                            }`}
                          >
                            {ar.status}
                          </span>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono font-bold text-[#16263c] tabular-nums">
                            {formatCurrencyDisplay(ar.originalAmount, ar.currency)}
                          </div>
                          {ar.status !== 'PAID' && (
                            <div className="text-[11px] text-[#b94f22] font-mono tabular-nums">
                              Aberto: {formatCurrencyDisplay(openAmt.toFixed(2), ar.currency)}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {!isNew && (
        <div className="mt-8 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-5 sm:p-6 border-b border-slate-100 bg-slate-50/50 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-[#16263c] flex items-center gap-2">
                <FileCheck2 className="w-4 h-4 text-[#b94f22]" />
                Propostas Comerciais ({clientProposals.length})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Propostas multi-produto geradas no Sourcing e vinculadas ao histórico deste cliente.
              </p>
            </div>
            {onOpenSourcing && (
              <button
                type="button"
                onClick={() => onOpenSourcing('propostas')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#b94f22] hover:bg-[#a0431c] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Nova Proposta no Sourcing
              </button>
            )}
          </div>

          <div className="p-5 sm:p-6">
            {loadingDocs ? (
              <div className="py-4 text-xs text-slate-500">A carregar propostas comerciais...</div>
            ) : clientProposals.length === 0 ? (
              <div className="p-4 rounded-lg border border-dashed border-slate-200 text-xs text-slate-500">
                Nenhuma proposta comercial registada ainda para este cliente.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-80 overflow-y-auto">
                {clientProposals.map((prop) => {
                  const meta = PROPOSAL_STATUS_META[prop.status] || PROPOSAL_STATUS_META.rascunho;
                  return (
                    <div key={prop.id} className="p-3.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-bold text-[#16263c]">{prop.proposalNumber}</span>
                          <span className="text-[10px] font-mono text-slate-500">
                            {prop.incoterm} · {prop.items.length} {prop.items.length === 1 ? 'item' : 'itens'}
                          </span>
                          {prop.trackingCode && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-mono text-[10px] font-bold">
                              <Ship className="w-3 h-3" />
                              {prop.trackingCode}
                            </span>
                          )}
                        </div>
                        <div className="font-semibold text-slate-800 truncate">{prop.title}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          Validade: {prop.validityDate || '—'} · {(prop.totalCbm || 0).toFixed(2)} m³ · {(prop.totalWeightKg || 0).toLocaleString('pt-BR')} kg
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <div className="text-left sm:text-right">
                          <div className="font-mono font-bold text-[#16263c] tabular-nums">
                            USD ${(prop.grandTotalUSD || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                            {(prop.grandTotalMZN || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MZN
                          </div>
                        </div>

                        <select
                          value={prop.status}
                          onChange={(e) =>
                            void handleProposalStatusChange(prop, e.target.value as CommercialProposalStatus)
                          }
                          className={`px-2 py-1 rounded border text-[11px] font-bold cursor-pointer focus:outline-none ${meta.badgeClass}`}
                          aria-label={`Estado da proposta ${prop.proposalNumber}`}
                        >
                          <option value="rascunho">Rascunho</option>
                          <option value="enviada">Enviada</option>
                          <option value="aprovada">Aprovada</option>
                          <option value="recusada">Recusada</option>
                          <option value="expirada">Expirada</option>
                        </select>

                        {prop.convertedSaleId ? (
                          <button
                            type="button"
                            onClick={() => navigate(`/sales/${prop.convertedSaleId}`)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                          >
                            <Ship className="w-3.5 h-3.5" />
                            Abrir Operação
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={convertingProposalId === prop.id}
                            onClick={() => void handleConvertProposalToOperation(prop)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[11px] font-bold cursor-pointer disabled:opacity-60"
                          >
                            {convertingProposalId === prop.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Ship className="w-3.5 h-3.5" />
                            )}
                            Converter
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setPreviewProposal(prop)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#16263c] hover:bg-slate-800 text-white text-[11px] font-bold cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          Ver / PDF
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {!isNew && (
        <div className="mt-8 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-5 sm:p-6 border-b border-slate-100 bg-slate-50/50 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-bold text-[#16263c] flex items-center gap-2">
                  <Package className="w-4 h-4 text-[#3e83b8]" />
                  Pedidos de Sourcing (China)
                </h2>
                {(sourcingClientId || linkedSourcingClient?.id) && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 text-[#16263c] border border-blue-100 font-mono text-[11px] font-bold">
                    <Link2 className="w-3 h-3 text-[#3e83b8]" />
                    {sourcingClientId || linkedSourcingClient?.id}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Registo sincronizado com o módulo de Sourcing — alterações aqui actualizam automaticamente o registo de importadores.
              </p>
            </div>
            {onOpenSourcing && (
              <button
                type="button"
                onClick={() => onOpenSourcing('pedidos')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#dfe3e6] bg-white hover:bg-slate-50 text-[#16263c] text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <ArrowUpRight className="w-3.5 h-3.5 text-[#3e83b8]" />
                Abrir Pedidos no Sourcing
              </button>
            )}
          </div>

          <div className="p-5 sm:p-6">
            {loadingDocs ? (
              <div className="py-4 text-xs text-slate-500">A carregar pedidos de sourcing...</div>
            ) : clientSourcingOrders.length === 0 ? (
              <div className="p-4 rounded-lg border border-dashed border-slate-200 text-xs text-slate-500">
                Nenhum pedido de sourcing registado ainda para este cliente.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-72 overflow-y-auto">
                {clientSourcingOrders.map((ord) => (
                  <div key={ord.id} className="p-3.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-bold text-[#16263c]">{ord.id}</span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700 uppercase">
                          {SOURCING_STATUS_LABELS[ord.status] || ord.status}
                        </span>
                      </div>
                      <div className="font-semibold text-slate-800 truncate">{ord.requestedProduct}</div>
                      <div className="text-[11px] text-slate-500">
                        Qtd: <span className="font-mono">{(ord.quantity || 0).toLocaleString('pt-BR')}</span> · Destino: {ord.mozambiqueDestination || 'Maputo'}
                      </div>
                    </div>
                    <div className="text-left sm:text-right shrink-0">
                      <div className="font-mono font-bold text-[#16263c] tabular-nums">
                        {ord.currency} {(ord.budget || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                      {ord.deadline && (
                        <div className="text-[11px] text-slate-500 font-mono">Prazo: {ord.deadline}</div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {!isNew && (
        <div className="mt-8 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-6 border-b border-slate-100 bg-slate-50/50">
            <h2 className="text-lg font-bold text-slate-900">Histórico de Interações</h2>
          </div>

          <div className="p-6">
            <form onSubmit={handleAddInteraction} className="mb-8 bg-slate-50 p-4 rounded-lg border border-slate-200">
              <h3 className="text-sm font-bold text-slate-700 mb-4">Registrar Nova Interação</h3>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="md:col-span-1">
                  <select
                    required
                    value={newInteraction.type}
                    onChange={e => setNewInteraction({ ...newInteraction, type: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all text-sm"
                  >
                    <option value="Ligação">Ligação</option>
                    <option value="E-mail">E-mail</option>
                    <option value="Reunião">Reunião</option>
                    <option value="WhatsApp">WhatsApp</option>
                  </select>
                </div>
                <div className="md:col-span-1">
                  <input
                    required
                    type="datetime-local"
                    value={newInteraction.date}
                    onChange={e => setNewInteraction({ ...newInteraction, date: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all text-sm"
                  />
                </div>
                <div className="md:col-span-2 flex flex-col sm:flex-row gap-2">
                  <input
                    required
                    type="text"
                    placeholder="Resumo da interação..."
                    value={newInteraction.notes}
                    onChange={e => setNewInteraction({ ...newInteraction, notes: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all text-sm"
                  />
                  <button
                    type="submit"
                    className="bg-slate-900 text-white px-4 py-2 rounded-lg font-bold text-sm hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    ADICIONAR
                  </button>
                </div>
              </div>
            </form>

            <div className="space-y-6">
              {interactions.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-4">Nenhuma interação registrada ainda.</p>
              ) : (
                interactions.map(interaction => {
                  const Icon = interaction.type === 'Ligação' ? Phone :
                               interaction.type === 'E-mail' ? Mail :
                               interaction.type === 'WhatsApp' ? MessageCircle : Calendar;
                  return (
                    <div key={interaction.id} className="flex gap-4">
                      <div className="mt-1 w-8 h-8 rounded-full bg-[#3e83b8]/10 text-[#16263c] flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="flex-1 bg-white border border-slate-100 rounded-lg p-4 shadow-sm">
                        <div className="flex items-center gap-2 mb-2">
                          <span className="text-sm font-bold text-slate-900">{interaction.type}</span>
                          <span className="text-xs text-slate-400">•</span>
                          <span className="text-xs text-slate-500">
                            {new Date(interaction.date).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
                          </span>
                        </div>
                        <p className="text-sm text-slate-700">{interaction.notes}</p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      <CommercialProposalPdfModal
        isOpen={Boolean(previewProposal)}
        proposal={previewProposal}
        onClose={() => setPreviewProposal(null)}
        onStatusChange={
          previewProposal
            ? (nextStatus) => void handleProposalStatusChange(previewProposal, nextStatus)
            : undefined
        }
      />
    </div>
  );
}

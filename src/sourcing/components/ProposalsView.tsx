import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  FileDown,
  FileText,
  Edit3,
  Copy,
  Trash2,
  X,
  Save,
  PackagePlus,
  Link2,
  CheckCircle2,
  Send,
  FileCheck2,
  ExternalLink,
  Calculator,
  Ship,
  Loader2,
  FolderKanban,
  ClipboardCheck,
} from 'lucide-react';
import type {
  CommercialProposal,
  CommercialProposalStatus,
  CrmClientSummary,
  IncotermType,
  ProductItem,
  ProductVariant,
  ProductSupplierRelation,
  SourcingClient,
  SourcingSettings,
  Supplier,
  SupplierContact,
} from '../types';
import { generateNextId } from '../idGenerator';
import {
  calculateProposalTotals,
  PROPOSAL_STATUS_META,
  type ProposalDraftItem,
} from '../utils/proposalCalc';
import { convertProposalToOperation } from '../utils/proposalConversion';
import { CommercialProposalPdfModal } from './CommercialProposalPdfModal';
import { PurchaseOrderPdfModal } from '../../procurement/components/PurchaseOrderPdfModal';
import { useUiFeedback } from '../../components/UiFeedbackContext';
import { exportToCsv } from '../../utils/exportCsv';

interface ProposalsViewProps {
  proposals: CommercialProposal[];
  products: ProductItem[];
  relations: ProductSupplierRelation[];
  clients: SourcingClient[];
  crmClients: CrmClientSummary[];
  suppliers?: Supplier[];
  contacts?: SupplierContact[];
  settings: SourcingSettings;
  onSaveProposal: (proposal: CommercialProposal) => void;
  onDeleteProposal: (proposalId: string) => void;
  onOpenCrmClient?: (crmClientId?: string) => void;
  initialDraftProposal?: CommercialProposal | null;
  onConsumeInitialDraft?: () => void;
  projectsByProposalId?: Record<string, string>;
  onOpenOrCreateProject?: (proposal: CommercialProposal) => void;
}

const DEFAULT_VALIDITY_DATE = () => {
  const d = new Date();
  d.setDate(d.getDate() + 15);
  return d.toISOString().slice(0, 10);
};

const createEmptyItem = (): ProposalDraftItem => ({
  id: `ITEM-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
  name: '',
  description: '',
  hsCode: '',
  unit: 'unidade',
  quantity: 1,
  unitPriceUSD: 0,
  cbmUnit: 0.05,
  weightKg: 1,
  customsDutyRate: 20,
  surtaxRate: 0,
  iceRate: 0,
  vatRate: 16,
});

interface FormState {
  id: string;
  proposalNumber: string;
  title: string;
  status: CommercialProposalStatus;
  clientId: string;
  crmClientId: string;
  clientName: string;
  clientCompany: string;
  clientNuit: string;
  clientEmail: string;
  clientPhone: string;
  clientCity: string;
  incoterm: IncotermType;
  loadingPort: string;
  destinationPort: string;
  exchangeRateUsdMzn: number;
  freightUSD: number;
  insuranceUSD: number;
  serviceFeeUSD: number;
  localClearanceUSD: number;
  includeCustomsTaxes: boolean;
  paymentTerms: string;
  validityDate: string;
  deliveryEstimateDays: number;
  notes: string;
  items: ProposalDraftItem[];
  convertedSaleId: string | null;
  trackingCode: string | null;
  createdBy: string;
  createdAt: string;
}

const fmtUSD = (n: number) =>
  `$${(Number(n) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const fmtMZN = (n: number) =>
  `${(Number(n) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MZN`;

export const ProposalsView: React.FC<ProposalsViewProps> = ({
  proposals,
  products,
  relations,
  clients,
  crmClients,
  suppliers = [],
  contacts = [],
  settings,
  onSaveProposal,
  onDeleteProposal,
  onOpenCrmClient,
  initialDraftProposal,
  onConsumeInitialDraft,
  projectsByProposalId,
  onOpenOrCreateProject,
}) => {
  const { toastSuccess, toastWarning, toastError, confirm } = useUiFeedback();

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'todos' | CommercialProposalStatus>('todos');
  const [isBuilderOpen, setIsBuilderOpen] = useState(false);
  const [previewProposal, setPreviewProposal] = useState<CommercialProposal | null>(null);
  const [poProposal, setPoProposal] = useState<CommercialProposal | null>(null);
  const [selectedCatalogProductId, setSelectedCatalogProductId] = useState('');
  const [selectedCatalogVariantId, setSelectedCatalogVariantId] = useState('');
  const [convertingProposalId, setConvertingProposalId] = useState<string | null>(null);

  const defaultExchangeRate = settings.exchangeRates.USD_MZN || settings.exchangeRates.USD_TO_MZN || 64;
  const cnyRate = settings.exchangeRates.USD_CNY || settings.exchangeRates.USD_TO_CNY || 7.23;

  const buildNewFormState = (): FormState => {
    const nextId = generateNextId('PROP', proposals);
    const numSeq = nextId.replace('PROP-', '');
    const year = new Date().getFullYear();
    return {
      id: nextId,
      proposalNumber: `PW-PROP-${year}-${numSeq}`,
      title: '',
      status: 'rascunho',
      clientId: '',
      crmClientId: '',
      clientName: '',
      clientCompany: '',
      clientNuit: '',
      clientEmail: '',
      clientPhone: '',
      clientCity: 'Maputo',
      incoterm: 'CIF',
      loadingPort: settings.defaultLoadingPorts[0] || 'Guangzhou',
      destinationPort: settings.mozambiqueDestinations[0] || 'Porto de Maputo (CFM)',
      exchangeRateUsdMzn: defaultExchangeRate,
      freightUSD: 0,
      insuranceUSD: 0,
      serviceFeeUSD: 0,
      localClearanceUSD: 0,
      includeCustomsTaxes: true,
      paymentTerms: '50% na adjudicação do pedido, 50% antes do embarque na China',
      validityDate: DEFAULT_VALIDITY_DATE(),
      deliveryEstimateDays: 45,
      notes: '',
      items: [createEmptyItem()],
      convertedSaleId: null,
      trackingCode: null,
      createdBy: 'PrimeWay Admin',
      createdAt: new Date().toISOString(),
    };
  };

  const proposalToFormState = (p: CommercialProposal): FormState => ({
    id: p.id,
    proposalNumber: p.proposalNumber,
    title: p.title,
    status: p.status,
    clientId: p.clientId || '',
    crmClientId: p.crmClientId || '',
    clientName: p.clientName,
    clientCompany: p.clientCompany,
    clientNuit: p.clientNuit,
    clientEmail: p.clientEmail,
    clientPhone: p.clientPhone,
    clientCity: p.clientCity,
    incoterm: p.incoterm,
    loadingPort: p.loadingPort,
    destinationPort: p.destinationPort,
    exchangeRateUsdMzn: p.exchangeRateUsdMzn || defaultExchangeRate,
    freightUSD: p.freightUSD,
    insuranceUSD: p.insuranceUSD,
    serviceFeeUSD: p.serviceFeeUSD,
    localClearanceUSD: p.localClearanceUSD,
    includeCustomsTaxes: p.includeCustomsTaxes,
    paymentTerms: p.paymentTerms,
    validityDate: p.validityDate,
    deliveryEstimateDays: p.deliveryEstimateDays,
    notes: p.notes,
    items:
      p.items && p.items.length > 0
        ? p.items.map(it => ({
            id: it.id,
            productId: it.productId,
            variantId: it.variantId,
            variantLabel: it.variantLabel,
            name: it.name,
            description: it.description,
            hsCode: it.hsCode,
            unit: it.unit,
            quantity: it.quantity,
            unitPriceUSD: it.unitPriceUSD,
            cbmUnit: it.cbmUnit,
            weightKg: it.weightKg,
            customsDutyRate: it.customsDutyRate,
            surtaxRate: it.surtaxRate ?? 0,
            iceRate: it.iceRate,
            vatRate: it.vatRate,
          }))
        : [createEmptyItem()],
    convertedSaleId: p.convertedSaleId || null,
    trackingCode: p.trackingCode || null,
    createdBy: p.createdBy || 'PrimeWay Admin',
    createdAt: p.createdAt || new Date().toISOString(),
  });

  const [form, setForm] = useState<FormState>(() => buildNewFormState());

  // Open builder automatically if promoted from single-quote modal
  useEffect(() => {
    if (initialDraftProposal) {
      setForm(proposalToFormState(initialDraftProposal));
      setIsBuilderOpen(true);
      onConsumeInitialDraft?.();
    }
  }, [initialDraftProposal]);

  // Unified client directory (Sourcing clients + unlinked CRM clients)
  const unifiedClients = useMemo(() => {
    const linkedCrmIds = new Set(clients.map(c => c.crmClientId).filter(Boolean));
    const list: Array<{
      key: string;
      label: string;
      sourcingClientId?: string;
      crmClientId?: string;
      name: string;
      company: string;
      nuit: string;
      email: string;
      phone: string;
      city: string;
      source: 'sourcing+crm' | 'sourcing' | 'crm';
    }> = [];

    for (const sc of clients) {
      list.push({
        key: `sc:${sc.id}`,
        label: `${sc.company || sc.name}${sc.crmClientId ? ' [CRM]' : ' [Sourcing]'}`,
        sourcingClientId: sc.id,
        crmClientId: sc.crmClientId,
        name: sc.name,
        company: sc.company,
        nuit: sc.nuit,
        email: sc.email,
        phone: sc.phone,
        city: sc.city,
        source: sc.crmClientId ? 'sourcing+crm' : 'sourcing',
      });
    }

    for (const crm of crmClients) {
      if (linkedCrmIds.has(crm.id)) continue;
      list.push({
        key: `crm:${crm.id}`,
        label: `${crm.company || crm.name} [CRM]`,
        sourcingClientId: crm.sourcingClientId,
        crmClientId: crm.id,
        name: crm.name,
        company: crm.company,
        nuit: crm.nuit,
        email: crm.email,
        phone: crm.phone,
        city: crm.city,
        source: 'crm',
      });
    }

    return list.sort((a, b) => a.label.localeCompare(b.label));
  }, [clients, crmClients]);

  const liveTotals = useMemo(
    () =>
      calculateProposalTotals({
        items: form.items,
        freightUSD: form.freightUSD,
        insuranceUSD: form.insuranceUSD,
        serviceFeeUSD: form.serviceFeeUSD,
        localClearanceUSD: form.localClearanceUSD,
        exchangeRateUsdMzn: form.exchangeRateUsdMzn,
        includeCustomsTaxes: form.includeCustomsTaxes,
      }),
    [
      form.items,
      form.freightUSD,
      form.insuranceUSD,
      form.serviceFeeUSD,
      form.localClearanceUSD,
      form.exchangeRateUsdMzn,
      form.includeCustomsTaxes,
    ]
  );

  // KPIs
  const kpis = useMemo(() => {
    const total = proposals.length;
    const sent = proposals.filter(p => p.status === 'enviada').length;
    const approved = proposals.filter(p => p.status === 'aprovada');
    const approvedUsd = approved.reduce((sum, p) => sum + (Number(p.grandTotalUSD) || 0), 0);
    const approvedMzn = approved.reduce((sum, p) => sum + (Number(p.grandTotalMZN) || 0), 0);
    return { total, sent, approvedCount: approved.length, approvedUsd, approvedMzn };
  }, [proposals]);

  const filteredProposals = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return proposals.filter(p => {
      if (statusFilter !== 'todos' && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.proposalNumber.toLowerCase().includes(q) ||
        p.title.toLowerCase().includes(q) ||
        p.clientCompany.toLowerCase().includes(q) ||
        p.clientName.toLowerCase().includes(q) ||
        p.items.some(it => it.name.toLowerCase().includes(q) || it.hsCode.toLowerCase().includes(q))
      );
    });
  }, [proposals, searchTerm, statusFilter]);

  const handleOpenNew = () => {
    setForm(buildNewFormState());
    setSelectedCatalogProductId('');
    setIsBuilderOpen(true);
  };

  const handleOpenEdit = (proposal: CommercialProposal) => {
    setForm(proposalToFormState(proposal));
    setSelectedCatalogProductId('');
    setIsBuilderOpen(true);
  };

  const handleDuplicate = (proposal: CommercialProposal) => {
    const nextId = generateNextId('PROP', proposals);
    const numSeq = nextId.replace('PROP-', '');
    const year = new Date().getFullYear();
    const copy: FormState = {
      ...proposalToFormState(proposal),
      id: nextId,
      proposalNumber: `PW-PROP-${year}-${numSeq}`,
      title: `${proposal.title} (Cópia)`,
      status: 'rascunho',
      convertedSaleId: null,
      trackingCode: null,
      validityDate: DEFAULT_VALIDITY_DATE(),
      createdAt: new Date().toISOString(),
    };
    setForm(copy);
    setSelectedCatalogProductId('');
    setIsBuilderOpen(true);
    toastSuccess('Cópia preparada — ajuste os detalhes e guarde.');
  };

  const handleDelete = async (proposal: CommercialProposal) => {
    const ok = await confirm({
      title: 'Eliminar Proposta Comercial',
      message: `Tem a certeza que deseja eliminar a proposta ${proposal.proposalNumber} (${proposal.clientCompany || proposal.clientName})? Esta acção não pode ser revertida.`,
      confirmLabel: 'Eliminar',
      tone: 'danger',
    });
    if (!ok) return;
    onDeleteProposal(proposal.id);
    toastSuccess(`Proposta ${proposal.proposalNumber} eliminada.`);
  };

  const handleSelectClientKey = (key: string) => {
    const found = unifiedClients.find(c => c.key === key);
    if (!found) return;
    setForm(prev => ({
      ...prev,
      clientId: found.sourcingClientId || '',
      crmClientId: found.crmClientId || '',
      clientName: found.name,
      clientCompany: found.company || found.name,
      clientNuit: found.nuit,
      clientEmail: found.email,
      clientPhone: found.phone,
      clientCity: found.city || prev.clientCity,
    }));
  };

  const selectedCatalogProduct = useMemo(
    () => products.find(p => p.id === selectedCatalogProductId) || null,
    [products, selectedCatalogProductId]
  );

  const convertPriceToUsd = (amount: number, currency?: string): number => {
    const val = Number(amount) || 0;
    if (currency === 'CNY') return Number((val / cnyRate).toFixed(2));
    if (currency === 'MZN') {
      return Number((val / (form.exchangeRateUsdMzn || defaultExchangeRate)).toFixed(2));
    }
    return val;
  };

  const buildProposalItemFromCatalog = (
    product: ProductItem,
    variant?: ProductVariant
  ): ProposalDraftItem => {
    const prodRels = relations.filter(r => r.productId === product.id);
    const bestRel =
      prodRels.length > 0
        ? [...prodRels].sort((a, b) => a.indicativePrice - b.indicativePrice)[0]
        : undefined;

    const rawPrice = variant
      ? variant.indicativePrice
      : product.indicativePrice || bestRel?.indicativePrice || 0;
    const curr = variant?.currency || bestRel?.currency || product.currency || 'USD';
    const priceUSD = convertPriceToUsd(rawPrice, curr);

    const specParts = [
      variant?.sku ? `SKU: ${variant.sku}` : '',
      variant?.spec || '',
      product.description || product.material || '',
    ].filter(Boolean);

    return {
      id: `ITEM-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
      productId: product.id,
      ...(variant ? { variantId: variant.id, variantLabel: variant.label } : {}),
      name: variant ? `${product.namePt} — ${variant.label}` : product.namePt,
      description: specParts.join(' · '),
      hsCode: product.hsCode || '',
      unit: bestRel?.priceUnit || product.priceUnit || 'unidade',
      quantity: variant?.moq || bestRel?.moq || product.moq || 1,
      unitPriceUSD: priceUSD,
      cbmUnit: (variant?.cbmUnit && variant.cbmUnit > 0 ? variant.cbmUnit : product.dimensions?.cbmUnit) || 0.05,
      weightKg: (variant?.weightKg && variant.weightKg > 0 ? variant.weightKg : product.weightKg) || 1,
      customsDutyRate: product.customsDutyRate ?? 20,
      surtaxRate: product.surtaxRate ?? 0,
      iceRate: product.iceRate ?? 0,
      vatRate: product.vatRate ?? 16,
    };
  };

  const handleAddCatalogProduct = () => {
    if (!selectedCatalogProduct) {
      toastWarning('Seleccione um produto do catálogo para adicionar.');
      return;
    }

    const productVariants = selectedCatalogProduct.variants || [];
    let newItems: ProposalDraftItem[] = [];

    if (productVariants.length > 0) {
      if (selectedCatalogVariantId === '__ALL__') {
        newItems = productVariants.map(v => buildProposalItemFromCatalog(selectedCatalogProduct, v));
      } else {
        const chosenVariant =
          productVariants.find(v => v.id === selectedCatalogVariantId) || productVariants[0];
        newItems = [buildProposalItemFromCatalog(selectedCatalogProduct, chosenVariant)];
      }
    } else {
      newItems = [buildProposalItemFromCatalog(selectedCatalogProduct)];
    }

    setForm(prev => {
      const hasOnlyBlankRow =
        prev.items.length === 1 && !prev.items[0].name.trim() && prev.items[0].unitPriceUSD === 0;
      return {
        ...prev,
        items: hasOnlyBlankRow ? newItems : [...prev.items, ...newItems],
      };
    });
    if (newItems.length > 1) {
      toastSuccess(`${newItems.length} variantes de "${selectedCatalogProduct.namePt}" adicionadas à proposta.`);
    }
    setSelectedCatalogProductId('');
    setSelectedCatalogVariantId('');
  };

  const handleUpdateItem = <K extends keyof ProposalDraftItem>(
    itemId: string,
    field: K,
    value: ProposalDraftItem[K]
  ) => {
    setForm(prev => ({
      ...prev,
      items: prev.items.map(it => (it.id === itemId ? { ...it, [field]: value } : it)),
    }));
  };

  const handleRemoveItem = (itemId: string) => {
    setForm(prev => {
      if (prev.items.length <= 1) {
        toastWarning('A proposta precisa ter pelo menos 1 produto.');
        return prev;
      }
      return {
        ...prev,
        items: prev.items.filter(it => it.id !== itemId),
      };
    });
  };

  const buildValidatedProposal = (): CommercialProposal | null => {
    if (!form.title.trim()) {
      toastWarning('Informe um título ou referência para a proposta.');
      return null;
    }
    if (!form.clientCompany.trim() && !form.clientName.trim()) {
      toastWarning('Seleccione ou informe o nome/empresa do cliente.');
      return null;
    }
    const validItems = form.items.filter(it => it.name.trim() && Number(it.quantity) > 0);
    if (validItems.length === 0) {
      toastWarning('Adicione pelo menos um produto com nome e quantidade maior que zero.');
      return null;
    }

    const calc = calculateProposalTotals({
      items: validItems,
      freightUSD: form.freightUSD,
      insuranceUSD: form.insuranceUSD,
      serviceFeeUSD: form.serviceFeeUSD,
      localClearanceUSD: form.localClearanceUSD,
      exchangeRateUsdMzn: form.exchangeRateUsdMzn,
      includeCustomsTaxes: form.includeCustomsTaxes,
    });

    const now = new Date().toISOString();
    return {
      id: form.id,
      proposalNumber: form.proposalNumber.trim() || `PW-${form.id}`,
      title: form.title.trim(),
      status: form.status,
      clientId: form.clientId || undefined,
      crmClientId: form.crmClientId || null,
      clientName: form.clientName.trim() || form.clientCompany.trim(),
      clientCompany: form.clientCompany.trim() || form.clientName.trim(),
      clientNuit: form.clientNuit.trim(),
      clientEmail: form.clientEmail.trim(),
      clientPhone: form.clientPhone.trim(),
      clientCity: form.clientCity.trim(),
      incoterm: form.incoterm,
      loadingPort: form.loadingPort.trim(),
      destinationPort: form.destinationPort.trim(),
      exchangeRateUsdMzn: Number(form.exchangeRateUsdMzn) || defaultExchangeRate,
      freightUSD: Math.max(0, Number(form.freightUSD) || 0),
      insuranceUSD: Math.max(0, Number(form.insuranceUSD) || 0),
      serviceFeeUSD: Math.max(0, Number(form.serviceFeeUSD) || 0),
      localClearanceUSD: Math.max(0, Number(form.localClearanceUSD) || 0),
      includeCustomsTaxes: form.includeCustomsTaxes,
      paymentTerms: form.paymentTerms.trim(),
      validityDate: form.validityDate || DEFAULT_VALIDITY_DATE(),
      deliveryEstimateDays: Math.max(0, Number(form.deliveryEstimateDays) || 0),
      notes: form.notes.trim(),
      items: calc.items,
      subtotalMerchandiseUSD: calc.subtotalMerchandiseUSD,
      totalCifUSD: calc.totalCifUSD,
      totalCustomsTaxesUSD: calc.totalCustomsTaxesUSD,
      grandTotalUSD: calc.grandTotalUSD,
      grandTotalMZN: calc.grandTotalMZN,
      totalCbm: calc.totalCbm,
      totalWeightKg: calc.totalWeightKg,
      convertedSaleId: form.convertedSaleId || null,
      trackingCode: form.trackingCode || null,
      createdBy: form.createdBy || 'PrimeWay Admin',
      createdAt: form.createdAt || now,
      updatedAt: now,
    };
  };

  const handleSave = (openPdfAfter: boolean) => {
    const proposal = buildValidatedProposal();
    if (!proposal) return;
    onSaveProposal(proposal);
    setIsBuilderOpen(false);
    toastSuccess(`Proposta ${proposal.proposalNumber} guardada com sucesso.`);
    if (openPdfAfter) {
      setPreviewProposal(proposal);
    }
  };

  const handleInlineStatusChange = (proposal: CommercialProposal, nextStatus: CommercialProposalStatus) => {
    const updated: CommercialProposal = {
      ...proposal,
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    };
    onSaveProposal(updated);
    if (previewProposal?.id === proposal.id) {
      setPreviewProposal(updated);
    }
    toastSuccess(`Estado de ${proposal.proposalNumber} alterado para ${PROPOSAL_STATUS_META[nextStatus].label}.`);
  };

  const handleConvertToOperation = async (proposal: CommercialProposal) => {
    if (proposal.convertedSaleId) return;
    const ok = await confirm({
      title: 'Converter Proposta em Operação Logística',
      message: `Isto vai aprovar a proposta ${proposal.proposalNumber}, criar automaticamente a Operação de Importação no ERP e gerar o Código de Rastreio público para ${proposal.clientCompany || proposal.clientName}. Deseja continuar?`,
      confirmLabel: 'Converter e Gerar Rastreio',
      tone: 'primary',
    });
    if (!ok) return;

    setConvertingProposalId(proposal.id);
    try {
      const result = await convertProposalToOperation(proposal);
      onSaveProposal(result.updatedProposal);
      toastSuccess(
        `Operação criada no ERP! Código de Rastreio gerado: ${result.trackingCode}`
      );
    } catch (err) {
      console.error('Erro ao converter proposta em operação:', err);
      toastError('Não foi possível converter a proposta. Verifique se tem sessão de Administrador activa.');
    } finally {
      setConvertingProposalId(null);
    }
  };

  const handleCopyTracking = (code: string) => {
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(code);
      toastSuccess(`Código de rastreio ${code} copiado!`);
    }
  };

  const handleExportCsv = () => {
    if (filteredProposals.length === 0) {
      toastWarning('Não há propostas para exportar com os filtros atuais.');
      return;
    }
    exportToCsv(
      `primeway_propostas_${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Nº Proposta',
        'Título',
        'Estado',
        'Empresa / Cliente',
        'NUIT',
        'Vínculo CRM',
        'Itens',
        'Incoterm',
        'FOB (USD)',
        'CIF (USD)',
        'Impostos Est. (USD)',
        'Total (USD)',
        'Total (MZN)',
        'Volume (m³)',
        'Peso (kg)',
        'Validade',
      ],
      filteredProposals.map(p => [
        p.proposalNumber,
        p.title,
        PROPOSAL_STATUS_META[p.status]?.label || p.status,
        p.clientCompany || p.clientName,
        p.clientNuit,
        p.crmClientId ? 'Sim' : 'Não',
        p.items.length,
        p.incoterm,
        p.subtotalMerchandiseUSD.toFixed(2),
        p.totalCifUSD.toFixed(2),
        p.totalCustomsTaxesUSD.toFixed(2),
        p.grandTotalUSD.toFixed(2),
        p.grandTotalMZN.toFixed(2),
        p.totalCbm.toFixed(3),
        p.totalWeightKg.toFixed(2),
        p.validityDate,
      ])
    );
    toastSuccess(`${filteredProposals.length} proposta(s) exportada(s) para Excel (CSV).`);
  };

  const selectedClientKey = useMemo(() => {
    if (form.clientId) {
      const match = unifiedClients.find(c => c.sourcingClientId === form.clientId);
      if (match) return match.key;
    }
    if (form.crmClientId) {
      const match = unifiedClients.find(c => c.crmClientId === form.crmClientId);
      if (match) return match.key;
    }
    return '';
  }, [form.clientId, form.crmClientId, unifiedClients]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-heading text-2xl font-bold text-[#16263c] flex items-center gap-2.5">
            <FileCheck2 className="text-[#b94f22]" size={24} />
            Propostas Comerciais Multi-Produto
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Crie propostas executivas em PDF com múltiplos produtos do catálogo, cálculo aduaneiro AT Moçambique e histórico automático no CRM.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
          >
            <FileDown size={15} />
            <span>Exportar Excel</span>
          </button>

          <button
            type="button"
            onClick={handleOpenNew}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#b94f22] hover:bg-[#a0431c] text-white text-xs font-bold shadow-sm transition-colors cursor-pointer"
          >
            <Plus size={15} />
            <span>Nova Proposta</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Total de Propostas</div>
          <div className="text-2xl font-mono font-bold text-[#16263c] mt-1">{kpis.total}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <Send size={12} className="text-[#3e83b8]" /> Enviadas
          </div>
          <div className="text-2xl font-mono font-bold text-[#3e83b8] mt-1">{kpis.sent}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <CheckCircle2 size={12} className="text-emerald-600" /> Aprovadas
          </div>
          <div className="text-2xl font-mono font-bold text-emerald-700 mt-1">{kpis.approvedCount}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Volume Aprovado</div>
          <div className="text-lg font-mono font-bold text-[#16263c] mt-1">{fmtUSD(kpis.approvedUsd)}</div>
          <div className="text-[11px] font-mono text-slate-500">{fmtMZN(kpis.approvedMzn)}</div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            placeholder="Pesquisar por número, cliente, produto ou código HS..."
            className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-[#3e83b8]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(['todos', 'rascunho', 'enviada', 'aprovada', 'recusada', 'expirada'] as const).map(st => {
            const active = statusFilter === st;
            const label = st === 'todos' ? 'Todas' : PROPOSAL_STATUS_META[st].label;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#16263c] text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Proposals List */}
      {filteredProposals.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-12 text-center space-y-3">
          <FileText size={36} className="mx-auto text-slate-300" />
          <div className="font-bold text-slate-700 text-sm">
            {proposals.length === 0
              ? 'Ainda não existem propostas comerciais guardadas.'
              : 'Nenhuma proposta encontrada com os filtros atuais.'}
          </div>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Monte propostas com vários produtos do catálogo Sourcing, calcule impostos aduaneiros automaticamente e gere PDFs prontos a enviar ao cliente.
          </p>
          <button
            type="button"
            onClick={handleOpenNew}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#16263c] hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
          >
            <Plus size={14} /> Criar Primeira Proposta
          </button>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Proposta / Referência</th>
                  <th className="py-3 px-4">Cliente &amp; CRM</th>
                  <th className="py-3 px-3 text-center">Itens / Carga</th>
                  <th className="py-3 px-4 text-right">Valor Total</th>
                  <th className="py-3 px-3 text-center">Estado</th>
                  <th className="py-3 px-4 text-right">Acções</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredProposals.map(prop => {
                  const meta = PROPOSAL_STATUS_META[prop.status] || PROPOSAL_STATUS_META.rascunho;
                  return (
                    <tr key={prop.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-4 align-top">
                        <div className="font-mono font-bold text-[#16263c]">{prop.proposalNumber}</div>
                        <div className="font-semibold text-slate-800 mt-0.5 line-clamp-1">{prop.title}</div>
                        <div className="text-[11px] text-slate-400 font-mono mt-0.5 flex items-center gap-2 flex-wrap">
                          <span>Validade: {prop.validityDate || '—'} · {prop.incoterm}</span>
                          {prop.trackingCode && (
                            <button
                              type="button"
                              onClick={() => handleCopyTracking(prop.trackingCode || '')}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold hover:bg-emerald-100 cursor-pointer"
                              title="Clique para copiar código de rastreio"
                            >
                              <Ship size={10} />
                              <span>{prop.trackingCode}</span>
                            </button>
                          )}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 align-top">
                        <div className="font-bold text-slate-900">{prop.clientCompany || prop.clientName}</div>
                        {prop.clientName && prop.clientCompany && prop.clientName !== prop.clientCompany && (
                          <div className="text-[11px] text-slate-500">{prop.clientName}</div>
                        )}
                        <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                          {prop.crmClientId ? (
                            <button
                              type="button"
                              onClick={() => onOpenCrmClient?.(prop.crmClientId || undefined)}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-blue-50 text-[#16263c] border border-blue-200 text-[10px] font-bold hover:bg-blue-100 cursor-pointer"
                              title="Abrir ficha do cliente no CRM"
                            >
                              <Link2 size={10} className="text-[#3e83b8]" />
                              <span>CRM Vinculado</span>
                              <ExternalLink size={9} />
                            </button>
                          ) : (
                            <span className="text-[10px] text-slate-400">Sem vínculo CRM</span>
                          )}
                        </div>
                      </td>

                      <td className="py-3.5 px-3 text-center align-top whitespace-nowrap">
                        <div className="font-bold text-slate-800">
                          {prop.items.length} {prop.items.length === 1 ? 'produto' : 'produtos'}
                        </div>
                        <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                          {(prop.totalCbm || 0).toFixed(2)} m³ · {(prop.totalWeightKg || 0).toLocaleString('pt-BR')} kg
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-right align-top whitespace-nowrap">
                        <div className="font-mono font-bold text-[#16263c] text-sm">{fmtUSD(prop.grandTotalUSD)}</div>
                        <div className="font-mono text-[11px] text-slate-500">{fmtMZN(prop.grandTotalMZN)}</div>
                      </td>

                      <td className="py-3.5 px-3 text-center align-top">
                        <select
                          value={prop.status}
                          onChange={e =>
                            handleInlineStatusChange(prop, e.target.value as CommercialProposalStatus)
                          }
                          className={`px-2 py-1 rounded-md border text-[11px] font-bold cursor-pointer focus:outline-none ${meta.badgeClass}`}
                        >
                          <option value="rascunho">Rascunho</option>
                          <option value="enviada">Enviada</option>
                          <option value="aprovada">Aprovada</option>
                          <option value="recusada">Recusada</option>
                          <option value="expirada">Expirada</option>
                        </select>
                      </td>

                      <td className="py-3.5 px-4 text-right align-top whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {!prop.convertedSaleId ? (
                            <button
                              type="button"
                              disabled={convertingProposalId === prop.id}
                              onClick={() => void handleConvertToOperation(prop)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-[11px] font-bold cursor-pointer"
                              title="Converter proposta em Operação no ERP e gerar código de rastreio"
                            >
                              {convertingProposalId === prop.id ? (
                                <Loader2 size={13} className="animate-spin" />
                              ) : (
                                <Ship size={13} />
                              )}
                              <span>Operação</span>
                            </button>
                          ) : (
                            <span
                              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold"
                              title={`Operação já criada no ERP (${prop.trackingCode || prop.convertedSaleId})`}
                            >
                              <CheckCircle2 size={12} />
                              <span>Em Curso</span>
                            </span>
                          )}
                          {onOpenOrCreateProject && (
                            <button
                              type="button"
                              onClick={() => onOpenOrCreateProject(prop)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                                projectsByProposalId?.[prop.id]
                                  ? 'bg-sky-50 text-[#16263c] border border-sky-200 hover:bg-sky-100'
                                  : 'bg-[#b94f22] hover:bg-[#9c401a] text-white'
                              }`}
                              title={
                                projectsByProposalId?.[prop.id]
                                  ? 'Abrir cronograma CPM/Gantt deste projecto de procurement'
                                  : 'Criar Projecto de Procurement (Gantt, Kanban, Baseline 0) a partir desta proposta'
                              }
                            >
                              <FolderKanban size={13} />
                              <span>{projectsByProposalId?.[prop.id] ? 'Abrir Projecto' : 'Projecto'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setPoProposal(prop)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[#16263c] text-[11px] font-bold cursor-pointer"
                            title="Emitir Purchase Order (PO) em inglês para o fornecedor na China"
                          >
                            <ClipboardCheck size={13} className="text-[#b94f22]" />
                            <span>PO</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreviewProposal(prop)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#16263c] hover:bg-slate-800 text-white text-[11px] font-bold cursor-pointer"
                            title="Ver e Transferir PDF"
                          >
                            <FileText size={13} />
                            <span>PDF</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(prop)}
                            className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600 cursor-pointer"
                            title="Editar Proposta"
                          >
                            <Edit3 size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDuplicate(prop)}
                            className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600 cursor-pointer"
                            title="Duplicar Proposta"
                          >
                            <Copy size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(prop)}
                            className="p-1.5 rounded-lg border border-rose-200 hover:bg-rose-50 text-rose-600 cursor-pointer"
                            title="Eliminar Proposta"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Multi-Product Builder Modal */}
      {isBuilderOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/70 backdrop-blur-sm overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-6xl w-full shadow-2xl my-4 max-h-[94vh] flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-4 bg-[#16263c] text-white shrink-0">
              <div>
                <div className="text-[11px] font-mono text-slate-300">{form.proposalNumber}</div>
                <h3 className="font-heading text-lg font-bold">
                  {proposals.some(p => p.id === form.id)
                    ? 'Editar Proposta Comercial Multi-Produto'
                    : 'Nova Proposta Comercial Multi-Produto'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsBuilderOpen(false)}
                className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
              {/* Section 1: Identification & Client */}
              <div className="bg-slate-50 rounded-xl border border-slate-200 p-4 space-y-4">
                <div className="text-xs font-extrabold uppercase tracking-wider text-[#16263c]">
                  1. Identificação &amp; Cliente (Vínculo Automático ao CRM)
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                  <div className="md:col-span-6">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Título / Referência da Proposta *
                    </label>
                    <input
                      type="text"
                      value={form.title}
                      onChange={e => setForm({ ...form, title: e.target.value })}
                      placeholder="Ex: Fornecimento de Materiais Solares e Acabamentos — Obra Maputo"
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-[#3e83b8]"
                    />
                  </div>

                  <div className="md:col-span-3">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Nº Proposta</label>
                    <input
                      type="text"
                      value={form.proposalNumber}
                      onChange={e => setForm({ ...form, proposalNumber: e.target.value })}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs font-mono"
                    />
                  </div>

                  <div className="md:col-span-3">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Estado</label>
                    <select
                      value={form.status}
                      onChange={e => setForm({ ...form, status: e.target.value as CommercialProposalStatus })}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs font-semibold"
                    >
                      <option value="rascunho">Rascunho</option>
                      <option value="enviada">Enviada</option>
                      <option value="aprovada">Aprovada</option>
                      <option value="recusada">Recusada</option>
                      <option value="expirada">Expirada</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2 border-t border-slate-200">
                  <div className="md:col-span-6">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Seleccionar Cliente (Sourcing / CRM)
                    </label>
                    <select
                      value={selectedClientKey}
                      onChange={e => handleSelectClientKey(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs"
                    >
                      <option value="">— Seleccionar cliente registado ou preencher manualmente —</option>
                      {unifiedClients.map(c => (
                        <option key={c.key} value={c.key}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="md:col-span-6 flex items-end">
                    {form.crmClientId ? (
                      <div className="w-full px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
                        <Link2 size={14} />
                        <span>Proposta será exibida automaticamente no histórico deste cliente no CRM.</span>
                      </div>
                    ) : (
                      <div className="w-full px-3 py-2 rounded-lg bg-slate-100 border border-slate-200 text-slate-500 text-[11px]">
                        Seleccione um cliente com etiqueta [CRM] para associar ao histórico do CRM.
                      </div>
                    )}
                  </div>

                  <div className="md:col-span-4">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Empresa *</label>
                    <input
                      type="text"
                      value={form.clientCompany}
                      onChange={e => setForm({ ...form, clientCompany: e.target.value })}
                      placeholder="Nome da Empresa"
                      className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                    />
                  </div>
                  <div className="md:col-span-4">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Contacto / Nome</label>
                    <input
                      type="text"
                      value={form.clientName}
                      onChange={e => setForm({ ...form, clientName: e.target.value })}
                      placeholder="Nome do responsável"
                      className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                    />
                  </div>
                  <div className="md:col-span-4">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">NUIT</label>
                    <input
                      type="text"
                      value={form.clientNuit}
                      onChange={e => setForm({ ...form, clientNuit: e.target.value })}
                      placeholder="Ex: 400123456"
                      className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono"
                    />
                  </div>
                  <div className="md:col-span-4">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Telefone</label>
                    <input
                      type="text"
                      value={form.clientPhone}
                      onChange={e => setForm({ ...form, clientPhone: e.target.value })}
                      placeholder="+258 84..."
                      className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono"
                    />
                  </div>
                  <div className="md:col-span-4">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">E-mail</label>
                    <input
                      type="email"
                      value={form.clientEmail}
                      onChange={e => setForm({ ...form, clientEmail: e.target.value })}
                      placeholder="cliente@empresa.co.mz"
                      className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                    />
                  </div>
                  <div className="md:col-span-4">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Cidade</label>
                    <input
                      type="text"
                      value={form.clientCity}
                      onChange={e => setForm({ ...form, clientCity: e.target.value })}
                      placeholder="Maputo"
                      className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* Section 2: Multi-Product Line Items */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-extrabold uppercase tracking-wider text-[#16263c]">
                      2. Produtos da Proposta ({form.items.length})
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Puxe produtos do catálogo Sourcing (com HS Code e taxas DA/Sobretaxa/ICE/IVA preenchidas) ou adicione itens personalizados.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={selectedCatalogProductId}
                      onChange={e => {
                        const pid = e.target.value;
                        setSelectedCatalogProductId(pid);
                        const prod = products.find(p => p.id === pid);
                        setSelectedCatalogVariantId(prod?.variants?.[0]?.id || '');
                      }}
                      className="px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs max-w-xs"
                    >
                      <option value="">Seleccionar produto do catálogo...</option>
                      {products.map(p => (
                        <option key={p.id} value={p.id}>
                          {p.namePt}
                          {p.variants && p.variants.length > 0 ? ` [${p.variants.length} var.]` : ''}
                          {p.hsCode ? ` (HS ${p.hsCode})` : ''}
                        </option>
                      ))}
                    </select>

                    {selectedCatalogProduct && (selectedCatalogProduct.variants?.length || 0) > 0 && (
                      <select
                        value={selectedCatalogVariantId}
                        onChange={e => setSelectedCatalogVariantId(e.target.value)}
                        className="px-3 py-1.5 bg-amber-50/70 border border-amber-300 rounded-lg text-xs font-medium text-slate-800 max-w-xs"
                        aria-label="Seleccionar variante do produto"
                      >
                        {(selectedCatalogProduct.variants || []).map(v => (
                          <option key={v.id} value={v.id}>
                            {v.label} — {v.currency || selectedCatalogProduct.currency || 'USD'}{' '}
                            {v.indicativePrice.toFixed(2)}
                            {v.weightKg ? ` · ${v.weightKg}kg` : ''}
                          </option>
                        ))}
                        {(selectedCatalogProduct.variants?.length || 0) > 1 && (
                          <option value="__ALL__">
                            + Adicionar todas as {selectedCatalogProduct.variants?.length} variantes
                          </option>
                        )}
                      </select>
                    )}

                    <button
                      type="button"
                      onClick={handleAddCatalogProduct}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16263c] hover:bg-slate-800 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                    >
                      <PackagePlus size={14} />
                      <span>Adicionar do Catálogo</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setForm(prev => ({ ...prev, items: [...prev.items, createEmptyItem()] }))}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                    >
                      <Plus size={14} />
                      <span>Item Livre</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-3">
                  {form.items.map((item, idx) => {
                    const calcItem = liveTotals.items[idx];
                    const lineTaxes =
                      (calcItem?.lineDutyUSD || 0) +
                      (calcItem?.lineSurtaxUSD || 0) +
                      (calcItem?.lineIceUSD || 0) +
                      (calcItem?.lineVatUSD || 0);
                    return (
                      <div
                        key={item.id}
                        className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-mono font-bold text-[#16263c]">
                            ITEM #{String(idx + 1).padStart(2, '0')}
                            {item.productId && (
                              <span className="ml-2 px-1.5 py-0.5 rounded bg-blue-50 text-[#3e83b8] border border-blue-200 text-[10px]">
                                Catálogo: {item.productId}
                              </span>
                            )}
                          </span>
                          <div className="flex items-center gap-3 text-xs">
                            <span className="font-mono text-slate-600">
                              FOB: <strong className="text-[#16263c]">{fmtUSD(calcItem?.lineMerchandiseUSD || 0)}</strong>
                            </span>
                            <span className="font-mono text-amber-800">
                              Impostos: <strong>{fmtUSD(lineTaxes)}</strong>
                            </span>
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(item.id)}
                              className="p-1 rounded hover:bg-rose-100 text-rose-600 cursor-pointer"
                              title="Remover item"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                          <div className="sm:col-span-5">
                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">
                              Nome do Produto *
                            </label>
                            <input
                              type="text"
                              value={item.name}
                              onChange={e => handleUpdateItem(item.id, 'name', e.target.value)}
                              placeholder="Ex: Painel Solar Monocristalino 550W"
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                            />
                          </div>

                          <div className="sm:col-span-3">
                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">
                              Código HS
                            </label>
                            <input
                              type="text"
                              value={item.hsCode}
                              onChange={e => handleUpdateItem(item.id, 'hsCode', e.target.value)}
                              placeholder="Ex: 8541.43.00"
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono"
                            />
                          </div>

                          <div className="sm:col-span-2">
                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">
                              Quantidade *
                            </label>
                            <input
                              type="number"
                              min={1}
                              step="any"
                              value={item.quantity}
                              onChange={e => handleUpdateItem(item.id, 'quantity', Number(e.target.value) || 0)}
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono"
                            />
                          </div>

                          <div className="sm:col-span-2">
                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">
                              Unidade
                            </label>
                            <input
                              type="text"
                              value={item.unit}
                              onChange={e => handleUpdateItem(item.id, 'unit', e.target.value)}
                              placeholder="unidade"
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                            />
                          </div>

                          <div className="sm:col-span-3">
                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">
                              Especificação / Descrição Curta
                            </label>
                            <input
                              type="text"
                              value={item.description}
                              onChange={e => handleUpdateItem(item.id, 'description', e.target.value)}
                              placeholder="Material, modelo, acabamento..."
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                            />
                          </div>

                          <div className="sm:col-span-2">
                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">
                              Unit. FOB (USD)
                            </label>
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={item.unitPriceUSD}
                              onChange={e => handleUpdateItem(item.id, 'unitPriceUSD', Number(e.target.value) || 0)}
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono font-bold"
                            />
                          </div>

                          <div className="sm:col-span-1">
                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">DA %</label>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step="0.5"
                              value={item.customsDutyRate}
                              onChange={e => handleUpdateItem(item.id, 'customsDutyRate', Number(e.target.value) || 0)}
                              className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono"
                            />
                          </div>

                          <div className="sm:col-span-1">
                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5" title="Sobretaxa de Importação (%)">Sobret. %</label>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step="0.5"
                              value={item.surtaxRate ?? 0}
                              onChange={e => handleUpdateItem(item.id, 'surtaxRate', Number(e.target.value) || 0)}
                              className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono"
                            />
                          </div>

                          <div className="sm:col-span-1">
                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">ICE %</label>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step="0.5"
                              value={item.iceRate}
                              onChange={e => handleUpdateItem(item.id, 'iceRate', Number(e.target.value) || 0)}
                              className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono"
                            />
                          </div>

                          <div className="sm:col-span-1">
                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">IVA %</label>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step="0.5"
                              value={item.vatRate}
                              onChange={e => handleUpdateItem(item.id, 'vatRate', Number(e.target.value) || 0)}
                              className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono"
                            />
                          </div>

                          <div className="sm:col-span-1">
                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">CBM/un</label>
                            <input
                              type="number"
                              min={0}
                              step="0.001"
                              value={item.cbmUnit}
                              onChange={e => handleUpdateItem(item.id, 'cbmUnit', Number(e.target.value) || 0)}
                              className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono"
                            />
                          </div>

                          <div className="sm:col-span-2">
                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Peso kg/un</label>
                            <input
                              type="number"
                              min={0}
                              step="0.1"
                              value={item.weightKg}
                              onChange={e => handleUpdateItem(item.id, 'weightKg', Number(e.target.value) || 0)}
                              className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Section 3: Logistics, Costs & Terms + Live Financial Summary */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-7 bg-slate-50 rounded-xl border border-slate-200 p-4 space-y-4">
                  <div className="text-xs font-extrabold uppercase tracking-wider text-[#16263c]">
                    3. Logística, Custos Adicionais &amp; Condições Comerciais
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Incoterm</label>
                      <select
                        value={form.incoterm}
                        onChange={e => setForm({ ...form, incoterm: e.target.value as IncotermType })}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono font-bold"
                      >
                        <option value="EXW">EXW</option>
                        <option value="FOB">FOB</option>
                        <option value="CIF">CIF</option>
                        <option value="DDP">DDP</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Porto de Origem</label>
                      <input
                        type="text"
                        list="pw-loading-ports"
                        value={form.loadingPort}
                        onChange={e => setForm({ ...form, loadingPort: e.target.value })}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                      />
                      <datalist id="pw-loading-ports">
                        {(settings.defaultChinesePorts || settings.defaultLoadingPorts).map(port => (
                          <option key={port} value={port} />
                        ))}
                      </datalist>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Destino Moçambique</label>
                      <input
                        type="text"
                        list="pw-dest-ports"
                        value={form.destinationPort}
                        onChange={e => setForm({ ...form, destinationPort: e.target.value })}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                      />
                      <datalist id="pw-dest-ports">
                        {settings.mozambiqueDestinations.map(dest => (
                          <option key={dest} value={dest} />
                        ))}
                      </datalist>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Frete Int. (USD)</label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={form.freightUSD}
                        onChange={e => setForm({ ...form, freightUSD: Number(e.target.value) || 0 })}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Seguro Carga (USD)</label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={form.insuranceUSD}
                        onChange={e => setForm({ ...form, insuranceUSD: Number(e.target.value) || 0 })}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Honorários PrimeWay (USD)</label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={form.serviceFeeUSD}
                        onChange={e => setForm({ ...form, serviceFeeUSD: Number(e.target.value) || 0 })}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Despacho / Locais (USD)</label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={form.localClearanceUSD}
                        onChange={e => setForm({ ...form, localClearanceUSD: Number(e.target.value) || 0 })}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Câmbio USD ➔ MZN</label>
                      <input
                        type="number"
                        min={1}
                        step="0.01"
                        value={form.exchangeRateUsdMzn}
                        onChange={e => setForm({ ...form, exchangeRateUsdMzn: Number(e.target.value) || 64 })}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Prazo Entrega (dias)</label>
                      <input
                        type="number"
                        min={0}
                        value={form.deliveryEstimateDays}
                        onChange={e => setForm({ ...form, deliveryEstimateDays: Number(e.target.value) || 0 })}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                    <div className="sm:col-span-4">
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Validade da Proposta</label>
                      <input
                        type="date"
                        value={form.validityDate}
                        onChange={e => setForm({ ...form, validityDate: e.target.value })}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono"
                      />
                    </div>

                    <div className="sm:col-span-8">
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Condições de Pagamento</label>
                      <input
                        type="text"
                        value={form.paymentTerms}
                        onChange={e => setForm({ ...form, paymentTerms: e.target.value })}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                      />
                    </div>
                  </div>

                  <label className="flex items-start gap-2.5 p-3 rounded-lg bg-white border border-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.includeCustomsTaxes}
                      onChange={e => setForm({ ...form, includeCustomsTaxes: e.target.checked })}
                      className="mt-0.5 rounded border-slate-300 text-[#16263c] focus:ring-[#3e83b8]"
                    />
                    <span className="text-xs text-slate-700">
                      <strong className="text-[#16263c] block">
                        Incluir Impostos Aduaneiros (DA + Sobretaxa + ICE + IVA) no Total da Proposta
                      </strong>
                      Quando desmarcado, os impostos continuam detalhados no PDF apenas como estimativa informativa.
                    </span>
                  </label>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Observações &amp; Notas para o Cliente
                    </label>
                    <textarea
                      rows={2}
                      value={form.notes}
                      onChange={e => setForm({ ...form, notes: e.target.value })}
                      placeholder="Garantia, inspecção pré-embarque, embalagem personalizada..."
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs"
                    />
                  </div>
                </div>

                {/* Live Financial Summary */}
                <div className="lg:col-span-5 bg-[#16263c] text-white rounded-xl p-5 flex flex-col justify-between space-y-4">
                  <div className="space-y-2.5 text-xs">
                    <div className="flex items-center justify-between border-b border-white/15 pb-2">
                      <span className="font-extrabold uppercase tracking-wider text-[11px] flex items-center gap-1.5 text-[#f4a27e]">
                        <Calculator size={14} /> Resumo em Tempo Real
                      </span>
                      <span className="font-mono text-[11px] text-slate-300">
                        {liveTotals.totalCbm.toFixed(3)} m³ · {liveTotals.totalWeightKg.toLocaleString('pt-BR')} kg
                      </span>
                    </div>

                    <div className="flex justify-between">
                      <span className="text-slate-300">Mercadoria (FOB):</span>
                      <span className="font-mono font-bold">{fmtUSD(liveTotals.subtotalMerchandiseUSD)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-300">Frete + Seguro:</span>
                      <span className="font-mono">{fmtUSD((form.freightUSD || 0) + (form.insuranceUSD || 0))}</span>
                    </div>
                    <div className="flex justify-between pt-1 border-t border-white/10 font-bold">
                      <span className="text-slate-200">Total CIF Estimado:</span>
                      <span className="font-mono text-sky-300">{fmtUSD(liveTotals.totalCifUSD)}</span>
                    </div>

                    <div className="bg-white/5 rounded-lg p-3 space-y-1 text-[11px]">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                        Impostos Aduaneiros MZ ({form.includeCustomsTaxes ? 'Incluídos' : 'Informativo'})
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-300">Direitos Aduaneiros (DA):</span>
                        <span className="font-mono">{fmtUSD(liveTotals.totalDutyUSD)}</span>
                      </div>
                      {liveTotals.totalSurtaxUSD > 0 && (
                        <div className="flex justify-between">
                          <span className="text-slate-300">Sobretaxa:</span>
                          <span className="font-mono">{fmtUSD(liveTotals.totalSurtaxUSD)}</span>
                        </div>
                      )}
                      {liveTotals.totalIceUSD > 0 && (
                        <div className="flex justify-between">
                          <span className="text-slate-300">ICE:</span>
                          <span className="font-mono">{fmtUSD(liveTotals.totalIceUSD)}</span>
                        </div>
                      )}
                      <div className="flex justify-between">
                        <span className="text-slate-300">IVA:</span>
                        <span className="font-mono">{fmtUSD(liveTotals.totalVatUSD)}</span>
                      </div>
                      <div className="flex justify-between pt-1 border-t border-white/10 font-bold text-amber-200">
                        <span>Total Impostos:</span>
                        <span className="font-mono">{fmtUSD(liveTotals.totalCustomsTaxesUSD)}</span>
                      </div>
                    </div>

                    <div className="flex justify-between">
                      <span className="text-slate-300">Honorários PrimeWay:</span>
                      <span className="font-mono">{fmtUSD(form.serviceFeeUSD)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-300">Despacho / Locais:</span>
                      <span className="font-mono">{fmtUSD(form.localClearanceUSD)}</span>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-white/20 space-y-1">
                    <div className="flex justify-between items-baseline">
                      <span className="text-xs font-bold uppercase text-slate-300">Total Geral (USD)</span>
                      <span className="text-2xl font-mono font-black text-white">{fmtUSD(liveTotals.grandTotalUSD)}</span>
                    </div>
                    <div className="flex justify-between items-baseline">
                      <span className="text-[11px] text-slate-400">Equivalente MZN</span>
                      <span className="text-sm font-mono font-bold text-[#f4a27e]">{fmtMZN(liveTotals.grandTotalMZN)}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsBuilderOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => handleSave(false)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#16263c] hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
              >
                <Save size={14} />
                <span>Guardar Proposta</span>
              </button>
              <button
                type="button"
                onClick={() => handleSave(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#b94f22] hover:bg-[#a0431c] text-white text-xs font-bold shadow-sm cursor-pointer"
              >
                <FileText size={14} />
                <span>Guardar &amp; Abrir PDF</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Executive A4 PDF Preview / Download Modal */}
      <CommercialProposalPdfModal
        isOpen={Boolean(previewProposal)}
        proposal={previewProposal}
        onClose={() => setPreviewProposal(null)}
        onStatusChange={
          previewProposal
            ? nextStatus => handleInlineStatusChange(previewProposal, nextStatus)
            : undefined
        }
      />

      {/* English Purchase Order (PO) Generator Modal for China Suppliers */}
      <PurchaseOrderPdfModal
        isOpen={Boolean(poProposal)}
        onClose={() => setPoProposal(null)}
        proposal={poProposal}
        products={products}
        suppliers={suppliers}
        contacts={contacts}
      />
    </div>
  );
};

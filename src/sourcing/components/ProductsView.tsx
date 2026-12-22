import React, { useState, useMemo, useRef } from 'react';
import { 
  Package, 
  Plus, 
  Search, 
  ExternalLink, 
  Send, 
  Building2, 
  DollarSign, 
  Calendar, 
  Ship, 
  Tag, 
  Edit3, 
  Trash2, 
  Link2, 
  Check, 
  X, 
  Layers, 
  Upload, 
  Scale, 
  Maximize2,
  Image as ImageIcon,
  CheckCircle2,
  FileImage,
  Sparkles,
  Landmark,
  Download,
  Languages,
  Loader2,
  Copy
} from 'lucide-react';
import { 
  ProductItem, 
  ProductVariant,
  Supplier, 
  ProductSupplierRelation, 
  CurrencyType, 
  IncotermType, 
  PriceUnit, 
  ProductStatus 
} from '../types';
import { generateNextId } from '../idGenerator';
import { obterTaxasPauta } from '../../pautaAduaneira';
import { PautaHsAutocomplete } from './PautaHsAutocomplete';
import { ProductVariantsEditor } from './ProductVariantsEditor';
import {
  classifyProductHsViaApi,
  translateSourcingProductViaApi,
  type HsAiCandidate,
  type HsAiClassifyResult,
  type TechnicalTranslationResult,
} from '../utils/sourcingAiClient';
import { useUiFeedback } from '../../components/UiFeedbackContext';
import { exportToCsv } from '../../utils/exportCsv';

// Canvas-based image compressor for high performance & instant local rendering
const compressImageFile = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX_WIDTH = 720;
        const MAX_HEIGHT = 720;
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > MAX_WIDTH) {
            height = Math.round((height * MAX_WIDTH) / width);
            width = MAX_WIDTH;
          }
        } else {
          if (height > MAX_HEIGHT) {
            width = Math.round((width * MAX_HEIGHT) / height);
            height = MAX_HEIGHT;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(event.target?.result as string);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
        resolve(dataUrl);
      };
      img.onerror = () => resolve(event.target?.result as string);
      img.src = event.target?.result as string;
    };
    reader.onerror = (err) => reject(err);
    reader.readAsDataURL(file);
  });
};

// Helper to flag HS headings frequently subject to Mozambique import surtax (Sobretaxa)
const getMozambiqueSurtaxNotice = (hsCode?: string): string | null => {
  const digits = (hsCode || '').replace(/\D/g, '');
  if (digits.startsWith('1701')) {
    return 'Atenção: Açúcar (SH 1701) está sujeito a sobretaxa variável de protecção da indústria nacional em Moçambique — confirme a taxa vigente na AT.';
  }
  if (digits.startsWith('2523')) {
    return 'Atenção: Cimento (SH 2523) pode estar sujeito a sobretaxa e/ou quota de importação em Moçambique — confirme a taxa vigente no despacho.';
  }
  if (digits.startsWith('7213') || digits.startsWith('7214') || digits.startsWith('7210')) {
    return 'Atenção: Produtos de ferro/aço e chapas galvanizadas (SH 7210/7213/7214) podem ter sobretaxa de protecção — confirme no Boletim da República / JUE.';
  }
  if (digits.startsWith('3917')) {
    return 'Atenção: Tubos e acessórios de PVC/plástico (SH 3917) podem incorrer em sobretaxa — confirme a taxa aplicável no despacho.';
  }
  if (digits.startsWith('1101') || digits.startsWith('0207')) {
    return 'Atenção: Esta posição pautal pode estar sujeita a sobretaxa ou licença restritiva em Moçambique — confirme antes de fechar a proposta.';
  }
  return null;
};

interface ProductsViewProps {
  products: ProductItem[];
  suppliers: Supplier[];
  relations: ProductSupplierRelation[];
  categories: string[];
  defaultPorts: string[];
  onSaveProduct: (product: ProductItem) => void;
  onDeleteProduct: (productId: string) => void;
  onSaveRelation: (relation: ProductSupplierRelation) => void;
  onDeleteRelation: (relationId: string) => void;
  onSendToCalculator: (product: ProductItem, relation?: ProductSupplierRelation, variant?: ProductVariant) => void;
}

export const ProductsView: React.FC<ProductsViewProps> = ({
  products,
  suppliers,
  relations,
  categories,
  defaultPorts,
  onSaveProduct,
  onDeleteProduct,
  onSaveRelation,
  onDeleteRelation,
  onSendToCalculator
}) => {
  const { toastSuccess, toastError, toastWarning, confirm } = useUiFeedback();

  // Filters & Search
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('todas');
  const [selectedStatus, setSelectedStatus] = useState('todos');
  const [failedImages, setFailedImages] = useState<Record<string, string>>({});

  // Modal State: Full Product
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductItem | null>(null);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [productForm, setProductForm] = useState<Partial<ProductItem>>({
    namePt: '',
    nameEn: '',
    nameCn: '',
    category: categories[0] || 'Construção & Ferragens',
    description: '',
    material: '',
    dimensions: { lengthCm: 0, widthCm: 0, heightCm: 0, cbmUnit: 0 },
    weightKg: 0,
    hsCode: '',
    customsDutyRate: undefined,
    surtaxRate: 0,
    vatRate: 16,
    iceRate: 0,
    keywords: [],
    images: [],
    status: 'ativo',
    indicativePrice: 0,
    currency: 'USD',
    priceUnit: 'unidade',
    moq: 1,
    defaultSupplierId: '',
    variants: []
  });
  const [pautaFeedback, setPautaFeedback] = useState<string>('');
  const [isClassifyingHs, setIsClassifyingHs] = useState(false);
  const [aiHsResult, setAiHsResult] = useState<HsAiClassifyResult | null>(null);
  const [isTranslatingProduct, setIsTranslatingProduct] = useState(false);
  const [aiTranslation, setAiTranslation] = useState<TechnicalTranslationResult | null>(null);
  const [keywordInput, setKeywordInput] = useState('');
  const [imageUrlInput, setImageUrlInput] = useState('');

  // Modal State: Quick Price & MOQ Edit
  const [isQuickPriceModalOpen, setIsQuickPriceModalOpen] = useState(false);
  const [quickPriceProduct, setQuickPriceProduct] = useState<ProductItem | null>(null);
  const [quickPriceForm, setQuickPriceForm] = useState<{
    price: number | '';
    currency: CurrencyType;
    priceUnit: PriceUnit;
    moq: number | '';
    supplierId: string;
    leadTimeDays: number;
    incoterm: IncotermType;
    loadingPort: string;
    paymentTerms: string;
    contractUrl: string;
  }>({
    price: 0,
    currency: 'USD',
    priceUnit: 'unidade',
    moq: 1,
    supplierId: '',
    leadTimeDays: 15,
    incoterm: 'FOB',
    loadingPort: 'Guangzhou',
    paymentTerms: '',
    contractUrl: ''
  });

  // Modal State: Manage Suppliers of a Product
  const [selectedProductForSuppliers, setSelectedProductForSuppliers] = useState<ProductItem | null>(null);
  const [isRelationModalOpen, setIsRelationModalOpen] = useState(false);
  const [editingRelationId, setEditingRelationId] = useState<string | null>(null);

  const [relationForm, setRelationForm] = useState<Partial<ProductSupplierRelation>>({
    supplierId: '',
    supplierRef: '',
    indicativePrice: 0,
    currency: 'USD',
    priceUnit: 'unidade',
    moq: 1,
    monthlyCapacity: '',
    leadTimeDays: 15,
    incoterm: 'FOB',
    loadingPort: defaultPorts[0] || 'Guangzhou',
    customizationAvailable: true,
    sampleAvailable: true,
    sampleCost: 0,
    priceDate: new Date().toISOString().split('T')[0],
    infoSource: 'Catálogo do Fornecedor',
    notes: ''
  });

  // Filtered Products
  const filteredProducts = useMemo(() => {
    return products.filter(p => {
      const search = searchTerm.toLowerCase();
      const matchSearch = 
        p.id.toLowerCase().includes(search) ||
        p.namePt.toLowerCase().includes(search) ||
        p.nameEn.toLowerCase().includes(search) ||
        p.nameCn.toLowerCase().includes(search) ||
        p.category.toLowerCase().includes(search) ||
        p.material.toLowerCase().includes(search) ||
        p.hsCode.toLowerCase().includes(search) ||
        p.keywords.some(k => k.toLowerCase().includes(search)) ||
        (p.variants || []).some(
          v =>
            v.label.toLowerCase().includes(search) ||
            (v.size || '').toLowerCase().includes(search) ||
            (v.color || '').toLowerCase().includes(search) ||
            (v.spec || '').toLowerCase().includes(search) ||
            (v.sku || '').toLowerCase().includes(search)
        );

      const matchCategory = selectedCategory === 'todas' || p.category === selectedCategory;
      const matchStatus = selectedStatus === 'todos' || p.status === selectedStatus;

      return matchSearch && matchCategory && matchStatus;
    });
  }, [products, searchTerm, selectedCategory, selectedStatus]);

  // Open New Product Modal
  const handleOpenNewProduct = () => {
    const nextId = generateNextId('PROD', products);
    setEditingProduct(null);
    setProductForm({
      id: nextId,
      namePt: '',
      nameEn: '',
      nameCn: '',
      category: categories[0] || 'Construção & Ferragens',
      description: '',
      material: '',
      dimensions: { lengthCm: 0, widthCm: 0, heightCm: 0, cbmUnit: 0 },
      weightKg: 0,
      hsCode: '',
      customsDutyRate: undefined,
      surtaxRate: 0,
      vatRate: 16,
      iceRate: 0,
      keywords: [],
      images: [],
      status: 'ativo',
      createdAt: new Date().toISOString(),
      indicativePrice: 10,
      currency: 'USD',
      priceUnit: 'unidade',
      moq: 10,
      defaultSupplierId: suppliers[0]?.id || '',
      variants: []
    });
    setPautaFeedback('');
    setAiHsResult(null);
    setAiTranslation(null);
    setKeywordInput('');
    setImageUrlInput('');
    setIsProductModalOpen(true);
  };

  // Duplicate Existing Product into a New Product Draft
  const handleDuplicateProduct = (prod: ProductItem) => {
    const nextId = generateNextId('PROD', products);
    const cleanImages = (prod.images || []).filter(img => img && img.trim() !== '' && img !== '/IMG-20260215-WA0003.jpg');
    setEditingProduct(null);
    setProductForm({
      ...prod,
      id: nextId,
      namePt: `${prod.namePt} (Cópia)`,
      nameEn: prod.nameEn ? `${prod.nameEn} (Copy)` : '',
      images: cleanImages,
      variants: (prod.variants || []).map(v => ({ ...v })),
      createdAt: new Date().toISOString(),
    });
    setPautaFeedback('');
    setAiHsResult(null);
    setAiTranslation(null);
    setKeywordInput('');
    setImageUrlInput('');
    setIsProductModalOpen(true);
    toastSuccess(`Cópia de ${prod.id} preparada — ajuste os detalhes e guarde.`);
  };

  // Open Edit Product Modal
  const handleOpenEditProduct = (prod: ProductItem) => {
    setEditingProduct(prod);
    const matchedRelations = relations.filter(r => r.productId === prod.id);
    const bestRel = matchedRelations.length > 0 
      ? [...matchedRelations].sort((a, b) => a.indicativePrice - b.indicativePrice)[0] 
      : undefined;

    const cleanImages = (prod.images || []).filter(img => img && img.trim() !== '' && img !== '/IMG-20260215-WA0003.jpg');

    setProductForm({
      ...prod,
      customsDutyRate: prod.customsDutyRate,
      surtaxRate: prod.surtaxRate ?? 0,
      vatRate: prod.vatRate ?? 16,
      iceRate: prod.iceRate ?? 0,
      images: cleanImages,
      indicativePrice: prod.indicativePrice ?? bestRel?.indicativePrice ?? 10,
      currency: prod.currency ?? bestRel?.currency ?? 'USD',
      priceUnit: prod.priceUnit ?? bestRel?.priceUnit ?? 'unidade',
      moq: prod.moq ?? bestRel?.moq ?? 10,
      defaultSupplierId: prod.defaultSupplierId ?? bestRel?.supplierId ?? (suppliers[0]?.id || ''),
      variants: (prod.variants || []).map(v => ({ ...v })),
    });
    setPautaFeedback('');
    setAiHsResult(null);
    setAiTranslation(null);
    setKeywordInput('');
    setImageUrlInput('');
    setIsProductModalOpen(true);
  };

  // Lookup Mozambique Pauta Aduaneira rates from HS Code or Product Name
  const handleLookupPautaRates = () => {
    const query = (productForm.hsCode || '').trim() || (productForm.namePt || '').trim() || (productForm.category || '').trim();
    if (!query) {
      setPautaFeedback('Preencha o Código HS ou o Nome em Português para consultar a Pauta Aduaneira.');
      return;
    }
    const res = obterTaxasPauta(query);
    const detectedHs = !productForm.hsCode?.trim() && /^\d{4}/.test(res.codigo) ? res.codigo : productForm.hsCode || '';
    setProductForm(prev => ({
      ...prev,
      hsCode: detectedHs,
      customsDutyRate: res.direitosPerc,
      vatRate: res.ivaPerc,
      iceRate: res.icePerc,
    }));
    const surtaxNotice = getMozambiqueSurtaxNotice(detectedHs || res.codigo);
    setPautaFeedback(
      `${res.encontrado ? 'Pauta MZ' : 'Estimativa Pauta'} (${res.codigo}): DA ${res.direitosPerc}% · IVA ${res.ivaPerc}%${res.icePerc > 0 ? ` · ICE ${res.icePerc}%` : ''} — ${res.descricao}${surtaxNotice ? ` | ${surtaxNotice}` : ''}`
    );
  };

  // AI HS Classification verified against AT Mozambique Pauta
  const handleAiClassifyHs = async () => {
    if (!productForm.namePt?.trim() && !productForm.nameEn?.trim() && !productForm.nameCn?.trim() && !productForm.description?.trim()) {
      toastWarning('Preencha pelo menos o nome do produto (PT, EN ou Chinês) ou a descrição técnica.');
      return;
    }
    setIsClassifyingHs(true);
    try {
      const result = await classifyProductHsViaApi({
        namePt: productForm.namePt,
        nameEn: productForm.nameEn,
        nameCn: productForm.nameCn,
        category: productForm.category,
        material: productForm.material,
        description: productForm.description,
      });
      setAiHsResult(result);
      if (result.candidates.length === 0) {
        toastWarning('A IA não encontrou sugestões de código HS para os dados fornecidos.');
      } else {
        toastSuccess(`${result.candidates.length} sugestão(ões) de classificação SH prontas para revisão.`);
      }
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Erro ao classificar código HS com IA.');
    } finally {
      setIsClassifyingHs(false);
    }
  };

  const handleApplyAiHsCandidate = (cand: HsAiCandidate) => {
    const aiSurtax = cand.surtaxRate ?? 0;
    setProductForm(prev => ({
      ...prev,
      hsCode: cand.hsCode,
      customsDutyRate: cand.customsDutyRate,
      surtaxRate: aiSurtax,
      vatRate: cand.vatRate,
      iceRate: cand.iceRate,
    }));
    const surtaxNotice = getMozambiqueSurtaxNotice(cand.hsCode);
    setPautaFeedback(
      `${cand.verifiedInAtPauta ? 'Pauta AT Oficial' : 'Classificação IA'} (${cand.hsCode}): DA ${cand.customsDutyRate}%${aiSurtax > 0 ? ` · Sobretaxa ${aiSurtax}%` : ''} · IVA ${cand.vatRate}%${cand.iceRate > 0 ? ` · ICE ${cand.iceRate}%` : ''} — ${cand.officialDescription}${surtaxNotice ? ` | ${surtaxNotice}` : ''}`
    );
    toastSuccess(`Código HS ${cand.hsCode} e taxas aplicados ao produto.`);
  };

  // AI Technical Translator PT <-> EN / CN + Supplier RFQ Brief
  const handleAiTranslateProduct = async () => {
    if (!productForm.namePt?.trim() && !productForm.nameEn?.trim() && !productForm.nameCn?.trim() && !productForm.description?.trim()) {
      toastWarning('Preencha pelo menos um nome (PT, EN ou Chinês) ou descrição antes de traduzir.');
      return;
    }
    setIsTranslatingProduct(true);
    try {
      const result = await translateSourcingProductViaApi({
        namePt: productForm.namePt,
        nameEn: productForm.nameEn,
        nameCn: productForm.nameCn,
        category: productForm.category,
        material: productForm.material,
        description: productForm.description,
      });
      setAiTranslation(result);
      setProductForm(prev => ({
        ...prev,
        namePt: prev.namePt?.trim() ? prev.namePt : result.namePt,
        nameEn: result.nameEn || prev.nameEn,
        nameCn: result.nameCn || prev.nameCn,
        material: prev.material?.trim() ? prev.material : result.materialPt,
        description: prev.description?.trim() ? prev.description : result.descriptionPt,
      }));
      toastSuccess('Tradução técnica PT / EN / CN e briefing para fábrica gerados.');
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Erro ao traduzir especificações com IA.');
    } finally {
      setIsTranslatingProduct(false);
    }
  };

  const handleCopyText = async (text: string, label: string) => {
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text);
      toastSuccess(`${label} copiado!`);
    } catch {
      toastWarning('Não foi possível copiar automaticamente.');
    }
  };

  // Auto calculate CBM
  const handleDimensionChange = (field: 'lengthCm' | 'widthCm' | 'heightCm', val: number) => {
    const current = productForm.dimensions || { lengthCm: 0, widthCm: 0, heightCm: 0, cbmUnit: 0 };
    const updated = { ...current, [field]: val };
    const cbm = (updated.lengthCm * updated.widthCm * updated.heightCm) / 1000000;
    updated.cbmUnit = Number(cbm.toFixed(5));
    setProductForm({ ...productForm, dimensions: updated });
  };

  // Handle Photo Files Upload from Computer / Mobile
  const handlePhotoFilesUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setIsUploadingPhoto(true);

    try {
      const newImages: string[] = [];
      for (let i = 0; i < files.length; i++) {
        const compressedBase64 = await compressImageFile(files[i]);
        if (compressedBase64) {
          newImages.push(compressedBase64);
        }
      }

      if (newImages.length > 0) {
        setProductForm(prev => ({
          ...prev,
          images: [
            ...(prev.images || []).filter(img => img && img.trim() !== '' && img !== '/IMG-20260215-WA0003.jpg'),
            ...newImages
          ]
        }));
      }
    } catch (err) {
      console.error('Erro ao processar imagem:', err);
      toastError('Não foi possível carregar a imagem. Tente novamente com um ficheiro JPG ou PNG.');
    } finally {
      setIsUploadingPhoto(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  // Save Product Submit
  const handleSaveProductSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!productForm.namePt?.trim()) {
      toastWarning('Por favor preencha o nome do produto em português.');
      return;
    }

    const cleanImages = (productForm.images || []).filter(img => img && img.trim() !== '' && img !== '/IMG-20260215-WA0003.jpg');

    const saved: ProductItem = {
      id: productForm.id || generateNextId('PROD', products),
      namePt: productForm.namePt.trim(),
      nameEn: productForm.nameEn?.trim() || '',
      nameCn: productForm.nameCn?.trim() || '',
      category: productForm.category || categories[0] || 'Geral',
      description: productForm.description || '',
      material: productForm.material || '',
      dimensions: productForm.dimensions || { lengthCm: 0, widthCm: 0, heightCm: 0, cbmUnit: 0 },
      weightKg: Number(productForm.weightKg) || 0,
      hsCode: productForm.hsCode || '',
      customsDutyRate:
        productForm.customsDutyRate !== undefined && !isNaN(Number(productForm.customsDutyRate))
          ? Math.min(100, Math.max(0, Number(productForm.customsDutyRate)))
          : undefined,
      surtaxRate:
        productForm.surtaxRate !== undefined && !isNaN(Number(productForm.surtaxRate)) && Number(productForm.surtaxRate) > 0
          ? Math.min(100, Math.max(0, Number(productForm.surtaxRate)))
          : 0,
      vatRate:
        productForm.vatRate !== undefined && !isNaN(Number(productForm.vatRate))
          ? Math.min(100, Math.max(0, Number(productForm.vatRate)))
          : undefined,
      iceRate:
        productForm.iceRate !== undefined && !isNaN(Number(productForm.iceRate)) && Number(productForm.iceRate) > 0
          ? Math.min(100, Math.max(0, Number(productForm.iceRate)))
          : 0,
      keywords: productForm.keywords || [],
      // Pure product photos only - never company logo!
      images: cleanImages,
      status: (productForm.status as ProductStatus) || 'ativo',
      createdAt: productForm.createdAt || new Date().toISOString(),
      indicativePrice: productForm.indicativePrice !== undefined && !isNaN(Number(productForm.indicativePrice))
        ? Number(productForm.indicativePrice) 
        : undefined,
      currency: (productForm.currency as CurrencyType) || 'USD',
      priceUnit: (productForm.priceUnit as PriceUnit) || 'unidade',
      moq: productForm.moq !== undefined && !isNaN(Number(productForm.moq))
        ? Number(productForm.moq) 
        : 1,
      defaultSupplierId: productForm.defaultSupplierId || undefined,
      variants: (productForm.variants || []).map((v, idx) => ({
        ...v,
        id: v.id || `VAR-${String(idx + 1).padStart(2, '0')}`,
        label:
          (v.label || '').trim() ||
          [v.size?.trim(), v.color?.trim(), v.spec?.trim()].filter(Boolean).join(' · ') ||
          `Variante ${idx + 1}`,
        indicativePrice: Math.max(0, Number(v.indicativePrice) || 0),
        currency: v.currency || (productForm.currency as CurrencyType) || 'USD',
        moq: v.moq !== undefined ? Math.max(1, Number(v.moq) || 1) : undefined,
        weightKg: v.weightKg !== undefined ? Math.max(0, Number(v.weightKg) || 0) : undefined,
        cbmUnit: v.cbmUnit !== undefined ? Math.max(0, Number(v.cbmUnit) || 0) : undefined,
      })),
    };

    onSaveProduct(saved);

    // Keep relation synchronized if supplier is selected and price provided
    if (productForm.defaultSupplierId && saved.indicativePrice !== undefined) {
      const existingRel = relations.find(r => r.productId === saved.id && r.supplierId === productForm.defaultSupplierId);
      if (existingRel) {
        onSaveRelation({
          ...existingRel,
          indicativePrice: saved.indicativePrice,
          currency: saved.currency || 'USD',
          priceUnit: saved.priceUnit || 'unidade',
          moq: saved.moq || 1
        });
      } else {
        const nextRelId = generateNextId('REL', relations);
        onSaveRelation({
          id: nextRelId,
          productId: saved.id,
          supplierId: productForm.defaultSupplierId,
          supplierRef: '',
          indicativePrice: saved.indicativePrice,
          currency: saved.currency || 'USD',
          priceUnit: saved.priceUnit || 'unidade',
          moq: saved.moq || 1,
          monthlyCapacity: '',
          leadTimeDays: 15,
          incoterm: 'FOB',
          loadingPort: defaultPorts[0] || 'Guangzhou',
          customizationAvailable: true,
          sampleAvailable: true,
          sampleCost: 0,
          priceDate: new Date().toISOString().split('T')[0],
          infoSource: 'Cotação Direta do Catálogo',
          notes: ''
        });
      }
    }

    setIsProductModalOpen(false);
    toastSuccess(editingProduct ? `Produto ${saved.id} actualizado com sucesso.` : `Produto ${saved.id} registado no catálogo.`);
  };

  // Open Quick Price & MOQ Modal
  const handleOpenQuickPriceModal = (prod: ProductItem) => {
    const matchedRelations = relations.filter(r => r.productId === prod.id);
    const bestRel = matchedRelations.length > 0 
      ? [...matchedRelations].sort((a, b) => a.indicativePrice - b.indicativePrice)[0] 
      : undefined;

    setQuickPriceProduct(prod);
    setQuickPriceForm({
      price: prod.indicativePrice ?? bestRel?.indicativePrice ?? 10,
      currency: prod.currency ?? bestRel?.currency ?? 'USD',
      priceUnit: prod.priceUnit ?? bestRel?.priceUnit ?? 'unidade',
      moq: prod.moq ?? bestRel?.moq ?? 1,
      supplierId: prod.defaultSupplierId ?? bestRel?.supplierId ?? (suppliers[0]?.id || ''),
      leadTimeDays: bestRel?.leadTimeDays ?? 15,
      incoterm: bestRel?.incoterm ?? 'FOB',
      loadingPort: bestRel?.loadingPort ?? defaultPorts[0] ?? 'Guangzhou',
      paymentTerms: bestRel?.paymentTerms ?? '',
      contractUrl: bestRel?.contractUrl ?? ''
    });
    setIsQuickPriceModalOpen(true);
  };

  // Save Quick Price & MOQ Submit
  const handleSaveQuickPriceSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickPriceProduct) return;

    const priceNum = typeof quickPriceForm.price === 'number' ? quickPriceForm.price : parseFloat(quickPriceForm.price as string) || 0;
    const moqNum = typeof quickPriceForm.moq === 'number' ? quickPriceForm.moq : parseInt(quickPriceForm.moq as string, 10) || 1;

    // 1. Update Product
    const updatedProd: ProductItem = {
      ...quickPriceProduct,
      indicativePrice: priceNum,
      currency: quickPriceForm.currency,
      priceUnit: quickPriceForm.priceUnit,
      moq: moqNum,
      defaultSupplierId: quickPriceForm.supplierId || quickPriceProduct.defaultSupplierId
    };
    onSaveProduct(updatedProd);

    // 2. Update or create Supplier Relation
    if (quickPriceForm.supplierId) {
      const existingRel = relations.find(r => r.productId === quickPriceProduct.id && r.supplierId === quickPriceForm.supplierId);
      if (existingRel) {
        onSaveRelation({
          ...existingRel,
          indicativePrice: priceNum,
          currency: quickPriceForm.currency,
          priceUnit: quickPriceForm.priceUnit,
          moq: moqNum,
          leadTimeDays: quickPriceForm.leadTimeDays,
          incoterm: quickPriceForm.incoterm,
          loadingPort: quickPriceForm.loadingPort,
          paymentTerms: quickPriceForm.paymentTerms,
          contractUrl: quickPriceForm.contractUrl
        });
      } else {
        const nextRelId = generateNextId('REL', relations);
        onSaveRelation({
          id: nextRelId,
          productId: quickPriceProduct.id,
          supplierId: quickPriceForm.supplierId,
          supplierRef: '',
          indicativePrice: priceNum,
          currency: quickPriceForm.currency,
          priceUnit: quickPriceForm.priceUnit,
          moq: moqNum,
          monthlyCapacity: '',
          leadTimeDays: quickPriceForm.leadTimeDays,
          incoterm: quickPriceForm.incoterm,
          loadingPort: quickPriceForm.loadingPort,
          paymentTerms: quickPriceForm.paymentTerms,
          contractUrl: quickPriceForm.contractUrl,
          customizationAvailable: true,
          sampleAvailable: true,
          sampleCost: 0,
          priceDate: new Date().toISOString().split('T')[0],
          infoSource: 'Edição Rápida de Preço & MOQ',
          notes: ''
        });
      }
    }

    setIsQuickPriceModalOpen(false);
    setQuickPriceProduct(null);
    toastSuccess('Preço indicativo e MOQ actualizados.');
  };

  // Open Manage Suppliers Drawer for a Product
  const handleOpenManageSuppliers = (prod: ProductItem) => {
    setSelectedProductForSuppliers(prod);
    setEditingRelationId(null);
    setRelationForm({
      productId: prod.id,
      supplierId: suppliers[0]?.id || '',
      supplierRef: '',
      indicativePrice: prod.indicativePrice || 10,
      currency: prod.currency || 'USD',
      priceUnit: prod.priceUnit || 'unidade',
      moq: prod.moq || 10,
      monthlyCapacity: '',
      leadTimeDays: 15,
      incoterm: 'FOB',
      loadingPort: defaultPorts[0] || 'Guangzhou',
      customizationAvailable: true,
      sampleAvailable: true,
      sampleCost: 0,
      priceDate: new Date().toISOString().split('T')[0],
      infoSource: 'Catálogo / Cotação WeChat',
      notes: ''
    });
    setIsRelationModalOpen(true);
  };

  // Start editing an existing relation
  const handleStartEditRelation = (rel: ProductSupplierRelation) => {
    setEditingRelationId(rel.id);
    setRelationForm({
      ...rel
    });
  };

  // Cancel relation editing mode
  const handleCancelEditRelation = () => {
    setEditingRelationId(null);
    if (selectedProductForSuppliers) {
      setRelationForm({
        productId: selectedProductForSuppliers.id,
        supplierId: suppliers[0]?.id || '',
        supplierRef: '',
        indicativePrice: selectedProductForSuppliers.indicativePrice || 10,
        currency: selectedProductForSuppliers.currency || 'USD',
        priceUnit: selectedProductForSuppliers.priceUnit || 'unidade',
        moq: selectedProductForSuppliers.moq || 10,
        monthlyCapacity: '',
        leadTimeDays: 15,
        incoterm: 'FOB',
        loadingPort: defaultPorts[0] || 'Guangzhou',
        customizationAvailable: true,
        sampleAvailable: true,
        sampleCost: 0,
        priceDate: new Date().toISOString().split('T')[0],
        infoSource: 'Catálogo / Cotação WeChat',
        notes: ''
      });
    }
  };

  // Save Relation
  const handleSaveRelationSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProductForSuppliers || !relationForm.supplierId) {
      toastWarning('Seleccione um fornecedor.');
      return;
    }

    if (editingRelationId) {
      const updatedRel: ProductSupplierRelation = {
        id: editingRelationId,
        productId: selectedProductForSuppliers.id,
        supplierId: relationForm.supplierId,
        supplierRef: relationForm.supplierRef || '',
        indicativePrice: Number(relationForm.indicativePrice) || 0,
        currency: (relationForm.currency as CurrencyType) || 'USD',
        priceUnit: (relationForm.priceUnit as PriceUnit) || 'unidade',
        moq: Number(relationForm.moq) || 1,
        monthlyCapacity: relationForm.monthlyCapacity || '',
        leadTimeDays: Number(relationForm.leadTimeDays) || 15,
        incoterm: (relationForm.incoterm as IncotermType) || 'FOB',
        loadingPort: relationForm.loadingPort || 'Guangzhou',
        paymentTerms: relationForm.paymentTerms || '',
        contractUrl: relationForm.contractUrl || '',
        customizationAvailable: !!relationForm.customizationAvailable,
        sampleAvailable: !!relationForm.sampleAvailable,
        sampleCost: Number(relationForm.sampleCost) || 0,
        priceDate: relationForm.priceDate || new Date().toISOString().split('T')[0],
        infoSource: relationForm.infoSource || '',
        notes: relationForm.notes || ''
      };

      onSaveRelation(updatedRel);
      setEditingRelationId(null);

      // Also update product's default price and moq
      onSaveProduct({
        ...selectedProductForSuppliers,
        indicativePrice: updatedRel.indicativePrice,
        currency: updatedRel.currency,
        priceUnit: updatedRel.priceUnit,
        moq: updatedRel.moq,
        defaultSupplierId: updatedRel.supplierId
      });
      return;
    }

    const nextId = generateNextId('REL', relations);
    const newRel: ProductSupplierRelation = {
      id: nextId,
      productId: selectedProductForSuppliers.id,
      supplierId: relationForm.supplierId,
      supplierRef: relationForm.supplierRef || '',
      indicativePrice: Number(relationForm.indicativePrice) || 0,
      currency: (relationForm.currency as CurrencyType) || 'USD',
      priceUnit: (relationForm.priceUnit as PriceUnit) || 'unidade',
      moq: Number(relationForm.moq) || 1,
      monthlyCapacity: relationForm.monthlyCapacity || '',
      leadTimeDays: Number(relationForm.leadTimeDays) || 15,
      incoterm: (relationForm.incoterm as IncotermType) || 'FOB',
      loadingPort: relationForm.loadingPort || 'Guangzhou',
      paymentTerms: relationForm.paymentTerms || '',
      contractUrl: relationForm.contractUrl || '',
      customizationAvailable: !!relationForm.customizationAvailable,
      sampleAvailable: !!relationForm.sampleAvailable,
      sampleCost: Number(relationForm.sampleCost) || 0,
      priceDate: relationForm.priceDate || new Date().toISOString().split('T')[0],
      infoSource: relationForm.infoSource || '',
      notes: relationForm.notes || ''
    };

    onSaveRelation(newRel);

    // Also update product default price and moq
    onSaveProduct({
      ...selectedProductForSuppliers,
      indicativePrice: newRel.indicativePrice,
      currency: newRel.currency,
      priceUnit: newRel.priceUnit,
      moq: newRel.moq,
      defaultSupplierId: newRel.supplierId
    });
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-heading font-extrabold text-2xl text-slate-900 tracking-tight flex items-center gap-2">
            <Package className="text-emerald-600" size={26} />
            Produtos
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => {
              if (filteredProducts.length === 0) {
                toastWarning('Não existem produtos filtrados para exportar.');
                return;
              }
              exportToCsv(
                'primeway_produtos_sourcing.csv',
                [
                  'ID',
                  'Nome (PT)',
                  'Nome (EN)',
                  'Categoria',
                  'Código HS',
                  'Direitos Aduan. (%)',
                  'Sobretaxa (%)',
                  'IVA (%)',
                  'ICE (%)',
                  'Preço Indicativo',
                  'Moeda',
                  'Unidade',
                  'MOQ',
                  'Peso (kg)',
                  'CBM Unit. (m³)',
                  'Fornecedor Padrão',
                  'Variantes',
                  'Status',
                ],
                filteredProducts.map(prod => {
                  const linkedSup = suppliers.find(s => s.id === prod.defaultSupplierId);
                  const variantsSummary = (prod.variants || [])
                    .map(v => `${v.label} (${v.currency || prod.currency || 'USD'} ${v.indicativePrice.toFixed(2)})`)
                    .join(' | ');
                  return [
                    prod.id,
                    prod.namePt,
                    prod.nameEn,
                    prod.category,
                    prod.hsCode,
                    prod.customsDutyRate ?? '',
                    prod.surtaxRate ?? 0,
                    prod.vatRate ?? 16,
                    prod.iceRate ?? 0,
                    prod.indicativePrice ?? '',
                    prod.currency ?? 'USD',
                    prod.priceUnit ?? 'unidade',
                    prod.moq ?? 1,
                    prod.weightKg ?? 0,
                    prod.dimensions?.cbmUnit ?? 0,
                    linkedSup?.companyName || '',
                    variantsSummary,
                    prod.status,
                  ];
                })
              );
              toastSuccess(`Exportados ${filteredProducts.length} produto(s) para Excel (CSV).`);
            }}
            className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 hover:border-corp-blue hover:text-corp-blue text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
          >
            <Download size={14} /> Exportar Excel
          </button>

          <button
            onClick={handleOpenNewProduct}
            className="btn-modern-primary flex items-center gap-2 text-xs font-bold uppercase tracking-wider !py-2.5 px-4 cursor-pointer"
          >
            <Plus size={16} /> Registar Produto
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Search Box */}
          <div className="lg:col-span-2 relative">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="Pesquisar produto ou código HS"
              aria-label="Pesquisar produtos"
              className="w-full pl-10 pr-3.5 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-corp-blue transition-colors"
            />
          </div>

          {/* Category Filter */}
          <div>
            <select
              value={selectedCategory}
              onChange={e => setSelectedCategory(e.target.value)}
              aria-label="Categoria"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white text-slate-700 focus:outline-none focus:border-corp-blue"
            >
              <option value="todas">Todas as Categorias</option>
              {categories.map(c => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          {/* Status Filter */}
          <div>
            <select
              value={selectedStatus}
              onChange={e => setSelectedStatus(e.target.value)}
              aria-label="Estado do produto"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white text-slate-700 focus:outline-none focus:border-corp-blue"
            >
              <option value="todos">Estado (Todos)</option>
              <option value="ativo">Activo</option>
              <option value="em_desenvolvimento">Em Pesquisa / Desenvolvimento</option>
              <option value="descontinuado">Descontinuado</option>
            </select>
          </div>
        </div>

        <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
          <span>A exibir <strong>{filteredProducts.length}</strong> de {products.length} produtos registados</span>
          {(searchTerm || selectedCategory !== 'todas' || selectedStatus !== 'todos') && (
            <button
              onClick={() => {
                setSearchTerm('');
                setSelectedCategory('todas');
                setSelectedStatus('todos');
              }}
              className="text-corp-blue hover:underline font-semibold"
            >
              Limpar filtros
            </button>
          )}
        </div>
      </div>

      {/* Products Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {filteredProducts.length === 0 ? (
          <div className="col-span-full py-16 text-center bg-white rounded-2xl border border-slate-200 text-slate-400">
            Nenhum produto encontrado com os filtros seleccionados.
          </div>
        ) : (
          filteredProducts.map(product => {
            const productRelations = relations.filter(r => r.productId === product.id);
            const bestRelation = productRelations.length > 0 
              ? [...productRelations].sort((a, b) => a.indicativePrice - b.indicativePrice)[0]
              : null;

            const variants = product.variants || [];
            const variantPrices = variants.map(v => Number(v.indicativePrice) || 0).filter(p => p > 0);
            const minVariantPrice = variantPrices.length > 0 ? Math.min(...variantPrices) : 0;
            const maxVariantPrice = variantPrices.length > 0 ? Math.max(...variantPrices) : 0;
            const effectivePrice = product.indicativePrice ?? bestRelation?.indicativePrice ?? 0;
            const effectiveCurrency = product.currency ?? bestRelation?.currency ?? 'USD';
            const effectiveUnit = product.priceUnit ?? bestRelation?.priceUnit ?? 'unidade';
            const effectiveMoq = product.moq ?? bestRelation?.moq ?? 1;
            const linkedSupplier = suppliers.find(s => s.id === (product.defaultSupplierId || bestRelation?.supplierId));

            const hasValidImage = product.images && product.images.length > 0 && product.images[0] && product.images[0].trim() !== '' && product.images[0] !== '/IMG-20260215-WA0003.jpg' && failedImages[product.id] !== product.images[0];

              return (
              <div 
                key={product.id}
                data-sourcing-product-card={product.id}
                className="bg-white rounded-2xl border border-slate-200/80 shadow-sm hover:shadow-md transition-all flex flex-col justify-between overflow-hidden group"
              >
                <div>
                  {/* Top Image & Badge - No Logo Fallback */}
                  <div className={`relative ${hasValidImage ? 'h-44' : 'h-14'} bg-slate-100 overflow-hidden border-b border-slate-100 flex items-center justify-center`}>
                    {hasValidImage ? (
                      <img 
                        src={product.images[0]} 
                        alt={product.namePt}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        onError={() => setFailedImages(previous => ({ ...previous, [product.id]: product.images[0] }))}
                      />
                    ) : (
                      <div className="flex items-center justify-center gap-2 text-slate-400">
                        <Package size={16} aria-hidden="true" />
                        <span className="text-[11px] text-slate-500">Sem fotografia</span>
                      </div>
                    )}

                    <span className="absolute top-3 left-3 text-[10px] font-bold uppercase px-2 py-0.5 bg-slate-900/80 text-white backdrop-blur-sm rounded-md">
                      {product.status === 'ativo' ? 'Activo' : product.status}
                    </span>

                    <div className="absolute top-3 right-3 flex items-center gap-1 z-10">
                      <button
                        type="button"
                        onClick={() => handleDuplicateProduct(product)}
                        className="w-7 h-7 rounded-lg bg-white/95 text-slate-700 hover:text-corp-blue flex items-center justify-center backdrop-blur-sm shadow transition-colors cursor-pointer"
                        title="Duplicar Produto"
                      >
                        <Copy size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenEditProduct(product)}
                        className="w-7 h-7 rounded-lg bg-white/95 text-slate-700 hover:text-corp-blue flex items-center justify-center backdrop-blur-sm shadow transition-colors cursor-pointer"
                        title="Editar Produto Completo"
                      >
                        <Edit3 size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await confirm({
                            title: 'Eliminar Produto',
                            message: `Tem a certeza que deseja remover "${product.namePt}" (${product.id}) do catálogo de sourcing?`,
                            confirmLabel: 'Eliminar',
                            tone: 'danger',
                          });
                          if (ok) {
                            onDeleteProduct(product.id);
                            toastSuccess(`Produto ${product.id} removido do catálogo.`);
                          }
                        }}
                        className="w-7 h-7 rounded-lg bg-white/95 text-slate-700 hover:text-red-600 flex items-center justify-center backdrop-blur-sm shadow transition-colors cursor-pointer"
                        title="Remover"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>

                  {/* Body Content */}
                  <div className="p-5 space-y-3">
                    <div>
                      <h3 className="font-bold text-sm text-slate-900 line-clamp-2 leading-snug" title={product.namePt}>
                        {product.namePt}
                      </h3>
                      {variants.length > 0 && (
                        <p className="text-[11px] text-slate-500 mt-1 truncate">
                          <span className="font-semibold text-[#b94f22]">{variants.length} variante{variants.length > 1 ? 's' : ''}</span>
                          <span aria-hidden="true"> · </span>
                          <span>
                            {variants
                              .slice(0, 3)
                              .map(v => v.size || v.label)
                              .join(', ')}
                            {variants.length > 3 ? ` +${variants.length - 3}` : ''}
                          </span>
                        </p>
                      )}
                    </div>

                    {/* Preço, MOQ e fornecedor essenciais */}
                    <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3 text-xs space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block">
                            {variants.length > 0 && minVariantPrice > 0 ? 'Faixa de Preço (FOB):' : 'Preço Indicativo (FOB):'}
                          </span>
                          {variants.length > 0 && minVariantPrice > 0 ? (
                            <div className="flex items-baseline gap-1 mt-0.5 flex-wrap">
                              <span className="text-base font-black text-emerald-700 font-mono tabular-nums">
                                {effectiveCurrency} {minVariantPrice.toFixed(2)}
                                {maxVariantPrice > minVariantPrice ? ` – ${maxVariantPrice.toFixed(2)}` : ''}
                              </span>
                              <span className="text-[11px] text-slate-500">
                                /{effectiveUnit}
                              </span>
                            </div>
                          ) : effectivePrice > 0 ? (
                            <div className="flex items-baseline gap-1 mt-0.5">
                              <span className="text-base font-black text-emerald-700 font-mono tabular-nums">
                                {effectiveCurrency} {effectivePrice.toFixed(2)}
                              </span>
                              <span className="text-[11px] text-slate-500">
                                /{effectiveUnit}
                              </span>
                            </div>
                          ) : (
                            <span className="text-xs font-semibold text-amber-600 block mt-0.5">
                              Não definido
                            </span>
                          )}
                        </div>

                        <div className="text-right">
                          <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block">
                            Mínimo (MOQ):
                          </span>
                          <span className="text-xs font-bold text-slate-800 font-mono tabular-nums block mt-0.5">
                            {effectiveMoq} {effectiveUnit}
                          </span>
                        </div>
                      </div>

                      <div className="text-[10px] text-slate-500 truncate border-t border-slate-200/60 pt-1.5 flex items-center gap-1">
                        <Building2 size={11} className="text-corp-blue shrink-0" />
                        <span className="truncate">Fornecedor: <strong>{linkedSupplier?.companyName || 'Por definir'}</strong></span>
                      </div>

                      {(product.customsDutyRate !== undefined || product.vatRate !== undefined || (product.surtaxRate ?? 0) > 0) && (() => {
                        const da = product.customsDutyRate ?? 0;
                        const surtax = product.surtaxRate ?? 0;
                        const ice = product.iceRate ?? 0;
                        const iva = product.vatRate ?? 16;
                        const effRate = ((1 + (da + surtax) / 100) * (1 + ice / 100) * (1 + iva / 100) - 1) * 100;
                        return (
                          <div className="text-[10px] text-slate-600 border-t border-slate-200/60 pt-1.5 flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1 font-medium truncate">
                              <Landmark size={11} className="text-corp-orange shrink-0" />
                              <span className="truncate">
                                DA <strong className="font-mono text-slate-800">{da}%</strong>
                                {surtax > 0 && <> · Sobret. <strong className="font-mono text-slate-800">{surtax}%</strong></>}
                                {ice > 0 && <> · ICE <strong className="font-mono text-slate-800">{ice}%</strong></>}
                                {' '}· IVA <strong className="font-mono text-slate-800">{iva}%</strong>
                              </span>
                            </span>
                            <span className="font-mono font-bold text-corp-orange shrink-0">
                              Efet. {effRate.toFixed(1)}%
                            </span>
                          </div>
                        );
                      })()}

                      <div className="pt-1 flex items-center justify-between border-t border-slate-200/60 gap-2">
                        <button
                          type="button"
                          onClick={() => handleOpenQuickPriceModal(product)}
                          className="text-[11px] font-bold text-corp-blue hover:text-corp-orange flex items-center gap-1 cursor-pointer py-1 px-2.5 rounded-lg bg-white border border-slate-200 hover:border-corp-blue transition-colors shadow-2xs"
                          title="Clique para editar o preço e a quantidade mínima deste produto"
                        >
                          <DollarSign size={12} className="text-emerald-600" />
                          <span>Editar preço/MOQ</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleOpenManageSuppliers(product)}
                          className="text-[11px] font-medium text-slate-600 hover:text-slate-900 flex items-center gap-1 cursor-pointer py-1 px-2 rounded-lg hover:bg-slate-200/70 transition-colors"
                          title="Ver ou adicionar fornecedores para este produto"
                        >
                          <Link2 size={11} />
                          <span>{productRelations.length} Fornecedor(es)</span>
                        </button>
                      </div>
                    </div>

                    {variants.length > 0 && (
                      <details className="text-xs border-t border-slate-100 pt-2">
                        <summary className="cursor-pointer font-semibold text-[#16263c] hover:text-[#b94f22] transition-colors">
                          Variantes disponíveis ({variants.length})
                        </summary>
                        <div className="mt-2 divide-y divide-slate-100 border border-slate-200/80 rounded-lg overflow-hidden">
                          {variants.map(v => (
                            <div
                              key={v.id}
                              className="px-2.5 py-2 bg-white hover:bg-slate-50 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-800 truncate" title={v.label}>
                                  {v.label}
                                </div>
                                <div className="text-[10px] text-slate-500 font-mono tabular-nums">
                                  {v.currency || effectiveCurrency} {v.indicativePrice.toFixed(2)}
                                  {v.moq ? ` · MOQ ${v.moq}` : ''}
                                  {v.weightKg ? ` · ${v.weightKg}kg` : ''}
                                  {v.cbmUnit ? ` · ${v.cbmUnit}m³` : ''}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => onSendToCalculator(product, bestRelation || undefined, v)}
                                className="px-2 py-1 rounded-md bg-slate-100 hover:bg-[#16263c] text-slate-700 hover:text-white text-[10px] font-semibold transition-colors shrink-0 cursor-pointer whitespace-nowrap"
                                title={`Simular ${product.namePt} — ${v.label}`}
                              >
                                Simular
                              </button>
                            </div>
                          ))}
                        </div>
                      </details>
                    )}

                    <details className="text-xs text-slate-500">
                      <summary className="cursor-pointer font-semibold text-slate-700">Detalhes do produto</summary>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 pt-2 leading-relaxed">
                        <span>ID interno: <strong className="font-mono text-slate-700">{product.id}</strong></span>
                        <span>Categoria: {product.category}</span>
                        <span>HS: <strong className="font-mono text-slate-700">{product.hsCode || 'N/D'}</strong></span>
                        <span>Direitos Aduan.: <strong className="font-mono text-slate-700">{product.customsDutyRate !== undefined ? `${product.customsDutyRate}%` : 'N/D'}</strong></span>
                        {product.surtaxRate !== undefined && product.surtaxRate > 0 && (
                          <span>Sobretaxa: <strong className="font-mono text-slate-700">{product.surtaxRate}%</strong></span>
                        )}
                        <span>IVA: <strong className="font-mono text-slate-700">{product.vatRate !== undefined ? `${product.vatRate}%` : '16% (Padrão)'}</strong></span>
                        {product.iceRate !== undefined && product.iceRate > 0 && (
                          <span>ICE: <strong className="font-mono text-slate-700">{product.iceRate}%</strong></span>
                        )}
                        <span>Peso: {product.weightKg ? `${product.weightKg} kg` : 'N/D'}</span>
                        <span>CBM: {product.dimensions.cbmUnit ? `${product.dimensions.cbmUnit} m³` : 'N/D'}</span>
                        {product.nameEn && <span>Nome EN: {product.nameEn}</span>}
                        {product.nameCn && <span>Nome CN: {product.nameCn}</span>}
                        {product.material && <span>Material: {product.material}</span>}
                      </div>
                    </details>
                  </div>
                </div>

                {/* Footer Actions: Enviar para Calculadora */}
                <div className="p-4 pt-0">
                  <button
                    onClick={() => onSendToCalculator(product, bestRelation || undefined)}
                    className="w-full flex items-center justify-center gap-2 bg-gradient-to-r from-corp-blue to-blue-900 hover:from-corp-orange hover:to-corp-orange-dark text-white py-2.5 px-4 rounded-xl text-xs font-bold uppercase tracking-wider transition-all duration-300 shadow-md cursor-pointer"
                    title="Preenche a calculadora aduaneira com dimensões, peso e preço"
                  >
                    <Send size={13} />
                    Simular
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Modal: Registar / Editar Produto */}
      {isProductModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm overflow-y-auto">
          <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-4xl w-full shadow-2xl relative my-8 max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => setIsProductModalOpen(false)}
              className="absolute top-5 right-5 text-slate-400 hover:text-slate-700 bg-slate-100 hover:bg-slate-200 w-8 h-8 rounded-full flex items-center justify-center transition-colors"
            >
              <X size={18} />
            </button>

            <div className="flex items-center gap-3 mb-6">
              <div className="w-12 h-12 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-md">
                <Package size={24} />
              </div>
              <div>
                <h3 className="font-heading font-bold text-xl text-slate-900 uppercase tracking-tight">
                  {editingProduct ? `Editar Produto (${productForm.id})` : 'Novo Produto no Catálogo'}
                </h3>
                <p className="text-xs text-slate-500">
                  Registe o produto em 3 línguas com dimensões para apuramento automático de CBM e frete marítimo.
                </p>
              </div>
            </div>

            <form onSubmit={handleSaveProductSubmit} className="space-y-6">
              {/* Identificação do Produto */}
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-corp-blue">
                    1. Identificação &amp; Nomes (PT / EN / CN)
                  </h4>
                  <button
                    type="button"
                    onClick={() => void handleAiTranslateProduct()}
                    disabled={isTranslatingProduct}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-[#16263c] text-[#16263c] text-[11px] font-semibold transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                    title="Traduz e padroniza automaticamente PT, EN, Chinês (1688) e gera briefing para fábricas"
                  >
                    {isTranslatingProduct ? (
                      <Loader2 size={13} className="animate-spin text-[#3e83b8]" />
                    ) : (
                      <Languages size={13} className="text-[#3e83b8]" />
                    )}
                    {isTranslatingProduct ? 'A traduzir...' : 'Traduzir PT / EN / CN (IA)'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Código Único</label>
                    <input
                      type="text"
                      disabled
                      value={productForm.id}
                      className="w-full px-3 py-2 rounded-xl bg-slate-100 border border-slate-200 text-xs font-mono font-bold text-slate-600"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Nome em Português *
                    </label>
                    <input
                      type="text"
                      required
                      value={productForm.namePt}
                      onChange={e => setProductForm({ ...productForm, namePt: e.target.value })}
                      placeholder="Ex: Painel Solar Monocristalino 550W Tier 1"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-corp-blue"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Nome em Inglês (Para cotações com fornecedores)
                    </label>
                    <input
                      type="text"
                      value={productForm.nameEn}
                      onChange={e => setProductForm({ ...productForm, nameEn: e.target.value })}
                      placeholder="Ex: 550W Monocrystalline Solar Panel"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-corp-blue"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Nome em Chinês (Buscas no 1688 / Taobao)
                    </label>
                    <input
                      type="text"
                      value={productForm.nameCn}
                      onChange={e => setProductForm({ ...productForm, nameCn: e.target.value })}
                      placeholder="Ex: 550W单晶太阳能板"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-corp-blue font-serif"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Categoria *</label>
                    <select
                      value={productForm.category}
                      onChange={e => setProductForm({ ...productForm, category: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-corp-blue bg-white"
                    >
                      {categories.map(c => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <PautaHsAutocomplete
                      value={productForm.hsCode || ''}
                      productNameHint={productForm.namePt}
                      onChangeCode={code => setProductForm(prev => ({ ...prev, hsCode: code }))}
                      onSelectTariff={item => {
                        setProductForm(prev => ({
                          ...prev,
                          hsCode: item.codigoFormatado,
                          customsDutyRate: item.direitosPerc,
                          vatRate: item.ivaPerc,
                          iceRate: item.icePerc,
                        }));
                        const surtaxNotice = getMozambiqueSurtaxNotice(item.codigoFormatado);
                        setPautaFeedback(
                          `Pauta ${item.fonte === 'at_oficial' ? 'AT Oficial' : 'MZ'} (${item.codigoFormatado}): DA ${item.direitosPerc}% · IVA ${item.ivaPerc}%${item.icePerc > 0 ? ` · ICE ${item.icePerc}%` : ''} — ${item.descricao}${surtaxNotice ? ` | ${surtaxNotice}` : ''}`
                        );
                        toastSuccess(`Taxas aplicadas da Pauta (${item.codigoFormatado}): DA ${item.direitosPerc}% · IVA ${item.ivaPerc}%`);
                      }}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Material Predominante</label>
                    <input
                      type="text"
                      value={productForm.material}
                      onChange={e => setProductForm({ ...productForm, material: e.target.value })}
                      placeholder="Ex: Alumínio, Silício, Cerâmica..."
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-corp-blue"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Descrição Técnica Detalhada</label>
                  <textarea
                    rows={2}
                    value={productForm.description}
                    onChange={e => setProductForm({ ...productForm, description: e.target.value })}
                    placeholder="Especificações de voltagem, normas de teste, espessura, acabamento..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-corp-blue"
                  />
                </div>

                {/* AI Technical Translation & Supplier RFQ Brief Panel */}
                {aiTranslation && (
                  <div className="bg-slate-50/80 border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#16263c]">
                        Tradução Técnica &amp; Briefing para Fábricas (WeChat / 1688 / Alibaba)
                      </span>
                      <button
                        type="button"
                        onClick={() => setAiTranslation(null)}
                        aria-label="Fechar painel de tradução"
                        className="text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                      >
                        <X size={13} />
                      </button>
                    </div>
                    <div className="p-4 space-y-3 text-xs">
                      {aiTranslation.descriptionPt && aiTranslation.descriptionPt !== productForm.description && (
                        <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-200">
                          <div className="flex-1 min-w-[200px]">
                            <span className="block text-[11px] font-semibold text-slate-500 mb-0.5">
                              Descrição Técnica Sugerida (PT)
                            </span>
                            <p className="text-slate-700 leading-relaxed">{aiTranslation.descriptionPt}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setProductForm(prev => ({
                                ...prev,
                                namePt: aiTranslation.namePt || prev.namePt,
                                description: aiTranslation.descriptionPt,
                              }));
                              toastSuccess('Descrição técnica em Português aplicada.');
                            }}
                            className="px-2.5 py-1.5 rounded-md bg-white border border-slate-200 hover:border-[#16263c] text-[11px] font-semibold text-[#16263c] cursor-pointer whitespace-nowrap shrink-0"
                          >
                            Aplicar descrição PT
                          </button>
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {aiTranslation.supplierBriefEn && (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-semibold text-slate-500">
                                Pedido de Cotação (Inglês)
                              </span>
                              <button
                                type="button"
                                onClick={() => void handleCopyText(aiTranslation.supplierBriefEn, 'Briefing em Inglês')}
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#3e83b8] hover:text-[#16263c] cursor-pointer"
                              >
                                <Copy size={11} /> Copiar EN
                              </button>
                            </div>
                            <p className="text-[11px] text-slate-700 bg-white border border-slate-200 rounded-lg p-2.5 leading-relaxed">
                              {aiTranslation.supplierBriefEn}
                            </p>
                          </div>
                        )}
                        {aiTranslation.supplierBriefCn && (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-semibold text-slate-500">
                                Pedido de Cotação (Chinês Simplificado)
                              </span>
                              <button
                                type="button"
                                onClick={() => void handleCopyText(aiTranslation.supplierBriefCn, 'Briefing em Chinês')}
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#3e83b8] hover:text-[#16263c] cursor-pointer"
                              >
                                <Copy size={11} /> Copiar CN
                              </button>
                            </div>
                            <p className="text-[11px] text-slate-700 bg-white border border-slate-200 rounded-lg p-2.5 leading-relaxed font-serif">
                              {aiTranslation.supplierBriefCn}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Enquadramento Fiscal & Aduaneiro (Moçambique) */}
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                {/* Institutional Header Bar */}
                <div className="px-5 py-3.5 bg-slate-50/90 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-bold text-[#16263c] leading-tight">
                      Enquadramento Fiscal e Aduaneiro
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Pauta Aduaneira de Moçambique (AT) · Cálculo em cascata sobre o valor CIF
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleLookupPautaRates}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-200 text-[#16263c] hover:border-slate-300 hover:bg-slate-50 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      title="Consulta directa na base local da Pauta Aduaneira pelo Código HS ou Nome"
                    >
                      <Search size={13} />
                      Consultar Pauta AT
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleAiClassifyHs()}
                      disabled={isClassifyingHs}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#16263c] text-white hover:bg-[#233856] text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                      title="Analisa a descrição técnica (PT, EN ou Chinês) com IA e valida o código SH na Pauta Oficial AT"
                    >
                      {isClassifyingHs ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <Scale size={13} />
                      )}
                      {isClassifyingHs ? 'A classificar...' : 'Classificar HS (IA)'}
                    </button>
                  </div>
                </div>

                {/* AI HS Classification Suggestions Strip */}
                {aiHsResult && (
                  <div className="border-b border-slate-200 bg-slate-50/40">
                    <div className="px-5 py-2.5 border-b border-slate-200/80 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[#16263c]">
                        Classificação Pautal Sugerida (validada na Pauta Oficial AT)
                      </span>
                      <button
                        type="button"
                        onClick={() => setAiHsResult(null)}
                        aria-label="Fechar sugestões de HS"
                        className="text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                      >
                        <X size={13} />
                      </button>
                    </div>

                    <div className="divide-y divide-slate-200/80">
                      {aiHsResult.candidates.map((cand) => (
                        <div
                          key={cand.hsCode}
                          className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-white transition-colors"
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-mono tabular-nums font-bold text-[#16263c]">
                                {cand.hsCode}
                              </span>
                              <span className="text-slate-300" aria-hidden="true">·</span>
                              <span className={`text-[11px] font-semibold ${cand.verifiedInAtPauta ? 'text-emerald-700' : 'text-slate-500'}`}>
                                {cand.verifiedInAtPauta ? 'Verificado na Pauta AT' : 'Estimativa SH'}
                              </span>
                              <span className="text-slate-300" aria-hidden="true">·</span>
                              <span className="text-[11px] text-slate-500">
                                Confiança {cand.confidence}
                              </span>
                            </div>
                            <p className="text-xs text-slate-800 font-medium leading-snug">
                              {cand.officialDescription}
                            </p>
                            {cand.justification && (
                              <p className="text-[11px] text-slate-500 leading-snug">
                                {cand.justification}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                            <div className="text-right font-mono tabular-nums text-[11px] text-slate-600">
                              <div>
                                DA <strong className="text-[#16263c]">{cand.customsDutyRate}%</strong>
                                {(cand.surtaxRate ?? 0) > 0 && <> · Sobret. <strong className="text-[#16263c]">{cand.surtaxRate}%</strong></>}
                                {cand.iceRate > 0 && <> · ICE <strong className="text-[#16263c]">{cand.iceRate}%</strong></>}
                                {' '}· IVA <strong className="text-[#16263c]">{cand.vatRate}%</strong>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleApplyAiHsCandidate(cand)}
                              className="px-3 py-1.5 rounded-lg bg-[#16263c] hover:bg-[#b94f22] text-white text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                            >
                              Aplicar
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    {aiHsResult.customsNotes && (
                      <div className="px-5 py-2.5 bg-slate-100/70 border-t border-slate-200 text-[11px] text-slate-600 leading-snug">
                        <strong className="text-slate-800">Nota aduaneira MZ:</strong> {aiHsResult.customsNotes}
                      </div>
                    )}
                  </div>
                )}

                {/* Matched Tariff Feedback Strip */}
                {pautaFeedback && (
                  <div className="px-5 py-2.5 bg-slate-50/50 border-b border-slate-200 flex items-center justify-between gap-3 text-xs text-slate-600">
                    <span className="leading-snug">{pautaFeedback}</span>
                    <button
                      type="button"
                      onClick={() => setPautaFeedback('')}
                      aria-label="Fechar aviso da pauta"
                      className="text-slate-400 hover:text-slate-700 p-1 rounded transition-colors cursor-pointer shrink-0"
                    >
                      <X size={13} />
                    </button>
                  </div>
                )}

                {/* Aligned 4-Column Tax Rate Matrix (DA, Sobretaxa, ICE, IVA) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 lg:divide-x divide-slate-200">
                  {/* Direitos Aduaneiros (%) */}
                  <div className="p-4 flex flex-col justify-between gap-2.5 sm:border-r lg:border-r-0 sm:border-b lg:border-b-0 border-slate-200">
                    <div className="flex items-baseline justify-between gap-2">
                      <label className="text-xs font-semibold text-slate-700 whitespace-nowrap">
                        Direitos Aduaneiros
                      </label>
                      <span className="text-[11px] font-mono text-slate-400">DA</span>
                    </div>

                    <div className="relative">
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max="100"
                        value={productForm.customsDutyRate ?? ''}
                        onChange={e =>
                          setProductForm({
                            ...productForm,
                            customsDutyRate:
                              e.target.value === ''
                                ? undefined
                                : Math.min(100, Math.max(0, parseFloat(e.target.value) || 0)),
                          })
                        }
                        placeholder="0.0"
                        className="w-full h-10 pl-3 pr-8 rounded-lg border border-slate-200 text-sm font-mono tabular-nums font-semibold text-[#16263c] bg-white focus:outline-none focus:border-[#16263c] focus:ring-2 focus:ring-[#16263c]/10 transition-all"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-mono font-semibold text-slate-400 pointer-events-none">
                        %
                      </span>
                    </div>

                    <div className="grid grid-cols-4 gap-0.5 p-0.5 bg-slate-100 rounded-lg">
                      {[0, 5, 7.5, 20].map(rate => {
                        const active = productForm.customsDutyRate === rate;
                        return (
                          <button
                            key={rate}
                            type="button"
                            onClick={() => setProductForm({ ...productForm, customsDutyRate: rate })}
                            className={`py-1 rounded-md text-[11px] font-mono tabular-nums transition-all cursor-pointer whitespace-nowrap ${
                              active
                                ? 'bg-white text-[#16263c] font-bold shadow-2xs'
                                : 'text-slate-500 hover:text-slate-800 font-medium'
                            }`}
                          >
                            {rate}%
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Sobretaxa (%) opcional */}
                  <div className="p-4 flex flex-col justify-between gap-2.5 sm:border-b lg:border-b-0 border-slate-200">
                    <div className="flex items-baseline justify-between gap-2">
                      <label
                        className="text-xs font-semibold text-slate-700 whitespace-nowrap"
                        title="Sobretaxa de importação em Moçambique (ex.: açúcar, cimento, varão de aço, tubos PVC). Incide sobre o CIF e integra a base de cálculo do IVA."
                      >
                        Sobretaxa
                      </label>
                      <span className="text-[11px] text-slate-400">Opcional</span>
                    </div>

                    <div className="relative">
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max="100"
                        value={productForm.surtaxRate ?? ''}
                        onChange={e =>
                          setProductForm({
                            ...productForm,
                            surtaxRate:
                              e.target.value === ''
                                ? 0
                                : Math.min(100, Math.max(0, parseFloat(e.target.value) || 0)),
                          })
                        }
                        placeholder="0.0"
                        className="w-full h-10 pl-3 pr-8 rounded-lg border border-slate-200 text-sm font-mono tabular-nums font-semibold text-[#16263c] bg-white focus:outline-none focus:border-[#16263c] focus:ring-2 focus:ring-[#16263c]/10 transition-all"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-mono font-semibold text-slate-400 pointer-events-none">
                        %
                      </span>
                    </div>

                    <div className="grid grid-cols-4 gap-0.5 p-0.5 bg-slate-100 rounded-lg">
                      {[
                        { val: 0, label: '0%' },
                        { val: 10, label: '10%' },
                        { val: 15, label: '15%' },
                        { val: 20, label: '20%' },
                      ].map(preset => {
                        const active = (productForm.surtaxRate ?? 0) === preset.val;
                        return (
                          <button
                            key={preset.val}
                            type="button"
                            onClick={() => setProductForm({ ...productForm, surtaxRate: preset.val })}
                            className={`py-1 rounded-md text-[11px] font-mono tabular-nums transition-all cursor-pointer whitespace-nowrap ${
                              active
                                ? 'bg-white text-[#16263c] font-bold shadow-2xs'
                                : 'text-slate-500 hover:text-slate-800 font-medium'
                            }`}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* ICE (%) opcional */}
                  <div className="p-4 flex flex-col justify-between gap-2.5 sm:border-r lg:border-r-0 border-slate-200">
                    <div className="flex items-baseline justify-between gap-2">
                      <label
                        className="text-xs font-semibold text-slate-700 whitespace-nowrap"
                        title="Imposto sobre Consumos Específicos (aplicável apenas a bens especiais como bebidas, tabaco ou certos veículos)"
                      >
                        ICE
                      </label>
                      <span className="text-[11px] text-slate-400">Opcional</span>
                    </div>

                    <div className="relative">
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max="100"
                        value={productForm.iceRate ?? ''}
                        onChange={e =>
                          setProductForm({
                            ...productForm,
                            iceRate:
                              e.target.value === ''
                                ? 0
                                : Math.min(100, Math.max(0, parseFloat(e.target.value) || 0)),
                          })
                        }
                        placeholder="0.0"
                        className="w-full h-10 pl-3 pr-8 rounded-lg border border-slate-200 text-sm font-mono tabular-nums font-semibold text-[#16263c] bg-white focus:outline-none focus:border-[#16263c] focus:ring-2 focus:ring-[#16263c]/10 transition-all"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-mono font-semibold text-slate-400 pointer-events-none">
                        %
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-0.5 p-0.5 bg-slate-100 rounded-lg">
                      {[
                        { val: 0, label: '0% N/A' },
                        { val: 15, label: '15%' },
                        { val: 20, label: '20%' },
                      ].map(preset => {
                        const active = (productForm.iceRate ?? 0) === preset.val;
                        return (
                          <button
                            key={preset.val}
                            type="button"
                            onClick={() => setProductForm({ ...productForm, iceRate: preset.val })}
                            className={`py-1 rounded-md text-[11px] font-mono tabular-nums transition-all cursor-pointer whitespace-nowrap ${
                              active
                                ? 'bg-white text-[#16263c] font-bold shadow-2xs'
                                : 'text-slate-500 hover:text-slate-800 font-medium'
                            }`}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* IVA (%) */}
                  <div className="p-4 flex flex-col justify-between gap-2.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <label className="text-xs font-semibold text-slate-700 whitespace-nowrap">
                        IVA
                      </label>
                      <span className="text-[11px] text-slate-400">Taxa MZ</span>
                    </div>

                    <div className="relative">
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max="100"
                        value={productForm.vatRate ?? ''}
                        onChange={e =>
                          setProductForm({
                            ...productForm,
                            vatRate:
                              e.target.value === ''
                                ? undefined
                                : Math.min(100, Math.max(0, parseFloat(e.target.value) || 0)),
                          })
                        }
                        placeholder="16.0"
                        className="w-full h-10 pl-3 pr-8 rounded-lg border border-slate-200 text-sm font-mono tabular-nums font-semibold text-[#16263c] bg-white focus:outline-none focus:border-[#16263c] focus:ring-2 focus:ring-[#16263c]/10 transition-all"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-mono font-semibold text-slate-400 pointer-events-none">
                        %
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-0.5 p-0.5 bg-slate-100 rounded-lg">
                      {[
                        { val: 16, label: '16% Padrão' },
                        { val: 0, label: '0% Isento' },
                      ].map(preset => {
                        const active = productForm.vatRate === preset.val;
                        return (
                          <button
                            key={preset.val}
                            type="button"
                            onClick={() => setProductForm({ ...productForm, vatRate: preset.val })}
                            className={`py-1 rounded-md text-[11px] font-mono tabular-nums transition-all cursor-pointer whitespace-nowrap ${
                              active
                                ? 'bg-white text-[#16263c] font-bold shadow-2xs'
                                : 'text-slate-500 hover:text-slate-800 font-medium'
                            }`}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Executive Cascade Summary Footer */}
                {(() => {
                  const da = Number(productForm.customsDutyRate) || 0;
                  const surtax = Number(productForm.surtaxRate) || 0;
                  const iva = productForm.vatRate !== undefined ? Number(productForm.vatRate) || 0 : 0;
                  const ice = Number(productForm.iceRate) || 0;
                  const effectiveRate = ((1 + (da + surtax) / 100) * (1 + ice / 100) * (1 + iva / 100) - 1) * 100;
                  const unitPrice = Number(productForm.indicativePrice) || 0;
                  const estUnitTax = unitPrice * (effectiveRate / 100);
                  return (
                    <div className="px-5 py-3.5 bg-slate-50/90 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                        <span className="font-medium text-slate-700">Incidência em cascata</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">DA {da}%</span>
                        {surtax > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums text-[#b94f22] font-semibold">Sobretaxa {surtax}%</span>
                          </>
                        )}
                        {ice > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">ICE {ice}%</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">IVA {iva}%</span>
                      </div>

                      <div className="flex items-center gap-5">
                        <div className="text-right">
                          <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            Carga Efectiva s/ CIF
                          </span>
                          <span className="font-mono tabular-nums text-base font-bold text-[#16263c]">
                            {effectiveRate.toFixed(2)}%
                          </span>
                        </div>
                        {unitPrice > 0 && (
                          <div className="pl-5 border-l border-slate-200 text-right">
                            <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                              Estimativa / {productForm.priceUnit || 'un'}
                            </span>
                            <span className="font-mono tabular-nums text-sm font-bold text-[#b94f22]">
                              {productForm.currency || 'USD'} {estUnitTax.toFixed(2)}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Dimensões e CBM */}
              <div className="space-y-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-corp-blue border-b border-slate-100 pb-1.5 flex items-center gap-2">
                  <Maximize2 size={14} /> 2. Dimensões Físicas & Cálculo Automático de CBM
                </h4>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Comprimento (cm)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={productForm.dimensions?.lengthCm || ''}
                      onChange={e => handleDimensionChange('lengthCm', parseFloat(e.target.value) || 0)}
                      placeholder="0"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Largura (cm)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={productForm.dimensions?.widthCm || ''}
                      onChange={e => handleDimensionChange('widthCm', parseFloat(e.target.value) || 0)}
                      placeholder="0"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Altura (cm)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={productForm.dimensions?.heightCm || ''}
                      onChange={e => handleDimensionChange('heightCm', parseFloat(e.target.value) || 0)}
                      placeholder="0"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Peso Unitário (kg)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={productForm.weightKg || ''}
                      onChange={e => setProductForm({ ...productForm, weightKg: parseFloat(e.target.value) || 0 })}
                      placeholder="0.00"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono"
                    />
                  </div>
                </div>

                <div className="p-3 bg-blue-50/70 border border-blue-100 rounded-xl flex items-center justify-between text-xs">
                  <span className="text-slate-700">Volume CBM calculado por unidade:</span>
                  <span className="font-mono font-extrabold text-corp-blue text-sm">
                    {productForm.dimensions?.cbmUnit || 0} m³
                  </span>
                </div>
              </div>

              {/* 3. Preço Indicativo, Moeda & MOQ (Mínimo de Compra) */}
              <div className="space-y-3 p-4 bg-emerald-50/50 rounded-2xl border border-emerald-100">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-900 flex items-center gap-1.5">
                    <DollarSign size={14} className="text-emerald-700" />
                    3. Preço Indicativo & MOQ (Mínimo de Compra)
                  </h4>
                  <span className="text-[10px] text-emerald-800 bg-emerald-100/80 px-2 py-0.5 rounded font-semibold">
                    Editável Diretamente
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Preço Unitário (FOB) *
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-2 text-xs font-bold text-slate-400">$</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={productForm.indicativePrice ?? ''}
                        onChange={e => setProductForm({ 
                          ...productForm, 
                          indicativePrice: e.target.value === '' ? undefined : parseFloat(e.target.value) || 0 
                        })}
                        placeholder="10.50"
                        className="w-full pl-7 pr-3 py-2 rounded-xl border border-slate-200 text-xs font-mono font-bold text-emerald-800 bg-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Moeda</label>
                    <select
                      value={productForm.currency || 'USD'}
                      onChange={e => setProductForm({ ...productForm, currency: e.target.value as CurrencyType })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white font-semibold"
                    >
                      <option value="USD">USD ($)</option>
                      <option value="CNY">CNY (¥)</option>
                      <option value="MZN">MZN (MT)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Unidade</label>
                    <select
                      value={productForm.priceUnit || 'unidade'}
                      onChange={e => setProductForm({ ...productForm, priceUnit: e.target.value as PriceUnit })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white font-medium"
                    >
                      <option value="unidade">Unidade (pcs)</option>
                      <option value="rolo">Rolo (roll)</option>
                      <option value="caixa">Caixa (box)</option>
                      <option value="metro">Metro (m)</option>
                      <option value="m2">Metro² (m²)</option>
                      <option value="kg">Quilograma (kg)</option>
                      <option value="set">Conjunto (set)</option>
                      <option value="par">Par (pair)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      MOQ (Qtd. Mínima) *
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={productForm.moq ?? ''}
                      onChange={e => setProductForm({ 
                        ...productForm, 
                        moq: e.target.value === '' ? undefined : parseInt(e.target.value, 10) || 1 
                      })}
                      placeholder="10"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono font-bold text-slate-800 bg-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Fornecedor Principal Vinculado (Opcional)
                  </label>
                  <select
                    value={productForm.defaultSupplierId || ''}
                    onChange={e => setProductForm({ ...productForm, defaultSupplierId: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white"
                  >
                    <option value="">Sem fornecedor pré-vinculado</option>
                    {suppliers.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.id} - {s.companyName} ({s.city})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* 3.5. Variantes do Produto (Tamanhos, Cores & Especificações) */}
              <ProductVariantsEditor
                variants={productForm.variants || []}
                baseCurrency={(productForm.currency as CurrencyType) || 'USD'}
                basePrice={Number(productForm.indicativePrice) || 0}
                baseMoq={Number(productForm.moq) || 1}
                baseWeightKg={Number(productForm.weightKg) || 0}
                baseCbmUnit={Number(productForm.dimensions?.cbmUnit) || 0}
                basePriceUnit={(productForm.priceUnit as PriceUnit) || 'unidade'}
                onChange={nextVariants => setProductForm(prev => ({ ...prev, variants: nextVariants }))}
              />

              {/* 4. Fotografias do Produto (Upload do Dispositivo & URLs) */}
              <div className="space-y-3 p-4 bg-slate-50/80 rounded-2xl border border-slate-200">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                      <ImageIcon size={14} className="text-corp-blue" />
                      4. Fotografias do Produto
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      Carregue fotos reais do produto do seu computador ou telemóvel (nunca mostrará o logótipo).
                    </p>
                  </div>
                  {productForm.images && productForm.images.length > 0 && (
                    <span className="text-[10px] font-bold text-corp-blue bg-blue-50 px-2 py-0.5 rounded-full border border-blue-100">
                      {productForm.images.length} foto(s)
                    </span>
                  )}
                </div>

                {/* Input de Arquivo Oculto */}
                <input
                  type="file"
                  ref={fileInputRef}
                  accept="image/png, image/jpeg, image/webp, image/jpg"
                  multiple
                  onChange={handlePhotoFilesUpload}
                  className="hidden"
                />

                {/* Dropzone & Upload Button */}
                <div 
                  onClick={() => fileInputRef.current?.click()}
                  className="border-2 border-dashed border-slate-300 hover:border-corp-blue bg-white hover:bg-blue-50/30 p-5 rounded-2xl text-center cursor-pointer transition-all flex flex-col items-center justify-center gap-2 group"
                >
                  <div className="w-10 h-10 rounded-xl bg-blue-50 group-hover:bg-blue-100 text-corp-blue flex items-center justify-center transition-colors">
                    <Upload size={20} />
                  </div>
                  <div>
                    <span className="text-xs font-bold text-slate-800 group-hover:text-corp-blue">
                      {isUploadingPhoto ? 'A carregar e a processar fotos...' : 'Clique para carregar fotos do dispositivo'}
                    </span>
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      Formatos suportados: JPG, PNG, WEBP (Comprimido automaticamente para rapidez)
                    </p>
                  </div>
                </div>

                {/* Galeria de Fotos Carregadas */}
                {productForm.images && productForm.images.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                      Fotos Atuais do Produto:
                    </span>
                    <div className="flex flex-wrap gap-3">
                      {productForm.images.map((img, idx) => (
                        <div 
                          key={idx} 
                          className="relative w-20 h-20 rounded-xl overflow-hidden border-2 border-slate-200 bg-white shadow-xs group"
                        >
                          <img 
                            src={img} 
                            alt={`Foto ${idx + 1}`} 
                            className="w-full h-full object-cover" 
                          />
                          {idx === 0 && (
                            <span className="absolute bottom-0 inset-x-0 bg-corp-blue/90 text-white text-[9px] font-bold text-center py-0.5">
                              Principal
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setProductForm({
                                ...productForm,
                                images: productForm.images?.filter((_, i) => i !== idx)
                              });
                            }}
                            className="absolute top-1 right-1 bg-red-600 hover:bg-red-700 text-white rounded-full w-5 h-5 flex items-center justify-center text-xs shadow transition-colors cursor-pointer"
                            title="Remover fotografia"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Adicionar Foto por URL Web (Alternativa) */}
                <div className="pt-2 border-t border-slate-200/60">
                  <span className="block text-[11px] font-medium text-slate-500 mb-1">
                    Ou colar endereço web (URL) da imagem:
                  </span>
                  <div className="flex gap-2">
                    <input
                      type="url"
                      value={imageUrlInput}
                      onChange={e => setImageUrlInput(e.target.value)}
                      placeholder="https://exemplo.com/foto-do-produto.jpg"
                      className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (imageUrlInput.trim()) {
                          setProductForm({
                            ...productForm,
                            images: [...(productForm.images || []).filter(img => img && img.trim() !== '' && img !== '/IMG-20260215-WA0003.jpg'), imageUrlInput.trim()]
                          });
                          setImageUrlInput('');
                        }
                      }}
                      className="px-3 py-2 bg-slate-200 hover:bg-slate-300 rounded-xl text-xs font-bold text-slate-700 transition-colors cursor-pointer"
                    >
                      Adicionar Link
                    </button>
                  </div>
                </div>
              </div>

              {/* Submit Buttons */}
              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsProductModalOpen(false)}
                  className="px-5 py-2.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 font-semibold text-xs"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="btn-modern-primary !py-2.5 px-6 text-xs font-bold uppercase tracking-wider cursor-pointer"
                >
                  {editingProduct ? 'Actualizar Produto' : 'Guardar Produto'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Drawer / Modal: Gerir Vínculos Fornecedor-Produto (N para N) */}
      {isRelationModalOpen && selectedProductForSuppliers && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm overflow-y-auto">
          <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-3xl w-full shadow-2xl relative my-8 max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => setIsRelationModalOpen(false)}
              className="absolute top-5 right-5 text-slate-400 hover:text-slate-700 bg-slate-100 hover:bg-slate-200 w-8 h-8 rounded-full flex items-center justify-center transition-colors"
            >
              <X size={18} />
            </button>

            <div className="flex items-center gap-3 mb-6">
              <div className="w-12 h-12 rounded-2xl bg-corp-blue text-white flex items-center justify-center shadow-md">
                <Link2 size={24} />
              </div>
              <div>
                <h3 className="font-heading font-bold text-xl text-slate-900 uppercase tracking-tight">
                  Fornecedores Vinculados ao Produto
                </h3>
                <p className="text-xs text-slate-500">
                  {selectedProductForSuppliers.id} - {selectedProductForSuppliers.namePt}
                </p>
              </div>
            </div>

            {/* List of currently linked suppliers */}
            <div className="space-y-4 mb-8">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Fornecedores Atuais com Preço & Condições
              </h4>

              {relations.filter(r => r.productId === selectedProductForSuppliers.id).length === 0 ? (
                <p className="text-xs text-slate-400 italic py-2">
                  Ainda não há nenhum fornecedor chinês vinculado a este produto. Preencha o formulário abaixo para registar a cotação inicial.
                </p>
              ) : (
                <div className="space-y-3">
                  {relations
                    .filter(r => r.productId === selectedProductForSuppliers.id)
                    .map(rel => {
                      const supp = suppliers.find(s => s.id === rel.supplierId);
                      return (
                        <div key={rel.id} className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 text-xs space-y-2">
                          <div className="flex items-start justify-between">
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-bold text-[11px] bg-blue-100 text-corp-blue px-1.5 py-0.2 rounded">
                                  {supp?.id || rel.supplierId}
                                </span>
                                <strong className="text-slate-900 text-sm">
                                  {supp?.companyName || 'Fornecedor Desconhecido'}
                                </strong>
                              </div>
                              <div className="text-[11px] text-slate-500 font-serif">{supp?.chineseName}</div>
                            </div>

                            <div className="flex items-center gap-2">
                              <button
                                onClick={() => handleStartEditRelation(rel)}
                                className="px-2.5 py-1 bg-amber-500 hover:bg-amber-600 text-white rounded-lg text-[11px] font-bold transition-colors flex items-center gap-1 cursor-pointer"
                                title="Editar preço, MOQ e termos desta cotação"
                              >
                                <Edit3 size={11} /> Editar Cotação
                              </button>
                              <button
                                onClick={() => {
                                  onSendToCalculator(selectedProductForSuppliers, rel);
                                  setIsRelationModalOpen(false);
                                }}
                                className="px-2.5 py-1 bg-corp-blue text-white rounded-lg text-[11px] font-bold hover:bg-corp-orange transition-colors flex items-center gap-1 cursor-pointer"
                                title="Enviar esta cotação para a calculadora"
                              >
                                <Send size={11} /> Usar na Calculadora
                              </button>
                              <button
                                onClick={() => onDeleteRelation(rel.id)}
                                className="p-1 text-slate-400 hover:text-red-600 transition-colors"
                                title="Remover Vínculo"
                              >
                                <Trash2 size={15} />
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-[11px]">
                            <div className="bg-white p-2 rounded-lg border border-slate-100">
                              <span className="text-slate-400 block">Preço Indicativo</span>
                              <strong className="text-emerald-700 text-sm font-extrabold">
                                {rel.currency} ${rel.indicativePrice.toFixed(2)}
                              </strong>
                              <span className="text-[10px] text-slate-500"> /{rel.priceUnit}</span>
                            </div>

                            <div className="bg-white p-2 rounded-lg border border-slate-100">
                              <span className="text-slate-400 block">MOQ Mínimo</span>
                              <strong className="text-slate-800">{rel.moq} {rel.priceUnit}(s)</strong>
                            </div>

                            <div className="bg-white p-2 rounded-lg border border-slate-100">
                              <span className="text-slate-400 block">Incoterm & Porto</span>
                              <strong className="text-slate-800">{rel.incoterm} - {rel.loadingPort}</strong>
                            </div>

                            <div className="bg-white p-2 rounded-lg border border-slate-100">
                              <span className="text-slate-400 block">Prazo Produção</span>
                              <strong className="text-slate-800">{rel.leadTimeDays} dias</strong>
                            </div>
                          </div>

                          {rel.notes && (
                            <p className="text-[11px] text-slate-500 italic pt-1">
                              Obs: {rel.notes}
                            </p>
                          )}
                        </div>
                      );
                    })}
                </div>
              )}
            </div>

            {/* Form to link or edit a supplier relation */}
            <form onSubmit={handleSaveRelationSubmit} className="space-y-4 pt-4 border-t border-slate-200">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-corp-blue flex items-center gap-1.5">
                  {editingRelationId ? (
                    <>
                      <Edit3 size={14} className="text-amber-600" />
                      Editar Cotação do Fornecedor ({relationForm.supplierId})
                    </>
                  ) : (
                    <>
                      <Plus size={14} />
                      + Associar Mais um Fornecedor a este Produto
                    </>
                  )}
                </h4>
                {editingRelationId && (
                  <button
                    type="button"
                    onClick={handleCancelEditRelation}
                    className="text-xs font-bold text-slate-500 hover:text-slate-800 underline cursor-pointer"
                  >
                    Cancelar Edição
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Seleccionar Fornecedor Chinês *
                  </label>
                  <select
                    required
                    value={relationForm.supplierId}
                    onChange={e => setRelationForm({ ...relationForm, supplierId: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white focus:outline-none focus:border-corp-blue"
                  >
                    <option value="">Seleccione...</option>
                    {suppliers.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.id} - {s.companyName} ({s.city})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Ref. do Fornecedor / Link 1688</label>
                  <input
                    type="text"
                    value={relationForm.supplierRef}
                    onChange={e => setRelationForm({ ...relationForm, supplierRef: e.target.value })}
                    placeholder="Ex: SPP-550M ou link"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Preço Indicativo *</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={relationForm.indicativePrice || ''}
                    onChange={e => setRelationForm({ ...relationForm, indicativePrice: parseFloat(e.target.value) || 0 })}
                    placeholder="0.00"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono font-bold text-emerald-700"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Moeda</label>
                  <select
                    value={relationForm.currency}
                    onChange={e => setRelationForm({ ...relationForm, currency: e.target.value as CurrencyType })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white font-bold"
                  >
                    <option value="USD">USD ($)</option>
                    <option value="CNY">CNY (¥)</option>
                    <option value="MZN">MZN (MT)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Unidade</label>
                  <select
                    value={relationForm.priceUnit}
                    onChange={e => setRelationForm({ ...relationForm, priceUnit: e.target.value as PriceUnit })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white"
                  >
                    <option value="unidade">Unidade (pcs)</option>
                    <option value="rolo">Rolo (roll)</option>
                    <option value="caixa">Caixa (box)</option>
                    <option value="metro">Metro (m)</option>
                    <option value="m2">Metro² (m²)</option>
                    <option value="kg">Quilograma (kg)</option>
                    <option value="set">Conjunto (set)</option>
                    <option value="par">Par (pair)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">MOQ (Mínimo)</label>
                  <input
                    type="number"
                    value={relationForm.moq || ''}
                    onChange={e => setRelationForm({ ...relationForm, moq: parseInt(e.target.value, 10) || 1 })}
                    placeholder="1"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Incoterm</label>
                  <select
                    value={relationForm.incoterm}
                    onChange={e => setRelationForm({ ...relationForm, incoterm: e.target.value as IncotermType })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white font-semibold"
                  >
                    <option value="FOB">FOB (Free on Board)</option>
                    <option value="EXW">EXW (Fábrica)</option>
                    <option value="CIF">CIF (Maputo/Beira)</option>
                    <option value="DDP">DDP (Com impostos)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Porto de Embarque</label>
                  <select
                    value={relationForm.loadingPort}
                    onChange={e => setRelationForm({ ...relationForm, loadingPort: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white"
                  >
                    {defaultPorts.map(p => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Prazo Produção (Dias)</label>
                  <input
                    type="number"
                    value={relationForm.leadTimeDays || ''}
                    onChange={e => setRelationForm({ ...relationForm, leadTimeDays: parseInt(e.target.value, 10) || 1 })}
                    placeholder="15"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Data da Cotação</label>
                  <input
                    type="date"
                    value={relationForm.priceDate}
                    onChange={e => setRelationForm({ ...relationForm, priceDate: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Condições de Pagamento</label>
                  <input
                    type="text"
                    value={relationForm.paymentTerms || ''}
                    onChange={e => setRelationForm({ ...relationForm, paymentTerms: e.target.value })}
                    placeholder="Ex: 30% T/T Adiantado"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Contrato / Proforma (URL)</label>
                  <input
                    type="url"
                    value={relationForm.contractUrl || ''}
                    onChange={e => setRelationForm({ ...relationForm, contractUrl: e.target.value })}
                    placeholder="Link do Anexo"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Condições & Observações Comerciais</label>
                <input
                  type="text"
                  value={relationForm.notes}
                  onChange={e => setRelationForm({ ...relationForm, notes: e.target.value })}
                  placeholder="Ex: Embalagem reforçada, 30% sinal, amostra rápida..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                {editingRelationId && (
                  <button
                    type="button"
                    onClick={handleCancelEditRelation}
                    className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                  >
                    Cancelar
                  </button>
                )}
                <button
                  type="submit"
                  className="btn-modern-primary !py-2 px-5 text-xs font-bold uppercase tracking-wider cursor-pointer"
                >
                  {editingRelationId ? 'Actualizar Cotação' : 'Guardar Associação'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Quick Edit Price & MOQ */}
      {isQuickPriceModalOpen && quickPriceProduct && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-100 space-y-5 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-start justify-between">
              <div>
                <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded-md">
                  {quickPriceProduct.id} • {quickPriceProduct.category}
                </span>
                <h3 className="font-heading font-bold text-lg text-slate-900 mt-1 leading-snug">
                  Editar Preço & MOQ
                </h3>
                <p className="text-xs text-slate-500 line-clamp-1">
                  {quickPriceProduct.namePt}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsQuickPriceModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-900 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveQuickPriceSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Preço Indicativo (FOB) *
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-2.5 text-xs font-bold text-slate-400">$</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={quickPriceForm.price}
                      onChange={e => setQuickPriceForm({ ...quickPriceForm, price: e.target.value === '' ? '' : parseFloat(e.target.value) || 0 })}
                      placeholder="0.00"
                      className="w-full pl-7 pr-3 py-2 rounded-xl border border-slate-200 text-sm font-mono font-bold text-emerald-800 bg-white focus:outline-none focus:border-emerald-600"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Moeda</label>
                  <select
                    value={quickPriceForm.currency}
                    onChange={e => setQuickPriceForm({ ...quickPriceForm, currency: e.target.value as CurrencyType })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white font-semibold"
                  >
                    <option value="USD">USD ($)</option>
                    <option value="CNY">CNY (¥)</option>
                    <option value="MZN">MZN (MT)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    MOQ (Qtd. Mínima) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={quickPriceForm.moq}
                    onChange={e => setQuickPriceForm({ ...quickPriceForm, moq: e.target.value === '' ? '' : parseInt(e.target.value, 10) || 1 })}
                    placeholder="1"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono font-bold text-slate-800 bg-white focus:outline-none focus:border-corp-blue"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Unidade</label>
                  <select
                    value={quickPriceForm.priceUnit}
                    onChange={e => setQuickPriceForm({ ...quickPriceForm, priceUnit: e.target.value as PriceUnit })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white font-medium"
                  >
                    <option value="unidade">Unidade (pcs)</option>
                    <option value="rolo">Rolo (roll)</option>
                    <option value="caixa">Caixa (box)</option>
                    <option value="metro">Metro (m)</option>
                    <option value="m2">Metro² (m²)</option>
                    <option value="kg">Quilograma (kg)</option>
                    <option value="set">Conjunto (set)</option>
                    <option value="par">Par (pair)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Fornecedor Vinculado
                </label>
                <select
                  value={quickPriceForm.supplierId}
                  onChange={e => setQuickPriceForm({ ...quickPriceForm, supplierId: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white"
                >
                  <option value="">Sem fornecedor pré-vinculado</option>
                  {suppliers.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.id} - {s.companyName} ({s.city})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Prazo de Produção (Dias)</label>
                  <input
                    type="number"
                    value={quickPriceForm.leadTimeDays || ''}
                    onChange={e => setQuickPriceForm({ ...quickPriceForm, leadTimeDays: parseInt(e.target.value, 10) || 15 })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Incoterm</label>
                  <select
                    value={quickPriceForm.incoterm}
                    onChange={e => setQuickPriceForm({ ...quickPriceForm, incoterm: e.target.value as IncotermType })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white font-semibold"
                  >
                    <option value="FOB">FOB</option>
                    <option value="EXW">EXW</option>
                    <option value="CIF">CIF</option>
                    <option value="DDP">DDP</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Porto Exportação</label>
                  <select
                    value={quickPriceForm.loadingPort}
                    onChange={e => setQuickPriceForm({ ...quickPriceForm, loadingPort: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white"
                  >
                    {defaultPorts.map(p => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Pagamento / Termos</label>
                  <input
                    type="text"
                    value={quickPriceForm.paymentTerms}
                    onChange={e => setQuickPriceForm({ ...quickPriceForm, paymentTerms: e.target.value })}
                    placeholder="Ex: 30% Adiantado"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">URL do Contrato / Anexo</label>
                <input
                  type="url"
                  value={quickPriceForm.contractUrl}
                  onChange={e => setQuickPriceForm({ ...quickPriceForm, contractUrl: e.target.value })}
                  placeholder="Link para o documento"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsQuickPriceModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 font-semibold text-xs cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="btn-modern-primary !py-2 px-5 text-xs font-bold uppercase tracking-wider cursor-pointer"
                >
                  Guardar Preço & MOQ
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

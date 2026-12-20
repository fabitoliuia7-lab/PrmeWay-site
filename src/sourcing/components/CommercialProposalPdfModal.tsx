import React, { useRef, useState } from 'react';
import { X, Printer, Download, FileText, Loader2, Package, Ship, ShieldCheck } from 'lucide-react';
import { toJpeg } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { logoBase64 } from '../../logoBase64';
import { useUiFeedback } from '../../components/UiFeedbackContext';
import type { CommercialProposal, CommercialProposalStatus } from '../types';
import { calculateProposalTotals, PROPOSAL_STATUS_META } from '../utils/proposalCalc';

interface CommercialProposalPdfModalProps {
  isOpen: boolean;
  proposal: CommercialProposal | null;
  onClose: () => void;
  onStatusChange?: (status: CommercialProposalStatus) => void;
}

const fmtUSD = (val: number) =>
  `USD $${(Number(val) || 0).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const fmtMZN = (val: number) =>
  `${(Number(val) || 0).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} MZN`;

const fmtDate = (iso?: string) => {
  if (!iso) return '—';
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('pt-PT');
};

export const CommercialProposalPdfModal: React.FC<CommercialProposalPdfModalProps> = ({
  isOpen,
  proposal,
  onClose,
  onStatusChange,
}) => {
  const sheetRef = useRef<HTMLDivElement>(null);
  const [downloading, setDownloading] = useState(false);
  const { toastSuccess, toastError } = useUiFeedback();

  if (!isOpen || !proposal) return null;

  const totals = calculateProposalTotals({
    items: proposal.items.map(it => ({
      id: it.id,
      productId: it.productId,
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
    })),
    freightUSD: proposal.freightUSD,
    insuranceUSD: proposal.insuranceUSD,
    serviceFeeUSD: proposal.serviceFeeUSD,
    localClearanceUSD: proposal.localClearanceUSD,
    exchangeRateUsdMzn: proposal.exchangeRateUsdMzn,
    includeCustomsTaxes: proposal.includeCustomsTaxes,
  });

  const statusMeta = PROPOSAL_STATUS_META[proposal.status] || PROPOSAL_STATUS_META.rascunho;

  const handleDownloadPdf = async () => {
    const node = sheetRef.current;
    if (!node) return;
    setDownloading(true);
    try {
      const captureOptions = {
        quality: 0.96,
        pixelRatio: 2,
        backgroundColor: '#ffffff',
        skipFonts: true,
        fontEmbedCSS: '',
        cacheBust: true,
        imagePlaceholder:
          'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      };

      let dataUrl: string;
      try {
        dataUrl = await toJpeg(node, captureOptions);
      } catch {
        dataUrl = await toJpeg(node, { ...captureOptions, pixelRatio: 1 });
      }

      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Falha ao renderizar imagem da proposta.'));
        img.src = dataUrl;
      });

      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4',
      });

      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const margin = 8;
      const contentWidth = pageWidth - margin * 2;
      const printableHeight = pageHeight - margin * 2;
      const imgHeightMm = (img.height * contentWidth) / img.width;

      let heightLeft = imgHeightMm;
      let positionY = margin;

      pdf.addImage(dataUrl, 'JPEG', margin, positionY, contentWidth, imgHeightMm, undefined, 'FAST');
      heightLeft -= printableHeight;

      while (heightLeft > 1) {
        positionY = margin - (imgHeightMm - heightLeft);
        pdf.addPage();
        pdf.addImage(dataUrl, 'JPEG', margin, positionY, contentWidth, imgHeightMm, undefined, 'FAST');
        heightLeft -= printableHeight;
      }

      const safeFileNum = (proposal.proposalNumber || proposal.id || 'proposta').replace(/[^a-zA-Z0-9_-]/g, '_');
      pdf.save(`${safeFileNum}.pdf`);
      toastSuccess(`PDF ${safeFileNum}.pdf transferido com sucesso.`);
    } catch (err) {
      console.error('Erro ao gerar PDF da proposta:', err);
      toastError('Não foi possível gerar o PDF automaticamente. Utilize o botão Imprimir.');
    } finally {
      setDownloading(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/75 backdrop-blur-sm overflow-y-auto print:static print:bg-white print:p-0">
      <div className="bg-slate-100 rounded-2xl max-w-5xl w-full shadow-2xl relative my-4 max-h-[94vh] flex flex-col overflow-hidden print:bg-white print:rounded-none print:shadow-none print:max-w-none print:max-h-none print:my-0">
        {/* Top Action Bar (Hidden on print) */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-[#16263c] text-white border-b border-slate-700 shrink-0 print:hidden">
          <div className="flex items-center gap-3 min-w-0">
            <FileText size={18} className="text-[#e07a4d] shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-mono font-bold text-slate-200 truncate">
                {proposal.proposalNumber}
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                {proposal.title}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onStatusChange && (
              <select
                value={proposal.status}
                onChange={e => onStatusChange(e.target.value as CommercialProposalStatus)}
                className="px-2.5 py-1.5 rounded-lg bg-white/10 border border-white/20 text-white text-xs font-semibold focus:outline-none cursor-pointer"
                aria-label="Estado da Proposta"
              >
                <option value="rascunho" className="text-slate-900">Rascunho</option>
                <option value="enviada" className="text-slate-900">Enviada</option>
                <option value="aprovada" className="text-slate-900">Aprovada</option>
                <option value="recusada" className="text-slate-900">Recusada</option>
                <option value="expirada" className="text-slate-900">Expirada</option>
              </select>
            )}

            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={downloading}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#b94f22] hover:bg-[#a0431c] disabled:opacity-60 text-white text-xs font-bold transition-colors shadow-sm cursor-pointer"
            >
              {downloading ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
              <span>{downloading ? 'A gerar PDF...' : 'Transferir PDF (A4)'}</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              <Printer size={14} />
              <span>Imprimir</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 flex items-center justify-center transition-colors cursor-pointer"
              aria-label="Fechar pré-visualização"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Scrollable A4 Preview Canvas */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-8 print:p-0 print:overflow-visible">
          <div
            ref={sheetRef}
            className="bg-white mx-auto max-w-[820px] shadow-lg border border-slate-200 p-7 sm:p-10 text-slate-800 font-sans space-y-6 print:shadow-none print:border-0 print:max-w-none print:p-4"
          >
            {/* Header */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b-2 border-[#16263c] pb-5">
              <div className="flex items-center gap-3.5">
                <img
                  src={logoBase64}
                  alt="PrimeWay Logistics"
                  className="w-16 h-16 rounded-xl object-contain border border-slate-200 bg-white p-1"
                />
                <div>
                  <h1 className="font-heading font-black text-2xl tracking-tight text-[#16263c] leading-none">
                    PRIMEWAY LOGISTICS
                  </h1>
                  <p className="text-[11px] font-bold text-[#b94f22] uppercase tracking-wider mt-1">
                    Sourcing Internacional &amp; Logística China ➔ Moçambique
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Maputo, Moçambique • Escritório de Compras em Guangzhou, China
                  </p>
                </div>
              </div>

              <div className="text-left sm:text-right space-y-1 shrink-0">
                <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-400">
                  Proposta Comercial
                </div>
                <div className="text-base font-mono font-black text-[#16263c]">
                  {proposal.proposalNumber}
                </div>
                <div className="text-[11px] text-slate-600">
                  Emissão: <strong className="font-mono">{fmtDate(proposal.createdAt)}</strong>
                </div>
                <div className="text-[11px] text-amber-700 font-semibold">
                  Validade: <strong className="font-mono">{fmtDate(proposal.validityDate)}</strong>
                </div>
                <div className="pt-0.5">
                  <span className={`inline-block px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${statusMeta.badgeClass}`}>
                    {statusMeta.label}
                  </span>
                </div>
              </div>
            </div>

            {/* Proposal Title Banner */}
            <div className="bg-[#16263c]/[0.04] border-l-4 border-[#b94f22] px-4 py-2.5 rounded-r-lg">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Referência / Objecto da Proposta
              </div>
              <div className="text-sm font-bold text-[#16263c] mt-0.5">
                {proposal.title}
              </div>
            </div>

            {/* Client & Logistics Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 space-y-1">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#3e83b8] mb-1.5">
                  Dados do Cliente (Importador)
                </div>
                <div className="font-bold text-sm text-[#16263c]">
                  {proposal.clientCompany || proposal.clientName}
                </div>
                {proposal.clientName && proposal.clientCompany && proposal.clientName !== proposal.clientCompany && (
                  <div className="text-xs text-slate-600">A/C: <strong>{proposal.clientName}</strong></div>
                )}
                {proposal.clientNuit && (
                  <div className="text-xs text-slate-600">
                    NUIT: <span className="font-mono font-semibold">{proposal.clientNuit}</span>
                  </div>
                )}
                {proposal.clientCity && (
                  <div className="text-xs text-slate-600">Cidade: {proposal.clientCity}, Moçambique</div>
                )}
                {proposal.clientPhone && (
                  <div className="text-xs text-slate-600 font-mono">Tel.: {proposal.clientPhone}</div>
                )}
                {proposal.clientEmail && (
                  <div className="text-xs text-slate-600">E-mail: {proposal.clientEmail}</div>
                )}
              </div>

              <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 space-y-1.5 text-xs">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#3e83b8] mb-1.5 flex items-center gap-1.5">
                  <Ship size={12} />
                  Condições Logísticas &amp; Comerciais
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Incoterm:</span>
                  <strong className="text-[#16263c] font-mono">{proposal.incoterm}</strong>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Origem (China):</span>
                  <strong className="text-slate-800 text-right">{proposal.loadingPort || 'Guangzhou'}</strong>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Destino (Moçambique):</span>
                  <strong className="text-slate-800 text-right">{proposal.destinationPort || 'Porto de Maputo'}</strong>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Prazo Est. de Entrega:</span>
                  <strong className="text-slate-800 font-mono">{proposal.deliveryEstimateDays || 45} dias</strong>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Câmbio de Referência:</span>
                  <strong className="text-slate-800 font-mono">1 USD = {proposal.exchangeRateUsdMzn.toFixed(2)} MZN</strong>
                </div>
                <div className="pt-1 border-t border-slate-200">
                  <span className="text-slate-500 block text-[10px] uppercase font-bold">Condições de Pagamento:</span>
                  <span className="text-slate-800 font-medium">{proposal.paymentTerms || '50% na adjudicação, 50% antes do embarque'}</span>
                </div>
              </div>
            </div>

            {/* Multi-Product Table */}
            <div className="space-y-2">
              <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#16263c] flex items-center gap-1.5">
                  <Package size={14} className="text-[#b94f22]" />
                  1. Discriminação de Produtos ({totals.items.length} {totals.items.length === 1 ? 'item' : 'itens'})
                </h3>
                <span className="text-[11px] font-mono text-slate-500">
                  Vol. Total: <strong>{totals.totalCbm.toFixed(3)} m³</strong> • Peso Total: <strong>{totals.totalWeightKg.toLocaleString('pt-BR')} kg</strong>
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-[11px] border-collapse">
                  <thead>
                    <tr className="bg-[#16263c] text-white text-[10px] uppercase tracking-wider">
                      <th className="py-2 px-2.5 text-center w-8">#</th>
                      <th className="py-2 px-2.5">Produto &amp; Especificações</th>
                      <th className="py-2 px-2 text-center">HS Code</th>
                      <th className="py-2 px-2 text-center">Qtd</th>
                      <th className="py-2 px-2 text-right">Unit. FOB</th>
                      <th className="py-2 px-2 text-center">Taxas MZ</th>
                      <th className="py-2 px-2.5 text-right">Total FOB</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 border border-slate-200">
                    {totals.items.map((item, idx) => (
                      <tr key={item.id} className={idx % 2 === 1 ? 'bg-slate-50/70' : 'bg-white'}>
                        <td className="py-2.5 px-2.5 text-center font-mono font-bold text-slate-500 align-top">
                          {String(idx + 1).padStart(2, '0')}
                        </td>
                        <td className="py-2.5 px-2.5 align-top">
                          <div className="font-bold text-slate-900">{item.name}</div>
                          {item.description && (
                            <div className="text-[10px] text-slate-500 mt-0.5 leading-snug">{item.description}</div>
                          )}
                          {(item.cbmUnit > 0 || item.weightKg > 0) && (
                            <div className="text-[10px] text-slate-400 font-mono mt-1">
                              {(item.cbmUnit * item.quantity).toFixed(3)} m³ • {(item.weightKg * item.quantity).toLocaleString('pt-BR')} kg
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-2 text-center font-mono text-slate-700 align-top whitespace-nowrap">
                          {item.hsCode || '—'}
                        </td>
                        <td className="py-2.5 px-2 text-center font-mono font-bold text-slate-900 align-top whitespace-nowrap">
                          {item.quantity.toLocaleString('pt-BR')} {item.unit}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-slate-800 align-top whitespace-nowrap">
                          ${item.unitPriceUSD.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                        <td className="py-2.5 px-2 text-center font-mono text-[10px] text-slate-600 align-top whitespace-nowrap">
                          <div>DA {item.customsDutyRate}%</div>
                          {(item.surtaxRate ?? 0) > 0 && <div>Sobret. {item.surtaxRate}%</div>}
                          {item.iceRate > 0 && <div>ICE {item.iceRate}%</div>}
                          <div>IVA {item.vatRate}%</div>
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono font-bold text-[#16263c] align-top whitespace-nowrap">
                          ${item.lineMerchandiseUSD.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Financial & Customs Summary */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 pt-1">
              {/* Left: Notes & Customs Info */}
              <div className="sm:col-span-6 space-y-3 flex flex-col justify-between">
                <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 space-y-2">
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                    <ShieldCheck size={13} className="text-[#3e83b8]" />
                    2. Detalhe Aduaneiro Estimado (Pauta AT Moçambique)
                  </div>
                  <div className="space-y-1 text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-slate-600">Direitos Aduaneiros (DA):</span>
                      <span className="font-mono font-semibold text-slate-800">{fmtUSD(totals.totalDutyUSD)}</span>
                    </div>
                    {totals.totalSurtaxUSD > 0 && (
                      <div className="flex justify-between">
                        <span className="text-slate-600">Sobretaxa de Importação:</span>
                        <span className="font-mono font-semibold text-slate-800">{fmtUSD(totals.totalSurtaxUSD)}</span>
                      </div>
                    )}
                    {totals.totalIceUSD > 0 && (
                      <div className="flex justify-between">
                        <span className="text-slate-600">Imposto Consumos Específicos (ICE):</span>
                        <span className="font-mono font-semibold text-slate-800">{fmtUSD(totals.totalIceUSD)}</span>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span className="text-slate-600">IVA na Importação:</span>
                      <span className="font-mono font-semibold text-slate-800">{fmtUSD(totals.totalVatUSD)}</span>
                    </div>
                    <div className="flex justify-between pt-1.5 border-t border-slate-200 font-bold text-slate-900">
                      <span>Total Impostos Aduaneiros:</span>
                      <span className="font-mono">{fmtUSD(totals.totalCustomsTaxesUSD)}</span>
                    </div>
                  </div>
                  <div className="text-[10px] text-slate-500 pt-1">
                    {proposal.includeCustomsTaxes
                      ? 'Impostos aduaneiros incluídos no valor total desta proposta (rateio pro-rata do frete e seguro por valor FOB).'
                      : 'Estimativa informativa não incluída no total facturado; o pagamento às Alfândegas ocorre no desembaraço.'}
                  </div>
                </div>

                {proposal.notes && (
                  <div className="bg-amber-50/70 rounded-xl p-3.5 border border-amber-200/80 text-[11px] text-amber-950">
                    <div className="text-[10px] font-extrabold uppercase tracking-wider text-amber-800 mb-1">
                      Observações &amp; Notas Comerciais
                    </div>
                    <p className="whitespace-pre-line leading-relaxed">{proposal.notes}</p>
                  </div>
                )}
              </div>

              {/* Right: Grand Total Box */}
              <div className="sm:col-span-6 bg-[#16263c]/[0.03] rounded-xl p-4 border-2 border-[#16263c]/20 flex flex-col justify-between space-y-3">
                <div className="space-y-1.5 text-xs">
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#16263c] mb-2">
                    3. Resumo Financeiro da Proposta
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-200/80">
                    <span className="text-slate-600">Subtotal Mercadoria (FOB China):</span>
                    <span className="font-mono font-bold text-slate-900">{fmtUSD(totals.subtotalMerchandiseUSD)}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-200/80">
                    <span className="text-slate-600">Frete Internacional Estimado:</span>
                    <span className="font-mono font-semibold text-slate-800">{fmtUSD(proposal.freightUSD)}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-200/80">
                    <span className="text-slate-600">Seguro Internacional de Carga:</span>
                    <span className="font-mono font-semibold text-slate-800">{fmtUSD(proposal.insuranceUSD)}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-300 bg-slate-100/70 px-2 rounded">
                    <span className="font-bold text-[#16263c]">Valor CIF Estimado:</span>
                    <span className="font-mono font-bold text-[#16263c]">{fmtUSD(totals.totalCifUSD)}</span>
                  </div>

                  {proposal.includeCustomsTaxes && (
                    <div className="flex justify-between py-1 border-b border-slate-200/80">
                      <span className="text-slate-600">
                        Impostos Aduaneiros ({totals.totalSurtaxUSD > 0 ? 'DA + Sobretaxa + ICE + IVA' : 'DA + ICE + IVA'}):
                      </span>
                      <span className="font-mono font-semibold text-amber-800">{fmtUSD(totals.totalCustomsTaxesUSD)}</span>
                    </div>
                  )}

                  {proposal.serviceFeeUSD > 0 && (
                    <div className="flex justify-between py-1 border-b border-slate-200/80">
                      <span className="text-slate-600">Honorários Sourcing &amp; Gestão PrimeWay:</span>
                      <span className="font-mono font-semibold text-slate-800">{fmtUSD(proposal.serviceFeeUSD)}</span>
                    </div>
                  )}

                  {proposal.localClearanceUSD > 0 && (
                    <div className="flex justify-between py-1 border-b border-slate-200/80">
                      <span className="text-slate-600">Despacho Aduaneiro &amp; Despesas Locais:</span>
                      <span className="font-mono font-semibold text-slate-800">{fmtUSD(proposal.localClearanceUSD)}</span>
                    </div>
                  )}
                </div>

                <div className="bg-[#16263c] text-white rounded-xl p-3.5 space-y-1">
                  <div className="flex justify-between items-baseline gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                      Total da Proposta (USD)
                    </span>
                    <span className="text-xl font-mono font-black text-white">
                      {fmtUSD(totals.grandTotalUSD)}
                    </span>
                  </div>
                  <div className="flex justify-between items-baseline gap-2 pt-1 border-t border-white/15">
                    <span className="text-[11px] text-slate-300">
                      Contravalor em Meticais ({proposal.exchangeRateUsdMzn.toFixed(2)} MT/$)
                    </span>
                    <span className="text-sm font-mono font-bold text-[#f4a27e]">
                      {fmtMZN(totals.grandTotalMZN)}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Legal Disclaimer & Signatures */}
            <div className="pt-4 border-t border-slate-200 space-y-6">
              <p className="text-[10px] text-slate-500 leading-relaxed">
                <strong>Termos Gerais:</strong> Os valores de frete internacional, taxas portuárias locais e impostos aduaneiros são estimados com base na Pauta Aduaneira da Autoridade Tributária de Moçambique e na taxa de câmbio vigente na data de emissão, podendo sofrer ajustes conforme variação cambial ou reclassificação pautal no acto do despacho. A adjudicação formal da proposta confirma a autorização de aquisição e embarque pela PrimeWay Logistics.
              </p>

              <div className="grid grid-cols-2 gap-10 pt-6">
                <div className="text-center border-t border-slate-400 pt-2">
                  <div className="font-bold text-xs text-[#16263c]">Pela PrimeWay Logistics</div>
                  <div className="text-[10px] text-slate-500">Departamento de Sourcing &amp; Comércio Internacional</div>
                </div>
                <div className="text-center border-t border-slate-400 pt-2">
                  <div className="font-bold text-xs text-[#16263c]">Pelo Cliente / Importador</div>
                  <div className="text-[10px] text-slate-500">Carimbo, Assinatura &amp; Data de Aceitação</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

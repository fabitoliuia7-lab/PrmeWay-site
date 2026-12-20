import {
  COST_CATEGORY_LABELS,
  MODALITY_META,
  PHASE_META,
  PROJECT_STATUS_META,
  type ComputedProcurementProject,
  type CostCategory,
  type ProcurementDocStatus,
} from './types';

function formatPtDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso.length === 10 ? `${iso}T08:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function formatPtDateShort(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso.length === 10 ? `${iso}T08:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('pt-PT', { day: '2-digit', month: 'short', year: 'numeric' });
}

function csvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\r\n;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function csvRow(values: (string | number | boolean | null | undefined)[]): string {
  return values.map(csvCell).join(',');
}

const DOC_STATUS_LABELS: Record<ProcurementDocStatus, string> = {
  pendente: 'Pendente',
  recebido: 'Recebido',
  validado: 'Validado',
  nao_aplicavel: 'N/A',
};

const KANBAN_LABELS: Record<string, string> = {
  por_iniciar: 'Por Iniciar',
  em_execucao: 'Em Curso',
  bloqueado: 'Bloqueado',
  concluido: 'Concluído',
};

/**
 * Generates an Excel & Google Sheets friendly UTF-8 CSV (with BOM + sep=, hint)
 * containing project metadata, full schedule, cost breakdown, and document checklist.
 */
export function buildProjectExcelCsv(computed: ComputedProcurementProject): string {
  const { project, tasks, costByCategory } = computed;
  const lines: string[] = [];

  // Explicit delimiter hint so both Portuguese & English Microsoft Excel split columns properly
  lines.push('sep=,');

  // 1. Project Header Summary
  lines.push(csvRow(['PRIMEWAY INVEST & LOGISTICA - RELATORIO DE PROJECTO DE PROCUREMENT']));
  lines.push(csvRow(['Codigo', project.code, 'Projecto', project.name]));
  lines.push(csvRow(['Cliente', project.clientCompany, 'Contacto', project.clientName]));
  lines.push(csvRow(['Fornecedor', project.supplierName || '—', 'Proposta', project.proposalNumber || '—']));
  lines.push(
    csvRow([
      'Modalidade',
      MODALITY_META[project.modality]?.label || project.modality,
      'Estado',
      PROJECT_STATUS_META[project.status]?.label || project.status,
    ])
  );
  lines.push(
    csvRow([
      'Rota',
      `${project.loadingPort} -> ${project.destinationPort} (${project.incoterm})`,
      'B/L ou Contentor',
      project.containerOrBl || '—',
    ])
  );
  lines.push(
    csvRow([
      'Inicio',
      formatPtDate(computed.projectStartDate),
      'ETA Prevista',
      formatPtDate(computed.projectFinishDate),
    ])
  );
  lines.push(
    csvRow([
      'Prazo Cliente',
      formatPtDate(project.targetDeliveryDate),
      'Avanco Global (%)',
      `${computed.overallProgressPct}%`,
    ])
  );
  lines.push(
    csvRow([
      'Orcamento Baseline (USD)',
      computed.budgetBaselineUSD.toFixed(2),
      'Real Executado (USD)',
      computed.actualSpentUSD.toFixed(2),
    ])
  );
  lines.push(
    csvRow([
      'Desvio de Custo (USD)',
      computed.costVarianceUSD.toFixed(2),
      'Taxa Cambio (MZN/USD)',
      project.exchangeRateUsdMzn.toFixed(2),
    ])
  );
  lines.push('');

  // 2. Schedule Table
  lines.push(csvRow(['CRONOGRAMA DE OPERACAO']));
  lines.push(
    csvRow([
      '#',
      'Tipo',
      'Fase',
      'Atividade / Marco',
      'Responsavel',
      'Inicio',
      'Fim / ETA',
      'Duracao (dias)',
      'Avanco (%)',
      'Estado',
      'Caminho Critico',
      'Folga (dias)',
      'Orcado (USD)',
      'Real (USD)',
      'Desvio (USD)',
    ])
  );

  for (const t of tasks) {
    const typeLabel = t.isSummary ? 'Fase' : t.isMilestone ? 'Marco' : 'Tarefa';
    lines.push(
      csvRow([
        t.id,
        typeLabel,
        PHASE_META[t.phase]?.short || t.phase,
        t.isSummary ? t.name : `  ${t.name}`,
        t.isSummary ? '' : t.owner,
        formatPtDate(t.startDate),
        formatPtDate(t.finishDate),
        t.durationDays,
        t.percentComplete,
        t.isSummary ? '' : KANBAN_LABELS[t.effectiveKanbanStatus] || t.effectiveKanbanStatus,
        t.isSummary ? '' : t.isCritical ? 'Sim' : 'Nao',
        t.isSummary ? '' : t.totalSlackDays,
        t.isSummary ? '' : (t.baselineCostUSD ?? t.plannedCostUSD).toFixed(2),
        t.isSummary ? '' : t.actualCostUSD.toFixed(2),
        t.isSummary ? '' : t.costVarianceUSD.toFixed(2),
      ])
    );
  }
  lines.push('');

  // 3. Cost Summary by Category
  lines.push(csvRow(['RESUMO FINANCEIRO POR CATEGORIA (USD / MZN)']));
  lines.push(
    csvRow([
      'Categoria',
      'Baseline Orcado (USD)',
      'Planeado Actual (USD)',
      'Real Pago (USD)',
      'Desvio (USD)',
      'Real Pago (MZN)',
    ])
  );
  const categories = Object.keys(COST_CATEGORY_LABELS) as CostCategory[];
  for (const cat of categories) {
    const row = costByCategory[cat];
    if (!row || (row.baseline === 0 && row.planned === 0 && row.actual === 0)) continue;
    const variance = row.actual - (row.baseline || row.planned);
    lines.push(
      csvRow([
        COST_CATEGORY_LABELS[cat],
        row.baseline.toFixed(2),
        row.planned.toFixed(2),
        row.actual.toFixed(2),
        variance.toFixed(2),
        (row.actual * project.exchangeRateUsdMzn).toFixed(2),
      ])
    );
  }
  lines.push(
    csvRow([
      'TOTAL',
      computed.budgetBaselineUSD.toFixed(2),
      computed.plannedTotalUSD.toFixed(2),
      computed.actualSpentUSD.toFixed(2),
      computed.costVarianceUSD.toFixed(2),
      (computed.actualSpentUSD * project.exchangeRateUsdMzn).toFixed(2),
    ])
  );
  lines.push('');

  // 4. Import Document Checklist
  lines.push(csvRow(['CHECKLIST DOCUMENTAL DE IMPORTACAO']));
  lines.push(csvRow(['Documento', 'Fase', 'Obrigatorio', 'Estado', 'Referencia', 'Notas']));
  for (const doc of project.documents) {
    lines.push(
      csvRow([
        doc.name,
        PHASE_META[doc.phase]?.short || doc.phase,
        doc.required ? 'Sim' : 'Opcional',
        DOC_STATUS_LABELS[doc.status] || doc.status,
        doc.referenceCode || '',
        doc.notes || '',
      ])
    );
  }

  // UTF-8 BOM ensures accents (ç, ã, é, ó) open properly in Excel
  return `\uFEFF${lines.join('\r\n')}`;
}

/**
 * Generates a clean, plain-language Portuguese WhatsApp status update.
 * Client mode hides internal costs/margins; internal mode includes budget vs actual.
 */
export function buildWhatsAppStatusSummary(
  computed: ComputedProcurementProject,
  includeInternalCosts = false
): string {
  const { project, tasks } = computed;
  const leafTasks = tasks.filter((t) => !t.isSummary);
  const activeTasks = leafTasks.filter(
    (t) => t.effectiveKanbanStatus === 'em_execucao' || t.effectiveKanbanStatus === 'bloqueado'
  );
  const nextMilestones = leafTasks
    .filter((t) => t.percentComplete < 100 && (t.isMilestone || t.isCritical))
    .slice(0, 3);
  const pendingRequiredDocs = project.documents.filter(
    (d) => d.required && d.status === 'pendente'
  );

  const lines: string[] = [];
  lines.push(`*PRIMEWAY INVEST & LOGÍSTICA — Ponto de Situação*`);
  lines.push(`*Processo:* ${project.code} · ${project.name}`);
  lines.push(`*Cliente:* ${project.clientCompany}`);
  lines.push(`*Modalidade:* ${MODALITY_META[project.modality]?.label || project.modality}`);
  lines.push(`*Rota:* ${project.loadingPort} ➔ ${project.destinationPort} (${project.incoterm})`);
  if (project.containerOrBl) {
    lines.push(`*B/L / Contentor:* ${project.containerOrBl}`);
  }
  if (project.trackingCode) {
    lines.push(`*Rastreio:* ${project.trackingCode}`);
  }
  lines.push('');
  lines.push(
    `*Estado:* ${PROJECT_STATUS_META[project.status]?.label || project.status} (${computed.overallProgressPct}% concluído)`
  );
  lines.push(`*Previsão de Entrega (ETA):* ${formatPtDateShort(computed.projectFinishDate)}`);
  if (project.targetDeliveryDate) {
    lines.push(`*Prazo Combinado:* ${formatPtDateShort(project.targetDeliveryDate)}`);
  }

  if (activeTasks.length > 0) {
    lines.push('');
    lines.push('*Etapas em curso:*');
    for (const t of activeTasks.slice(0, 4)) {
      const flag = t.effectiveKanbanStatus === 'bloqueado' ? ' [Atenção/Bloqueado]' : '';
      lines.push(`- ${t.name} (${t.percentComplete}% · fim previsto ${formatPtDate(t.finishDate)})${flag}`);
    }
  }

  if (nextMilestones.length > 0) {
    lines.push('');
    lines.push('*Próximas datas-chave:*');
    for (const m of nextMilestones) {
      lines.push(`- ${m.name}: ${formatPtDate(m.finishDate)}`);
    }
  }

  lines.push('');
  lines.push(
    `*Documentação:* ${computed.docsValidated}/${computed.docsTotal} documentos validados (${computed.docsCompletionPct}%)`
  );
  if (pendingRequiredDocs.length > 0) {
    lines.push(
      `Pendentes: ${pendingRequiredDocs
        .slice(0, 4)
        .map((d) => d.name)
        .join(', ')}${pendingRequiredDocs.length > 4 ? ` (+${pendingRequiredDocs.length - 4})` : ''}`
    );
  }

  if (includeInternalCosts) {
    lines.push('');
    lines.push('*Resumo Financeiro (Interno):*');
    lines.push(
      `- Orçado (Baseline): USD $${computed.budgetBaselineUSD.toLocaleString('en-US', { maximumFractionDigits: 0 })}`
    );
    lines.push(
      `- Real Executado: USD $${computed.actualSpentUSD.toLocaleString('en-US', { maximumFractionDigits: 0 })}`
    );
    const varianceSign = computed.costVarianceUSD > 0 ? '+' : '';
    lines.push(
      `- Desvio: ${varianceSign}USD $${computed.costVarianceUSD.toLocaleString('en-US', { maximumFractionDigits: 0 })}`
    );
  }

  lines.push('');
  lines.push('PrimeWay Invest & Logística · +258 84 291 4655 · comercial@primewayinvest.com');
  return lines.join('\n');
}

function toIcsDate(iso: string): string {
  const d = new Date(iso.length === 10 ? `${iso}T08:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return '20260101';
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

function toIcsNextDate(iso: string): string {
  const d = new Date(iso.length === 10 ? `${iso}T08:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return '20260102';
  d.setUTCDate(d.getUTCDate() + 1);
  return toIcsDate(d.toISOString());
}

function escapeIcsText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

/**
 * Generates an iCalendar (.ics) file with milestones, critical task deadlines, and target delivery date
 * for Google Calendar, Apple Calendar, or Outlook.
 */
export function buildProjectIcsCalendar(computed: ComputedProcurementProject): string {
  const { project, tasks } = computed;
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const events: string[] = [];

  const keyTasks = tasks.filter(
    (t) => !t.isSummary && (t.isMilestone || t.isCritical || t.phase === 'alfandega_porto' || t.phase === 'entrega_encerramento')
  );

  for (const t of keyTasks) {
    const startDay = toIcsDate(t.finishDate);
    const endDay = toIcsNextDate(t.finishDate);
    const prefix = t.isMilestone ? '[Marco] ' : '';
    const summary = `${prefix}${project.code} — ${t.name}`;
    const desc = [
      `Projecto: ${project.name}`,
      `Cliente: ${project.clientCompany}`,
      `Fase: ${PHASE_META[t.phase]?.label || t.phase}`,
      `Responsável: ${t.owner}`,
      `Avanço: ${t.percentComplete}%`,
      project.containerOrBl ? `B/L / Contentor: ${project.containerOrBl}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    events.push(
      [
        'BEGIN:VEVENT',
        `UID:${project.id}-task-${t.uid}@primewayinvest.com`,
        `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${startDay}`,
        `DTEND;VALUE=DATE:${endDay}`,
        `SUMMARY:${escapeIcsText(summary)}`,
        `DESCRIPTION:${escapeIcsText(desc)}`,
        'END:VEVENT',
      ].join('\r\n')
    );
  }

  if (project.targetDeliveryDate) {
    events.push(
      [
        'BEGIN:VEVENT',
        `UID:${project.id}-deadline@primewayinvest.com`,
        `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${toIcsDate(project.targetDeliveryDate)}`,
        `DTEND;VALUE=DATE:${toIcsNextDate(project.targetDeliveryDate)}`,
        `SUMMARY:${escapeIcsText(`[Prazo Cliente] ${project.code} — ${project.name}`)}`,
        `DESCRIPTION:${escapeIcsText(`Prazo prometido ao cliente ${project.clientCompany}. Rota: ${project.loadingPort} -> ${project.destinationPort}.`)}`,
        'END:VEVENT',
      ].join('\r\n')
    );
  }

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//PrimeWay Invest & Logistica//Procurement//PT',
    'CALSCALE:GREGORIAN',
    `X-WR-CALNAME:${escapeIcsText(`${project.code} ${project.name}`)}`,
    ...events,
    'END:VCALENDAR',
  ].join('\r\n');
}

export function triggerTextFileDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

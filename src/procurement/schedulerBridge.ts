import {
  recalculateProject,
  exportToMspdiXml,
  type SchedulerStateInput,
  type SchedulerStateOutput,
} from './scheduler.js';
import { PRIMEWAY_CALENDARS } from './templates';
import type {
  ComputedProcurementProject,
  ComputedProcurementTask,
  CostCategory,
  KanbanStatus,
  ProcurementProject,
  ProcurementTask,
} from './types';

const MINS_PER_DAY = 480; // 8h/day working unit used by scheduler.js

function toIsoStart(dateStr: string): string {
  if (!dateStr) return `${new Date().toISOString().slice(0, 10)}T08:00:00.000Z`;
  if (dateStr.includes('T')) return dateStr;
  return `${dateStr}T08:00:00.000Z`;
}

function daysBetweenCalendarDates(isoA: string, isoB: string): number {
  const a = new Date(isoA);
  const b = new Date(isoB);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 0;
  return Math.round((b.getTime() - a.getTime()) / (24 * 60 * 60 * 1000));
}

function deriveKanbanStatus(task: ProcurementTask): KanbanStatus {
  if (task.kanbanStatus === 'bloqueado') return 'bloqueado';
  if (task.percentComplete >= 100) return 'concluido';
  if (task.percentComplete > 0) return 'em_execucao';
  return task.kanbanStatus || 'por_iniciar';
}

function buildSchedulerInput(project: ProcurementProject): SchedulerStateInput {
  return {
    project: {
      uid: project.id,
      name: project.name,
      startDate: toIsoStart(project.startDate),
      statusDate: new Date().toISOString(),
      calUid: 'cal-china-mz',
      hoursPerDay: 8,
      activeBaselineIndex: 0,
      criticalSlackLimitMins: 0,
      multipleCriticalPaths: false,
      pertWeights: { opt: 1, exp: 4, pess: 1 },
    },
    calendars: PRIMEWAY_CALENDARS,
    tasks: project.tasks.map((t, idx) => ({
      uid: t.uid,
      id: t.id || idx + 1,
      name: t.name,
      outlineLevel: t.outlineLevel,
      parentUid: t.parentUid ?? null,
      durationMins: Math.max(0, Math.round((t.isMilestone ? 0 : t.durationDays) * MINS_PER_DAY)),
      percentComplete: Math.min(100, Math.max(0, Math.round(t.percentComplete || 0))),
      isMilestone: Boolean(t.isMilestone || t.durationDays === 0),
      isActive: true,
      fixedCost: Math.max(0, Number(t.plannedCostUSD) || 0),
      fixedCostAccrual: 3,
      calUid: t.calUid || 'cal-china-mz',
      constraintType: t.constraintType ?? 0,
      constraintDate: t.constraintDate ? toIsoStart(t.constraintDate) : null,
      deadline: t.deadline ? toIsoStart(t.deadline) : null,
      pertOptMins: t.pertOptDays != null ? Math.max(0, Math.round(t.pertOptDays * MINS_PER_DAY)) : null,
      pertExpMins: t.pertExpDays != null ? Math.max(0, Math.round(t.pertExpDays * MINS_PER_DAY)) : null,
      pertPessMins: t.pertPessDays != null ? Math.max(0, Math.round(t.pertPessDays * MINS_PER_DAY)) : null,
      baselineStart: t.baselineStart || null,
      baselineFinish: t.baselineFinish || null,
      baselineDurationMins:
        t.baselineDurationDays != null ? Math.round(t.baselineDurationDays * MINS_PER_DAY) : null,
      baselineCost: t.baselineCostUSD != null ? Number(t.baselineCostUSD) : null,
      notes: t.notes || '',
    })),
    links: project.links.map((l) => ({
      uid: l.uid,
      predUid: l.predUid,
      succUid: l.succUid,
      type: l.type ?? 1,
      lagMins: Math.round((l.lagDays || 0) * MINS_PER_DAY),
    })),
    resources: [],
    assignments: [],
  };
}

export function runRawScheduler(project: ProcurementProject): SchedulerStateOutput {
  return recalculateProject(buildSchedulerInput(project));
}

export function computeProcurementSchedule(project: ProcurementProject): ComputedProcurementProject {
  const out = runRawScheduler(project);
  const rawTaskMap = new Map(project.tasks.map((t) => [t.uid, t]));

  const costByCategory: Record<CostCategory, { baseline: number; planned: number; actual: number }> = {
    mercadoria_fob: { baseline: 0, planned: 0, actual: 0 },
    frete_seguro: { baseline: 0, planned: 0, actual: 0 },
    alfandega_impostos: { baseline: 0, planned: 0, actual: 0 },
    porto_terminal: { baseline: 0, planned: 0, actual: 0 },
    logistica_local: { baseline: 0, planned: 0, actual: 0 },
    honorarios_primeway: { baseline: 0, planned: 0, actual: 0 },
    outros: { baseline: 0, planned: 0, actual: 0 },
  };

  let budgetBaselineUSD = 0;
  let plannedTotalUSD = 0;
  let actualSpentUSD = 0;
  let bcws = 0;
  let bcwp = 0;
  let leafDurationWeight = 0;
  let leafCompletedWeight = 0;
  let criticalTaskCount = 0;
  let latestBaselineFinish: string | null = null;

  const computedTasks: ComputedProcurementTask[] = out.tasks.map((st) => {
    const orig = rawTaskMap.get(st.uid);
    const isSummary = Boolean(st.isSummary);
    const driver = out.startDrivers?.[String(st.uid)];

    const plannedUSD = isSummary ? 0 : Math.max(0, Number(orig?.plannedCostUSD) || 0);
    const actualUSD = isSummary ? 0 : Math.max(0, Number(orig?.actualCostUSD) || 0);
    const baselineUSD =
      orig?.baselineCostUSD != null ? Number(orig.baselineCostUSD) : plannedUSD;

    const finishVarianceDays = st.finishVarianceMins
      ? Number((st.finishVarianceMins / MINS_PER_DAY).toFixed(1))
      : 0;

    if (!isSummary) {
      budgetBaselineUSD += baselineUSD;
      plannedTotalUSD += plannedUSD;
      actualSpentUSD += actualUSD;
      bcws += Number(st.bcws) || 0;
      bcwp += Number(st.bcwp) || 0;

      const cat: CostCategory = orig?.costCategory || 'outros';
      costByCategory[cat].baseline += baselineUSD;
      costByCategory[cat].planned += plannedUSD;
      costByCategory[cat].actual += actualUSD;

      const weight = Math.max(1, Number(orig?.durationDays ?? 1));
      leafDurationWeight += weight;
      leafCompletedWeight += weight * ((orig?.percentComplete || 0) / 100);

      if (st.isCritical) criticalTaskCount += 1;
      if (st.baselineFinish && (!latestBaselineFinish || st.baselineFinish > latestBaselineFinish)) {
        latestBaselineFinish = st.baselineFinish;
      }
    }

    const durationDays = Number(((st.durationMins || 0) / MINS_PER_DAY).toFixed(1));
    const pertExpectedDays = Number(((st.pertExpectedMins ?? st.durationMins ?? 0) / MINS_PER_DAY).toFixed(1));
    const pertStdDevDays = Number(((st.pertStdDevMins ?? 0) / MINS_PER_DAY).toFixed(2));

    return {
      ...(orig || {
        uid: st.uid,
        id: st.id,
        name: st.name,
        outlineLevel: st.outlineLevel,
        parentUid: st.parentUid ?? null,
        phase: 'comercial_pagamento',
        durationDays,
        percentComplete: st.percentComplete || 0,
        owner: '',
        plannedCostUSD: 0,
        actualCostUSD: 0,
      }),
      durationDays: isSummary ? durationDays : orig?.durationDays ?? durationDays,
      percentComplete: isSummary ? Math.round(st.percentComplete || 0) : orig?.percentComplete ?? 0,
      outlineNumber: st.outlineNumber || String(st.id),
      isSummary,
      startDate: st.startDate,
      finishDate: st.finishDate,
      isCritical: Boolean(st.isCritical),
      totalSlackDays: Number(((st.totalSlackMins || 0) / MINS_PER_DAY).toFixed(1)),
      freeSlackDays: Number(((st.freeSlackMins || 0) / MINS_PER_DAY).toFixed(1)),
      finishVarianceDays,
      costVarianceUSD: Number((actualUSD - baselineUSD).toFixed(2)),
      pertExpectedDays,
      pertStdDevDays,
      deadlineMissed: Boolean(st.deadlineMissed),
      startDriverReason: driver?.primaryReason || 'Início do Projecto',
      effectiveKanbanStatus: orig ? deriveKanbanStatus(orig) : 'por_iniciar',
    };
  });

  // Rollup summary planned/actual/baseline costs from leaf children
  for (const summary of computedTasks) {
    if (!summary.isSummary) continue;
    const children = computedTasks.filter((c) => !c.isSummary && c.parentUid === summary.uid);
    summary.plannedCostUSD = Number(children.reduce((s, c) => s + c.plannedCostUSD, 0).toFixed(2));
    summary.actualCostUSD = Number(children.reduce((s, c) => s + c.actualCostUSD, 0).toFixed(2));
    const baseSum = children.reduce(
      (s, c) => s + (c.baselineCostUSD != null ? c.baselineCostUSD : c.plannedCostUSD),
      0
    );
    summary.baselineCostUSD = Number(baseSum.toFixed(2));
    summary.costVarianceUSD = Number((summary.actualCostUSD - baseSum).toFixed(2));
  }

  const projectStartDate = out.project.startDate || toIsoStart(project.startDate);
  const projectFinishDate =
    out.project.finishDate ||
    computedTasks.reduce((max, t) => (t.finishDate > max ? t.finishDate : max), projectStartDate);

  const totalDurationDays = Math.max(0, daysBetweenCalendarDates(projectStartDate, projectFinishDate));
  const overallProgressPct =
    leafDurationWeight > 0 ? Math.round((leafCompletedWeight / leafDurationWeight) * 100) : 0;

  const delayedDaysVsBaseline = latestBaselineFinish
    ? daysBetweenCalendarDates(latestBaselineFinish, projectFinishDate)
    : 0;

  let deadlineAtRisk = false;
  let daysUntilDeadline: number | null = null;
  if (project.targetDeliveryDate) {
    const targetIso = toIsoStart(project.targetDeliveryDate);
    daysUntilDeadline = daysBetweenCalendarDates(new Date().toISOString(), targetIso);
    deadlineAtRisk = projectFinishDate.slice(0, 10) > project.targetDeliveryDate;
  }

  const acwp = actualSpentUSD;
  const spi = bcws > 0 ? Number((bcwp / bcws).toFixed(2)) : 1.0;
  const cpi = acwp > 0 ? Number((bcwp / acwp).toFixed(2)) : 1.0;
  const eac = cpi > 0 && acwp > 0 ? Number((acwp + Math.max(0, budgetBaselineUSD - bcwp) / cpi).toFixed(2)) : budgetBaselineUSD;

  const requiredDocs = project.documents.filter((d) => d.status !== 'nao_aplicavel');
  const docsValidated = requiredDocs.filter((d) => d.status === 'validado' || d.status === 'recebido').length;
  const docsCompletionPct =
    requiredDocs.length > 0 ? Math.round((docsValidated / requiredDocs.length) * 100) : 100;

  return {
    project,
    tasks: computedTasks,
    links: project.links,
    scheduleErrors: (out.errors || []).map((e) => ({ code: e.code, message: e.message })),
    projectStartDate,
    projectFinishDate,
    baselineFinishDate: latestBaselineFinish,
    totalDurationDays,
    overallProgressPct,
    criticalTaskCount,
    delayedDaysVsBaseline,
    deadlineAtRisk,
    daysUntilDeadline,
    budgetBaselineUSD: Number(budgetBaselineUSD.toFixed(2)),
    plannedTotalUSD: Number(plannedTotalUSD.toFixed(2)),
    actualSpentUSD: Number(actualSpentUSD.toFixed(2)),
    costVarianceUSD: Number((actualSpentUSD - budgetBaselineUSD).toFixed(2)),
    evm: {
      bcws: Number(bcws.toFixed(2)),
      bcwp: Number(bcwp.toFixed(2)),
      acwp: Number(acwp.toFixed(2)),
      spi,
      cpi,
      eac: Number(eac.toFixed(2)),
    },
    pertSummary: {
      expectedCriticalDays: Number((out.pertSummary?.criticalExpectedDays ?? totalDurationDays).toFixed(1)),
      stdDevDays: Number((out.pertSummary?.criticalStdDevDays ?? 0).toFixed(1)),
      p84Days: Number((out.pertSummary?.p84Days ?? totalDurationDays).toFixed(1)),
      p95Days: Number((out.pertSummary?.p95Days ?? totalDurationDays).toFixed(1)),
    },
    docsTotal: requiredDocs.length,
    docsValidated,
    docsCompletionPct,
    costByCategory,
  };
}

export function lockProjectBaseline(project: ProcurementProject): ProcurementProject {
  const computed = computeProcurementSchedule(project);
  const compMap = new Map(computed.tasks.map((t) => [t.uid, t]));
  const now = new Date().toISOString();

  return {
    ...project,
    baselineLockedAt: now,
    updatedAt: now,
    tasks: project.tasks.map((t) => {
      const ct = compMap.get(t.uid);
      return {
        ...t,
        baselineStart: ct?.startDate || t.baselineStart || null,
        baselineFinish: ct?.finishDate || t.baselineFinish || null,
        baselineDurationDays: t.isMilestone ? 0 : t.durationDays,
        baselineCostUSD: t.plannedCostUSD,
      };
    }),
  };
}

export function applyPertDurations(project: ProcurementProject): ProcurementProject {
  const computed = computeProcurementSchedule(project);
  const compMap = new Map(computed.tasks.map((t) => [t.uid, t]));
  return {
    ...project,
    updatedAt: new Date().toISOString(),
    tasks: project.tasks.map((t) => {
      const ct = compMap.get(t.uid);
      if (!ct || ct.isSummary || t.isMilestone) return t;
      return {
        ...t,
        durationDays: Math.max(1, Math.round(ct.pertExpectedDays)),
      };
    }),
  };
}

export function exportProjectToMsProjectXml(project: ProcurementProject): string {
  const raw = runRawScheduler(project);
  return exportToMspdiXml(raw);
}

import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Flag,
  Plus,
  Download,
  Lock,
  Sparkles,
  Trash2,
  SlidersHorizontal,
  AlertTriangle,
  X,
  Link2,
} from 'lucide-react';
import {
  PHASE_META,
  COST_CATEGORY_LABELS,
  type ComputedProcurementProject,
  type ComputedProcurementTask,
  type CostCategory,
  type ProcurementLink,
  type ProcurementPhase,
  type ProcurementProject,
  type ProcurementTask,
} from '../types';

interface ProcurementGanttViewProps {
  computed: ComputedProcurementProject;
  onChangeProject: (next: ProcurementProject) => void;
  onLockBaseline: () => void;
  onApplyPert: () => void;
  onExportXml: () => void;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const ROW_H = 40;

function formatShortDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('pt-PT', { day: '2-digit', month: 'short' });
}

function diffDays(aIso: string, bIso: string): number {
  const a = new Date(aIso).getTime();
  const b = new Date(bIso).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return (b - a) / DAY_MS;
}

export const ProcurementGanttView: React.FC<ProcurementGanttViewProps> = ({
  computed,
  onChangeProject,
  onLockBaseline,
  onApplyPert,
  onExportXml,
}) => {
  const { project, tasks, links, scheduleErrors, pertSummary } = computed;
  const [collapsedPhases, setCollapsedPhases] = useState<Record<number, boolean>>({});
  const [showPertCols, setShowPertCols] = useState(false);
  const [pxPerDay, setPxPerDay] = useState<number>(18);
  const [editingTaskUid, setEditingTaskUid] = useState<number | null>(null);
  const [showNewTaskForm, setShowNewTaskForm] = useState(false);

  // New task form state
  const summaryPhases = useMemo(() => tasks.filter((t) => t.isSummary), [tasks]);
  const [newTaskName, setNewTaskName] = useState('');
  const [newTaskParentUid, setNewTaskParentUid] = useState<number>(summaryPhases[0]?.uid ?? 100);
  const [newTaskDuration, setNewTaskDuration] = useState<number>(3);
  const [newTaskOwner, setNewTaskOwner] = useState('Operações PrimeWay');
  const [newTaskPredUid, setNewTaskPredUid] = useState<string>('');
  const [newTaskIsMilestone, setNewTaskIsMilestone] = useState(false);

  const visibleTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (t.isSummary) return true;
      if (t.parentUid != null && collapsedPhases[t.parentUid]) return false;
      return true;
    });
  }, [tasks, collapsedPhases]);

  // Compute timeline bounds with padding
  const timelineMeta = useMemo(() => {
    const startTimes = tasks.map((t) => new Date(t.startDate).getTime()).filter(Number.isFinite);
    const endTimes = tasks.map((t) => new Date(t.finishDate).getTime()).filter(Number.isFinite);
    if (project.targetDeliveryDate) {
      const td = new Date(`${project.targetDeliveryDate}T08:00:00Z`).getTime();
      if (Number.isFinite(td)) endTimes.push(td);
    }
    const minTs = startTimes.length ? Math.min(...startTimes) : Date.now();
    const maxTs = endTimes.length ? Math.max(...endTimes) : minTs + 60 * DAY_MS;

    const rangeStart = new Date(minTs - 3 * DAY_MS);
    rangeStart.setUTCHours(0, 0, 0, 0);
    const rangeEnd = new Date(maxTs + 10 * DAY_MS);
    rangeEnd.setUTCHours(0, 0, 0, 0);

    const totalDays = Math.max(21, Math.ceil((rangeEnd.getTime() - rangeStart.getTime()) / DAY_MS));

    // Build month ticks and week gridlines
    const months: { label: string; leftPx: number; widthPx: number }[] = [];
    const cursor = new Date(rangeStart);
    while (cursor < rangeEnd) {
      const monthStart = new Date(cursor);
      const nextMonth = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1));
      const segEnd = nextMonth < rangeEnd ? nextMonth : rangeEnd;
      const offsetDays = (monthStart.getTime() - rangeStart.getTime()) / DAY_MS;
      const spanDays = (segEnd.getTime() - monthStart.getTime()) / DAY_MS;
      months.push({
        label: monthStart.toLocaleDateString('pt-PT', { month: 'short', year: '2-digit' }),
        leftPx: offsetDays * pxPerDay,
        widthPx: Math.max(28, spanDays * pxPerDay),
      });
      cursor.setTime(nextMonth.getTime());
    }

    const weeks: { leftPx: number; label: string }[] = [];
    for (let d = 0; d < totalDays; d += 7) {
      const dt = new Date(rangeStart.getTime() + d * DAY_MS);
      weeks.push({
        leftPx: d * pxPerDay,
        label: String(dt.getUTCDate()).padStart(2, '0'),
      });
    }

    const todayOffsetPx = diffDays(rangeStart.toISOString(), new Date().toISOString()) * pxPerDay;
    const deadlineOffsetPx = project.targetDeliveryDate
      ? diffDays(rangeStart.toISOString(), `${project.targetDeliveryDate}T08:00:00Z`) * pxPerDay
      : null;

    return {
      rangeStartIso: rangeStart.toISOString(),
      totalDays,
      totalWidthPx: totalDays * pxPerDay,
      months,
      weeks,
      todayOffsetPx,
      deadlineOffsetPx,
    };
  }, [tasks, project.targetDeliveryDate, pxPerDay]);

  const updateTask = (uid: number, patch: Partial<ProcurementTask>) => {
    const nextTasks = project.tasks.map((t) => {
      if (t.uid !== uid) return t;
      const merged = { ...t, ...patch };
      if (patch.percentComplete !== undefined) {
        if (merged.percentComplete >= 100) merged.kanbanStatus = 'concluido';
        else if (merged.percentComplete > 0 && merged.kanbanStatus !== 'bloqueado') merged.kanbanStatus = 'em_execucao';
        else if (merged.percentComplete === 0 && merged.kanbanStatus !== 'bloqueado') merged.kanbanStatus = 'por_iniciar';
      }
      return merged;
    });
    onChangeProject({
      ...project,
      tasks: nextTasks,
      updatedAt: new Date().toISOString(),
    });
  };

  const deleteTask = (uid: number) => {
    const nextTasks = project.tasks
      .filter((t) => t.uid !== uid)
      .map((t, idx) => ({ ...t, id: idx + 1 }));
    const nextLinks = project.links.filter((l) => l.predUid !== uid && l.succUid !== uid);
    onChangeProject({
      ...project,
      tasks: nextTasks,
      links: nextLinks,
      updatedAt: new Date().toISOString(),
    });
    if (editingTaskUid === uid) setEditingTaskUid(null);
  };

  const handleAddTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskName.trim()) return;
    const parent = project.tasks.find((t) => t.uid === newTaskParentUid) || project.tasks[0];
    const maxUid = project.tasks.reduce((m, t) => Math.max(m, t.uid), 500);
    const nextUid = maxUid + 1;
    const dur = newTaskIsMilestone ? 0 : Math.max(1, Number(newTaskDuration) || 1);

    const created: ProcurementTask = {
      uid: nextUid,
      id: project.tasks.length + 1,
      name: newTaskName.trim(),
      outlineLevel: 2,
      parentUid: parent?.uid ?? null,
      phase: parent?.phase ?? 'comercial_pagamento',
      durationDays: dur,
      pertOptDays: newTaskIsMilestone ? 0 : Math.max(1, Math.round(dur * 0.8)),
      pertExpDays: dur,
      pertPessDays: newTaskIsMilestone ? 0 : Math.round(dur * 1.4),
      percentComplete: 0,
      isMilestone: newTaskIsMilestone,
      kanbanStatus: 'por_iniciar',
      owner: newTaskOwner.trim() || 'Operações PrimeWay',
      calUid: 'cal-china-mz',
      costCategory: 'outros',
      plannedCostUSD: 0,
      actualCostUSD: 0,
    };

    // Insert right after last child of parent
    const nextTasks = [...project.tasks];
    let insertIdx = nextTasks.length;
    for (let i = nextTasks.length - 1; i >= 0; i--) {
      if (nextTasks[i].uid === parent?.uid || nextTasks[i].parentUid === parent?.uid) {
        insertIdx = i + 1;
        break;
      }
    }
    nextTasks.splice(insertIdx, 0, created);
    const reindexed = nextTasks.map((t, idx) => ({ ...t, id: idx + 1 }));

    const nextLinks: ProcurementLink[] = [...project.links];
    const predNum = Number(newTaskPredUid);
    if (predNum > 0) {
      const maxLinkUid = nextLinks.reduce((m, l) => Math.max(m, l.uid), 0);
      nextLinks.push({ uid: maxLinkUid + 1, predUid: predNum, succUid: nextUid, type: 1, lagDays: 0 });
    }

    onChangeProject({
      ...project,
      tasks: reindexed,
      links: nextLinks,
      updatedAt: new Date().toISOString(),
    });
    setNewTaskName('');
    setNewTaskPredUid('');
    setShowNewTaskForm(false);
  };

  const addDependencyLink = (predUid: number, succUid: number, type: 0 | 1 | 2 | 3 = 1, lagDays = 0) => {
    if (!predUid || !succUid || predUid === succUid) return;
    if (project.links.some((l) => l.predUid === predUid && l.succUid === succUid)) return;
    const maxLinkUid = project.links.reduce((m, l) => Math.max(m, l.uid), 0);
    onChangeProject({
      ...project,
      links: [...project.links, { uid: maxLinkUid + 1, predUid, succUid, type, lagDays }],
      updatedAt: new Date().toISOString(),
    });
  };

  const removeDependencyLink = (linkUid: number) => {
    onChangeProject({
      ...project,
      links: project.links.filter((l) => l.uid !== linkUid),
      updatedAt: new Date().toISOString(),
    });
  };

  const editingTask = useMemo(
    () => tasks.find((t) => t.uid === editingTaskUid) || null,
    [tasks, editingTaskUid]
  );

  // Build row index map for SVG dependency lines
  const rowIndexMap = useMemo(() => {
    const m = new Map<number, number>();
    visibleTasks.forEach((t, idx) => m.set(t.uid, idx));
    return m;
  }, [visibleTasks]);

  const barCoordsMap = useMemo(() => {
    const m = new Map<number, { left: number; right: number; width: number }>();
    for (const t of visibleTasks) {
      const left = Math.max(0, diffDays(timelineMeta.rangeStartIso, t.startDate) * pxPerDay);
      const rawW = diffDays(t.startDate, t.finishDate) * pxPerDay;
      const width = t.isMilestone ? 0 : Math.max(8, rawW);
      m.set(t.uid, { left, right: left + width, width });
    }
    return m;
  }, [visibleTasks, timelineMeta.rangeStartIso, pxPerDay]);

  const leafTasks = useMemo(() => tasks.filter((t) => !t.isSummary), [tasks]);

  return (
    <div className="space-y-4">
      {/* Schedule Engine Warnings (cycles, constraint issues) */}
      {scheduleErrors.length > 0 && (
        <div className="border border-red-200 bg-red-50 rounded-lg px-4 py-3 text-xs text-red-900 flex items-start gap-2.5">
          <AlertTriangle size={16} className="text-red-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Atenção nas dependências do cronograma:</p>
            <ul className="mt-1 space-y-0.5 list-disc list-inside">
              {scheduleErrors.map((err, i) => (
                <li key={i}>{err.message}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* Compact Enterprise Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowNewTaskForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16263c] hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus size={14} />
            <span>Nova Tarefa</span>
          </button>

          <button
            type="button"
            onClick={() => setShowPertCols((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              showPertCols
                ? 'bg-[#3e83b8] text-white border-[#3e83b8]'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <SlidersHorizontal size={13} />
            <span>PERT (O / M / P)</span>
          </button>

          {showPertCols && (
            <button
              type="button"
              onClick={onApplyPert}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-900 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              title="Substitui a duração planeada de cada etapa pela duração esperada PERT = (O + 4M + P) / 6"
            >
              <Sparkles size={13} />
              <span>Aplicar Duração PERT</span>
            </button>
          )}

          <button
            type="button"
            onClick={onLockBaseline}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            title="Fixa as datas e custos atuais como Baseline 0 de referência"
          >
            <Lock size={13} />
            <span>{project.baselineLockedAt ? 'Atualizar Baseline 0' : 'Fixar Baseline 0'}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          {/* PERT Risk Horizon readout */}
          <div className="hidden xl:flex items-center gap-2 text-slate-600 tabular-nums border-r border-slate-200 pr-3">
            <span>
              PERT Crítico: <strong className="text-slate-900">{pertSummary.expectedCriticalDays}d</strong>
            </span>
            <span className="text-slate-300">·</span>
            <span>
              P84: <strong className="text-slate-900">{pertSummary.p84Days}d</strong>
            </span>
            <span className="text-slate-300">·</span>
            <span>
              P95: <strong className="text-[#b94f22]">{pertSummary.p95Days}d</strong>
            </span>
          </div>

          {/* Zoom segmented control */}
          <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg">
            {[
              { label: 'Compacto', val: 11 },
              { label: 'Normal', val: 18 },
              { label: 'Detalhe', val: 28 },
            ].map((z) => (
              <button
                key={z.val}
                type="button"
                onClick={() => setPxPerDay(z.val)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                  pxPerDay === z.val
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {z.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onExportXml}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            title="Exportar cronograma compatível com Microsoft Project (MSPDI XML)"
          >
            <Download size={13} />
            <span>Exportar XML</span>
          </button>
        </div>
      </div>

      {/* Inline Add Task Form */}
      {showNewTaskForm && (
        <form
          onSubmit={handleAddTask}
          className="bg-slate-50 border border-slate-200 rounded-xl p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
        >
          <div className="md:col-span-4">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Nome da Atividade / Marco</label>
            <input
              type="text"
              required
              value={newTaskName}
              onChange={(e) => setNewTaskName(e.target.value)}
              placeholder="Ex.: Inspeção Intertek / Aprovação Banco"
              className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#3e83b8]"
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Fase (WBS)</label>
            <select
              value={newTaskParentUid}
              onChange={(e) => setNewTaskParentUid(Number(e.target.value))}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#3e83b8]"
            >
              {summaryPhases.map((p) => (
                <option key={p.uid} value={p.uid}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Predecessora (FS)</label>
            <select
              value={newTaskPredUid}
              onChange={(e) => setNewTaskPredUid(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#3e83b8]"
            >
              <option value="">Sem dependência</option>
              {leafTasks.map((lt) => (
                <option key={lt.uid} value={lt.uid}>
                  #{lt.id} · {lt.name.slice(0, 32)}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-1">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Dias</label>
            <input
              type="number"
              min={0}
              max={365}
              disabled={newTaskIsMilestone}
              value={newTaskIsMilestone ? 0 : newTaskDuration}
              onChange={(e) => setNewTaskDuration(Number(e.target.value))}
              className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg tabular-nums disabled:bg-slate-100"
            />
          </div>
          <div className="md:col-span-2 flex items-center justify-end gap-2">
            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer mr-1">
              <input
                type="checkbox"
                checked={newTaskIsMilestone}
                onChange={(e) => setNewTaskIsMilestone(e.target.checked)}
                className="rounded border-slate-300"
              />
              Marco
            </label>
            <button
              type="submit"
              className="px-3.5 py-2 rounded-lg bg-[#b94f22] hover:bg-[#9c401a] text-white text-xs font-semibold cursor-pointer"
            >
              Adicionar
            </button>
            <button
              type="button"
              onClick={() => setShowNewTaskForm(false)}
              className="p-2 rounded-lg text-slate-500 hover:bg-slate-200 cursor-pointer"
              aria-label="Cancelar"
            >
              <X size={14} />
            </button>
          </div>
        </form>
      )}

      {/* Split Pane: WBS Schedule Table + Horizontal Gantt Chart */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="flex flex-col lg:flex-row">
          {/* Left Pane: WBS Table */}
          <div className="lg:w-[54%] xl:w-[50%] border-b lg:border-b-0 lg:border-r border-slate-200 overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 h-[52px]">
                  <th className="px-2.5 py-2 w-8 text-center">#</th>
                  <th className="px-2.5 py-2 min-w-[210px]">Atividade / Fase (WBS)</th>
                  <th className="px-2 py-2 w-16 text-right">Dias</th>
                  {showPertCols && (
                    <>
                      <th className="px-1.5 py-2 w-12 text-right text-sky-700">O</th>
                      <th className="px-1.5 py-2 w-12 text-right text-sky-700">M</th>
                      <th className="px-1.5 py-2 w-12 text-right text-sky-700">P</th>
                    </>
                  )}
                  <th className="px-2 py-2 w-16 text-right">%</th>
                  <th className="px-2 py-2 w-20 text-right">Fim (ETA)</th>
                  <th className="px-2 py-2 w-16 text-right">Folga</th>
                </tr>
              </thead>
              <tbody>
                {visibleTasks.map((t) => {
                  const isCollapsed = Boolean(collapsedPhases[t.uid]);
                  const isSelected = editingTaskUid === t.uid;
                  return (
                    <tr
                      key={t.uid}
                      style={{ height: ROW_H }}
                      className={`border-b border-slate-100 transition-colors ${
                        t.isSummary
                          ? 'bg-slate-50/90 font-semibold text-slate-900'
                          : isSelected
                            ? 'bg-sky-50/70'
                            : 'hover:bg-slate-50/60 text-slate-800'
                      }`}
                    >
                      <td className="px-2.5 text-center text-[11px] text-slate-400 tabular-nums">
                        {t.id}
                      </td>
                      <td className="px-2.5 max-w-[260px]">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {t.isSummary ? (
                            <button
                              type="button"
                              onClick={() =>
                                setCollapsedPhases((prev) => ({ ...prev, [t.uid]: !prev[t.uid] }))
                              }
                              className="p-0.5 text-slate-500 hover:text-slate-900 cursor-pointer shrink-0"
                              aria-label={isCollapsed ? 'Expandir fase' : 'Recolher fase'}
                            >
                              {isCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                            </button>
                          ) : (
                            <span className="w-3.5 shrink-0 inline-flex justify-center">
                              {t.isMilestone ? (
                                <Flag size={11} className="text-[#b94f22]" />
                              ) : (
                                <span className="text-slate-300">·</span>
                              )}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => !t.isSummary && setEditingTaskUid(isSelected ? null : t.uid)}
                            className={`truncate text-left ${
                              t.isSummary ? 'cursor-default' : 'hover:text-[#3e83b8] cursor-pointer'
                            }`}
                            title={t.name}
                          >
                            {t.name}
                          </button>
                          {!t.isSummary && t.isCritical && (
                            <span className="shrink-0 text-[10px] font-semibold text-[#b94f22] ml-auto pl-1">
                              Crítico
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-2 text-right tabular-nums">
                        {t.isSummary || t.isMilestone ? (
                          <span className="text-slate-500">{t.isMilestone ? '0d' : `${t.durationDays}d`}</span>
                        ) : (
                          <input
                            type="number"
                            min={0}
                            max={365}
                            value={t.durationDays}
                            onChange={(e) =>
                              updateTask(t.uid, {
                                durationDays: Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            aria-label={`Duração de ${t.name}`}
                            className="w-12 text-right px-1.5 py-0.5 text-xs border border-transparent hover:border-slate-300 focus:border-[#3e83b8] focus:bg-white bg-transparent rounded tabular-nums"
                          />
                        )}
                      </td>

                      {showPertCols && (
                        <>
                          <td className="px-1 text-right tabular-nums">
                            {t.isSummary || t.isMilestone ? (
                              <span className="text-slate-300">—</span>
                            ) : (
                              <input
                                type="number"
                                min={0}
                                max={365}
                                value={t.pertOptDays ?? t.durationDays}
                                onChange={(e) =>
                                  updateTask(t.uid, { pertOptDays: Math.max(0, Number(e.target.value) || 0) })
                                }
                                className="w-10 text-right px-1 py-0.5 text-[11px] border border-slate-200 rounded bg-sky-50/40 tabular-nums"
                              />
                            )}
                          </td>
                          <td className="px-1 text-right tabular-nums">
                            {t.isSummary || t.isMilestone ? (
                              <span className="text-slate-300">—</span>
                            ) : (
                              <input
                                type="number"
                                min={0}
                                max={365}
                                value={t.pertExpDays ?? t.durationDays}
                                onChange={(e) =>
                                  updateTask(t.uid, { pertExpDays: Math.max(0, Number(e.target.value) || 0) })
                                }
                                className="w-10 text-right px-1 py-0.5 text-[11px] border border-slate-200 rounded bg-sky-50/40 tabular-nums"
                              />
                            )}
                          </td>
                          <td className="px-1 text-right tabular-nums">
                            {t.isSummary || t.isMilestone ? (
                              <span className="text-slate-300">—</span>
                            ) : (
                              <input
                                type="number"
                                min={0}
                                max={365}
                                value={t.pertPessDays ?? t.durationDays}
                                onChange={(e) =>
                                  updateTask(t.uid, { pertPessDays: Math.max(0, Number(e.target.value) || 0) })
                                }
                                className="w-10 text-right px-1 py-0.5 text-[11px] border border-slate-200 rounded bg-sky-50/40 tabular-nums"
                              />
                            )}
                          </td>
                        </>
                      )}

                      <td className="px-2 text-right tabular-nums">
                        {t.isSummary ? (
                          <span className="text-slate-700">{t.percentComplete}%</span>
                        ) : (
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step={10}
                            value={t.percentComplete}
                            onChange={(e) =>
                              updateTask(t.uid, {
                                percentComplete: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                              })
                            }
                            aria-label={`Progresso de ${t.name}`}
                            className="w-12 text-right px-1.5 py-0.5 text-xs border border-transparent hover:border-slate-300 focus:border-[#3e83b8] focus:bg-white bg-transparent rounded tabular-nums"
                          />
                        )}
                      </td>
                      <td className="px-2 text-right tabular-nums whitespace-nowrap text-slate-600">
                        {formatShortDate(t.finishDate)}
                      </td>
                      <td className="px-2 text-right tabular-nums whitespace-nowrap">
                        {t.isSummary ? (
                          <span className="text-slate-300">—</span>
                        ) : (
                          <span
                            className={
                              t.totalSlackDays <= 0
                                ? 'text-[#b94f22] font-semibold'
                                : 'text-slate-500'
                            }
                          >
                            {t.totalSlackDays}d
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Right Pane: Scrollable Gantt Timeline */}
          <div className="lg:w-[46%] xl:w-[50%] overflow-x-auto bg-white">
            <div style={{ width: timelineMeta.totalWidthPx, minWidth: '100%' }}>
              {/* Timeline Header (Months + Weeks) */}
              <div className="h-[52px] bg-slate-50 border-b border-slate-200 relative select-none">
                {/* Month Row */}
                <div className="h-[26px] border-b border-slate-200 relative">
                  {timelineMeta.months.map((m, idx) => (
                    <div
                      key={idx}
                      style={{ left: m.leftPx, width: m.widthPx }}
                      className="absolute top-0 bottom-0 px-2 flex items-center text-[11px] font-semibold text-slate-700 border-r border-slate-200/80 capitalize truncate"
                    >
                      {m.label}
                    </div>
                  ))}
                </div>
                {/* Week ticks */}
                <div className="h-[26px] relative">
                  {timelineMeta.weeks.map((w, idx) => (
                    <div
                      key={idx}
                      style={{ left: w.leftPx }}
                      className="absolute top-0 bottom-0 pl-1 flex items-center text-[10px] text-slate-400 border-l border-slate-200/60 tabular-nums"
                    >
                      {w.label}
                    </div>
                  ))}
                </div>
              </div>

              {/* Timeline Body */}
              <div
                className="relative"
                style={{ height: visibleTasks.length * ROW_H }}
              >
                {/* Vertical week gridlines */}
                {timelineMeta.weeks.map((w, idx) => (
                  <div
                    key={idx}
                    style={{ left: w.leftPx }}
                    className="absolute top-0 bottom-0 border-l border-slate-100 pointer-events-none"
                  />
                ))}

                {/* Today Line */}
                {timelineMeta.todayOffsetPx >= 0 &&
                  timelineMeta.todayOffsetPx <= timelineMeta.totalWidthPx && (
                    <div
                      style={{ left: timelineMeta.todayOffsetPx }}
                      className="absolute top-0 bottom-0 w-px bg-[#3e83b8] z-10 pointer-events-none"
                      title="Hoje"
                    >
                      <span className="absolute -top-0.5 -translate-x-1/2 bg-[#3e83b8] text-white text-[9px] font-semibold px-1 rounded-xs">
                        Hoje
                      </span>
                    </div>
                  )}

                {/* Client Target Delivery Deadline Line */}
                {timelineMeta.deadlineOffsetPx !== null &&
                  timelineMeta.deadlineOffsetPx >= 0 &&
                  timelineMeta.deadlineOffsetPx <= timelineMeta.totalWidthPx && (
                    <div
                      style={{ left: timelineMeta.deadlineOffsetPx }}
                      className="absolute top-0 bottom-0 w-px border-l border-dashed border-red-500 z-10 pointer-events-none"
                      title={`Prazo prometido ao cliente: ${project.targetDeliveryDate}`}
                    >
                      <span className="absolute bottom-1 -translate-x-1/2 bg-red-600 text-white text-[9px] font-semibold px-1 rounded-xs whitespace-nowrap">
                        Prazo Cliente
                      </span>
                    </div>
                  )}

                {/* Dependency Arrows SVG Layer */}
                <svg
                  className="absolute inset-0 pointer-events-none z-0"
                  width={timelineMeta.totalWidthPx}
                  height={visibleTasks.length * ROW_H}
                >
                  <defs>
                    <marker
                      id="pw-arrow-normal"
                      markerWidth="6"
                      markerHeight="6"
                      refX="5"
                      refY="3"
                      orient="auto"
                    >
                      <path d="M0,0 L6,3 L0,6 Z" fill="#94a3b8" />
                    </marker>
                    <marker
                      id="pw-arrow-critical"
                      markerWidth="6"
                      markerHeight="6"
                      refX="5"
                      refY="3"
                      orient="auto"
                    >
                      <path d="M0,0 L6,3 L0,6 Z" fill="#b94f22" />
                    </marker>
                  </defs>
                  {links.map((lnk) => {
                    const pRow = rowIndexMap.get(lnk.predUid);
                    const sRow = rowIndexMap.get(lnk.succUid);
                    const pBar = barCoordsMap.get(lnk.predUid);
                    const sBar = barCoordsMap.get(lnk.succUid);
                    if (pRow === undefined || sRow === undefined || !pBar || !sBar) return null;

                    const predTask = visibleTasks[pRow];
                    const succTask = visibleTasks[sRow];
                    const isCritLink = predTask?.isCritical && succTask?.isCritical;

                    const x1 = lnk.type === 3 ? pBar.left : pBar.right;
                    const y1 = pRow * ROW_H + ROW_H / 2;
                    const x2 = lnk.type === 0 ? sBar.right : sBar.left;
                    const y2 = sRow * ROW_H + ROW_H / 2;
                    const elbowX = x1 + 8;

                    const d =
                      x2 >= elbowX
                        ? `M ${x1} ${y1} L ${elbowX} ${y1} L ${elbowX} ${y2} L ${x2} ${y2}`
                        : `M ${x1} ${y1} L ${elbowX} ${y1} L ${elbowX} ${(y1 + y2) / 2} L ${x2 - 8} ${(y1 + y2) / 2} L ${x2 - 8} ${y2} L ${x2} ${y2}`;

                    return (
                      <path
                        key={lnk.uid}
                        d={d}
                        fill="none"
                        stroke={isCritLink ? '#b94f22' : '#cbd5e1'}
                        strokeWidth={isCritLink ? 1.5 : 1.1}
                        markerEnd={isCritLink ? 'url(#pw-arrow-critical)' : 'url(#pw-arrow-normal)'}
                      />
                    );
                  })}
                </svg>

                {/* Task Bars Layer */}
                {visibleTasks.map((t, idx) => {
                  const coords = barCoordsMap.get(t.uid) || { left: 0, right: 0, width: 0 };
                  const top = idx * ROW_H;

                  // Baseline ghost bar
                  let baseLeft: number | null = null;
                  let baseWidth: number | null = null;
                  if (t.baselineStart && t.baselineFinish && !t.isSummary && !t.isMilestone) {
                    baseLeft = Math.max(0, diffDays(timelineMeta.rangeStartIso, t.baselineStart) * pxPerDay);
                    baseWidth = Math.max(6, diffDays(t.baselineStart, t.baselineFinish) * pxPerDay);
                  }

                  return (
                    <div
                      key={t.uid}
                      style={{ top, height: ROW_H }}
                      className={`absolute left-0 right-0 border-b border-slate-100 ${
                        t.isSummary ? 'bg-slate-50/40' : ''
                      }`}
                    >
                      {/* Baseline 0 ghost bar */}
                      {baseLeft !== null && baseWidth !== null && (
                        <div
                          style={{ left: baseLeft, width: baseWidth, bottom: 5, height: 4 }}
                          className="absolute rounded-full bg-slate-300/80"
                          title={`Baseline 0: ${formatShortDate(t.baselineStart)} → ${formatShortDate(t.baselineFinish)}`}
                        />
                      )}

                      {t.isSummary ? (
                        /* Summary phase bracket bar */
                        <div
                          style={{ left: coords.left, width: Math.max(12, coords.width), top: 14, height: 10 }}
                          className="absolute rounded-xs bg-[#16263c]/85"
                          title={`${t.name}: ${formatShortDate(t.startDate)} → ${formatShortDate(t.finishDate)} (${t.percentComplete}%)`}
                        >
                          <div
                            style={{ width: `${t.percentComplete}%` }}
                            className="h-full bg-[#3e83b8] rounded-xs"
                          />
                        </div>
                      ) : t.isMilestone ? (
                        /* Milestone Diamond */
                        <button
                          type="button"
                          onClick={() => setEditingTaskUid(t.uid)}
                          style={{ left: coords.left - 6, top: 13 }}
                          className={`absolute w-3.5 h-3.5 rotate-45 cursor-pointer transition-transform hover:scale-125 ${
                            t.percentComplete >= 100
                              ? 'bg-emerald-600'
                              : t.isCritical
                                ? 'bg-[#b94f22]'
                                : 'bg-[#16263c]'
                          }`}
                          title={`${t.name} · ${formatShortDate(t.finishDate)}`}
                        />
                      ) : (
                        /* Regular Task Bar */
                        <button
                          type="button"
                          onClick={() => setEditingTaskUid(t.uid)}
                          style={{ left: coords.left, width: coords.width, top: 9, height: 19 }}
                          className={`absolute rounded-md overflow-hidden text-left cursor-pointer transition-opacity hover:opacity-90 ${
                            t.percentComplete >= 100
                              ? 'bg-emerald-600/90'
                              : t.isCritical
                                ? 'bg-[#b94f22]/90'
                                : 'bg-[#3e83b8]/85'
                          }`}
                          title={`${t.name} (${t.durationDays}d · ${t.percentComplete}%) · ${formatShortDate(t.startDate)} → ${formatShortDate(t.finishDate)} · Motor: ${t.startDriverReason}`}
                        >
                          {/* Progress Fill */}
                          <div
                            style={{ width: `${t.percentComplete}%` }}
                            className="h-full bg-black/25"
                          />
                          {coords.width >= 48 && (
                            <span className="absolute inset-0 px-1.5 flex items-center text-[10px] font-semibold text-white truncate tabular-nums">
                              {t.percentComplete}%
                            </span>
                          )}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Legend Strip */}
        <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-600">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-2 rounded-xs bg-[#b94f22]" /> Caminho Crítico (Folga 0d)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-2 rounded-xs bg-[#3e83b8]" /> Atividade Normal
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-2 rounded-xs bg-emerald-600" /> Concluída
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-1 rounded-full bg-slate-300" /> Baseline 0 (Cotado)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rotate-45 bg-[#b94f22]" /> Marco (Chegada / POD)
            </span>
          </div>
          <span className="text-slate-500">
            Clique numa atividade ou barra para editar dependências, calendário e custos reais.
          </span>
        </div>
      </div>

      {/* Task Detail Inspector Panel (Opens cleanly below when a task is selected) */}
      {editingTask && !editingTask.isSummary && (
        <TaskInspectorPanel
          task={editingTask}
          allTasks={leafTasks}
          links={project.links}
          onUpdate={(patch) => updateTask(editingTask.uid, patch)}
          onAddLink={addDependencyLink}
          onRemoveLink={removeDependencyLink}
          onDelete={() => deleteTask(editingTask.uid)}
          onClose={() => setEditingTaskUid(null)}
        />
      )}
    </div>
  );
};

interface TaskInspectorProps {
  task: ComputedProcurementTask;
  allTasks: ComputedProcurementTask[];
  links: ProcurementLink[];
  onUpdate: (patch: Partial<ProcurementTask>) => void;
  onAddLink: (predUid: number, succUid: number, type: 0 | 1 | 2 | 3, lagDays: number) => void;
  onRemoveLink: (linkUid: number) => void;
  onDelete: () => void;
  onClose: () => void;
}

const TaskInspectorPanel: React.FC<TaskInspectorProps> = ({
  task,
  allTasks,
  links,
  onUpdate,
  onAddLink,
  onRemoveLink,
  onDelete,
  onClose,
}) => {
  const [predUid, setPredUid] = useState<string>('');
  const [linkType, setLinkType] = useState<0 | 1 | 2 | 3>(1);
  const [lagDays, setLagDays] = useState<number>(0);

  const incomingLinks = links.filter((l) => l.succUid === task.uid);
  const linkLabels: Record<number, string> = { 1: 'FS (Fim-Início)', 3: 'SS (Início-Início)', 0: 'FF (Fim-Fim)', 2: 'SF' };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-3">
        <div>
          <p className="text-[11px] font-medium text-slate-500">
            Atividade #{task.id} · {PHASE_META[task.phase]?.label} · Motor: {task.startDriverReason}
          </p>
          <h4 className="text-sm font-bold text-[#16263c] mt-0.5">{task.name}</h4>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onDelete}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
          >
            <Trash2 size={13} />
            <span>Eliminar</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
            aria-label="Fechar detalhes"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
        <div className="lg:col-span-2">
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Nome da Atividade</label>
          <input
            type="text"
            value={task.name}
            onChange={(e) => onUpdate({ name: e.target.value })}
            className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Responsável</label>
          <input
            type="text"
            value={task.owner}
            onChange={(e) => onUpdate({ owner: e.target.value })}
            className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Calendário de Trabalho</label>
          <select
            value={task.calUid || 'cal-china-mz'}
            onChange={(e) => onUpdate({ calUid: e.target.value })}
            className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white"
          >
            <option value="cal-china-mz">China–Moçambique (Seg–Sex + Feriados)</option>
            <option value="cal-transito-24x7">Trânsito Marítimo/Aéreo (7d/sem)</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Categoria de Custo</label>
          <select
            value={task.costCategory || 'outros'}
            onChange={(e) => onUpdate({ costCategory: e.target.value as CostCategory })}
            className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white"
          >
            {(Object.keys(COST_CATEGORY_LABELS) as CostCategory[]).map((cat) => (
              <option key={cat} value={cat}>
                {COST_CATEGORY_LABELS[cat]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Custo Orçado (USD)</label>
          <input
            type="number"
            min={0}
            step="any"
            value={task.plannedCostUSD}
            onChange={(e) => onUpdate({ plannedCostUSD: Math.max(0, Number(e.target.value) || 0) })}
            className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs tabular-nums"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Custo Real Pago (USD)</label>
          <input
            type="number"
            min={0}
            step="any"
            value={task.actualCostUSD}
            onChange={(e) => onUpdate({ actualCostUSD: Math.max(0, Number(e.target.value) || 0) })}
            className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs tabular-nums"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Data Limite da Etapa (Opcional)</label>
          <input
            type="date"
            value={task.deadline ? task.deadline.slice(0, 10) : ''}
            onChange={(e) => onUpdate({ deadline: e.target.value || null })}
            className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs tabular-nums"
          />
        </div>
      </div>

      {/* Dependencies Editor */}
      <div className="border-t border-slate-100 pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <span className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5">
            <Link2 size={13} className="text-[#3e83b8]" />
            Dependências (Predecessoras que controlam o início desta etapa)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 mb-3">
          {incomingLinks.length === 0 ? (
            <span className="text-xs text-slate-400">Nenhuma predecessora definida (inicia com o projeto).</span>
          ) : (
            incomingLinks.map((lnk) => {
              const pred = allTasks.find((t) => t.uid === lnk.predUid);
              return (
                <span
                  key={lnk.uid}
                  className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 text-xs text-slate-700"
                >
                  <span>
                    #{pred?.id ?? '?'} {pred?.name.slice(0, 28) ?? 'Etapa'} ·{' '}
                    <strong>{linkLabels[lnk.type] || 'FS'}</strong>
                    {lnk.lagDays !== 0 ? ` (${lnk.lagDays > 0 ? `+${lnk.lagDays}d` : `${lnk.lagDays}d`})` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => onRemoveLink(lnk.uid)}
                    className="text-slate-400 hover:text-red-600 cursor-pointer"
                    aria-label="Remover dependência"
                  >
                    <X size={12} />
                  </button>
                </span>
              );
            })
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={predUid}
            onChange={(e) => setPredUid(e.target.value)}
            className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs bg-white min-w-[220px]"
          >
            <option value="">Selecionar predecessora...</option>
            {allTasks
              .filter((t) => t.uid !== task.uid)
              .map((t) => (
                <option key={t.uid} value={t.uid}>
                  #{t.id} · {t.name}
                </option>
              ))}
          </select>
          <select
            value={linkType}
            onChange={(e) => setLinkType(Number(e.target.value) as 0 | 1 | 2 | 3)}
            className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs bg-white"
          >
            <option value={1}>FS (Fim → Início)</option>
            <option value={3}>SS (Início → Início)</option>
            <option value={0}>FF (Fim → Fim)</option>
          </select>
          <input
            type="number"
            value={lagDays}
            onChange={(e) => setLagDays(Number(e.target.value) || 0)}
            placeholder="Lag (dias)"
            className="w-24 px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs tabular-nums"
            title="Dias de folga/espera (+lag) ou antecipação (-lead)"
          />
          <button
            type="button"
            onClick={() => {
              if (!predUid) return;
              onAddLink(Number(predUid), task.uid, linkType, lagDays);
              setPredUid('');
              setLagDays(0);
            }}
            className="px-3 py-1.5 rounded-lg bg-[#16263c] hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
          >
            Ligar
          </button>
        </div>
      </div>
    </div>
  );
};

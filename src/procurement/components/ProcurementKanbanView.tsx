import React, { useState } from 'react';
import { ArrowRight, CheckCircle2, AlertCircle, Clock, Flag } from 'lucide-react';
import {
  PHASE_META,
  type ComputedProcurementProject,
  type ComputedProcurementTask,
  type KanbanStatus,
  type ProcurementProject,
} from '../types';

interface ProcurementKanbanViewProps {
  computed: ComputedProcurementProject;
  onChangeProject: (next: ProcurementProject) => void;
}

const COLUMNS: { id: KanbanStatus; title: string; subtitle: string; headerAccent: string }[] = [
  {
    id: 'por_iniciar',
    title: 'Por Iniciar',
    subtitle: 'Aguardando predecessora ou arranque',
    headerAccent: 'text-slate-700',
  },
  {
    id: 'em_execucao',
    title: 'Em Execução',
    subtitle: 'Etapas activas em fábrica, trânsito ou DU',
    headerAccent: 'text-[#3e83b8]',
  },
  {
    id: 'bloqueado',
    title: 'Atenção / Bloqueado',
    subtitle: 'Requer acção comercial, pagamento ou documento',
    headerAccent: 'text-[#b94f22]',
  },
  {
    id: 'concluido',
    title: 'Concluído',
    subtitle: '100% finalizado e confirmado',
    headerAccent: 'text-emerald-700',
  },
];

function formatDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('pt-PT', { day: '2-digit', month: 'short' });
}

export const ProcurementKanbanView: React.FC<ProcurementKanbanViewProps> = ({
  computed,
  onChangeProject,
}) => {
  const { project, tasks } = computed;
  const [draggedUid, setDraggedUid] = useState<number | null>(null);
  const [dragOverCol, setDragOverCol] = useState<KanbanStatus | null>(null);

  const leafTasks = tasks.filter((t) => !t.isSummary);

  const moveTaskToColumn = (uid: number, targetStatus: KanbanStatus) => {
    const nextTasks = project.tasks.map((t) => {
      if (t.uid !== uid) return t;
      let nextPct = t.percentComplete;
      if (targetStatus === 'por_iniciar') nextPct = 0;
      else if (targetStatus === 'em_execucao') nextPct = t.percentComplete > 0 && t.percentComplete < 100 ? t.percentComplete : 50;
      else if (targetStatus === 'bloqueado') nextPct = t.percentComplete >= 100 ? 75 : t.percentComplete;
      else if (targetStatus === 'concluido') nextPct = 100;

      return {
        ...t,
        kanbanStatus: targetStatus,
        percentComplete: nextPct,
      };
    });

    onChangeProject({
      ...project,
      tasks: nextTasks,
      updatedAt: new Date().toISOString(),
    });
  };

  const renderCard = (t: ComputedProcurementTask) => {
    const col = t.effectiveKanbanStatus;
    const nextAction: { label: string; target: KanbanStatus } | null =
      col === 'por_iniciar'
        ? { label: 'Iniciar', target: 'em_execucao' }
        : col === 'em_execucao'
          ? { label: 'Concluir', target: 'concluido' }
          : col === 'bloqueado'
            ? { label: 'Retomar', target: 'em_execucao' }
            : null;

    return (
      <div
        key={t.uid}
        draggable
        onDragStart={() => setDraggedUid(t.uid)}
        onDragEnd={() => {
          setDraggedUid(null);
          setDragOverCol(null);
        }}
        className={`bg-white border rounded-lg p-3.5 space-y-2.5 cursor-grab active:cursor-grabbing transition-colors ${
          draggedUid === t.uid
            ? 'opacity-50 border-[#3e83b8]'
            : t.isCritical && col !== 'concluido'
              ? 'border-amber-200 hover:border-[#b94f22]'
              : 'border-slate-200 hover:border-slate-300'
        }`}
      >
        {/* Quiet 1-line kicker (Zero-pill discipline) */}
        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
          <span className="truncate">
            #{t.id} · {PHASE_META[t.phase]?.short}
          </span>
          {t.isCritical && col !== 'concluido' && (
            <span className="font-semibold text-[#b94f22] shrink-0">Caminho Crítico</span>
          )}
        </div>

        {/* Title */}
        <div className="flex items-start gap-1.5">
          {t.isMilestone && <Flag size={13} className="text-[#b94f22] shrink-0 mt-0.5" />}
          <h4 className="text-xs font-semibold text-slate-900 leading-snug">{t.name}</h4>
        </div>

        {/* Unboxed operational metadata */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500 tabular-nums">
          <span>{t.owner || 'Sem responsável'}</span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1">
            <Clock size={11} />
            ETA {formatDate(t.finishDate)}
          </span>
          <span aria-hidden="true">·</span>
          <span>Folga {t.totalSlackDays}d</span>
        </div>

        {/* Progress Bar */}
        <div className="space-y-1">
          <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
            <div
              style={{ width: `${t.percentComplete}%` }}
              className={`h-full transition-all ${
                col === 'concluido'
                  ? 'bg-emerald-600'
                  : col === 'bloqueado'
                    ? 'bg-[#b94f22]'
                    : 'bg-[#3e83b8]'
              }`}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] tabular-nums">
            <span className="text-slate-500">
              {t.plannedCostUSD > 0 ? `Orç. $${t.plannedCostUSD.toLocaleString('en-US')}` : `${t.durationDays}d`}
            </span>
            <span className="font-semibold text-slate-700">{t.percentComplete}%</span>
          </div>
        </div>

        {/* Functional Quick Actions */}
        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
          {col !== 'bloqueado' && col !== 'concluido' ? (
            <button
              type="button"
              onClick={() => moveTaskToColumn(t.uid, 'bloqueado')}
              className="text-[11px] font-medium text-slate-500 hover:text-[#b94f22] inline-flex items-center gap-1 cursor-pointer"
            >
              <AlertCircle size={12} />
              <span>Sinalizar bloqueio</span>
            </button>
          ) : col === 'concluido' ? (
            <span className="text-[11px] font-medium text-emerald-700 inline-flex items-center gap-1">
              <CheckCircle2 size={12} />
              <span>Concluído</span>
            </span>
          ) : (
            <span className="text-[11px] font-semibold text-[#b94f22]">Acção pendente</span>
          )}

          {nextAction && (
            <button
              type="button"
              onClick={() => moveTaskToColumn(t.uid, nextAction.target)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-100 hover:bg-[#16263c] hover:text-white text-slate-800 text-[11px] font-semibold transition-colors cursor-pointer"
            >
              <span>{nextAction.label}</span>
              <ArrowRight size={11} />
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
      {COLUMNS.map((col) => {
        const colTasks = leafTasks.filter((t) => t.effectiveKanbanStatus === col.id);
        const isOver = dragOverCol === col.id;
        return (
          <div
            key={col.id}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOverCol(col.id);
            }}
            onDragLeave={() => setDragOverCol((prev) => (prev === col.id ? null : prev))}
            onDrop={(e) => {
              e.preventDefault();
              if (draggedUid !== null) {
                moveTaskToColumn(draggedUid, col.id);
              }
              setDraggedUid(null);
              setDragOverCol(null);
            }}
            className={`rounded-xl border p-3.5 transition-colors min-h-[360px] ${
              isOver
                ? 'bg-sky-50/60 border-[#3e83b8]'
                : 'bg-slate-50/80 border-slate-200'
            }`}
          >
            <div className="flex items-baseline justify-between gap-2 pb-3 mb-3 border-b border-slate-200">
              <div>
                <h3 className={`text-xs font-bold ${col.headerAccent}`}>{col.title}</h3>
                <p className="text-[11px] text-slate-500 mt-0.5">{col.subtitle}</p>
              </div>
              <span className="text-xs font-bold text-slate-600 tabular-nums">{colTasks.length}</span>
            </div>

            <div className="space-y-2.5">
              {colTasks.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  Arraste uma atividade para esta coluna.
                </div>
              ) : (
                colTasks.map(renderCard)
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};

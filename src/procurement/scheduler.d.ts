export declare const PjConstraint: Readonly<{
  pjASAP: 0;
  pjALAP: 1;
  pjMSO: 2;
  pjMFO: 3;
  pjSNET: 4;
  pjSNLT: 5;
  pjFNET: 6;
  pjFNLT: 7;
}>;

export declare const PjTaskLinkType: Readonly<{
  pjFinishToFinish: 0;
  pjFinishToStart: 1;
  pjStartToFinish: 2;
  pjStartToStart: 3;
}>;

export declare const PjTaskLinkNames: Readonly<Record<number, string>>;

export interface SchedulerCalendarException {
  date: string; // YYYY-MM-DD
  working: boolean;
  name?: string;
  shifts?: [number, number][];
}

export interface SchedulerCalendarConfig {
  calUid: string;
  name: string;
  workingDays?: number[];
  shifts?: [number, number][];
  exceptions?: SchedulerCalendarException[];
}

export interface SchedulerTaskInput {
  uid: number;
  id: number;
  name: string;
  outlineLevel: number;
  parentUid?: number | null;
  wbs?: string;
  durationMins: number;
  percentComplete: number;
  isMilestone?: boolean;
  isActive?: boolean;
  fixedCost?: number;
  fixedCostAccrual?: number;
  calUid?: string | null;
  constraintType?: number;
  constraintDate?: string | null;
  deadline?: string | null;
  pertOptMins?: number | null;
  pertExpMins?: number | null;
  pertPessMins?: number | null;
  baselineStart?: string | null;
  baselineFinish?: string | null;
  baselineDurationMins?: number | null;
  baselineCost?: number | null;
  notes?: string;
  [key: string]: unknown;
}

export interface SchedulerLinkInput {
  uid: number;
  predUid: number;
  succUid: number;
  type: number; // 0=FF, 1=FS, 2=SF, 3=SS
  lagMins?: number;
}

export interface SchedulerTaskComputed extends SchedulerTaskInput {
  outlineNumber: string;
  isSummary: boolean;
  startDate: string;
  finishDate: string;
  earlyStart?: string;
  earlyFinish?: string;
  lateStart?: string;
  lateFinish?: string;
  isCritical: boolean;
  totalSlackMins: number;
  freeSlackMins: number;
  startSlackMins?: number;
  finishSlackMins?: number;
  deadlineMissed?: boolean;
  cost: number;
  actualCost: number;
  remainingCost: number;
  bcws: number;
  bcwp: number;
  acwp: number;
  sv: number;
  cv: number;
  spi: number;
  cpi: number;
  eac?: number;
  vac?: number;
  startVarianceMins?: number;
  finishVarianceMins?: number;
  durationVarianceMins?: number;
  costVarianceBaseline?: number;
  pertExpectedMins?: number;
  pertStdDevMins?: number;
  pertVarianceDaysSq?: number;
}

export interface SchedulerError {
  code: string;
  message: string;
  taskUid?: number;
  linkUid?: number;
}

export interface SchedulerStateInput {
  project: {
    uid: string;
    name: string;
    startDate: string;
    statusDate?: string;
    currentDate?: string;
    calUid?: string;
    hoursPerDay?: number;
    activeBaselineIndex?: number;
    criticalSlackLimitMins?: number;
    multipleCriticalPaths?: boolean;
    pertWeights?: { opt: number; exp: number; pess: number };
    [key: string]: unknown;
  };
  tasks: SchedulerTaskInput[];
  links: SchedulerLinkInput[];
  resources?: unknown[];
  assignments?: unknown[];
  calendars?: SchedulerCalendarConfig[];
}

export interface SchedulerStateOutput extends Omit<SchedulerStateInput, 'tasks'> {
  project: SchedulerStateInput['project'] & {
    finishDate?: string;
    percentComplete?: number;
    cost?: number;
    actualCost?: number;
  };
  tasks: SchedulerTaskComputed[];
  startDrivers: Record<string, {
    taskUid: number;
    primaryReason: string;
    predecessorDrivers?: unknown[];
    warnings?: string[];
  }>;
  pertSummary?: {
    criticalExpectedDays?: number;
    criticalStdDevDays?: number;
    p84Days?: number;
    p95Days?: number;
  };
  errors: SchedulerError[];
}

export declare function recalculateProject(projectState: SchedulerStateInput): SchedulerStateOutput;
export declare function exportToMspdiXml(state: SchedulerStateOutput): string;

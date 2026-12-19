export type AvailabilityStatus = 'available' | 'unavailable' | 'prefer_not';
export type DoubleMode = 'prefer' | 'neutral' | 'avoid';
export type SegmentType = 'Fundamental II' | 'Ensino Médio';
export type ActiveTab = 'grade' | 'turmas' | 'professores' | 'disciplinas' | 'config';
export type GradeViewMode = 'class' | 'teacher' | 'master';
export type PrintMode = 'current' | 'all-classes' | 'all-teachers';

export interface PeriodSlot {
  index: number;
  label: string;
  start: string;
  end: string;
  shift?: 'morning' | 'afternoon';
}

export interface SegmentScheduleConfig {
  breakAfterPeriod: number;
  breakStart: string;
  breakEnd: string;
  breakDurationMinutes: number;
  periods: PeriodSlot[];
}

export interface SolverWeights {
  teacherGap: number;
  doubleLesson: number;
  preferNot: number;
  splitSameDay: number;
  classHole: number;
  doubleAcrossBreak: number;
}

export interface SchoolConfig {
  name: string;
  days: string[];
  maxPeriods: number; // Morning max periods (e.g. 7)
  afternoonMaxPeriods: number; // Afternoon max periods (e.g. 2)
  breakAfterPeriod: number; // Fallback/default break position
  allowDoubleAcrossBreak: boolean;
  periods: PeriodSlot[]; // Default morning period slots (Ensino Médio reference)
  afternoonPeriods: PeriodSlot[]; // Afternoon period slots (1ª Tarde, 2ª Tarde)
  segmentSchedules: Record<SegmentType, SegmentScheduleConfig>;
  weights: SolverWeights;
}

export interface Subject {
  id: string;
  name: string;
  code: string;
  color: string;
  defaultMaxPerDay: number;
  defaultDouble: DoubleMode;
}

export interface Teacher {
  id: string;
  name: string;
  subjectIds: string[];
  maxWeeklyLessons: number;
  availability: AvailabilityStatus[][];
  segmentAvailability?: Partial<Record<SegmentType, AvailabilityStatus[][]>>;
}

export interface CurriculumItem {
  id: string;
  subjectId: string;
  teacherId: string;
  weeklyLessons: number;
  maxPerDay: number;
  doubleMode: DoubleMode;
}

export interface SchoolClass {
  id: string;
  name: string;
  segment: SegmentType;
  /** Opcional: usa os horários e o intervalo deste segmento (ex.: 9º Ano seguindo o Ensino Médio). A disponibilidade dos professores continua seguindo `segment`. */
  timingSegment?: SegmentType;
  periodsPerDay: number;
  dailyPeriods: number[]; // Morning periods per day
  afternoonPeriods: number[]; // Afternoon periods per day (e.g. [0,0,0,2,0] for 3ª Série EM)
  curriculum: CurriculumItem[];
}

export interface ScheduleCell {
  subjectId: string;
  teacherId: string;
  curriculumId: string;
  locked: boolean;
}

export type TimetableGrid = Record<string, (ScheduleCell | null)[][]>;

export interface UnplacedLesson {
  classId: string;
  subjectId: string;
  teacherId: string;
  curriculumId: string;
}

export interface TimetableData {
  school: SchoolConfig;
  subjects: Subject[];
  teachers: Teacher[];
  classes: SchoolClass[];
  schedule: TimetableGrid;
  unplaced: UnplacedLesson[];
}

export interface HardConflict {
  type: 'period_overflow' | 'teacher_unavailable' | 'max_per_day' | 'teacher_conflict';
  classId?: string;
  classIds?: string[];
  teacherId?: string;
  day: number;
  period: number;
  message: string;
}

export interface TeacherGapDetail {
  teacherId: string;
  teacherName: string;
  day: number;
  periods: number[];
}

export interface ValidationResult {
  errors: string[];
  warnings: string[];
  teacherLoad: Map<string, number>;
  teacherActiveSlots: Map<string, number>;
}

export interface ScheduleEvaluation {
  hardConflicts: HardConflict[];
  totalLessonsPlaced: number;
  totalLessonsExpected: number;
  unplacedCount: number;
  totalTeacherGaps: number;
  teacherGapDetails: TeacherGapDetail[];
  teacherGapCountById: Record<string, number>;
  desiredDoubles: number;
  satisfiedDoubles: number;
  missedDoubles: number;
  unwantedDoubles: number;
  splitSameDayCount: number;
  acrossBreakDoubles: number;
  preferNotUsed: number;
  classHoles: number;
  softPenalty: number;
  qualityScore: number;
}

export interface SolverBottleneck {
  classId: string;
  subjectId: string;
  teacherId: string;
  curriculumId: string;
  failCount: number;
}

export interface SolverProgress {
  phase: 'feasibility' | 'gaps' | 'optimizing';
  attempt: number;
  bestUnplaced: number;
  currentUnplaced: number;
  bestGaps: number | null;
  currentGaps: number | null;
  elapsedMs: number;
  maxTimeMs: number;
  bottlenecks: SolverBottleneck[];
}

export interface GenerationOptions {
  keepLocked?: boolean;
  restarts?: number;
  saIterations?: number;
  seed?: number;
  untilZeroUnplaced?: boolean;
  untilZeroGaps?: boolean;
  maxTimeMs?: number;
  maxAttempts?: number;
}

export interface GenerationResult {
  schedule: TimetableGrid;
  unplaced: UnplacedLesson[];
  evaluation: ScheduleEvaluation;
  elapsedMs: number;
  attempts?: number;
  stoppedEarly?: boolean;
  bottlenecks?: SolverBottleneck[];
}

export interface ManualSwapCheck {
  valid: boolean;
  hardReasons: string[];
  softWarnings: string[];
}

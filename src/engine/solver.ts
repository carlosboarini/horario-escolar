import type {
  AvailabilityStatus,
  GenerationOptions,
  GenerationResult,
  HardConflict,
  ManualSwapCheck,
  PeriodSlot,
  ScheduleCell,
  ScheduleEvaluation,
  SchoolClass,
  SchoolConfig,
  SegmentScheduleConfig,
  SegmentType,
  SolverBottleneck,
  SolverProgress,
  Teacher,
  TeacherGapDetail,
  TimetableData,
  TimetableGrid,
  UnplacedLesson,
  ValidationResult,
} from '../types/timetable';

function createRng(seed: number): () => number {
  let s = (seed >>> 0) || 123456789;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getTotalPeriods(school: SchoolConfig): number {
  return (school.maxPeriods || 7) + (school.afternoonMaxPeriods || 0);
}

export function getSegmentSchedule(school: SchoolConfig, segment: SegmentType): SegmentScheduleConfig {
  const seg = school.segmentSchedules?.[segment];
  if (seg) return seg;
  return {
    breakAfterPeriod: school.breakAfterPeriod || 3,
    breakStart: segment === 'Fundamental II' ? '09:00' : '09:50',
    breakEnd: segment === 'Fundamental II' ? '09:30' : '10:20',
    breakDurationMinutes: 30,
    periods: school.periods,
  };
}

export function getPeriodLabel(school: SchoolConfig, periodIdx: number, segment?: SegmentType): PeriodSlot {
  const morningMax = school.maxPeriods;
  if (periodIdx < morningMax) {
    if (segment) {
      const segP = school.segmentSchedules?.[segment]?.periods?.[periodIdx];
      if (segP) return segP;
    }
    return school.periods[periodIdx] ?? { index: periodIdx, label: `${periodIdx + 1}ª Aula`, start: '', end: '', shift: 'morning' };
  }
  const aftIdx = periodIdx - morningMax;
  return (
    school.afternoonPeriods?.[aftIdx] ?? {
      index: periodIdx,
      label: `${aftIdx + 1}ª Tarde`,
      start: '',
      end: '',
      shift: 'afternoon',
    }
  );
}

export function getTeacherAvailability(
  teacher: Teacher | undefined,
  dayIdx: number,
  periodIdx: number,
  segment?: SegmentType,
): AvailabilityStatus {
  if (!teacher) return 'available';
  if (segment) {
    const segRow = teacher.segmentAvailability?.[segment]?.[dayIdx];
    if (segRow && periodIdx < segRow.length && segRow[periodIdx]) {
      return segRow[periodIdx];
    }
  }
  if (!teacher.availability) return 'available';
  const row = teacher.availability[dayIdx];
  if (!row || periodIdx >= row.length) return 'available';
  return row[periodIdx] || 'available';
}

export function getClassTimingSegment(cls: Pick<SchoolClass, 'segment' | 'timingSegment'>): SegmentType {
  return cls.timingSegment ?? cls.segment;
}

export function getTeacherTimingSegments(classes: SchoolClass[], teacherId: string): SegmentType[] {
  let hasFund = false;
  let hasEM = false;
  for (const cls of classes) {
    for (const item of cls.curriculum) {
      if (item.teacherId === teacherId && (Number(item.weeklyLessons) || 0) > 0) {
        if (getClassTimingSegment(cls) === 'Fundamental II') hasFund = true;
        else hasEM = true;
      }
    }
  }
  const segs: SegmentType[] = [];
  if (hasFund) segs.push('Fundamental II');
  if (hasEM) segs.push('Ensino Médio');
  return segs;
}

export function getTeacherSegments(classes: SchoolClass[], teacherId: string): SegmentType[] {
  let hasFund = false;
  let hasEM = false;
  for (const cls of classes) {
    for (const item of cls.curriculum) {
      if (item.teacherId === teacherId && (Number(item.weeklyLessons) || 0) > 0) {
        if (cls.segment === 'Fundamental II') hasFund = true;
        else hasEM = true;
      }
    }
  }
  const segs: SegmentType[] = [];
  if (hasFund) segs.push('Fundamental II');
  if (hasEM) segs.push('Ensino Médio');
  return segs;
}

export function getTeacherActiveSlotMask(
  classes: SchoolClass[],
  teacherId: string,
  numDays: number,
  morningMax: number,
  afternoonMax: number,
): { hasAssignments: boolean; mask: Uint8Array[] } {
  const totalPeriods = morningMax + afternoonMax;
  const mask = Array.from({ length: numDays }, () => new Uint8Array(totalPeriods));
  let hasAssignments = false;
  for (const cls of classes) {
    const teachesClass = cls.curriculum.some(
      (item) => item.teacherId === teacherId && (Number(item.weeklyLessons) || 0) > 0,
    );
    if (!teachesClass) continue;
    hasAssignments = true;
    const segBit = cls.segment === 'Fundamental II' ? 1 : 2;
    for (let d = 0; d < numDays; d++) {
      for (let p = 0; p < totalPeriods; p++) {
        if (isClassSlotActive(cls, d, p, morningMax, afternoonMax)) {
          mask[d][p] |= segBit;
        }
      }
    }
  }
  return { hasAssignments, mask };
}

export function doSegmentPeriodTimesDiffer(school: SchoolConfig, periodIdx: number): boolean {
  if (periodIdx >= school.maxPeriods) return false;
  const fundP = getPeriodLabel(school, periodIdx, 'Fundamental II');
  const emP = getPeriodLabel(school, periodIdx, 'Ensino Médio');
  return fundP.start !== emP.start || fundP.end !== emP.end;
}

export interface PeriodTimeEntry {
  segment?: SegmentType;
  tag?: string;
  start: string;
  end: string;
}

export function getTeacherPeriodTimeLines(
  school: SchoolConfig,
  periodIdx: number,
  segments: SegmentType[],
): { label: string; entries: PeriodTimeEntry[] } {
  if (periodIdx >= school.maxPeriods) {
    const aft = getPeriodLabel(school, periodIdx);
    return {
      label: aft.label,
      entries: aft.start ? [{ start: aft.start, end: aft.end }] : [],
    };
  }

  if (segments.length === 1) {
    const seg = segments[0];
    const pInfo = getPeriodLabel(school, periodIdx, seg);
    return {
      label: pInfo.label,
      entries: pInfo.start ? [{ segment: seg, start: pInfo.start, end: pInfo.end }] : [],
    };
  }

  const fundP = getPeriodLabel(school, periodIdx, 'Fundamental II');
  const emP = getPeriodLabel(school, periodIdx, 'Ensino Médio');
  if (fundP.start === emP.start && fundP.end === emP.end) {
    return {
      label: emP.label || fundP.label,
      entries: emP.start ? [{ start: emP.start, end: emP.end }] : [],
    };
  }

  const entries: PeriodTimeEntry[] = [
    { segment: 'Ensino Médio', tag: 'EM', start: emP.start, end: emP.end },
    { segment: 'Fundamental II', tag: 'Fund. II', start: fundP.start, end: fundP.end },
  ];
  entries.sort((a, b) => a.start.localeCompare(b.start));

  return {
    label: emP.label || fundP.label,
    entries,
  };
}

export function getClassDayPeriods(
  cls: SchoolClass,
  dayIdx: number,
  morningMax: number,
): number {
  const raw =
    Array.isArray(cls.dailyPeriods) && cls.dailyPeriods[dayIdx] !== undefined
      ? Number(cls.dailyPeriods[dayIdx])
      : Number(cls.periodsPerDay || morningMax);
  return Math.max(0, Math.min(raw || 0, morningMax));
}

export function getClassDailyPeriodsArray(
  cls: SchoolClass,
  numDays: number,
  morningMax: number,
): number[] {
  return Array.from({ length: numDays }, (_, d) => getClassDayPeriods(cls, d, morningMax));
}

export function getClassAfternoonDayPeriods(
  cls: SchoolClass,
  dayIdx: number,
  afternoonMax: number,
): number {
  if (afternoonMax <= 0) return 0;
  const raw =
    Array.isArray(cls.afternoonPeriods) && cls.afternoonPeriods[dayIdx] !== undefined
      ? Number(cls.afternoonPeriods[dayIdx])
      : 0;
  return Math.max(0, Math.min(raw || 0, afternoonMax));
}

export function getClassAfternoonPeriodsArray(
  cls: SchoolClass,
  numDays: number,
  afternoonMax: number,
): number[] {
  return Array.from({ length: numDays }, (_, d) => getClassAfternoonDayPeriods(cls, d, afternoonMax));
}

export function isClassSlotActive(
  cls: SchoolClass,
  dayIdx: number,
  periodIdx: number,
  morningMax: number,
  afternoonMax: number,
): boolean {
  if (periodIdx < morningMax) {
    return periodIdx < getClassDayPeriods(cls, dayIdx, morningMax);
  }
  const aftIdx = periodIdx - morningMax;
  return aftIdx < getClassAfternoonDayPeriods(cls, dayIdx, afternoonMax);
}

export function getClassWeeklyCapacity(
  cls: SchoolClass,
  numDays: number,
  morningMax: number,
  afternoonMax = 0,
): number {
  let sum = 0;
  for (let d = 0; d < numDays; d++) {
    sum += getClassDayPeriods(cls, d, morningMax);
    sum += getClassAfternoonDayPeriods(cls, d, afternoonMax);
  }
  return sum;
}

export function createEmptySchedule(
  classes: SchoolClass[],
  numDays: number,
  totalPeriods: number,
): TimetableGrid {
  const out: TimetableGrid = {};
  for (const cls of classes) {
    out[cls.id] = Array.from({ length: numDays }, () =>
      new Array<ScheduleCell | null>(totalPeriods).fill(null),
    );
  }
  return out;
}

export function cloneSchedule(
  schedule: TimetableGrid | null | undefined,
  classes: SchoolClass[],
  numDays: number,
  totalPeriods: number,
): TimetableGrid {
  const out: TimetableGrid = {};
  for (const cls of classes) {
    const src = schedule?.[cls.id];
    out[cls.id] = Array.from({ length: numDays }, (_, d) =>
      Array.from({ length: totalPeriods }, (_, p) => {
        const cell = src?.[d]?.[p] ?? null;
        return cell ? { ...cell } : null;
      }),
    );
  }
  return out;
}

export function validateInputs(data: TimetableData): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const numDays = data.school.days.length;
  const morningMax = data.school.maxPeriods;
  const afternoonMax = data.school.afternoonMaxPeriods || 0;
  const totalPeriods = morningMax + afternoonMax;

  const teacherMap = new Map(data.teachers.map((t) => [t.id, t]));
  const subjectMap = new Map(data.subjects.map((s) => [s.id, s]));

  if (data.classes.length === 0) {
    errors.push('Cadastre pelo menos uma turma antes de gerar o horário.');
  }
  if (data.teachers.length === 0) {
    errors.push('Cadastre pelo menos um professor antes de gerar o horário.');
  }

  const teacherLoad = new Map<string, number>();
  const teacherActiveSlots = new Map<string, number>();
  // Track which (d, p) slots are active per segment (bit 1 = Fund II, bit 2 = EM) for each teacher
  const teacherSlotSegMask = new Map<string, Uint8Array[]>();

  for (const cls of data.classes) {
    const clsCapacity = getClassWeeklyCapacity(cls, numDays, morningMax, afternoonMax);
    const segBit = cls.segment === 'Fundamental II' ? 1 : 2;
    let clsTotal = 0;

    for (const item of cls.curriculum) {
      const weekly = Number(item.weeklyLessons) || 0;
      if (weekly <= 0) continue;
      clsTotal += weekly;

      const subjName = subjectMap.get(item.subjectId)?.name ?? item.subjectId;
      const maxPerDay = Math.max(1, Number(item.maxPerDay) || 2);

      if (!item.teacherId || !teacherMap.has(item.teacherId)) {
        errors.push(`Turma ${cls.name}: a disciplina "${subjName}" está sem professor atribuído.`);
        continue;
      }

      const teacher = teacherMap.get(item.teacherId)!;
      teacherLoad.set(teacher.id, (teacherLoad.get(teacher.id) ?? 0) + weekly);

      let mask = teacherSlotSegMask.get(teacher.id);
      if (!mask) {
        mask = Array.from({ length: numDays }, () => new Uint8Array(totalPeriods));
        teacherSlotSegMask.set(teacher.id, mask);
      }

      let maxPossibleInClass = 0;
      for (let d = 0; d < numDays; d++) {
        let dayAvail = 0;
        for (let p = 0; p < totalPeriods; p++) {
          if (!isClassSlotActive(cls, d, p, morningMax, afternoonMax)) continue;
          mask[d][p] |= segBit;
          if (getTeacherAvailability(teacher, d, p, cls.segment) !== 'unavailable') dayAvail++;
        }
        if (dayAvail > 0) maxPossibleInClass += Math.min(dayAvail, maxPerDay);
      }

      if (weekly > maxPossibleInClass) {
        errors.push(
          `Impossível alocar ${weekly} aulas de ${subjName} em ${cls.name}: ${teacher.name} comporta no máximo ${maxPossibleInClass} aula(s) com limite de ${maxPerDay}/dia e sua disponibilidade.`,
        );
      }
    }

    if (clsTotal > clsCapacity) {
      errors.push(
        `Turma ${cls.name} tem ${clsTotal} aulas na matriz, mas possui apenas ${clsCapacity} tempos semanais configurados.`,
      );
    } else if (clsTotal < clsCapacity && clsTotal > 0) {
      warnings.push(
        `Turma ${cls.name} tem ${clsTotal} de ${clsCapacity} tempos preenchidos (${clsCapacity - clsTotal} tempo(s) vago(s)).`,
      );
    }
  }

  for (const teacher of data.teachers) {
    const load = teacherLoad.get(teacher.id) ?? 0;
    const mask = teacherSlotSegMask.get(teacher.id);
    let availCount = 0;
    for (let d = 0; d < numDays; d++) {
      for (let p = 0; p < totalPeriods; p++) {
        const bits = mask ? mask[d][p] : 3;
        if (bits === 0) continue;
        const okFund = (bits & 1) !== 0 && getTeacherAvailability(teacher, d, p, 'Fundamental II') !== 'unavailable';
        const okEM = (bits & 2) !== 0 && getTeacherAvailability(teacher, d, p, 'Ensino Médio') !== 'unavailable';
        if (okFund || okEM) availCount++;
      }
    }
    teacherActiveSlots.set(teacher.id, availCount);

    if (load > availCount) {
      errors.push(
        `${teacher.name} tem ${load} aulas atribuídas, mas apenas ${availCount} horário(s) disponível(is) nos turnos das suas turmas.`,
      );
    } else if (availCount - load <= 1 && load >= 6) {
      warnings.push(
        `${teacher.name} tem folga muito apertada (${load} aulas para ${availCount} horários disponíveis).`,
      );
    }
    if (teacher.maxWeeklyLessons && load > teacher.maxWeeklyLessons) {
      warnings.push(
        `${teacher.name} excedeu a carga máxima semanal informada (${load}/${teacher.maxWeeklyLessons} aulas).`,
      );
    }
  }

  return { errors, warnings, teacherLoad, teacherActiveSlots };
}

export function evaluateSchedule(
  data: TimetableData,
  schedule: TimetableGrid,
): ScheduleEvaluation {
  const numDays = data.school.days.length;
  const morningMax = data.school.maxPeriods;
  const afternoonMax = data.school.afternoonMaxPeriods || 0;
  const totalPeriods = morningMax + afternoonMax;
  const allowAcrossBreak = Boolean(data.school.allowDoubleAcrossBreak);
  const weights = data.school.weights;

  const teacherMap = new Map(data.teachers.map((t) => [t.id, t]));
  const hardConflicts: HardConflict[] = [];
  let preferNotUsed = 0;
  let classHoles = 0;
  let totalLessonsPlaced = 0;
  let totalLessonsExpected = 0;

  for (const cls of data.classes) {
    for (const item of cls.curriculum) {
      totalLessonsExpected += Number(item.weeklyLessons) || 0;
    }
  }

  const teacherOcc = new Map<string, string[][][]>();
  for (const t of data.teachers) {
    teacherOcc.set(
      t.id,
      Array.from({ length: numDays }, () =>
        Array.from({ length: totalPeriods }, () => []),
      ),
    );
  }

  let desiredDoubles = 0;
  let satisfiedDoubles = 0;
  let unwantedDoubles = 0;
  let splitSameDayCount = 0;
  let acrossBreakDoubles = 0;

  for (const cls of data.classes) {
    const grid = schedule[cls.id] ?? [];
    const currById = new Map(cls.curriculum.map((i) => [i.id, i]));
    const breakAfter = getSegmentSchedule(data.school, getClassTimingSegment(cls)).breakAfterPeriod;

    for (const item of cls.curriculum) {
      if (item.doubleMode === 'prefer' && item.weeklyLessons >= 2) {
        desiredDoubles += Math.floor(item.weeklyLessons / 2);
      }
    }

    for (let d = 0; d < numDays; d++) {
      const row = grid[d] ?? [];
      let mFirst = -1;
      let mLast = -1;
      let mFilled = 0;
      let aFirst = -1;
      let aLast = -1;
      let aFilled = 0;
      const currPositions = new Map<string, number[]>();

      for (let p = 0; p < totalPeriods; p++) {
        const cell = row[p];
        if (!cell) continue;
        totalLessonsPlaced++;

        if (p < morningMax) {
          mFilled++;
          if (mFirst === -1) mFirst = p;
          mLast = p;
        } else {
          aFilled++;
          if (aFirst === -1) aFirst = p;
          aLast = p;
        }

        if (!isClassSlotActive(cls, d, p, morningMax, afternoonMax)) {
          const pLbl = getPeriodLabel(data.school, p, getClassTimingSegment(cls)).label;
          hardConflicts.push({
            type: 'period_overflow',
            classId: cls.id,
            day: d,
            period: p,
            message: `${cls.name}: aula alocada em horário inativo (${data.school.days[d]}, ${pLbl}).`,
          });
        }

        const teacher = teacherMap.get(cell.teacherId);
        if (teacher) {
          teacherOcc.get(teacher.id)?.[d][p].push(cls.id);
          const av = getTeacherAvailability(teacher, d, p, cls.segment);
          if (av === 'unavailable') {
            const pLbl = getPeriodLabel(data.school, p, getClassTimingSegment(cls)).label;
            hardConflicts.push({
              type: 'teacher_unavailable',
              classId: cls.id,
              teacherId: teacher.id,
              day: d,
              period: p,
              message: `${teacher.name} está indisponível em ${data.school.days[d]} (${pLbl}).`,
            });
          } else if (av === 'prefer_not') {
            preferNotUsed++;
          }
        }

        const key = cell.curriculumId || cell.subjectId;
        const arr = currPositions.get(key) ?? [];
        arr.push(p);
        currPositions.set(key, arr);
      }

      if (mFirst !== -1) classHoles += mLast - mFirst + 1 - mFilled;
      if (aFirst !== -1) classHoles += aLast - aFirst + 1 - aFilled;

      for (const [key, positions] of currPositions.entries()) {
        const item = currById.get(key) ?? cls.curriculum.find((i) => i.subjectId === key);
        const maxPerDay = item ? Math.max(1, Number(item.maxPerDay) || 2) : 2;
        const doubleMode = item?.doubleMode ?? 'neutral';

        if (positions.length > maxPerDay) {
          hardConflicts.push({
            type: 'max_per_day',
            classId: cls.id,
            day: d,
            period: positions[positions.length - 1],
            message: `${cls.name}: excedeu o limite de ${maxPerDay} aula(s)/dia em ${data.school.days[d]}.`,
          });
        }

        if (positions.length >= 2) {
          let i = 0;
          let consecutivePairs = 0;
          while (i < positions.length - 1) {
            const pA = positions[i];
            const pB = positions[i + 1];
            const sameShift = (pA < morningMax && pB < morningMax) || (pA >= morningMax && pB >= morningMax);
            if (pB === pA + 1 && sameShift) {
              consecutivePairs++;
              if (pA < morningMax && breakAfter > 0 && pA + 1 === breakAfter && !allowAcrossBreak) {
                acrossBreakDoubles++;
              }
              i += 2;
            } else {
              i += 1;
            }
          }
          for (let k = 0; k < positions.length - 1; k++) {
            const pA = positions[k];
            const pB = positions[k + 1];
            const sameShift = (pA < morningMax && pB < morningMax) || (pA >= morningMax && pB >= morningMax);
            if (!sameShift || pB > pA + 1) splitSameDayCount++;
          }
          if (doubleMode === 'prefer') satisfiedDoubles += consecutivePairs;
          else if (doubleMode === 'avoid') unwantedDoubles += consecutivePairs;
        }
      }
    }
  }

  // Teacher conflicts & teacher gaps (computed independently per shift: Morning and Afternoon!)
  let totalTeacherGaps = 0;
  const teacherGapDetails: TeacherGapDetail[] = [];
  const teacherGapCountById: Record<string, number> = {};

  for (const teacher of data.teachers) {
    const occ = teacherOcc.get(teacher.id)!;
    let tGaps = 0;
    for (let d = 0; d < numDays; d++) {
      for (let p = 0; p < totalPeriods; p++) {
        const classesHere = occ[d][p];
        if (classesHere.length > 1) {
          const pLbl = getPeriodLabel(data.school, p).label;
          hardConflicts.push({
            type: 'teacher_conflict',
            teacherId: teacher.id,
            classIds: classesHere,
            day: d,
            period: p,
            message: `Conflito: ${teacher.name} em ${classesHere.length} turmas ao mesmo tempo (${data.school.days[d]}, ${pLbl}).`,
          });
        }
      }

      const gapPeriods: number[] = [];
      const shifts: [number, number][] = [[0, morningMax]];
      if (afternoonMax > 0) shifts.push([morningMax, totalPeriods]);

      for (const [startP, endP] of shifts) {
        let firstP = -1;
        let lastP = -1;
        for (let p = startP; p < endP; p++) {
          if (occ[d][p].length >= 1) {
            if (firstP === -1) firstP = p;
            lastP = p;
          }
        }
        if (firstP !== -1 && lastP > firstP) {
          for (let p = firstP + 1; p < lastP; p++) {
            if (occ[d][p].length === 0) {
              gapPeriods.push(p);
              tGaps++;
            }
          }
        }
      }

      if (gapPeriods.length > 0) {
        teacherGapDetails.push({
          teacherId: teacher.id,
          teacherName: teacher.name,
          day: d,
          periods: gapPeriods,
        });
      }
    }
    teacherGapCountById[teacher.id] = tGaps;
    totalTeacherGaps += tGaps;
  }

  const missedDoubles = Math.max(0, desiredDoubles - satisfiedDoubles);
  const softPenalty =
    totalTeacherGaps * weights.teacherGap +
    missedDoubles * weights.doubleLesson +
    unwantedDoubles * weights.doubleLesson +
    preferNotUsed * weights.preferNot +
    splitSameDayCount * weights.splitSameDay +
    classHoles * weights.classHole +
    acrossBreakDoubles * weights.doubleAcrossBreak;

  const unplacedCount = Math.max(0, totalLessonsExpected - totalLessonsPlaced);
  const doubleRatioPenalty = desiredDoubles > 0 ? (missedDoubles / desiredDoubles) * 18 : 0;
  let qualityScore = 100;
  qualityScore -= hardConflicts.length * 25;
  qualityScore -= unplacedCount * 15;
  qualityScore -= totalTeacherGaps * 4.5;
  qualityScore -= doubleRatioPenalty;
  qualityScore -= unwantedDoubles * 2;
  qualityScore -= splitSameDayCount * 2;
  qualityScore -= preferNotUsed * 1.0;
  qualityScore -= classHoles * 3;
  qualityScore -= acrossBreakDoubles * 1.2;
  qualityScore = Math.max(0, Math.min(100, Math.round(qualityScore)));

  return {
    hardConflicts,
    totalLessonsPlaced,
    totalLessonsExpected,
    unplacedCount,
    totalTeacherGaps,
    teacherGapDetails,
    teacherGapCountById,
    desiredDoubles,
    satisfiedDoubles,
    missedDoubles,
    unwantedDoubles,
    splitSameDayCount,
    acrossBreakDoubles,
    preferNotUsed,
    classHoles,
    softPenalty,
    qualityScore,
  };
}

interface InternalCurrItem {
  id: number;
  origId: string;
  classIdx: number;
  classId: string;
  segIdx: 0 | 1; // 0 = Fundamental II, 1 = Ensino Médio
  subjectId: string;
  teacherIdx: number;
  teacherId: string;
  weeklyLessons: number;
  maxPerDay: number;
  doubleMode: 'prefer' | 'neutral' | 'avoid';
}

interface SolverState {
  grid: Int16Array[];
  locked: Uint8Array[];
  teacherBusy: Int16Array[];
  dayCurrCount: Int8Array;
}

export interface TimetableSolverSession {
  runFeasibilityAttempt(): {
    attempt: number;
    currentUnplaced: number;
    bestUnplaced: number;
    currentGaps: number | null;
    bestGaps: number | null;
    done: boolean;
  };
  getProgress(phase?: 'feasibility' | 'gaps' | 'optimizing'): SolverProgress;
  finalize(stoppedEarly?: boolean): GenerationResult;
  getBestUnplaced(): number;
  getBestGaps(): number | null;
  getAttempt(): number;
}

export function createTimetableSolverSession(
  data: TimetableData,
  options: GenerationOptions = {},
): TimetableSolverSession {
  const startTime = Date.now();
  const keepLocked = options.keepLocked !== false;
  const untilZeroUnplaced = options.untilZeroUnplaced !== false;
  const untilZeroGaps = options.untilZeroGaps !== false;
  const restarts = options.restarts ?? 10;
  const saIterations = options.saIterations ?? 36000;
  const maxTimeMs = options.maxTimeMs ?? (untilZeroUnplaced || untilZeroGaps ? 30000 : 0);
  const maxAttempts = options.maxAttempts ?? 0;
  const seed = options.seed ?? Math.floor(Math.random() * 1e9);
  const rng = createRng(seed);

  const numDays = data.school.days.length;
  const morningMax = data.school.maxPeriods;
  const afternoonMax = data.school.afternoonMaxPeriods || 0;
  const totalPeriods = morningMax + afternoonMax;
  const allowAcrossBreak = Boolean(data.school.allowDoubleAcrossBreak);
  const weights = data.school.weights;

  const classes = data.classes;
  const teachers = data.teachers;
  const numClasses = classes.length;
  const numTeachers = teachers.length;
  const teacherIdxById = new Map(teachers.map((t, i) => [t.id, i]));

  const classBreakAfter: number[] = classes.map(
    (c) => getSegmentSchedule(data.school, getClassTimingSegment(c)).breakAfterPeriod,
  );

  // Fast slot-activity mask per class: classSlotActive[cIdx][d * totalPeriods + p] = 1 | 0
  const classSlotActive: Uint8Array[] = classes.map((cls) => {
    const mask = new Uint8Array(numDays * totalPeriods);
    for (let d = 0; d < numDays; d++) {
      for (let p = 0; p < totalPeriods; p++) {
        if (isClassSlotActive(cls, d, p, morningMax, afternoonMax)) {
          mask[d * totalPeriods + p] = 1;
        }
      }
    }
    return mask;
  });

  const classValidSlots: number[][] = classSlotActive.map((mask) => {
    const slots: number[] = [];
    for (let s = 0; s < mask.length; s++) {
      if (mask[s] === 1) slots.push(s);
    }
    return slots;
  });

  const classSegIdx = new Uint8Array(numClasses);
  for (let cIdx = 0; cIdx < numClasses; cIdx++) {
    classSegIdx[cIdx] = classes[cIdx].segment === 'Fundamental II' ? 0 : 1;
  }

  const SEG_LIST: [SegmentType, SegmentType] = ['Fundamental II', 'Ensino Médio'];
  const teacherAvail: Uint8Array[][][] = teachers.map((t) =>
    SEG_LIST.map((seg) =>
      Array.from({ length: numDays }, (_, d) => {
        const row = new Uint8Array(totalPeriods);
        for (let p = 0; p < totalPeriods; p++) {
          const st = getTeacherAvailability(t, d, p, seg);
          row[p] = st === 'unavailable' ? 0 : st === 'prefer_not' ? 2 : 1;
        }
        return row;
      }),
    ),
  );

  const currItems: InternalCurrItem[] = [];
  const currIdxById = new Map<string, number>();
  const teacherSegMask = new Uint8Array(numTeachers);
  for (let cIdx = 0; cIdx < numClasses; cIdx++) {
    const cls = classes[cIdx];
    const segIdx: 0 | 1 = cls.segment === 'Fundamental II' ? 0 : 1;
    for (const item of cls.curriculum) {
      const weekly = Number(item.weeklyLessons) || 0;
      if (weekly <= 0) continue;
      const tIdx = teacherIdxById.get(item.teacherId);
      if (tIdx === undefined) continue;
      teacherSegMask[tIdx] |= segIdx === 0 ? 1 : 2;
      const id = currItems.length;
      currIdxById.set(item.id, id);
      currItems.push({
        id,
        origId: item.id,
        classIdx: cIdx,
        classId: cls.id,
        segIdx,
        subjectId: item.subjectId,
        teacherIdx: tIdx,
        teacherId: item.teacherId,
        weeklyLessons: weekly,
        maxPerDay: Math.max(1, Number(item.maxPerDay) || 2),
        doubleMode: item.doubleMode || 'neutral',
      });
    }
  }

  const lockedCells: { cIdx: number; d: number; p: number; currIdx: number }[] = [];
  const lockedCountByCurr = new Int16Array(currItems.length);
  if (keepLocked && data.schedule) {
    for (let cIdx = 0; cIdx < numClasses; cIdx++) {
      const cls = classes[cIdx];
      const grid = data.schedule[cls.id];
      if (!grid) continue;
      for (let d = 0; d < numDays; d++) {
        for (let p = 0; p < totalPeriods; p++) {
          if (classSlotActive[cIdx][d * totalPeriods + p] !== 1) continue;
          const cell = grid[d]?.[p];
          if (cell && cell.locked) {
            let currIdx = currIdxById.get(cell.curriculumId);
            if (currIdx === undefined) {
              const found = currItems.findIndex(
                (ci) =>
                  ci.classIdx === cIdx &&
                  ci.subjectId === cell.subjectId &&
                  ci.teacherId === cell.teacherId,
              );
              if (found >= 0) currIdx = found;
            }
            if (currIdx !== undefined) {
              const ci = currItems[currIdx];
              if (teacherAvail[ci.teacherIdx][ci.segIdx][d][p] !== 0 && lockedCountByCurr[currIdx] < ci.weeklyLessons) {
                lockedCells.push({ cIdx, d, p, currIdx });
                lockedCountByCurr[currIdx]++;
              }
            }
          }
        }
      }
    }
  }

  const teacherTotalLoad = new Int16Array(numTeachers);
  const teacherTotalAvail = new Int16Array(numTeachers);
  for (const ci of currItems) teacherTotalLoad[ci.teacherIdx] += ci.weeklyLessons;
  for (let t = 0; t < numTeachers; t++) {
    const bits = teacherSegMask[t] || 3;
    let av = 0;
    for (let d = 0; d < numDays; d++) {
      for (let p = 0; p < totalPeriods; p++) {
        const ok0 = (bits & 1) !== 0 && teacherAvail[t][0][d][p] !== 0;
        const ok1 = (bits & 2) !== 0 && teacherAvail[t][1][d][p] !== 0;
        if (ok0 || ok1) av++;
      }
    }
    teacherTotalAvail[t] = av;
  }

  const classCurrRanges: [number, number][] = [];
  {
    let idx = 0;
    for (let cIdx = 0; cIdx < numClasses; cIdx++) {
      const start = idx;
      while (idx < currItems.length && currItems[idx].classIdx === cIdx) idx++;
      classCurrRanges.push([start, idx]);
    }
  }
  const tempSatDoubles = new Int16Array(currItems.length);
  const tempPos = new Int8Array(totalPeriods);

  function createState(): SolverState {
    const numSlots = numDays * totalPeriods;
    return {
      grid: Array.from({ length: numClasses }, () => new Int16Array(numSlots).fill(-1)),
      locked: Array.from({ length: numClasses }, () => new Uint8Array(numSlots)),
      teacherBusy: Array.from({ length: numTeachers }, () => new Int16Array(numSlots).fill(-1)),
      dayCurrCount: new Int8Array(currItems.length * numDays),
    };
  }

  function cloneState(st: SolverState): SolverState {
    return {
      grid: st.grid.map((a) => new Int16Array(a)),
      locked: st.locked.map((a) => new Uint8Array(a)),
      teacherBusy: st.teacherBusy.map((a) => new Int16Array(a)),
      dayCurrCount: new Int8Array(st.dayCurrCount),
    };
  }

  function place(state: SolverState, cIdx: number, d: number, p: number, currIdx: number, isLocked: boolean) {
    const slot = d * totalPeriods + p;
    const ci = currItems[currIdx];
    state.grid[cIdx][slot] = currIdx;
    state.teacherBusy[ci.teacherIdx][slot] = cIdx;
    state.dayCurrCount[currIdx * numDays + d]++;
    if (isLocked) state.locked[cIdx][slot] = 1;
  }

  function remove(state: SolverState, cIdx: number, d: number, p: number): number {
    const slot = d * totalPeriods + p;
    const currIdx = state.grid[cIdx][slot];
    if (currIdx === -1) return -1;
    const ci = currItems[currIdx];
    state.grid[cIdx][slot] = -1;
    state.teacherBusy[ci.teacherIdx][slot] = -1;
    state.dayCurrCount[currIdx * numDays + d]--;
    return currIdx;
  }

  function canPlaceSingle(state: SolverState, currIdx: number, d: number, p: number): boolean {
    const ci = currItems[currIdx];
    const slot = d * totalPeriods + p;
    if (classSlotActive[ci.classIdx][slot] !== 1) return false;
    if (state.grid[ci.classIdx][slot] !== -1) return false;
    if (teacherAvail[ci.teacherIdx][ci.segIdx][d][p] === 0) return false;
    if (state.teacherBusy[ci.teacherIdx][slot] !== -1) return false;
    if (state.dayCurrCount[currIdx * numDays + d] + 1 > ci.maxPerDay) return false;
    return true;
  }

  function countTeacherGaps(state: SolverState, tIdx: number): number {
    const busy = state.teacherBusy[tIdx];
    let gaps = 0;
    for (let d = 0; d < numDays; d++) {
      const base = d * totalPeriods;
      let mFirst = -1;
      let mLast = -1;
      let mCnt = 0;
      for (let p = 0; p < morningMax; p++) {
        if (busy[base + p] !== -1) {
          if (mFirst === -1) mFirst = p;
          mLast = p;
          mCnt++;
        }
      }
      if (mFirst !== -1) gaps += mLast - mFirst + 1 - mCnt;

      if (afternoonMax > 0) {
        let aFirst = -1;
        let aLast = -1;
        let aCnt = 0;
        for (let p = morningMax; p < totalPeriods; p++) {
          if (busy[base + p] !== -1) {
            if (aFirst === -1) aFirst = p;
            aLast = p;
            aCnt++;
          }
        }
        if (aFirst !== -1) gaps += aLast - aFirst + 1 - aCnt;
      }
    }
    return gaps;
  }

  function countTotalTeacherGaps(state: SolverState): number {
    let total = 0;
    for (let t = 0; t < numTeachers; t++) total += countTeacherGaps(state, t);
    return total;
  }

  // Evaluate teacher gaps per shift (morning and afternoon separately!)
  function evalTeacherCost(state: SolverState, tIdx: number, gapWeight = weights.teacherGap): number {
    const busy = state.teacherBusy[tIdx];
    const availBySeg = teacherAvail[tIdx];
    let cost = 0;
    for (let d = 0; d < numDays; d++) {
      const base = d * totalPeriods;
      // Morning shift
      let mFirst = -1;
      let mLast = -1;
      let mCnt = 0;
      for (let p = 0; p < morningMax; p++) {
        const c = busy[base + p];
        if (c !== -1) {
          if (mFirst === -1) mFirst = p;
          mLast = p;
          mCnt++;
          if (availBySeg[classSegIdx[c]][d][p] === 2) cost += weights.preferNot;
        }
      }
      if (mFirst !== -1) cost += (mLast - mFirst + 1 - mCnt) * gapWeight;

      // Afternoon shift
      if (afternoonMax > 0) {
        let aFirst = -1;
        let aLast = -1;
        let aCnt = 0;
        for (let p = morningMax; p < totalPeriods; p++) {
          const c = busy[base + p];
          if (c !== -1) {
            if (aFirst === -1) aFirst = p;
            aLast = p;
            aCnt++;
            if (availBySeg[classSegIdx[c]][d][p] === 2) cost += weights.preferNot;
          }
        }
        if (aFirst !== -1) cost += (aLast - aFirst + 1 - aCnt) * gapWeight;
      }
    }
    return cost;
  }

  function evalClassCost(state: SolverState, cIdx: number): number {
    const g = state.grid[cIdx];
    const breakAfter = classBreakAfter[cIdx];
    let cost = 0;
    const [clsCurrStart, clsCurrEnd] = classCurrRanges[cIdx];
    for (let i = clsCurrStart; i < clsCurrEnd; i++) tempSatDoubles[i] = 0;

    for (let d = 0; d < numDays; d++) {
      const base = d * totalPeriods;
      // Morning holes
      let mFirst = -1;
      let mLast = -1;
      let mFilled = 0;
      for (let p = 0; p < morningMax; p++) {
        if (g[base + p] !== -1) {
          if (mFirst === -1) mFirst = p;
          mLast = p;
          mFilled++;
        }
      }
      if (mFirst !== -1) {
        cost += (mLast - mFirst + 1 - mFilled) * weights.classHole;
        if (mFirst > 0 && mFilled < morningMax) cost += mFirst * Math.round(weights.classHole * 0.4);
      }

      // Afternoon holes
      if (afternoonMax > 0) {
        let aFirst = -1;
        let aLast = -1;
        let aFilled = 0;
        for (let p = morningMax; p < totalPeriods; p++) {
          if (g[base + p] !== -1) {
            if (aFirst === -1) aFirst = p;
            aLast = p;
            aFilled++;
          }
        }
        if (aFirst !== -1) cost += (aLast - aFirst + 1 - aFilled) * weights.classHole;
      }

      for (let p = 0; p < totalPeriods; p++) {
        const currIdx = g[base + p];
        if (currIdx === -1) continue;
        if (state.dayCurrCount[currIdx * numDays + d] < 2) continue;
        let seenEarlier = false;
        for (let q = 0; q < p; q++) {
          if (g[base + q] === currIdx) {
            seenEarlier = true;
            break;
          }
        }
        if (seenEarlier) continue;

        let posLen = 0;
        for (let q = p; q < totalPeriods; q++) {
          if (g[base + q] === currIdx) tempPos[posLen++] = q;
        }

        let i = 0;
        let pairs = 0;
        while (i < posLen - 1) {
          const pA = tempPos[i];
          const pB = tempPos[i + 1];
          const sameShift = (pA < morningMax && pB < morningMax) || (pA >= morningMax && pB >= morningMax);
          if (pB === pA + 1 && sameShift) {
            pairs++;
            if (pA < morningMax && breakAfter > 0 && pA + 1 === breakAfter && !allowAcrossBreak) {
              cost += weights.doubleAcrossBreak;
            }
            i += 2;
          } else {
            i++;
          }
        }
        for (let k = 0; k < posLen - 1; k++) {
          const pA = tempPos[k];
          const pB = tempPos[k + 1];
          const sameShift = (pA < morningMax && pB < morningMax) || (pA >= morningMax && pB >= morningMax);
          if (!sameShift || pB > pA + 1) cost += weights.splitSameDay;
        }
        const mode = currItems[currIdx].doubleMode;
        if (mode === 'prefer') tempSatDoubles[currIdx] += pairs;
        else if (mode === 'avoid') cost += pairs * weights.doubleLesson;
      }
    }

    for (let i = clsCurrStart; i < clsCurrEnd; i++) {
      const ci = currItems[i];
      if (ci.doubleMode === 'prefer' && ci.weeklyLessons >= 2) {
        const desired = Math.floor(ci.weeklyLessons / 2);
        const missed = Math.max(0, desired - tempSatDoubles[i]);
        cost += missed * weights.doubleLesson;
      }
    }
    return cost;
  }

  function evalTotalCost(state: SolverState, gapWeight = weights.teacherGap): number {
    let total = 0;
    for (let t = 0; t < numTeachers; t++) total += evalTeacherCost(state, t, gapWeight);
    for (let c = 0; c < numClasses; c++) total += evalClassCost(state, c);
    return total;
  }

  function scoreSlotPlacement(state: SolverState, currIdx: number, d: number, p: number, size: number): number {
    const ci = currItems[currIdx];
    const tIdx = ci.teacherIdx;
    const cIdx = ci.classIdx;
    const breakAfter = classBreakAfter[cIdx];
    const inMorning = p < morningMax;
    const shiftStart = inMorning ? 0 : morningMax;
    const shiftEnd = inMorning ? morningMax : totalPeriods;
    let score = 0;

    for (let k = 0; k < size; k++) {
      if (teacherAvail[tIdx][ci.segIdx][d][p + k] === 2) score += weights.preferNot * 1.5;
    }
    if (size === 2 && inMorning && breakAfter > 0 && p + 1 === breakAfter && !allowAcrossBreak) {
      score += weights.doubleAcrossBreak * 2;
    }

    const busy = state.teacherBusy[tIdx];
    const base = d * totalPeriods;
    let first = -1;
    let last = -1;
    let count = 0;
    for (let q = shiftStart; q < shiftEnd; q++) {
      if (busy[base + q] !== -1) {
        if (first === -1) first = q;
        last = q;
        count++;
      }
    }
    if (first !== -1) {
      const oldGaps = last - first + 1 - count;
      const newFirst = Math.min(first, p);
      const newLast = Math.max(last, p + size - 1);
      const newGaps = newLast - newFirst + 1 - (count + size);
      score += (newGaps - oldGaps) * weights.teacherGap * 1.5;
      if (p === first - size || p === last + 1) score -= 40;
    } else {
      score += 10;
    }

    if (state.dayCurrCount[currIdx * numDays + d] > 0) {
      const g = state.grid[cIdx];
      const adjLeft = p > shiftStart && g[base + p - 1] === currIdx;
      const adjRight = p + size < shiftEnd && g[base + p + size] === currIdx;
      if (ci.doubleMode === 'prefer') {
        if (adjLeft || adjRight) {
          score -= weights.doubleLesson * 1.5;
          if (inMorning && adjLeft && breakAfter > 0 && p === breakAfter && !allowAcrossBreak) score += weights.doubleAcrossBreak;
          if (inMorning && adjRight && breakAfter > 0 && p + size === breakAfter && !allowAcrossBreak) score += weights.doubleAcrossBreak;
        } else {
          score += weights.splitSameDay * 2;
        }
      } else if (ci.doubleMode === 'avoid') {
        score += adjLeft || adjRight ? weights.doubleLesson * 2 : weights.splitSameDay;
      } else {
        score += adjLeft || adjRight ? -10 : weights.splitSameDay;
      }
    }

    score += rng() * 6;
    return score;
  }

  const kempeInChain = new Uint8Array(numClasses);
  const kempeList = new Int16Array(numClasses);

  function applyKempeSwap(state: SolverState, tail: number, s1: number, s2: number, d1: number, d2: number) {
    for (let i = 0; i < tail; i++) {
      const c = kempeList[i];
      const curr1 = state.grid[c][s1];
      const curr2 = state.grid[c][s2];
      if (curr1 !== -1) {
        state.teacherBusy[currItems[curr1].teacherIdx][s1] = -1;
        if (d1 !== d2) state.dayCurrCount[curr1 * numDays + d1]--;
      }
      if (curr2 !== -1) {
        state.teacherBusy[currItems[curr2].teacherIdx][s2] = -1;
        if (d1 !== d2) state.dayCurrCount[curr2 * numDays + d2]--;
      }
    }
    for (let i = 0; i < tail; i++) {
      const c = kempeList[i];
      const curr1 = state.grid[c][s1];
      const curr2 = state.grid[c][s2];
      state.grid[c][s1] = curr2;
      state.grid[c][s2] = curr1;
      if (curr2 !== -1) {
        state.teacherBusy[currItems[curr2].teacherIdx][s1] = c;
        if (d1 !== d2) state.dayCurrCount[curr2 * numDays + d1]++;
      }
      if (curr1 !== -1) {
        state.teacherBusy[currItems[curr1].teacherIdx][s2] = c;
        if (d1 !== d2) state.dayCurrCount[curr1 * numDays + d2]++;
      }
    }
  }

  function tryKempeSwap(
    state: SolverState,
    startClass: number,
    s1: number,
    s2: number,
    acceptFn?: (deltaCost: number, deltaGaps: number) => boolean,
    gapWeight = weights.teacherGap,
  ): boolean {
    if (s1 === s2) return false;
    const d1 = Math.floor(s1 / totalPeriods);
    const p1 = s1 % totalPeriods;
    const d2 = Math.floor(s2 / totalPeriods);
    const p2 = s2 % totalPeriods;

    let head = 0;
    let tail = 0;
    kempeInChain.fill(0);
    kempeInChain[startClass] = 1;
    kempeList[tail++] = startClass;

    while (head < tail) {
      const c = kempeList[head++];
      const curr1 = state.grid[c][s1];
      const curr2 = state.grid[c][s2];
      if (curr1 === -1 && curr2 === -1) continue;
      if (state.locked[c][s1] || state.locked[c][s2]) return false;
      if (curr1 !== -1 && classSlotActive[c][s2] !== 1) return false;
      if (curr2 !== -1 && classSlotActive[c][s1] !== 1) return false;

      if (curr1 !== -1) {
        const ci1 = currItems[curr1];
        if (teacherAvail[ci1.teacherIdx][ci1.segIdx][d2][p2] === 0) return false;
        const clashClass = state.teacherBusy[ci1.teacherIdx][s2];
        if (clashClass !== -1 && !kempeInChain[clashClass]) {
          kempeInChain[clashClass] = 1;
          kempeList[tail++] = clashClass;
        }
      }
      if (curr2 !== -1) {
        const ci2 = currItems[curr2];
        if (teacherAvail[ci2.teacherIdx][ci2.segIdx][d1][p1] === 0) return false;
        const clashClass = state.teacherBusy[ci2.teacherIdx][s1];
        if (clashClass !== -1 && !kempeInChain[clashClass]) {
          kempeInChain[clashClass] = 1;
          kempeList[tail++] = clashClass;
        }
      }

      if (d1 !== d2) {
        if (curr1 !== -1 && curr1 !== curr2) {
          if (state.dayCurrCount[curr1 * numDays + d2] + 1 > currItems[curr1].maxPerDay) return false;
        }
        if (curr2 !== -1 && curr2 !== curr1) {
          if (state.dayCurrCount[curr2 * numDays + d1] + 1 > currItems[curr2].maxPerDay) return false;
        }
      }
    }

    if (acceptFn) {
      const affectedTeachers: number[] = [];
      for (let i = 0; i < tail; i++) {
        const c = kempeList[i];
        const curr1 = state.grid[c][s1];
        const curr2 = state.grid[c][s2];
        if (curr1 !== -1) {
          const t = currItems[curr1].teacherIdx;
          if (!affectedTeachers.includes(t)) affectedTeachers.push(t);
        }
        if (curr2 !== -1) {
          const t = currItems[curr2].teacherIdx;
          if (!affectedTeachers.includes(t)) affectedTeachers.push(t);
        }
      }

      let oldCost = 0;
      let oldGaps = 0;
      for (let i = 0; i < tail; i++) oldCost += evalClassCost(state, kempeList[i]);
      for (let i = 0; i < affectedTeachers.length; i++) {
        const t = affectedTeachers[i];
        oldCost += evalTeacherCost(state, t, gapWeight);
        oldGaps += countTeacherGaps(state, t);
      }

      applyKempeSwap(state, tail, s1, s2, d1, d2);

      let newCost = 0;
      let newGaps = 0;
      for (let i = 0; i < tail; i++) newCost += evalClassCost(state, kempeList[i]);
      for (let i = 0; i < affectedTeachers.length; i++) {
        const t = affectedTeachers[i];
        newCost += evalTeacherCost(state, t, gapWeight);
        newGaps += countTeacherGaps(state, t);
      }

      if (!acceptFn(newCost - oldCost, newGaps - oldGaps)) {
        applyKempeSwap(state, tail, s1, s2, d1, d2);
        return false;
      }
      return true;
    }

    applyKempeSwap(state, tail, s1, s2, d1, d2);
    return true;
  }

  const failWeights = new Float64Array(currItems.length);
  const failCounts = new Int32Array(currItems.length);
  const numSlotsTotal = numDays * totalPeriods;

  function countValidSlots(state: SolverState, currIdx: number): number {
    const ci = currItems[currIdx];
    const cIdx = ci.classIdx;
    const tIdx = ci.teacherIdx;
    const valid = classValidSlots[cIdx];
    let cnt = 0;
    for (let i = 0; i < valid.length; i++) {
      const slot = valid[i];
      if (state.grid[cIdx][slot] !== -1) continue;
      if (state.teacherBusy[tIdx][slot] !== -1) continue;
      const d = Math.floor(slot / totalPeriods);
      if (state.dayCurrCount[currIdx * numDays + d] + 1 > ci.maxPerDay) continue;
      const p = slot % totalPeriods;
      if (teacherAvail[tIdx][ci.segIdx][d][p] === 0) continue;
      cnt++;
    }
    return cnt;
  }

  function tryEjectionPlace(state: SolverState, currIdx: number): boolean {
    const ci = currItems[currIdx];
    const cIdx = ci.classIdx;
    const tIdx = ci.teacherIdx;

    const candidates: { d: number; p: number; slot: number }[] = [];
    for (const slot of classValidSlots[cIdx]) {
      const d = Math.floor(slot / totalPeriods);
      const p = slot % totalPeriods;
      if (state.dayCurrCount[currIdx * numDays + d] + 1 > ci.maxPerDay) continue;
      if (teacherAvail[tIdx][ci.segIdx][d][p] === 0) continue;
      if (state.locked[cIdx][slot]) continue;
      candidates.push({ d, p, slot });
    }
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = candidates[i];
      candidates[i] = candidates[j];
      candidates[j] = tmp;
    }

    // Case 0 & 1: Teacher free at slot — direct place or move class occupant to empty slot
    for (const { d, p, slot } of candidates) {
      if (state.teacherBusy[tIdx][slot] !== -1) continue;
      const otherCurr = state.grid[cIdx][slot];
      if (otherCurr === -1) {
        place(state, cIdx, d, p, currIdx, false);
        return true;
      }
      remove(state, cIdx, d, p);
      let placedOther = false;
      for (const s2 of classValidSlots[cIdx]) {
        if (s2 === slot) continue;
        const d2 = Math.floor(s2 / totalPeriods);
        const p2 = s2 % totalPeriods;
        if (canPlaceSingle(state, otherCurr, d2, p2)) {
          place(state, cIdx, d2, p2, otherCurr, false);
          place(state, cIdx, d, p, currIdx, false);
          placedOther = true;
          break;
        }
      }
      if (placedOther) return true;
      place(state, cIdx, d, p, otherCurr, false);
    }

    // Case 2: Class slot empty, teacher busy in c2 — move c2's occupant to an empty slot
    for (const { d, p, slot } of candidates) {
      if (state.grid[cIdx][slot] !== -1) continue;
      const c2 = state.teacherBusy[tIdx][slot];
      if (c2 === -1 || state.locked[c2][slot]) continue;
      const otherCurr = state.grid[c2][slot];
      remove(state, c2, d, p);
      let movedC2 = false;
      for (const s2 of classValidSlots[c2]) {
        if (s2 === slot) continue;
        const d2 = Math.floor(s2 / totalPeriods);
        const p2 = s2 % totalPeriods;
        if (canPlaceSingle(state, otherCurr, d2, p2)) {
          place(state, c2, d2, p2, otherCurr, false);
          place(state, cIdx, d, p, currIdx, false);
          movedC2 = true;
          break;
        }
      }
      if (movedC2) return true;
      place(state, c2, d, p, otherCurr, false);
    }

    // Case 3a: Class slot empty, teacher busy in c2 — Kempe swap starting at c2
    for (const { d: d1, p: p1, slot: s1 } of candidates) {
      if (state.grid[cIdx][s1] !== -1) continue;
      const c2 = state.teacherBusy[tIdx][s1];
      if (c2 === -1 || state.locked[c2][s1]) continue;
      for (const s2 of classValidSlots[c2]) {
        if (s2 === s1) continue;
        if (tryKempeSwap(state, c2, s1, s2)) {
          if (canPlaceSingle(state, currIdx, d1, p1)) {
            place(state, cIdx, d1, p1, currIdx, false);
            return true;
          }
          tryKempeSwap(state, c2, s1, s2);
        }
      }
    }

    // Case 3b: Teacher free at s1, class slot occupied — Kempe swap starting at cIdx with an empty slot s2
    for (const { d: d1, p: p1, slot: s1 } of candidates) {
      if (state.teacherBusy[tIdx][s1] !== -1) continue;
      if (state.grid[cIdx][s1] === -1) continue;
      for (const s2 of classValidSlots[cIdx]) {
        if (s2 === s1 || state.grid[cIdx][s2] !== -1) continue;
        if (tryKempeSwap(state, cIdx, s1, s2)) {
          if (canPlaceSingle(state, currIdx, d1, p1)) {
            place(state, cIdx, d1, p1, currIdx, false);
            return true;
          }
          tryKempeSwap(state, cIdx, s1, s2);
        }
      }
    }

    // Case 3c: Both class slot and teacher busy — move both blockers to empty slots
    for (const { d, p, slot } of candidates) {
      const otherA = state.grid[cIdx][slot];
      const c2 = state.teacherBusy[tIdx][slot];
      if (otherA === -1 || c2 === -1 || c2 === cIdx || state.locked[c2][slot]) continue;
      const otherB = state.grid[c2][slot];
      if (otherB === -1) continue;

      remove(state, cIdx, d, p);
      remove(state, c2, d, p);

      let placedA = -1;
      for (const sA of classValidSlots[cIdx]) {
        if (sA === slot) continue;
        const dA = Math.floor(sA / totalPeriods);
        const pA = sA % totalPeriods;
        if (canPlaceSingle(state, otherA, dA, pA)) {
          place(state, cIdx, dA, pA, otherA, false);
          placedA = sA;
          break;
        }
      }

      if (placedA !== -1) {
        let placedB = false;
        for (const sB of classValidSlots[c2]) {
          if (sB === slot) continue;
          const dB = Math.floor(sB / totalPeriods);
          const pB = sB % totalPeriods;
          if (canPlaceSingle(state, otherB, dB, pB)) {
            place(state, c2, dB, pB, otherB, false);
            placedB = true;
            break;
          }
        }
        if (placedB && canPlaceSingle(state, currIdx, d, p)) {
          place(state, cIdx, d, p, currIdx, false);
          return true;
        }
        if (placedB) {
          // shouldn't happen since slot was cleared, but keep invariant safe
          for (const sB of classValidSlots[c2]) {
            if (sB !== slot && state.grid[c2][sB] === otherB) {
              remove(state, c2, Math.floor(sB / totalPeriods), sB % totalPeriods);
              break;
            }
          }
        }
        remove(state, cIdx, Math.floor(placedA / totalPeriods), placedA % totalPeriods);
      }

      place(state, c2, d, p, otherB, false);
      place(state, cIdx, d, p, otherA, false);
    }

    return false;
  }

  // Recursive depth-limited ejection chain with exact LIFO rollback
  interface UndoOp {
    kind: 0 | 1; // 0 = removed (restore by place), 1 = placed (restore by remove)
    cIdx: number;
    d: number;
    p: number;
    currIdx: number;
  }

  function tryDeepEjection(
    state: SolverState,
    rootCurrIdx: number,
    maxDepth: number,
    nodeBudget: number,
  ): boolean {
    const undoOps: UndoOp[] = [];
    const tabuSlot = new Uint8Array(numSlotsTotal);
    const budget = { nodes: nodeBudget };

    function loggedPlace(cIdx: number, d: number, p: number, currIdx: number) {
      place(state, cIdx, d, p, currIdx, false);
      undoOps.push({ kind: 1, cIdx, d, p, currIdx });
    }

    function loggedRemove(cIdx: number, d: number, p: number): number {
      const removed = remove(state, cIdx, d, p);
      if (removed !== -1) {
        undoOps.push({ kind: 0, cIdx, d, p, currIdx: removed });
      }
      return removed;
    }

    function rollbackTo(mark: number) {
      while (undoOps.length > mark) {
        const op = undoOps.pop()!;
        if (op.kind === 1) {
          remove(state, op.cIdx, op.d, op.p);
        } else {
          place(state, op.cIdx, op.d, op.p, op.currIdx, false);
        }
      }
    }

    function recurse(currIdx: number, depthLeft: number): boolean {
      if (budget.nodes <= 0) return false;
      budget.nodes--;

      const ci = currItems[currIdx];
      const cIdx = ci.classIdx;
      const tIdx = ci.teacherIdx;
      const valid = classValidSlots[cIdx];

      // Fast direct check (randomized offset)
      if (valid.length > 0) {
        const start = Math.floor(rng() * valid.length);
        for (let i = 0; i < valid.length; i++) {
          const slot = valid[(start + i) % valid.length];
          const d = Math.floor(slot / totalPeriods);
          const p = slot % totalPeriods;
          if (canPlaceSingle(state, currIdx, d, p)) {
            loggedPlace(cIdx, d, p, currIdx);
            return true;
          }
        }
      }

      if (depthLeft <= 0) return false;

      // Collect structurally feasible slots with 1 or 2 unlocked blockers
      const cand: { slot: number; d: number; p: number; blockers: number; jitter: number }[] = [];
      for (let i = 0; i < valid.length; i++) {
        const slot = valid[i];
        if (tabuSlot[slot]) continue;
        if (state.locked[cIdx][slot]) continue;
        const d = Math.floor(slot / totalPeriods);
        if (state.dayCurrCount[currIdx * numDays + d] + 1 > ci.maxPerDay) continue;
        const p = slot % totalPeriods;
        if (teacherAvail[tIdx][ci.segIdx][d][p] === 0) continue;

        const occA = state.grid[cIdx][slot];
        const c2 = state.teacherBusy[tIdx][slot];
        if (c2 !== -1 && state.locked[c2][slot]) continue;

        const blockers = (occA !== -1 ? 1 : 0) + (c2 !== -1 && c2 !== cIdx ? 1 : 0);
        if (blockers === 0) continue;
        // Avoid branching on 2-blocker swaps at deep recursion levels
        if (blockers === 2 && depthLeft < 2) continue;
        cand.push({ slot, d, p, blockers, jitter: rng() });
      }

      cand.sort((a, b) => a.blockers - b.blockers || a.jitter - b.jitter);
      const limit = Math.min(cand.length, depthLeft >= 3 ? 6 : 9);

      for (let i = 0; i < limit; i++) {
        if (budget.nodes <= 0) break;
        const { slot, d, p } = cand[i];
        const mark = undoOps.length;
        tabuSlot[slot] = 1;

        const occA = state.grid[cIdx][slot];
        const c2 = state.teacherBusy[tIdx][slot];
        let b1 = -1;
        let b2 = -1;

        if (occA !== -1) {
          b1 = loggedRemove(cIdx, d, p);
        }
        if (c2 !== -1 && c2 !== cIdx) {
          b2 = loggedRemove(c2, d, p);
        }

        if (canPlaceSingle(state, currIdx, d, p)) {
          loggedPlace(cIdx, d, p, currIdx);

          let ok = true;
          if (b1 !== -1) {
            ok = recurse(b1, depthLeft - 1);
          }
          if (ok && b2 !== -1) {
            ok = recurse(b2, depthLeft - 1);
          }

          if (ok) {
            tabuSlot[slot] = 0;
            return true;
          }
        }

        rollbackTo(mark);
        tabuSlot[slot] = 0;
      }

      return false;
    }

    return recurse(rootCurrIdx, maxDepth);
  }

  function insertPoolMRV(state: SolverState, pool: number[], forceFirstCurr = -1): number[] {
    const remaining = new Int16Array(currItems.length);
    for (let i = 0; i < pool.length; i++) {
      remaining[pool[i]]++;
    }

    const activeIds: number[] = [];
    for (let i = 0; i < currItems.length; i++) {
      if (remaining[i] > 0) activeIds.push(i);
    }

    const unplaced: number[] = [];
    let firstForced = forceFirstCurr;

    while (activeIds.length > 0) {
      let chosenPos = -1;
      if (firstForced !== -1 && remaining[firstForced] > 0) {
        chosenPos = activeIds.indexOf(firstForced);
        firstForced = -1;
      }

      if (chosenPos === -1) {
        let bestKey = Infinity;
        for (let idx = 0; idx < activeIds.length; idx++) {
          const cid = activeIds[idx];
          const vCount = countValidSlots(state, cid);
          if (vCount === 0) {
            chosenPos = idx;
            break;
          }
          const key =
            vCount === 1
              ? -1e6 + rng()
              : vCount - failWeights[cid] * 0.22 - (remaining[cid] / Math.max(1, vCount)) * 2.5 + rng() * 0.7;
          if (key < bestKey) {
            bestKey = key;
            chosenPos = idx;
          }
        }
      }

      const cid = activeIds[chosenPos];
      const ci = currItems[cid];
      const valid = classValidSlots[ci.classIdx];
      let bestD = -1;
      let bestP = -1;
      let bestScore = Infinity;

      for (let i = 0; i < valid.length; i++) {
        const slot = valid[i];
        const d = Math.floor(slot / totalPeriods);
        const p = slot % totalPeriods;
        if (!canPlaceSingle(state, cid, d, p)) continue;
        // Light contention + soft score
        let sc = scoreSlotPlacement(state, cid, d, p, 1) * 0.15 + rng() * 4;
        if (teacherAvail[ci.teacherIdx][ci.segIdx][d][p] === 2) sc += 3;
        if (sc < bestScore) {
          bestScore = sc;
          bestD = d;
          bestP = p;
        }
      }

      if (bestD !== -1) {
        place(state, ci.classIdx, bestD, bestP, cid, false);
      } else if (!tryEjectionPlace(state, cid) && !tryDeepEjection(state, cid, 3, 120)) {
        unplaced.push(cid);
      }

      remaining[cid]--;
      if (remaining[cid] <= 0) {
        activeIds.splice(chosenPos, 1);
      }
    }

    return unplaced;
  }

  function repairUnplacedList(state: SolverState, unplacedIn: number[], deep: boolean): number[] {
    let pending = [...unplacedIn];
    // Sort pending so hardest lessons go first
    pending.sort((a, b) => failWeights[b] - failWeights[a] || rng() - 0.5);

    const still: number[] = [];
    for (const currIdx of pending) {
      const ci = currItems[currIdx];
      let bestD = -1;
      let bestP = -1;
      let bestScore = Infinity;
      for (const slot of classValidSlots[ci.classIdx]) {
        const d = Math.floor(slot / totalPeriods);
        const p = slot % totalPeriods;
        if (!canPlaceSingle(state, currIdx, d, p)) continue;
        const sc = scoreSlotPlacement(state, currIdx, d, p, 1);
        if (sc < bestScore) {
          bestScore = sc;
          bestD = d;
          bestP = p;
        }
      }
      if (bestD !== -1) {
        place(state, ci.classIdx, bestD, bestP, currIdx, false);
      } else if (tryEjectionPlace(state, currIdx)) {
        // placed
      } else if (deep && tryDeepEjection(state, currIdx, 4, 220)) {
        // placed via deep chain
      } else {
        still.push(currIdx);
      }
    }
    return still;
  }

  function repairWithLNS(
    initialState: SolverState,
    initialUnplaced: number[],
    rounds: number,
  ): { state: SolverState; unplaced: number[] } {
    let working = cloneState(initialState);
    let workingUnplaced = repairUnplacedList(working, initialUnplaced, true);
    if (workingUnplaced.length === 0) {
      return { state: working, unplaced: workingUnplaced };
    }

    let bestLocalState = cloneState(working);
    let bestLocalUnplaced = [...workingUnplaced];

    for (let r = 0; r < rounds; r++) {
      if (bestLocalUnplaced.length === 0) break;

      const trial = cloneState(working);
      const targetIdx = Math.floor(rng() * workingUnplaced.length);
      const targetCurr = workingUnplaced[targetIdx];
      const targetCi = currItems[targetCurr];

      // Shake up slot structure slightly with random valid Kempe swaps
      const shakeMoves = 2 + Math.floor(rng() * 5);
      for (let m = 0; m < shakeMoves; m++) {
        const c = rng() < 0.6 ? targetCi.classIdx : Math.floor(rng() * numClasses);
        const vc = classValidSlots[c];
        if (vc.length > 1) {
          const s1 = vc[Math.floor(rng() * vc.length)];
          const s2 = vc[Math.floor(rng() * vc.length)];
          if (s1 !== s2) tryKempeSwap(trial, c, s1, s2);
        }
      }

      // Collect unlocked ruin candidates around target class and target teacher
      const ruinCandidates: { cIdx: number; slot: number }[] = [];
      const seenKey = new Set<number>();
      const addCand = (cIdx: number, slot: number) => {
        if (trial.grid[cIdx][slot] === -1 || trial.locked[cIdx][slot]) return;
        const k = cIdx * numSlotsTotal + slot;
        if (seenKey.has(k)) return;
        seenKey.add(k);
        ruinCandidates.push({ cIdx, slot });
      };

      // Slots in target class where target teacher is available
      for (const slot of classValidSlots[targetCi.classIdx]) {
        const d = Math.floor(slot / totalPeriods);
        const p = slot % totalPeriods;
        if (teacherAvail[targetCi.teacherIdx][targetCi.segIdx][d][p] !== 0) {
          addCand(targetCi.classIdx, slot);
          const busyClass = trial.teacherBusy[targetCi.teacherIdx][slot];
          if (busyClass !== -1 && busyClass !== targetCi.classIdx) {
            addCand(busyClass, slot);
          }
        }
      }
      // Also some other slots of target class and target teacher
      for (const slot of classValidSlots[targetCi.classIdx]) {
        if (rng() < 0.4) addCand(targetCi.classIdx, slot);
      }
      for (let slot = 0; slot < numSlotsTotal; slot++) {
        const bc = trial.teacherBusy[targetCi.teacherIdx][slot];
        if (bc !== -1) addCand(bc, slot);
      }

      // Shuffle and pick 4..10 cells to ruin
      for (let i = ruinCandidates.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = ruinCandidates[i];
        ruinCandidates[i] = ruinCandidates[j];
        ruinCandidates[j] = tmp;
      }

      const ruinCount = Math.min(ruinCandidates.length, 4 + Math.floor(rng() * 7));
      const pool: number[] = [...workingUnplaced];
      for (let i = 0; i < ruinCount; i++) {
        const { cIdx, slot } = ruinCandidates[i];
        const d = Math.floor(slot / totalPeriods);
        const p = slot % totalPeriods;
        const removedCurr = remove(trial, cIdx, d, p);
        if (removedCurr !== -1) pool.push(removedCurr);
      }

      let trialUnplaced = insertPoolMRV(trial, pool, targetCurr);
      if (trialUnplaced.length > 0 && trialUnplaced.length <= bestLocalUnplaced.length + 1) {
        trialUnplaced = repairUnplacedList(trial, trialUnplaced, true);
      }

      if (trialUnplaced.length < bestLocalUnplaced.length) {
        bestLocalState = cloneState(trial);
        bestLocalUnplaced = [...trialUnplaced];
        working = trial;
        workingUnplaced = trialUnplaced;
      } else if (trialUnplaced.length <= workingUnplaced.length && rng() < 0.35) {
        // Accept lateral move to escape plateau
        working = trial;
        workingUnplaced = trialUnplaced;
      }
    }

    return { state: bestLocalState, unplaced: bestLocalUnplaced };
  }

  function runConstructiveStandard() {
    const state = createState();
    for (const lc of lockedCells) {
      if (canPlaceSingle(state, lc.currIdx, lc.d, lc.p)) {
        place(state, lc.cIdx, lc.d, lc.p, lc.currIdx, true);
      }
    }

    const tasks: { currIdx: number; size: 1 | 2 }[] = [];
    for (const ci of currItems) {
      let rem = ci.weeklyLessons - lockedCountByCurr[ci.id];
      if (rem <= 0) continue;
      if (ci.doubleMode === 'prefer' && ci.maxPerDay >= 2) {
        while (rem >= 2) {
          tasks.push({ currIdx: ci.id, size: 2 });
          rem -= 2;
        }
      }
      while (rem > 0) {
        tasks.push({ currIdx: ci.id, size: 1 });
        rem--;
      }
    }

    const prio = tasks.map((t) => {
      const ci = currItems[t.currIdx];
      const slack = teacherTotalAvail[ci.teacherIdx] - teacherTotalLoad[ci.teacherIdx];
      return (
        slack * 2 -
        teacherTotalLoad[ci.teacherIdx] * 0.5 -
        failWeights[t.currIdx] * 3 +
        (t.size === 2 ? -15 : 0) +
        rng() * 4
      );
    });
    const order = tasks.map((_, i) => i).sort((a, b) => prio[a] - prio[b]);
    const unplacedSingles: number[] = [];

    for (const idx of order) {
      const task = tasks[idx];
      const ci = currItems[task.currIdx];
      const cIdx = ci.classIdx;

      if (task.size === 2) {
        let bestD = -1;
        let bestP = -1;
        let bestScore = Infinity;
        for (let d = 0; d < numDays; d++) {
          if (state.dayCurrCount[ci.id * numDays + d] + 2 > ci.maxPerDay) continue;
          for (let p = 0; p < totalPeriods - 1; p++) {
            if (p + 1 === morningMax) continue;
            const s1 = d * totalPeriods + p;
            const s2 = s1 + 1;
            if (classSlotActive[cIdx][s1] !== 1 || classSlotActive[cIdx][s2] !== 1) continue;
            if (state.grid[cIdx][s1] !== -1 || state.grid[cIdx][s2] !== -1) continue;
            if (teacherAvail[ci.teacherIdx][ci.segIdx][d][p] === 0 || teacherAvail[ci.teacherIdx][ci.segIdx][d][p + 1] === 0) continue;
            if (state.teacherBusy[ci.teacherIdx][s1] !== -1 || state.teacherBusy[ci.teacherIdx][s2] !== -1) continue;
            const sc = scoreSlotPlacement(state, ci.id, d, p, 2);
            if (sc < bestScore) {
              bestScore = sc;
              bestD = d;
              bestP = p;
            }
          }
        }
        if (bestD !== -1) {
          place(state, cIdx, bestD, bestP, ci.id, false);
          place(state, cIdx, bestD, bestP + 1, ci.id, false);
        } else {
          unplacedSingles.push(ci.id, ci.id);
        }
      } else {
        let bestD = -1;
        let bestP = -1;
        let bestScore = Infinity;
        for (const slot of classValidSlots[cIdx]) {
          const d = Math.floor(slot / totalPeriods);
          const p = slot % totalPeriods;
          if (!canPlaceSingle(state, ci.id, d, p)) continue;
          const sc = scoreSlotPlacement(state, ci.id, d, p, 1);
          if (sc < bestScore) {
            bestScore = sc;
            bestD = d;
            bestP = p;
          }
        }
        if (bestD !== -1) place(state, cIdx, bestD, bestP, ci.id, false);
        else unplacedSingles.push(ci.id);
      }
    }

    const stillUnplaced = repairUnplacedList(state, unplacedSingles, false);
    return { state, unplaced: stillUnplaced };
  }

  function runConstructiveMRV(useLCV: boolean) {
    const state = createState();
    for (const lc of lockedCells) {
      if (canPlaceSingle(state, lc.currIdx, lc.d, lc.p)) {
        place(state, lc.cIdx, lc.d, lc.p, lc.currIdx, true);
      }
    }

    const remaining = new Int16Array(currItems.length);
    const activeIds: number[] = [];
    for (const ci of currItems) {
      const rem = ci.weeklyLessons - lockedCountByCurr[ci.id];
      if (rem > 0) {
        remaining[ci.id] = rem;
        activeIds.push(ci.id);
      }
    }

    const unplaced: number[] = [];

    while (activeIds.length > 0) {
      let chosenPos = 0;
      let bestKey = Infinity;
      let minValid = Infinity;

      for (let idx = 0; idx < activeIds.length; idx++) {
        const cid = activeIds[idx];
        const vCount = countValidSlots(state, cid);
        if (vCount === 0) {
          chosenPos = idx;
          minValid = 0;
          break;
        }
        const ci = currItems[cid];
        const slack = teacherTotalAvail[ci.teacherIdx] - teacherTotalLoad[ci.teacherIdx];
        const key =
          vCount === 1
            ? -1e6 + rng()
            : vCount -
              failWeights[cid] * 0.25 +
              slack * 0.08 -
              (remaining[cid] / Math.max(1, vCount)) * 2.8 +
              rng() * 0.85;
        if (key < bestKey) {
          bestKey = key;
          chosenPos = idx;
          minValid = vCount;
        }
      }

      const cid = activeIds[chosenPos];
      const ci = currItems[cid];

      if (minValid === 0) {
        if (!tryEjectionPlace(state, cid) && !tryDeepEjection(state, cid, 3, 140)) {
          unplaced.push(cid);
        }
      } else {
        const valid = classValidSlots[ci.classIdx];
        let bestD = -1;
        let bestP = -1;
        let bestScore = Infinity;

        for (let i = 0; i < valid.length; i++) {
          const slot = valid[i];
          const d = Math.floor(slot / totalPeriods);
          const p = slot % totalPeriods;
          if (!canPlaceSingle(state, cid, d, p)) continue;

          let sc = 0;
          if (useLCV) {
            // Least Constraining Value: count how many remaining lessons compete for this slot
            const [cStart, cEnd] = classCurrRanges[ci.classIdx];
            for (let other = cStart; other < cEnd; other++) {
              if (other === cid || remaining[other] <= 0) continue;
              const oCi = currItems[other];
              if (
                teacherAvail[oCi.teacherIdx][oCi.segIdx][d][p] !== 0 &&
                state.teacherBusy[oCi.teacherIdx][slot] === -1 &&
                state.dayCurrCount[other * numDays + d] + 1 <= oCi.maxPerDay
              ) {
                sc += 1.0 + failWeights[other] * 0.05;
              }
            }
            // Contention on the same teacher in other classes
            for (let j = 0; j < activeIds.length; j++) {
              const other = activeIds[j];
              if (other === cid) continue;
              const oCi = currItems[other];
              if (oCi.teacherIdx !== ci.teacherIdx) continue;
              if (
                classSlotActive[oCi.classIdx][slot] === 1 &&
                state.grid[oCi.classIdx][slot] === -1 &&
                teacherAvail[oCi.teacherIdx][oCi.segIdx][d][p] !== 0 &&
                state.dayCurrCount[other * numDays + d] + 1 <= oCi.maxPerDay
              ) {
                sc += 1.5 + failWeights[other] * 0.08;
              }
            }
            if (teacherAvail[ci.teacherIdx][ci.segIdx][d][p] === 2) sc += 0.6;
            sc += rng() * 1.4;
          } else {
            sc = scoreSlotPlacement(state, cid, d, p, 1) * 0.25 + rng() * 5;
          }

          if (sc < bestScore) {
            bestScore = sc;
            bestD = d;
            bestP = p;
          }
        }

        if (bestD !== -1) {
          place(state, ci.classIdx, bestD, bestP, cid, false);
        } else {
          unplaced.push(cid);
        }
      }

      remaining[cid]--;
      if (remaining[cid] <= 0) {
        activeIds.splice(chosenPos, 1);
      }
    }

    return { state, unplaced };
  }

  let bestState: SolverState | null = null;
  let bestUnplaced: number[] = [];
  let bestGaps: number | null = null;
  let bestCost = Infinity;
  let attempt = 0;
  let lastAttemptUnplaced = Infinity;
  let lastAttemptGaps: number | null = null;
  let zeroUnplacedBonusSamples = 0;
  let gapSearchCycles = 0;

  function buildBottlenecks(): SolverBottleneck[] {
    const list: SolverBottleneck[] = [];
    for (let i = 0; i < currItems.length; i++) {
      if (failCounts[i] <= 0) continue;
      const ci = currItems[i];
      list.push({
        classId: ci.classId,
        subjectId: ci.subjectId,
        teacherId: ci.teacherId,
        curriculumId: ci.origId,
        failCount: failCounts[i],
      });
    }
    list.sort((a, b) => b.failCount - a.failCount);
    return list.slice(0, 8);
  }

  function findGapSites(state: SolverState, tIdx: number) {
    const busy = state.teacherBusy[tIdx];
    const shifts: [number, number][] = [[0, morningMax]];
    if (afternoonMax > 0) shifts.push([morningMax, totalPeriods]);
    const sites: { d: number; first: number; last: number; gapPeriods: number[]; sStart: number; sEnd: number }[] = [];
    for (let d = 0; d < numDays; d++) {
      const base = d * totalPeriods;
      for (const [sStart, sEnd] of shifts) {
        let first = -1;
        let last = -1;
        let cnt = 0;
        for (let p = sStart; p < sEnd; p++) {
          if (busy[base + p] !== -1) {
            if (first === -1) first = p;
            last = p;
            cnt++;
          }
        }
        if (first !== -1 && last - first + 1 > cnt) {
          const gapPeriods: number[] = [];
          for (let p = first + 1; p < last; p++) {
            if (busy[base + p] === -1) gapPeriods.push(p);
          }
          sites.push({ d, first, last, gapPeriods, sStart, sEnd });
        }
      }
    }
    return sites;
  }

  // Deterministic targeted Kempe-swap sweep that strictly reduces total teacher gaps
  function tryEliminateTeacherGaps(state: SolverState, maxPasses = 5): number {
    let totalGaps = countTotalTeacherGaps(state);
    if (totalGaps === 0) return 0;

    const acceptGapReduce = (deltaCost: number, deltaGaps: number) => {
      if (deltaGaps < 0) {
        totalGaps += deltaGaps;
        return true;
      }
      void deltaCost;
      return false;
    };

    for (let pass = 0; pass < maxPasses && totalGaps > 0; pass++) {
      let improved = false;

      for (let t = 0; t < numTeachers && totalGaps > 0; t++) {
        const sites = findGapSites(state, t);
        if (sites.length === 0) continue;
        const busy = state.teacherBusy[t];

        for (const site of sites) {
          if (totalGaps === 0) break;
          const baseD = site.d * totalPeriods;
          const edgeSlots = [baseD + site.first, baseD + site.last];

          // Strategy A: Same-day compact — swap first or last lesson into a gap slot on the same day
          for (const sEdge of edgeSlots) {
            const cEdge = busy[sEdge];
            if (cEdge === -1) continue;
            for (const gp of site.gapPeriods) {
              const sGap = baseD + gp;
              if (classSlotActive[cEdge][sGap] !== 1) continue;
              if (tryKempeSwap(state, cEdge, sEdge, sGap, acceptGapReduce)) {
                improved = true;
                break;
              }
            }
            if (improved) break;
          }
          if (improved) break;

          // Strategy B: Cross-day plug — pull an edge lesson of teacher t from another day into sGap
          for (const gp of site.gapPeriods) {
            const sGap = baseD + gp;
            for (let d2 = 0; d2 < numDays; d2++) {
              if (d2 === site.d) continue;
              const base2 = d2 * totalPeriods;
              let f2 = -1;
              let l2 = -1;
              for (let p = site.sStart; p < site.sEnd; p++) {
                if (busy[base2 + p] !== -1) {
                  if (f2 === -1) f2 = p;
                  l2 = p;
                }
              }
              if (f2 === -1) continue;
              const pullSlots = f2 === l2 ? [base2 + f2] : [base2 + f2, base2 + l2];
              for (const sPull of pullSlots) {
                const cPull = busy[sPull];
                if (cPull === -1 || classSlotActive[cPull][sGap] !== 1) continue;
                if (tryKempeSwap(state, cPull, sPull, sGap, acceptGapReduce)) {
                  improved = true;
                  break;
                }
              }
              if (improved) break;
            }
            if (improved) break;
          }
          if (improved) break;

          // Strategy C: Cross-day vacate — move first/last lesson on gapped day to any valid slot of its class
          for (const sEdge of edgeSlots) {
            const cEdge = busy[sEdge];
            if (cEdge === -1) continue;
            const validC = classValidSlots[cEdge];
            for (let i = 0; i < validC.length; i++) {
              const sTarget = validC[i];
              if (sTarget === sEdge) continue;
              if (tryKempeSwap(state, cEdge, sEdge, sTarget, acceptGapReduce)) {
                improved = true;
                break;
              }
            }
            if (improved) break;
          }
          if (improved) break;
        }
      }

      // If few gaps remain and targeted moves didn't reduce them, try an exhaustive pair sweep over all classes
      if (!improved && totalGaps > 0 && totalGaps <= 4) {
        outer: for (let cIdx = 0; cIdx < numClasses; cIdx++) {
          const validC = classValidSlots[cIdx];
          for (let a = 0; a < validC.length; a++) {
            const s1 = validC[a];
            for (let b = a + 1; b < validC.length; b++) {
              const s2 = validC[b];
              if (state.grid[cIdx][s1] === -1 && state.grid[cIdx][s2] === -1) continue;
              if (tryKempeSwap(state, cIdx, s1, s2, acceptGapReduce)) {
                improved = true;
                break outer;
              }
            }
          }
        }
      }

      if (!improved) break;
    }

    return totalGaps;
  }

  function runOptimizationSA(
    inputState: SolverState,
    iterations: number,
    opts: { gapWeight: number; stopAtZeroGaps: boolean; forbidGapIncrease: boolean },
  ): { state: SolverState; gaps: number; cost: number } {
    const state = cloneState(inputState);
    const gapW = opts.gapWeight;
    let currentCost = evalTotalCost(state, gapW);
    let currentGaps = countTotalTeacherGaps(state);
    let bestLocalState = cloneState(state);
    let bestLocalGaps = currentGaps;
    let bestLocalCost = currentCost;

    if (numClasses === 0 || (opts.stopAtZeroGaps && currentGaps === 0)) {
      return { state: bestLocalState, gaps: bestLocalGaps, cost: evalTotalCost(bestLocalState) };
    }

    const startTemp = opts.gapWeight > weights.teacherGap ? 220 : 95;
    const endTemp = 0.8;
    const cooling = Math.pow(endTemp / startTemp, 1 / Math.max(1, iterations));
    let temp = startTemp;

    const acceptSA = (deltaCost: number, deltaGaps: number) => {
      if (opts.forbidGapIncrease && deltaGaps > 0) return false;
      if (deltaCost <= 0 || rng() < Math.exp(-deltaCost / temp)) {
        currentCost += deltaCost;
        currentGaps += deltaGaps;
        return true;
      }
      return false;
    };

    for (let iter = 0; iter < iterations; iter++) {
      if (bestLocalCost === 0) break;
      if (opts.stopAtZeroGaps && bestLocalGaps === 0) break;

      let moved = false;
      const moveRoll = rng();
      const gapProb = opts.stopAtZeroGaps ? 0.48 : 0.3;

      if (moveRoll < gapProb && numTeachers > 0 && currentGaps > 0) {
        const tStart = Math.floor(rng() * numTeachers);
        let targetT = -1;
        let site: ReturnType<typeof findGapSites>[number] | null = null;
        for (let offset = 0; offset < numTeachers; offset++) {
          const t = (tStart + offset) % numTeachers;
          const sites = findGapSites(state, t);
          if (sites.length > 0) {
            targetT = t;
            site = sites[Math.floor(rng() * sites.length)];
            break;
          }
        }
        if (targetT !== -1 && site) {
          const busy = state.teacherBusy[targetT];
          const gapP = site.gapPeriods[Math.floor(rng() * site.gapPeriods.length)];
          const gapSlot = site.d * totalPeriods + gapP;
          const subRoll = rng();

          if (subRoll < 0.45) {
            // Same-day edge -> gap slot
            const edgeP = rng() < 0.5 ? site.first : site.last;
            const sEdge = site.d * totalPeriods + edgeP;
            const cEdge = busy[sEdge];
            if (cEdge !== -1 && classSlotActive[cEdge][gapSlot] === 1) {
              moved = tryKempeSwap(state, cEdge, sEdge, gapSlot, acceptSA, gapW);
            }
          } else if (subRoll < 0.78) {
            // Cross-day edge lesson of targetT -> gap slot
            const d2Start = Math.floor(rng() * numDays);
            for (let off = 0; off < numDays; off++) {
              const d2 = (d2Start + off) % numDays;
              if (d2 === site.d) continue;
              const base2 = d2 * totalPeriods;
              let f2 = -1;
              let l2 = -1;
              for (let p = site.sStart; p < site.sEnd; p++) {
                if (busy[base2 + p] !== -1) {
                  if (f2 === -1) f2 = p;
                  l2 = p;
                }
              }
              if (f2 !== -1) {
                const sPull = base2 + (rng() < 0.5 ? f2 : l2);
                const cPull = busy[sPull];
                if (cPull !== -1 && classSlotActive[cPull][gapSlot] === 1) {
                  moved = tryKempeSwap(state, cPull, sPull, gapSlot, acceptSA, gapW);
                  break;
                }
              }
            }
          } else {
            // Move edge lesson on gapped day to another valid slot (prefer adjacent to teacher's block on another day)
            const edgeP = rng() < 0.5 ? site.first : site.last;
            const sEdge = site.d * totalPeriods + edgeP;
            const cEdge = busy[sEdge];
            if (cEdge !== -1) {
              const validC = classValidSlots[cEdge];
              if (validC.length > 0) {
                const sTarget = validC[Math.floor(rng() * validC.length)];
                moved = tryKempeSwap(state, cEdge, sEdge, sTarget, acceptSA, gapW);
              }
            }
          }
        }
      } else if (moveRoll < gapProb + 0.25 && currItems.length > 0) {
        const cIdx = Math.floor(rng() * numClasses);
        const [startCI, endCI] = classCurrRanges[cIdx];
        if (endCI > startCI) {
          const g = state.grid[cIdx];
          const ciStart = startCI + Math.floor(rng() * (endCI - startCI));
          for (let k = 0; k < endCI - startCI; k++) {
            const ciIdx = startCI + ((ciStart - startCI + k) % (endCI - startCI));
            const ci = currItems[ciIdx];
            if (ci.doubleMode !== 'prefer' || ci.weeklyLessons < 2 || ci.maxPerDay < 2) continue;
            const singleSlots: { d: number; p: number; slot: number }[] = [];
            for (let d = 0; d < numDays; d++) {
              if (state.dayCurrCount[ciIdx * numDays + d] === 1) {
                const base = d * totalPeriods;
                for (let p = 0; p < totalPeriods; p++) {
                  if (g[base + p] === ciIdx) {
                    singleSlots.push({ d, p, slot: base + p });
                    break;
                  }
                }
              }
            }
            if (singleSlots.length >= 2) {
              const a = singleSlots[Math.floor(rng() * singleSlots.length)];
              let b = singleSlots[Math.floor(rng() * singleSlots.length)];
              if (b.slot === a.slot) b = singleSlots[(singleSlots.indexOf(a) + 1) % singleSlots.length];
              const adj: number[] = [];
              const inMorn = b.p < morningMax;
              const sStart = inMorn ? 0 : morningMax;
              const sEnd = inMorn ? morningMax : totalPeriods;
              if (b.p > sStart && classSlotActive[cIdx][b.d * totalPeriods + (b.p - 1)] === 1) {
                adj.push(b.d * totalPeriods + (b.p - 1));
              }
              if (b.p + 1 < sEnd && classSlotActive[cIdx][b.d * totalPeriods + (b.p + 1)] === 1) {
                adj.push(b.d * totalPeriods + (b.p + 1));
              }
              if (adj.length > 0) {
                moved = tryKempeSwap(state, cIdx, a.slot, adj[Math.floor(rng() * adj.length)], acceptSA, gapW);
              }
              break;
            }
          }
        }
      }

      if (!moved) {
        const cIdx = Math.floor(rng() * numClasses);
        const validC = classValidSlots[cIdx];
        if (validC.length > 1) {
          const s1 = validC[Math.floor(rng() * validC.length)];
          const s2 = validC[Math.floor(rng() * validC.length)];
          if (s1 !== s2 && (state.grid[cIdx][s1] !== -1 || state.grid[cIdx][s2] !== -1)) {
            tryKempeSwap(state, cIdx, s1, s2, acceptSA, gapW);
          }
        }
      }

      const better = opts.stopAtZeroGaps
        ? currentGaps < bestLocalGaps || (currentGaps === bestLocalGaps && currentCost < bestLocalCost)
        : currentCost < bestLocalCost;
      if (better) {
        bestLocalGaps = currentGaps;
        bestLocalCost = currentCost;
        bestLocalState = cloneState(state);
      }
      temp *= cooling;
    }

    if (opts.stopAtZeroGaps && bestLocalGaps > 0) {
      bestLocalGaps = tryEliminateTeacherGaps(bestLocalState, 5);
    }

    return {
      state: bestLocalState,
      gaps: bestLocalGaps,
      cost: evalTotalCost(bestLocalState),
    };
  }

  // ILS perturbation kick focused on teachers who currently have gaps
  function applyGapKick(baseState: SolverState): SolverState {
    const kicked = cloneState(baseState);
    const gappedClasses: number[] = [];
    for (let t = 0; t < numTeachers; t++) {
      if (countTeacherGaps(kicked, t) > 0) {
        const busy = kicked.teacherBusy[t];
        for (let s = 0; s < numSlotsTotal; s++) {
          const c = busy[s];
          if (c !== -1 && !gappedClasses.includes(c)) gappedClasses.push(c);
        }
      }
    }
    const kicks = 6 + Math.floor(rng() * 10);
    for (let k = 0; k < kicks; k++) {
      const cIdx =
        gappedClasses.length > 0 && rng() < 0.72
          ? gappedClasses[Math.floor(rng() * gappedClasses.length)]
          : Math.floor(rng() * numClasses);
      const vc = classValidSlots[cIdx];
      if (vc.length > 1) {
        const s1 = vc[Math.floor(rng() * vc.length)];
        const s2 = vc[Math.floor(rng() * vc.length)];
        if (s1 !== s2) tryKempeSwap(kicked, cIdx, s1, s2);
      }
    }
    return kicked;
  }

  function updateGlobalBest(candState: SolverState, candUnplaced: number[], candGaps: number, candCost: number) {
    if (bestState === null) {
      bestState = candState;
      bestUnplaced = candUnplaced;
      bestGaps = candGaps;
      bestCost = candCost;
      return;
    }
    if (candUnplaced.length < bestUnplaced.length) {
      bestState = candState;
      bestUnplaced = candUnplaced;
      bestGaps = candGaps;
      bestCost = candCost;
      return;
    }
    if (candUnplaced.length === bestUnplaced.length) {
      if (untilZeroGaps) {
        if (
          bestGaps === null ||
          candGaps < bestGaps ||
          (candGaps === bestGaps && candCost < bestCost)
        ) {
          bestState = candState;
          bestUnplaced = candUnplaced;
          bestGaps = candGaps;
          bestCost = candCost;
        }
      } else if (candCost < bestCost) {
        bestState = candState;
        bestUnplaced = candUnplaced;
        bestGaps = candGaps;
        bestCost = candCost;
      }
    }
  }

  function runFeasibilityAttempt() {
    attempt++;

    let res: { state: SolverState; unplaced: number[] };

    // If we already achieved 0 unplaced and are searching for 0 gaps, alternate ILS kicks and fresh restarts
    if (bestState !== null && bestUnplaced.length === 0 && untilZeroGaps && (bestGaps ?? 1) > 0) {
      gapSearchCycles++;
      if (gapSearchCycles % 2 === 1) {
        // ILS perturbation from bestState (guaranteed 0 unplaced via Kempe swaps!)
        res = { state: applyGapKick(bestState), unplaced: [] };
      } else {
        // Fresh 0-unplaced constructive attempt
        res = gapSearchCycles % 4 === 0 ? runConstructiveMRV(false) : runConstructiveStandard();
        if (res.unplaced.length > 0) {
          res = repairWithLNS(res.state, res.unplaced, 18);
        }
      }
    } else {
      // Phase 1: Focus on reaching 0 unplaced lessons
      if (attempt <= 2 || (bestState !== null && bestUnplaced.length === 0)) {
        res = runConstructiveStandard();
      } else if (attempt % 3 === 0) {
        res = runConstructiveMRV(true);
      } else if (attempt % 3 === 1) {
        res = runConstructiveMRV(false);
      } else {
        res = runConstructiveStandard();
      }

      if (res.unplaced.length > 0) {
        const lnsRounds = attempt === 1 ? 10 : res.unplaced.length <= 4 ? 26 : 16;
        res = repairWithLNS(res.state, res.unplaced, lnsRounds);
      }
    }

    // Update adaptive conflict weights & failure diagnostics
    if (res.unplaced.length > 0) {
      const seenTeacher = new Set<number>();
      const seenClass = new Set<number>();
      for (const cid of res.unplaced) {
        failCounts[cid]++;
        failWeights[cid] = Math.min(400, failWeights[cid] + 10);
        seenTeacher.add(currItems[cid].teacherIdx);
        seenClass.add(currItems[cid].classIdx);
      }
      for (let i = 0; i < currItems.length; i++) {
        if (seenTeacher.has(currItems[i].teacherIdx)) {
          failWeights[i] = Math.min(400, failWeights[i] + 1.2);
        }
        if (seenClass.has(currItems[i].classIdx)) {
          failWeights[i] = Math.min(400, failWeights[i] + 0.6);
        }
      }
    }

    let candState = res.state;
    let candGaps = countTotalTeacherGaps(candState);
    let candCost = evalTotalCost(candState);

    // Phase 2 (Gap elimination): whenever we have 0 unplaced and want 0 gaps, aggressively eliminate teacher gaps!
    if (res.unplaced.length === 0 && untilZeroGaps && candGaps > 0) {
      candGaps = tryEliminateTeacherGaps(candState, 4);
      if (candGaps > 0) {
        const gapWeightBoost = Math.max(weights.teacherGap * 4, 850);
        const gapIters = gapSearchCycles === 0 ? 18000 : 14000;
        const gapOpt = runOptimizationSA(candState, gapIters, {
          gapWeight: gapWeightBoost,
          stopAtZeroGaps: true,
          forbidGapIncrease: false,
        });
        candState = gapOpt.state;
        candGaps = gapOpt.gaps;
      }
      candCost = evalTotalCost(candState);
    }

    lastAttemptUnplaced = res.unplaced.length;
    lastAttemptGaps = candGaps;

    updateGlobalBest(candState, res.unplaced, candGaps, candCost);

    const elapsed = Date.now() - startTime;
    let done = false;

    const zeroUnplacedAchieved = bestUnplaced.length === 0;
    const zeroGapsAchieved = !untilZeroGaps || bestGaps === 0;

    if (zeroUnplacedAchieved && zeroGapsAchieved) {
      if (!untilZeroGaps) {
        // Grab a few quick extra samples on attempt 1 if fast, to pick cleanest start for SA
        if (attempt === 1) zeroUnplacedBonusSamples = Math.min(restarts, 6);
        if (bestCost === 0 || attempt >= zeroUnplacedBonusSamples || elapsed > 350) {
          done = true;
        }
      } else {
        // Achieved BOTH 0 unplaced AND 0 teacher gaps!
        done = true;
      }
    } else if (!untilZeroUnplaced && !untilZeroGaps) {
      if (attempt >= restarts) done = true;
    } else if (!untilZeroUnplaced && !zeroUnplacedAchieved && attempt >= restarts) {
      done = true;
    } else {
      if (maxTimeMs > 0 && elapsed >= maxTimeMs) done = true;
      if (maxAttempts > 0 && attempt >= maxAttempts) done = true;
    }

    return {
      attempt,
      currentUnplaced: lastAttemptUnplaced,
      bestUnplaced: bestUnplaced.length,
      currentGaps: lastAttemptGaps,
      bestGaps,
      done,
    };
  }

  function getProgress(phase?: 'feasibility' | 'gaps' | 'optimizing'): SolverProgress {
    const inferredPhase =
      phase ??
      (bestState !== null && bestUnplaced.length === 0 && untilZeroGaps ? 'gaps' : 'feasibility');
    return {
      phase: inferredPhase,
      attempt,
      bestUnplaced: bestState ? bestUnplaced.length : 0,
      currentUnplaced: lastAttemptUnplaced === Infinity ? 0 : lastAttemptUnplaced,
      bestGaps,
      currentGaps: lastAttemptGaps,
      elapsedMs: Date.now() - startTime,
      maxTimeMs: untilZeroUnplaced || untilZeroGaps ? maxTimeMs : 0,
      bottlenecks: buildBottlenecks(),
    };
  }

  function finalize(stoppedEarly = false): GenerationResult {
    if (!bestState) {
      runFeasibilityAttempt();
    }

    let unplacedList = [...bestUnplaced];
    const lockGaps = untilZeroGaps && bestUnplaced.length === 0 && bestGaps !== null;

    // Phase 3: Quality optimization (doubles, preferNot, class holes) via Kempe-swap SA + hill climbing
    // When lockGaps is true, strictly forbid any move that increases teacher gaps above bestGaps!
    const polishIters = lockGaps ? Math.min(saIterations, 22000) : saIterations;
    const polished = runOptimizationSA(bestState!, polishIters, {
      gapWeight: weights.teacherGap,
      stopAtZeroGaps: false,
      forbidGapIncrease: lockGaps,
    });
    const optimizedState = polished.state;
    let optimizedCost = polished.cost;

    const acceptStrict = (deltaCost: number, deltaGaps: number) => {
      if (lockGaps && deltaGaps > 0) return false;
      if (deltaCost < 0) {
        optimizedCost += deltaCost;
        return true;
      }
      return false;
    };

    if (numClasses > 0 && optimizedCost > 0) {
      for (let pass = 0; pass < 3; pass++) {
        let improved = false;
        for (let cIdx = 0; cIdx < numClasses; cIdx++) {
          const validC = classValidSlots[cIdx];
          for (let a = 0; a < validC.length; a++) {
            const s1 = validC[a];
            for (let b = a + 1; b < validC.length; b++) {
              const s2 = validC[b];
              if (optimizedState.grid[cIdx][s1] === -1 && optimizedState.grid[cIdx][s2] === -1) continue;
              if (tryKempeSwap(optimizedState, cIdx, s1, s2, acceptStrict)) improved = true;
            }
          }
        }
        if (!improved || optimizedCost === 0) break;
      }
    }

    // One final repair sweep if anything remained unplaced (SA may have opened new Kempe paths)
    if (unplacedList.length > 0) {
      unplacedList = repairUnplacedList(optimizedState, unplacedList, true);
    }

    const finalUnplaced: UnplacedLesson[] = unplacedList.map((currIdx) => {
      const ci = currItems[currIdx];
      return {
        classId: ci.classId,
        subjectId: ci.subjectId,
        teacherId: ci.teacherId,
        curriculumId: ci.origId,
      };
    });

    const schedule = createEmptySchedule(classes, numDays, totalPeriods);
    for (let cIdx = 0; cIdx < numClasses; cIdx++) {
      const cls = classes[cIdx];
      for (let d = 0; d < numDays; d++) {
        for (let p = 0; p < totalPeriods; p++) {
          const slot = d * totalPeriods + p;
          const currIdx = optimizedState.grid[cIdx][slot];
          if (currIdx !== -1) {
            const ci = currItems[currIdx];
            schedule[cls.id][d][p] = {
              subjectId: ci.subjectId,
              teacherId: ci.teacherId,
              curriculumId: ci.origId,
              locked: optimizedState.locked[cIdx][slot] === 1,
            };
          }
        }
      }
    }

    return {
      schedule,
      unplaced: finalUnplaced,
      evaluation: evaluateSchedule(data, schedule),
      elapsedMs: Date.now() - startTime,
      attempts: attempt,
      stoppedEarly,
      bottlenecks: finalUnplaced.length > 0 ? buildBottlenecks() : [],
    };
  }

  return {
    runFeasibilityAttempt,
    getProgress,
    finalize,
    getBestUnplaced: () => (bestState ? bestUnplaced.length : 0),
    getBestGaps: () => bestGaps,
    getAttempt: () => attempt,
  };
}

export function generateTimetable(
  data: TimetableData,
  options: GenerationOptions = {},
): GenerationResult {
  const session = createTimetableSolverSession(data, options);
  while (true) {
    const step = session.runFeasibilityAttempt();
    if (step.done) break;
  }
  return session.finalize(false);
}

export function checkManualSwap(
  data: TimetableData,
  schedule: TimetableGrid,
  classId: string,
  fromDay: number,
  fromPeriod: number,
  toDay: number,
  toPeriod: number,
): ManualSwapCheck {
  if (fromDay === toDay && fromPeriod === toPeriod) {
    return { valid: true, hardReasons: [], softWarnings: [] };
  }
  const cls = data.classes.find((c) => c.id === classId);
  if (!cls) return { valid: false, hardReasons: ['Turma não encontrada.'], softWarnings: [] };

  const morningMax = data.school.maxPeriods;
  const afternoonMax = data.school.afternoonMaxPeriods || 0;
  const totalPeriods = morningMax + afternoonMax;
  const grid = schedule[classId];
  const cellA = grid?.[fromDay]?.[fromPeriod] ?? null;
  const cellB = grid?.[toDay]?.[toPeriod] ?? null;

  const hardReasons: string[] = [];
  const softWarnings: string[] = [];

  if (!cellA) return { valid: false, hardReasons: ['Nenhuma aula selecionada.'], softWarnings: [] };
  if (cellA.locked || cellB?.locked) {
    hardReasons.push('Uma das aulas está travada (destrave o cadeado primeiro).');
  }
  if (!isClassSlotActive(cls, toDay, toPeriod, morningMax, afternoonMax)) {
    const pLbl = getPeriodLabel(data.school, toPeriod, getClassTimingSegment(cls)).label;
    hardReasons.push(`${cls.name} não possui aula em ${data.school.days[toDay]} (${pLbl}).`);
  }
  if (cellB && !isClassSlotActive(cls, fromDay, fromPeriod, morningMax, afternoonMax)) {
    const pLbl = getPeriodLabel(data.school, fromPeriod, getClassTimingSegment(cls)).label;
    hardReasons.push(`${cls.name} não possui aula em ${data.school.days[fromDay]} (${pLbl}).`);
  }

  const teacherMap = new Map(data.teachers.map((t) => [t.id, t]));

  function checkCellAt(cell: ScheduleCell | null, targetDay: number, targetPeriod: number, originDay: number) {
    if (!cell) return;
    const teacher = teacherMap.get(cell.teacherId);
    const pLbl = getPeriodLabel(data.school, targetPeriod, getClassTimingSegment(cls!)).label;
    if (teacher) {
      const av = getTeacherAvailability(teacher, targetDay, targetPeriod, cls!.segment);
      if (av === 'unavailable') {
        hardReasons.push(
          `${teacher.name} está indisponível em ${data.school.days[targetDay]} (${pLbl}).`,
        );
      } else if (av === 'prefer_not') {
        softWarnings.push(
          `${teacher.name} prefere evitar ${data.school.days[targetDay]} (${pLbl}).`,
        );
      }
      for (const otherCls of data.classes) {
        if (otherCls.id === classId) continue;
        const otherCell = schedule[otherCls.id]?.[targetDay]?.[targetPeriod];
        if (otherCell && otherCell.teacherId === cell.teacherId) {
          hardReasons.push(
            `${teacher.name} já dá aula no ${otherCls.name} em ${data.school.days[targetDay]} (${pLbl}).`,
          );
        }
      }
    }

    if (targetDay !== originDay) {
      const currItem = cls!.curriculum.find(
        (i) => i.id === cell.curriculumId || i.subjectId === cell.subjectId,
      );
      const maxPerDay = currItem ? Math.max(1, Number(currItem.maxPerDay) || 2) : 2;
      let count = 0;
      for (let p = 0; p < totalPeriods; p++) {
        if (p === targetPeriod) continue;
        const c = grid[targetDay]?.[p];
        if (c && (c.curriculumId === cell.curriculumId || c.subjectId === cell.subjectId)) count++;
      }
      if (count + 1 > maxPerDay) {
        softWarnings.push(
          `Excederia o limite de ${maxPerDay} aula(s)/dia dessa disciplina em ${data.school.days[targetDay]}.`,
        );
      }
    }
  }

  checkCellAt(cellA, toDay, toPeriod, fromDay);
  checkCellAt(cellB, fromDay, fromPeriod, toDay);

  return { valid: hardReasons.length === 0, hardReasons, softWarnings };
}

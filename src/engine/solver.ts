import type {
  AvailabilityStatus,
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
): AvailabilityStatus {
  if (!teacher || !teacher.availability) return 'available';
  const row = teacher.availability[dayIdx];
  if (!row || periodIdx >= row.length) return 'available';
  return row[periodIdx] || 'available';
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
  // Track which (d, p) slots are actually active in at least one class assigned to teacher
  const teacherSlotMask = new Map<string, boolean[][]>();

  for (const cls of data.classes) {
    const clsCapacity = getClassWeeklyCapacity(cls, numDays, morningMax, afternoonMax);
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

      let mask = teacherSlotMask.get(teacher.id);
      if (!mask) {
        mask = Array.from({ length: numDays }, () => new Array<boolean>(totalPeriods).fill(false));
        teacherSlotMask.set(teacher.id, mask);
      }

      let maxPossibleInClass = 0;
      for (let d = 0; d < numDays; d++) {
        let dayAvail = 0;
        for (let p = 0; p < totalPeriods; p++) {
          if (!isClassSlotActive(cls, d, p, morningMax, afternoonMax)) continue;
          mask[d][p] = true;
          if (getTeacherAvailability(teacher, d, p) !== 'unavailable') dayAvail++;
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
    const mask = teacherSlotMask.get(teacher.id);
    let availCount = 0;
    for (let d = 0; d < numDays; d++) {
      for (let p = 0; p < totalPeriods; p++) {
        if (mask && !mask[d][p]) continue;
        if (getTeacherAvailability(teacher, d, p) !== 'unavailable') availCount++;
      }
    }
    teacherActiveSlots.set(teacher.id, availCount);

    if (load > availCount) {
      errors.push(
        `${teacher.name} tem ${load} aulas atribuídas, mas apenas ${availCount} horário(s) disponível(is) nos turnos das suas turmas.`,
      );
    } else if (load > 0 && availCount - load <= 1 && load >= 6) {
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
    const breakAfter = getSegmentSchedule(data.school, cls.segment).breakAfterPeriod;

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
          const pLbl = getPeriodLabel(data.school, p, cls.segment).label;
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
          const av = getTeacherAvailability(teacher, d, p);
          if (av === 'unavailable') {
            const pLbl = getPeriodLabel(data.school, p, cls.segment).label;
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

export function generateTimetable(
  data: TimetableData,
  options: { keepLocked?: boolean; restarts?: number; saIterations?: number; seed?: number } = {},
): GenerationResult {
  const startTime = Date.now();
  const keepLocked = options.keepLocked !== false;
  const restarts = options.restarts ?? 10;
  const saIterations = options.saIterations ?? 36000;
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
    (c) => getSegmentSchedule(data.school, c.segment).breakAfterPeriod,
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

  const teacherAvail: Uint8Array[][] = teachers.map((t) =>
    Array.from({ length: numDays }, (_, d) => {
      const row = new Uint8Array(totalPeriods);
      for (let p = 0; p < totalPeriods; p++) {
        const st = getTeacherAvailability(t, d, p);
        row[p] = st === 'unavailable' ? 0 : st === 'prefer_not' ? 2 : 1;
      }
      return row;
    }),
  );

  const currItems: InternalCurrItem[] = [];
  const currIdxById = new Map<string, number>();
  for (let cIdx = 0; cIdx < numClasses; cIdx++) {
    const cls = classes[cIdx];
    for (const item of cls.curriculum) {
      const weekly = Number(item.weeklyLessons) || 0;
      if (weekly <= 0) continue;
      const tIdx = teacherIdxById.get(item.teacherId);
      if (tIdx === undefined) continue;
      const id = currItems.length;
      currIdxById.set(item.id, id);
      currItems.push({
        id,
        origId: item.id,
        classIdx: cIdx,
        classId: cls.id,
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
              if (teacherAvail[ci.teacherIdx][d][p] !== 0 && lockedCountByCurr[currIdx] < ci.weeklyLessons) {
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
    let av = 0;
    for (let d = 0; d < numDays; d++) {
      for (let p = 0; p < totalPeriods; p++) {
        if (teacherAvail[t][d][p] !== 0) av++;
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
    if (teacherAvail[ci.teacherIdx][d][p] === 0) return false;
    if (state.teacherBusy[ci.teacherIdx][slot] !== -1) return false;
    if (state.dayCurrCount[currIdx * numDays + d] + 1 > ci.maxPerDay) return false;
    return true;
  }

  // Evaluate teacher gaps per shift (morning and afternoon separately!)
  function evalTeacherCost(state: SolverState, tIdx: number): number {
    const busy = state.teacherBusy[tIdx];
    const avail = teacherAvail[tIdx];
    let cost = 0;
    for (let d = 0; d < numDays; d++) {
      const base = d * totalPeriods;
      // Morning shift
      let mFirst = -1;
      let mLast = -1;
      let mCnt = 0;
      for (let p = 0; p < morningMax; p++) {
        if (busy[base + p] !== -1) {
          if (mFirst === -1) mFirst = p;
          mLast = p;
          mCnt++;
          if (avail[d][p] === 2) cost += weights.preferNot;
        }
      }
      if (mFirst !== -1) cost += (mLast - mFirst + 1 - mCnt) * weights.teacherGap;

      // Afternoon shift
      if (afternoonMax > 0) {
        let aFirst = -1;
        let aLast = -1;
        let aCnt = 0;
        for (let p = morningMax; p < totalPeriods; p++) {
          if (busy[base + p] !== -1) {
            if (aFirst === -1) aFirst = p;
            aLast = p;
            aCnt++;
            if (avail[d][p] === 2) cost += weights.preferNot;
          }
        }
        if (aFirst !== -1) cost += (aLast - aFirst + 1 - aCnt) * weights.teacherGap;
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

  function evalTotalCost(state: SolverState): number {
    let total = 0;
    for (let t = 0; t < numTeachers; t++) total += evalTeacherCost(state, t);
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
      if (teacherAvail[tIdx][d][p + k] === 2) score += weights.preferNot * 1.5;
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
    acceptFn?: (delta: number) => boolean,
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
        if (teacherAvail[ci1.teacherIdx][d2][p2] === 0) return false;
        const clashClass = state.teacherBusy[ci1.teacherIdx][s2];
        if (clashClass !== -1 && !kempeInChain[clashClass]) {
          kempeInChain[clashClass] = 1;
          kempeList[tail++] = clashClass;
        }
      }
      if (curr2 !== -1) {
        const ci2 = currItems[curr2];
        if (teacherAvail[ci2.teacherIdx][d1][p1] === 0) return false;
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
      for (let i = 0; i < tail; i++) oldCost += evalClassCost(state, kempeList[i]);
      for (let i = 0; i < affectedTeachers.length; i++) oldCost += evalTeacherCost(state, affectedTeachers[i]);

      applyKempeSwap(state, tail, s1, s2, d1, d2);

      let newCost = 0;
      for (let i = 0; i < tail; i++) newCost += evalClassCost(state, kempeList[i]);
      for (let i = 0; i < affectedTeachers.length; i++) newCost += evalTeacherCost(state, affectedTeachers[i]);

      if (!acceptFn(newCost - oldCost)) {
        applyKempeSwap(state, tail, s1, s2, d1, d2);
        return false;
      }
      return true;
    }

    applyKempeSwap(state, tail, s1, s2, d1, d2);
    return true;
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
      if (teacherAvail[tIdx][d][p] === 0) continue;
      if (state.locked[cIdx][slot]) continue;
      candidates.push({ d, p, slot });
    }
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = candidates[i];
      candidates[i] = candidates[j];
      candidates[j] = tmp;
    }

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
    return false;
  }

  function runConstructive() {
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
      return slack * 2 - teacherTotalLoad[ci.teacherIdx] * 0.5 + (t.size === 2 ? -15 : 0) + rng() * 4;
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
            // Do not cross from morning into afternoon for a double block!
            if (p + 1 === morningMax) continue;
            const s1 = d * totalPeriods + p;
            const s2 = s1 + 1;
            if (classSlotActive[cIdx][s1] !== 1 || classSlotActive[cIdx][s2] !== 1) continue;
            if (state.grid[cIdx][s1] !== -1 || state.grid[cIdx][s2] !== -1) continue;
            if (teacherAvail[ci.teacherIdx][d][p] === 0 || teacherAvail[ci.teacherIdx][d][p + 1] === 0) continue;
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

    const stillUnplaced: number[] = [];
    for (const currIdx of unplacedSingles) {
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
      if (bestD !== -1) place(state, ci.classIdx, bestD, bestP, currIdx, false);
      else if (!tryEjectionPlace(state, currIdx)) stillUnplaced.push(currIdx);
    }

    return { state, unplaced: stillUnplaced, cost: evalTotalCost(state) };
  }

  let bestRun: ReturnType<typeof runConstructive> | null = null;
  for (let r = 0; r < restarts; r++) {
    const res = runConstructive();
    if (
      !bestRun ||
      res.unplaced.length < bestRun.unplaced.length ||
      (res.unplaced.length === bestRun.unplaced.length && res.cost < bestRun.cost)
    ) {
      bestRun = res;
    }
    if (bestRun.unplaced.length === 0 && bestRun.cost === 0) break;
  }

  const state = bestRun!.state;
  const unplacedList = bestRun!.unplaced;
  let currentCost = evalTotalCost(state);
  let bestState = cloneState(state);
  let bestCost = currentCost;

  if (numClasses > 0 && currentCost > 0) {
    const startTemp = 95;
    const endTemp = 0.8;
    const cooling = Math.pow(endTemp / startTemp, 1 / Math.max(1, saIterations));
    let temp = startTemp;

    const acceptSA = (delta: number) => {
      if (delta <= 0) {
        currentCost += delta;
        return true;
      }
      if (rng() < Math.exp(-delta / temp)) {
        currentCost += delta;
        return true;
      }
      return false;
    };

    for (let iter = 0; iter < saIterations; iter++) {
      if (bestCost === 0) break;
      let moved = false;
      const moveRoll = rng();

      if (moveRoll < 0.3 && numTeachers > 0) {
        const tStart = Math.floor(rng() * numTeachers);
        let targetT = -1;
        let targetD = -1;
        let gapP = -1;
        let edgeP = -1;
        for (let offset = 0; offset < numTeachers; offset++) {
          const t = (tStart + offset) % numTeachers;
          const busy = state.teacherBusy[t];
          for (let d = 0; d < numDays; d++) {
            const base = d * totalPeriods;
            // Check morning gaps
            let first = -1;
            let last = -1;
            let cnt = 0;
            for (let p = 0; p < morningMax; p++) {
              if (busy[base + p] !== -1) {
                if (first === -1) first = p;
                last = p;
                cnt++;
              }
            }
            if (first !== -1 && last - first + 1 > cnt) {
              targetT = t;
              targetD = d;
              for (let p = first + 1; p < last; p++) {
                if (busy[base + p] === -1) {
                  gapP = p;
                  break;
                }
              }
              edgeP = rng() < 0.5 ? first : last;
              break;
            }
          }
          if (targetT !== -1) break;
        }
        if (targetT !== -1) {
          const sEdge = targetD * totalPeriods + edgeP;
          const cEdge = state.teacherBusy[targetT][sEdge];
          if (cEdge !== -1) {
            const validC = classValidSlots[cEdge];
            const gapSlot = targetD * totalPeriods + gapP;
            if (validC.length > 0) {
              const sTarget =
                rng() < 0.55 && classSlotActive[cEdge][gapSlot] === 1
                  ? gapSlot
                  : validC[Math.floor(rng() * validC.length)];
              moved = tryKempeSwap(state, cEdge, sEdge, sTarget, acceptSA);
            }
          }
        }
      } else if (moveRoll < 0.55 && currItems.length > 0) {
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
                moved = tryKempeSwap(state, cIdx, a.slot, adj[Math.floor(rng() * adj.length)], acceptSA);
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
            tryKempeSwap(state, cIdx, s1, s2, acceptSA);
          }
        }
      }

      if (currentCost < bestCost) {
        bestCost = currentCost;
        bestState = cloneState(state);
      }
      temp *= cooling;
    }

    const acceptStrict = (delta: number) => {
      if (delta < 0) {
        bestCost += delta;
        return true;
      }
      return false;
    };

    for (let pass = 0; pass < 3; pass++) {
      let improved = false;
      for (let cIdx = 0; cIdx < numClasses; cIdx++) {
        const validC = classValidSlots[cIdx];
        for (let a = 0; a < validC.length; a++) {
          const s1 = validC[a];
          for (let b = a + 1; b < validC.length; b++) {
            const s2 = validC[b];
            if (bestState.grid[cIdx][s1] === -1 && bestState.grid[cIdx][s2] === -1) continue;
            if (tryKempeSwap(bestState, cIdx, s1, s2, acceptStrict)) improved = true;
          }
        }
      }
      if (!improved || bestCost === 0) break;
    }
  }

  const finalUnplaced: UnplacedLesson[] = [];
  for (const currIdx of unplacedList) {
    if (!tryEjectionPlace(bestState, currIdx)) {
      const ci = currItems[currIdx];
      finalUnplaced.push({
        classId: ci.classId,
        subjectId: ci.subjectId,
        teacherId: ci.teacherId,
        curriculumId: ci.origId,
      });
    }
  }

  const schedule = createEmptySchedule(classes, numDays, totalPeriods);
  for (let cIdx = 0; cIdx < numClasses; cIdx++) {
    const cls = classes[cIdx];
    for (let d = 0; d < numDays; d++) {
      for (let p = 0; p < totalPeriods; p++) {
        const slot = d * totalPeriods + p;
        const currIdx = bestState.grid[cIdx][slot];
        if (currIdx !== -1) {
          const ci = currItems[currIdx];
          schedule[cls.id][d][p] = {
            subjectId: ci.subjectId,
            teacherId: ci.teacherId,
            curriculumId: ci.origId,
            locked: bestState.locked[cIdx][slot] === 1,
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
  };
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
    const pLbl = getPeriodLabel(data.school, toPeriod, cls.segment).label;
    hardReasons.push(`${cls.name} não possui aula em ${data.school.days[toDay]} (${pLbl}).`);
  }
  if (cellB && !isClassSlotActive(cls, fromDay, fromPeriod, morningMax, afternoonMax)) {
    const pLbl = getPeriodLabel(data.school, fromPeriod, cls.segment).label;
    hardReasons.push(`${cls.name} não possui aula em ${data.school.days[fromDay]} (${pLbl}).`);
  }

  const teacherMap = new Map(data.teachers.map((t) => [t.id, t]));

  function checkCellAt(cell: ScheduleCell | null, targetDay: number, targetPeriod: number, originDay: number) {
    if (!cell) return;
    const teacher = teacherMap.get(cell.teacherId);
    const pLbl = getPeriodLabel(data.school, targetPeriod, cls!.segment).label;
    if (teacher) {
      const av = getTeacherAvailability(teacher, targetDay, targetPeriod);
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

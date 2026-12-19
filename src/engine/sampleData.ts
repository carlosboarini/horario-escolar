import type {
  AvailabilityStatus,
  CurriculumItem,
  DoubleMode,
  PeriodSlot,
  SchoolClass,
  SchoolConfig,
  Subject,
  Teacher,
  TimetableData,
} from '../types/timetable';
import { createEmptySchedule, generateTimetable, getTotalPeriods } from './solver';

export const SUBJECT_COLORS = [
  '#2563eb', '#dc2626', '#059669', '#d97706', '#0d9488', '#4f46e5',
  '#16a34a', '#db2777', '#0284c7', '#7c3aed', '#65a30d', '#ea580c',
  '#0891b2', '#be123c', '#ca8a04', '#475569',
];

export function makeAvailability(
  days: number,
  periods: number,
  rules: {
    unavailableDays?: number[];
    unavailablePeriods?: number[];
    unavailableSlots?: [number, number][];
    preferNotSlots?: [number, number][];
  } = {},
): AvailabilityStatus[][] {
  return Array.from({ length: days }, (_, d) =>
    Array.from({ length: periods }, (_, p) => {
      let st: AvailabilityStatus = 'available';
      if (rules.unavailableDays?.includes(d)) st = 'unavailable';
      if (rules.unavailablePeriods?.includes(p)) st = 'unavailable';
      if (rules.unavailableSlots?.some(([dd, pp]) => dd === d && pp === p)) st = 'unavailable';
      if (st === 'available' && rules.preferNotSlots?.some(([dd, pp]) => dd === d && pp === p)) {
        st = 'prefer_not';
      }
      return st;
    }),
  );
}

export function createDefaultSubjects(): Subject[] {
  return [
    { id: 'mat', name: 'Matemática', code: 'MAT', color: '#2563eb', defaultMaxPerDay: 2, defaultDouble: 'prefer' },
    { id: 'port', name: 'Língua Portuguesa', code: 'PORT', color: '#dc2626', defaultMaxPerDay: 2, defaultDouble: 'prefer' },
    { id: 'red', name: 'Redação', code: 'RED', color: '#be123c', defaultMaxPerDay: 2, defaultDouble: 'prefer' },
    { id: 'lit', name: 'Literatura', code: 'LIT', color: '#e11d48', defaultMaxPerDay: 2, defaultDouble: 'prefer' },
    { id: 'cien', name: 'Ciências', code: 'CIEN', color: '#059669', defaultMaxPerDay: 2, defaultDouble: 'prefer' },
    { id: 'hist', name: 'História', code: 'HIST', color: '#d97706', defaultMaxPerDay: 2, defaultDouble: 'neutral' },
    { id: 'geo', name: 'Geografia', code: 'GEO', color: '#0d9488', defaultMaxPerDay: 2, defaultDouble: 'neutral' },
    { id: 'ing', name: 'Inglês', code: 'ING', color: '#4f46e5', defaultMaxPerDay: 1, defaultDouble: 'avoid' },
    { id: 'edf', name: 'Educação Física', code: 'EDF', color: '#16a34a', defaultMaxPerDay: 2, defaultDouble: 'prefer' },
    { id: 'art', name: 'Artes', code: 'ART', color: '#db2777', defaultMaxPerDay: 2, defaultDouble: 'prefer' },
    { id: 'fis', name: 'Física', code: 'FIS', color: '#0284c7', defaultMaxPerDay: 2, defaultDouble: 'prefer' },
    { id: 'quim', name: 'Química', code: 'QUIM', color: '#7c3aed', defaultMaxPerDay: 2, defaultDouble: 'prefer' },
    { id: 'bio', name: 'Biologia', code: 'BIO', color: '#65a30d', defaultMaxPerDay: 2, defaultDouble: 'prefer' },
    { id: 'fil', name: 'Filosofia', code: 'FIL', color: '#0891b2', defaultMaxPerDay: 1, defaultDouble: 'avoid' },
    { id: 'soc', name: 'Sociologia', code: 'SOC', color: '#ea580c', defaultMaxPerDay: 1, defaultDouble: 'avoid' },
  ];
}

export function createDefaultMorningPeriodsFund(): PeriodSlot[] {
  // Fundamental II: 50 min/aula, intervalo de 30 min às 09:00 (após 2ª aula: 09:00–09:30)
  return [
    { index: 0, label: '1ª Aula', start: '07:20', end: '08:10', shift: 'morning' },
    { index: 1, label: '2ª Aula', start: '08:10', end: '09:00', shift: 'morning' },
    { index: 2, label: '3ª Aula', start: '09:30', end: '10:20', shift: 'morning' },
    { index: 3, label: '4ª Aula', start: '10:20', end: '11:10', shift: 'morning' },
    { index: 4, label: '5ª Aula', start: '11:10', end: '12:00', shift: 'morning' },
    { index: 5, label: '6ª Aula', start: '12:00', end: '12:50', shift: 'morning' },
    { index: 6, label: '7ª Aula', start: '12:50', end: '13:40', shift: 'morning' },
  ];
}

export function createDefaultMorningPeriodsEM(): PeriodSlot[] {
  // Ensino Médio: 50 min/aula, intervalo de 30 min às 09:50 (após 3ª aula: 09:50–10:20)
  return [
    { index: 0, label: '1ª Aula', start: '07:20', end: '08:10', shift: 'morning' },
    { index: 1, label: '2ª Aula', start: '08:10', end: '09:00', shift: 'morning' },
    { index: 2, label: '3ª Aula', start: '09:00', end: '09:50', shift: 'morning' },
    { index: 3, label: '4ª Aula', start: '10:20', end: '11:10', shift: 'morning' },
    { index: 4, label: '5ª Aula', start: '11:10', end: '12:00', shift: 'morning' },
    { index: 5, label: '6ª Aula', start: '12:00', end: '12:50', shift: 'morning' },
    { index: 6, label: '7ª Aula', start: '12:50', end: '13:40', shift: 'morning' },
  ];
}

export function createDefaultAfternoonPeriods(): PeriodSlot[] {
  return [
    { index: 7, label: '1ª Tarde', start: '14:30', end: '15:20', shift: 'afternoon' },
    { index: 8, label: '2ª Tarde', start: '15:20', end: '16:10', shift: 'afternoon' },
  ];
}

export function createDefaultSchoolConfig(): SchoolConfig {
  const fundPeriods = createDefaultMorningPeriodsFund();
  const emPeriods = createDefaultMorningPeriodsEM();
  const aftPeriods = createDefaultAfternoonPeriods();

  return {
    name: 'Colégio Horizonte',
    days: ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta'],
    maxPeriods: 7,
    afternoonMaxPeriods: 2,
    breakAfterPeriod: 3,
    allowDoubleAcrossBreak: false,
    periods: emPeriods,
    afternoonPeriods: aftPeriods,
    segmentSchedules: {
      'Fundamental II': {
        breakAfterPeriod: 2,
        breakStart: '09:00',
        breakEnd: '09:30',
        breakDurationMinutes: 30,
        periods: fundPeriods,
      },
      'Ensino Médio': {
        breakAfterPeriod: 3,
        breakStart: '09:50',
        breakEnd: '10:20',
        breakDurationMinutes: 30,
        periods: emPeriods,
      },
    },
    weights: {
      teacherGap: 120,
      doubleLesson: 45,
      preferNot: 30,
      splitSameDay: 50,
      classHole: 90,
      doubleAcrossBreak: 35,
    },
  };
}

export function createSampleSchoolData(): TimetableData {
  const school = createDefaultSchoolConfig();
  const totalP = getTotalPeriods(school); // 7 morning + 2 afternoon = 9
  const subjects = createDefaultSubjects();

  const teachers: Teacher[] = [
    { id: 't1', name: 'Prof. Carlos Mendes', subjectIds: ['mat'], maxWeeklyLessons: 26, availability: makeAvailability(5, totalP, { unavailablePeriods: [6, 7, 8], preferNotSlots: [[4, 4]] }) },
    { id: 't2', name: 'Profa. Ana Paula Silva', subjectIds: ['mat'], maxWeeklyLessons: 20, availability: makeAvailability(5, totalP, { unavailableDays: [4] }) },
    { id: 't3', name: 'Profa. Beatriz Oliveira', subjectIds: ['port'], maxWeeklyLessons: 26, availability: makeAvailability(5, totalP, { unavailablePeriods: [6, 7, 8], preferNotSlots: [[0, 0]] }) },
    { id: 't4', name: 'Prof. Ricardo Almeida', subjectIds: ['port', 'lit'], maxWeeklyLessons: 22, availability: makeAvailability(5, totalP, { unavailableDays: [0] }) },
    { id: 't13', name: 'Profa. Patrícia Gomes', subjectIds: ['red'], maxWeeklyLessons: 20, availability: makeAvailability(5, totalP, { unavailableDays: [0] }) },
    { id: 't5', name: 'Profa. Fernanda Costa', subjectIds: ['cien', 'bio'], maxWeeklyLessons: 22, availability: makeAvailability(5, totalP, { unavailableSlots: [[0, 0], [2, 0]], unavailablePeriods: [7, 8] }) },
    { id: 't6', name: 'Prof. Marcelo Duarte', subjectIds: ['bio', 'quim'], maxWeeklyLessons: 22, availability: makeAvailability(5, totalP, { unavailableDays: [2] }) },
    { id: 't7', name: 'Prof. Lucas Ferreira', subjectIds: ['fis', 'fil'], maxWeeklyLessons: 22, availability: makeAvailability(5, totalP, { unavailableSlots: [[0, 6], [4, 6]] }) },
    { id: 't8', name: 'Profa. Juliana Rocha', subjectIds: ['hist'], maxWeeklyLessons: 24, availability: makeAvailability(5, totalP, { preferNotSlots: [[4, 6]] }) },
    { id: 't9', name: 'Prof. Eduardo Santos', subjectIds: ['geo'], maxWeeklyLessons: 24, availability: makeAvailability(5, totalP, { preferNotSlots: [[0, 6]] }) },
    { id: 't10', name: 'Profa. Camila Nogueira', subjectIds: ['ing'], maxWeeklyLessons: 20, availability: makeAvailability(5, totalP, { unavailableDays: [4] }) },
    { id: 't11', name: 'Prof. Rafael Souza', subjectIds: ['edf'], maxWeeklyLessons: 20, availability: makeAvailability(5, totalP, { unavailableDays: [2] }) },
    { id: 't12', name: 'Profa. Mariana Lima', subjectIds: ['art', 'soc'], maxWeeklyLessons: 22, availability: makeAvailability(5, totalP, { unavailableSlots: [[0, 0], [4, 6]] }) },
  ];

  let cid = 1;
  const item = (
    subjectId: string,
    teacherId: string,
    weeklyLessons: number,
    maxPerDay: number,
    doubleMode: DoubleMode,
  ): CurriculumItem => ({
    id: `cur_${cid++}`,
    subjectId,
    teacherId,
    weeklyLessons,
    maxPerDay,
    doubleMode,
  });

  // Fundamental II: 5 aulas/dia + 6ª aula em 2 dias (Terça e Quinta) = 27 aulas/semana
  const makeFund2 = (id: string, name: string): SchoolClass => ({
    id,
    name,
    segment: 'Fundamental II',
    periodsPerDay: 5,
    dailyPeriods: [5, 6, 5, 6, 5],
    afternoonPeriods: [0, 0, 0, 0, 0],
    curriculum: [
      item('mat', 't1', 5, 2, 'prefer'),
      item('port', 't3', 5, 2, 'prefer'),
      item('red', 't13', 2, 2, 'prefer'),
      item('cien', 't5', 3, 2, 'prefer'),
      item('hist', 't8', 3, 2, 'neutral'),
      item('geo', 't9', 3, 2, 'neutral'),
      item('ing', 't10', 2, 1, 'avoid'),
      item('edf', 't11', 2, 2, 'prefer'),
      item('art', 't12', 2, 2, 'prefer'),
    ],
  });

  // 1ª e 2ª Série EM: 6 aulas/dia + 7ª aula em 1 dia (Quarta) = 31 aulas/semana
  const makeEM12 = (id: string, name: string, bioTeacher: string): SchoolClass => ({
    id,
    name,
    segment: 'Ensino Médio',
    periodsPerDay: 6,
    dailyPeriods: [6, 6, 7, 6, 6],
    afternoonPeriods: [0, 0, 0, 0, 0],
    curriculum: [
      item('mat', 't2', 4, 2, 'prefer'),
      item('port', 't4', 4, 2, 'prefer'),
      item('red', 't13', 2, 2, 'prefer'),
      item('fis', 't7', 3, 2, 'prefer'),
      item('quim', 't6', 3, 2, 'prefer'),
      item('bio', bioTeacher, 3, 2, 'prefer'),
      item('hist', 't8', 2, 2, 'neutral'),
      item('geo', 't9', 2, 2, 'neutral'),
      item('ing', 't10', 2, 1, 'avoid'),
      item('edf', 't11', 2, 2, 'prefer'),
      item('art', 't12', 1, 1, 'avoid'),
      item('fil', 't7', 2, 1, 'avoid'),
      item('soc', 't12', 1, 1, 'avoid'),
    ],
  });

  // 3ª Série EM: 7 aulas/dia de manhã (35) + 2 aulas à tarde na Terça (Geografia) = 37 aulas/semana
  const makeEM3 = (id: string, name: string): SchoolClass => ({
    id,
    name,
    segment: 'Ensino Médio',
    periodsPerDay: 7,
    dailyPeriods: [7, 7, 7, 7, 7],
    afternoonPeriods: [0, 2, 0, 0, 0],
    curriculum: [
      item('mat', 't2', 5, 2, 'prefer'),
      item('port', 't4', 4, 2, 'prefer'),
      item('red', 't13', 2, 2, 'prefer'),
      item('lit', 't4', 2, 2, 'prefer'),
      item('fis', 't7', 4, 2, 'prefer'),
      item('quim', 't6', 4, 2, 'prefer'),
      item('bio', 't6', 4, 2, 'prefer'),
      item('hist', 't8', 3, 2, 'neutral'),
      item('geo', 't9', 3, 2, 'neutral'),
      item('ing', 't10', 2, 1, 'avoid'),
      item('edf', 't11', 2, 2, 'prefer'),
      item('fil', 't7', 1, 1, 'avoid'),
      item('soc', 't12', 1, 1, 'avoid'),
    ],
  });

  const classes: SchoolClass[] = [
    makeFund2('c_6a', '6º Ano A'),
    makeFund2('c_6b', '6º Ano B'),
    makeFund2('c_7a', '7º Ano A'),
    makeFund2('c_8a', '8º Ano A'),
    makeFund2('c_9a', '9º Ano A'),
    makeEM12('c_1em', '1ª Série EM', 't5'),
    makeEM12('c_2em', '2ª Série EM', 't6'),
    makeEM3('c_3em', '3ª Série EM'),
  ];

  const base: TimetableData = apply9AnoSharesEmBreakRule(
    apply9AnoRedacaoRule(
      applyEm3TuesdayAfternoonRule({
        school,
        subjects,
        teachers,
        classes,
        schedule: createEmptySchedule(classes, school.days.length, totalP),
        unplaced: [],
      }),
    ),
  );

  const generated = generateTimetable(base, {
    keepLocked: true,
    untilZeroUnplaced: true,
    untilZeroGaps: true,
    maxTimeMs: 5000,
    seed: 2026,
  });
  base.schedule = generated.schedule;
  base.unplaced = generated.unplaced;
  return base;
}

/**
 * 3ª Série EM: as duas aulas da tarde (terça-feira) são de Geografia.
 * Não altera turmas, professores nem disponibilidades: usa as aulas de Geografia
 * que já existem na matriz da turma (2 à tarde + as restantes pela manhã) e só
 * trava o horário se o professor de Geografia não estiver indisponível.
 */
export function applyEm3TuesdayAfternoonRule(data: TimetableData): TimetableData {
  const numDays = data.school.days.length;
  const morningMax = data.school.maxPeriods;
  const afternoonMax = data.school.afternoonMaxPeriods || 0;
  const totalPeriods = morningMax + afternoonMax;
  if (numDays < 2 || afternoonMax < 2) return data;

  const tueIdxFound = data.school.days.findIndex((d) => /ter[cç]/i.test(d));
  const tueIdx = tueIdxFound >= 0 ? tueIdxFound : 1;

  const geoSubjIds = new Set(
    data.subjects
      .filter((s) => s.id === 'geo' || /geografia/i.test(s.name))
      .map((s) => s.id),
  );
  if (geoSubjIds.size === 0) return data;

  const teacherMap = new Map(data.teachers.map((t) => [t.id, t]));

  const schedule: TimetableData['schedule'] = {};
  for (const cls of data.classes) {
    const src = data.schedule[cls.id];
    schedule[cls.id] = Array.from({ length: numDays }, (_, d) =>
      Array.from({ length: totalPeriods }, (_, p) => {
        const cell = src?.[d]?.[p] ?? null;
        return cell ? { ...cell } : null;
      }),
    );
  }

  const classes = data.classes.map((cls) => {
    const isEm3 = cls.id === 'c_3em' || /3[ªa]\s*s[eé]rie/i.test(cls.name);
    if (!isEm3) return cls;

    const geoItem = cls.curriculum.find((it) => geoSubjIds.has(it.subjectId) && it.weeklyLessons > 0);
    if (!geoItem || !geoItem.teacherId) return cls;

    const nextAft = Array.from({ length: numDays }, (_, d) => (d === tueIdx ? 2 : 0));
    const grid = schedule[cls.id];

    // Libera qualquer aula da tarde (inclui Filosofia/Sociologia fixadas pela regra anterior)
    for (let d = 0; d < numDays; d++) {
      for (let p = morningMax; p < totalPeriods; p++) {
        grid[d][p] = null;
      }
    }

    // Remove Geografia solta (será regerada); mantém Geografia travada na manhã
    let keptGeo = 0;
    for (let d = 0; d < numDays; d++) {
      for (let p = 0; p < morningMax; p++) {
        const cell = grid[d][p];
        if (!cell) continue;
        if (cell.curriculumId === geoItem.id || cell.subjectId === geoItem.subjectId) {
          if (cell.locked) keptGeo++;
          else grid[d][p] = null;
        }
      }
    }

    const teacher = teacherMap.get(geoItem.teacherId);
    const toLock = Math.max(0, Math.min(2, geoItem.weeklyLessons - keptGeo));
    for (let i = 0; i < toLock; i++) {
      const p = morningMax + i;
      const av = teacher?.segmentAvailability?.[cls.segment]?.[tueIdx]?.[p] ?? teacher?.availability?.[tueIdx]?.[p];
      if (av === 'unavailable') continue; // respeita a disponibilidade já registrada
      grid[tueIdx][p] = {
        subjectId: geoItem.subjectId,
        teacherId: geoItem.teacherId,
        curriculumId: geoItem.id,
        locked: true,
      };
    }

    return {
      ...cls,
      afternoonPeriods: nextAft,
    };
  });

  return {
    ...data,
    classes,
    schedule,
  };
}

/**
 * 9º Ano: o intervalo e os horários das aulas seguem o Ensino Médio.
 * Só define `timingSegment`; turmas, matriz, professores e disponibilidades ficam intactos.
 */
export function apply9AnoSharesEmBreakRule(data: TimetableData): TimetableData {
  let changed = false;
  const classes = data.classes.map((cls) => {
    const is9Ano = cls.id === 'c_9a' || /(?:^|\s)9[ºo°]/i.test(cls.name);
    if (!is9Ano || cls.timingSegment === 'Ensino Médio') return cls;
    changed = true;
    return { ...cls, timingSegment: 'Ensino Médio' as const };
  });
  return changed ? { ...data, classes } : data;
}

export function apply9AnoRedacaoRule(data: TimetableData): TimetableData {
  const numDays = data.school.days.length;
  const morningMax = data.school.maxPeriods;
  const afternoonMax = data.school.afternoonMaxPeriods || 0;
  const totalPeriods = morningMax + afternoonMax;
  const targetPeriod = 4; // 5ª Aula (0-indexed)

  const quiIdxFound = data.school.days.findIndex((d) => /quint/i.test(d));
  const sexIdxFound = data.school.days.findIndex((d) => /sext/i.test(d));
  const quiIdx = quiIdxFound >= 0 ? quiIdxFound : 3;
  const sexIdx = sexIdxFound >= 0 ? sexIdxFound : 4;

  if (numDays <= Math.max(quiIdx, sexIdx) || morningMax <= targetPeriod) return data;

  const redSubjIds = new Set(
    data.subjects
      .filter((s) => s.id === 'red' || /reda[cç][aã]o/i.test(s.name))
      .map((s) => s.id),
  );
  if (redSubjIds.size === 0) return data;

  const schedule: TimetableData['schedule'] = {};
  for (const cls of data.classes) {
    const src = data.schedule[cls.id];
    schedule[cls.id] = Array.from({ length: numDays }, (_, d) =>
      Array.from({ length: totalPeriods }, (_, p) => {
        const cell = src?.[d]?.[p] ?? null;
        return cell ? { ...cell } : null;
      }),
    );
  }

  const teachers = data.teachers.map((t) => {
    const availability = t.availability.map((row) => [...row]);
    let segmentAvailability: Teacher['segmentAvailability'];
    if (t.segmentAvailability) {
      segmentAvailability = {};
      for (const seg of ['Fundamental II', 'Ensino Médio'] as const) {
        if (t.segmentAvailability[seg]) {
          segmentAvailability[seg] = t.segmentAvailability[seg]!.map((row) => [...row]);
        }
      }
    }
    return {
      ...t,
      availability,
      ...(segmentAvailability ? { segmentAvailability } : {}),
    };
  });

  const usedTeacherSlots = new Set<string>();

  const classes = data.classes.map((cls) => {
    const is9Ano = cls.id === 'c_9a' || /(?:^|\s)9[ºo°]/i.test(cls.name);
    if (!is9Ano) return cls;

    const redItem = cls.curriculum.find((it) => redSubjIds.has(it.subjectId) && it.weeklyLessons > 0);
    if (!redItem || !redItem.teacherId) return cls;

    const targetDays = [quiIdx, sexIdx].slice(0, Math.min(2, redItem.weeklyLessons));
    if (targetDays.length === 0) return cls;

    const grid = schedule[cls.id];
    const teacher = teachers.find((t) => t.id === redItem.teacherId);

    // Ensure class has at least 5 morning periods on Thursday and Friday
    const dailyPeriods = Array.from({ length: numDays }, (_, d) => {
      const current = Array.isArray(cls.dailyPeriods) && cls.dailyPeriods[d] !== undefined
        ? cls.dailyPeriods[d]
        : cls.periodsPerDay;
      if (targetDays.includes(d)) return Math.max(current, targetPeriod + 1);
      return current;
    });

    // Clear previous placements of Redação in this 9º Ano class so it doesn't duplicate
    for (let d = 0; d < numDays; d++) {
      for (let p = 0; p < totalPeriods; p++) {
        const cell = grid[d][p];
        if (!cell) continue;
        if (cell.curriculumId === redItem.id || cell.subjectId === redItem.subjectId) {
          grid[d][p] = null;
        }
      }
    }

    let lockedCount = 0;
    for (const day of targetDays) {
      const slotKey = `${redItem.teacherId}_${day}_${targetPeriod}`;

      // Check if another class already holds this teacher in this exact slot
      let blockedByOtherLock = false;
      for (const other of data.classes) {
        if (other.id === cls.id) continue;
        const otherCell = schedule[other.id]?.[day]?.[targetPeriod];
        if (otherCell && otherCell.teacherId === redItem.teacherId) {
          if (otherCell.locked) {
            blockedByOtherLock = true;
          } else {
            schedule[other.id][day][targetPeriod] = null;
          }
        }
      }
      if (blockedByOtherLock || usedTeacherSlots.has(slotKey)) continue;

      // Ensure teacher availability allows this locked slot (only upgrade 'unavailable' -> 'available')
      if (teacher) {
        if (teacher.availability[day]?.[targetPeriod] === 'unavailable') {
          teacher.availability[day][targetPeriod] = 'available';
        }
        const segGrid = teacher.segmentAvailability?.[cls.segment];
        if (segGrid?.[day]?.[targetPeriod] === 'unavailable') {
          segGrid[day][targetPeriod] = 'available';
        }
      }

      grid[day][targetPeriod] = {
        subjectId: redItem.subjectId,
        teacherId: redItem.teacherId,
        curriculumId: redItem.id,
        locked: true,
      };
      usedTeacherSlots.add(slotKey);
      lockedCount++;
    }

    const curriculum =
      lockedCount >= 2 && redItem.weeklyLessons === 2 && redItem.doubleMode === 'prefer'
        ? cls.curriculum.map((it) => (it.id === redItem.id ? { ...it, doubleMode: 'neutral' as const } : it))
        : cls.curriculum;

    return {
      ...cls,
      dailyPeriods,
      curriculum,
    };
  });

  return {
    ...data,
    teachers,
    classes,
    schedule,
  };
}

export function createBlankSchoolData(): TimetableData {
  const school = createDefaultSchoolConfig();
  school.name = 'Minha Escola';
  return {
    school,
    subjects: createDefaultSubjects(),
    teachers: [],
    classes: [],
    schedule: {},
    unplaced: [],
  };
}

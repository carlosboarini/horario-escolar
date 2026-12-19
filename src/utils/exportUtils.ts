import {
  getClassAfternoonPeriodsArray,
  getClassDailyPeriodsArray,
  getClassTimingSegment,
  getPeriodLabel,
  getSegmentSchedule,
  getTeacherPeriodTimeLines,
  getTeacherTimingSegments,
  getTotalPeriods,
  isClassSlotActive,
} from '../engine/solver';
import type { TimetableData } from '../types/timetable';

function downloadBlob(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvCell(val: string): string {
  return `"${val.replace(/"/g, '""')}"`;
}

export function exportClassesCSV(data: TimetableData): void {
  const subjMap = new Map(data.subjects.map((s) => [s.id, s]));
  const teachMap = new Map(data.teachers.map((t) => [t.id, t]));
  const morningMax = data.school.maxPeriods;
  const afternoonMax = data.school.afternoonMaxPeriods || 0;
  const lines: string[] = [];

  for (const cls of data.classes) {
    const dayPeriods = getClassDailyPeriodsArray(cls, data.school.days.length, morningMax);
    const aftPeriods = getClassAfternoonPeriodsArray(cls, data.school.days.length, afternoonMax);
    const maxMorning = Math.max(...dayPeriods, 0);
    const maxAft = Math.max(...aftPeriods, 0);
    const segCfg = getSegmentSchedule(data.school, getClassTimingSegment(cls));
    const grid = data.schedule[cls.id] ?? [];

    lines.push(csvCell(`TURMA: ${cls.name} (${cls.segment})`));
    lines.push(['Horário', ...data.school.days].map(csvCell).join(';'));

    const pushRow = (p: number) => {
      const pInfo = getPeriodLabel(data.school, p, getClassTimingSegment(cls));
      const row = [`${pInfo.label}${pInfo.start ? ` (${pInfo.start}-${pInfo.end})` : ''}`];
      for (let d = 0; d < data.school.days.length; d++) {
        if (!isClassSlotActive(cls, d, p, morningMax, afternoonMax)) {
          row.push('—');
          continue;
        }
        const cell = grid[d]?.[p];
        if (cell) {
          const s = subjMap.get(cell.subjectId)?.name ?? cell.subjectId;
          const t = teachMap.get(cell.teacherId)?.name ?? '';
          row.push(`${s} - ${t}`);
        } else {
          row.push('');
        }
      }
      lines.push(row.map(csvCell).join(';'));
    };

    for (let p = 0; p < maxMorning; p++) {
      if (segCfg.breakAfterPeriod > 0 && p === segCfg.breakAfterPeriod) {
        lines.push(csvCell(`INTERVALO (${segCfg.breakStart}-${segCfg.breakEnd} - ${segCfg.breakDurationMinutes} min)`));
      }
      pushRow(p);
    }
    if (maxAft > 0) {
      lines.push(csvCell('PERÍODO DA TARDE'));
      for (let a = 0; a < maxAft; a++) pushRow(morningMax + a);
    }
    lines.push('');
  }
  downloadBlob('\uFEFF' + lines.join('\r\n'), 'horario_turmas.csv', 'text/csv;charset=utf-8');
}

export function exportTeachersCSV(data: TimetableData): void {
  const subjMap = new Map(data.subjects.map((s) => [s.id, s]));
  const totalPeriods = getTotalPeriods(data.school);
  const lines: string[] = [];

  for (const teacher of data.teachers) {
    const teacherSegments = getTeacherTimingSegments(data.classes, teacher.id);
    lines.push(csvCell(`PROFESSOR(A): ${teacher.name}`));
    lines.push(['Horário', ...data.school.days].map(csvCell).join(';'));
    for (let p = 0; p < totalPeriods; p++) {
      const timeInfo = getTeacherPeriodTimeLines(data.school, p, teacherSegments);
      const timeStr = timeInfo.entries
        .map((e) => `${e.tag ? `${e.tag} ` : ''}${e.start}-${e.end}`)
        .join(' / ');
      const row = [`${timeInfo.label}${timeStr ? ` (${timeStr})` : ''}`];
      for (let d = 0; d < data.school.days.length; d++) {
        const matches: string[] = [];
        for (const cls of data.classes) {
          const cell = data.schedule[cls.id]?.[d]?.[p];
          if (cell && cell.teacherId === teacher.id) {
            const code = subjMap.get(cell.subjectId)?.code ?? cell.subjectId;
            matches.push(`${cls.name} (${code})`);
          }
        }
        row.push(matches.join(' / '));
      }
      lines.push(row.map(csvCell).join(';'));
    }
    lines.push('');
  }
  downloadBlob('\uFEFF' + lines.join('\r\n'), 'horario_professores.csv', 'text/csv;charset=utf-8');
}

export function exportBackupJSON(data: TimetableData): void {
  downloadBlob(JSON.stringify(data, null, 2), 'horario_escolar_backup.json', 'application/json');
}

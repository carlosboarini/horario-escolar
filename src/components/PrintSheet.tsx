import { Fragment } from 'react';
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
import type { GradeViewMode, PrintMode, TimetableData } from '../types/timetable';

interface PrintSheetProps {
  data: TimetableData;
  printMode: PrintMode;
  gradeMode: GradeViewMode;
  selectedClassId: string;
  selectedTeacherId: string;
}

export function PrintSheet({
  data,
  printMode,
  gradeMode,
  selectedClassId,
  selectedTeacherId,
}: PrintSheetProps) {
  const subjMap = new Map(data.subjects.map((s) => [s.id, s]));
  const teachMap = new Map(data.teachers.map((t) => [t.id, t]));
  const morningMax = data.school.maxPeriods;
  const afternoonMax = data.school.afternoonMaxPeriods || 0;
  const totalPeriods = getTotalPeriods(data.school);

  const renderClassPage = (cls: TimetableData['classes'][number]) => {
    const dayPeriods = getClassDailyPeriodsArray(cls, data.school.days.length, morningMax);
    const aftPeriods = getClassAfternoonPeriodsArray(cls, data.school.days.length, afternoonMax);
    const maxMorning = Math.max(...dayPeriods, 0);
    const maxAft = Math.max(...aftPeriods, 0);
    const segCfg = getSegmentSchedule(data.school, getClassTimingSegment(cls));
    const grid = data.schedule[cls.id] ?? [];

    const renderRow = (p: number) => {
      const pInfo = getPeriodLabel(data.school, p, getClassTimingSegment(cls));
      return (
        <tr>
          <td>
            <strong>{pInfo.label}</strong>
            {pInfo.start && (
              <div style={{ color: '#64748b' }}>
                {pInfo.start}–{pInfo.end}
              </div>
            )}
          </td>
          {data.school.days.map((_, d) => {
            if (!isClassSlotActive(cls, d, p, morningMax, afternoonMax)) {
              return (
                <td key={d} style={{ background: '#f8fafc', color: '#94a3b8' }}>
                  —
                </td>
              );
            }
            const cell = grid[d]?.[p];
            if (!cell) return <td key={d}>—</td>;
            const s = subjMap.get(cell.subjectId)?.name ?? cell.subjectId;
            const t = teachMap.get(cell.teacherId)?.name ?? '';
            return (
              <td key={d}>
                <strong>{s}</strong>
                <div style={{ color: '#475569' }}>{t}</div>
              </td>
            );
          })}
        </tr>
      );
    };

    return (
      <div key={cls.id} className="print-page">
        <div className="print-header">
          <div>
            <strong style={{ fontSize: 16 }}>{data.school.name}</strong> — Horário de Aulas
          </div>
          <div style={{ fontSize: 14, fontWeight: 700 }}>
            {cls.name} ({cls.segment})
          </div>
        </div>
        <table className="print-table">
          <thead>
            <tr>
              <th style={{ width: 112 }}>Horário</th>
              {data.school.days.map((d) => (
                <th key={d}>{d}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: maxMorning }, (_, p) => (
              <Fragment key={`pm_${p}`}>
                {segCfg.breakAfterPeriod > 0 && p === segCfg.breakAfterPeriod && (
                  <tr>
                    <td
                      colSpan={data.school.days.length + 1}
                      style={{ textAlign: 'center', fontWeight: 700, background: '#f8fafc' }}
                    >
                      INTERVALO ({segCfg.breakStart}–{segCfg.breakEnd} • {segCfg.breakDurationMinutes} MIN)
                    </td>
                  </tr>
                )}
                {renderRow(p)}
              </Fragment>
            ))}

            {maxAft > 0 && (
              <>
                <tr>
                  <td
                    colSpan={data.school.days.length + 1}
                    style={{ textAlign: 'center', fontWeight: 700, background: '#eff6ff', color: '#1d4ed8' }}
                  >
                    PERÍODO DA TARDE — CONTRATURNO
                  </td>
                </tr>
                {Array.from({ length: maxAft }, (_, aIdx) => (
                  <Fragment key={`pa_${aIdx}`}>{renderRow(morningMax + aIdx)}</Fragment>
                ))}
              </>
            )}
          </tbody>
        </table>
      </div>
    );
  };

  const renderTeacherPage = (teacher: TimetableData['teachers'][number]) => {
    const teacherSegments = getTeacherTimingSegments(data.classes, teacher.id);
    const showFund = teacherSegments.length === 0 || teacherSegments.includes('Fundamental II');
    const showEM = teacherSegments.length === 0 || teacherSegments.includes('Ensino Médio');
    const fundBreak = getSegmentSchedule(data.school, 'Fundamental II');
    const emBreak = getSegmentSchedule(data.school, 'Ensino Médio');

    const renderRow = (p: number) => {
      const timeInfo = getTeacherPeriodTimeLines(data.school, p, teacherSegments);
      return (
        <tr>
          <td>
            <strong>{timeInfo.label}</strong>
            {timeInfo.entries.map((entry, idx) => (
              <div key={idx} style={{ color: '#64748b', fontSize: 10.5 }}>
                {entry.tag ? `${entry.tag}: ` : ''}
                {entry.start}–{entry.end}
              </div>
            ))}
          </td>
          {data.school.days.map((_, d) => {
            const matches = data.classes
              .map((cls) => ({ cls, cell: data.schedule[cls.id]?.[d]?.[p] }))
              .filter((x) => x.cell && x.cell.teacherId === teacher.id);
            if (matches.length === 0) return <td key={d}>—</td>;
            return (
              <td key={d}>
                {matches.map(({ cls, cell }, idx) => (
                  <div key={idx}>
                    <strong>{cls.name}</strong>
                    <div style={{ color: '#475569' }}>
                      {subjMap.get(cell!.subjectId)?.name ?? cell!.subjectId}
                    </div>
                  </div>
                ))}
              </td>
            );
          })}
        </tr>
      );
    };

    return (
      <div key={teacher.id} className="print-page">
        <div className="print-header">
          <div>
            <strong style={{ fontSize: 16 }}>{data.school.name}</strong> — Grade do Docente
          </div>
          <div style={{ fontSize: 14, fontWeight: 700 }}>{teacher.name}</div>
        </div>
        <table className="print-table">
          <thead>
            <tr>
              <th style={{ width: 126 }}>Horário</th>
              {data.school.days.map((d) => (
                <th key={d}>{d}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: totalPeriods }, (_, p) => (
              <Fragment key={`pt_${p}`}>
                {showFund && fundBreak.breakAfterPeriod > 0 && p === fundBreak.breakAfterPeriod && (
                  <tr>
                    <td colSpan={data.school.days.length + 1} style={{ textAlign: 'center', fontWeight: 700, background: '#f8fafc' }}>
                      INTERVALO FUND. II ({fundBreak.breakStart}–{fundBreak.breakEnd})
                    </td>
                  </tr>
                )}
                {showEM &&
                  emBreak.breakAfterPeriod > 0 &&
                  p === emBreak.breakAfterPeriod &&
                  (!showFund || emBreak.breakAfterPeriod !== fundBreak.breakAfterPeriod) && (
                    <tr>
                      <td colSpan={data.school.days.length + 1} style={{ textAlign: 'center', fontWeight: 700, background: '#f8fafc' }}>
                        INTERVALO ENSINO MÉDIO ({emBreak.breakStart}–{emBreak.breakEnd})
                      </td>
                    </tr>
                  )}
                {p === morningMax && (
                  <tr>
                    <td colSpan={data.school.days.length + 1} style={{ textAlign: 'center', fontWeight: 700, background: '#eff6ff', color: '#1d4ed8' }}>
                      PERÍODO DA TARDE
                    </td>
                  </tr>
                )}
                {renderRow(p)}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div id="print-root">
      {printMode === 'all-classes' && data.classes.map(renderClassPage)}
      {printMode === 'all-teachers' && data.teachers.map(renderTeacherPage)}
      {printMode === 'current' &&
        (gradeMode === 'teacher'
          ? (() => {
              const t = data.teachers.find((x) => x.id === selectedTeacherId) ?? data.teachers[0];
              return t ? renderTeacherPage(t) : null;
            })()
          : (() => {
              const c = data.classes.find((x) => x.id === selectedClassId) ?? data.classes[0];
              return c ? renderClassPage(c) : null;
            })())}
    </div>
  );
}

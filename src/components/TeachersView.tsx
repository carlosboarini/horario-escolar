import { Fragment, useEffect, useState } from 'react';
import { Plus, Search, Trash2 } from 'lucide-react';
import {
  doSegmentPeriodTimesDiffer,
  getPeriodLabel,
  getSegmentSchedule,
  getTeacherActiveSlotMask,
  getTeacherAvailability,
  getTeacherSegments,
  getTotalPeriods,
} from '../engine/solver';
import type {
  AvailabilityStatus,
  SegmentType,
  Teacher,
  TimetableData,
  ValidationResult,
} from '../types/timetable';

interface TeachersViewProps {
  data: TimetableData;
  validation: ValidationResult;
  selectedTeacherId: string;
  onSelectTeacherId: (id: string) => void;
  onAddTeacher: () => void;
  onUpdateTeacher: (teacherId: string, updater: (t: Teacher) => Teacher) => void;
  onDeleteTeacher: (teacherId: string) => void;
}

function nextStatus(st: AvailabilityStatus): AvailabilityStatus {
  if (st === 'available') return 'unavailable';
  if (st === 'unavailable') return 'prefer_not';
  return 'available';
}

function cloneMatrix(src: AvailabilityStatus[][]): AvailabilityStatus[][] {
  return src.map((row) => [...row]);
}

function ensureSegmentAvailability(
  t: Teacher,
): Record<SegmentType, AvailabilityStatus[][]> {
  return {
    'Fundamental II': t.segmentAvailability?.['Fundamental II']
      ? cloneMatrix(t.segmentAvailability['Fundamental II'])
      : cloneMatrix(t.availability),
    'Ensino Médio': t.segmentAvailability?.['Ensino Médio']
      ? cloneMatrix(t.segmentAvailability['Ensino Médio'])
      : cloneMatrix(t.availability),
  };
}

export function TeachersView({
  data,
  validation,
  selectedTeacherId,
  onSelectTeacherId,
  onAddTeacher,
  onUpdateTeacher,
  onDeleteTeacher,
}: TeachersViewProps) {
  const [search, setSearch] = useState('');
  const [paintMode, setPaintMode] = useState<AvailabilityStatus | null>(null);

  useEffect(() => {
    const up = () => setPaintMode(null);
    window.addEventListener('mouseup', up);
    return () => window.removeEventListener('mouseup', up);
  }, []);

  const morningMax = data.school.maxPeriods;
  const afternoonMax = data.school.afternoonMaxPeriods || 0;
  const totalPeriods = getTotalPeriods(data.school);

  const subjMap = new Map(data.subjects.map((s) => [s.id, s]));
  const filtered = data.teachers.filter((t) => {
    const q = search.toLowerCase();
    const codes = t.subjectIds.map((id) => subjMap.get(id)?.name.toLowerCase() ?? '').join(' ');
    return t.name.toLowerCase().includes(q) || codes.includes(q);
  });

  const selected = data.teachers.find((t) => t.id === selectedTeacherId) ?? data.teachers[0];

  const setCellStatus = (
    teacher: Teacher,
    d: number,
    p: number,
    status: AvailabilityStatus,
    segment?: SegmentType,
    syncBase = false,
  ) => {
    onUpdateTeacher(teacher.id, (t) => {
      if (segment) {
        const segAvail = ensureSegmentAvailability(t);
        segAvail[segment][d][p] = status;
        if (syncBase) {
          const copy = cloneMatrix(t.availability);
          copy[d][p] = status;
          return { ...t, availability: copy, segmentAvailability: segAvail };
        }
        return { ...t, segmentAvailability: segAvail };
      }
      const copy = cloneMatrix(t.availability);
      copy[d][p] = status;
      if (t.segmentAvailability) {
        const segAvail = ensureSegmentAvailability(t);
        segAvail['Fundamental II'][d][p] = status;
        segAvail['Ensino Médio'][d][p] = status;
        return { ...t, availability: copy, segmentAvailability: segAvail };
      }
      return { ...t, availability: copy };
    });
  };

  const toggleDay = (teacher: Teacher, d: number, segments: SegmentType[]) => {
    const checkSegs: SegmentType[] =
      segments.length > 0 ? segments : ['Fundamental II', 'Ensino Médio'];
    const anyAvail = Array.from({ length: totalPeriods }, (_, p) => p).some((p) =>
      checkSegs.some((seg) => getTeacherAvailability(teacher, d, p, seg) !== 'unavailable'),
    );
    const target: AvailabilityStatus = anyAvail ? 'unavailable' : 'available';
    onUpdateTeacher(teacher.id, (t) => {
      const copy = cloneMatrix(t.availability);
      copy[d] = copy[d].map(() => target);
      if (t.segmentAvailability) {
        const segAvail = ensureSegmentAvailability(t);
        for (let p = 0; p < totalPeriods; p++) {
          if (!doSegmentPeriodTimesDiffer(data.school, p)) {
            segAvail['Fundamental II'][d][p] = target;
            segAvail['Ensino Médio'][d][p] = target;
          } else {
            for (const seg of checkSegs) {
              segAvail[seg][d][p] = target;
            }
          }
        }
        return { ...t, availability: copy, segmentAvailability: segAvail };
      }
      return { ...t, availability: copy };
    });
  };

  const togglePeriod = (
    teacher: Teacher,
    p: number,
    segment?: SegmentType,
    readSegment?: SegmentType,
    syncBase = false,
  ) => {
    const effectiveSeg = readSegment ?? segment;
    const anyAvail = data.school.days.some(
      (_, d) => getTeacherAvailability(teacher, d, p, effectiveSeg) !== 'unavailable',
    );
    const target: AvailabilityStatus = anyAvail ? 'unavailable' : 'available';
    onUpdateTeacher(teacher.id, (t) => {
      if (segment) {
        const segAvail = ensureSegmentAvailability(t);
        for (let d = 0; d < data.school.days.length; d++) {
          segAvail[segment][d][p] = target;
        }
        if (syncBase) {
          const copy = cloneMatrix(t.availability);
          for (let d = 0; d < data.school.days.length; d++) {
            copy[d][p] = target;
          }
          return { ...t, availability: copy, segmentAvailability: segAvail };
        }
        return { ...t, segmentAvailability: segAvail };
      }
      const copy = cloneMatrix(t.availability);
      for (let d = 0; d < data.school.days.length; d++) {
        copy[d][p] = target;
      }
      if (t.segmentAvailability) {
        const segAvail = ensureSegmentAvailability(t);
        for (let d = 0; d < data.school.days.length; d++) {
          segAvail['Fundamental II'][d][p] = target;
          segAvail['Ensino Médio'][d][p] = target;
        }
        return { ...t, availability: copy, segmentAvailability: segAvail };
      }
      return { ...t, availability: copy };
    });
  };

  const setAllAvailability = (teacher: Teacher, status: AvailabilityStatus) => {
    onUpdateTeacher(teacher.id, (t) => ({
      ...t,
      availability: Array.from({ length: data.school.days.length }, () =>
        new Array<AvailabilityStatus>(totalPeriods).fill(status),
      ),
      segmentAvailability: undefined,
    }));
  };

  return (
    <div className="split-layout">
      {/* Left List */}
      <aside className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="toolbar-row">
          <strong style={{ fontSize: 14 }}>Professores ({data.teachers.length})</strong>
          <button type="button" className="btn btn-primary btn-sm" onClick={onAddTeacher}>
            <Plus size={14} /> Novo
          </button>
        </div>

        <div style={{ position: 'relative' }}>
          <Search
            size={14}
            style={{
              position: 'absolute',
              left: 10,
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--text-muted)',
            }}
          />
          <input
            type="text"
            className="input"
            placeholder="Buscar professor ou disciplina..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ paddingLeft: 32 }}
          />
        </div>

        <div className="entity-list">
          {filtered.length === 0 && (
            <p style={{ fontSize: 12.5, color: 'var(--text-muted)', textAlign: 'center', padding: '16px 0' }}>
              Nenhum professor encontrado.
            </p>
          )}
          {filtered.map((t) => {
            const load = validation.teacherLoad.get(t.id) ?? 0;
            const avail = validation.teacherActiveSlots.get(t.id) ?? 0;
            const codes = t.subjectIds.map((id) => subjMap.get(id)?.code ?? id).join(', ');
            return (
              <button
                key={t.id}
                type="button"
                className={`entity-row ${t.id === selected?.id ? 'active' : ''}`}
                onClick={() => onSelectTeacherId(t.id)}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 13.5 }}>{t.name}</div>
                  <div
                    style={{
                      fontSize: 12,
                      color: 'var(--text-muted)',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {codes || 'Sem disciplina vinculada'}
                  </div>
                </div>
                <span className={`pill tabular ${load > avail ? 'pill-danger' : 'pill-brand'}`}>
                  {load}/{avail}
                </span>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Right Detail */}
      <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        {!selected ? (
          <p style={{ fontSize: 13, color: 'var(--text-muted)', textAlign: 'center', padding: '36px 0' }}>
            Selecione um professor ou clique em &ldquo;Novo&rdquo; para cadastrar.
          </p>
        ) : (
          (() => {
            const load = validation.teacherLoad.get(selected.id) ?? 0;
            const avail = validation.teacherActiveSlots.get(selected.id) ?? 0;
            const teacherSegments = getTeacherSegments(data.classes, selected.id);
            const showFund = teacherSegments.length === 0 || teacherSegments.includes('Fundamental II');
            const showEM = teacherSegments.length === 0 || teacherSegments.includes('Ensino Médio');
            const fundCfg = getSegmentSchedule(data.school, 'Fundamental II');
            const emCfg = getSegmentSchedule(data.school, 'Ensino Médio');

            const hasSplitPeriod =
              showFund &&
              showEM &&
              Array.from({ length: morningMax }, (_, p) => p).some((p) =>
                doSegmentPeriodTimesDiffer(data.school, p),
              );

            const assignments: string[] = [];
            for (const c of data.classes) {
              for (const it of c.curriculum) {
                if (it.teacherId === selected.id) {
                  assignments.push(
                    `${c.name} (${subjMap.get(it.subjectId)?.code ?? it.subjectId}: ${it.weeklyLessons}a)`,
                  );
                }
              }
            }

            const { hasAssignments, mask: activeMask } = getTeacherActiveSlotMask(
              data.classes,
              selected.id,
              data.school.days.length,
              morningMax,
              afternoonMax,
            );
            const syncBase = teacherSegments.length === 1;

            type PeriodRow = {
              key: string;
              p: number;
              label: string;
              start: string;
              end: string;
              segment?: SegmentType;
              readSegment?: SegmentType;
              tag?: string;
            };

            const periodGroups: PeriodRow[][] = Array.from({ length: totalPeriods }, (_, p) => {
              const isMorning = p < morningMax;
              const differs = isMorning && doSegmentPeriodTimesDiffer(data.school, p);
              const rows: PeriodRow[] = [];

              if (isMorning && showFund && showEM && differs) {
                const emP = getPeriodLabel(data.school, p, 'Ensino Médio');
                const fundP = getPeriodLabel(data.school, p, 'Fundamental II');
                rows.push(
                  {
                    key: `${p}_em`,
                    p,
                    label: emP.label,
                    start: emP.start,
                    end: emP.end,
                    segment: 'Ensino Médio',
                    readSegment: 'Ensino Médio',
                    tag: 'EM',
                  },
                  {
                    key: `${p}_fund`,
                    p,
                    label: fundP.label,
                    start: fundP.start,
                    end: fundP.end,
                    segment: 'Fundamental II',
                    readSegment: 'Fundamental II',
                    tag: 'Fund. II',
                  },
                );
                rows.sort((a, b) => a.start.localeCompare(b.start));
              } else if (teacherSegments.length === 1) {
                const seg = teacherSegments[0];
                const pInfo = getPeriodLabel(data.school, p, seg);
                rows.push({
                  key: `${p}_${seg}`,
                  p,
                  label: pInfo.label,
                  start: pInfo.start,
                  end: pInfo.end,
                  segment: differs ? seg : undefined,
                  readSegment: seg,
                });
              } else {
                const pInfo = getPeriodLabel(data.school, p);
                rows.push({
                  key: String(p),
                  p,
                  label: pInfo.label,
                  start: pInfo.start,
                  end: pInfo.end,
                });
              }

              return rows;
            });

            const isCellActive = (d: number, p: number, readSegment?: SegmentType): boolean => {
              if (!hasAssignments) return true;
              const bits = activeMask[d]?.[p] ?? 0;
              if (readSegment === 'Fundamental II') return (bits & 1) !== 0;
              if (readSegment === 'Ensino Médio') return (bits & 2) !== 0;
              return bits !== 0;
            };

            let markedCells = 0;
            const inactiveMarkedLabels: string[] = [];
            const overlapDays: string[] = [];
            const overlapLabels: string[] = [];
            let hasAnyInactiveCell = false;

            for (let d = 0; d < data.school.days.length; d++) {
              const dayShort = data.school.days[d].slice(0, 3);
              for (const rows of periodGroups) {
                let activeMarkedInGroup = 0;
                for (const row of rows) {
                  const st = getTeacherAvailability(selected, d, row.p, row.readSegment);
                  const active = isCellActive(d, row.p, row.readSegment);
                  if (!active) hasAnyInactiveCell = true;
                  if (st !== 'unavailable') {
                    markedCells++;
                    if (!active) {
                      inactiveMarkedLabels.push(
                        `${dayShort} ${row.label}${row.tag ? ` (${row.tag})` : ''}`,
                      );
                    } else {
                      activeMarkedInGroup++;
                    }
                  }
                }
                if (rows.length === 2 && activeMarkedInGroup === 2) {
                  if (!overlapDays.includes(dayShort)) overlapDays.push(dayShort);
                  if (!overlapLabels.includes(rows[0].label)) overlapLabels.push(rows[0].label);
                }
              }
            }

            return (
              <>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'minmax(200px, 1fr) 130px auto',
                    gap: 12,
                    alignItems: 'end',
                    paddingBottom: 14,
                    borderBottom: '1px solid var(--border-subtle)',
                  }}
                >
                  <label className="field-label">
                    Nome Completo
                    <input
                      type="text"
                      className="input"
                      value={selected.name}
                      onChange={(e) =>
                        onUpdateTeacher(selected.id, (t) => ({ ...t, name: e.target.value }))
                      }
                    />
                  </label>
                  <label className="field-label">
                    Carga máx./sem
                    <input
                      type="number"
                      className="input tabular"
                      min={1}
                      max={50}
                      value={selected.maxWeeklyLessons}
                      onChange={(e) =>
                        onUpdateTeacher(selected.id, (t) => ({
                          ...t,
                          maxWeeklyLessons: Math.max(1, Number(e.target.value) || 24),
                        }))
                      }
                    />
                  </label>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger-ghost"
                    onClick={() => onDeleteTeacher(selected.id)}
                  >
                    <Trash2 size={14} /> Excluir
                  </button>
                </div>

                {/* Subjects */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600 }}>Disciplinas habilitadas</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {data.subjects.map((s) => {
                      const on = selected.subjectIds.includes(s.id);
                      return (
                        <button
                          key={s.id}
                          type="button"
                          className="chip-btn"
                          style={
                            on
                              ? { background: s.color, color: '#ffffff', borderColor: 'transparent', fontWeight: 600 }
                              : undefined
                          }
                          onClick={() =>
                            onUpdateTeacher(selected.id, (t) => ({
                              ...t,
                              subjectIds: on
                                ? t.subjectIds.filter((x) => x !== s.id)
                                : [...t.subjectIds, s.id],
                            }))
                          }
                        >
                          {s.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Interactive Availability Matrix (Morning + Afternoon) */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="toolbar-row">
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 13.5, fontWeight: 600 }}>
                          Grade de Disponibilidade (Manhã{afternoonMax > 0 ? ' + Tarde' : ''})
                        </span>
                        <span className="pill pill-neutral" style={{ fontSize: 11.5 }}>
                          {teacherSegments.length === 1
                            ? teacherSegments[0]
                            : 'Fundamental II + Ensino Médio'}
                        </span>
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        Clique ou arraste para pintar horários. Clique no dia ou tempo para alternar a coluna/linha inteira.
                        {hasSplitPeriod &&
                          ' Tempos com horários diferentes entre EM e Fund. II podem ser configurados separadamente.'}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setAllAvailability(selected, 'available')}
                      >
                        Tudo livre
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setAllAvailability(selected, 'unavailable')}
                      >
                        Tudo bloqueado
                      </button>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12 }}>
                    <span className="pill pill-success">Disponível — pode dar aula</span>
                    <span className="pill pill-danger">Indisponível — bloqueado</span>
                    <span className="pill pill-warning">Evitar — só se necessário</span>
                    {hasAnyInactiveCell && (
                      <span className="pill pill-neutral">
                        Sem turma — fora do turno das turmas atribuídas (não conta)
                      </span>
                    )}
                  </div>

                  <div className="table-scroll">
                    <table className="schedule-table avail-table">
                      <thead>
                        <tr>
                          <th className="time-col">Tempo</th>
                          {data.school.days.map((day, d) => (
                            <th key={day} style={{ padding: 4, textAlign: 'center' }}>
                              <button
                                type="button"
                                className="btn btn-sm"
                                style={{
                                  width: '100%',
                                  border: 'none',
                                  background: 'transparent',
                                  fontWeight: 600,
                                }}
                                title="Alternar dia inteiro"
                                onClick={() => toggleDay(selected, d, teacherSegments)}
                              >
                                {day}
                              </button>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {periodGroups.map((rows, p) => {
                          const isMorning = p < morningMax;

                          const showFundBreakHere =
                            isMorning && showFund && fundCfg.breakAfterPeriod > 0 && p === fundCfg.breakAfterPeriod;
                          const showEmBreakHere =
                            isMorning &&
                            showEM &&
                            emCfg.breakAfterPeriod > 0 &&
                            p === emCfg.breakAfterPeriod &&
                            (!showFund || emCfg.breakAfterPeriod !== fundCfg.breakAfterPeriod);

                          return (
                            <Fragment key={p}>
                              {showFundBreakHere && (
                                <tr className="break-row">
                                  <td colSpan={data.school.days.length + 1}>
                                    Intervalo Fundamental II ({fundCfg.breakStart}–{fundCfg.breakEnd})
                                    {showEM && emCfg.breakAfterPeriod !== fundCfg.breakAfterPeriod
                                      ? ` • Ensino Médio segue na ${p + 1}ª aula (${emCfg.periods[p]?.start}–${emCfg.periods[p]?.end})`
                                      : ''}
                                  </td>
                                </tr>
                              )}
                              {showEmBreakHere && (
                                <tr className="break-row">
                                  <td colSpan={data.school.days.length + 1}>
                                    Intervalo Ensino Médio ({emCfg.breakStart}–{emCfg.breakEnd})
                                    {showFund && fundCfg.breakAfterPeriod !== emCfg.breakAfterPeriod
                                      ? ` • Fundamental II segue na ${p}ª aula até ${fundCfg.periods[p - 1]?.end}`
                                      : ''}
                                  </td>
                                </tr>
                              )}
                              {afternoonMax > 0 && p === morningMax && (
                                <tr className="break-row">
                                  <td
                                    colSpan={data.school.days.length + 1}
                                    style={{ background: 'var(--brand-soft)', color: 'var(--brand)' }}
                                  >
                                    Período da Tarde (3ª Série EM — Terça: Geografia)
                                  </td>
                                </tr>
                              )}
                              {rows.map((row) => (
                                <tr key={row.key}>
                                  <td className="time-col" style={{ padding: 4 }}>
                                    <button
                                      type="button"
                                      className="btn btn-sm"
                                      style={{
                                        width: '100%',
                                        justifyContent: 'flex-start',
                                        border: 'none',
                                        background: 'transparent',
                                        padding: '5px 6px',
                                        flexDirection: 'column',
                                        alignItems: 'flex-start',
                                        gap: 2,
                                      }}
                                      title="Alternar este tempo em todos os dias"
                                      onClick={() =>
                                        togglePeriod(selected, p, row.segment, row.readSegment, syncBase)
                                      }
                                    >
                                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                                        <span>{row.label}</span>
                                        {row.tag && (
                                          <span
                                            className={`pill ${row.segment === 'Fundamental II' ? 'pill-success' : 'pill-brand'}`}
                                            style={{ fontSize: 10, padding: '0 5px', lineHeight: '16px' }}
                                          >
                                            {row.tag}
                                          </span>
                                        )}
                                      </span>
                                      {row.start && (
                                        <span className="mono" style={{ color: 'var(--text-muted)', fontSize: 11, fontWeight: 500 }}>
                                          {row.end ? `${row.start}–${row.end}` : row.start}
                                        </span>
                                      )}
                                    </button>
                                  </td>
                                  {data.school.days.map((_, d) => {
                                    const st = getTeacherAvailability(selected, d, p, row.readSegment);
                                    const active = isCellActive(d, p, row.readSegment);
                                    const label =
                                      st === 'available'
                                        ? 'Disponível'
                                        : st === 'unavailable'
                                          ? 'Indisponível'
                                          : 'Evitar';
                                    return (
                                      <td
                                        key={d}
                                        style={{ padding: 4 }}
                                        className={st === 'unavailable' ? 'unavail-bg' : undefined}
                                      >
                                        <button
                                          type="button"
                                          className={`avail-btn st-${st}${!active ? ' is-inactive-slot' : ''}`}
                                          title={
                                            !active
                                              ? 'Nenhuma turma atribuída a este professor tem aula neste horário — não entra na contagem de horários utilizáveis.'
                                              : undefined
                                          }
                                          onMouseDown={() => {
                                            const nxt = nextStatus(st);
                                            setPaintMode(nxt);
                                            setCellStatus(selected, d, p, nxt, row.segment, syncBase);
                                          }}
                                          onMouseEnter={() => {
                                            if (paintMode) {
                                              setCellStatus(selected, d, p, paintMode, row.segment, syncBase);
                                            }
                                          }}
                                        >
                                          <span>{label}</span>
                                          {!active && <span className="avail-sub">sem turma</span>}
                                        </button>
                                      </td>
                                    );
                                  })}
                                </tr>
                              ))}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <div className="guidance-bar" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 5 }}>
                    <div className="toolbar-row">
                      <span>
                        Carga atribuída: <strong className="tabular">{load} aulas/sem</strong> •{' '}
                        Horários utilizáveis: <strong className="tabular">{avail}</strong>
                        {markedCells !== avail && (
                          <span style={{ color: 'var(--text-muted)' }}>
                            {' '}
                            ({markedCells} marcados na grade)
                          </span>
                        )}
                      </span>
                      <span
                        style={{
                          fontWeight: 600,
                          color: load > avail ? 'var(--danger)' : 'var(--success)',
                        }}
                      >
                        {load > avail
                          ? 'Disponibilidade insuficiente!'
                          : `Folga de ${avail - load} horário(s)`}
                      </span>
                    </div>
                    {inactiveMarkedLabels.length > 0 && (
                      <div
                        style={{ fontSize: 12, color: 'var(--warning)' }}
                        title={inactiveMarkedLabels.join(', ')}
                      >
                        {inactiveMarkedLabels.length} horário(s) marcado(s) fora do turno das turmas atribuídas (não entram na contagem):{' '}
                        {inactiveMarkedLabels.slice(0, 6).join(', ')}
                        {inactiveMarkedLabels.length > 6
                          ? ` e mais ${inactiveMarkedLabels.length - 6}`
                          : ''}
                        .
                      </div>
                    )}
                    {overlapDays.length > 0 && (
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        {overlapLabels.join(', ')} marcada em EM e Fund. II em {overlapDays.join(', ')}: conta como 1 horário utilizável por dia porque os horários se sobrepõem.
                      </div>
                    )}
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {assignments.length > 0
                        ? `Turmas atribuídas: ${assignments.join(' • ')}`
                        : 'Ainda não atribuído a nenhuma turma.'}
                    </div>
                  </div>
                </div>
              </>
            );
          })()
        )}
      </section>
    </div>
  );
}

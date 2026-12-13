import { Fragment, useEffect, useState } from 'react';
import { Plus, Search, Trash2 } from 'lucide-react';
import { getPeriodLabel, getTeacherAvailability, getTotalPeriods } from '../engine/solver';
import type { AvailabilityStatus, Teacher, TimetableData, ValidationResult } from '../types/timetable';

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

  const setCellStatus = (teacher: Teacher, d: number, p: number, status: AvailabilityStatus) => {
    onUpdateTeacher(teacher.id, (t) => {
      const copy = t.availability.map((row) => [...row]);
      copy[d][p] = status;
      return { ...t, availability: copy };
    });
  };

  const toggleDay = (teacher: Teacher, d: number) => {
    const anyAvail = teacher.availability[d]?.some((st) => st !== 'unavailable');
    const target: AvailabilityStatus = anyAvail ? 'unavailable' : 'available';
    onUpdateTeacher(teacher.id, (t) => {
      const copy = t.availability.map((row) => [...row]);
      copy[d] = copy[d].map(() => target);
      return { ...t, availability: copy };
    });
  };

  const togglePeriod = (teacher: Teacher, p: number) => {
    const anyAvail = data.school.days.some((_, d) => getTeacherAvailability(teacher, d, p) !== 'unavailable');
    const target: AvailabilityStatus = anyAvail ? 'unavailable' : 'available';
    onUpdateTeacher(teacher.id, (t) => {
      const copy = t.availability.map((row) => {
        const r = [...row];
        r[p] = target;
        return r;
      });
      return { ...t, availability: copy };
    });
  };

  const setAllAvailability = (teacher: Teacher, status: AvailabilityStatus) => {
    onUpdateTeacher(teacher.id, (t) => ({
      ...t,
      availability: Array.from({ length: data.school.days.length }, () =>
        new Array<AvailabilityStatus>(totalPeriods).fill(status),
      ),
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
                      <div style={{ fontSize: 13.5, fontWeight: 600 }}>
                        Grade de Disponibilidade (Manhã{afternoonMax > 0 ? ' + Tarde' : ''})
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        Clique ou arraste para pintar horários. Clique no dia ou tempo para alternar a coluna/linha inteira.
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
                                onClick={() => toggleDay(selected, d)}
                              >
                                {day}
                              </button>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {Array.from({ length: totalPeriods }, (_, p) => {
                          const pInfo = getPeriodLabel(data.school, p);
                          return (
                            <Fragment key={p}>
                              {afternoonMax > 0 && p === morningMax && (
                                <tr className="break-row">
                                  <td
                                    colSpan={data.school.days.length + 1}
                                    style={{ background: 'var(--brand-soft)', color: 'var(--brand)' }}
                                  >
                                    Período da Tarde (3ª Série EM)
                                  </td>
                                </tr>
                              )}
                              <tr>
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
                                    }}
                                    title="Alternar este tempo em todos os dias"
                                    onClick={() => togglePeriod(selected, p)}
                                  >
                                    <span>{pInfo.label}</span>
                                    {pInfo.start && (
                                      <span className="mono" style={{ color: 'var(--text-muted)', fontSize: 11 }}>
                                        {pInfo.start}
                                      </span>
                                    )}
                                  </button>
                                </td>
                                {data.school.days.map((_, d) => {
                                  const st = getTeacherAvailability(selected, d, p);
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
                                        className={`avail-btn st-${st}`}
                                        onMouseDown={() => {
                                          const nxt = nextStatus(st);
                                          setPaintMode(nxt);
                                          setCellStatus(selected, d, p, nxt);
                                        }}
                                        onMouseEnter={() => {
                                          if (paintMode) setCellStatus(selected, d, p, paintMode);
                                        }}
                                      >
                                        {label}
                                      </button>
                                    </td>
                                  );
                                })}
                              </tr>
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <div className="guidance-bar" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 5 }}>
                    <div className="toolbar-row">
                      <span>
                        Carga atribuída: <strong className="tabular">{load} aulas/sem</strong> •
                        Horários disponíveis: <strong className="tabular">{avail}</strong>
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

import { useState } from 'react';
import {
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  Copy,
  GripVertical,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import {
  getClassAfternoonPeriodsArray,
  getClassDailyPeriodsArray,
  getClassWeeklyCapacity,
} from '../engine/solver';
import type { DoubleMode, SchoolClass, SegmentType, TimetableData } from '../types/timetable';

interface ClassesViewProps {
  data: TimetableData;
  selectedClassId: string;
  onSelectClassId: (id: string) => void;
  onAddClass: () => void;
  onUpdateClass: (classId: string, updater: (cls: SchoolClass) => SchoolClass) => void;
  onDeleteClass: (classId: string) => void;
  onCopyMatrix: (targetClassId: string, sourceClassId: string) => void;
  onMoveClass: (classId: string, direction: -1 | 1) => void;
  onReorderClass: (sourceId: string, targetId: string) => void;
  onSortClasses: () => void;
}

export function ClassesView({
  data,
  selectedClassId,
  onSelectClassId,
  onAddClass,
  onUpdateClass,
  onDeleteClass,
  onCopyMatrix,
  onMoveClass,
  onReorderClass,
  onSortClasses,
}: ClassesViewProps) {
  const [search, setSearch] = useState('');
  const [copyModalOpen, setCopyModalOpen] = useState(false);
  const [draggedClassId, setDraggedClassId] = useState<string | null>(null);
  const [dragOverClassId, setDragOverClassId] = useState<string | null>(null);

  const numDays = data.school.days.length;
  const morningMax = data.school.maxPeriods;
  const afternoonMax = data.school.afternoonMaxPeriods || 0;
  const subjMap = new Map(data.subjects.map((s) => [s.id, s]));

  const filtered = data.classes.filter(
    (c) =>
      c.name.toLowerCase().includes(search.toLowerCase()) ||
      c.segment.toLowerCase().includes(search.toLowerCase()),
  );

  const selected = data.classes.find((c) => c.id === selectedClassId) ?? data.classes[0];

  const handleAddCurriculumRow = (cls: SchoolClass) => {
    const used = new Set(cls.curriculum.map((i) => i.subjectId));
    const nextSubj = data.subjects.find((s) => !used.has(s.id)) ?? data.subjects[0];
    if (!nextSubj) return;
    const fitTeacher = data.teachers.find((t) => t.subjectIds.includes(nextSubj.id));
    onUpdateClass(cls.id, (c) => ({
      ...c,
      curriculum: [
        ...c.curriculum,
        {
          id: `cur_${Math.random().toString(36).slice(2, 9)}`,
          subjectId: nextSubj.id,
          teacherId: fitTeacher?.id ?? data.teachers[0]?.id ?? '',
          weeklyLessons: 2,
          maxPerDay: nextSubj.defaultMaxPerDay || 2,
          doubleMode: nextSubj.defaultDouble || 'neutral',
        },
      ],
    }));
  };

  const applyDailyPreset = (
    clsId: string,
    segment: SegmentType,
    morningPattern: number[],
    afternoonPattern: number[],
  ) => {
    const daily = Array.from({ length: numDays }, (_, d) =>
      Math.min(morningPattern[d] ?? morningPattern[morningPattern.length - 1] ?? 5, morningMax),
    );
    const aft = Array.from({ length: numDays }, (_, d) =>
      Math.min(afternoonPattern[d] ?? 0, afternoonMax),
    );
    onUpdateClass(clsId, (c) => ({
      ...c,
      segment,
      periodsPerDay: Math.min(...daily),
      dailyPeriods: daily,
      afternoonPeriods: aft,
    }));
  };

  const canReorder = search.trim() === '' && data.classes.length > 1;

  return (
    <div className="split-layout">
      {/* Left List */}
      <aside className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="toolbar-row" style={{ gap: 6 }}>
          <strong style={{ fontSize: 14 }}>Turmas ({data.classes.length})</strong>
          <div style={{ display: 'flex', gap: 6 }}>
            {data.classes.length > 1 && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={onSortClasses}
                title="Ordenar automaticamente por segmento e ordem natural (6ºA, 6ºB, 7ºA...)"
              >
                <ArrowUpDown size={13} /> Ordenar
              </button>
            )}
            <button type="button" className="btn btn-primary btn-sm" onClick={onAddClass}>
              <Plus size={14} /> Nova
            </button>
          </div>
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
            placeholder="Filtrar turmas..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ paddingLeft: 32 }}
          />
        </div>

        {canReorder && (
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: -4 }}>
            Arraste ou use ↑↓ para definir a ordem de exibição das turmas.
          </div>
        )}

        <div className="entity-list">
          {filtered.length === 0 && (
            <p style={{ fontSize: 12.5, color: 'var(--text-muted)', textAlign: 'center', padding: '16px 0' }}>
              Nenhuma turma encontrada.
            </p>
          )}
          {filtered.map((cls) => {
            const globalIdx = data.classes.findIndex((c) => c.id === cls.id);
            const total = cls.curriculum.reduce((sum, i) => sum + (Number(i.weeklyLessons) || 0), 0);
            const cap = getClassWeeklyCapacity(cls, numDays, morningMax, afternoonMax);
            const dayArr = getClassDailyPeriodsArray(cls, numDays, morningMax);
            const aftTotal = getClassAfternoonPeriodsArray(cls, numDays, afternoonMax).reduce((a, b) => a + b, 0);
            const minP = Math.min(...dayArr);
            const maxP = Math.max(...dayArr);
            const summaryLabel =
              (minP === maxP ? `${minP}/dia` : `${minP}–${maxP}/dia`) +
              (aftTotal > 0 ? ` + ${aftTotal} tarde` : '');
            const pillClass = total > cap ? 'pill-danger' : total === cap ? 'pill-success' : 'pill-warning';
            const isDragOver = dragOverClassId === cls.id && draggedClassId !== cls.id;
            return (
              <div
                key={cls.id}
                role="button"
                tabIndex={0}
                draggable={canReorder}
                onDragStart={(e) => {
                  if (!canReorder) return;
                  setDraggedClassId(cls.id);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onDragOver={(e) => {
                  if (!canReorder || !draggedClassId) return;
                  e.preventDefault();
                  if (dragOverClassId !== cls.id) setDragOverClassId(cls.id);
                }}
                onDragLeave={() => {
                  if (dragOverClassId === cls.id) setDragOverClassId(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (draggedClassId && draggedClassId !== cls.id) {
                    onReorderClass(draggedClassId, cls.id);
                  }
                  setDraggedClassId(null);
                  setDragOverClassId(null);
                }}
                onDragEnd={() => {
                  setDraggedClassId(null);
                  setDragOverClassId(null);
                }}
                className={`entity-row ${cls.id === selected?.id ? 'active' : ''}`}
                style={{
                  gap: 6,
                  opacity: draggedClassId === cls.id ? 0.5 : 1,
                  boxShadow: isDragOver ? 'inset 0 2px 0 0 var(--brand)' : undefined,
                }}
                onClick={() => onSelectClassId(cls.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectClassId(cls.id);
                  }
                }}
              >
                {canReorder && (
                  <span
                    style={{
                      display: 'inline-flex',
                      color: 'var(--text-muted)',
                      cursor: 'grab',
                      flexShrink: 0,
                      marginLeft: -4,
                    }}
                    title="Arraste para reordenar"
                  >
                    <GripVertical size={14} />
                  </span>
                )}
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 600, fontSize: 13.5 }}>{cls.name}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    {cls.segment} • {summaryLabel}
                  </div>
                </div>
                <span className={`pill tabular ${pillClass}`}>
                  {total}/{cap}
                </span>
                {canReorder && (
                  <div
                    style={{ display: 'flex', flexDirection: 'column', gap: 1, flexShrink: 0 }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      className="btn-reorder"
                      disabled={globalIdx <= 0}
                      title="Mover turma para cima"
                      aria-label={`Mover ${cls.name} para cima`}
                      onClick={() => onMoveClass(cls.id, -1)}
                    >
                      <ChevronUp size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn-reorder"
                      disabled={globalIdx >= data.classes.length - 1}
                      title="Mover turma para baixo"
                      aria-label={`Mover ${cls.name} para baixo`}
                      onClick={() => onMoveClass(cls.id, 1)}
                    >
                      <ChevronDown size={13} />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </aside>

      {/* Right Detail */}
      <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        {!selected ? (
          <p style={{ fontSize: 13, color: 'var(--text-muted)', textAlign: 'center', padding: '36px 0' }}>
            Selecione uma turma à esquerda ou clique em &ldquo;Nova Turma&rdquo; para começar.
          </p>
        ) : (
          (() => {
            const dayPeriods = getClassDailyPeriodsArray(selected, numDays, morningMax);
            const aftPeriods = getClassAfternoonPeriodsArray(selected, numDays, afternoonMax);
            const morningSum = dayPeriods.reduce((a, b) => a + b, 0);
            const aftSum = aftPeriods.reduce((a, b) => a + b, 0);
            const cap = morningSum + aftSum;
            const total = selected.curriculum.reduce((s, i) => s + (Number(i.weeklyLessons) || 0), 0);
            const pct = cap > 0 ? Math.min(100, Math.round((total / cap) * 100)) : 0;

            return (
              <>
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 12,
                    paddingBottom: 14,
                    borderBottom: '1px solid var(--border-subtle)',
                  }}
                >
                  <div className="toolbar-row">
                    <div>
                      <strong style={{ fontSize: 15 }}>{selected.name}</strong>
                      <span className="pill pill-neutral" style={{ marginLeft: 8 }}>
                        {selected.segment}
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      {data.classes.length > 1 && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => setCopyModalOpen(true)}
                        >
                          <Copy size={13} /> Copiar matriz
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-sm btn-danger-ghost"
                        onClick={() => onDeleteClass(selected.id)}
                      >
                        <Trash2 size={14} /> Excluir
                      </button>
                    </div>
                  </div>

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                      gap: 12,
                    }}
                  >
                    <label className="field-label">
                      Nome da Turma
                      <input
                        type="text"
                        className="input"
                        value={selected.name}
                        onChange={(e) =>
                          onUpdateClass(selected.id, (c) => ({ ...c, name: e.target.value }))
                        }
                      />
                    </label>

                    <label className="field-label">
                      Segmento
                      <select
                        className="select"
                        value={selected.segment}
                        onChange={(e) => {
                          const seg = e.target.value as SegmentType;
                          onUpdateClass(selected.id, (c) => ({ ...c, segment: seg }));
                        }}
                      >
                        <option value="Fundamental II">Fundamental II</option>
                        <option value="Ensino Médio">Ensino Médio</option>
                      </select>
                    </label>

                    <label className="field-label">
                      Intervalo e horários seguem
                      <select
                        className="select"
                        value={selected.timingSegment ?? ''}
                        onChange={(e) => {
                          const val = e.target.value as SegmentType | '';
                          onUpdateClass(selected.id, (c) => {
                            const next = { ...c };
                            if (val) next.timingSegment = val;
                            else delete next.timingSegment;
                            return next;
                          });
                        }}
                      >
                        <option value="">Próprio segmento ({selected.segment})</option>
                        <option value="Fundamental II">Fundamental II</option>
                        <option value="Ensino Médio">Ensino Médio</option>
                      </select>
                    </label>
                  </div>

                  {/* Per-day Morning + Afternoon periods configuration */}
                  <div
                    style={{
                      background: 'var(--bg-subtle)',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 10,
                      padding: '10px 12px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                    }}
                  >
                    <div className="toolbar-row" style={{ gap: 8 }}>
                      <span style={{ fontSize: 12.5, fontWeight: 600 }}>
                        Aulas por dia da semana{' '}
                        <span className="mono" style={{ color: 'var(--brand)', fontWeight: 600 }}>
                          ({morningSum} manhã{aftSum > 0 ? ` + ${aftSum} tarde` : ''} = {cap} aulas/sem)
                        </span>
                      </span>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ padding: '4px 8px', fontSize: 11.5 }}
                          onClick={() =>
                            applyDailyPreset(selected.id, 'Fundamental II', [5, 6, 5, 6, 5], [0, 0, 0, 0, 0])
                          }
                        >
                          Fund. II (5 + 6ª em 2 dias)
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ padding: '4px 8px', fontSize: 11.5 }}
                          onClick={() =>
                            applyDailyPreset(selected.id, 'Ensino Médio', [6, 6, 7, 6, 6], [0, 0, 0, 0, 0])
                          }
                        >
                          1ª/2ª EM (6 + 7ª em 1 dia)
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ padding: '4px 8px', fontSize: 11.5 }}
                          onClick={() =>
                            applyDailyPreset(selected.id, 'Ensino Médio', [7, 7, 7, 7, 7], [0, 2, 0, 0, 0])
                          }
                        >
                          3ª EM (7 manhã + 2 tarde Ter)
                        </button>
                      </div>
                    </div>

                    {/* Morning per-day selectors */}
                    <div>
                      <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 5 }}>
                        Período da Manhã
                      </div>
                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: `repeat(${numDays}, minmax(0, 1fr))`,
                          gap: 8,
                        }}
                      >
                        {data.school.days.map((day, d) => (
                          <label key={day} className="field-label" style={{ gap: 4 }}>
                            <span style={{ fontSize: 11.5 }}>{day.slice(0, 3)}</span>
                            <select
                              className="select mono"
                              style={{ padding: '6px 8px', fontSize: 12.5 }}
                              value={dayPeriods[d]}
                              onChange={(e) => {
                                const nextVal = Number(e.target.value);
                                onUpdateClass(selected.id, (c) => {
                                  const nextDaily = getClassDailyPeriodsArray(c, numDays, morningMax);
                                  nextDaily[d] = nextVal;
                                  return {
                                    ...c,
                                    periodsPerDay: Math.min(...nextDaily),
                                    dailyPeriods: nextDaily,
                                  };
                                });
                              }}
                            >
                              {Array.from({ length: morningMax }, (_, idx) => idx + 1).map((n) => (
                                <option key={n} value={n}>
                                  {n} aulas
                                </option>
                              ))}
                            </select>
                          </label>
                        ))}
                      </div>
                    </div>

                    {/* Afternoon per-day selectors */}
                    {afternoonMax > 0 && (
                      <div>
                        <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 5 }}>
                          Período da Tarde (Contraturno)
                        </div>
                        <div
                          style={{
                            display: 'grid',
                            gridTemplateColumns: `repeat(${numDays}, minmax(0, 1fr))`,
                            gap: 8,
                          }}
                        >
                          {data.school.days.map((day, d) => (
                            <label key={day} className="field-label" style={{ gap: 4 }}>
                              <select
                                className="select mono"
                                style={{
                                  padding: '6px 8px',
                                  fontSize: 12.5,
                                  borderColor: aftPeriods[d] > 0 ? 'var(--brand)' : undefined,
                                }}
                                value={aftPeriods[d]}
                                onChange={(e) => {
                                  const nextVal = Number(e.target.value);
                                  onUpdateClass(selected.id, (c) => {
                                    const nextAft = getClassAfternoonPeriodsArray(c, numDays, afternoonMax);
                                    nextAft[d] = nextVal;
                                    return { ...c, afternoonPeriods: nextAft };
                                  });
                                }}
                              >
                                <option value={0}>Sem tarde</option>
                                {Array.from({ length: afternoonMax }, (_, idx) => idx + 1).map((n) => (
                                  <option key={n} value={n}>
                                    +{n} tarde
                                  </option>
                                ))}
                              </select>
                            </label>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Capacity Bar */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div className="toolbar-row" style={{ fontSize: 12.5 }}>
                    <span style={{ fontWeight: 600 }}>Matriz Curricular Semanal</span>
                    <span
                      className="tabular"
                      style={{
                        fontWeight: 600,
                        color:
                          total > cap
                            ? 'var(--danger)'
                            : total === cap
                              ? 'var(--success)'
                              : 'var(--warning)',
                      }}
                    >
                      {total} / {cap} aulas semanais {total > cap ? '(excede o limite!)' : ''}
                    </span>
                  </div>
                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{
                        width: `${pct}%`,
                        background:
                          total > cap
                            ? 'var(--danger)'
                            : total === cap
                              ? 'var(--success)'
                              : 'var(--brand)',
                      }}
                    />
                  </div>
                </div>

                {/* Curriculum Table */}
                <div style={{ overflowX: 'auto' }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Disciplina</th>
                        <th>Professor</th>
                        <th style={{ width: 66 }}>Sem.</th>
                        <th style={{ width: 62 }}>Máx/d</th>
                        <th style={{ width: 118 }}>Geminadas</th>
                        <th style={{ width: 34 }} />
                      </tr>
                    </thead>
                    <tbody>
                      {selected.curriculum.map((item) => {
                        const subj = subjMap.get(item.subjectId);
                        const sortedTeachers = [...data.teachers].sort((a, b) => {
                          const af = a.subjectIds.includes(item.subjectId) ? 0 : 1;
                          const bf = b.subjectIds.includes(item.subjectId) ? 0 : 1;
                          return af - bf || a.name.localeCompare(b.name);
                        });
                        return (
                          <tr key={item.id}>
                            <td style={{ minWidth: 135 }}>
                              <select
                                className="select"
                                value={item.subjectId}
                                style={{ borderLeft: `3.5px solid ${subj?.color ?? '#64748b'}`, padding: '7px 8px' }}
                                onChange={(e) => {
                                  const newSubjId = e.target.value;
                                  const s = subjMap.get(newSubjId);
                                  const fitT = data.teachers.find((t) =>
                                    t.subjectIds.includes(newSubjId),
                                  );
                                  onUpdateClass(selected.id, (c) => ({
                                    ...c,
                                    curriculum: c.curriculum.map((it) =>
                                      it.id === item.id
                                        ? {
                                            ...it,
                                            subjectId: newSubjId,
                                            maxPerDay: s?.defaultMaxPerDay ?? it.maxPerDay,
                                            doubleMode: s?.defaultDouble ?? it.doubleMode,
                                            teacherId: fitT ? fitT.id : it.teacherId,
                                          }
                                        : it,
                                    ),
                                  }));
                                }}
                              >
                                {data.subjects.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.name}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td style={{ minWidth: 150 }}>
                              <select
                                className="select"
                                value={item.teacherId}
                                style={{ padding: '7px 8px' }}
                                onChange={(e) =>
                                  onUpdateClass(selected.id, (c) => ({
                                    ...c,
                                    curriculum: c.curriculum.map((it) =>
                                      it.id === item.id ? { ...it, teacherId: e.target.value } : it,
                                    ),
                                  }))
                                }
                              >
                                <option value="">— Selecionar —</option>
                                {sortedTeachers.map((t) => (
                                  <option key={t.id} value={t.id}>
                                    {t.name}
                                    {t.subjectIds.includes(item.subjectId) ? '' : ' (outra)'}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td>
                              <input
                                type="number"
                                className="input tabular"
                                style={{ padding: '7px 8px' }}
                                min={1}
                                max={15}
                                value={item.weeklyLessons}
                                onChange={(e) =>
                                  onUpdateClass(selected.id, (c) => ({
                                    ...c,
                                    curriculum: c.curriculum.map((it) =>
                                      it.id === item.id
                                        ? { ...it, weeklyLessons: Math.max(1, Number(e.target.value) || 1) }
                                        : it,
                                    ),
                                  }))
                                }
                              />
                            </td>
                            <td>
                              <input
                                type="number"
                                className="input tabular"
                                style={{ padding: '7px 8px' }}
                                min={1}
                                max={5}
                                value={item.maxPerDay}
                                onChange={(e) =>
                                  onUpdateClass(selected.id, (c) => ({
                                    ...c,
                                    curriculum: c.curriculum.map((it) =>
                                      it.id === item.id
                                        ? { ...it, maxPerDay: Math.max(1, Number(e.target.value) || 1) }
                                        : it,
                                    ),
                                  }))
                                }
                              />
                            </td>
                            <td>
                              <select
                                className="select"
                                style={{ padding: '7px 8px' }}
                                value={item.doubleMode}
                                onChange={(e) =>
                                  onUpdateClass(selected.id, (c) => ({
                                    ...c,
                                    curriculum: c.curriculum.map((it) =>
                                      it.id === item.id
                                        ? { ...it, doubleMode: e.target.value as DoubleMode }
                                        : it,
                                    ),
                                  }))
                                }
                              >
                                <option value="prefer">Preferir</option>
                                <option value="neutral">Indiferente</option>
                                <option value="avoid">Evitar</option>
                              </select>
                            </td>
                            <td>
                              <button
                                type="button"
                                className="btn btn-icon btn-danger-ghost"
                                style={{ width: 28, height: 28 }}
                                title="Remover disciplina"
                                onClick={() =>
                                  onUpdateClass(selected.id, (c) => ({
                                    ...c,
                                    curriculum: c.curriculum.filter((it) => it.id !== item.id),
                                  }))
                                }
                              >
                                <Trash2 size={14} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => handleAddCurriculumRow(selected)}
                  >
                    <Plus size={14} /> Adicionar disciplina à turma
                  </button>
                </div>
              </>
            );
          })()
        )}
      </section>

      {/* Copy Matrix Modal */}
      {copyModalOpen && selected && (
        <div className="modal-backdrop" onClick={() => setCopyModalOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: 0, fontSize: 15, fontFamily: 'var(--font-display)' }}>
              Copiar matriz curricular para {selected.name}
            </h3>
            <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-secondary)' }}>
              Escolha uma turma de origem. As disciplinas, professores, aulas por dia (manhã e tarde)
              e regras de geminadas serão copiados para esta turma.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {data.classes
                .filter((c) => c.id !== selected.id)
                .map((other) => (
                  <button
                    key={other.id}
                    type="button"
                    className="entity-row"
                    onClick={() => {
                      onCopyMatrix(selected.id, other.id);
                      setCopyModalOpen(false);
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{other.name}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        {other.segment} • {getClassWeeklyCapacity(other, numDays, morningMax, afternoonMax)} aulas/sem
                      </div>
                    </div>
                    <span className="pill pill-neutral">{other.curriculum.length} disciplinas</span>
                  </button>
                ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-sm" onClick={() => setCopyModalOpen(false)}>
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

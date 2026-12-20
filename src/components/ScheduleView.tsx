import { Fragment, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Grid3X3,
  Loader2,
  Lock,
  LockOpen,
  RotateCcw,
  Square,
  Users,
  X,
} from 'lucide-react';
import {
  checkManualSwap,
  getClassAfternoonPeriodsArray,
  getClassDailyPeriodsArray,
  getClassTimingSegment,
  getPeriodLabel,
  getSegmentSchedule,
  getTeacherAvailability,
  getTeacherPeriodTimeLines,
  getTeacherSegments,
  getTeacherTimingSegments,
  getTotalPeriods,
  isClassSlotActive,
} from '../engine/solver';
import type {
  GradeViewMode,
  ScheduleCell,
  ScheduleEvaluation,
  SegmentType,
  SolverBottleneck,
  SolverProgress,
  TimetableData,
  ValidationResult,
} from '../types/timetable';

interface SelectedSlot {
  classId: string;
  day: number;
  period: number;
}

interface ScheduleViewProps {
  data: TimetableData;
  validation: ValidationResult;
  evaluation: ScheduleEvaluation;
  gradeMode: GradeViewMode;
  onChangeGradeMode: (mode: GradeViewMode) => void;
  selectedClassId: string;
  onSelectClassId: (id: string) => void;
  selectedTeacherId: string;
  onSelectTeacherId: (id: string) => void;
  selectedMasterDay: number;
  onSelectMasterDay: (day: number) => void;
  keepLocked: boolean;
  onChangeKeepLocked: (v: boolean) => void;
  untilZeroUnplaced: boolean;
  onChangeUntilZeroUnplaced: (v: boolean) => void;
  untilZeroGaps: boolean;
  onChangeUntilZeroGaps: (v: boolean) => void;
  maxSearchSeconds: number;
  onChangeMaxSearchSeconds: (sec: number) => void;
  solverProgress: SolverProgress | null;
  onStopAndApply: () => void;
  onCancelGenerate: () => void;
  lastBottlenecks: SolverBottleneck[];
  lastAttempts: number | null;
  undoCount: number;
  onUndo: () => void;
  onSwapCells: (classId: string, fromD: number, fromP: number, toD: number, toP: number) => void;
  onToggleLock: (classId: string, day: number, period: number) => void;
  onJumpToTeacherEdit: (teacherId: string) => void;
  lastGenMs: number | null;
}

function isPartOfDouble(
  grid: (ScheduleCell | null)[][],
  d: number,
  p: number,
  morningMax: number,
  totalPeriods: number,
): boolean {
  const cell = grid[d]?.[p];
  if (!cell) return false;
  const key = cell.curriculumId || cell.subjectId;
  const inMorning = p < morningMax;
  const shiftStart = inMorning ? 0 : morningMax;
  const shiftEnd = inMorning ? morningMax : totalPeriods;
  const prev =
    p > shiftStart &&
    grid[d]?.[p - 1] &&
    (grid[d][p - 1]!.curriculumId || grid[d][p - 1]!.subjectId) === key;
  const next =
    p + 1 < shiftEnd &&
    grid[d]?.[p + 1] &&
    (grid[d][p + 1]!.curriculumId || grid[d][p + 1]!.subjectId) === key;
  return Boolean(prev || next);
}

export function ScheduleView({
  data,
  validation,
  evaluation,
  gradeMode,
  onChangeGradeMode,
  selectedClassId,
  onSelectClassId,
  selectedTeacherId,
  onSelectTeacherId,
  selectedMasterDay,
  onSelectMasterDay,
  keepLocked,
  onChangeKeepLocked,
  untilZeroUnplaced,
  onChangeUntilZeroUnplaced,
  untilZeroGaps,
  onChangeUntilZeroGaps,
  maxSearchSeconds,
  onChangeMaxSearchSeconds,
  solverProgress,
  onStopAndApply,
  onCancelGenerate,
  lastBottlenecks,
  lastAttempts,
  undoCount,
  onUndo,
  onSwapCells,
  onToggleLock,
  onJumpToTeacherEdit,
  lastGenMs,
}: ScheduleViewProps) {
  const [selectedSlot, setSelectedSlot] = useState<SelectedSlot | null>(null);
  const [hoverInfo, setHoverInfo] = useState<{ tone: 'valid' | 'warn' | 'error'; text: string } | null>(null);
  const [showDiag, setShowDiag] = useState(false);

  const subjMap = useMemo(() => new Map(data.subjects.map((s) => [s.id, s])), [data.subjects]);
  const teachMap = useMemo(() => new Map(data.teachers.map((t) => [t.id, t])), [data.teachers]);

  const morningMax = data.school.maxPeriods;
  const afternoonMax = data.school.afternoonMaxPeriods || 0;
  const totalPeriods = getTotalPeriods(data.school);

  const doublePct =
    evaluation.desiredDoubles > 0
      ? Math.round((evaluation.satisfiedDoubles / evaluation.desiredDoubles) * 100)
      : 100;

  const errCount = validation.errors.length + evaluation.hardConflicts.length;
  const hasBanner =
    errCount > 0 || evaluation.totalTeacherGaps > 0 || validation.warnings.length > 0;

  const selectedClass = data.classes.find((c) => c.id === selectedClassId) ?? data.classes[0];
  const selectedTeacher = data.teachers.find((t) => t.id === selectedTeacherId) ?? data.teachers[0];

  const handleCellClick = (classId: string, d: number, p: number) => {
    const cell = data.schedule[classId]?.[d]?.[p] ?? null;
    if (!selectedSlot) {
      if (!cell || cell.locked) return;
      setSelectedSlot({ classId, day: d, period: p });
      return;
    }
    if (selectedSlot.classId === classId) {
      if (selectedSlot.day === d && selectedSlot.period === p) {
        setSelectedSlot(null);
        setHoverInfo(null);
        return;
      }
      onSwapCells(classId, selectedSlot.day, selectedSlot.period, d, p);
      setSelectedSlot(null);
      setHoverInfo(null);
    }
  };

  const handleCellHover = (classId: string, d: number, p: number) => {
    if (!selectedSlot || selectedSlot.classId !== classId) return;
    if (selectedSlot.day === d && selectedSlot.period === p) {
      setHoverInfo(null);
      return;
    }
    const cls = data.classes.find((c) => c.id === classId);
    const pLbl = getPeriodLabel(data.school, p, cls ? getClassTimingSegment(cls) : undefined).label;
    const chk = checkManualSwap(data, data.schedule, classId, selectedSlot.day, selectedSlot.period, d, p);
    if (!chk.valid) {
      setHoverInfo({ tone: 'error', text: `Conflito: ${chk.hardReasons.join(' • ')}` });
    } else if (chk.softWarnings.length > 0) {
      setHoverInfo({ tone: 'warn', text: `Permitido com aviso: ${chk.softWarnings.join(' • ')}` });
    } else {
      setHoverInfo({
        tone: 'valid',
        text: `Livre para mover ou trocar em ${data.school.days[d]} (${pLbl}).`,
      });
    }
  };

  const fundClasses = data.classes.filter((c) => getClassTimingSegment(c) === 'Fundamental II');
  const emClasses = data.classes.filter((c) => getClassTimingSegment(c) !== 'Fundamental II');

  const renderInteractiveClassRow = (cls: TimetableData['classes'][number], p: number, grid: (ScheduleCell | null)[][]) => {
    const pInfo = getPeriodLabel(data.school, p, getClassTimingSegment(cls));

    return (
      <tr>
        <td className="time-col">
          <div className="time-label">{pInfo.label}</div>
          {pInfo.start && (
            <div className="time-range mono">
              {pInfo.start}–{pInfo.end}
            </div>
          )}
        </td>

        {data.school.days.map((_, d) => {
          const active = isClassSlotActive(cls, d, p, morningMax, afternoonMax);
          if (!active) {
            return (
              <td
                key={d}
                className="slot-cell"
                style={{ background: 'var(--bg-subtle)', verticalAlign: 'middle' }}
              >
                <div
                  style={{
                    height: 54,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: 11.5,
                    color: 'var(--text-muted)',
                    opacity: 0.72,
                  }}
                >
                  Sem aula
                </div>
              </td>
            );
          }

          const cell = grid[d]?.[p] ?? null;
          const isSelected =
            selectedSlot?.classId === cls.id &&
            selectedSlot.day === d &&
            selectedSlot.period === p;

          let targetClass = '';
          if (selectedSlot && selectedSlot.classId === cls.id && !isSelected) {
            const chk = checkManualSwap(
              data,
              data.schedule,
              cls.id,
              selectedSlot.day,
              selectedSlot.period,
              d,
              p,
            );
            targetClass = !chk.valid
              ? 'target-invalid'
              : chk.softWarnings.length > 0
                ? 'target-warn'
                : 'target-valid';
          }

          const subj = cell ? subjMap.get(cell.subjectId) : null;
          const teacher = cell ? teachMap.get(cell.teacherId) : null;
          const doubled = cell ? isPartOfDouble(grid, d, p, morningMax, totalPeriods) : false;

          return (
            <td
              key={d}
              className={`slot-cell ${targetClass}`}
              onClick={() => handleCellClick(cls.id, d, p)}
              onMouseEnter={() => handleCellHover(cls.id, d, p)}
              onMouseLeave={() => setHoverInfo(null)}
              onDragOver={(e) => {
                if (selectedSlot?.classId === cls.id) e.preventDefault();
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (selectedSlot?.classId === cls.id) {
                  onSwapCells(cls.id, selectedSlot.day, selectedSlot.period, d, p);
                  setSelectedSlot(null);
                  setHoverInfo(null);
                }
              }}
            >
              {cell ? (
                <div
                  draggable={!cell.locked}
                  onDragStart={(e) => {
                    if (cell.locked) {
                      e.preventDefault();
                      return;
                    }
                    setSelectedSlot({ classId: cls.id, day: d, period: p });
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragEnd={() => {
                    setSelectedSlot(null);
                    setHoverInfo(null);
                  }}
                  className={`lesson-card ${isSelected ? 'selected' : ''}`}
                  style={{ borderLeftColor: subj?.color ?? '#64748b' }}
                >
                  <div className="lesson-card-top">
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0 }}>
                        <span className="lesson-subject" style={{ minWidth: 0 }} title={subj?.name ?? cell.subjectId}>
                          {subj?.name ?? cell.subjectId}
                        </span>
                        {doubled && (
                          <span
                            className="double-tag"
                            style={{
                              marginLeft: 0,
                              flexShrink: 0,
                              background: `${subj?.color ?? '#2563eb'}20`,
                              color: subj?.color ?? '#2563eb',
                            }}
                            title="Aula geminada"
                          >
                            2×
                          </span>
                        )}
                      </div>
                      <div className="lesson-teacher">
                        {teacher?.name ?? 'Sem professor'}
                      </div>
                    </div>

                    <button
                      type="button"
                      className={`lock-btn ${cell.locked ? 'locked' : ''}`}
                      title={cell.locked ? 'Destravar aula' : 'Travar aula fixa'}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleLock(cls.id, d, p);
                        if (isSelected) setSelectedSlot(null);
                      }}
                    >
                      {cell.locked ? <Lock size={13} /> : <LockOpen size={13} />}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="empty-slot">
                  {selectedSlot ? 'Mover aqui' : 'Horário vago'}
                </div>
              )}
            </td>
          );
        })}
      </tr>
    );
  };

  return (
    <div>
      {/* KPI Summary Strip */}
      <section className="kpi-strip" aria-label="Indicadores de qualidade da grade">
        <div className="kpi-card">
          <div>
            <div className="kpi-label">Aulas Alocadas</div>
            <div className="kpi-value tabular">
              {evaluation.totalLessonsPlaced} / {evaluation.totalLessonsExpected}
            </div>
          </div>
          <span className={`pill ${evaluation.unplacedCount === 0 ? 'pill-success' : 'pill-warning'}`}>
            {evaluation.unplacedCount === 0 ? '100%' : `${evaluation.unplacedCount} pendente`}
          </span>
        </div>

        <div className="kpi-card">
          <div>
            <div className="kpi-label">Conflitos Rígidos</div>
            <div className="kpi-value tabular">{evaluation.hardConflicts.length}</div>
          </div>
          <span className={`pill ${evaluation.hardConflicts.length === 0 ? 'pill-success' : 'pill-danger'}`}>
            {evaluation.hardConflicts.length === 0 ? 'Sem conflitos' : 'Atenção'}
          </span>
        </div>

        <div className="kpi-card">
          <div>
            <div className="kpi-label">Janelas (Professores)</div>
            <div className="kpi-value tabular">{evaluation.totalTeacherGaps}</div>
          </div>
          <span className={`pill ${evaluation.totalTeacherGaps === 0 ? 'pill-success' : 'pill-warning'}`}>
            {evaluation.totalTeacherGaps === 0 ? 'Zero janelas' : 'Otimizável'}
          </span>
        </div>

        <div className="kpi-card">
          <div>
            <div className="kpi-label">Aulas Geminadas</div>
            <div className="kpi-value tabular">
              {evaluation.satisfiedDoubles} / {evaluation.desiredDoubles}
            </div>
          </div>
          <span className="pill pill-brand">{doublePct}%</span>
        </div>
      </section>

      {/* Diagnostics Banner */}
      {hasBanner && (
        <section className={`diag-banner ${errCount > 0 ? 'has-errors' : 'has-warnings'}`}>
          <div className="diag-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
              <AlertTriangle size={16} color={errCount > 0 ? 'var(--danger)' : 'var(--warning)'} />
              <span>
                {[
                  errCount > 0 ? `${errCount} impedimento(s)/conflito(s)` : null,
                  evaluation.totalTeacherGaps > 0 ? `${evaluation.totalTeacherGaps} janela(s) em professores` : null,
                  validation.warnings.length > 0 ? `${validation.warnings.length} aviso(s) de cadastro` : null,
                ]
                  .filter(Boolean)
                  .join(' • ')}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setShowDiag((v) => !v)}
            >
              {showDiag ? (
                <>
                  Ocultar detalhes <ChevronUp size={14} />
                </>
              ) : (
                <>
                  Ver detalhes <ChevronDown size={14} />
                </>
              )}
            </button>
          </div>

          {showDiag && (
            <div className="diag-list">
              {validation.errors.map((e, i) => (
                <div key={`ve_${i}`} style={{ color: 'var(--danger)' }}>• {e}</div>
              ))}
              {evaluation.hardConflicts.map((c, i) => (
                <div key={`hc_${i}`} style={{ color: 'var(--danger)' }}>• {c.message}</div>
              ))}
              {evaluation.teacherGapDetails.map((g, i) => (
                <div key={`gap_${i}`} style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                  <span>
                    <strong>{g.teacherName}</strong>: janela em {data.school.days[g.day]} (
                    {g.periods.map((p) => getPeriodLabel(data.school, p).label).join(', ')})
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      onChangeGradeMode('teacher');
                      onSelectTeacherId(g.teacherId);
                    }}
                  >
                    Abrir grade
                  </button>
                </div>
              ))}
              {validation.warnings.map((w, i) => (
                <div key={`vw_${i}`} style={{ color: 'var(--text-secondary)' }}>• {w}</div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Live Solver Progress Banner */}
      {solverProgress && (
        <section className="solver-progress-banner" role="status" aria-live="polite">
          <div className="solver-progress-top">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <Loader2 size={17} className="spin" color="var(--brand)" />
              <strong>
                {solverProgress.phase === 'optimizing'
                  ? 'Fase 3: Polindo aulas geminadas e preferências...'
                  : solverProgress.phase === 'gaps'
                    ? 'Fase 2: Zerando janelas dos professores...'
                    : 'Fase 1: Buscando grade com 0 aulas não alocadas...'}
              </strong>
              <span className="pill pill-brand tabular">
                Tentativa #{solverProgress.attempt}
              </span>
              <span
                className={`pill tabular ${
                  solverProgress.bestUnplaced === 0 ? 'pill-success' : 'pill-warning'
                }`}
              >
                {solverProgress.bestUnplaced === 0
                  ? '0 pendentes!'
                  : `Menor pendente: ${solverProgress.bestUnplaced} aula(s)`}
              </span>
              {solverProgress.bestGaps !== null && (
                <span
                  className={`pill tabular ${
                    solverProgress.bestGaps === 0 ? 'pill-success' : 'pill-warning'
                  }`}
                >
                  {solverProgress.bestGaps === 0
                    ? '0 janelas!'
                    : `Menor janelas: ${solverProgress.bestGaps}`}
                </span>
              )}
              <span className="mono" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {(solverProgress.elapsedMs / 1000).toFixed(1)}s
                {solverProgress.maxTimeMs > 0
                  ? ` / ${Math.round(solverProgress.maxTimeMs / 1000)}s`
                  : ''}
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {solverProgress.phase !== 'optimizing' && (
                <button type="button" className="btn btn-sm" onClick={onStopAndApply}>
                  <Square size={12} /> Parar e usar melhor
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm btn-danger-ghost"
                onClick={onCancelGenerate}
              >
                <X size={13} /> Cancelar
              </button>
            </div>
          </div>

          <div className="solver-progress-track">
            {solverProgress.phase !== 'optimizing' && solverProgress.maxTimeMs > 0 ? (
              <div
                className="solver-progress-fill"
                style={{
                  width: `${Math.min(100, (solverProgress.elapsedMs / solverProgress.maxTimeMs) * 100)}%`,
                }}
              />
            ) : (
              <div className="solver-progress-fill indeterminate" />
            )}
          </div>
        </section>
      )}

      {/* Main Timetable Card */}
      <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="toolbar-row">
          <div className="segmented" role="tablist" aria-label="Modo de visualização da grade">
            <button
              type="button"
              className={`segmented-btn ${gradeMode === 'class' ? 'active' : ''}`}
              onClick={() => {
                onChangeGradeMode('class');
                setSelectedSlot(null);
              }}
            >
              <Calendar size={14} /> Por Turma
            </button>
            <button
              type="button"
              className={`segmented-btn ${gradeMode === 'teacher' ? 'active' : ''}`}
              onClick={() => {
                onChangeGradeMode('teacher');
                setSelectedSlot(null);
              }}
            >
              <Users size={14} /> Por Professor
            </button>
            <button
              type="button"
              className={`segmented-btn ${gradeMode === 'master' ? 'active' : ''}`}
              onClick={() => {
                onChangeGradeMode('master');
                setSelectedSlot(null);
              }}
            >
              <Grid3X3 size={14} /> Mapa do Dia
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 12.5,
                color: 'var(--text-secondary)',
                cursor: 'pointer',
              }}
              title="Continua tentando automaticamente com heurísticas avançadas até zerar as aulas não alocadas (ou até atingir o limite de tempo)."
            >
              <input
                type="checkbox"
                checked={untilZeroUnplaced}
                onChange={(e) => onChangeUntilZeroUnplaced(e.target.checked)}
                disabled={Boolean(solverProgress)}
                style={{ accentColor: 'var(--brand)', cursor: 'pointer' }}
              />
              Buscar 0 não alocadas
            </label>

            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 12.5,
                color: 'var(--text-secondary)',
                cursor: 'pointer',
              }}
              title="Continua tentando automaticamente até zerar todas as janelas dos professores (e impede que o polimento final crie janelas)."
            >
              <input
                type="checkbox"
                checked={untilZeroGaps}
                onChange={(e) => onChangeUntilZeroGaps(e.target.checked)}
                disabled={Boolean(solverProgress)}
                style={{ accentColor: 'var(--brand)', cursor: 'pointer' }}
              />
              Buscar 0 janelas
            </label>

            {(untilZeroUnplaced || untilZeroGaps) && (
              <select
                className="select select-compact"
                aria-label="Limite de tempo da busca"
                value={maxSearchSeconds}
                disabled={Boolean(solverProgress)}
                onChange={(e) => onChangeMaxSearchSeconds(Number(e.target.value))}
                title="Tempo máximo tentando zerar aulas não alocadas e janelas"
              >
                <option value={15}>Limite: 15s</option>
                <option value={30}>Limite: 30s</option>
                <option value={60}>Limite: 60s</option>
                <option value={0}>Sem limite</option>
              </select>
            )}

            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 12.5,
                color: 'var(--text-secondary)',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={keepLocked}
                onChange={(e) => onChangeKeepLocked(e.target.checked)}
                disabled={Boolean(solverProgress)}
                style={{ accentColor: 'var(--brand)', cursor: 'pointer' }}
              />
              Manter aulas travadas
            </label>

            {undoCount > 0 && (
              <button type="button" className="btn btn-sm" onClick={onUndo}>
                <RotateCcw size={13} /> Desfazer ({undoCount})
              </button>
            )}

            {selectedSlot && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setSelectedSlot(null);
                  setHoverInfo(null);
                }}
              >
                <X size={13} /> Cancelar seleção
              </button>
            )}
          </div>
        </div>

        {/* Entity Selector Strip */}
        {gradeMode === 'class' && (
          <div className="selector-strip">
            {fundClasses.length > 0 && (
              <>
                <span className="selector-group-label">Fund. II</span>
                {fundClasses.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`chip-btn ${c.id === selectedClass?.id ? 'active' : ''}`}
                    onClick={() => {
                      onSelectClassId(c.id);
                      setSelectedSlot(null);
                    }}
                  >
                    {c.name}
                  </button>
                ))}
              </>
            )}
            {fundClasses.length > 0 && emClasses.length > 0 && <div className="selector-divider" />}
            {emClasses.length > 0 && (
              <>
                <span className="selector-group-label">Médio</span>
                {emClasses.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`chip-btn ${c.id === selectedClass?.id ? 'active' : ''}`}
                    onClick={() => {
                      onSelectClassId(c.id);
                      setSelectedSlot(null);
                    }}
                  >
                    {c.name}
                  </button>
                ))}
              </>
            )}
          </div>
        )}

        {gradeMode === 'teacher' && (
          <div className="selector-strip">
            {data.teachers.map((t) => {
              const gaps = evaluation.teacherGapCountById[t.id] ?? 0;
              const load = validation.teacherLoad.get(t.id) ?? 0;
              return (
                <button
                  key={t.id}
                  type="button"
                  className={`chip-btn ${t.id === selectedTeacher?.id ? 'active' : ''}`}
                  onClick={() => onSelectTeacherId(t.id)}
                >
                  <span>{t.name.replace(/^Profa?\.\s+/i, '')}</span>
                  <span className="mono" style={{ opacity: 0.78, fontSize: 11.5 }}>
                    {load}a
                  </span>
                  {gaps > 0 && (
                    <span className="pill pill-warning" style={{ padding: '0 6px', fontSize: 11 }}>
                      {gaps}j
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {gradeMode === 'master' && (
          <div className="selector-strip">
            {data.school.days.map((day, idx) => (
              <button
                key={day}
                type="button"
                className={`chip-btn ${idx === selectedMasterDay ? 'active' : ''}`}
                onClick={() => onSelectMasterDay(idx)}
              >
                {day}
              </button>
            ))}
          </div>
        )}

        {/* Interactive Guidance Bar (Class View) */}
        {gradeMode === 'class' && (
          <div className="guidance-bar">
            <span
              style={{
                color:
                  hoverInfo?.tone === 'error'
                    ? 'var(--danger)'
                    : hoverInfo?.tone === 'warn'
                      ? 'var(--warning)'
                      : hoverInfo?.tone === 'valid'
                        ? 'var(--success)'
                        : 'var(--text-secondary)',
                fontWeight: hoverInfo ? 600 : 400,
              }}
            >
              {hoverInfo
                ? hoverInfo.text
                : selectedSlot
                  ? 'Aula selecionada — clique em outro horário destacado (verde = livre, amarelo = aviso, vermelho = conflito) para mover ou trocar.'
                  : 'Arraste uma aula (ou clique em duas aulas) para ajustar manualmente com verificação de conflitos. Use o cadeado para travar aulas fixas.'}
            </span>
            {lastGenMs !== null && (
              <span className="mono" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Última geração: {lastGenMs >= 1000 ? `${(lastGenMs / 1000).toFixed(1)} s` : `${lastGenMs} ms`}
                {lastAttempts ? ` (${lastAttempts} tentativa${lastAttempts > 1 ? 's' : ''})` : ''} • Qualidade {evaluation.qualityScore}%
              </span>
            )}
          </div>
        )}

        {/* VIEW 1: CLASS SCHEDULE GRID */}
        {gradeMode === 'class' && selectedClass && (() => {
          const dayPeriods = getClassDailyPeriodsArray(selectedClass, data.school.days.length, morningMax);
          const aftPeriods = getClassAfternoonPeriodsArray(selectedClass, data.school.days.length, afternoonMax);
          const maxMorningRow = Math.max(...dayPeriods, 0);
          const maxAftRow = Math.max(...aftPeriods, 0);
          const segCfg = getSegmentSchedule(data.school, getClassTimingSegment(selectedClass));
          const grid = data.schedule[selectedClass.id] ?? [];

          return (
            <div className="table-scroll">
              <table className="schedule-table">
                <thead>
                  <tr>
                    <th className="time-col">Horário</th>
                    {data.school.days.map((day, d) => (
                      <th key={day}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
                          <span>{day}</span>
                          <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 500 }}>
                            {dayPeriods[d]}m{aftPeriods[d] > 0 ? `+${aftPeriods[d]}t` : ''}
                          </span>
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {/* Morning rows */}
                  {Array.from({ length: maxMorningRow }, (_, p) => (
                    <Fragment key={`m_${p}`}>
                      {segCfg.breakAfterPeriod > 0 && p === segCfg.breakAfterPeriod && (
                        <tr className="break-row">
                          <td colSpan={data.school.days.length + 1}>
                            Intervalo ({getClassTimingSegment(selectedClass)}) • {segCfg.breakStart}–{segCfg.breakEnd} ({segCfg.breakDurationMinutes} min)
                          </td>
                        </tr>
                      )}
                      {renderInteractiveClassRow(selectedClass, p, grid)}
                    </Fragment>
                  ))}

                  {/* Afternoon rows (only for classes that have afternoon lessons, e.g. 3ª Série EM) */}
                  {maxAftRow > 0 && (
                    <>
                      <tr className="break-row">
                        <td
                          colSpan={data.school.days.length + 1}
                          style={{ background: 'var(--brand-soft)', color: 'var(--brand)' }}
                        >
                          Período da Tarde — Contraturno
                        </td>
                      </tr>
                      {Array.from({ length: maxAftRow }, (_, aIdx) => (
                        <Fragment key={`a_${aIdx}`}>
                          {renderInteractiveClassRow(selectedClass, morningMax + aIdx, grid)}
                        </Fragment>
                      ))}
                    </>
                  )}
                </tbody>
              </table>
            </div>
          );
        })()}

        {/* VIEW 2: TEACHER SCHEDULE GRID */}
        {gradeMode === 'teacher' && selectedTeacher && (
          <TeacherGridPanel
            data={data}
            teacher={selectedTeacher}
            subjMap={subjMap}
            gapsCount={evaluation.teacherGapCountById[selectedTeacher.id] ?? 0}
            onEditAvailability={() => onJumpToTeacherEdit(selectedTeacher.id)}
          />
        )}

        {/* VIEW 3: MASTER DAY GRID */}
        {gradeMode === 'master' && (() => {
          const anyAfternoonToday = data.classes.some(
            (cls) => (cls.afternoonPeriods?.[selectedMasterDay] ?? 0) > 0,
          );
          const maxAftToday = anyAfternoonToday
            ? Math.max(...data.classes.map((cls) => cls.afternoonPeriods?.[selectedMasterDay] ?? 0))
            : 0;
          const fundBreak = getSegmentSchedule(data.school, 'Fundamental II');
          const emBreak = getSegmentSchedule(data.school, 'Ensino Médio');

          const renderMasterRow = (p: number) => {
            const timeInfo = getTeacherPeriodTimeLines(data.school, p, []);
            return (
              <tr>
                <td className="time-col">
                  <div className="time-label">{timeInfo.label}</div>
                  {timeInfo.entries.map((entry, idx) => (
                    <div key={idx} className="time-range mono">
                      {entry.tag ? `${entry.tag} ` : ''}
                      {entry.start}
                    </div>
                  ))}
                </td>
                {data.classes.map((cls) => {
                  if (!isClassSlotActive(cls, selectedMasterDay, p, morningMax, afternoonMax)) {
                    return (
                      <td
                        key={cls.id}
                        style={{
                          textAlign: 'center',
                          verticalAlign: 'middle',
                          background: 'var(--bg-subtle)',
                          color: 'var(--text-muted)',
                        }}
                      >
                        —
                      </td>
                    );
                  }
                  const cell = data.schedule[cls.id]?.[selectedMasterDay]?.[p];
                  const subj = cell ? subjMap.get(cell.subjectId) : null;
                  const teach = cell ? teachMap.get(cell.teacherId) : null;
                  const shortT = teach ? teach.name.replace(/^Profa?\.\s+/i, '').split(' ')[0] : '—';
                  return (
                    <td key={cls.id} style={{ padding: 5 }}>
                      {cell ? (
                        <div
                          className="lesson-card"
                          style={{
                            padding: '6px 8px',
                            borderLeftColor: subj?.color ?? '#64748b',
                            cursor: 'pointer',
                          }}
                          onClick={() => {
                            onSelectClassId(cls.id);
                            onChangeGradeMode('class');
                          }}
                        >
                          <div className="lesson-subject">{subj?.code ?? cell.subjectId}</div>
                          <div className="lesson-teacher">{shortT}</div>
                        </div>
                      ) : (
                        <div className="empty-slot" style={{ height: 46 }}>
                          Vago
                        </div>
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          };

          return (
            <div className="table-scroll">
              <table className="schedule-table">
                <thead>
                  <tr>
                    <th className="time-col">Tempo</th>
                    {data.classes.map((cls) => (
                      <th key={cls.id} style={{ whiteSpace: 'nowrap' }}>
                        {cls.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: morningMax }, (_, p) => (
                    <Fragment key={`mm_${p}`}>
                      {p === fundBreak.breakAfterPeriod && (
                        <tr className="break-row">
                          <td colSpan={data.classes.length + 1}>
                            Intervalo Fundamental II • {fundBreak.breakStart}–{fundBreak.breakEnd} ({fundBreak.breakDurationMinutes} min)
                          </td>
                        </tr>
                      )}
                      {p === emBreak.breakAfterPeriod && emBreak.breakAfterPeriod !== fundBreak.breakAfterPeriod && (
                        <tr className="break-row">
                          <td colSpan={data.classes.length + 1}>
                            Intervalo Ensino Médio • {emBreak.breakStart}–{emBreak.breakEnd} ({emBreak.breakDurationMinutes} min)
                          </td>
                        </tr>
                      )}
                      {renderMasterRow(p)}
                    </Fragment>
                  ))}

                  {maxAftToday > 0 && (
                    <>
                      <tr className="break-row">
                        <td
                          colSpan={data.classes.length + 1}
                          style={{ background: 'var(--brand-soft)', color: 'var(--brand)' }}
                        >
                          Período da Tarde — Contraturno
                        </td>
                      </tr>
                      {Array.from({ length: maxAftToday }, (_, aIdx) => (
                        <Fragment key={`ma_${aIdx}`}>{renderMasterRow(morningMax + aIdx)}</Fragment>
                      ))}
                    </>
                  )}
                </tbody>
              </table>
            </div>
          );
        })()}

        {/* Unplaced Box */}
        {data.unplaced.length > 0 && (
          <div className="diag-banner has-errors" style={{ marginBottom: 0 }}>
            <div style={{ fontWeight: 700, color: 'var(--danger)', marginBottom: 6 }}>
              Aulas não alocadas automaticamente ({data.unplaced.length})
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {data.unplaced.map((u, idx) => {
                const cls = data.classes.find((c) => c.id === u.classId);
                const subj = subjMap.get(u.subjectId);
                const teach = teachMap.get(u.teacherId);
                return (
                  <span key={idx} className="pill pill-neutral">
                    <strong>{cls?.name ?? u.classId}</strong>: {subj?.name ?? u.subjectId} ({teach?.name ?? '?'})
                  </span>
                );
              })}
            </div>

            {lastBottlenecks.length > 0 && (
              <div
                style={{
                  marginTop: 10,
                  paddingTop: 10,
                  borderTop: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                  Principais gargalos detectados durante a busca (verifique disponibilidade, limite/dia ou aulas travadas):
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  {lastBottlenecks.slice(0, 5).map((b, idx) => {
                    const cls = data.classes.find((c) => c.id === b.classId);
                    const subj = subjMap.get(b.subjectId);
                    const teach = teachMap.get(b.teacherId);
                    return (
                      <div
                        key={`${b.curriculumId}_${idx}`}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          fontSize: 12.5,
                          color: 'var(--text-secondary)',
                          flexWrap: 'wrap',
                        }}
                      >
                        <span>
                          • <strong>{cls?.name ?? b.classId}</strong> — {subj?.name ?? b.subjectId} (
                          {teach?.name ?? '?'}): travou em{' '}
                          <strong className="tabular">{b.failCount}</strong> tentativa(s)
                        </span>
                        {teach && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => onJumpToTeacherEdit(teach.id)}
                          >
                            Ver disponibilidade →
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function TeacherGridPanel({
  data,
  teacher,
  subjMap,
  gapsCount,
  onEditAvailability,
}: {
  data: TimetableData;
  teacher: TimetableData['teachers'][number];
  subjMap: Map<string, TimetableData['subjects'][number]>;
  gapsCount: number;
  onEditAvailability: () => void;
}) {
  const numDays = data.school.days.length;
  const morningMax = data.school.maxPeriods;
  const afternoonMax = data.school.afternoonMaxPeriods || 0;
  const totalPeriods = getTotalPeriods(data.school);

  const { occ, gapSet, totalLessons } = useMemo(() => {
    const grid: { className: string; segment: SegmentType; cell: ScheduleCell }[][][] = Array.from(
      { length: numDays },
      () => Array.from({ length: totalPeriods }, () => []),
    );
    let count = 0;
    for (const cls of data.classes) {
      const cg = data.schedule[cls.id];
      if (!cg) continue;
      for (let d = 0; d < numDays; d++) {
        for (let p = 0; p < totalPeriods; p++) {
          const cell = cg[d]?.[p];
          if (cell && cell.teacherId === teacher.id) {
            grid[d][p].push({ className: cls.name, segment: cls.segment, cell });
            count++;
          }
        }
      }
    }
    const gaps = new Set<string>();
    const shifts: [number, number][] = [[0, morningMax]];
    if (afternoonMax > 0) shifts.push([morningMax, totalPeriods]);

    for (let d = 0; d < numDays; d++) {
      for (const [sStart, sEnd] of shifts) {
        let first = -1;
        let last = -1;
        for (let p = sStart; p < sEnd; p++) {
          if (grid[d][p].length > 0) {
            if (first === -1) first = p;
            last = p;
          }
        }
        if (first !== -1 && last > first) {
          for (let p = first + 1; p < last; p++) {
            if (grid[d][p].length === 0) gaps.add(`${d}_${p}`);
          }
        }
      }
    }
    return { occ: grid, gapSet: gaps, totalLessons: count };
  }, [afternoonMax, data.classes, data.schedule, morningMax, numDays, teacher.id, totalPeriods]);

  const teacherSegments = useMemo(
    () => getTeacherTimingSegments(data.classes, teacher.id),
    [data.classes, teacher.id],
  );
  const teacherAvailSegments = useMemo(
    () => getTeacherSegments(data.classes, teacher.id),
    [data.classes, teacher.id],
  );
  const showFund = teacherSegments.length === 0 || teacherSegments.includes('Fundamental II');
  const showEM = teacherSegments.length === 0 || teacherSegments.includes('Ensino Médio');
  const fundBreak = getSegmentSchedule(data.school, 'Fundamental II');
  const emBreak = getSegmentSchedule(data.school, 'Ensino Médio');

  const renderTeacherRow = (p: number) => {
    const timeInfo = getTeacherPeriodTimeLines(data.school, p, teacherSegments);
    return (
      <tr>
        <td className="time-col">
          <div className="time-label">{timeInfo.label}</div>
          {timeInfo.entries.map((entry, idx) => (
            <div key={idx} className="time-range mono">
              {entry.tag ? `${entry.tag} ` : ''}
              {entry.start}–{entry.end}
            </div>
          ))}
        </td>
        {data.school.days.map((_, d) => {
          const items = occ[d][p];
          const isGap = gapSet.has(`${d}_${p}`);

          if (items.length > 0) {
            return (
              <td key={d} className="slot-cell">
                {items.map(({ className, segment, cell }, idx) => {
                  const subj = subjMap.get(cell.subjectId);
                  const cellAv = getTeacherAvailability(teacher, d, p, segment);
                  return (
                    <div
                      key={idx}
                      className="lesson-card"
                      style={{
                        borderLeftColor: subj?.color ?? '#64748b',
                        borderColor: items.length > 1 ? 'var(--danger)' : undefined,
                        cursor: 'default',
                      }}
                    >
                      <div className="lesson-card-top">
                        <span className="lesson-subject">{className}</span>
                        {cellAv === 'prefer_not' && (
                          <span className="pill pill-warning" style={{ fontSize: 10.5, padding: '1px 6px' }}>
                            Evitar
                          </span>
                        )}
                      </div>
                      <div className="lesson-teacher">{subj?.name ?? cell.subjectId}</div>
                    </div>
                  );
                })}
              </td>
            );
          }

          if (isGap) {
            return (
              <td key={d} className="slot-cell">
                <div className="gap-slot">
                  <AlertTriangle size={13} /> Janela
                </div>
              </td>
            );
          }

          const checkSegs: SegmentType[] =
            teacherAvailSegments.length > 0
              ? teacherAvailSegments
              : ['Fundamental II', 'Ensino Médio'];
          const segStatuses = checkSegs.map((seg) => ({
            seg,
            st: getTeacherAvailability(teacher, d, p, seg),
          }));
          const allUnavail = segStatuses.every((x) => x.st === 'unavailable');

          if (allUnavail) {
            return (
              <td key={d} className="slot-cell unavail-bg">
                <div
                  style={{
                    height: 54,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: 11.5,
                    color: 'var(--text-muted)',
                  }}
                >
                  Indisponível
                </div>
              </td>
            );
          }

          const availSegs = segStatuses.filter((x) => x.st !== 'unavailable');
          const allPreferNot = availSegs.every((x) => x.st === 'prefer_not');
          const partialLabel =
            checkSegs.length > 1 && availSegs.length === 1
              ? `Livre (${availSegs[0].seg === 'Fundamental II' ? 'Fund. II' : 'EM'})`
              : allPreferNot
                ? 'Livre (evitar)'
                : 'Livre';

          return (
            <td key={d} className="slot-cell">
              <div className="empty-slot" style={{ height: 54, cursor: 'default', opacity: 0.65 }}>
                {partialLabel}
              </div>
            </td>
          );
        })}
      </tr>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="toolbar-row">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 15 }}>{teacher.name}</strong>
          <span className="pill pill-neutral tabular">{totalLessons} aulas/sem</span>
          <span className={`pill ${gapsCount === 0 ? 'pill-success' : 'pill-warning'}`}>
            {gapsCount === 0 ? (
              <>
                <CheckCircle2 size={13} /> Zero janelas
              </>
            ) : (
              `${gapsCount} janela(s)`
            )}
          </span>
        </div>
        <button type="button" className="btn btn-sm" onClick={onEditAvailability}>
          Editar disponibilidade →
        </button>
      </div>

      <div className="table-scroll">
        <table className="schedule-table">
          <thead>
            <tr>
              <th className="time-col">Horário</th>
              {data.school.days.map((d) => (
                <th key={d}>{d}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: morningMax }, (_, p) => (
              <Fragment key={`tm_${p}`}>
                {showFund && fundBreak.breakAfterPeriod > 0 && p === fundBreak.breakAfterPeriod && (
                  <tr className="break-row">
                    <td colSpan={numDays + 1}>
                      Intervalo Fund. II ({fundBreak.breakStart}–{fundBreak.breakEnd})
                      {showEM && emBreak.breakAfterPeriod !== fundBreak.breakAfterPeriod
                        ? ` • EM segue na ${p + 1}ª aula (${emBreak.periods[p]?.start}–${emBreak.periods[p]?.end})`
                        : ''}
                    </td>
                  </tr>
                )}
                {showEM &&
                  emBreak.breakAfterPeriod > 0 &&
                  p === emBreak.breakAfterPeriod &&
                  (!showFund || emBreak.breakAfterPeriod !== fundBreak.breakAfterPeriod) && (
                    <tr className="break-row">
                      <td colSpan={numDays + 1}>
                        Intervalo Ensino Médio ({emBreak.breakStart}–{emBreak.breakEnd} • {emBreak.breakDurationMinutes} min)
                      </td>
                    </tr>
                  )}
                {renderTeacherRow(p)}
              </Fragment>
            ))}

            {afternoonMax > 0 && (
              <>
                <tr className="break-row">
                  <td colSpan={numDays + 1} style={{ background: 'var(--brand-soft)', color: 'var(--brand)' }}>
                    Período da Tarde — Contraturno
                  </td>
                </tr>
                {Array.from({ length: afternoonMax }, (_, aIdx) => (
                  <Fragment key={`ta_${aIdx}`}>{renderTeacherRow(morningMax + aIdx)}</Fragment>
                ))}
              </>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

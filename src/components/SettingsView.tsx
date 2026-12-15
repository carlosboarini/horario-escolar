import { useRef, useState } from 'react';
import {
  Check,
  Cloud,
  CloudDownload,
  CloudUpload,
  ExternalLink,
  FileJson,
  Loader2,
  Lock,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import { getSegmentSchedule } from '../engine/solver';
import type { SchoolConfig, SegmentType, SolverWeights, TimetableData } from '../types/timetable';
import { formatSyncTimestamp, type GitHubSyncConfig } from '../utils/githubSync';
import type { GitHubSyncState } from './GitHubSyncModal';

interface SettingsViewProps {
  data: TimetableData;
  githubConfig: GitHubSyncConfig;
  githubSyncState: GitHubSyncState;
  onOpenGitHubSync: () => void;
  onSaveGitHubNow: () => Promise<boolean>;
  onLoadGitHubNow: () => Promise<boolean>;
  onToggleGitHubAutoSync: (enabled: boolean) => void;
  onUpdateSchool: (updater: (sc: SchoolConfig) => SchoolConfig) => void;
  onRestoreSample: () => void;
  onStartBlank: () => void;
  onExportJSON: () => void;
  onImportJSON: (file: File) => void;
}

function addMinutesToTime(hhmm: string, mins: number): string {
  const parts = hhmm.split(':').map(Number);
  if (parts.length !== 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) return hhmm;
  const total = (parts[0] * 60 + parts[1] + mins + 1440) % 1440;
  const h = String(Math.floor(total / 60)).padStart(2, '0');
  const m = String(total % 60).padStart(2, '0');
  return `${h}:${m}`;
}

export function SettingsView({
  data,
  githubConfig,
  githubSyncState,
  onOpenGitHubSync,
  onSaveGitHubNow,
  onLoadGitHubNow,
  onToggleGitHubAutoSync,
  onUpdateSchool,
  onRestoreSample,
  onStartBlank,
  onExportJSON,
  onImportJSON,
}: SettingsViewProps) {
  const [activeSeg, setActiveSeg] = useState<SegmentType>('Fundamental II');
  const fileRef = useRef<HTMLInputElement>(null);
  const sc = data.school;
  const w = sc.weights;
  const segCfg = getSegmentSchedule(sc, activeSeg);
  const isGitHubConnected = Boolean(githubConfig.token.trim());
  const isGitHubBusy = githubSyncState.status === 'syncing';
  const lastGitHubTime = formatSyncTimestamp(githubConfig.lastSyncedAt);

  const updateWeight = (key: keyof SolverWeights, value: number) => {
    onUpdateSchool((s) => ({ ...s, weights: { ...s.weights, [key]: value } }));
  };

  const updateSegment = (
    seg: SegmentType,
    updater: (cfg: SchoolConfig['segmentSchedules'][SegmentType]) => SchoolConfig['segmentSchedules'][SegmentType],
  ) => {
    onUpdateSchool((s) => {
      const current = getSegmentSchedule(s, seg);
      const updated = updater(current);
      return {
        ...s,
        periods: seg === 'Ensino Médio' ? updated.periods : s.periods,
        breakAfterPeriod: seg === 'Ensino Médio' ? updated.breakAfterPeriod : s.breakAfterPeriod,
        segmentSchedules: {
          ...s.segmentSchedules,
          [seg]: updated,
        },
      };
    });
  };

  const weightSliders: { key: keyof SolverWeights; label: string; min: number; max: number; step: number }[] = [
    { key: 'teacherGap', label: 'Evitar janelas para professores', min: 20, max: 250, step: 10 },
    { key: 'doubleLesson', label: 'Agrupar aulas geminadas (duplas seguidas)', min: 10, max: 120, step: 5 },
    { key: 'preferNot', label: 'Respeitar horários marcados como "Evitar"', min: 5, max: 100, step: 5 },
    { key: 'classHole', label: 'Evitar horários vagos no meio do turno da turma', min: 20, max: 180, step: 10 },
  ];

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
        gap: 18,
        alignItems: 'start',
      }}
    >
      {/* School Structure, Staggered Breaks & Period Times */}
      <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <strong style={{ fontSize: 15 }}>Estrutura da Escola, Intervalos e Horários</strong>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <label className="field-label" style={{ gridColumn: '1 / -1' }}>
            Nome da Escola
            <input
              type="text"
              className="input"
              value={sc.name}
              onChange={(e) => onUpdateSchool((s) => ({ ...s, name: e.target.value }))}
            />
          </label>

          <label className="field-label">
            Tempos da Manhã (máx./dia)
            <select
              className="select"
              value={sc.maxPeriods}
              onChange={(e) => {
                const n = Number(e.target.value);
                onUpdateSchool((s) => ({ ...s, maxPeriods: n }));
              }}
            >
              {[5, 6, 7, 8].map((n) => (
                <option key={n} value={n}>
                  {n} tempos (Manhã)
                </option>
              ))}
            </select>
          </label>

          <label className="field-label">
            Tempos da Tarde (contraturno)
            <select
              className="select"
              value={sc.afternoonMaxPeriods}
              onChange={(e) => {
                const n = Number(e.target.value);
                onUpdateSchool((s) => ({ ...s, afternoonMaxPeriods: n }));
              }}
            >
              {[0, 1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>
                  {n === 0 ? 'Sem aulas à tarde' : `${n} aula(s) à tarde`}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Segment switcher for Breaks & Morning Times */}
        <div
          style={{
            background: 'var(--bg-subtle)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 10,
            padding: '12px',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div className="toolbar-row">
            <span style={{ fontSize: 12.5, fontWeight: 600 }}>Intervalo e Horários por Segmento</span>
            <div className="segmented">
              {(['Fundamental II', 'Ensino Médio'] as SegmentType[]).map((seg) => (
                <button
                  key={seg}
                  type="button"
                  className={`segmented-btn ${activeSeg === seg ? 'active' : ''}`}
                  style={{ padding: '4px 10px', fontSize: 12 }}
                  onClick={() => setActiveSeg(seg)}
                >
                  {seg}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
            <label className="field-label">
              Intervalo após
              <select
                className="select"
                value={segCfg.breakAfterPeriod}
                onChange={(e) =>
                  updateSegment(activeSeg, (cfg) => ({
                    ...cfg,
                    breakAfterPeriod: Number(e.target.value) || 0,
                  }))
                }
              >
                <option value={0}>Sem intervalo</option>
                {Array.from({ length: sc.maxPeriods - 1 }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    Após {n}ª aula
                  </option>
                ))}
              </select>
            </label>

            <label className="field-label">
              Início do intervalo
              <input
                type="time"
                className="input mono"
                value={segCfg.breakStart}
                onChange={(e) => {
                  const start = e.target.value;
                  updateSegment(activeSeg, (cfg) => ({
                    ...cfg,
                    breakStart: start,
                    breakEnd: addMinutesToTime(start, cfg.breakDurationMinutes || 30),
                  }));
                }}
              />
            </label>

            <label className="field-label">
              Duração (min)
              <input
                type="number"
                className="input mono"
                min={10}
                max={60}
                step={5}
                value={segCfg.breakDurationMinutes}
                onChange={(e) => {
                  const dur = Math.max(5, Number(e.target.value) || 30);
                  updateSegment(activeSeg, (cfg) => ({
                    ...cfg,
                    breakDurationMinutes: dur,
                    breakEnd: addMinutesToTime(cfg.breakStart, dur),
                  }));
                }}
              />
            </label>
          </div>

          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Intervalo do <strong>{activeSeg}</strong>: <span className="mono">{segCfg.breakStart}–{segCfg.breakEnd}</span> ({segCfg.breakDurationMinutes} min)
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 12, fontWeight: 600 }}>Horários das aulas da manhã ({activeSeg})</div>
            {Array.from({ length: sc.maxPeriods }, (_, idx) => {
              const p = segCfg.periods[idx] ?? { index: idx, label: `${idx + 1}ª Aula`, start: '', end: '' };
              return (
                <div
                  key={idx}
                  style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}
                >
                  <input
                    type="text"
                    className="input"
                    value={p.label}
                    onChange={(e) =>
                      updateSegment(activeSeg, (cfg) => ({
                        ...cfg,
                        periods: cfg.periods.map((item, i) =>
                          i === idx ? { ...item, label: e.target.value } : item,
                        ),
                      }))
                    }
                  />
                  <input
                    type="time"
                    className="input mono"
                    value={p.start}
                    onChange={(e) =>
                      updateSegment(activeSeg, (cfg) => ({
                        ...cfg,
                        periods: cfg.periods.map((item, i) =>
                          i === idx ? { ...item, start: e.target.value } : item,
                        ),
                      }))
                    }
                  />
                  <input
                    type="time"
                    className="input mono"
                    value={p.end}
                    onChange={(e) =>
                      updateSegment(activeSeg, (cfg) => ({
                        ...cfg,
                        periods: cfg.periods.map((item, i) =>
                          i === idx ? { ...item, end: e.target.value } : item,
                        ),
                      }))
                    }
                  />
                </div>
              );
            })}
          </div>
        </div>

        {/* Afternoon period times */}
        {sc.afternoonMaxPeriods > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600 }}>Horários do Período da Tarde</div>
            {Array.from({ length: sc.afternoonMaxPeriods }, (_, idx) => {
              const p = sc.afternoonPeriods[idx] ?? {
                index: sc.maxPeriods + idx,
                label: `${idx + 1}ª Tarde`,
                start: '',
                end: '',
              };
              return (
                <div
                  key={idx}
                  style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}
                >
                  <input
                    type="text"
                    className="input"
                    value={p.label}
                    onChange={(e) =>
                      onUpdateSchool((s) => ({
                        ...s,
                        afternoonPeriods: s.afternoonPeriods.map((item, i) =>
                          i === idx ? { ...item, label: e.target.value } : item,
                        ),
                      }))
                    }
                  />
                  <input
                    type="time"
                    className="input mono"
                    value={p.start}
                    onChange={(e) =>
                      onUpdateSchool((s) => ({
                        ...s,
                        afternoonPeriods: s.afternoonPeriods.map((item, i) =>
                          i === idx ? { ...item, start: e.target.value } : item,
                        ),
                      }))
                    }
                  />
                  <input
                    type="time"
                    className="input mono"
                    value={p.end}
                    onChange={(e) =>
                      onUpdateSchool((s) => ({
                        ...s,
                        afternoonPeriods: s.afternoonPeriods.map((item, i) =>
                          i === idx ? { ...item, end: e.target.value } : item,
                        ),
                      }))
                    }
                  />
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Solver Weights & Data Management */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 15 }}>
          <strong style={{ fontSize: 15 }}>Regras Pedagógicas &amp; Prioridades do Gerador</strong>

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              padding: '10px 12px',
              borderRadius: 10,
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border-subtle)',
              fontSize: 13,
              cursor: 'pointer',
            }}
          >
            <span>Permitir aula geminada atravessando o intervalo</span>
            <input
              type="checkbox"
              checked={sc.allowDoubleAcrossBreak}
              onChange={(e) =>
                onUpdateSchool((s) => ({ ...s, allowDoubleAcrossBreak: e.target.checked }))
              }
              style={{ accentColor: 'var(--brand)', width: 16, height: 16, cursor: 'pointer' }}
            />
          </label>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
            {weightSliders.map((item) => (
              <label key={item.key} style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12.5 }}>
                <div className="toolbar-row">
                  <span>{item.label}</span>
                  <span className="mono" style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                    Peso {w[item.key]}
                  </span>
                </div>
                <input
                  type="range"
                  min={item.min}
                  max={item.max}
                  step={item.step}
                  value={w[item.key]}
                  onChange={(e) => updateWeight(item.key, Number(e.target.value))}
                  style={{ width: '100%', accentColor: 'var(--brand)' }}
                />
              </label>
            ))}
          </div>
        </section>

        <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 15, display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              <Cloud size={16} /> Nuvem Privada (GitHub Gist)
            </strong>
            {isGitHubConnected ? (
              <span className="pill pill-success" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Check size={12} /> Conectado{githubConfig.username ? ` (@${githubConfig.username})` : ''}
              </span>
            ) : (
              <span className="pill pill-neutral" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Lock size={11} /> Não conectado
              </span>
            )}
          </div>

          <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-secondary)' }}>
            Salve os professores, disponibilidades, turmas e grade atual em um <strong>Gist privado</strong> na
            sua conta do GitHub. Assim seus dados ficam protegidos na nuvem e podem ser abertos em qualquer
            computador.
          </p>

          {isGitHubConnected ? (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', fontSize: 12, color: 'var(--text-muted)' }}>
                <span>
                  {lastGitHubTime
                    ? `Último salvamento na nuvem: ${lastGitHubTime}`
                    : 'Conectado — clique abaixo para salvar agora.'}
                </span>
                {githubConfig.gistUrl && (
                  <a
                    href={githubConfig.gistUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      color: 'var(--brand)',
                      textDecoration: 'none',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      fontWeight: 500,
                    }}
                  >
                    <ExternalLink size={12} /> Ver Gist privado
                  </a>
                )}
              </div>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: '9px 12px',
                  borderRadius: 10,
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border-subtle)',
                  fontSize: 12.5,
                  cursor: 'pointer',
                }}
              >
                <span>Salvar automaticamente no GitHub após editar</span>
                <input
                  type="checkbox"
                  checked={githubConfig.autoSync}
                  onChange={(e) => onToggleGitHubAutoSync(e.target.checked)}
                  style={{ accentColor: 'var(--brand)', width: 16, height: 16, cursor: 'pointer' }}
                />
              </label>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={isGitHubBusy}
                  onClick={() => void onSaveGitHubNow()}
                >
                  {isGitHubBusy ? <Loader2 size={14} className="spin" /> : <CloudUpload size={14} />}
                  <span>Salvar no GitHub agora</span>
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={isGitHubBusy}
                  onClick={() => void onLoadGitHubNow()}
                >
                  <CloudDownload size={14} /> Carregar do GitHub
                </button>
                <button type="button" className="btn btn-sm" onClick={onOpenGitHubSync}>
                  Gerenciar conexão
                </button>
              </div>
            </>
          ) : (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-primary btn-sm" onClick={onOpenGitHubSync}>
                <CloudUpload size={14} /> Conectar e Salvar no GitHub
              </button>
            </div>
          )}
        </section>

        <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <strong style={{ fontSize: 15 }}>Dados Salvos, Backup &amp; Reinicialização</strong>
          <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-secondary)' }}>
            Todas as alterações são gravadas automaticamente no navegador atual (com cópia de segurança local).
            Para não perder seu trabalho ao trocar de computador/navegador ou limpar o cache, salve um arquivo de
            backup <strong>(.json)</strong>.
          </p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary btn-sm" onClick={onExportJSON}>
              <FileJson size={14} /> Salvar Backup (.json)
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => fileRef.current?.click()}
            >
              <Upload size={14} /> Carregar Backup (.json)
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              style={{ display: 'none' }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onImportJSON(file);
                e.target.value = '';
              }}
            />
          </div>
          <div
            style={{
              display: 'flex',
              gap: 8,
              flexWrap: 'wrap',
              paddingTop: 8,
              borderTop: '1px solid var(--border-subtle)',
            }}
          >
            <button type="button" className="btn btn-sm" onClick={onRestoreSample}>
              <RotateCcw size={14} /> Restaurar Escola Exemplo
            </button>
            <button type="button" className="btn btn-sm btn-danger-ghost" onClick={onStartBlank}>
              <Trash2 size={14} /> Começar do Zero
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

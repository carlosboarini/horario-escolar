import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ClassesView } from './components/ClassesView';
import { GitHubSyncModal, type GitHubSyncState } from './components/GitHubSyncModal';
import { PrintSheet } from './components/PrintSheet';
import { ScheduleView } from './components/ScheduleView';
import { SettingsView } from './components/SettingsView';
import { Sidebar } from './components/Sidebar';
import { SubjectsView } from './components/SubjectsView';
import { TeachersView } from './components/TeachersView';
import { Topbar } from './components/Topbar';
import {
  SUBJECT_COLORS,
  apply9AnoRedacaoRule,
  apply9AnoSharesEmBreakRule,
  applyEm3TuesdayAfternoonRule,
  createBlankSchoolData,
  createDefaultAfternoonPeriods,
  createDefaultMorningPeriodsEM,
  createDefaultMorningPeriodsFund,
  createSampleSchoolData,
  makeAvailability,
} from './engine/sampleData';
import {
  checkManualSwap,
  cloneSchedule,
  doSegmentPeriodTimesDiffer,
  evaluateSchedule,
  generateTimetable,
  getTotalPeriods,
  isClassSlotActive,
  validateInputs,
} from './engine/solver';
import type {
  ActiveTab,
  GenerationOptions,
  GenerationResult,
  GradeViewMode,
  PrintMode,
  SchoolClass,
  SchoolConfig,
  SolverBottleneck,
  SolverProgress,
  Subject,
  Teacher,
  TimetableData,
  TimetableGrid,
} from './types/timetable';
import type { SolverWorkerRequest, SolverWorkerResponse } from './engine/solver.worker';
import { exportBackupJSON, exportClassesCSV, exportTeachersCSV } from './utils/exportUtils';
import {
  CLOUD_PAYLOAD_VERSION,
  GitHubConflictError,
  clearGitHubSyncConfig,
  formatSyncTimestamp,
  loadDataFromGitHubGist,
  loadGitHubSyncConfig,
  saveDataToGitHubGist,
  saveGitHubSyncConfig,
  verifyGitHubToken,
  type GitHubSyncConfig,
} from './utils/githubSync';

type CloudLoadResult = Awaited<ReturnType<typeof loadDataFromGitHubGist>>;

const STORAGE_KEY = 'horario_escolar_react_v3';
const BACKUP_STORAGE_KEY = 'horario_escolar_react_v3_backup';
const EM3_TUE_MIG_KEY = 'horario_escolar_mig_em3_tue_v1';
const MIG_9ANO_RED_KEY = 'horario_escolar_mig_9ano_red_v1';
const MIG_EM3_GEO_9ANO_EM_KEY = 'horario_escolar_mig_em3_geo_9ano_em_v1';
const THEME_KEY = 'horario_escolar_theme';

function formatSaveTime(date = new Date()): string {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

function persistTimetableToStorage(payload: TimetableData): boolean {
  try {
    const serialized = JSON.stringify(payload);
    localStorage.setItem(STORAGE_KEY, serialized);
    try {
      localStorage.setItem(BACKUP_STORAGE_KEY, serialized);
    } catch {
      // secondary mirror is best-effort
    }
    return true;
  } catch {
    return false;
  }
}

function isUntouchedOldDefaultSample(parsed: TimetableData): boolean {
  const oldIds = 'c_6a,c_7a,c_8a,c_9a,c_1em,c_2em,c_3em';
  if (parsed.school?.name !== 'Colégio Horizonte') return false;
  if (parsed.classes.map((c) => c.id).join(',') !== oldIds) return false;
  if (parsed.teachers.length !== 13) return false;
  return (
    parsed.teachers[0]?.name === 'Prof. Carlos Mendes' &&
    parsed.teachers[1]?.name === 'Profa. Ana Paula Silva' &&
    parsed.teachers[2]?.name === 'Profa. Beatriz Oliveira'
  );
}

function normalizeData(raw: TimetableData): TimetableData {
  const numDays = raw.school.days.length;
  const morningMax = raw.school.maxPeriods || 7;
  const afternoonMax = raw.school.afternoonMaxPeriods ?? 2;
  const totalPeriods = morningMax + afternoonMax;

  const defaultFundP = createDefaultMorningPeriodsFund();
  const defaultEmP = createDefaultMorningPeriodsEM();
  const defaultAftP = createDefaultAfternoonPeriods();

  const afternoonPeriods = Array.from({ length: afternoonMax }, (_, i) => {
    const existing = raw.school.afternoonPeriods?.[i];
    if (existing) return { ...existing, index: morningMax + i, shift: 'afternoon' as const };
    const def = defaultAftP[i];
    return def
      ? { ...def, index: morningMax + i }
      : { index: morningMax + i, label: `${i + 1}ª Tarde`, start: '', end: '', shift: 'afternoon' as const };
  });

  const fundSeg = raw.school.segmentSchedules?.['Fundamental II'];
  const emSeg = raw.school.segmentSchedules?.['Ensino Médio'];

  const school: SchoolConfig = {
    ...raw.school,
    maxPeriods: morningMax,
    afternoonMaxPeriods: afternoonMax,
    afternoonPeriods,
    segmentSchedules: {
      'Fundamental II': {
        breakAfterPeriod: fundSeg?.breakAfterPeriod ?? 2,
        breakStart: fundSeg?.breakStart ?? '09:00',
        breakEnd: fundSeg?.breakEnd ?? '09:30',
        breakDurationMinutes: fundSeg?.breakDurationMinutes ?? 30,
        periods: Array.from({ length: morningMax }, (_, i) =>
          fundSeg?.periods?.[i] ?? defaultFundP[i] ?? { index: i, label: `${i + 1}ª Aula`, start: '', end: '', shift: 'morning' as const },
        ),
      },
      'Ensino Médio': {
        breakAfterPeriod: emSeg?.breakAfterPeriod ?? 3,
        breakStart: emSeg?.breakStart ?? '09:50',
        breakEnd: emSeg?.breakEnd ?? '10:20',
        breakDurationMinutes: emSeg?.breakDurationMinutes ?? 30,
        periods: Array.from({ length: morningMax }, (_, i) =>
          emSeg?.periods?.[i] ?? raw.school.periods?.[i] ?? defaultEmP[i] ?? { index: i, label: `${i + 1}ª Aula`, start: '', end: '', shift: 'morning' as const },
        ),
      },
    },
  };

  const teachers = raw.teachers.map((t) => {
    const avail = Array.from({ length: numDays }, (_, d) =>
      Array.from({ length: totalPeriods }, (_, p) => t.availability?.[d]?.[p] ?? 'available'),
    );
    let segmentAvailability: Teacher['segmentAvailability'];
    if (t.segmentAvailability) {
      segmentAvailability = {};
      for (const seg of ['Fundamental II', 'Ensino Médio'] as const) {
        const rawSeg = t.segmentAvailability[seg];
        if (rawSeg) {
          segmentAvailability[seg] = Array.from({ length: numDays }, (_, d) =>
            Array.from({ length: totalPeriods }, (_, p) =>
              doSegmentPeriodTimesDiffer(school, p) ? (rawSeg[d]?.[p] ?? avail[d][p]) : avail[d][p],
            ),
          );
        }
      }
    }
    return { ...t, availability: avail, ...(segmentAvailability ? { segmentAvailability } : {}) };
  });

  const classes = raw.classes.map((c) => {
    const baseP = Math.min(c.periodsPerDay || morningMax, morningMax);
    const dailyPeriods = Array.from({ length: numDays }, (_, d) => {
      const val = Array.isArray(c.dailyPeriods) && c.dailyPeriods[d] !== undefined
        ? Number(c.dailyPeriods[d])
        : baseP;
      return Math.max(0, Math.min(val || 0, morningMax));
    });
    const clsAfternoon = Array.from({ length: numDays }, (_, d) => {
      const val = Array.isArray(c.afternoonPeriods) && c.afternoonPeriods[d] !== undefined
        ? Number(c.afternoonPeriods[d])
        : 0;
      return Math.max(0, Math.min(val || 0, afternoonMax));
    });
    return {
      ...c,
      periodsPerDay: baseP,
      dailyPeriods,
      afternoonPeriods: clsAfternoon,
    };
  });

  const schedule: TimetableGrid = {};
  for (const cls of classes) {
    schedule[cls.id] = Array.from({ length: numDays }, (_, d) =>
      Array.from({ length: totalPeriods }, (_, p) => {
        if (!isClassSlotActive(cls, d, p, morningMax, afternoonMax)) return null;
        return raw.schedule?.[cls.id]?.[d]?.[p] ?? null;
      }),
    );
  }

  return { ...raw, school, teachers, classes, schedule };
}

function tryReadStoredKey(key: string): TimetableData | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TimetableData;
    if (parsed && parsed.school && Array.isArray(parsed.classes) && Array.isArray(parsed.teachers)) {
      return parsed;
    }
  } catch {
    // ignore corrupt entry
  }
  return null;
}

function loadInitialData(): TimetableData {
  const parsed = tryReadStoredKey(STORAGE_KEY) ?? tryReadStoredKey(BACKUP_STORAGE_KEY);
  if (parsed) {
    if (isUntouchedOldDefaultSample(parsed)) {
      try {
        localStorage.setItem(EM3_TUE_MIG_KEY, '1');
        localStorage.setItem(MIG_9ANO_RED_KEY, '1');
        localStorage.setItem(MIG_EM3_GEO_9ANO_EM_KEY, '1');
      } catch {
        // ignore
      }
      return createSampleSchoolData();
    }
    let normalized = normalizeData(parsed);
    try {
      if (localStorage.getItem(EM3_TUE_MIG_KEY) !== '1') {
        const migrated = normalizeData(applyEm3TuesdayAfternoonRule(normalized));
        const val = validateInputs(migrated);
        if (val.errors.length === 0) {
          const gen = generateTimetable(migrated, {
            keepLocked: true,
            untilZeroUnplaced: true,
            untilZeroGaps: true,
            maxTimeMs: 4000,
            seed: 2026,
          });
          normalized = { ...migrated, schedule: gen.schedule, unplaced: gen.unplaced };
        } else {
          normalized = migrated;
        }
        localStorage.setItem(EM3_TUE_MIG_KEY, '1');
      }
    } catch {
      // Never discard user data if optional migration fails
    }
    try {
      if (localStorage.getItem(MIG_9ANO_RED_KEY) !== '1') {
        const migrated = normalizeData(apply9AnoRedacaoRule(normalized));
        const val = validateInputs(migrated);
        if (val.errors.length === 0) {
          const gen = generateTimetable(migrated, {
            keepLocked: true,
            untilZeroUnplaced: true,
            untilZeroGaps: true,
            maxTimeMs: 4000,
            seed: 2026,
          });
          normalized = { ...migrated, schedule: gen.schedule, unplaced: gen.unplaced };
        } else {
          normalized = migrated;
        }
        localStorage.setItem(MIG_9ANO_RED_KEY, '1');
      }
    } catch {
      // Never discard user data if optional migration fails
    }
    try {
      if (localStorage.getItem(MIG_EM3_GEO_9ANO_EM_KEY) !== '1') {
        // 9º Ano segue o intervalo do Ensino Médio e a tarde da 3ª Série passa a ser de Geografia.
        // Não altera turmas, professores nem disponibilidades já registradas.
        const migrated = normalizeData(
          apply9AnoSharesEmBreakRule(applyEm3TuesdayAfternoonRule(normalized)),
        );
        const val = validateInputs(migrated);
        if (val.errors.length === 0) {
          const gen = generateTimetable(migrated, {
            keepLocked: true,
            untilZeroUnplaced: true,
            untilZeroGaps: true,
            maxTimeMs: 4000,
            seed: 2026,
          });
          normalized = { ...migrated, schedule: gen.schedule, unplaced: gen.unplaced };
        } else {
          normalized = migrated;
        }
        localStorage.setItem(MIG_EM3_GEO_9ANO_EM_KEY, '1');
      }
    } catch {
      // Never discard user data if optional migration fails
    }
    return normalized;
  }
  try {
    localStorage.setItem(EM3_TUE_MIG_KEY, '1');
    localStorage.setItem(MIG_9ANO_RED_KEY, '1');
    localStorage.setItem(MIG_EM3_GEO_9ANO_EM_KEY, '1');
  } catch {
    // ignore
  }
  return createSampleSchoolData();
}

/** Dados salvos na nuvem por versões antigas recebem as regras atuais (9º Ano/EM e Geografia à tarde). */
function migrateCloudData(raw: TimetableData, version: number): TimetableData {
  const normalized = normalizeData(raw);
  if (version >= CLOUD_PAYLOAD_VERSION) return normalized;
  try {
    const migrated = normalizeData(
      apply9AnoSharesEmBreakRule(applyEm3TuesdayAfternoonRule(normalized)),
    );
    if (validateInputs(migrated).errors.length > 0) return migrated;
    const gen = generateTimetable(migrated, {
      keepLocked: true,
      untilZeroUnplaced: true,
      untilZeroGaps: true,
      maxTimeMs: 4000,
      seed: 2026,
    });
    return { ...migrated, schedule: gen.schedule, unplaced: gen.unplaced };
  } catch {
    return normalized;
  }
}

export default function App() {
  const [data, setData] = useState<TimetableData>(loadInitialData);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      return saved === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [saveStatus, setSaveStatus] = useState<{ ok: boolean; time: string }>(() => ({
    ok: true,
    time: formatSaveTime(),
  }));

  const [activeTab, setActiveTab] = useState<ActiveTab>('grade');
  const [gradeMode, setGradeMode] = useState<GradeViewMode>('class');
  const [selectedClassId, setSelectedClassId] = useState<string>(() => data.classes[0]?.id ?? '');
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>(() => data.teachers[0]?.id ?? '');
  const [selectedMasterDay, setSelectedMasterDay] = useState<number>(0);
  const [keepLocked, setKeepLocked] = useState<boolean>(true);
  const [untilZeroUnplaced, setUntilZeroUnplaced] = useState<boolean>(true);
  const [untilZeroGaps, setUntilZeroGaps] = useState<boolean>(true);
  const [maxSearchSeconds, setMaxSearchSeconds] = useState<number>(30);
  const [solverProgress, setSolverProgress] = useState<SolverProgress | null>(null);
  const [lastBottlenecks, setLastBottlenecks] = useState<SolverBottleneck[]>([]);
  const [lastAttempts, setLastAttempts] = useState<number | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [undoStack, setUndoStack] = useState<TimetableGrid[]>([]);
  const [lastGenMs, setLastGenMs] = useState<number | null>(null);
  const [printMode, setPrintMode] = useState<PrintMode>('current');
  const [githubConfig, setGithubConfig] = useState<GitHubSyncConfig>(loadGitHubSyncConfig);
  const [githubSyncState, setGithubSyncState] = useState<GitHubSyncState>(() => ({
    status: loadGitHubSyncConfig().lastSyncedAt ? 'synced' : 'idle',
    dirty: loadGitHubSyncConfig().localDirty === true,
  }));
  const [githubModalOpen, setGithubModalOpen] = useState<boolean>(false);
  const [toast, setToast] = useState<{ msg: string; tone: 'info' | 'success' | 'warning' | 'danger' } | null>(null);
  const toastTimer = useRef<number | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const runIdRef = useRef<number>(0);
  const latestDataRef = useRef<TimetableData>(data);
  const githubConfigRef = useRef<GitHubSyncConfig>(githubConfig);
  const didMountRef = useRef<boolean>(false);
  const skipNextCloudSyncRef = useRef<boolean>(false);
  const conflictNotifiedRef = useRef<boolean>(false);
  const savingRef = useRef<boolean>(false);
  const pullingRef = useRef<boolean>(false);
  const lastPullRef = useRef<number>(0);

  const isGenerating = solverProgress !== null;

  const showToast = useCallback(
    (msg: string, tone: 'info' | 'success' | 'warning' | 'danger' = 'info') => {
      setToast({ msg, tone });
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
      toastTimer.current = window.setTimeout(() => setToast(null), 4800);
    },
    [],
  );

  useEffect(() => {
    githubConfigRef.current = githubConfig;
  }, [githubConfig]);

  const patchGithubConfig = useCallback((patch: Partial<GitHubSyncConfig>) => {
    const next = { ...githubConfigRef.current, ...patch };
    saveGitHubSyncConfig(next);
    githubConfigRef.current = next;
    setGithubConfig(next);
  }, []);

  const applyCloudData = useCallback(
    (loaded: CloudLoadResult, base: GitHubSyncConfig) => {
      const nextData = migrateCloudData(loaded.data, loaded.version);
      skipNextCloudSyncRef.current = true;
      setData(nextData);
      setSelectedClassId(nextData.classes[0]?.id ?? '');
      setSelectedTeacherId(nextData.teachers[0]?.id ?? '');
      setUndoStack([]);
      const needsPush = loaded.version < CLOUD_PAYLOAD_VERSION;
      const nextCfg: GitHubSyncConfig = {
        ...base,
        gistId: loaded.gistId,
        gistUrl: loaded.gistUrl,
        lastSyncedAt: loaded.savedAt,
        lastRemoteUpdatedAt: loaded.remoteUpdatedAt,
        localDirty: needsPush,
      };
      saveGitHubSyncConfig(nextCfg);
      githubConfigRef.current = nextCfg;
      setGithubConfig(nextCfg);
      setGithubSyncState({ status: 'synced', dirty: needsPush });
    },
    [],
  );

  const loadFromCloud = useCallback(
    async (token: string, gistId: string, autoSync: boolean, askConfirm: boolean): Promise<boolean> => {
      setGithubSyncState({ status: 'syncing', dirty: false });
      try {
        const { username } = await verifyGitHubToken(token);
        const base: GitHubSyncConfig = {
          ...githubConfigRef.current,
          token: token.trim(),
          gistId: gistId.trim(),
          autoSync,
          username,
        };
        const loaded = await loadDataFromGitHubGist(base);
        const savedLabel = formatSyncTimestamp(loaded.savedAt);
        if (askConfirm) {
          const confirmMsg = `Encontrado backup na nuvem de "${loaded.data.school.name || 'Minha Escola'}"${
            savedLabel ? ` (salvo em ${savedLabel})` : ''
          } com ${loaded.data.teachers.length} professores e ${loaded.data.classes.length} turmas.\n\nDeseja substituir os dados atuais deste navegador por esta versão da nuvem?`;
          if (!window.confirm(confirmMsg)) {
            setGithubSyncState({
              status: githubConfigRef.current.lastSyncedAt ? 'synced' : 'idle',
              dirty: githubConfigRef.current.localDirty === true,
            });
            return false;
          }
        }
        applyCloudData(loaded, base);
        conflictNotifiedRef.current = false;
        showToast('Dados carregados da nuvem (GitHub Gist privado) com sucesso!', 'success');
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao carregar dados do GitHub.';
        setGithubSyncState({ status: 'error', dirty: githubConfigRef.current.localDirty === true, errorMessage: msg });
        showToast(msg, 'danger');
        return false;
      }
    },
    [applyCloudData, showToast],
  );

  const performGitHubSaveRef = useRef<
    (cfg: GitHubSyncConfig, payload: TimetableData, silent?: boolean, force?: boolean) => Promise<boolean>
  >(async () => false);

  const performGitHubSave = useCallback(
    async (
      cfg: GitHubSyncConfig,
      payload: TimetableData,
      silent = false,
      force = false,
    ): Promise<boolean> => {
      savingRef.current = true;
      setGithubSyncState({ status: 'syncing', dirty: true });
      try {
        const result = await saveDataToGitHubGist(cfg, payload, { force });
        const nextCfg: GitHubSyncConfig = {
          ...cfg,
          gistId: result.gistId,
          gistUrl: result.gistUrl,
          lastSyncedAt: result.savedAt,
          lastRemoteUpdatedAt: result.remoteUpdatedAt ?? cfg.lastRemoteUpdatedAt,
          localDirty: false,
        };
        saveGitHubSyncConfig(nextCfg);
        githubConfigRef.current = nextCfg;
        setGithubConfig(nextCfg);
        setGithubSyncState({ status: 'synced', dirty: false });
        conflictNotifiedRef.current = false;
        if (!silent) {
          showToast(
            result.created
              ? 'Backup criado na nuvem e dados salvos no GitHub com sucesso!'
              : 'Dados salvos na nuvem (GitHub Gist privado).',
            'success',
          );
        }
        return true;
      } catch (err) {
        if (err instanceof GitHubConflictError) {
          const when = formatSyncTimestamp(err.remoteSavedAt);
          const conflictMsg =
            'A nuvem tem uma versão mais recente que este computador ainda não carregou. Clique em "Salvar no GitHub" para escolher qual manter.';
          if (silent) {
            setGithubSyncState({ status: 'error', dirty: true, errorMessage: conflictMsg });
            if (!conflictNotifiedRef.current) {
              conflictNotifiedRef.current = true;
              showToast(conflictMsg, 'warning');
            }
            return false;
          }
          const loadIt = window.confirm(
            `A nuvem já tem uma versão${when ? ` (salva em ${when})` : ''} que este computador ainda não carregou.\n\nOK = CARREGAR a versão da nuvem neste computador (recomendado: mantém os dados que já estão lá).\nCancelar = ver outras opções.`,
          );
          if (loadIt) {
            savingRef.current = false;
            return loadFromCloud(cfg.token, cfg.gistId, cfg.autoSync, false);
          }
          const overwrite = window.confirm(
            'Substituir a nuvem pelos dados DESTE computador?\n\nA versão anterior continua guardada no histórico (revisões) do Gist no GitHub, mas deixa de ser a versão atual.',
          );
          if (overwrite) {
            savingRef.current = false;
            return performGitHubSaveRef.current(cfg, payload, silent, true);
          }
          setGithubSyncState({ status: 'error', dirty: true, errorMessage: conflictMsg });
          return false;
        }
        const msg = err instanceof Error ? err.message : 'Erro ao salvar no GitHub.';
        setGithubSyncState({ status: 'error', dirty: true, errorMessage: msg });
        showToast(msg, 'danger');
        return false;
      } finally {
        savingRef.current = false;
      }
    },
    [loadFromCloud, showToast],
  );

  useEffect(() => {
    performGitHubSaveRef.current = performGitHubSave;
  }, [performGitHubSave]);

  const handleConnectAndSaveGitHub = useCallback(
    async (token: string, gistId: string, autoSync: boolean): Promise<boolean> => {
      setGithubSyncState({ status: 'syncing', dirty: true });
      try {
        const { username } = await verifyGitHubToken(token);
        const nextCfg: GitHubSyncConfig = {
          token: token.trim(),
          gistId: gistId.trim(),
          autoSync,
          username,
          localDirty: true,
        };
        // Se já existir backup na nuvem, o app pergunta e carrega — nunca sobrescreve sem avisar.
        return await performGitHubSave(nextCfg, latestDataRef.current, false);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Não foi possível validar o token do GitHub.';
        setGithubSyncState({ status: 'error', dirty: true, errorMessage: msg });
        showToast(msg, 'danger');
        return false;
      }
    },
    [performGitHubSave, showToast],
  );

  const handleConnectAndLoadGitHub = useCallback(
    (token: string, gistId: string, autoSync: boolean): Promise<boolean> =>
      loadFromCloud(token, gistId, autoSync, true),
    [loadFromCloud],
  );

  const handleSaveGitHubNow = useCallback(async (): Promise<boolean> => {
    const cfg = githubConfigRef.current;
    if (!cfg.token.trim()) {
      setGithubModalOpen(true);
      return false;
    }
    return performGitHubSave(cfg, latestDataRef.current, false);
  }, [performGitHubSave]);

  const handleLoadGitHubNow = useCallback(async (): Promise<boolean> => {
    const cfg = githubConfigRef.current;
    if (!cfg.token.trim()) {
      setGithubModalOpen(true);
      return false;
    }
    return loadFromCloud(cfg.token, cfg.gistId, cfg.autoSync, true);
  }, [loadFromCloud]);

  const pullFromCloud = useCallback(async () => {
    const cfg0 = githubConfigRef.current;
    if (!cfg0.token.trim() || pullingRef.current || savingRef.current) return;
    pullingRef.current = true;
    lastPullRef.current = Date.now();
    try {
      const loaded = await loadDataFromGitHubGist(cfg0);
      let cfg = githubConfigRef.current;
      const remoteMs = Date.parse(loaded.remoteUpdatedAt ?? loaded.savedAt);
      const knownMs = cfg.lastRemoteUpdatedAt ? Date.parse(cfg.lastRemoteUpdatedAt) : 0;
      let remoteIsNewer: boolean;
      if (knownMs) {
        remoteIsNewer = remoteMs > knownMs + 1000;
      } else if (cfg.lastSyncedAt) {
        // Conexão feita antes desta versão: compara pelo horário gravado no backup
        remoteIsNewer = Date.parse(loaded.savedAt) > Date.parse(cfg.lastSyncedAt) + 1000;
        if (!remoteIsNewer && loaded.remoteUpdatedAt) {
          patchGithubConfig({ lastRemoteUpdatedAt: loaded.remoteUpdatedAt });
          cfg = githubConfigRef.current;
        }
      } else {
        remoteIsNewer = true;
      }

      if (!remoteIsNewer) {
        if (cfg.localDirty && cfg.autoSync) {
          await performGitHubSave(cfg, latestDataRef.current, true);
        }
        return;
      }

      if (cfg.localDirty) {
        const when = formatSyncTimestamp(loaded.savedAt);
        const useCloud = window.confirm(
          `A nuvem tem uma versão mais recente${when ? ` (salva em ${when})` : ''}, mas este computador também tem alterações ainda não enviadas.\n\nOK = usar a versão da NUVEM (descarta as alterações locais não enviadas).\nCancelar = manter os dados deste computador por enquanto.`,
        );
        if (!useCloud) {
          setGithubSyncState({
            status: 'error',
            dirty: true,
            errorMessage:
              'A nuvem tem uma versão mais recente. Clique em "Salvar no GitHub" para escolher qual manter.',
          });
          return;
        }
      }
      applyCloudData(loaded, cfg);
      const when = formatSyncTimestamp(loaded.savedAt);
      showToast(`Dados atualizados com a versão da nuvem${when ? ` (${when})` : ''}.`, 'success');
    } catch {
      // Sem internet ou token expirado: continua com a cópia local sem incomodar
    } finally {
      pullingRef.current = false;
    }
  }, [applyCloudData, patchGithubConfig, performGitHubSave, showToast]);

  const handleToggleGitHubAutoSync = useCallback(
    (enabled: boolean) => {
      setGithubConfig((prev) => {
        const next = { ...prev, autoSync: enabled };
        saveGitHubSyncConfig(next);
        githubConfigRef.current = next;
        return next;
      });
      showToast(
        enabled
          ? 'Salvamento automático no GitHub ativado.'
          : 'Salvamento automático no GitHub desativado (use o botão "Salvar no GitHub" quando quiser enviar).',
        'info',
      );
    },
    [showToast],
  );

  const handleDisconnectGitHub = useCallback(() => {
    clearGitHubSyncConfig();
    const empty: GitHubSyncConfig = { token: '', gistId: '', autoSync: true };
    githubConfigRef.current = empty;
    setGithubConfig(empty);
    setGithubSyncState({ status: 'idle', dirty: false });
    showToast('Navegador desconectado do GitHub. Seu Gist privado continua salvo lá.', 'info');
  }, [showToast]);

  useEffect(() => {
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    latestDataRef.current = data;
    const ok = persistTimetableToStorage(data);
    const time = formatSaveTime();
    const timer = window.setTimeout(() => {
      setSaveStatus({ ok, time });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [data]);

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    if (skipNextCloudSyncRef.current) {
      skipNextCloudSyncRef.current = false;
      return;
    }
    const cfg = githubConfigRef.current;
    if (!cfg.token.trim()) return;

    const dirtyTimer = window.setTimeout(() => {
      patchGithubConfig({ localDirty: true });
      setGithubSyncState((prev) => ({ ...prev, dirty: true }));
    }, 0);

    if (!cfg.autoSync) {
      return () => window.clearTimeout(dirtyTimer);
    }

    const syncTimer = window.setTimeout(() => {
      void performGitHubSave(githubConfigRef.current, latestDataRef.current, true);
    }, 2500);

    return () => {
      window.clearTimeout(dirtyTimer);
      window.clearTimeout(syncTimer);
    };
  }, [data, patchGithubConfig, performGitHubSave]);

  useEffect(() => {
    // Ao abrir o site (e ao voltar para a aba), busca a versão mais recente da nuvem
    const initial = window.setTimeout(() => void pullFromCloud(), 300);
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastPullRef.current > 30000) {
        void pullFromCloud();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      window.clearTimeout(initial);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [pullFromCloud]);

  useEffect(() => {
    const flushNow = () => {
      persistTimetableToStorage(latestDataRef.current);
    };
    const onVisChange = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    window.addEventListener('beforeunload', flushNow);
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      window.removeEventListener('beforeunload', flushNow);
      window.removeEventListener('pagehide', flushNow);
      document.removeEventListener('visibilitychange', onVisChange);
    };
  }, []);

  const validation = useMemo(() => validateInputs(data), [data]);
  const evaluation = useMemo(() => evaluateSchedule(data, data.schedule), [data]);

  const pushUndo = useCallback((current: TimetableData) => {
    const snap = cloneSchedule(
      current.schedule,
      current.classes,
      current.school.days.length,
      getTotalPeriods(current.school),
    );
    setUndoStack((prev) => [...prev.slice(-24), snap]);
  }, []);

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setData((d) => ({ ...d, schedule: last }));
      showToast('Último ajuste manual desfeito.', 'info');
      return prev.slice(0, -1);
    });
  }, [showToast]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && activeTab === 'grade') {
        const tag = (document.activeElement as HTMLElement | null)?.tagName;
        if (tag && ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;
        if (undoStack.length > 0) {
          e.preventDefault();
          handleUndo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, undoStack.length, handleUndo]);

  const applyGenerationResult = useCallback(
    (snapshotData: TimetableData, res: GenerationResult) => {
      pushUndo(snapshotData);
      setData((d) => ({ ...d, schedule: res.schedule, unplaced: res.unplaced }));
      setLastGenMs(res.elapsedMs);
      setLastAttempts(res.attempts ?? null);
      setLastBottlenecks(res.bottlenecks ?? []);
      setSolverProgress(null);
      setActiveTab('grade');
      const ev = res.evaluation;
      const attTxt = res.attempts && res.attempts > 1 ? ` em ${res.attempts} tentativas` : '';
      const timeTxt =
        res.elapsedMs >= 1000 ? `${(res.elapsedMs / 1000).toFixed(1)} s` : `${res.elapsedMs} ms`;
      if (res.unplaced.length === 0 && ev.hardConflicts.length === 0 && ev.totalTeacherGaps === 0) {
        showToast(
          `Grade perfeita (${timeTxt}${attTxt}) — ${ev.totalLessonsPlaced}/${ev.totalLessonsExpected} aulas, 0 janelas, ${ev.satisfiedDoubles}/${ev.desiredDoubles} geminadas.`,
          'success',
        );
      } else if (res.unplaced.length === 0 && ev.hardConflicts.length === 0) {
        showToast(
          `Grade 100% alocada (${timeTxt}${attTxt}) — ${ev.totalTeacherGaps} janela(s) restante(s), ${ev.satisfiedDoubles}/${ev.desiredDoubles} geminadas.`,
          untilZeroGaps ? 'warning' : 'success',
        );
      } else {
        showToast(
          `Melhor grade aplicada (${timeTxt}${attTxt}) — ${res.unplaced.length} aula(s) não alocada(s), ${ev.totalTeacherGaps} janela(s). Veja os gargalos abaixo da grade.`,
          'warning',
        );
      }
    },
    [pushUndo, showToast, untilZeroGaps],
  );

  const handleStopAndApply = useCallback(() => {
    if (!workerRef.current || !isGenerating) return;
    const msg: SolverWorkerRequest = { type: 'stop', runId: runIdRef.current };
    workerRef.current.postMessage(msg);
  }, [isGenerating]);

  const handleCancelGenerate = useCallback(() => {
    runIdRef.current += 1;
    workerRef.current?.terminate();
    workerRef.current = null;
    setSolverProgress(null);
    showToast('Busca cancelada. Grade anterior mantida.', 'info');
  }, [showToast]);

  const handleGenerate = () => {
    if (isGenerating) return;
    const val = validateInputs(data);
    if (val.errors.length > 0) {
      setActiveTab('grade');
      showToast(`Corrija ${val.errors.length} impedimento(s) antes de gerar.`, 'danger');
      return;
    }

    const useBudget = untilZeroUnplaced || untilZeroGaps;
    const options: GenerationOptions = {
      keepLocked,
      restarts: 10,
      saIterations: 36000,
      untilZeroUnplaced,
      untilZeroGaps,
      maxTimeMs: useBudget ? maxSearchSeconds * 1000 : 0,
    };

    const snapshotData = data;
    setActiveTab('grade');

    if (typeof Worker === 'undefined') {
      const res = generateTimetable(snapshotData, options);
      applyGenerationResult(snapshotData, res);
      return;
    }

    const runId = runIdRef.current + 1;
    runIdRef.current = runId;

    if (!workerRef.current) {
      workerRef.current = new Worker(new URL('./engine/solver.worker.ts', import.meta.url), {
        type: 'module',
      });
    }

    const worker = workerRef.current;
    worker.onmessage = (event: MessageEvent<SolverWorkerResponse>) => {
      const msg = event.data;
      if (!msg || msg.runId !== runIdRef.current) return;

      if (msg.type === 'progress') {
        setSolverProgress(msg.progress);
      } else if (msg.type === 'done') {
        applyGenerationResult(snapshotData, msg.result);
      } else if (msg.type === 'error') {
        setSolverProgress(null);
        showToast(msg.message || 'Erro ao gerar o horário.', 'danger');
      }
    };

    worker.onerror = () => {
      if (runIdRef.current !== runId) return;
      workerRef.current?.terminate();
      workerRef.current = null;
      setSolverProgress(null);
      showToast('Falha no worker de geração. Executando modo direto...', 'warning');
      const res = generateTimetable(snapshotData, {
        ...options,
        maxTimeMs: useBudget ? Math.min(options.maxTimeMs || 8000, 8000) : 0,
      });
      applyGenerationResult(snapshotData, res);
    };

    setSolverProgress({
      phase: 'feasibility',
      attempt: 0,
      bestUnplaced: snapshotData.unplaced.length,
      currentUnplaced: 0,
      bestGaps: null,
      currentGaps: null,
      elapsedMs: 0,
      maxTimeMs: options.maxTimeMs ?? 0,
      bottlenecks: [],
    });

    const startMsg: SolverWorkerRequest = {
      type: 'start',
      runId,
      data: snapshotData,
      options,
    };
    worker.postMessage(startMsg);
  };

  const handleSwapCells = (
    classId: string,
    fromD: number,
    fromP: number,
    toD: number,
    toP: number,
  ) => {
    const chk = checkManualSwap(data, data.schedule, classId, fromD, fromP, toD, toP);
    if (!chk.valid) {
      showToast(chk.hardReasons[0], 'danger');
      return;
    }
    pushUndo(data);
    setData((prev) => {
      const nextSchedule = cloneSchedule(
        prev.schedule,
        prev.classes,
        prev.school.days.length,
        getTotalPeriods(prev.school),
      );
      const tmp = nextSchedule[classId][fromD][fromP];
      nextSchedule[classId][fromD][fromP] = nextSchedule[classId][toD][toP];
      nextSchedule[classId][toD][toP] = tmp;
      return { ...prev, schedule: nextSchedule };
    });
    if (chk.softWarnings.length > 0) {
      showToast(`Troca realizada com aviso: ${chk.softWarnings[0]}`, 'warning');
    } else {
      showToast('Horário atualizado sem conflitos.', 'success');
    }
  };

  const handleToggleLock = (classId: string, day: number, period: number) => {
    setData((prev) => {
      const nextSchedule = cloneSchedule(
        prev.schedule,
        prev.classes,
        prev.school.days.length,
        getTotalPeriods(prev.school),
      );
      const cell = nextSchedule[classId]?.[day]?.[period];
      if (!cell) return prev;
      cell.locked = !cell.locked;
      showToast(
        cell.locked ? 'Aula travada — mantida ao regerar.' : 'Aula destravada.',
        'info',
      );
      return { ...prev, schedule: nextSchedule };
    });
  };

  const handlePrint = (mode: PrintMode) => {
    setPrintMode(mode);
    setTimeout(() => window.print(), 60);
  };

  const handleImportJSON = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as TimetableData;
        if (!parsed?.school || !Array.isArray(parsed.classes) || !Array.isArray(parsed.teachers)) {
          throw new Error('Formato inválido');
        }
        const normalized = normalizeData(parsed);
        setData(normalized);
        setSelectedClassId(normalized.classes[0]?.id ?? '');
        setSelectedTeacherId(normalized.teachers[0]?.id ?? '');
        setUndoStack([]);
        showToast('Backup carregado com sucesso.', 'success');
      } catch {
        showToast('Arquivo JSON inválido.', 'danger');
      }
    };
    reader.readAsText(file);
  };

  // Class CRUD
  const handleAddClass = () => {
    const id = `cls_${Math.random().toString(36).slice(2, 9)}`;
    const maxP = data.school.maxPeriods;
    const baseDaily = data.school.days.map((_, d) =>
      Math.min(d === 1 || d === 3 ? 6 : 5, maxP),
    );
    const newCls: SchoolClass = {
      id,
      name: `Nova Turma ${data.classes.length + 1}`,
      segment: 'Fundamental II',
      periodsPerDay: Math.min(5, maxP),
      dailyPeriods: baseDaily,
      afternoonPeriods: data.school.days.map(() => 0),
      curriculum: [],
    };
    setData((prev) => normalizeData({ ...prev, classes: [...prev.classes, newCls] }));
    setSelectedClassId(id);
  };

  const handleUpdateClass = (classId: string, updater: (cls: SchoolClass) => SchoolClass) => {
    setData((prev) =>
      normalizeData({
        ...prev,
        classes: prev.classes.map((c) => (c.id === classId ? updater(c) : c)),
      }),
    );
  };

  const handleDeleteClass = (classId: string) => {
    setData((prev) => {
      const classes = prev.classes.filter((c) => c.id !== classId);
      const schedule = { ...prev.schedule };
      delete schedule[classId];
      if (selectedClassId === classId) setSelectedClassId(classes[0]?.id ?? '');
      return { ...prev, classes, schedule };
    });
    showToast('Turma removida.', 'info');
  };

  const handleCopyMatrix = (targetId: string, sourceId: string) => {
    const src = data.classes.find((c) => c.id === sourceId);
    if (!src) return;
    handleUpdateClass(targetId, (c) => ({
      ...c,
      segment: src.segment,
      periodsPerDay: src.periodsPerDay,
      dailyPeriods: [...src.dailyPeriods],
      afternoonPeriods: [...src.afternoonPeriods],
      curriculum: src.curriculum.map((it) => ({
        ...it,
        id: `cur_${Math.random().toString(36).slice(2, 9)}`,
      })),
    }));
    showToast(`Matriz e carga horária copiadas de ${src.name}.`, 'success');
  };

  const handleMoveClass = (classId: string, direction: -1 | 1) => {
    setData((prev) => {
      const idx = prev.classes.findIndex((c) => c.id === classId);
      const targetIdx = idx + direction;
      if (idx < 0 || targetIdx < 0 || targetIdx >= prev.classes.length) return prev;
      const next = [...prev.classes];
      const [moved] = next.splice(idx, 1);
      next.splice(targetIdx, 0, moved);
      return { ...prev, classes: next };
    });
  };

  const handleReorderClass = (sourceId: string, targetId: string) => {
    if (sourceId === targetId) return;
    setData((prev) => {
      const fromIdx = prev.classes.findIndex((c) => c.id === sourceId);
      const toIdx = prev.classes.findIndex((c) => c.id === targetId);
      if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return prev;
      const next = [...prev.classes];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return { ...prev, classes: next };
    });
  };

  const handleSortClasses = () => {
    setData((prev) => {
      const segRank = (seg: SchoolClass['segment']) => (seg === 'Fundamental II' ? 0 : 1);
      const next = [...prev.classes].sort((a, b) => {
        const diffSeg = segRank(a.segment) - segRank(b.segment);
        if (diffSeg !== 0) return diffSeg;
        return a.name.localeCompare(b.name, 'pt-BR', { numeric: true, sensitivity: 'base' });
      });
      return { ...prev, classes: next };
    });
    showToast('Turmas ordenadas por segmento e ordem alfanumérica.', 'success');
  };

  // Teacher CRUD
  const handleAddTeacher = () => {
    const id = `t_${Math.random().toString(36).slice(2, 9)}`;
    const newTeacher: Teacher = {
      id,
      name: `Prof. Novo ${data.teachers.length + 1}`,
      subjectIds: data.subjects[0] ? [data.subjects[0].id] : [],
      maxWeeklyLessons: 24,
      availability: makeAvailability(data.school.days.length, getTotalPeriods(data.school)),
    };
    setData((prev) => ({ ...prev, teachers: [...prev.teachers, newTeacher] }));
    setSelectedTeacherId(id);
  };

  const handleUpdateTeacher = (teacherId: string, updater: (t: Teacher) => Teacher) => {
    setData((prev) => ({
      ...prev,
      teachers: prev.teachers.map((t) => (t.id === teacherId ? updater(t) : t)),
    }));
  };

  const handleDeleteTeacher = (teacherId: string) => {
    setData((prev) => {
      const teachers = prev.teachers.filter((t) => t.id !== teacherId);
      const classes = prev.classes.map((c) => ({
        ...c,
        curriculum: c.curriculum.map((it) =>
          it.teacherId === teacherId ? { ...it, teacherId: '' } : it,
        ),
      }));
      if (selectedTeacherId === teacherId) setSelectedTeacherId(teachers[0]?.id ?? '');
      return { ...prev, teachers, classes };
    });
    showToast('Professor removido.', 'info');
  };

  // Subject CRUD
  const handleAddSubject = (initial?: { name?: string; code?: string }) => {
    const name = initial?.name?.trim() || 'Nova Disciplina';
    const rawCode =
      initial?.code?.trim() ||
      name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^A-Za-z]/g, '')
        .slice(0, 4);
    const newSubj: Subject = {
      id: `subj_${Math.random().toString(36).slice(2, 9)}`,
      name,
      code: (rawCode || 'DISC').toUpperCase().slice(0, 6),
      color: SUBJECT_COLORS[data.subjects.length % SUBJECT_COLORS.length],
      defaultMaxPerDay: 2,
      defaultDouble: 'neutral',
    };
    setData((prev) => ({ ...prev, subjects: [...prev.subjects, newSubj] }));
    showToast(`Disciplina "${name}" adicionada.`, 'success');
  };

  const handleUpdateSubject = (subjectId: string, updater: (s: Subject) => Subject) => {
    setData((prev) => ({
      ...prev,
      subjects: prev.subjects.map((s) => (s.id === subjectId ? updater(s) : s)),
    }));
  };

  const handleDeleteSubject = (subjectId: string) => {
    setData((prev) => ({
      ...prev,
      subjects: prev.subjects.filter((s) => s.id !== subjectId),
      classes: prev.classes.map((c) => ({
        ...c,
        curriculum: c.curriculum.filter((it) => it.subjectId !== subjectId),
      })),
      teachers: prev.teachers.map((t) => ({
        ...t,
        subjectIds: t.subjectIds.filter((x) => x !== subjectId),
      })),
    }));
    showToast('Disciplina removida.', 'info');
  };

  const handleUpdateSchool = (updater: (sc: SchoolConfig) => SchoolConfig) => {
    setData((prev) => normalizeData({ ...prev, school: updater(prev.school) }));
  };

  return (
    <>
      <div className="app-shell no-print">
        <Sidebar
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          data={data}
          evaluation={evaluation}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
        />

        <div className="workspace">
          <Topbar
            activeTab={activeTab}
            schoolName={data.school.name}
            theme={theme}
            isGenerating={isGenerating}
            saveStatus={saveStatus}
            githubConfig={githubConfig}
            githubSyncState={githubSyncState}
            onOpenGitHubSync={() => setGithubModalOpen(true)}
            onQuickSaveGitHub={() => void handleSaveGitHubNow()}
            onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
            onGenerate={handleGenerate}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
            onPrint={handlePrint}
            onExportClassesCSV={() => {
              exportClassesCSV(data);
              showToast('Planilha horario_turmas.csv exportada.', 'success');
            }}
            onExportTeachersCSV={() => {
              exportTeachersCSV(data);
              showToast('Planilha horario_professores.csv exportada.', 'success');
            }}
            onExportJSON={() => {
              exportBackupJSON(data);
              showToast('Backup JSON exportado.', 'success');
            }}
            onImportJSON={handleImportJSON}
          />

          <nav className="mobile-tabbar no-print" aria-label="Abas principais">
            {(
              [
                { id: 'grade', label: 'Grade Horária' },
                { id: 'turmas', label: `Turmas (${data.classes.length})` },
                { id: 'professores', label: `Professores (${data.teachers.length})` },
                { id: 'disciplinas', label: `Disciplinas (${data.subjects.length})` },
                { id: 'config', label: 'Regras & Escola' },
              ] as { id: ActiveTab; label: string }[]
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                className={`chip-btn ${activeTab === t.id ? 'active' : ''}`}
                onClick={() => setActiveTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </nav>

          <main className="main-area">
            {activeTab === 'grade' && (
              <ScheduleView
                data={data}
                validation={validation}
                evaluation={evaluation}
                gradeMode={gradeMode}
                onChangeGradeMode={setGradeMode}
                selectedClassId={selectedClassId}
                onSelectClassId={setSelectedClassId}
                selectedTeacherId={selectedTeacherId}
                onSelectTeacherId={setSelectedTeacherId}
                selectedMasterDay={selectedMasterDay}
                onSelectMasterDay={setSelectedMasterDay}
                keepLocked={keepLocked}
                onChangeKeepLocked={setKeepLocked}
                untilZeroUnplaced={untilZeroUnplaced}
                onChangeUntilZeroUnplaced={setUntilZeroUnplaced}
                untilZeroGaps={untilZeroGaps}
                onChangeUntilZeroGaps={setUntilZeroGaps}
                maxSearchSeconds={maxSearchSeconds}
                onChangeMaxSearchSeconds={setMaxSearchSeconds}
                solverProgress={solverProgress}
                onStopAndApply={handleStopAndApply}
                onCancelGenerate={handleCancelGenerate}
                lastBottlenecks={lastBottlenecks}
                lastAttempts={lastAttempts}
                undoCount={undoStack.length}
                onUndo={handleUndo}
                onSwapCells={handleSwapCells}
                onToggleLock={handleToggleLock}
                onJumpToTeacherEdit={(tid) => {
                  setSelectedTeacherId(tid);
                  setActiveTab('professores');
                }}
                lastGenMs={lastGenMs}
              />
            )}

            {activeTab === 'turmas' && (
              <ClassesView
                data={data}
                selectedClassId={selectedClassId}
                onSelectClassId={setSelectedClassId}
                onAddClass={handleAddClass}
                onUpdateClass={handleUpdateClass}
                onDeleteClass={handleDeleteClass}
                onCopyMatrix={handleCopyMatrix}
                onMoveClass={handleMoveClass}
                onReorderClass={handleReorderClass}
                onSortClasses={handleSortClasses}
              />
            )}

            {activeTab === 'professores' && (
              <TeachersView
                data={data}
                validation={validation}
                selectedTeacherId={selectedTeacherId}
                onSelectTeacherId={setSelectedTeacherId}
                onAddTeacher={handleAddTeacher}
                onUpdateTeacher={handleUpdateTeacher}
                onDeleteTeacher={handleDeleteTeacher}
              />
            )}

            {activeTab === 'disciplinas' && (
              <SubjectsView
                data={data}
                onAddSubject={handleAddSubject}
                onUpdateSubject={handleUpdateSubject}
                onDeleteSubject={handleDeleteSubject}
              />
            )}

            {activeTab === 'config' && (
              <SettingsView
                data={data}
                githubConfig={githubConfig}
                githubSyncState={githubSyncState}
                onOpenGitHubSync={() => setGithubModalOpen(true)}
                onSaveGitHubNow={handleSaveGitHubNow}
                onLoadGitHubNow={handleLoadGitHubNow}
                onToggleGitHubAutoSync={handleToggleGitHubAutoSync}
                onUpdateSchool={handleUpdateSchool}
                onExportJSON={() => {
                  exportBackupJSON(data);
                  showToast('Backup JSON exportado.', 'success');
                }}
                onImportJSON={handleImportJSON}
                onRestoreSample={() => {
                  if (
                    !window.confirm(
                      'Restaurar a escola exemplo (Colégio Horizonte)? Isso substituirá os professores, disponibilidades e turmas atuais.',
                    )
                  ) {
                    return;
                  }
                  const sample = createSampleSchoolData();
                  setData(sample);
                  setSelectedClassId(sample.classes[0]?.id ?? '');
                  setSelectedTeacherId(sample.teachers[0]?.id ?? '');
                  setUndoStack([]);
                  setActiveTab('grade');
                  showToast('Escola exemplo (Colégio Horizonte) restaurada.', 'success');
                }}
                onStartBlank={() => {
                  if (
                    !window.confirm(
                      'Apagar todas as turmas e professores para começar do zero? Recomendamos salvar um backup (.json) antes.',
                    )
                  ) {
                    return;
                  }
                  const blank = createBlankSchoolData();
                  setData(blank);
                  setSelectedClassId('');
                  setSelectedTeacherId('');
                  setUndoStack([]);
                  setActiveTab('professores');
                  showToast('Dados limpos. Comece cadastrando seus professores.', 'info');
                }}
              />
            )}
          </main>
        </div>
      </div>

      {githubModalOpen && (
        <GitHubSyncModal
          open={githubModalOpen}
          config={githubConfig}
          syncState={githubSyncState}
          onClose={() => setGithubModalOpen(false)}
          onConnectAndSave={handleConnectAndSaveGitHub}
          onConnectAndLoad={handleConnectAndLoadGitHub}
          onSaveNow={handleSaveGitHubNow}
          onLoadNow={handleLoadGitHubNow}
          onToggleAutoSync={handleToggleGitHubAutoSync}
          onDisconnect={handleDisconnectGitHub}
        />
      )}

      <PrintSheet
        data={data}
        printMode={printMode}
        gradeMode={gradeMode}
        selectedClassId={selectedClassId}
        selectedTeacherId={selectedTeacherId}
      />

      {toast && (
        <div className="toast no-print" role="status">
          <span
            style={{
              width: 9,
              height: 9,
              borderRadius: '50%',
              flexShrink: 0,
              background:
                toast.tone === 'success'
                  ? 'var(--success)'
                  : toast.tone === 'danger'
                    ? 'var(--danger)'
                    : toast.tone === 'warning'
                      ? 'var(--warning)'
                      : 'var(--brand)',
            }}
          />
          <span>{toast.msg}</span>
        </div>
      )}
    </>
  );
}

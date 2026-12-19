import type { TimetableData } from '../types/timetable';

export const GITHUB_SYNC_STORAGE_KEY = 'horario_escolar_github_sync_v1';
export const GIST_FILENAME = 'horario-escolar-dados.json';
export const GIST_DESCRIPTION = 'Horário Escolar — Backup Privado na Nuvem';
export const CLOUD_PAYLOAD_VERSION = 2;
export const GITHUB_TOKEN_CREATE_URL =
  'https://github.com/settings/tokens/new?scopes=gist&description=Horario%20Escolar%20-%20Backup%20Privado';

export interface GitHubSyncConfig {
  token: string;
  gistId: string;
  autoSync: boolean;
  username?: string;
  lastSyncedAt?: string;
  /** `updated_at` do Gist (relógio do GitHub) na última vez que este navegador salvou/carregou. */
  lastRemoteUpdatedAt?: string;
  /** Existem alterações locais ainda não enviadas para a nuvem. */
  localDirty?: boolean;
  gistUrl?: string;
}

export class GitHubConflictError extends Error {
  remoteSavedAt?: string;
  constructor(message: string, remoteSavedAt?: string) {
    super(message);
    this.name = 'GitHubConflictError';
    this.remoteSavedAt = remoteSavedAt;
  }
}

export interface GitHubCloudPayload {
  version: number;
  savedAt: string;
  schoolName: string;
  data: TimetableData;
}

export interface GitHubGistFile {
  filename?: string;
  content?: string;
  truncated?: boolean;
  raw_url?: string;
}

export interface GitHubGistResponse {
  id: string;
  html_url: string;
  description?: string;
  updated_at?: string;
  public?: boolean;
  files?: Record<string, GitHubGistFile>;
}

export function loadGitHubSyncConfig(): GitHubSyncConfig {
  try {
    const raw = localStorage.getItem(GITHUB_SYNC_STORAGE_KEY);
    if (!raw) return { token: '', gistId: '', autoSync: true };
    const parsed = JSON.parse(raw) as Partial<GitHubSyncConfig>;
    return {
      token: typeof parsed.token === 'string' ? parsed.token.trim() : '',
      gistId: typeof parsed.gistId === 'string' ? parsed.gistId.trim() : '',
      autoSync: parsed.autoSync !== false,
      username: typeof parsed.username === 'string' ? parsed.username : undefined,
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : undefined,
      lastRemoteUpdatedAt:
        typeof parsed.lastRemoteUpdatedAt === 'string' ? parsed.lastRemoteUpdatedAt : undefined,
      localDirty: parsed.localDirty === true,
      gistUrl: typeof parsed.gistUrl === 'string' ? parsed.gistUrl : undefined,
    };
  } catch {
    return { token: '', gistId: '', autoSync: true };
  }
}

export function saveGitHubSyncConfig(cfg: GitHubSyncConfig): void {
  try {
    localStorage.setItem(GITHUB_SYNC_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage errors
  }
}

export function clearGitHubSyncConfig(): void {
  try {
    localStorage.removeItem(GITHUB_SYNC_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

function buildHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token.trim()}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

async function parseGitHubError(res: Response): Promise<string> {
  let detail = '';
  try {
    const body = (await res.json()) as { message?: string };
    if (body?.message) detail = body.message;
  } catch {
    // ignore json parse failure
  }
  if (res.status === 401) {
    return 'Token do GitHub inválido ou expirado. Gere um novo token com permissão "gist".';
  }
  if (res.status === 403) {
    return 'Token sem permissão para Gists (marque a opção "gist" ao criar o token no GitHub).';
  }
  if (res.status === 404) {
    return 'Gist não encontrado na sua conta do GitHub.';
  }
  return detail ? `Erro do GitHub (${res.status}): ${detail}` : `Erro de comunicação com o GitHub (${res.status}).`;
}

export async function verifyGitHubToken(token: string): Promise<{ username: string }> {
  const clean = token.trim();
  if (!clean) {
    throw new Error('Informe o token de acesso pessoal do GitHub.');
  }
  const res = await fetch('https://api.github.com/user', {
    method: 'GET',
    headers: buildHeaders(clean),
  });
  if (!res.ok) {
    throw new Error(await parseGitHubError(res));
  }
  const scopesHeader = res.headers.get('x-oauth-scopes');
  if (scopesHeader !== null) {
    const scopes = scopesHeader
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (scopes.length > 0 && !scopes.includes('gist')) {
      throw new Error('Este token não tem a permissão "gist". Crie um token marcando a opção "gist".');
    }
  }
  const user = (await res.json()) as { login?: string };
  return { username: user.login || 'GitHub' };
}

export async function findExistingSyncGist(token: string): Promise<GitHubGistResponse | null> {
  const res = await fetch('https://api.github.com/gists?per_page=100', {
    method: 'GET',
    headers: buildHeaders(token),
  });
  if (!res.ok) {
    throw new Error(await parseGitHubError(res));
  }
  const list = (await res.json()) as GitHubGistResponse[];
  if (!Array.isArray(list)) return null;
  const match = list.find((g) => Boolean(g.files && g.files[GIST_FILENAME]));
  return match ?? null;
}

async function readRemoteGistMeta(
  token: string,
  gistId: string,
): Promise<{ exists: boolean; updatedAt?: string; savedAt?: string }> {
  const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
    method: 'GET',
    headers: buildHeaders(token),
  });
  if (res.status === 404) return { exists: false };
  if (!res.ok) throw new Error(await parseGitHubError(res));
  const gist = (await res.json()) as GitHubGistResponse;
  let savedAt: string | undefined;
  const file = gist.files?.[GIST_FILENAME];
  if (file?.content) {
    try {
      const parsed = JSON.parse(file.content) as Partial<GitHubCloudPayload>;
      if (typeof parsed.savedAt === 'string') savedAt = parsed.savedAt;
    } catch {
      // conteúdo inválido não bloqueia o salvamento
    }
  }
  return { exists: Boolean(file), updatedAt: gist.updated_at, savedAt };
}

export async function saveDataToGitHubGist(
  config: GitHubSyncConfig,
  data: TimetableData,
  options: { force?: boolean } = {},
): Promise<{
  gistId: string;
  gistUrl: string;
  savedAt: string;
  created: boolean;
  remoteUpdatedAt?: string;
}> {
  const token = config.token.trim();
  if (!token) {
    throw new Error('Configure seu token do GitHub antes de salvar na nuvem.');
  }

  const savedAt = new Date().toISOString();
  const payload: GitHubCloudPayload = {
    version: CLOUD_PAYLOAD_VERSION,
    savedAt,
    schoolName: data.school.name || 'Minha Escola',
    data,
  };
  const serialized = JSON.stringify(payload, null, 2);

  let targetGistId = config.gistId.trim();
  if (!targetGistId) {
    const existing = await findExistingSyncGist(token);
    if (existing?.id) {
      targetGistId = existing.id;
    }
  }

  if (targetGistId && !options.force) {
    // Proteção: nunca sobrescreve uma versão da nuvem que este navegador ainda não viu.
    const meta = await readRemoteGistMeta(token, targetGistId);
    if (meta.exists) {
      const remoteMs = Date.parse(meta.updatedAt ?? meta.savedAt ?? '');
      const knownMs = config.lastRemoteUpdatedAt ? Date.parse(config.lastRemoteUpdatedAt) : 0;
      if (!knownMs || (!Number.isNaN(remoteMs) && remoteMs > knownMs + 1000)) {
        throw new GitHubConflictError(
          'A nuvem tem uma versão que este computador ainda não carregou.',
          meta.savedAt ?? meta.updatedAt,
        );
      }
    }
  }

  if (targetGistId) {
    const patchRes = await fetch(`https://api.github.com/gists/${encodeURIComponent(targetGistId)}`, {
      method: 'PATCH',
      headers: buildHeaders(token),
      body: JSON.stringify({
        description: GIST_DESCRIPTION,
        files: {
          [GIST_FILENAME]: {
            content: serialized,
          },
        },
      }),
    });

    if (patchRes.ok) {
      const updated = (await patchRes.json()) as GitHubGistResponse;
      return {
        gistId: updated.id,
        gistUrl: updated.html_url,
        savedAt,
        created: false,
        remoteUpdatedAt: updated.updated_at,
      };
    }

    // If the previously saved gist was deleted on GitHub, fall through to create a new private gist
    if (patchRes.status !== 404) {
      throw new Error(await parseGitHubError(patchRes));
    }
  }

  const createRes = await fetch('https://api.github.com/gists', {
    method: 'POST',
    headers: buildHeaders(token),
    body: JSON.stringify({
      description: GIST_DESCRIPTION,
      public: false,
      files: {
        [GIST_FILENAME]: {
          content: serialized,
        },
      },
    }),
  });

  if (!createRes.ok) {
    throw new Error(await parseGitHubError(createRes));
  }

  const created = (await createRes.json()) as GitHubGistResponse;
  return {
    gistId: created.id,
    gistUrl: created.html_url,
    savedAt,
    created: true,
    remoteUpdatedAt: created.updated_at,
  };
}

export async function loadDataFromGitHubGist(
  config: GitHubSyncConfig,
): Promise<{
  data: TimetableData;
  gistId: string;
  gistUrl: string;
  savedAt: string;
  version: number;
  remoteUpdatedAt?: string;
}> {
  const token = config.token.trim();
  if (!token) {
    throw new Error('Configure seu token do GitHub antes de carregar da nuvem.');
  }

  let targetGistId = config.gistId.trim();
  if (!targetGistId) {
    const existing = await findExistingSyncGist(token);
    if (!existing?.id) {
      throw new Error(
        'Nenhum backup privado do Horário Escolar foi encontrado nessa conta do GitHub ainda. Salve primeiro os dados atuais.',
      );
    }
    targetGistId = existing.id;
  }

  const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(targetGistId)}`, {
    method: 'GET',
    headers: buildHeaders(token),
  });

  if (!res.ok) {
    throw new Error(await parseGitHubError(res));
  }

  const gist = (await res.json()) as GitHubGistResponse;
  const file = gist.files?.[GIST_FILENAME] ?? Object.values(gist.files ?? {})[0];
  if (!file) {
    throw new Error('O Gist encontrado está vazio.');
  }

  let rawContent = file.content ?? '';
  if (file.truncated && file.raw_url) {
    const rawRes = await fetch(file.raw_url);
    if (!rawRes.ok) {
      throw new Error('Não foi possível baixar o conteúdo completo do Gist.');
    }
    rawContent = await rawRes.text();
  }

  let parsedUnknown: unknown;
  try {
    parsedUnknown = JSON.parse(rawContent);
  } catch {
    throw new Error('O arquivo salvo no Gist não contém um JSON válido.');
  }

  // Support both wrapped GitHubCloudPayload and plain TimetableData backup JSON
  const candidate =
    parsedUnknown &&
    typeof parsedUnknown === 'object' &&
    'data' in parsedUnknown &&
    (parsedUnknown as GitHubCloudPayload).data
      ? (parsedUnknown as GitHubCloudPayload).data
      : (parsedUnknown as TimetableData);

  if (
    !candidate ||
    !candidate.school ||
    !Array.isArray(candidate.classes) ||
    !Array.isArray(candidate.teachers)
  ) {
    throw new Error('Os dados salvos no Gist estão em formato incompatível.');
  }

  const savedAt =
    parsedUnknown &&
    typeof parsedUnknown === 'object' &&
    'savedAt' in parsedUnknown &&
    typeof (parsedUnknown as GitHubCloudPayload).savedAt === 'string'
      ? (parsedUnknown as GitHubCloudPayload).savedAt
      : gist.updated_at || new Date().toISOString();

  const version =
    parsedUnknown &&
    typeof parsedUnknown === 'object' &&
    'version' in parsedUnknown &&
    typeof (parsedUnknown as GitHubCloudPayload).version === 'number'
      ? (parsedUnknown as GitHubCloudPayload).version
      : 0;

  return {
    data: candidate,
    gistId: gist.id,
    gistUrl: gist.html_url,
    savedAt,
    version,
    remoteUpdatedAt: gist.updated_at,
  };
}

export function formatSyncTimestamp(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const today = new Date();
  const sameDay =
    date.getDate() === today.getDate() &&
    date.getMonth() === today.getMonth() &&
    date.getFullYear() === today.getFullYear();
  const time = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return time;
  const dayStr = date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  return `${dayStr} ${time}`;
}

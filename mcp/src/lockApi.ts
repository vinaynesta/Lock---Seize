/**
 * A small client for Lock's assistant API (`/assistant/v1`, backend `AssistantController`). It sends
 * the member's assistant token and nothing else: the server decides what the token may see.
 */

export type MemoryState = 'DRAFT' | 'SEALING' | 'LOCKED' | 'ARCHIVED';

export interface VaultSummary {
  id: string;
  name: string;
  type: 'PERSONAL' | 'SHARED';
  role: 'owner' | 'contributor' | 'viewer';
}

export interface MemorySummary {
  id: string;
  vaultId: string;
  title: string | null;
  occurredAt: string;
  state: MemoryState;
  feeling: string | null;
  author: string | null;
  writtenByYou: boolean;
  sealedCapsule: boolean;
  revealAt: string | null;
  hasPhoto: boolean;
}

export interface Photo {
  id: string;
  mimeType: string;
  previewAvailable: boolean;
}

export interface MemoryDetail extends Omit<MemorySummary, 'hasPhoto'> {
  thought: string | null;
  location: string | null;
  coordinates: { latitude: number; longitude: number } | null;
  lockedAt: string | null;
  photos: Photo[];
  audioCount: number;
  videoCount: number;
}

export interface Page {
  memories: MemorySummary[];
  nextCursor: string | null;
}

export interface Reflection {
  id: string;
  author: string | null;
  writtenByYou: boolean;
  body: string | null;
  createdAt: string;
}

export interface IntegrityReport {
  memoryId: string;
  state: MemoryState;
  intact: boolean;
  sealedHash: string | null;
  currentHash: string | null;
  lockedAt: string | null;
  daysPreserved: number;
  assetsChecked: number;
  assetFailures: string[];
}

export interface Storage {
  plan: string;
  usedBytes: number;
  limitBytes: number;
  remainingBytes: number;
}

export interface DraftInput {
  title?: string;
  thought?: string;
  feeling?: string;
  location?: string;
  occurredAt?: string;
}

export class LockApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | undefined,
    message: string,
  ) {
    super(message);
  }
}

export interface LockApiOptions {
  baseUrl: string;
  token: string;
  fetch?: typeof fetch;
}

/** Photo previews are 1024 px JPEGs; anything bigger than this isn't a preview. */
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export class LockApi {
  private readonly base: string;
  private readonly token: string;
  private readonly http: typeof fetch;

  constructor(options: LockApiOptions) {
    this.base = options.baseUrl.replace(/\/+$/, '');
    this.token = options.token;
    this.http = options.fetch ?? fetch;
  }

  /** The token's scopes and allowed vaults. */
  me(): Promise<{ scopes: string[]; vaultIds: string[] }> {
    return this.get('/me');
  }

  vaults(): Promise<VaultSummary[]> {
    return this.get('/vaults');
  }

  timeline(vaultId: string, q: { from?: string; to?: string; state?: MemoryState; cursor?: string; limit?: number } = {}): Promise<Page> {
    return this.get(`/vaults/${enc(vaultId)}/memories${query(q)}`);
  }

  search(vaultId: string, text: string, limit?: number): Promise<MemorySummary[]> {
    return this.get(`/vaults/${enc(vaultId)}/search${query({ q: text, limit })}`);
  }

  onThisDay(): Promise<MemorySummary[]> {
    return this.get('/on-this-day');
  }

  memory(memoryId: string): Promise<MemoryDetail> {
    return this.get(`/memories/${enc(memoryId)}`);
  }

  reflections(memoryId: string): Promise<Reflection[]> {
    return this.get(`/memories/${enc(memoryId)}/reflections`);
  }

  integrity(memoryId: string): Promise<IntegrityReport> {
    return this.get(`/memories/${enc(memoryId)}/integrity`);
  }

  storage(): Promise<Storage> {
    return this.get('/storage');
  }

  /** The photo's 1024 px preview as base64, fetched through its short-lived URL. Never the original. */
  async photoPreview(assetId: string): Promise<{ data: string; mimeType: string }> {
    const { url, mimeType } = await this.get<{ url: string; mimeType: string }>(`/photos/${enc(assetId)}/preview`);
    const res = await this.http(url);
    if (!res.ok) throw new LockApiError(res.status, 'PREVIEW_UNAVAILABLE', `The photo preview couldn't be downloaded (${res.status}).`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength > MAX_IMAGE_BYTES) throw new LockApiError(413, 'PREVIEW_TOO_LARGE', 'The photo preview is unexpectedly large.');
    return { data: Buffer.from(bytes).toString('base64'), mimeType };
  }

  createDraft(vaultId: string, input: DraftInput): Promise<MemoryDetail> {
    return this.send('POST', `/vaults/${enc(vaultId)}/drafts`, input);
  }

  updateDraft(memoryId: string, input: DraftInput): Promise<MemoryDetail> {
    return this.send('PATCH', `/drafts/${enc(memoryId)}`, input);
  }

  /** Call only after the member confirmed this exact text: reflections are permanent. */
  addConfirmedReflection(memoryId: string, body: string): Promise<Reflection> {
    return this.send('POST', `/memories/${enc(memoryId)}/reflections`, { body, confirmed: true });
  }

  private get<T>(path: string): Promise<T> {
    return this.send('GET', path);
  }

  private async send<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await this.http(`${this.base}/assistant/v1${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.token}`,
          Accept: 'application/json',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (e) {
      throw new LockApiError(0, 'UNREACHABLE', `Lock isn't reachable at ${this.base} (${e instanceof Error ? e.message : String(e)}).`);
    }
    if (res.ok) {
      return (res.status === 204 ? undefined : await res.json()) as T;
    }
    let code: string | undefined;
    let detail = '';
    try {
      const problem = (await res.json()) as { code?: string; detail?: string; message?: string };
      code = problem.code;
      detail = problem.detail ?? problem.message ?? '';
    } catch {
      // not JSON
    }
    throw new LockApiError(res.status, code, explain(res.status, code, detail));
  }
}

/** Plain-language errors the assistant can relay to the member. */
function explain(status: number, code: string | undefined, detail: string): string {
  if (status === 401) return 'The Lock assistant token is missing, expired or revoked. Create a new one in Lock: Settings → Assistants.';
  if (status === 404) return 'Not found, or not shared with this assistant.';
  if (status === 429) return 'Lock is rate-limiting this assistant. Wait a minute and try again.';
  if (code === 'SCOPE_NOT_GRANTED') return detail;
  return detail || `Lock answered ${status}${code ? ` (${code})` : ''}.`;
}

function enc(id: string): string {
  return encodeURIComponent(id);
}

function query(params: Record<string, string | number | undefined>): string {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== '') as [string, string | number][];
  return entries.length === 0 ? '' : `?${new URLSearchParams(entries.map(([k, v]) => [k, String(v)])).toString()}`;
}

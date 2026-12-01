const TOKEN_KEY = 'rollionaire.token';

export function loadToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function saveToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* private mode */
  }
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly banned = false,
  ) {
    super(message);
  }
}

/** Called when the server says this account is banned (wired up by the app shell). */
export let onBanned: (message: string) => void = () => {};
export function setBannedHandler(fn: (message: string) => void): void {
  onBanned = fn;
}

export async function api<T>(path: string, opts: { method?: string; body?: unknown; token?: string | null } = {}): Promise<T> {
  const token = opts.token === undefined ? loadToken() : opts.token;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new ApiError('Cannot reach the server — check your connection', 0);
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string; banned?: boolean };
  if (!res.ok) {
    if (data.banned) onBanned(data.error ?? 'This account is banned');
    throw new ApiError(data.error ?? `Request failed (${res.status})`, res.status, !!data.banned);
  }
  return data as T;
}

const OWNER_TOKEN_STORAGE_KEY = 'casona_owner_token';
const API_BASE_OVERRIDE_KEY = 'casona_api_base_override';

function normalizeOrigin(raw: string | undefined): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('localhost') || trimmed.startsWith('127.0.0.1')) {
    return `http://${trimmed}`;
  }
  // Render Blueprint `fromService` (`property: host`) injects internal service slug without domain (e.g. "casona-lojana-cliente")
  const [hostOnly, ...rest] = trimmed.split(':');
  if (!hostOnly.includes('.')) {
    const portSuffix = rest.length > 0 ? `:${rest.join(':')}` : '';
    return `https://${hostOnly}.onrender.com${portSuffix}`;
  }
  return `https://${trimmed}`;
}

export type AppTarget = 'customer' | 'owner' | 'both';

export function getAppTarget(): AppTarget {
  const raw = (import.meta.env.VITE_APP_TARGET || 'both').toLowerCase().trim();
  if (raw === 'customer' || raw === 'owner') return raw;
  return 'both';
}

export function getApiBaseOverride(): string {
  if (typeof window === 'undefined') return '';
  try {
    const param = new URLSearchParams(window.location.search).get('api');
    if (param !== null) {
      const normalized = normalizeOrigin(param);
      if (normalized) {
        window.localStorage.setItem(API_BASE_OVERRIDE_KEY, normalized);
      } else {
        window.localStorage.removeItem(API_BASE_OVERRIDE_KEY);
      }
      return normalized;
    }
    return normalizeOrigin(window.localStorage.getItem(API_BASE_OVERRIDE_KEY) || '');
  } catch {
    return '';
  }
}

export function setApiBaseOverride(url: string): string {
  const normalized = normalizeOrigin(url);
  if (typeof window !== 'undefined') {
    try {
      if (normalized) {
        window.localStorage.setItem(API_BASE_OVERRIDE_KEY, normalized);
      } else {
        window.localStorage.removeItem(API_BASE_OVERRIDE_KEY);
      }
    } catch {
      // Ignore storage error
    }
  }
  return normalized;
}

export function getApiBaseUrl(): string {
  const override = getApiBaseOverride();
  if (override) return override;
  return normalizeOrigin(import.meta.env.VITE_API_BASE_URL);
}

export function getConnectedBackendLabel(): string {
  const base = getApiBaseUrl();
  if (base) return base;
  if (typeof window !== 'undefined') return window.location.origin;
  return 'Servidor local';
}

export function getCustomerAppPublicUrl(): string {
  const explicit = normalizeOrigin(import.meta.env.VITE_CUSTOMER_APP_URL);
  if (explicit) return `${explicit}/`;
  const apiBase = getApiBaseUrl();
  if (apiBase) return `${apiBase}/`;
  if (typeof window !== 'undefined') return `${window.location.origin}/`;
  return 'https://casonalojana.app/';
}

export function apiUrl(path: string): string {
  const base = getApiBaseUrl();
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${base}${normalizedPath}`;
}

export function mediaUrl(path: string): string {
  if (!path) return '';
  if (path.startsWith('/media/')) return apiUrl(path);
  return path;
}

export function getOwnerToken(): string {
  if (typeof window === 'undefined') return '';
  return window.sessionStorage.getItem(OWNER_TOKEN_STORAGE_KEY) || '';
}

export function setOwnerToken(token: string): void {
  if (typeof window === 'undefined') return;
  const clean = token.trim();
  if (clean) {
    window.sessionStorage.setItem(OWNER_TOKEN_STORAGE_KEY, clean);
  } else {
    window.sessionStorage.removeItem(OWNER_TOKEN_STORAGE_KEY);
  }
}

export function wsUrl(path = '/ws', includeOwnerToken = false): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = getApiBaseUrl();
  let wsBase: string;
  if (base) {
    wsBase = base.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
  } else if (typeof window !== 'undefined') {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    wsBase = `${protocol}//${window.location.host}`;
  } else {
    wsBase = 'ws://localhost:3000';
  }
  const token = includeOwnerToken ? getOwnerToken() : '';
  if (!token) return `${wsBase}${normalizedPath}`;
  const sep = normalizedPath.includes('?') ? '&' : '?';
  return `${wsBase}${normalizedPath}${sep}token=${encodeURIComponent(token)}`;
}

export function ownerFetch(inputPath: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = getOwnerToken();
  if (token) {
    headers.set('x-owner-token', token);
  }
  return fetch(apiUrl(inputPath), {
    ...init,
    headers,
  });
}

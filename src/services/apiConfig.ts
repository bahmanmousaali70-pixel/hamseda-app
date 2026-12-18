import {Capacitor} from '@capacitor/core';

const SERVER_URL_KEY = 'rmz_cloud_api_base_v1';
const DEFAULT_NATIVE_API_BASE = 'https://tapnfc.ir/refigho-api';
const LEGACY_API_BASES = new Set([
  'https://tapnfc.ir/refigho-api/api-proxy',
  'https://refigho.ai.studio',
  'https://hamseda-app.ai.studio',
  'https://hamseda-app-518643423697.europe-west2.run.app',
  'https://roozhaye-manozari-7.ai.studio',
  'https://hamseda-voice-suite.ai.studio',
  'https://ais-pre-5dqrp6vmbjkluesjlbth6l-737153117526.europe-west2.run.app',
  'https://ais-dev-5dqrp6vmbjkluesjlbth6l-737153117526.europe-west2.run.app',
]);

export function getCloudApiBaseUrl(): string {
  if (!Capacitor.isNativePlatform()) {
    return 'https://tapnfc.ir/refigho-api';
  }
  try {
    const saved = localStorage.getItem(SERVER_URL_KEY)?.trim();
    if (saved) {
      const normalizedSaved = saved.replace(/\/+$/, '');
      if (LEGACY_API_BASES.has(normalizedSaved) || !normalizedSaved.startsWith('https://tapnfc.ir/')) {
        localStorage.setItem(SERVER_URL_KEY, DEFAULT_NATIVE_API_BASE);
        return DEFAULT_NATIVE_API_BASE;
      }
      return normalizedSaved;
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_NATIVE_API_BASE;
}

export function normalizeServerUrl(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function setCloudApiBaseUrl(url: string): string {
  const cleaned = normalizeServerUrl(url);
  try {
    if (cleaned) {
      localStorage.setItem(SERVER_URL_KEY, cleaned);
    } else {
      localStorage.removeItem(SERVER_URL_KEY);
    }
  } catch {
    // ignore
  }
  return cleaned;
}

export function apiUrl(path: string): string {
  const base = getCloudApiBaseUrl();
  if (!base) return path.startsWith('/') ? path : `/${path}`;
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

export function wsUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = getCloudApiBaseUrl();
  if (base) {
    return `${base.replace(/^http(s?):\/\//i, 'ws$1://')}${normalizedPath}`;
  }
  if (typeof window !== 'undefined' && window.location?.host) {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}${normalizedPath}`;
  }
  return normalizedPath;
}

export async function safeReadJsonResponse<T = Record<string, unknown>>(
  res: Response
): Promise<{data: T | null; isHtml: boolean}> {
  try {
    const raw = await res.text();
    const trimmed = raw.trimStart();
    if (!trimmed) {
      return {data: null, isHtml: false};
    }
    if (trimmed.startsWith('<')) {
      return {data: null, isHtml: true};
    }
    return {data: JSON.parse(trimmed) as T, isHtml: false};
  } catch {
    return {data: null, isHtml: false};
  }
}

export async function fetchWithRetry(
  url: string,
  init: RequestInit = {},
  attempts = 3,
  timeoutMs = 15000
): Promise<Response> {
  let lastError: unknown = null;
  for (let i = 0; i < attempts; i++) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let response: Response;
      try {
        response = await fetch(url, {...init, signal: controller.signal});
      } finally {
        clearTimeout(timer);
      }
      if (![502, 503, 504].includes(response.status) || i === attempts - 1) return response;
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    if (i < attempts - 1) await new Promise((r) => setTimeout(r, 450 * (i + 1)));
  }
  throw lastError instanceof Error ? lastError : new Error('Failed to fetch');
}

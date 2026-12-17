import 'dotenv/config';
import {execFile} from 'child_process';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import {fileURLToPath} from 'url';
import {Readable} from 'stream';
import {GoogleGenAI, ThinkingLevel, Type} from '@google/genai';
import {MsEdgeTTS, OUTPUT_FORMAT} from 'msedge-tts';
import {createAndroidGoogleAuthHandlers} from './src/server/androidGoogleAuth.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const androidGoogleAuth = createAndroidGoogleAuthHandlers({
  getFirebaseConfig: () => firebaseAppletConfig,
  getFirestoreAdminAccessToken,
});

// Intercept Android Chrome Custom Tabs OAuth callbacks (identified via sealed HttpOnly cookie)
// while passing standard Web Firebase popup/redirect requests through unchanged.
app.use('/__/auth', androidGoogleAuth.authCallbackMiddleware);

// Firebase Auth same-origin helper proxy. The web app uses refigho.ai.studio
// as authDomain so OAuth state/iframe storage stays first-party in Chrome.
app.use('/__/auth', async (req, res, next) => {
  try {
    const authPath = req.originalUrl;
    const upstreamUrl = 'https://modified-transport-wv0ns.firebaseapp.com' + authPath;
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) {
      if (value === undefined || ['host', 'connection', 'content-length'].includes(name.toLowerCase())) continue;
      headers.set(name, Array.isArray(value) ? value.join(', ') : String(value));
    }
    const method = req.method.toUpperCase();
    const body = method === 'GET' || method === 'HEAD'
      ? undefined
      : await new Promise<Buffer>((resolve, reject) => {
          const chunks: Buffer[] = [];
          req.on('data', (chunk: Buffer | string) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
          req.on('end', () => resolve(Buffer.concat(chunks)));
          req.on('error', reject);
        });
    const upstream = await fetch(upstreamUrl, {
      method,
      headers,
      body: body as BodyInit | undefined,
      redirect: 'manual',
      signal: AbortSignal.timeout(20000),
    });
    res.status(upstream.status);
    upstream.headers.forEach((value, name) => {
      if (['transfer-encoding', 'connection', 'content-encoding', 'content-length'].includes(name.toLowerCase())) return;
      if (name.toLowerCase() === 'location') {
        res.setHeader(name, value.replace(
          'https://modified-transport-wv0ns.firebaseapp.com',
          'https://refigho.ai.studio'
        ));
      } else if (name.toLowerCase() !== 'set-cookie') {
        res.setHeader(name, value);
      }
    });
    const setCookies = (upstream.headers as Headers & {getSetCookie?: () => string[]}).getSetCookie?.() || [];
    if (setCookies.length) {
      res.setHeader('Set-Cookie', setCookies.map((cookie) =>
        cookie.replace(/;\s*Domain=modified-transport-wv0ns\.firebaseapp\.com/ig, '')
      ));
    }
    const responseBody = Buffer.from(await upstream.arrayBuffer());
    res.end(responseBody);
  } catch (error) {
    next(error);
  }
});

app.use(express.json({limit: '2mb'}));
const CORS_ALLOWED_ORIGINS = new Set([
  'https://refigho.ai.studio',
  'https://localhost',
  'capacitor://localhost',
  'http://localhost',
  ...(process.env.APP_URL ? [process.env.APP_URL.replace(/\/$/, '')] : []),
]);
app.use('/api', (req, res, next) => {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
  if (origin && CORS_ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Wallet-Token, X-Coin-Receipt');
  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }
  next();
});

const sensitiveRateBuckets = new Map<string, {count: number; resetAt: number}>();
app.use(['/api/myket/intent', '/api/myket/verify', '/api/wallet/bootstrap', '/api/wallet/spend'], (req, res, next) => {
  const key = `${req.path}:${req.ip || 'unknown'}`;
  const now = Date.now();
  const bucket = sensitiveRateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    sensitiveRateBuckets.set(key, {count: 1, resetAt: now + 60_000});
  } else if (++bucket.count > 30) {
    res.status(429).json({error: 'درخواست‌ها بیش از حد مجاز است؛ یک دقیقه دیگر تلاش کنید.'});
    return;
  }
  if (sensitiveRateBuckets.size > 5000) {
    for (const [k, v] of sensitiveRateBuckets) if (v.resetAt <= now) sensitiveRateBuckets.delete(k);
  }
  next();
});

app.get('/api/auth/google/launch', androidGoogleAuth.launchHandler);
app.post('/api/auth/google/exchange', androidGoogleAuth.exchangeHandler);

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getTtsAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getAlphaAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1alpha',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// Refigho update proxy: mobile clients use this host instead of connecting directly to GitHub.
const REFIGHL0_UPDATE_REPO = 'bahmanmousaali70-pixel/hamseda-app';
const REFIGHL0_GITHUB_HEADERS = {
  Accept: 'application/vnd.github+json',
  'User-Agent': 'Refigho-Update-Proxy/1.0',
  'X-GitHub-Api-Version': '2022-11-28',
};

app.get('/api/updates/releases', async (_req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
  try {
    const upstream = await fetch(`https://api.github.com/repos/${REFIGHL0_UPDATE_REPO}/releases?per_page=100&page=1`, {
      headers: REFIGHL0_GITHUB_HEADERS,
      signal: AbortSignal.timeout(20000),
    });
    if (!upstream.ok) {
      res.status(upstream.status).json({ error: 'update_metadata_upstream_failed', status: upstream.status });
      return;
    }
    const releases = await upstream.json() as Array<{assets?: Array<{id?: number; browser_download_url?: string}>}>;
    const publicBase = 'https://refigho.ai.studio';
    for (const release of releases) {
      for (const asset of release.assets || []) {
        if (Number.isSafeInteger(asset.id) && (asset.id || 0) > 0) {
          asset.browser_download_url = `${publicBase}/api/updates/assets/${asset.id}`;
        }
      }
    }
    res.json(releases);
  } catch (error) {
    res.status(502).json({ error: 'update_metadata_unavailable', message: error instanceof Error ? error.message : 'upstream error' });
  }
});

app.get('/api/updates/assets/:assetId', async (req, res) => {
  const assetId = req.params.assetId;
  if (!/^\d{1,20}$/.test(assetId)) {
    res.status(400).json({ error: 'invalid_asset_id' });
    return;
  }
  try {
    const headers: Record<string, string> = { ...REFIGHL0_GITHUB_HEADERS, Accept: 'application/octet-stream' };
    const range = req.header('range');
    if (range && /^bytes=\d+-\d*$/.test(range)) headers.Range = range;
    const upstream = await fetch(`https://api.github.com/repos/${REFIGHL0_UPDATE_REPO}/releases/assets/${assetId}`, {
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(180000),
    });
    if (!upstream.ok || !upstream.body) {
      res.status(upstream.status || 502).json({ error: 'update_asset_upstream_failed', status: upstream.status });
      return;
    }
    for (const name of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified']) {
      const value = upstream.headers.get(name);
      if (value) res.setHeader(name, value);
    }
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.status(upstream.status);
    Readable.fromWeb(upstream.body as import('stream/web').ReadableStream).pipe(res);
  } catch (error) {
    if (!res.headersSent) res.status(502).json({ error: 'update_asset_unavailable', message: error instanceof Error ? error.message : 'upstream error' });
    else res.destroy(error instanceof Error ? error : undefined);
  }
});

app.get('/api/health', (_req, res) => {
  const hasKey = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY');
  res.json({ok: true, aiReady: hasKey});
});

// ---- Authoritative Coin Wallet & 10s Sponsor Ad Session Security Engine ----
interface FirebaseAppletConfig {
  projectId?: string;
  apiKey?: string;
  firestoreDatabaseId?: string;
}

const firebaseAppletConfig: FirebaseAppletConfig = (() => {
  try {
    const raw = fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf8');
    return JSON.parse(raw) as FirebaseAppletConfig;
  } catch {
    return {};
  }
})();

const WALLET_HMAC_KEY: Buffer | null = process.env.WALLET_SIGNING_SECRET?.trim()
  ? Buffer.from(process.env.WALLET_SIGNING_SECRET.trim(), 'utf8')
  : null;

function requireWalletSigningKey(): Buffer {
  if (!WALLET_HMAC_KEY || WALLET_HMAC_KEY.length < 32) {
    throw new Error('WALLET_SIGNING_SECRET پایدار و حداقل ۳۲ کاراکتری روی سرور تنظیم نشده است.');
  }
  return WALLET_HMAC_KEY;
}

const SERVER_STARTER_COINS = 50;
const SERVER_DAILY_BONUS_COINS = 10;
const SERVER_MAX_WALLET_COINS = 1_000_000;
const SERVER_AD_MAX_PER_WINDOW = 5;
const SERVER_AD_WINDOW_MS = 24 * 60 * 60 * 1000; // rolling 24 hours
const SERVER_AD_MIN_GAP_MS = 3 * 60 * 60 * 1000; // minimum 3 hours between completions

const SERVER_COIN_COSTS: Record<string, {cost: number; label: string}> = {
  ai_morning_message: {cost: 5, label: 'تولید پیام روز هوشمند'},
  ai_special_message: {cost: 5, label: 'ساخت پیام مناسبتی هوشمند'},
  ai_movies_discover: {cost: 5, label: 'پیشنهادگر هوشمند فیلم و سریال'},
  ai_music_discover: {cost: 5, label: 'جستجوی آنلاین پلی‌لیست موسیقی'},
  ai_assistant_online: {cost: 3, label: 'پرسش‌وپاسخ آنلاین دستیار هوشمند'},
  ai_studio_voice: {cost: 5, label: 'ساخت صدای استودیویی فارسی'},
  ai_phonetic: {cost: 2, label: 'تحلیل هوشمند تلفظ دوزبانه'},
};

interface AuthoritativeWalletRecord {
  coins: number;
  firestoreUpdateTime?: string;
  dbVersion?: number;
  legacyMyketImported?: boolean;
  lastDailyDate: string;
  adsWatched: number;
  nonce: string;
  lastClaimAt: number;
  recentAdClaims: number[];
  claimedSocialMissions: string[];
}

interface SignedWalletTokenPayload {
  v: 1;
  uid: string;
  coins: number;
  lastDailyDate: string;
  adsWatched: number;
  nonce: string;
  claims?: number[];
  socialClaims?: string[];
  iat: number;
  exp?: number;
}

interface AdQuotaInfo {
  usedInWindow: number;
  maxPerWindow: number;
  remainingInWindow: number;
  windowHours: number;
  nextAvailableAt: number | null;
  remainingMs: number;
}

interface AdViewSessionRecord {
  sessionId: string;
  uid: string;
  adId: string;
  rewardCoins: number;
  durationSeconds: number;
  minClaimAt: number;
  expiresAt: number;
  claimed: boolean;
}

type SocialMissionId = 'instagram_tapnfc' | 'bale_tapnfc';

const SERVER_SOCIAL_MISSIONS: Record<
  SocialMissionId,
  {
    id: SocialMissionId;
    platform: 'instagram' | 'bale';
    title: string;
    rewardCoins: number;
    minAwaySeconds: number;
  }
> = {
  instagram_tapnfc: {
    id: 'instagram_tapnfc',
    platform: 'instagram',
    title: 'بازدید صفحه اینستاگرام TapNFC',
    rewardCoins: 150,
    minAwaySeconds: 0,
  },
  bale_tapnfc: {
    id: 'bale_tapnfc',
    platform: 'bale',
    title: 'بازدید کانال رسمی بله TapNFC',
    rewardCoins: 150,
    minAwaySeconds: 0,
  },
};

interface SocialMissionSessionRecord {
  sessionId: string;
  uid: string;
  missionId: SocialMissionId;
  rewardCoins: number;
  minClaimAt: number;
  expiresAt: number;
  claimed: boolean;
}

interface SpendReceiptRecord {
  uid: string;
  feature: string;
  exp: number;
}

const verifiedIdTokenCache = new Map<string, {uid: string; exp: number}>();
const serverWalletsByUid = new Map<string, AuthoritativeWalletRecord>();
const adSessionsMap = new Map<string, AdViewSessionRecord>();
const socialSessionsMap = new Map<string, SocialMissionSessionRecord>();
const validSpendReceipts = new Map<string, SpendReceiptRecord>();
const spendIdempotencyCache = new Map<string, {exp: number; body: Record<string, unknown>}>();

function signHmacPayload(payload: object): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', requireWalletSigningKey()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyHmacPayload<T>(token: unknown): T | null {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig || encoded.length > 4096 || sig.length > 256) return null;
  const expectedSig = crypto.createHmac('sha256', requireWalletSigningKey()).update(encoded).digest();
  let actualSig: Buffer;
  try {
    actualSig = Buffer.from(sig, 'base64url');
  } catch {
    return null;
  }
  if (actualSig.length !== expectedSig.length || !crypto.timingSafeEqual(actualSig, expectedSig)) {
    return null;
  }
  try {
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

function getServerTodayDateKey(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Tehran'}).format(new Date());
  } catch {
    const now = new Date();
    return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-${String(now.getUTCDate()).padStart(2, '0')}`;
  }
}

function pruneAdClaims(claims: unknown, now = Date.now()): number[] {
  if (!Array.isArray(claims)) return [];
  const cutoff = now - SERVER_AD_WINDOW_MS;
  return claims
    .filter((ts): ts is number => typeof ts === 'number' && Number.isFinite(ts) && ts > cutoff && ts <= now + 60000)
    .sort((a, b) => a - b)
    .slice(-10);
}

function getAdQuotaInfo(state: AuthoritativeWalletRecord, now = Date.now()): AdQuotaInfo {
  state.recentAdClaims = pruneAdClaims(state.recentAdClaims, now);
  const usedInWindow = state.recentAdClaims.length;
  const remainingInWindow = Math.max(0, SERVER_AD_MAX_PER_WINDOW - usedInWindow);
  const quotaBlockingTimestamp =
    remainingInWindow === 0 && state.recentAdClaims.length >= SERVER_AD_MAX_PER_WINDOW
      ? state.recentAdClaims[state.recentAdClaims.length - SERVER_AD_MAX_PER_WINDOW]
      : null;
  const quotaAvailableAt = quotaBlockingTimestamp !== null
    ? quotaBlockingTimestamp + SERVER_AD_WINDOW_MS
    : 0;
  const minGapAvailableAt = state.lastClaimAt > 0
    ? state.lastClaimAt + SERVER_AD_MIN_GAP_MS
    : 0;
  const blockedUntil = Math.max(
    quotaAvailableAt > now ? quotaAvailableAt : 0,
    minGapAvailableAt > now ? minGapAvailableAt : 0
  );
  const nextAvailableAt = blockedUntil || null;
  const remainingMs = blockedUntil ? blockedUntil - now : 0;
  return {
    usedInWindow,
    maxPerWindow: SERVER_AD_MAX_PER_WINDOW,
    remainingInWindow,
    windowHours: 24,
    nextAvailableAt,
    remainingMs,
  };
}

function formatCooldownPersian(remainingMs: number): string {
  const totalMinutes = Math.max(1, Math.ceil(remainingMs / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  const fa = (n: number) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
  if (hours > 0 && mins > 0) return `${fa(hours)} ساعت و ${fa(mins)} دقیقه`;
  if (hours > 0) return `${fa(hours)} ساعت`;
  return `${fa(mins)} دقیقه`;
}

function normalizeSocialClaims(claims: unknown): SocialMissionId[] {
  if (!Array.isArray(claims)) return [];
  const valid = new Set<SocialMissionId>();
  for (const item of claims) {
    if (typeof item === 'string' && item in SERVER_SOCIAL_MISSIONS) {
      valid.add(item as SocialMissionId);
    }
  }
  return Array.from(valid);
}

function buildWalletResponse(uid: string, state: AuthoritativeWalletRecord) {
  const adQuota = getAdQuotaInfo(state);
  const payload: SignedWalletTokenPayload = {
    v: 1,
    uid,
    coins: state.coins,
    lastDailyDate: state.lastDailyDate,
    adsWatched: state.adsWatched,
    nonce: state.nonce,
    claims: state.recentAdClaims,
    socialClaims: state.claimedSocialMissions,
    iat: Date.now(),
    exp: Date.now() + 180 * 24 * 60 * 60 * 1000,
  };
  return {
    wallet: {
      coins: state.coins,
      lastDailyBonusDate: state.lastDailyDate,
      totalAdsWatched: state.adsWatched,
      adQuota,
      claimedSocialMissions: state.claimedSocialMissions,
    },
    walletToken: signHmacPayload(payload),
  };
}

interface FirestoreRestDocument {
  name?: string;
  updateTime?: string;
  fields?: Record<string, any>;
}

let firestoreAccessTokenCache: {token: string; expiresAt: number} | null = null;

function firestoreDocumentName(documentPath: string): string {
  const projectId = firebaseAppletConfig.projectId;
  const databaseId = firebaseAppletConfig.firestoreDatabaseId || '(default)';
  if (!projectId) throw new Error('شناسه پروژه فایربیس برای کیف پول تنظیم نشده است.');
  return 'projects/' + projectId + '/databases/' + databaseId + '/documents/' + documentPath;
}

function firestoreDocumentUrl(documentPath: string): string {
  return 'https://firestore.googleapis.com/v1/' + firestoreDocumentName(documentPath);
}

async function getFirestoreAdminAccessToken(): Promise<string> {
  if (firestoreAccessTokenCache && firestoreAccessTokenCache.expiresAt > Date.now() + 60000) {
    return firestoreAccessTokenCache.token;
  }
  const response = await fetch(
    'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
    {headers: {'Metadata-Flavor': 'Google'}, signal: AbortSignal.timeout(4000)}
  );
  if (!response.ok) throw new Error('هویت سرویس Cloud Run برای دسترسی امن به فایراستور در دسترس نیست.');
  const data = await response.json() as {access_token?: string; expires_in?: number};
  if (!data.access_token) throw new Error('توکن دسترسی فایراستور از Cloud Run دریافت نشد.');
  firestoreAccessTokenCache = {
    token: data.access_token,
    expiresAt: Date.now() + Math.max(60, Number(data.expires_in || 3600)) * 1000,
  };
  return data.access_token;
}

async function readFirestoreDocument(documentPath: string): Promise<FirestoreRestDocument | null> {
  const token = await getFirestoreAdminAccessToken();
  const response = await fetch(firestoreDocumentUrl(documentPath), {
    headers: {Authorization: 'Bearer ' + token},
    signal: AbortSignal.timeout(8000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('خواندن کیف پول پایدار از فایراستور ناموفق بود (' + response.status + ').');
  return await response.json() as FirestoreRestDocument;
}

function firestoreWalletFields(state: AuthoritativeWalletRecord): Record<string, any> {
  return {
    coins: {integerValue: String(state.coins)},
    lastDailyDate: {stringValue: state.lastDailyDate},
    adsWatched: {integerValue: String(state.adsWatched)},
    nonce: {stringValue: state.nonce},
    lastClaimAt: {integerValue: String(state.lastClaimAt)},
    recentAdClaims: {arrayValue: {values: state.recentAdClaims.map((v) => ({integerValue: String(v)}))}},
    claimedSocialMissions: {arrayValue: {values: state.claimedSocialMissions.map((v) => ({stringValue: v}))}},
    updatedAt: {timestampValue: new Date().toISOString()},
  };
}

function walletFromFirestore(doc: FirestoreRestDocument): AuthoritativeWalletRecord {
  const fields = doc.fields || {};
  const numberField = (key: string, fallback: number) => {
    const raw = fields[key]?.integerValue ?? fields[key]?.doubleValue;
    const value = Number(raw);
    return Number.isFinite(value) ? value : fallback;
  };
  const arrayValues = (key: string) => fields[key]?.arrayValue?.values || [];
  return {
    coins: Math.max(0, Math.min(SERVER_MAX_WALLET_COINS, Math.round(numberField('coins', SERVER_STARTER_COINS)))),
    lastDailyDate: typeof fields.lastDailyDate?.stringValue === 'string' ? fields.lastDailyDate.stringValue : getServerTodayDateKey(),
    adsWatched: Math.max(0, Math.round(numberField('adsWatched', 0))),
    nonce: typeof fields.nonce?.stringValue === 'string' ? fields.nonce.stringValue : crypto.randomBytes(12).toString('hex'),
    lastClaimAt: Math.max(0, numberField('lastClaimAt', 0)),
    recentAdClaims: arrayValues('recentAdClaims').map((v: any) => Number(v.integerValue)).filter((v: number) => Number.isFinite(v)),
    claimedSocialMissions: arrayValues('claimedSocialMissions').map((v: any) => v.stringValue).filter((v: any) => typeof v === 'string'),
    firestoreUpdateTime: doc.updateTime,
  };
}

class TapNfcInternalError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'TapNfcInternalError';
    this.status = status;
    this.code = code;
  }
}

async function tapNfcInternalRequest<T>(
  path: string,
  payload: Record<string, unknown>
): Promise<T> {
  const secret = process.env.WALLET_SIGNING_SECRET?.trim();
  if (!secret || secret.length < 32) throw new Error('کلید ارتباط امن با سرور TapNFC تنظیم نشده است.');
  const body = JSON.stringify(payload);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = crypto.createHmac('sha256', secret).update(timestamp + '.' + body).digest('hex');
  const response = await fetch('https://tapnfc.ir/refigho-api' + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Refigho-Timestamp': timestamp,
      'X-Refigho-Signature': signature,
    },
    body,
    signal: AbortSignal.timeout(10000),
  });
  const data = await response.json().catch(() => ({})) as T & {error?: string; code?: string};
  if (!response.ok) {
    throw new TapNfcInternalError(data.error || 'ارتباط امن با سرور TapNFC ناموفق بود (' + response.status + ').', response.status, data.code);
  }
  return data;
}

function tapNfcWalletEnabled(): boolean {
  return process.env.TAPNFC_WALLET_API_ENABLED?.trim().toLowerCase() === 'true';
}

async function readWalletFromTapNfc(uid: string): Promise<AuthoritativeWalletRecord | null> {
  const result = await tapNfcInternalRequest<{
    found?: boolean;
    wallet?: {
      coins?: number; lastDailyDate?: string; adsWatched?: number; nonce?: string;
      recentAdClaims?: number[]; claimedSocialMissions?: string[]; version?: number;
      legacyMyketImported?: boolean;
    };
  }>('/internal/wallet/read', {uid});
  if (!result.found || !result.wallet) return null;
  const w = result.wallet;
  const claims = Array.isArray(w.recentAdClaims) ? w.recentAdClaims.map(Number).filter(Number.isFinite) : [];
  return {
    coins: Math.max(0, Math.min(SERVER_MAX_WALLET_COINS, Math.round(Number(w.coins || 0)))),
    lastDailyDate: typeof w.lastDailyDate === 'string' ? w.lastDailyDate : getServerTodayDateKey(),
    adsWatched: Math.max(0, Math.round(Number(w.adsWatched || 0))),
    nonce: typeof w.nonce === 'string' ? w.nonce : crypto.randomBytes(12).toString('hex'),
    lastClaimAt: claims.length ? claims[claims.length - 1] : 0,
    recentAdClaims: claims,
    claimedSocialMissions: normalizeSocialClaims(w.claimedSocialMissions),
    dbVersion: Math.max(1, Math.round(Number(w.version || 1))),
    legacyMyketImported: Boolean(w.legacyMyketImported),
  };
}

async function persistWalletToTapNfc(
  uid: string,
  state: AuthoritativeWalletRecord,
  sourceType: string = 'admin_adjustment',
  sourceId: string = crypto.randomUUID()
): Promise<void> {
  const result = await tapNfcInternalRequest<{
    ok?: boolean;
    wallet?: {version?: number; coins?: number};
  }>('/internal/wallet/commit', {
    uid,
    expectedVersion: state.dbVersion ?? 0,
    sourceType,
    sourceId,
    state: {
      coins: state.coins,
      lastDailyDate: state.lastDailyDate,
      adsWatched: state.adsWatched,
      nonce: state.nonce,
      recentAdClaims: state.recentAdClaims,
      claimedSocialMissions: state.claimedSocialMissions,
    },
  });
  if (!result.ok || !result.wallet) throw new Error('ذخیره کیف پول روی سرور داخلی تأیید نشد.');
  state.dbVersion = Math.max(1, Number(result.wallet.version || state.dbVersion || 1));
}

async function persistWalletToFirestore(uid: string, state: AuthoritativeWalletRecord): Promise<void> {
  const token = await getFirestoreAdminAccessToken();
  const documentPath = 'refighoWallets/' + encodeURIComponent(uid);
  const projectId = firebaseAppletConfig.projectId!;
  const databaseId = firebaseAppletConfig.firestoreDatabaseId || '(default)';
  const response = await fetch(
    'https://firestore.googleapis.com/v1/projects/' + encodeURIComponent(projectId) +
    '/databases/' + encodeURIComponent(databaseId) + '/documents:commit',
    {
      method: 'POST',
      headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'},
      body: JSON.stringify({writes: [{
        update: {name: firestoreDocumentName(documentPath), fields: firestoreWalletFields(state)},
        currentDocument: state.firestoreUpdateTime ? {updateTime: state.firestoreUpdateTime} : {exists: false},
      }]}),
      signal: AbortSignal.timeout(10000),
    }
  );
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(response.status === 409 || response.status === 412
      ? 'کیف پول هم‌زمان در دستگاه دیگری تغییر کرد؛ لطفاً دوباره تلاش کنید.'
      : 'ذخیره امن کیف پول در فایراستور ناموفق بود (' + response.status + '): ' + detail.slice(0, 120));
  }
  const committed = await response.json().catch(() => ({})) as {writeResults?: Array<{updateTime?: string}>};
  state.firestoreUpdateTime = committed.writeResults?.[0]?.updateTime;
  if (!state.firestoreUpdateTime) {
    const saved = await readFirestoreDocument(documentPath);
    state.firestoreUpdateTime = saved?.updateTime;
  }
}

async function persistAuthoritativeWallet(
  uid: string,
  state: AuthoritativeWalletRecord,
  sourceType: string = 'admin_adjustment',
  sourceId?: string
): Promise<void> {
  if (tapNfcWalletEnabled()) {
    await persistWalletToTapNfc(uid, state, sourceType, sourceId || crypto.randomUUID());
    return;
  }
  await persistWalletToFirestore(uid, state);
}

const DEFAULT_MYKET_COIN_PACKS = [
  {sku: 'refigho_coins_100', coins: 100, title: 'بسته ۱۰۰ سکه'},
  {sku: 'refigho_coins_300', coins: 300, title: 'بسته ۳۰۰ سکه'},
  {sku: 'refigho_coins_700', coins: 700, title: 'بسته ۷۰۰ سکه'},
  {sku: 'refigho_coins_1500', coins: 1500, title: 'بسته ۱۵۰۰ سکه'},
] as const;

type MyketCampaignProduct = {
  sku: string;
  campaignId: 'starter' | 'standard' | 'featured' | 'exclusive';
  title: string;
  durationDays: number;
  packageTier: 'starter' | 'standard' | 'featured' | 'exclusive';
  priority: number;
  rewardCoins: number;
  priceLabel: string;
};

type MyketCampaignOrderDetails = {
  brandName: string;
  adTitle: string;
  description: string;
  targetUrl: string;
  imageUrl: string;
  contactName: string;
  contactPhone: string;
};

const DEFAULT_MYKET_CAMPAIGNS: MyketCampaignProduct[] = [
  {sku: 'refigho_campaign_starter_7d', campaignId: 'starter', title: 'تبلیغ آزمایشی ۱ روزه', durationDays: 1, packageTier: 'starter', priority: 3, rewardCoins: 0, priceLabel: '۱۴۹٬۰۰۰ تومان'},
  {sku: 'refigho_campaign_standard_30d', campaignId: 'standard', title: 'تبلیغ اقتصادی ۷ روزه', durationDays: 7, packageTier: 'standard', priority: 5, rewardCoins: 0, priceLabel: '۵۹۰٬۰۰۰ تومان'},
  {sku: 'refigho_campaign_featured_30d', campaignId: 'featured', title: 'تبلیغ ویژه ۱۴ روزه', durationDays: 14, packageTier: 'featured', priority: 8, rewardCoins: 0, priceLabel: '۹۹۰٬۰۰۰ تومان'},
  {sku: 'refigho_campaign_exclusive_30d', campaignId: 'exclusive', title: 'اسپانسر انحصاری ۳۰ روزه', durationDays: 30, packageTier: 'exclusive', priority: 10, rewardCoins: 0, priceLabel: '۱٬۷۹۰٬۰۰۰ تومان'},
];

function getMyketCampaignProducts(): MyketCampaignProduct[] {
  try {
    const raw = process.env.MYKET_CAMPAIGN_PRODUCTS?.trim();
    const parsed = raw ? JSON.parse(raw) : DEFAULT_MYKET_CAMPAIGNS;
    if (!Array.isArray(parsed)) return [];
    const allowed = new Set(['starter', 'standard', 'featured', 'exclusive']);
    return parsed.filter((item: any) =>
      item && typeof item.sku === 'string' && /^[a-zA-Z0-9_.-]{1,64}$/.test(item.sku) &&
      allowed.has(item.campaignId) && allowed.has(item.packageTier) &&
      Number.isInteger(item.durationDays) && item.durationDays >= 1 && item.durationDays <= 365 &&
      Number.isInteger(item.priority) && item.priority >= 1 && item.priority <= 10 &&
      Number.isInteger(item.rewardCoins) && item.rewardCoins >= 0 && item.rewardCoins <= 500
    ).map((item: any) => ({
      sku: item.sku,
      campaignId: item.campaignId,
      title: typeof item.title === 'string' && item.title.trim() ? item.title.trim().slice(0, 100) : 'کمپین تبلیغاتی',
      durationDays: item.durationDays,
      packageTier: item.packageTier,
      priority: item.priority,
      rewardCoins: item.rewardCoins,
      priceLabel: typeof item.priceLabel === 'string' && item.priceLabel.trim()
        ? item.priceLabel.trim().slice(0, 40)
        : ({starter: '۱۴۹٬۰۰۰ تومان', standard: '۵۹۰٬۰۰۰ تومان', featured: '۹۹۰٬۰۰۰ تومان', exclusive: '۱٬۷۹۰٬۰۰۰ تومان'} as Record<string, string>)[item.campaignId],
    }));
  } catch {
    return [];
  }
}

function normalizeMyketCampaignOrderDetails(raw: unknown): MyketCampaignOrderDetails | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const clean = (key: string, max: number) => typeof value[key] === 'string' ? value[key].trim().slice(0, max) : '';
  const details: MyketCampaignOrderDetails = {
    brandName: clean('brandName', 80),
    adTitle: clean('adTitle', 100),
    description: clean('description', 500),
    targetUrl: clean('targetUrl', 500),
    imageUrl: clean('imageUrl', 800),
    contactName: clean('contactName', 80),
    contactPhone: clean('contactPhone', 30),
  };
  if (details.brandName.length < 2 || details.adTitle.length < 2 ||
      details.description.length < 10 || details.targetUrl.length < 8 ||
      details.contactName.length < 2 || details.contactPhone.length < 7) return null;
  try {
    const target = new URL(details.targetUrl);
    if (target.protocol !== 'https:') return null;
    if (details.imageUrl) {
      const image = new URL(details.imageUrl);
      if (image.protocol !== 'https:') return null;
    }
  } catch {
    return null;
  }
  return details;
}

async function createVerifiedMyketCampaignOrder(
  uid: string,
  campaign: MyketCampaignProduct,
  purchase: Record<string, any>,
  details: MyketCampaignOrderDetails
): Promise<{orderId: string; alreadySubmitted: boolean}> {
  const purchaseToken = typeof purchase.token === 'string' ? purchase.token :
    typeof purchase.purchaseToken === 'string' ? purchase.purchaseToken : '';
  if (!purchaseToken || purchaseToken.length > 4096) throw new Error('توکن خرید کمپین مایکت معتبر نیست.');
  const tokenHash = crypto.createHash('sha256').update(purchaseToken).digest('hex');
  const orderId = 'sponsor_' + tokenHash.slice(0, 20);
  const secret = process.env.WALLET_SIGNING_SECRET?.trim();
  if (!secret || secret.length < 32) throw new Error('کلید ارتباط امن با سرور TapNFC تنظیم نشده است.');
  const payload = {
    uid,
    orderId,
    sku: campaign.sku,
    campaignId: campaign.campaignId,
    title: campaign.title,
    priceLabel: campaign.priceLabel,
    durationDays: campaign.durationDays,
    packageTier: campaign.packageTier,
    brandName: details.brandName,
    adTitle: details.adTitle,
    description: details.description,
    targetUrl: details.targetUrl,
    imageUrl: details.imageUrl,
    contactName: details.contactName,
    contactPhone: details.contactPhone,
    purchaseTokenHash: tokenHash,
    receiptSha256: crypto.createHash('sha256').update(JSON.stringify(purchase)).digest('hex'),
  };
  const body = JSON.stringify(payload);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = crypto.createHmac('sha256', secret).update(timestamp + '.' + body).digest('hex');
  const response = await fetch('https://tapnfc.ir/refigho-api/internal/myket/campaign-order', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Refigho-Timestamp': timestamp,
      'X-Refigho-Signature': signature,
    },
    body,
    signal: AbortSignal.timeout(10000),
  });
  const result = await response.json().catch(() => ({})) as {ok?: boolean; orderId?: string; alreadySubmitted?: boolean; error?: string};
  if (!response.ok || result.ok !== true || !result.orderId) {
    throw new Error(result.error || 'ثبت سفارش تبلیغاتی روی سرور داخلی ناموفق بود (' + response.status + ').');
  }
  return {orderId: result.orderId, alreadySubmitted: Boolean(result.alreadySubmitted)};
}

function getMyketCoinPacks(): Array<{sku: string; coins: number; title: string}> {
  try {
    // The environment variable can override the starter catalog after the
    // matching consumable products have been created in the Myket console.
    const raw = process.env.MYKET_COIN_PACKS?.trim();
    const parsed = raw ? JSON.parse(raw) : DEFAULT_MYKET_COIN_PACKS;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item: any) =>
      item && typeof item.sku === 'string' && /^[a-zA-Z0-9_.-]{1,64}$/.test(item.sku) &&
      Number.isInteger(item.coins) && item.coins > 0 && item.coins <= 50000
    ).map((item: any) => ({
      sku: item.sku,
      coins: item.coins,
      title: typeof item.title === 'string' && item.title.trim() ? item.title.trim().slice(0, 80) : item.coins + ' سکه',
    }));
  } catch {
    return [];
  }
}

function requireStableMyketConfiguration(): void {
  if (!process.env.WALLET_SIGNING_SECRET || process.env.WALLET_SIGNING_SECRET.trim().length < 32) {
    throw new Error('WALLET_SIGNING_SECRET پایدار و حداقل ۳۲ کاراکتری روی سرور تنظیم نشده است.');
  }
  if (!process.env.MYKET_IAB_PUBLIC_KEY?.trim()) {
    throw new Error('کلید عمومی مایکت در محیط امن سرور تنظیم نشده است.');
  }
  if (!firebaseAppletConfig.projectId) {
    throw new Error('پروژه فایربیس برای ثبت تراکنش تنظیم نشده است.');
  }
}

function verifyMyketRsaSignature(originalJson: string, signature: string): boolean {
  try {
    const rawKey = process.env.MYKET_IAB_PUBLIC_KEY!.trim();
    const publicKey = rawKey.includes('BEGIN PUBLIC KEY')
      ? crypto.createPublicKey(rawKey)
      : crypto.createPublicKey({key: Buffer.from(rawKey, 'base64'), format: 'der', type: 'spki'});
    const verifier = crypto.createVerify('RSA-SHA1');
    verifier.update(originalJson, 'utf8');
    verifier.end();
    return verifier.verify(publicKey, signature, 'base64');
  } catch {
    return false;
  }
}

async function creditVerifiedMyketPurchase(
  uid: string,
  sku: string,
  purchase: Record<string, any>
): Promise<{wallet: AuthoritativeWalletRecord; alreadyCredited: boolean}> {
  const purchaseToken = typeof purchase.token === 'string' ? purchase.token :
    typeof purchase.purchaseToken === 'string' ? purchase.purchaseToken : '';
  if (!purchaseToken || purchaseToken.length > 4096) throw new Error('توکن خرید مایکت معتبر نیست.');
  const tokenHash = crypto.createHash('sha256').update(purchaseToken).digest('hex');
  if (tapNfcWalletEnabled()) {
    await resolveOrInitWallet(uid);
    const result = await tapNfcInternalRequest<{
      ok?: boolean;
      alreadyCredited?: boolean;
      wallet?: {
        coins?: number; lastDailyDate?: string; adsWatched?: number; nonce?: string;
        recentAdClaims?: number[]; claimedSocialMissions?: string[]; version?: number;
      };
    }>('/internal/wallet/myket-credit', {
      uid,
      sku,
      coins: Number(purchase.__creditCoins),
      purchaseTokenHash: tokenHash,
      myketOrderId: typeof purchase.orderId === 'string' ? purchase.orderId : '',
      purchaseTime: Number(purchase.purchaseTime || purchase.purchaseTimeMillis || 0),
      receiptSha256: crypto.createHash('sha256').update(JSON.stringify(purchase)).digest('hex'),
    });
    if (!result.ok || !result.wallet) throw new Error('ثبت خرید مایکت در کیف پول سرور داخلی تأیید نشد.');
    const w = result.wallet;
    const claims = Array.isArray(w.recentAdClaims) ? w.recentAdClaims.map(Number).filter(Number.isFinite) : [];
    const state: AuthoritativeWalletRecord = {
      coins: Math.max(0, Math.min(SERVER_MAX_WALLET_COINS, Math.round(Number(w.coins || 0)))),
      lastDailyDate: typeof w.lastDailyDate === 'string' ? w.lastDailyDate : getServerTodayDateKey(),
      adsWatched: Math.max(0, Math.round(Number(w.adsWatched || 0))),
      nonce: typeof w.nonce === 'string' ? w.nonce : crypto.randomBytes(12).toString('hex'),
      lastClaimAt: claims.length ? claims[claims.length - 1] : 0,
      recentAdClaims: claims,
      claimedSocialMissions: normalizeSocialClaims(w.claimedSocialMissions),
      dbVersion: Math.max(1, Math.round(Number(w.version || 1))),
    };
    serverWalletsByUid.set(uid, state);
    return {wallet: state, alreadyCredited: Boolean(result.alreadyCredited)};
  }
  const walletPath = 'refighoWallets/' + encodeURIComponent(uid);
  const purchasePath = 'myketPurchases/' + tokenHash;
  const token = await getFirestoreAdminAccessToken();

  for (let attempt = 0; attempt < 4; attempt++) {
    const [walletDoc, purchaseDoc] = await Promise.all([
      readFirestoreDocument(walletPath),
      readFirestoreDocument(purchasePath),
    ]);
    if (purchaseDoc) {
      const priorUid = purchaseDoc.fields?.uid?.stringValue;
      if (priorUid !== uid) throw new Error('این رسید قبلاً به حساب دیگری متصل شده است.');
      if (!walletDoc) throw new Error('سابقه خرید موجود است اما کیف پول کاربر پیدا نشد؛ پشتیبانی لازم است.');
      return {wallet: walletFromFirestore(walletDoc), alreadyCredited: true};
    }

    const current = walletDoc ? walletFromFirestore(walletDoc) : (serverWalletsByUid.get(uid) || {
      coins: SERVER_STARTER_COINS,
      lastDailyDate: getServerTodayDateKey(),
      adsWatched: 0,
      nonce: crypto.randomBytes(12).toString('hex'),
      lastClaimAt: 0,
      recentAdClaims: [],
      claimedSocialMissions: [],
    });
    current.coins = Math.min(SERVER_MAX_WALLET_COINS, current.coins + Number(purchase.__creditCoins));
    current.nonce = crypto.randomBytes(12).toString('hex');

    const walletName = firestoreDocumentName(walletPath);
    const purchaseName = firestoreDocumentName(purchasePath);
    const writes = [
      {
        update: {
          name: walletName,
          fields: firestoreWalletFields(current),
        },
        currentDocument: walletDoc?.updateTime ? {updateTime: walletDoc.updateTime} : {exists: false},
      },
      {
        update: {
          name: purchaseName,
          fields: {
            uid: {stringValue: uid},
            sku: {stringValue: sku},
            coins: {integerValue: String(purchase.__creditCoins)},
            tokenHash: {stringValue: tokenHash},
            orderId: {stringValue: typeof purchase.orderId === 'string' ? purchase.orderId : ''},
            creditedAt: {timestampValue: new Date().toISOString()},
          },
        },
        currentDocument: {exists: false},
      },
    ];
    const commit = await fetch(
      'https://firestore.googleapis.com/v1/projects/' + encodeURIComponent(firebaseAppletConfig.projectId!) +
      '/databases/' + encodeURIComponent(firebaseAppletConfig.firestoreDatabaseId || '(default)') + '/documents:commit',
      {
        method: 'POST',
        headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'},
        body: JSON.stringify({writes}),
        signal: AbortSignal.timeout(10000),
      }
    );
    if (commit.ok) {
      const committed = await commit.json().catch(() => ({})) as {writeResults?: Array<{updateTime?: string}>};
      current.firestoreUpdateTime = committed.writeResults?.[0]?.updateTime;
      if (!current.firestoreUpdateTime) {
        const saved = await readFirestoreDocument(walletPath);
        current.firestoreUpdateTime = saved?.updateTime;
      }
      serverWalletsByUid.set(uid, current);
      return {wallet: current, alreadyCredited: false};
    }
    if (![409, 412, 429, 500].includes(commit.status)) {
      const detail = await commit.text().catch(() => '');
      throw new Error('ثبت اتمیک خرید در فایراستور ناموفق بود (' + commit.status + '): ' + detail.slice(0, 180));
    }
  }
  throw new Error('تراکنش هم‌زمان بود؛ لطفاً چند لحظه بعد بازیابی خرید را دوباره انجام دهید.');
}

async function importLegacyMyketPurchases(uid: string): Promise<void> {
  const projectId = firebaseAppletConfig.projectId;
  if (!projectId) throw new Error('پروژه فایربیس برای بازیابی سوابق خرید قدیمی تنظیم نشده است.');
  const accessToken = await getFirestoreAdminAccessToken();
  const databaseId = firebaseAppletConfig.firestoreDatabaseId || '(default)';
  const response = await fetch(
    'https://firestore.googleapis.com/v1/projects/' + encodeURIComponent(projectId) +
    '/databases/' + encodeURIComponent(databaseId) + '/documents:runQuery',
    {
      method: 'POST',
      headers: {Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        structuredQuery: {
          from: [{collectionId: 'myketPurchases'}],
          where: {
            fieldFilter: {
              field: {fieldPath: 'uid'},
              op: 'EQUAL',
              value: {stringValue: uid},
            },
          },
        },
      }),
      signal: AbortSignal.timeout(12000),
    }
  );
  if (!response.ok) throw new Error('بازیابی رسیدهای قدیمی مایکت از فایراستور ناموفق بود (' + response.status + ').');
  const rows = await response.json() as Array<{document?: {fields?: Record<string, any>}}>;
  const purchases = (Array.isArray(rows) ? rows : []).flatMap((row) => {
    const fields = row.document?.fields || {};
    const tokenHash = fields.tokenHash?.stringValue;
    const sku = fields.sku?.stringValue;
    const coins = Number(fields.coins?.integerValue ?? fields.coins?.doubleValue);
    if (typeof tokenHash !== 'string' || !/^[a-f0-9]{64}$/i.test(tokenHash) ||
      typeof sku !== 'string' || !Number.isInteger(coins) || coins < 1 || coins > 50000) return [];
    const orderId = typeof fields.orderId?.stringValue === 'string' ? fields.orderId.stringValue : '';
    const creditedAt = typeof fields.creditedAt?.timestampValue === 'string' ? fields.creditedAt.timestampValue : '';
    const purchaseTime = creditedAt ? Date.parse(creditedAt) || 0 : 0;
    const receiptSha256 = crypto.createHash('sha256').update(JSON.stringify({uid, tokenHash, sku, coins, orderId, creditedAt})).digest('hex');
    return [{purchaseTokenHash: tokenHash.toLowerCase(), sku, coins, myketOrderId: orderId, purchaseTime, receiptSha256}];
  });
  for (let offset = 0; offset < purchases.length || offset === 0; offset += 250) {
    await tapNfcInternalRequest<{ok?: boolean}>('/internal/wallet/import-purchases', {
      uid,
      purchases: purchases.slice(offset, offset + 250),
    });
    if (purchases.length === 0) break;
  }
}

async function importLegacyMyketCampaignOrders(uid: string): Promise<void> {
  const projectId = firebaseAppletConfig.projectId;
  if (!projectId) throw new Error('پروژه فایربیس برای بازیابی سفارش‌های قدیمی تنظیم نشده است.');
  const accessToken = await getFirestoreAdminAccessToken();
  const databaseId = firebaseAppletConfig.firestoreDatabaseId || '(default)';
  const response = await fetch(
    'https://firestore.googleapis.com/v1/projects/' + encodeURIComponent(projectId) +
    '/databases/' + encodeURIComponent(databaseId) + '/documents:runQuery',
    {
      method: 'POST',
      headers: {Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        structuredQuery: {
          from: [{collectionId: 'myketCampaignOrders'}],
          where: {
            fieldFilter: {
              field: {fieldPath: 'uid'},
              op: 'EQUAL',
              value: {stringValue: uid},
            },
          },
        },
      }),
      signal: AbortSignal.timeout(12000),
    }
  );
  if (!response.ok) throw new Error('بازیابی سفارش‌های قدیمی مایکت ناموفق بود (' + response.status + ').');
  const rows = await response.json() as Array<{document?: {name?: string; fields?: Record<string, any>}}>;
  const orders = (Array.isArray(rows) ? rows : []).flatMap((row) => {
    const fields = row.document?.fields || {};
    const tokenHash = fields.purchaseTokenHash?.stringValue;
    const orderId = typeof fields.orderId?.stringValue === 'string'
      ? fields.orderId.stringValue
      : (typeof tokenHash === 'string' ? 'sponsor_' + tokenHash.slice(0, 20) : '');
    const orderUid = fields.uid?.stringValue;
    const sku = fields.sku?.stringValue;
    const campaignId = fields.campaignId?.stringValue;
    const title = fields.title?.stringValue;
    if (typeof tokenHash !== 'string' || !/^[a-f0-9]{64}$/i.test(tokenHash) ||
      typeof orderId !== 'string' || !orderId || orderUid !== uid ||
      typeof sku !== 'string' || typeof campaignId !== 'string' || typeof title !== 'string') return [];
    const str = (key: string) => typeof fields[key]?.stringValue === 'string' ? fields[key].stringValue : '';
    const num = (key: string) => Number(fields[key]?.integerValue ?? fields[key]?.doubleValue ?? 0);
    const createdAtRaw = fields.createdAt?.timestampValue;
    const createdAt = typeof createdAtRaw === 'string' ? Date.parse(createdAtRaw) || 0 : 0;
    const normalized = {
      uid,
      orderId,
      sku,
      campaignId,
      title,
      priceLabel: str('priceLabel'),
      durationDays: Math.max(0, Math.min(365, Math.round(num('durationDays')))),
      packageTier: str('packageTier') || 'standard',
      brandName: str('brandName'),
      adTitle: str('adTitle'),
      description: str('description'),
      targetUrl: str('targetUrl'),
      imageUrl: str('imageUrl'),
      contactName: str('contactName'),
      contactPhone: str('contactPhone'),
      status: str('status') || 'awaiting_admin_review',
      purchaseTokenHash: tokenHash.toLowerCase(),
      createdAt,
    };
    const receiptSha256 = crypto.createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
    return [{...normalized, receiptSha256}];
  });
  for (let offset = 0; offset < orders.length || offset === 0; offset += 250) {
    await tapNfcInternalRequest<{ok?: boolean}>('/internal/myket/import-campaign-orders', {
      uid,
      orders: orders.slice(offset, offset + 250),
    });
    if (orders.length === 0) break;
  }
}

async function resolveOrInitWallet(uid: string, rawWalletToken?: unknown): Promise<AuthoritativeWalletRecord> {
  const today = getServerTodayDateKey();
  const now = Date.now();
  let state: AuthoritativeWalletRecord | undefined;

  const stateFromSignedToken = (): AuthoritativeWalletRecord | undefined => {
    const parsed = verifyHmacPayload<SignedWalletTokenPayload>(rawWalletToken);
    const tokenExpiry = typeof parsed?.exp === 'number' ? parsed.exp
      : (typeof parsed?.iat === 'number' ? parsed.iat + 180 * 24 * 60 * 60 * 1000 : 0);
    if (!parsed || tokenExpiry <= now || parsed.v !== 1 || parsed.uid !== uid ||
      typeof parsed.coins !== 'number' || !Number.isFinite(parsed.coins) ||
      typeof parsed.lastDailyDate !== 'string' ||
      typeof parsed.adsWatched !== 'number' || !Number.isFinite(parsed.adsWatched) ||
      typeof parsed.nonce !== 'string') return undefined;
    const restoredClaims = pruneAdClaims(parsed.claims, now);
    return {
      coins: Math.max(0, Math.min(SERVER_MAX_WALLET_COINS, Math.round(parsed.coins))),
      lastDailyDate: parsed.lastDailyDate.slice(0, 20),
      adsWatched: Math.max(0, Math.round(parsed.adsWatched)),
      nonce: parsed.nonce,
      lastClaimAt: restoredClaims.length ? restoredClaims[restoredClaims.length - 1] : 0,
      recentAdClaims: restoredClaims,
      claimedSocialMissions: normalizeSocialClaims(parsed.socialClaims),
    };
  };

  if (tapNfcWalletEnabled()) {
    // TapNFC is authoritative after cutover. Firestore is read only once for
    // legacy import when no MariaDB wallet exists for this installation.
    state = (await readWalletFromTapNfc(uid)) || undefined;
    if (!state) {
      let legacy: AuthoritativeWalletRecord | undefined;
      try {
        const legacyDoc = await readFirestoreDocument('refighoWallets/' + encodeURIComponent(uid));
        if (legacyDoc) legacy = walletFromFirestore(legacyDoc);
      } catch (error) {
        legacy = stateFromSignedToken();
        if (!legacy) throw new Error('برای انتقال امن موجودی قبلی، کیف پول قدیمی در دسترس نیست؛ لطفاً اتصال را دوباره برقرار کنید.');
      }
      state = legacy || stateFromSignedToken() || {
        coins: SERVER_STARTER_COINS,
        lastDailyDate: today,
        adsWatched: 0,
        nonce: crypto.randomBytes(12).toString('hex'),
        lastClaimAt: 0,
        recentAdClaims: [],
        claimedSocialMissions: [],
      };
      // Create the SQL wallet first because the imported receipt/order rows
      // are foreign-keyed to this installation's persistent wallet record.
      await persistWalletToTapNfc(uid, state, 'migration', 'legacy-import:' + uid);
    }
    if (!state.legacyMyketImported) {
      // Import historical receipts before allowing restore/credit on SQL, so an
      // old Myket receipt can never be credited twice after cutover.
      await importLegacyMyketPurchases(uid);
      await importLegacyMyketCampaignOrders(uid);
      await tapNfcInternalRequest<{ok?: boolean}>('/internal/wallet/mark-legacy-imported', {uid});
      state.legacyMyketImported = true;
    }
  } else {
    state = serverWalletsByUid.get(uid);
    try {
      const stored = await readFirestoreDocument('refighoWallets/' + encodeURIComponent(uid));
      if (stored) state = walletFromFirestore(stored);
      else if (state) state.firestoreUpdateTime = undefined;
    } catch (error) {
      console.warn('Persistent wallet read unavailable; using cached recovery state:', error instanceof Error ? error.message : error);
    }
    if (!state) {
      state = stateFromSignedToken() || {
        coins: SERVER_STARTER_COINS,
        lastDailyDate: today,
        adsWatched: 0,
        nonce: crypto.randomBytes(12).toString('hex'),
        lastClaimAt: 0,
        recentAdClaims: [],
        claimedSocialMissions: [],
      };
      if (serverWalletsByUid.size > 5000) {
        const oldestKey = serverWalletsByUid.keys().next().value;
        if (oldestKey) serverWalletsByUid.delete(oldestKey);
      }
    }
    if (!state.firestoreUpdateTime) {
      try { await persistWalletToFirestore(uid, state); }
      catch (error) {
        console.warn('Persistent wallet initialization deferred:', error instanceof Error ? error.message : error);
      }
    }
  }

  serverWalletsByUid.set(uid, state);
  state.recentAdClaims = pruneAdClaims(state.recentAdClaims, now);
  state.claimedSocialMissions = normalizeSocialClaims(state.claimedSocialMissions);

  if (state.lastDailyDate !== today) {
    const previous = {coins: state.coins, lastDailyDate: state.lastDailyDate, nonce: state.nonce};
    state.coins = Math.min(SERVER_MAX_WALLET_COINS, state.coins + SERVER_DAILY_BONUS_COINS);
    state.lastDailyDate = today;
    state.nonce = crypto.randomBytes(12).toString('hex');
    try {
      await persistAuthoritativeWallet(uid, state, 'daily_bonus', 'daily:' + uid + ':' + today);
    } catch (error) {
      state.coins = previous.coins;
      state.lastDailyDate = previous.lastDailyDate;
      state.nonce = previous.nonce;
      console.warn('Daily wallet bonus persistence deferred:', error instanceof Error ? error.message : error);
      throw error;
    }
  }

  return state;
}

async function verifyFirebaseCaller(req: express.Request): Promise<{uid: string; idToken: string} | null> {
  const authHeader = req.headers.authorization;
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken || idToken.length > 8192) return null;

  const tokenHash = crypto.createHash('sha256').update(idToken).digest('hex');
  const cached = verifiedIdTokenCache.get(tokenHash);
  if (cached && cached.exp > Date.now()) {
    return {uid: cached.uid, idToken};
  }

  const apiKey = firebaseAppletConfig.apiKey;
  if (!apiKey) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        signal: controller.signal,
        body: JSON.stringify({idToken}),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {users?: {localId?: string}[]};
    const uid = data?.users?.[0]?.localId;
    if (typeof uid !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) {
      return null;
    }
    if (verifiedIdTokenCache.size > 1000) {
      verifiedIdTokenCache.clear();
    }
    verifiedIdTokenCache.set(tokenHash, {uid, exp: Date.now() + 3 * 60 * 1000});
    return {uid, idToken};
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchAuthoritativeAdFromCatalog(
  adId: string
): Promise<{active: boolean; rewardCoins: number; durationSeconds: number; mediaType: 'image' | 'video'; mediaUrl: string} | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const resp = await fetch('https://tapnfc.ir/refigho-api/ads', {
      method: 'GET',
      headers: {Accept: 'application/json'},
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!resp.ok) return null;
    const payload = await resp.json() as {ads?: Array<{
      id?: string; active?: boolean; live?: boolean; rewarded?: boolean;
      rewardCoins?: number; durationSeconds?: number; expiresAt?: number;
      mediaType?: 'image' | 'video'; mediaUrl?: string; imageUrl?: string;
    }>};
    const ad = Array.isArray(payload.ads) ? payload.ads.find((item) => item.id === adId) : undefined;
    if (!ad || ad.active !== true || ad.rewarded !== true || ad.live !== true) return null;
    const expiresAt = Number(ad.expiresAt || 0);
    if (expiresAt > 0 && expiresAt < Date.now()) return null;
    const mediaType = ad.mediaType === 'video' ? 'video' : 'image';
    const mediaUrl = String(ad.mediaUrl || ad.imageUrl || '');
    if (!/^https?:\/\//i.test(mediaUrl)) return null;
    const rawReward = Number(ad.rewardCoins ?? 50);
    const rawDuration = Number(ad.durationSeconds ?? 10);
    return {
      active: true,
      rewardCoins: Math.max(1, Math.min(500, Math.round(Number.isFinite(rawReward) ? rawReward : 50))),
      durationSeconds: mediaType === 'image' ? 10 : Math.max(10, Math.min(20, Math.round(Number.isFinite(rawDuration) ? rawDuration : 10))),
      mediaType,
      mediaUrl,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

type AiUsagePolicy = {maxPerDay: number; cooldownMs: number; label: string};
const AI_USAGE_POLICIES: Record<string, AiUsagePolicy> = {
  ai_morning_message: {maxPerDay: 3, cooldownMs: 2 * 60 * 60 * 1000, label: 'پیام روز'},
  ai_special_message: {maxPerDay: 3, cooldownMs: 2 * 60 * 60 * 1000, label: 'پیام مناسبتی'},
  ai_movies_discover: {maxPerDay: 4, cooldownMs: 60 * 60 * 1000, label: 'پیشنهاد فیلم و سریال'},
  ai_music_discover: {maxPerDay: 4, cooldownMs: 60 * 60 * 1000, label: 'پیشنهاد موسیقی'},
  ai_assistant_online: {maxPerDay: 20, cooldownMs: 30 * 60 * 1000, label: 'دستیار آنلاین'},
  ai_studio_voice: {maxPerDay: 5, cooldownMs: 2 * 60 * 60 * 1000, label: 'صدای استودیویی'},
  ai_phonetic: {maxPerDay: 8, cooldownMs: 60 * 60 * 1000, label: 'تحلیل تلفظ'},
};
const aiUsageByUser = new Map<string, number[]>();

function checkAiUsageLimit(uid: string, feature: string, now = Date.now()):
  {ok: true} | {ok: false; retryAfterSeconds: number; message: string} {
  const policy = AI_USAGE_POLICIES[feature] || {maxPerDay: 6, cooldownMs: 60 * 60 * 1000, label: 'این قابلیت'};
  const key = uid + ':' + feature;
  const cutoff = now - 24 * 60 * 60 * 1000;
  const recent = (aiUsageByUser.get(key) || []).filter((stamp) => stamp > cutoff && stamp <= now + 60000);
  const last = recent.length ? recent[recent.length - 1] : 0;
  const cooldownRemaining = last ? policy.cooldownMs - (now - last) : 0;
  if (recent.length >= policy.maxPerDay || cooldownRemaining > 0) {
    const dailyRemaining = recent.length >= policy.maxPerDay ? Math.max(1, recent[0] + 24 * 60 * 60 * 1000 - now) : 0;
    const waitMs = Math.max(cooldownRemaining, dailyRemaining);
    const minutes = Math.max(1, Math.ceil(waitMs / 60000));
    const hours = Math.floor(minutes / 60);
    const remainder = minutes % 60;
    const fa = (n: number) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
    const waitLabel = hours ? (remainder ? fa(hours) + ' ساعت و ' + fa(remainder) + ' دقیقه' : fa(hours) + ' ساعت') : fa(minutes) + ' دقیقه';
    return {ok: false, retryAfterSeconds: Math.ceil(waitMs / 1000), message: 'سهمیه ' + policy.label + ' فعلاً تکمیل شده است. برای مدیریت سهمیه رایگان، ' + waitLabel + ' دیگر دوباره تلاش کنید.'};
  }
  recent.push(now);
  aiUsageByUser.set(key, recent);
  if (aiUsageByUser.size > 12000) {
    for (const [entryKey, stamps] of aiUsageByUser) {
      if (!stamps.some((stamp) => stamp > cutoff)) aiUsageByUser.delete(entryKey);
      if (aiUsageByUser.size <= 9000) break;
    }
  }
  return {ok: true};
}

async function consumeCoinReceipt(
  req: express.Request,
  allowedFeatures: string[]
): Promise<{ok: true; uid: string} | {ok: false; status: number; error: string; retryAfterSeconds?: number}> {
  // AI features no longer spend virtual coins. Authenticate and apply a shared
  // per-account limit before spending a Gemini/API request.
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    return {ok: false, status: 401, error: 'برای استفاده از دستیار، احراز هویت دستگاه لازم است.'};
  }
  const feature = allowedFeatures[0] || 'unknown';
  const usage = checkAiUsageLimit(caller.uid, feature);
  if (!usage.ok) {
    return {ok: false, status: 429, error: usage.message, retryAfterSeconds: usage.retryAfterSeconds};
  }
  return {ok: true, uid: caller.uid};
}

app.get('/api/myket/catalog', async (_req, res) => {
  const packs = getMyketCoinPacks();
  res.setHeader('Cache-Control', 'no-store');
  res.json({available: packs.length > 0, packs});
});

app.get('/api/myket/campaigns', async (_req, res) => {
  const campaigns = getMyketCampaignProducts();
  res.setHeader('Cache-Control', 'no-store');
  res.json({available: campaigns.length > 0, campaigns});
});

app.post('/api/myket/intent', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) { res.status(401).json({error: 'احراز هویت دستگاه برای خرید تایید نشد.'}); return; }
  try {
    requireStableMyketConfiguration();
    const sku = typeof req.body?.sku === 'string' ? req.body.sku.trim() : '';
    const purchaseType = req.body?.purchaseType === 'campaign' ? 'campaign' : 'coins';
    const pack = purchaseType === 'coins' ? getMyketCoinPacks().find((item) => item.sku === sku) : null;
    const campaign = purchaseType === 'campaign' ? getMyketCampaignProducts().find((item) => item.sku === sku) : null;
    if (!pack && !campaign) { res.status(400).json({error: 'محصول انتخاب‌شده در کاتالوگ امن مایکت تعریف نشده است.'}); return; }
    const orderDetails = purchaseType === 'campaign' ? normalizeMyketCampaignOrderDetails(req.body?.orderDetails) : null;
    if (purchaseType === 'campaign' && !orderDetails) {
      res.status(400).json({error: 'اطلاعات سفارش تبلیغاتی ناقص است؛ نام برند، عنوان، توضیحات، لینک و اطلاعات تماس معتبر لازم است.'});
      return;
    }

    if (purchaseType === 'coins') {
      const walletState = await resolveOrInitWallet(caller.uid);
      if (tapNfcWalletEnabled()) {
        if (!walletState.dbVersion) throw new Error('ذخیره پایدار کیف پول روی سرور داخلی تایید نشد.');
      } else {
        await persistWalletToFirestore(caller.uid, walletState);
        if (!walletState.firestoreUpdateTime) {
          throw new Error('ذخیره پایدار کیف پول تایید نشد؛ تا آماده شدن فایراستور پرداخت شروع نمی‌شود.');
        }
      }
    } else {
      // Never take campaign money unless the order store is provably ready:
      // signed readiness check verifies PHP version, DB and required tables.
      const readiness = await tapNfcInternalRequest<{ok?: boolean; version?: string}>(
        '/internal/readiness', {purpose: 'myket-campaign-intent', requireWallet: tapNfcWalletEnabled()}
      ).catch(() => null);
      if (!readiness?.ok) {
        throw new Error('ثبت سفارش تبلیغاتی موقتاً در دسترس نیست؛ پرداختی شروع نشد. کمی بعد دوباره تلاش کنید.');
      }
    }

    const issuedAt = Date.now();
    const developerPayload = signHmacPayload({
      v: 1,
      purchaseType,
      ...(orderDetails ? {orderDetails} : {}),
      uidHash: crypto.createHash('sha256').update(caller.uid).digest('base64url').slice(0, 22),
      sku,
      nonce: crypto.randomBytes(16).toString('base64url'),
      iat: issuedAt, exp: issuedAt + 2 * 60 * 60 * 1000,
    });
    res.json({developerPayload});
  } catch (error) {
    res.status(503).json({error: error instanceof Error ? error.message : 'تنظیمات امن خرید مایکت کامل نیست.'});
  }
});

app.post('/api/myket/verify', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) { res.status(401).json({error: 'احراز هویت دستگاه برای تایید خرید انجام نشد.'}); return; }
  try {
    requireStableMyketConfiguration();
    const receipt = req.body?.receipt;
    if (!receipt || typeof receipt.sku !== 'string' || typeof receipt.originalJson !== 'string' ||
        typeof receipt.signature !== 'string' || receipt.originalJson.length > 20000 || receipt.signature.length > 4096) {
      res.status(400).json({error: 'اطلاعات رسید خرید ناقص یا نامعتبر است.'}); return;
    }
    const pack = getMyketCoinPacks().find((item) => item.sku === receipt.sku);
    const campaign = getMyketCampaignProducts().find((item) => item.sku === receipt.sku);
    if (!pack && !campaign) { res.status(400).json({error: 'شناسه محصول در کاتالوگ معتبر مایکت وجود ندارد.'}); return; }
    let purchase: Record<string, any>;
    try { purchase = JSON.parse(receipt.originalJson) as Record<string, any>; }
    catch { res.status(400).json({error: 'ساختار رسید مایکت معتبر نیست.'}); return; }

    const productId = purchase.productId || purchase.sku;
    const packageName = purchase.packageName;
    const purchaseState = Number(purchase.purchaseState);
    if (productId !== receipt.sku || packageName !== 'com.refigho.app' || purchaseState !== 0) {
      res.status(400).json({error: 'محصول، بسته برنامه یا وضعیت خرید با اطلاعات مورد انتظار مطابقت ندارد.'}); return;
    }
    const purchaseTime = Number(purchase.purchaseTime);
    const now = Date.now();
    // The Myket RSA signature is the root of trust for the receipt itself;
    // verify it before trusting any field inside originalJson.
    if (!verifyMyketRsaSignature(receipt.originalJson, receipt.signature)) {
      res.status(403).json({error: 'امضای دیجیتال رسید مایکت معتبر نیست.'}); return;
    }
    if (!Number.isFinite(purchaseTime) || purchaseTime > now + 120000) {
      res.status(400).json({error: 'زمان خرید در رسید مایکت معتبر نیست.'}); return;
    }
    const hasPayload = typeof purchase.developerPayload === 'string' && purchase.developerPayload.length > 0;
    if (hasPayload && purchase.developerPayload !== receipt.developerPayload) {
      res.status(400).json({error: 'شناسه پیگیری خرید با رسید مایکت یکسان نیست.'}); return;
    }
    const intent = hasPayload
      ? verifyHmacPayload<{v?: number; purchaseType?: string; orderDetails?: unknown; uidHash?: string; sku?: string; iat?: number; exp?: number}>(purchase.developerPayload)
      : null;
    const expectedUidHash = crypto.createHash('sha256').update(caller.uid).digest('base64url').slice(0, 22);
    const expectedType = pack ? 'coins' : 'campaign';
    // Intent expiry bounds when the payment may START. Verification may happen
    // much later (app killed / offline / server down after payment): the
    // purchase-token ledger makes fulfillment idempotent, so a genuinely
    // signed, user-bound receipt stays recoverable for 30 days.
    const intentValid = Boolean(intent) && intent!.v === 1 && intent!.purchaseType === expectedType &&
      intent!.uidHash === expectedUidHash && intent!.sku === receipt.sku &&
      typeof intent!.iat === 'number' && typeof intent!.exp === 'number' &&
      purchaseTime >= intent!.iat - 120000 && purchaseTime <= intent!.exp + 120000 &&
      now - purchaseTime <= 30 * 24 * 60 * 60 * 1000;
    // Receipts without a signed, user-bound intent are never accepted: a
    // bare receipt is not tied to its buyer and could be claimed by anyone
    // who obtains it. Pre-intent purchases are handled manually by support.
    if (!intentValid) {
      res.status(403).json({error: 'امضای درخواست خرید معتبر نیست یا مهلت بازیابی آن پایان یافته است.'}); return;
    }

    if (pack) {
      purchase.__creditCoins = pack.coins;
      const credited = await creditVerifiedMyketPurchase(caller.uid, pack.sku, purchase);
      res.json({
        success: true,
        purchaseType: 'coins',
        credited: !credited.alreadyCredited,
        alreadyCredited: credited.alreadyCredited,
        earnedCoins: credited.alreadyCredited ? 0 : pack.coins,
        wallet: {
          coins: credited.wallet.coins,
          lastDailyBonusDate: credited.wallet.lastDailyDate,
          totalAdsWatched: credited.wallet.adsWatched,
          claimedSocialMissions: credited.wallet.claimedSocialMissions,
        },
        walletToken: buildWalletResponse(caller.uid, credited.wallet).walletToken,
      });
      return;
    }

    const verifiedOrderDetails = normalizeMyketCampaignOrderDetails(intent!.orderDetails);
    if (!verifiedOrderDetails) {
      res.status(403).json({error: 'اطلاعات سفارش در رسید امضاشده معتبر نیست.'}); return;
    }
    const submitted = await createVerifiedMyketCampaignOrder(caller.uid, campaign!, purchase, verifiedOrderDetails);
    res.json({
      success: true,
      purchaseType: 'campaign',
      alreadySubmitted: submitted.alreadySubmitted,
      order: {id: submitted.orderId, sku: campaign!.sku, campaignId: campaign!.campaignId, title: campaign!.title, status: 'awaiting_admin_review'},
    });
  } catch (error) {
    console.error('Myket receipt verification failed:', error);
    res.status(503).json({error: error instanceof Error ? error.message : 'تایید و ثبت خرید در سرور انجام نشد.'});
  }
});

app.post('/api/wallet/bootstrap', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    res.status(401).json({error: 'احراز هویت دستگاه انجام نشده است.'});
    return;
  }
  const rawToken = req.body?.walletToken ?? req.headers['x-wallet-token'];
  const state = await resolveOrInitWallet(caller.uid, rawToken);
  res.json(buildWalletResponse(caller.uid, state));
});

app.post('/api/wallet/spend', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    res.status(401).json({error: 'احراز هویت دستگاه انجام نشده است.'});
    return;
  }
  const feature = typeof req.body?.feature === 'string' ? req.body.feature : '';
  const meta = SERVER_COIN_COSTS[feature];
  if (!meta) {
    res.status(400).json({error: 'قابلیت درخواستی نامعتبر است.'});
    return;
  }
  const idempotencyKey = typeof req.body?.idempotencyKey === 'string' && /^[a-zA-Z0-9_-]{8,128}$/.test(req.body.idempotencyKey)
    ? req.body.idempotencyKey : '';
  const spendCacheKey = idempotencyKey ? `${caller.uid}:${idempotencyKey}` : '';
  if (spendCacheKey) {
    const cached = spendIdempotencyCache.get(spendCacheKey);
    if (cached && cached.exp > Date.now()) {
      res.json(cached.body);
      return;
    }
  }
  const rawToken = req.body?.walletToken ?? req.headers['x-wallet-token'];
  const state = await resolveOrInitWallet(caller.uid, rawToken);
  if (state.coins < meta.cost) {
    res.status(402).json({
      error: `موجودی سکه برای «${meta.label}» کافی نیست.`,
      requiredCoins: meta.cost,
      ...buildWalletResponse(caller.uid, state),
    });
    return;
  }

  const previousSpendState = {coins: state.coins, nonce: state.nonce};
  state.coins -= meta.cost;
  state.nonce = crypto.randomBytes(12).toString('hex');
  const spendSourceId = 'spend:' + (idempotencyKey || crypto.randomUUID());
  try { await persistAuthoritativeWallet(caller.uid, state, 'feature_spend', spendSourceId); } catch (error) {
    state.coins = previousSpendState.coins;
    state.nonce = previousSpendState.nonce;
    res.status(503).json({error: 'ذخیره امن کیف پول در دسترس نیست؛ سکه‌ای کسر نشد.'});
    return;
  }

  const rid = crypto.randomBytes(16).toString('hex');
  const exp = Date.now() + 5 * 60 * 1000;
  if (validSpendReceipts.size > 2000) {
    const now = Date.now();
    for (const [k, v] of validSpendReceipts) {
      if (v.exp < now) validSpendReceipts.delete(k);
    }
  }
  validSpendReceipts.set(rid, {uid: caller.uid, feature, exp});
  const spendReceiptToken = signHmacPayload({rid, uid: caller.uid, feature, exp});

  const spendBody = {
    ...buildWalletResponse(caller.uid, state),
    spendReceiptToken,
  };
  if (spendCacheKey) {
    spendIdempotencyCache.set(spendCacheKey, {exp: Date.now() + 10 * 60 * 1000, body: spendBody});
    if (spendIdempotencyCache.size > 2000) {
      const nowMs = Date.now();
      for (const [k, v] of spendIdempotencyCache) if (v.exp <= nowMs) spendIdempotencyCache.delete(k);
    }
  }
  res.json(spendBody);
});
app.post('/api/ads/session/start', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    res.status(401).json({error: 'برای شروع تایمر حامی، ورود دستگاه لازم است.'});
    return;
  }
  const adId = typeof req.body?.adId === 'string' ? req.body.adId.trim() : '';
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(adId)) {
    res.status(400).json({error: 'شناسه آگهی نامعتبر است.'});
    return;
  }

  const rawToken = req.body?.walletToken ?? req.headers['x-wallet-token'];
  const state = await resolveOrInitWallet(caller.uid, rawToken);
  const now = Date.now();
  const adQuota = getAdQuotaInfo(state, now);
  if (adQuota.remainingMs > 0) {
    res.status(429).json({
      code: 'AD_QUOTA_COOLDOWN',
      error: `سهمیه یا فاصله مجاز تبلیغ تکمیل است؛ حداکثر ۵ تبلیغ در ۲۴ ساعت و حداقل ۳ ساعت فاصله بین دریافت پاداش‌ها. ${formatCooldownPersian(adQuota.remainingMs)} دیگر برگردید.`,
      adQuota,
      ...buildWalletResponse(caller.uid, state),
    });
    return;
  }

  let rewardCoins = 30;
  let durationSeconds = 10;
  let mediaType: 'image' | 'video' = 'image';
  let mediaUrl = '';
  if (adId !== 'house-tapnfc') {
    const adMeta = await fetchAuthoritativeAdFromCatalog(adId);
    if (!adMeta) {
      res.status(404).json({error: 'این آگهی فعال نیست یا یافت نشد.'});
      return;
    }
    rewardCoins = adMeta.rewardCoins;
    durationSeconds = adMeta.durationSeconds;
    mediaType = adMeta.mediaType;
    mediaUrl = adMeta.mediaUrl;
  }

  if (tapNfcWalletEnabled()) {
    const sessionId = crypto.randomUUID();
    const startedAt = Date.now();
    const expiresAt = startedAt + 15 * 60 * 1000;
    const minCompleteAt = startedAt + durationSeconds * 1000;
    const sessionToken = signHmacPayload({
      sid: sessionId,
      uid: caller.uid,
      adId,
      exp: expiresAt,
    });
    await tapNfcInternalRequest<{ok?: boolean}>('/internal/rewards/ads/start', {
      uid: caller.uid,
      sessionId,
      adId,
      mediaType,
      rewardCoins,
      requiredSeconds: durationSeconds,
      tokenHash: crypto.createHash('sha256').update(sessionToken).digest('hex'),
      minCompleteAt,
      expiresAt,
    });
    res.json({sessionToken, rewardCoins, durationSeconds, adQuota, mediaType, mediaUrl});
    return;
  }

  if (adSessionsMap.size > 2000) {
    for (const [k, v] of adSessionsMap) {
      if (v.expiresAt < now || v.claimed) adSessionsMap.delete(k);
    }
  }

  const sessionId = crypto.randomBytes(16).toString('hex');
  const session: AdViewSessionRecord = {
    sessionId,
    uid: caller.uid,
    adId,
    rewardCoins,
    durationSeconds,
    minClaimAt: now + durationSeconds * 1000,
    expiresAt: now + 15 * 60 * 1000,
    claimed: false,
  };
  adSessionsMap.set(sessionId, session);

  const sessionToken = signHmacPayload({
    sid: sessionId,
    uid: caller.uid,
    adId,
    exp: session.expiresAt,
  });

  res.json({sessionToken, rewardCoins, durationSeconds, adQuota});
});

app.post('/api/ads/session/progress', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    res.status(401).json({error: 'احراز هویت دستگاه تایید نشد.'});
    return;
  }
  const parsed = verifyHmacPayload<{sid?: string; uid?: string; adId?: string; exp?: number}>(req.body?.sessionToken);
  if (!parsed || typeof parsed.sid !== 'string' || parsed.uid !== caller.uid || Date.now() > Number(parsed.exp || 0)) {
    res.status(403).json({error: 'توکن نشست تبلیغ معتبر نیست.'});
    return;
  }
  if (!tapNfcWalletEnabled() || parsed.adId === 'house-tapnfc') {
    res.status(503).json({error: 'ثبت پیشرفت ویدئو روی سرور داخلی هنوز فعال نشده است.'});
    return;
  }
  const elapsedSeconds = Number(req.body?.elapsedSeconds);
  if (!Number.isInteger(elapsedSeconds) || elapsedSeconds < 0 || elapsedSeconds > 20) {
    res.status(400).json({error: 'میزان پیشرفت ویدئو معتبر نیست.'});
    return;
  }
  try {
    const result = await tapNfcInternalRequest<{ok?: boolean; acceptedSeconds?: number}>('/internal/rewards/ads/progress', {
      uid: caller.uid,
      sessionId: parsed.sid,
      tokenHash: crypto.createHash('sha256').update(String(req.body?.sessionToken || '')).digest('hex'),
      elapsedSeconds,
    });
    res.json(result);
  } catch (error) {
    if (error instanceof TapNfcInternalError) {
      res.status(error.status).json({error: error.message, code: error.code});
      return;
    }
    throw error;
  }
});

app.post('/api/ads/session/claim', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    res.status(401).json({error: 'احراز هویت دستگاه تایید نشد.'});
    return;
  }
  const parsed = verifyHmacPayload<{sid?: string; uid?: string; adId?: string; exp?: number}>(req.body?.sessionToken);
  if (!parsed || typeof parsed.sid !== 'string' || parsed.uid !== caller.uid) {
    res.status(403).json({error: 'توکن تاییدیه تبلیغ نامعتبر است.'});
    return;
  }
  const session = adSessionsMap.get(parsed.sid);
  if (tapNfcWalletEnabled() && !session) {
    try {
      const result = await tapNfcInternalRequest<{
        ok?: boolean; earnedCoins?: number;
        wallet?: {coins?: number; lastDailyDate?: string; adsWatched?: number; nonce?: string; recentAdClaims?: number[]; claimedSocialMissions?: string[]; version?: number};
      }>('/internal/rewards/ads/complete', {
        uid: caller.uid,
        sessionId: parsed.sid,
        tokenHash: crypto.createHash('sha256').update(String(req.body?.sessionToken || '')).digest('hex'),
      });
      if (!result.ok || !result.wallet) throw new Error('ثبت پاداش در دیتابیس داخلی تأیید نشد.');
      const w = result.wallet;
      const claims = Array.isArray(w.recentAdClaims) ? w.recentAdClaims.map(Number).filter(Number.isFinite) : [];
      const state: AuthoritativeWalletRecord = {
        coins: Math.max(0, Math.min(SERVER_MAX_WALLET_COINS, Math.round(Number(w.coins || 0)))),
        lastDailyDate: typeof w.lastDailyDate === 'string' ? w.lastDailyDate : getServerTodayDateKey(),
        adsWatched: Math.max(0, Math.round(Number(w.adsWatched || 0))),
        nonce: typeof w.nonce === 'string' ? w.nonce : crypto.randomBytes(12).toString('hex'),
        lastClaimAt: claims.length ? claims[claims.length - 1] : 0,
        recentAdClaims: claims,
        claimedSocialMissions: normalizeSocialClaims(w.claimedSocialMissions),
        dbVersion: Math.max(1, Math.round(Number(w.version || 1))),
      };
      serverWalletsByUid.set(caller.uid, state);
      res.json({...buildWalletResponse(caller.uid, state), earnedCoins: result.earnedCoins ?? 0});
      return;
    } catch (error) {
      if (error instanceof TapNfcInternalError) {
        const state = await resolveOrInitWallet(caller.uid, req.body?.walletToken);
        res.status(error.status).json({
          error: error.message,
          code: error.code || (error.status === 429 ? 'AD_QUOTA_COOLDOWN' : undefined),
          adQuota: getAdQuotaInfo(state),
          ...buildWalletResponse(caller.uid, state),
        });
        return;
      }
      throw error;
    }
  }
  const now = Date.now();
  if (!session || session.uid !== caller.uid || now > session.expiresAt) {
    res.status(404).json({error: 'نشست مشاهده تبلیغ منقضی شده است؛ لطفاً دوباره باز کنید.'});
    return;
  }
  if (session.claimed) {
    res.status(409).json({error: 'پاداش این تبلیغ قبلاً دریافت شده است.'});
    return;
  }
  if (now < session.minClaimAt - 500) {
    const remainingSec = Math.ceil((session.minClaimAt - now) / 1000);
    res.status(425).json({error: `زمان مشاهده هنوز تمام نشده است (${remainingSec} ثانیه باقی مانده).`});
    return;
  }

  const rawToken = req.body?.walletToken ?? req.headers['x-wallet-token'];
  const state = await resolveOrInitWallet(caller.uid, rawToken);
  const preQuota = getAdQuotaInfo(state, now);
  if (preQuota.remainingMs > 0) {
    res.status(429).json({
      code: 'AD_QUOTA_COOLDOWN',
      error: `سهمیه یا فاصله مجاز تبلیغ تکمیل است؛ حداکثر ۵ تبلیغ در ۲۴ ساعت و حداقل ۳ ساعت فاصله بین دریافت پاداش‌ها. ${formatCooldownPersian(preQuota.remainingMs)} دیگر برگردید.`,
      adQuota: preQuota,
      ...buildWalletResponse(caller.uid, state),
    });
    return;
  }
  const previousAdState = {
    coins: state.coins, adsWatched: state.adsWatched, lastClaimAt: state.lastClaimAt,
    recentAdClaims: [...state.recentAdClaims], nonce: state.nonce,
  };
  session.claimed = true;
  state.coins = Math.min(SERVER_MAX_WALLET_COINS, state.coins + session.rewardCoins);
  state.adsWatched += 1;
  state.lastClaimAt = now;
  state.recentAdClaims = pruneAdClaims([...state.recentAdClaims, now], now);
  state.nonce = crypto.randomBytes(12).toString('hex');
  try { await persistAuthoritativeWallet(caller.uid, state, 'rewarded_ad', 'ad:' + session.sessionId); } catch (error) {
    Object.assign(state, previousAdState);
    session.claimed = false;
    res.status(503).json({error: 'ذخیره امن پاداش ممکن نشد؛ لطفاً دوباره تلاش کنید.'});
    return;
  }

  res.json({
    ...buildWalletResponse(caller.uid, state),
    earnedCoins: session.rewardCoins,
  });
});
app.get('/api/rewards/wheel/status', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    res.status(401).json({error: 'احراز هویت دستگاه تایید نشد.'});
    return;
  }
  if (!tapNfcWalletEnabled()) {
    res.status(503).json({error: 'وضعیت گردونه تا فعال شدن سرور داخلی در دسترس نیست.'});
    return;
  }
  await resolveOrInitWallet(caller.uid);
  try {
    const result = await tapNfcInternalRequest<{
      enabled?: boolean;
      prizes?: Array<{coins: number; probability: number}>;
      nextAvailableAt?: number;
      canSpin?: boolean;
    }>('/internal/rewards/wheel/status', {uid: caller.uid});
    res.json(result);
  } catch (error) {
    if (error instanceof TapNfcInternalError) {
      res.status(error.status).json({error: error.message, code: error.code});
      return;
    }
    throw error;
  }
});

app.post('/api/rewards/wheel/spin', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    res.status(401).json({error: 'احراز هویت دستگاه تایید نشد.'});
    return;
  }
  if (!tapNfcWalletEnabled()) {
    res.status(503).json({error: 'گردونه شانس تا فعال شدن کیف پول سرور داخلی در دسترس نیست.'});
    return;
  }
  const requestKey = typeof req.body?.requestKey === 'string' ? req.body.requestKey.trim() : '';
  if (!/^[a-f0-9-]{32,36}$/i.test(requestKey)) {
    res.status(400).json({error: 'شناسه درخواست گردونه معتبر نیست.'});
    return;
  }
  await resolveOrInitWallet(caller.uid, req.body?.walletToken);
  try {
    const result = await tapNfcInternalRequest<{
      ok?: boolean; alreadySpun?: boolean; prizeCoins?: number;
      wallet?: {coins?: number; lastDailyDate?: string; adsWatched?: number; nonce?: string; recentAdClaims?: number[]; claimedSocialMissions?: string[]; version?: number};
    }>('/internal/rewards/wheel/spin', {uid: caller.uid, requestKey});
    if (!result.ok || !result.wallet) throw new Error('ثبت نتیجه گردونه در سرور داخلی تأیید نشد.');
    const w = result.wallet;
    const claims = Array.isArray(w.recentAdClaims) ? w.recentAdClaims.map(Number).filter(Number.isFinite) : [];
    const state: AuthoritativeWalletRecord = {
      coins: Math.max(0, Math.min(SERVER_MAX_WALLET_COINS, Math.round(Number(w.coins || 0)))),
      lastDailyDate: typeof w.lastDailyDate === 'string' ? w.lastDailyDate : getServerTodayDateKey(),
      adsWatched: Math.max(0, Math.round(Number(w.adsWatched || 0))),
      nonce: typeof w.nonce === 'string' ? w.nonce : crypto.randomBytes(12).toString('hex'),
      lastClaimAt: claims.length ? claims[claims.length - 1] : 0,
      recentAdClaims: claims,
      claimedSocialMissions: normalizeSocialClaims(w.claimedSocialMissions),
      dbVersion: Math.max(1, Math.round(Number(w.version || 1))),
    };
    serverWalletsByUid.set(caller.uid, state);
    res.json({...buildWalletResponse(caller.uid, state), prizeCoins: result.prizeCoins, alreadySpun: Boolean(result.alreadySpun)});
  } catch (error) {
    if (error instanceof TapNfcInternalError) {
      res.status(error.status).json({error: error.message, code: error.code});
      return;
    }
    throw error;
  }
});

app.post('/api/social-missions/start', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    res.status(401).json({error: 'برای دریافت پاداش عضویت، ورود دستگاه لازم است.'});
    return;
  }
  const missionIdRaw = typeof req.body?.missionId === 'string' ? req.body.missionId.trim() : '';
  if (!(missionIdRaw in SERVER_SOCIAL_MISSIONS)) {
    res.status(400).json({error: 'ماموریت درخواستی معتبر نیست.'});
    return;
  }
  const missionId = missionIdRaw as SocialMissionId;
  const mission = SERVER_SOCIAL_MISSIONS[missionId];
  const rawToken = req.body?.walletToken ?? req.headers['x-wallet-token'];
  const state = await resolveOrInitWallet(caller.uid, rawToken);

  if (state.claimedSocialMissions.includes(missionId)) {
    res.status(409).json({
      code: 'SOCIAL_ALREADY_CLAIMED',
      error: `پاداش «${mission.title}» قبلاً برای شما ثبت شده است (هر کاربر یک‌بار).`,
      ...buildWalletResponse(caller.uid, state),
    });
    return;
  }

  if (tapNfcWalletEnabled()) {
    const sessionId = crypto.randomUUID();
    const expiresAt = Date.now() + 20 * 60 * 1000;
    const missionToken = signHmacPayload({sid: sessionId, uid: caller.uid, missionId, exp: expiresAt});
    const opened = await tapNfcInternalRequest<{
      ok?: boolean; targetUrl?: string; rewardCoins?: number; minAwaySeconds?: number;
    }>('/internal/rewards/social/open', {
      uid: caller.uid,
      missionId,
      tokenHash: crypto.createHash('sha256').update(missionToken).digest('hex'),
    });
    res.json({
      missionToken,
      missionId,
      rewardCoins: opened.rewardCoins ?? mission.rewardCoins,
      minAwaySeconds: opened.minAwaySeconds ?? mission.minAwaySeconds,
    });
    return;
  }

  const now = Date.now();
  if (socialSessionsMap.size > 2000) {
    for (const [k, v] of socialSessionsMap) {
      if (v.expiresAt < now || v.claimed) socialSessionsMap.delete(k);
    }
  }

  const sessionId = crypto.randomBytes(16).toString('hex');
  const session: SocialMissionSessionRecord = {
    sessionId,
    uid: caller.uid,
    missionId,
    rewardCoins: mission.rewardCoins,
    minClaimAt: now + mission.minAwaySeconds * 1000,
    expiresAt: now + 20 * 60 * 1000,
    claimed: false,
  };
  socialSessionsMap.set(sessionId, session);

  const missionToken = signHmacPayload({
    sid: sessionId,
    uid: caller.uid,
    missionId,
    exp: session.expiresAt,
  });

  res.json({
    missionToken,
    missionId,
    rewardCoins: mission.rewardCoins,
    minAwaySeconds: mission.minAwaySeconds,
  });
});

app.post('/api/social-missions/claim', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    res.status(401).json({error: 'احراز هویت دستگاه تایید نشد.'});
    return;
  }
  const parsed = verifyHmacPayload<{sid?: string; uid?: string; missionId?: string; exp?: number}>(
    req.body?.missionToken
  );
  if (!parsed || typeof parsed.sid !== 'string' || parsed.uid !== caller.uid) {
    res.status(403).json({error: 'توکن ماموریت معتبر نیست؛ لطفاً ابتدا دکمه ورود به صفحه/کانال را بزنید.'});
    return;
  }
  const session = socialSessionsMap.get(parsed.sid);
  if (tapNfcWalletEnabled() && !session) {
    try {
      const tokenHash = crypto.createHash('sha256').update(String(req.body?.missionToken || '')).digest('hex');
      await tapNfcInternalRequest<{ok?: boolean}>('/internal/rewards/social/return', {
        uid: caller.uid,
        missionId: parsed.missionId,
        tokenHash,
      });
      const result = await tapNfcInternalRequest<{
        ok?: boolean; earnedCoins?: number; alreadyClaimed?: boolean;
        wallet?: {coins?: number; lastDailyDate?: string; adsWatched?: number; nonce?: string; recentAdClaims?: number[]; claimedSocialMissions?: string[]; version?: number};
      }>('/internal/rewards/social/claim', {uid: caller.uid, missionId: parsed.missionId, tokenHash});
      if (!result.ok || !result.wallet) throw new Error('ثبت پاداش ماموریت روی سرور داخلی تأیید نشد.');
      const w = result.wallet;
      const claims = Array.isArray(w.recentAdClaims) ? w.recentAdClaims.map(Number).filter(Number.isFinite) : [];
      const state: AuthoritativeWalletRecord = {
        coins: Math.max(0, Math.min(SERVER_MAX_WALLET_COINS, Math.round(Number(w.coins || 0)))),
        lastDailyDate: typeof w.lastDailyDate === 'string' ? w.lastDailyDate : getServerTodayDateKey(),
        adsWatched: Math.max(0, Math.round(Number(w.adsWatched || 0))),
        nonce: typeof w.nonce === 'string' ? w.nonce : crypto.randomBytes(12).toString('hex'),
        lastClaimAt: claims.length ? claims[claims.length - 1] : 0,
        recentAdClaims: claims,
        claimedSocialMissions: normalizeSocialClaims(w.claimedSocialMissions),
        dbVersion: Math.max(1, Math.round(Number(w.version || 1))),
      };
      serverWalletsByUid.set(caller.uid, state);
      res.json({
        ...buildWalletResponse(caller.uid, state),
        earnedCoins: result.earnedCoins ?? 0,
        missionId: parsed.missionId,
      });
      return;
    } catch (error) {
      if (error instanceof TapNfcInternalError) {
        res.status(error.status).json({error: error.message, code: error.code});
        return;
      }
      throw error;
    }
  }
  const now = Date.now();
  if (!session || session.uid !== caller.uid || now > session.expiresAt) {
    res.status(404).json({error: 'مهلت این ماموریت تمام شده است؛ دوباره روی لینک بزنید.'});
    return;
  }
  if (session.claimed) {
    res.status(409).json({error: 'پاداش این ماموریت قبلاً دریافت شده است.'});
    return;
  }

  const mission = SERVER_SOCIAL_MISSIONS[session.missionId];
  const rawToken = req.body?.walletToken ?? req.headers['x-wallet-token'];
  const state = await resolveOrInitWallet(caller.uid, rawToken);
  if (state.claimedSocialMissions.includes(session.missionId)) {
    res.status(409).json({
      code: 'SOCIAL_ALREADY_CLAIMED',
      error: `پاداش «${mission.title}» قبلاً دریافت شده است.`,
      ...buildWalletResponse(caller.uid, state),
    });
    return;
  }

  const previousSocialState = {
    coins: state.coins, claimedSocialMissions: [...state.claimedSocialMissions], nonce: state.nonce,
  };
  session.claimed = true;
  state.coins = Math.min(SERVER_MAX_WALLET_COINS, state.coins + session.rewardCoins);
  state.claimedSocialMissions = normalizeSocialClaims([
    ...state.claimedSocialMissions,
    session.missionId,
  ]);
  state.nonce = crypto.randomBytes(12).toString('hex');
  try { await persistAuthoritativeWallet(caller.uid, state, 'social_mission', 'social:' + session.sessionId); } catch (error) {
    Object.assign(state, previousSocialState);
    session.claimed = false;
    res.status(503).json({error: 'ذخیره امن پاداش ممکن نشد؛ لطفاً دوباره تلاش کنید.'});
    return;
  }

  res.json({
    ...buildWalletResponse(caller.uid, state),
    earnedCoins: session.rewardCoins,
    missionId: session.missionId,
  });
});
app.post('/api/morning-message', async (req, res) => {
  const coinCheck = await consumeCoinReceipt(req, ['ai_morning_message']);
  if (!coinCheck.ok) {
    res.status(coinCheck.status).json({error: coinCheck.error});
    return;
  }

  const ai = getAiClient();
  if (!ai) {
    res.status(503).json({
      error: 'سرویس هوش مصنوعی در دسترس نیست. حالت آفلاین فعال است.',
      offlineFallback: true,
    });
    return;
  }

  try {
    const dayPart = typeof req.body?.dayPart === 'string' ? req.body.dayPart : 'morning';
    const mood = typeof req.body?.mood === 'string' ? req.body.mood : 'پرانرژی و امیدوار';
    const goalsSummary = typeof req.body?.goalsSummary === 'string' ? req.body.goalsSummary : '';
    const recipient = typeof req.body?.recipient === 'string' ? req.body.recipient : 'من و زری';

    const prompt = `یک پیام صمیمی، انگیزشی، ادبی و بسیار دلنشین به زبان فارسی روان و امروزی بنویس برای «${recipient}».
زمان روز: ${dayPart === 'morning' ? 'صبح دل‌انگیز' : dayPart === 'midday' ? 'میانه روز و تجدید انرژی' : 'شامگاه و آرامش شکرگذاری'}
حال و هوای فعلی: ${mood}
${goalsSummary ? `برخی اهداف امروز: ${goalsSummary}` : ''}
پیام باید گرم، واقعی، غیرکلیشه‌ای، پر از امید و عشق به زندگی مشترک و پیشرفت هدفمند باشد.`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        systemInstruction:
          'تو نویسنده و مربی زندگی فارسی‌زبان هستی. پاسخ را فقط با ساختار JSON خواسته‌شده برگردان و از جملات کوتاه، روان و قابل خواندن با صدای بلند استفاده کن.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: {type: Type.STRING, description: 'تیتر کوتاه و الهام‌بخش فارسی'},
            message: {type: Type.STRING, description: 'متن پیام صبحگاهی یا انرژی‌بخش در ۲ تا ۳ جمله روان'},
            affirmation: {type: Type.STRING, description: 'یک جمله تاکیدی مثبت و کوتاه برای تکرار امروز'},
            energyTip: {type: Type.STRING, description: 'یک اقدام عملی کوچک برای بالا بردن انرژی امروز'},
          },
          required: ['title', 'message', 'affirmation', 'energyTip'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    res.json(parsed);
  } catch (err) {
    console.error('Morning message generation failed:', err);
    res.status(500).json({
      error: 'خطا در دریافت پیام هوشمند. از پیام‌های کتابخانه آفلاین استفاده می‌شود.',
    });
  }
});

interface CachedAudioEntry {
  base64: string;
  mimeType: 'audio/wav' | 'audio/mpeg';
}

const ttsServerCache = new Map<string, CachedAudioEntry>();
const MAX_SERVER_TTS_CACHE = 160;
const TTS_DISK_CACHE_DIR = '/tmp/rmz_tts_cache';
const ttsModelCooldownUntil = new Map<string, number>();
const textModelCooldownUntil = new Map<string, number>();

try {
  fs.mkdirSync(TTS_DISK_CACHE_DIR, {recursive: true});
} catch {
  // ignore if tmp dir unavailable
}

function getCacheFilePath(cacheKey: string, ext: 'wav' | 'mp3'): string {
  const hash = crypto.createHash('sha256').update(cacheKey).digest('hex').slice(0, 32);
  return path.join(TTS_DISK_CACHE_DIR, `${hash}.${ext}`);
}

function readCachedAudio(cacheKey: string): CachedAudioEntry | null {
  const mem = ttsServerCache.get(cacheKey);
  if (mem) return mem;
  try {
    const wavPath = getCacheFilePath(cacheKey, 'wav');
    if (fs.existsSync(wavPath)) {
      const buf = fs.readFileSync(wavPath);
      if (buf.length > 44) {
        const entry: CachedAudioEntry = {base64: buf.toString('base64'), mimeType: 'audio/wav'};
        ttsServerCache.set(cacheKey, entry);
        return entry;
      }
    }
    const mp3Path = getCacheFilePath(cacheKey, 'mp3');
    if (fs.existsSync(mp3Path)) {
      const buf = fs.readFileSync(mp3Path);
      if (buf.length > 100) {
        const entry: CachedAudioEntry = {base64: buf.toString('base64'), mimeType: 'audio/mpeg'};
        ttsServerCache.set(cacheKey, entry);
        return entry;
      }
    }
  } catch {
    // ignore disk read errors
  }
  return null;
}

function writeCachedAudio(cacheKey: string, entry: CachedAudioEntry): void {
  if (ttsServerCache.size >= MAX_SERVER_TTS_CACHE) {
    const oldestKey = ttsServerCache.keys().next().value;
    if (oldestKey) ttsServerCache.delete(oldestKey);
  }
  ttsServerCache.set(cacheKey, entry);
  try {
    const ext = entry.mimeType === 'audio/mpeg' ? 'mp3' : 'wav';
    fs.writeFileSync(getCacheFilePath(cacheKey, ext), Buffer.from(entry.base64, 'base64'));
  } catch {
    // ignore disk write errors
  }
}

function escapeXmlForSsml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const FINGLISH_WORD_MAP: Record<string, string> = {
  bahman: 'بَهمن',
  mousaali: 'موساعلی',
  musaali: 'موساعلی',
  mousa: 'موسی',
  musa: 'موسی',
  zari: 'زَری',
  zahra: 'زهرا',
  mehdi: 'مهدی',
  mohammad: 'محمد',
  muhammad: 'محمد',
  ali: 'علی',
  reza: 'رضا',
  hossein: 'حسین',
  hasan: 'حسن',
  sara: 'سارا',
  maryam: 'مریم',
  mina: 'مینا',
  neda: 'ندا',
  amir: 'امیر',
  saeed: 'سعید',
  omid: 'امید',
  navid: 'نوید',
  pouya: 'پویا',
  arash: 'آرش',
  radin: 'رادین',
  negin: 'نگین',
  nasim: 'نسیم',
  mom: 'مامان',
  maman: 'مامان',
  baba: 'بابا',
  dad: 'پدر',
  khanoom: 'خانوم',
  khanom: 'خانم',
  agha: 'آقا',
  jan: 'جان',
  joon: 'جون',
  jun: 'جون',
  salam: 'سَلام',
  slm: 'سَلام',
  salm: 'سَلام',
  khobi: 'خوبی',
  khoobi: 'خوبی',
  khubi: 'خوبی',
  chetori: 'چطوری',
  chetor: 'چطور',
  chetory: 'چطوری',
  merci: 'مِرسی',
  mersi: 'مِرسی',
  mersy: 'مِرسی',
  mamnoon: 'ممنون',
  mamnun: 'ممنون',
  mamnon: 'ممنون',
  fadat: 'فدات',
  fedat: 'فدات',
  azizam: 'عزیزم',
  aziz: 'عزیز',
  eshgham: 'عشقم',
  delam: 'دلم',
  ghorbonet: 'قربونت',
  ghorbunet: 'قربونت',
  khabar: 'خبر',
  chiz: 'چیز',
  chizi: 'چیزی',
  man: 'من',
  to: 'تو',
  shoma: 'شما',
  beman: 'به من',
  behem: 'بهم',
  bezang: 'بزنگ',
  zang: 'زنگ',
  bezan: 'بزن',
  omadam: 'اومدم',
  oomadam: 'اومدم',
  umadam: 'اومدم',
  miram: 'میرم',
  miam: 'میام',
  khone: 'خونه',
  khoone: 'خونه',
  khune: 'خونه',
  kar: 'کار',
  kare: 'کارِ',
  sob: 'صبح',
  sobh: 'صبح',
  shab: 'شب',
  bekheir: 'بخیر',
  bekheyr: 'بخیر',
  khosh: 'خوش',
  are: 'آره',
  bale: 'بله',
  na: 'نه',
  kheili: 'خیلی',
  kheyli: 'خیلی',
  babakhshid: 'ببخشید',
  bebakhshid: 'ببخشید',
  lotfan: 'لطفاً',
  mokhles: 'مخلص',
  dost: 'دوست',
  doost: 'دوست',
  daram: 'دارم',
  dooset: 'دوستت',
  doset: 'دوستت',
  ok: 'اوکِی',
  okay: 'اوکِی',
  hello: 'هلو',
  hi: 'های',
  hey: 'هِی',
  bye: 'بای',
  good: 'گود',
  morning: 'مورنینگ',
  night: 'نایت',
  please: 'پلیز',
  thanks: 'تَنکس',
  thank: 'تَنک',
  sorry: 'ساری',
  love: 'لاو',
  you: 'یو',
  call: 'کال',
  calling: 'کالینگ',
  incoming: 'اینکامینگ',
  from: 'فرام',
  design: 'دیزاین',
  tech: 'تک',
  support: 'ساپورت',
  manager: 'منیجر',
  office: 'آفیس',
  work: 'وُرک',
  home: 'هوم',
  team: 'تیم',
  project: 'پروژه',
  dr: 'دکتر',
  mr: 'آقای',
  mrs: 'خانم',
  ms: 'خانم',
  sms: 'اس‌ام‌اس',
  rcs: 'آر‌سی‌اس',
  vpn: 'وی‌پی‌ان',
  wifi: 'وای‌فای',
};

function transliterateSingleLatinWord(rawWord: string): string {
  const clean = rawWord.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '');
  if (!clean) return rawWord;
  const lower = clean.toLowerCase();
  if (FINGLISH_WORD_MAP[lower]) {
    return FINGLISH_WORD_MAP[lower];
  }

  let s = lower;
  s = s.replace(/tion\b/g, 'شِن');
  s = s.replace(/sion\b/g, 'ژِن');
  s = s.replace(/sh/g, 'ش');
  s = s.replace(/ch/g, 'چ');
  s = s.replace(/kh/g, 'خ');
  s = s.replace(/gh/g, 'ق');
  s = s.replace(/zh/g, 'ژ');
  s = s.replace(/ph/g, 'ف');
  s = s.replace(/th/g, 'ت');
  s = s.replace(/ck/g, 'ک');
  s = s.replace(/qu/g, 'کو');
  s = s.replace(/oo|ou/g, 'او');
  s = s.replace(/ee|ea/g, 'ای');
  s = s.replace(/ai|ay|ey|ei/g, 'اِی');
  s = s.replace(/au|aw/g, 'آ');

  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    const isFirst = i === 0;
    const isLast = i === s.length - 1;
    if (/[\u0600-\u06FF]/.test(ch)) {
      out += ch;
      continue;
    }
    switch (ch) {
      case 'a':
        out += isFirst ? 'آ' : isLast ? 'ا' : 'اَ';
        break;
      case 'b':
        out += 'ب';
        break;
      case 'c':
        out += s[i + 1] === 'e' || s[i + 1] === 'i' || s[i + 1] === 'y' ? 'س' : 'ک';
        break;
      case 'd':
        out += 'د';
        break;
      case 'e':
        out += isFirst ? 'اِ' : isLast ? 'ه' : 'ِ';
        break;
      case 'f':
        out += 'ف';
        break;
      case 'g':
        out += 'گ';
        break;
      case 'h':
        out += 'ه';
        break;
      case 'i':
        out += isFirst ? 'ای' : 'ی';
        break;
      case 'j':
        out += 'ج';
        break;
      case 'k':
        out += 'ک';
        break;
      case 'l':
        out += 'ل';
        break;
      case 'm':
        out += 'م';
        break;
      case 'n':
        out += 'ن';
        break;
      case 'o':
        out += isFirst ? 'اُ' : 'و';
        break;
      case 'p':
        out += 'پ';
        break;
      case 'q':
        out += 'ق';
        break;
      case 'r':
        out += 'ر';
        break;
      case 's':
        out += 'س';
        break;
      case 't':
        out += 'ت';
        break;
      case 'u':
        out += isFirst ? 'او' : 'و';
        break;
      case 'v':
        out += 'و';
        break;
      case 'w':
        out += 'و';
        break;
      case 'x':
        out += 'کس';
        break;
      case 'y':
        out += isFirst ? 'ی' : 'ی';
        break;
      case 'z':
        out += 'ز';
        break;
      default:
        break;
    }
  }
  return out || rawWord;
}

function normalizeFinglishAndEnglishToPersian(input: string): string {
  if (!/[A-Za-z]/.test(input)) return input;
  return input.replace(/[A-Za-z]+(?:['’.-][A-Za-z]+)*/g, (token) => {
    const parts = token.split(/(['’.-])/);
    return parts
      .map((part) => (/^[A-Za-z]+$/.test(part) ? transliterateSingleLatinWord(part) : part === '.' ? ' ' : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  });
}

const latinPhoneticCache = new Map<string, string>();

async function transliterateLatinToPersianPhonetic(input: string, ai: GoogleGenAI | null): Promise<string> {
  if (!/[A-Za-z]{2,}/.test(input)) {
    return input;
  }
  const cached = latinPhoneticCache.get(input);
  if (cached) return cached;

  const heuristic = normalizeFinglishAndEnglishToPersian(input);
  if (!ai || Date.now() < (textModelCooldownUntil.get('gemini-4-hydrogen') ?? 0)) {
    return heuristic;
  }

  try {
    const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), 2800));
    const genPromise = ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `متن زیر ترکیبی از فارسی و نام‌ها یا پیامک‌های فینگلیش/انگلیسی است.
فقط بخش‌های حروف انگلیسی/فینگلیش را به شکل خوانا و دقیق به خط فارسی آوایی (با اعراب کوتاه در صورت نیاز مثل بَهمن موساعلی، سَلام، زَری، دیزاین، کال) بازنویسی کن تا یک گوینده فارسی‌زبان بدون مکث و اشتباه بخواند.
کلمات فارسی موجود، علائم و معنی جمله را هیچ تغییری نده و هیچ توضیح اضافه‌ای ننویس؛ فقط متن آماده خواندن را برگردان:

${input}`,
      config: {
        thinkingConfig: {thinkingLevel: ThinkingLevel.LOW},
      },
    });

    const resp = await Promise.race([genPromise, timeoutPromise]);
    const rawOut = resp && typeof resp === 'object' && 'text' in resp ? (resp.text ?? '').trim() : '';
    const cleaned = rawOut
      .replace(/^["«']+|["»']+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (cleaned && !/[A-Za-z]{2,}/.test(cleaned) && cleaned.length <= input.length * 4 + 40) {
      if (latinPhoneticCache.size >= 300) {
        const first = latinPhoneticCache.keys().next().value;
        if (first) latinPhoneticCache.delete(first);
      }
      latinPhoneticCache.set(input, cleaned);
      return cleaned;
    }
  } catch {
    // Fall back silently to fast deterministic Finglish transliteration
  }

  return heuristic;
}

async function synthesizeEdgePersianMp3(text: string, voiceName: string): Promise<string | null> {
  const voiceProfiles: Record<string, {edgeVoice: string; rate: string; pitch: string}> = {
    Kore: {edgeVoice: 'fa-IR-DilaraNeural', rate: '+0%', pitch: '+2Hz'},
    Zephyr: {edgeVoice: 'fa-IR-DilaraNeural', rate: '-6%', pitch: '+0Hz'},
    Puck: {edgeVoice: 'fa-IR-FaridNeural', rate: '+6%', pitch: '+12Hz'},
    Charon: {edgeVoice: 'fa-IR-FaridNeural', rate: '-2%', pitch: '-6Hz'},
    Fenrir: {edgeVoice: 'fa-IR-FaridNeural', rate: '+3%', pitch: '+0Hz'},
  };
  const profile = voiceProfiles[voiceName] ?? voiceProfiles.Kore;
  const tts = new MsEdgeTTS({connectionTimeoutMs: 7000, synthesisTimeoutMs: 11000});

  try {
    await tts.setMetadata(profile.edgeVoice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const {audioStream} = tts.toStream(escapeXmlForSsml(text), {
      rate: profile.rate,
      pitch: profile.pitch,
    });

    const chunks: Buffer[] = [];
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('edge-tts timeout')), 10000);
      audioStream.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
      audioStream.on('end', () => {
        clearTimeout(timer);
        resolve();
      });
      audioStream.on('error', (err: Error) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    const buf = Buffer.concat(chunks);
    if (buf.length < 100) return null;
    return buf.toString('base64');
  } catch (err) {
    console.warn('Edge neural Persian TTS fallback error:', err instanceof Error ? err.message : err);
    return null;
  } finally {
    try {
      tts.close();
    } catch {
      // ignore close errors
    }
  }
}

function parseSampleRateFromMimeType(mimeType?: string): number {
  let sampleRate = 24000;
  const rateMatch = mimeType?.match(/rate=(\d+)/i);
  if (rateMatch) {
    const parsed = Number(rateMatch[1]);
    if (Number.isFinite(parsed) && parsed >= 8000 && parsed <= 48000) {
      sampleRate = parsed;
    }
  }
  return sampleRate;
}

function buildWavBufferFromRawPcm(rawPcm: Buffer, sampleRate = 24000): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + rawPcm.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(rawPcm.length, 40);
  return Buffer.concat([header, rawPcm]);
}

function ensureWavBase64(base64Data: string, mimeType?: string): string {
  const raw = Buffer.from(base64Data, 'base64');
  if (raw.length >= 12 && raw.subarray(0, 4).toString('ascii') === 'RIFF') {
    return base64Data;
  }
  return buildWavBufferFromRawPcm(raw, parseSampleRateFromMimeType(mimeType)).toString('base64');
}

function stripRiffHeaderIfPresent(buf: Buffer): Buffer {
  if (buf.length > 44 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WAVE') {
    return Buffer.from(buf.subarray(44));
  }
  return buf;
}

const VOICE_GENDER_HINT: Record<string, string> = {
  Kore: 'Adult female speaker. Warm, affectionate, deeply natural everyday Tehran Persian female voice with smooth fluent phrasing.',
  Zephyr: 'Adult female speaker. Soft, calm, expressive, soothing Tehran Persian female voice with natural human warmth.',
  Puck: 'Young adult male speaker. Warm, cheerful, energetic, crisp everyday Tehran Persian voice.',
  Charon: 'Adult male speaker. Deep baritone, warm, steady, articulate Tehran Persian male voice.',
  Fenrir: 'Adult male speaker. Resonant, confident, clear, natural Tehran Persian male voice.',
};

interface TtsCandidate {
  client: GoogleGenAI;
  model: string;
  is25: boolean;
  withMetadata: boolean;
}

function buildTtsCandidates(baseAi: GoogleGenAI | null, betaAi: GoogleGenAI | null, alphaAi: GoogleGenAI | null): TtsCandidate[] {
  const candidates: TtsCandidate[] = [];
  const now = Date.now();
  const primaryClient = betaAi ?? baseAi;
  const fallbackClient = betaAi ?? baseAi;

  if (primaryClient && now >= (ttsModelCooldownUntil.get('gemini-3.8-flash-lite-tts') ?? 0)) {
    candidates.push({client: primaryClient, model: 'gemini-3.8-flash-lite-tts', is25: false, withMetadata: true});
    if (alphaAi && alphaAi !== primaryClient) {
      candidates.push({client: alphaAi, model: 'gemini-3.8-flash-lite-tts', is25: false, withMetadata: true});
    }
  }
  if (now >= (ttsModelCooldownUntil.get('gemini-2.5-flash-preview-tts') ?? 0) && fallbackClient) {
    candidates.push({client: fallbackClient, model: 'gemini-2.5-flash-preview-tts', is25: true, withMetadata: false});
  }
  if (alphaAi && now >= (ttsModelCooldownUntil.get('gemini-3.8-flash-tts') ?? 0)) {
    candidates.push({client: alphaAi, model: 'gemini-3.8-flash-tts', is25: false, withMetadata: true});
  }
  return candidates;
}

function recordTtsCandidateError(cand: TtsCandidate, voiceName: string, err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const isExpectedFallback =
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('quota') ||
    msg.includes('NOT_FOUND');
  if (isExpectedFallback) {
    console.info(`TTS fallback from ${cand.model} (${voiceName}) to next engine.`);
  } else {
    console.warn(`TTS on ${cand.model} (${voiceName}) failed:`, msg.slice(0, 180));
  }
  if (
    cand.model.startsWith('gemini-3.8') &&
    (msg.includes('Cannot find field') || msg.includes('INVALID_ARGUMENT') || msg.includes('NOT_FOUND'))
  ) {
    ttsModelCooldownUntil.set(cand.model, Date.now() + 30 * 60 * 1000);
  }
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('quota')) {
    const isDailyLimit = msg.includes('PerDay') || msg.includes('per day');
    ttsModelCooldownUntil.set(cand.model, Date.now() + (isDailyLimit ? 10 * 60 * 1000 : 30 * 1000));
    return true;
  }
  return false;
}

let ttsQueueTail: Promise<void> = Promise.resolve();
let lastTtsCallAt = 0;

function runWithTtsPacing<T>(task: () => Promise<T>): Promise<T> {
  const scheduled = ttsQueueTail.then(async () => {
    const gap = Date.now() - lastTtsCallAt;
    if (gap < 250) {
      await new Promise((r) => setTimeout(r, 250 - gap));
    }
    lastTtsCallAt = Date.now();
    return task();
  });
  ttsQueueTail = scheduled.then(
    () => undefined,
    () => undefined
  );
  return scheduled;
}

app.post('/api/tts', async (req, res) => {
  const usageCheck = await consumeCoinReceipt(req, ['ai_studio_voice']);
  if (!usageCheck.ok) {
    res.status(usageCheck.status).json({error: usageCheck.error});
    return;
  }
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  if (!text) {
    res.status(400).json({error: 'متن برای تبدیل به گفتار ارسال نشده است.'});
    return;
  }
  if (text.length > 1500) {
    res.status(400).json({error: 'طول متن نباید بیشتر از ۱۵۰۰ کاراکتر باشد.'});
    return;
  }

  const allowedVoices = ['Kore', 'Zephyr', 'Puck', 'Charon', 'Fenrir'];
  const voiceName = allowedVoices.includes(req.body?.voiceName) ? req.body.voiceName : 'Kore';
  const forceRefresh = Boolean(req.body?.forceRefresh);
  // v4_gemini cache strictly stores ONLY genuine styled Gemini WAV audio — NEVER robotic Edge MP3 fallbacks.
  const cacheKey = `v4_gemini::${voiceName}::${text}`;
  if (!forceRefresh) {
    const cached = readCachedAudio(cacheKey);
    if (cached && cached.mimeType === 'audio/wav') {
      res.json({
        audioBase64: cached.base64,
        mimeType: cached.mimeType,
        voiceName,
        cached: true,
        provider: 'gemini',
      });
      return;
    }
  }

  const baseAi = getAiClient();
  const betaAi = getTtsAiClient();
  const alphaAi = getAlphaAiClient();
  const speechText = /[A-Za-z]{2,}/.test(text)
    ? await transliterateLatinToPersianPhonetic(text, baseAi ?? betaAi)
    : text;

  const customStyle = typeof req.body?.style === 'string' && req.body.style.trim() ? req.body.style.trim() : '';
  const style = `${VOICE_GENDER_HINT[voiceName]} ${customStyle}`.trim();

  try {
    let wavBase64: string | undefined;
    let modelUsed: string | undefined;
    let sawQuotaError = false;

    if (baseAi || betaAi || alphaAi) {
      const attemptSynthesis = async (): Promise<{
        wavBase64?: string;
        modelUsed?: string;
        sawQuotaError: boolean;
      }> => {
        const candidates = buildTtsCandidates(baseAi, betaAi, alphaAi);

        let foundWav: string | undefined;
        let usedModel: string | undefined;
        let hitQuota = false;

        for (const cand of candidates) {
          if (Date.now() < (ttsModelCooldownUntil.get(cand.model) ?? 0)) {
            continue;
          }
          try {
            const contents = cand.is25
              ? [
                  {
                    role: 'user',
                    parts: [
                      {
                        text: `Read aloud ONLY this exact transcript in warm, fluent, natural Tehran Persian (${style}). Do not add extra words:\n\n${speechText}`,
                      },
                    ],
                  },
                ]
              : cand.withMetadata
                ? [{role: 'user', parts: [{text: speechText, speechMetadata: {style}}]}]
                : [{role: 'user', parts: [{text: speechText}]}];

            const response = await cand.client.models.generateContent({
              model: cand.model,
              contents,
              config: {
                responseModalities: ['AUDIO'],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: {voiceName},
                  },
                },
              },
            });
            const inline = response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
            if (inline?.data) {
              foundWav = ensureWavBase64(inline.data, inline.mimeType);
              usedModel = cand.withMetadata ? `${cand.model}+meta` : cand.model;
              break;
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            if (cand.withMetadata && (msg.includes('speechMetadata') || msg.includes('Cannot find field'))) {
              continue;
            }
            if (recordTtsCandidateError(cand, voiceName, err)) {
              hitQuota = true;
            }
          }
        }
        return {wavBase64: foundWav, modelUsed: usedModel, sawQuotaError: hitQuota};
      };

      const firstRes = await runWithTtsPacing(attemptSynthesis);
      wavBase64 = firstRes.wavBase64;
      modelUsed = firstRes.modelUsed;
      sawQuotaError = firstRes.sawQuotaError;
    }

    if (wavBase64) {
      writeCachedAudio(cacheKey, {base64: wavBase64, mimeType: 'audio/wav'});
      res.json({
        audioBase64: wavBase64,
        mimeType: 'audio/wav',
        voiceName,
        spokenText: speechText,
        provider: 'gemini',
        modelUsed,
      });
      return;
    }

    // Emergency neural fallback (NEVER written to v4_gemini cache so studio voices recover automatically!)
    const edgeMp3 = await synthesizeEdgePersianMp3(speechText, voiceName);
    if (edgeMp3) {
      res.json({
        audioBase64: edgeMp3,
        mimeType: 'audio/mpeg',
        voiceName,
        spokenText: speechText,
        provider: 'neural-fallback',
      });
      return;
    }

    res.json({
      fallbackOffline: true,
      spokenText: speechText,
      reason: sawQuotaError ? 'quota' : 'unavailable',
    });
  } catch (err) {
    console.error('TTS route error:', err instanceof Error ? err.message : err);
    const edgeMp3 = await synthesizeEdgePersianMp3(speechText, voiceName);
    if (edgeMp3) {
      res.json({
        audioBase64: edgeMp3,
        mimeType: 'audio/mpeg',
        voiceName,
        spokenText: speechText,
        provider: 'neural-fallback',
      });
      return;
    }
    res.json({
      fallbackOffline: true,
      spokenText: speechText,
      reason: 'error',
    });
  }
});

app.post('/api/tts-stream', async (req, res) => {
  const usageCheck = await consumeCoinReceipt(req, ['ai_studio_voice']);
  if (!usageCheck.ok) {
    res.status(usageCheck.status).json({error: usageCheck.error});
    return;
  }
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  if (!text) {
    res.status(400).json({error: 'متن برای تبدیل به گفتار ارسال نشده است.'});
    return;
  }
  if (text.length > 1500) {
    res.status(400).json({error: 'طول متن نباید بیشتر از ۱۵۰۰ کاراکتر باشد.'});
    return;
  }

  const allowedVoices = ['Kore', 'Zephyr', 'Puck', 'Charon', 'Fenrir'];
  const voiceName = allowedVoices.includes(req.body?.voiceName) ? req.body.voiceName : 'Kore';
  const forceRefresh = Boolean(req.body?.forceRefresh);
  const cacheKey = `v4_gemini::${voiceName}::${text}`;

  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const sendLine = (payload: Record<string, unknown>) => {
    if (!res.writableEnded && !res.destroyed) {
      res.write(`${JSON.stringify(payload)}\n`);
    }
  };

  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
    }
  });

  if (!forceRefresh) {
    const cached = readCachedAudio(cacheKey);
    if (cached && cached.mimeType === 'audio/wav') {
      sendLine({
        type: 'wav',
        audioBase64: cached.base64,
        mimeType: cached.mimeType,
        voiceName,
        cached: true,
        provider: 'gemini',
      });
      res.end();
      return;
    }
  }

  const baseAi = getAiClient();
  const betaAi = getTtsAiClient();
  const alphaAi = getAlphaAiClient();
  const speechText = /[A-Za-z]{2,}/.test(text)
    ? await transliterateLatinToPersianPhonetic(text, baseAi ?? betaAi)
    : text;

  const customStyle = typeof req.body?.style === 'string' && req.body.style.trim() ? req.body.style.trim() : '';
  const style = `${VOICE_GENDER_HINT[voiceName]} ${customStyle}`.trim();

  let sawQuotaError = false;
  let streamedAnyChunk = false;
  let streamModelUsed: string | undefined;

  try {
    if (baseAi || betaAi || alphaAi) {
      const candidates = buildTtsCandidates(baseAi, betaAi, alphaAi);

      for (const cand of candidates) {
        if (clientClosed || Date.now() < (ttsModelCooldownUntil.get(cand.model) ?? 0)) {
          continue;
        }
        try {
          const contents = cand.is25
            ? [
                {
                  role: 'user',
                  parts: [
                    {
                      text: `Read aloud ONLY this exact transcript in warm, fluent, natural Tehran Persian (${style}). Do not add extra words:\n\n${speechText}`,
                    },
                  ],
                },
              ]
            : cand.withMetadata
              ? [{role: 'user', parts: [{text: speechText, speechMetadata: {style}}]}]
              : [{role: 'user', parts: [{text: speechText}]}];

          const pcmChunks: Buffer[] = [];
          let chunkSampleRate = 24000;
          let emittedInThisAttempt = 0;

          const responseStream = await cand.client.models.generateContentStream({
            model: cand.model,
            contents,
            config: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: {voiceName},
                },
              },
            },
          });

          for await (const chunk of responseStream) {
            if (clientClosed) break;
            const parts = chunk.candidates?.[0]?.content?.parts ?? [];
            for (const part of parts) {
              const inline = part.inlineData;
              if (!inline?.data) continue;
              chunkSampleRate = parseSampleRateFromMimeType(inline.mimeType);
              let rawBuf: Buffer = Buffer.from(inline.data, 'base64');
              if (emittedInThisAttempt === 0) {
                rawBuf = stripRiffHeaderIfPresent(rawBuf);
              }
              if (rawBuf.length === 0) continue;
              pcmChunks.push(rawBuf);
              emittedInThisAttempt++;
              streamedAnyChunk = true;
              sendLine({
                type: 'pcm',
                data: rawBuf.toString('base64'),
                sampleRate: chunkSampleRate,
                model: cand.model,
              });
            }
          }

          if (clientClosed) {
            if (!res.writableEnded) res.end();
            return;
          }

          if (pcmChunks.length > 0) {
            streamModelUsed = cand.withMetadata ? `${cand.model}+meta` : cand.model;
            const fullWavBase64 = buildWavBufferFromRawPcm(Buffer.concat(pcmChunks), chunkSampleRate).toString('base64');
            writeCachedAudio(cacheKey, {base64: fullWavBase64, mimeType: 'audio/wav'});
            sendLine({
              type: 'done',
              provider: 'gemini',
              modelUsed: streamModelUsed,
              spokenText: speechText,
              sampleRate: chunkSampleRate,
            });
            res.end();
            return;
          }
        } catch (err) {
          if (streamedAnyChunk) {
            // Stream broke mid-way after chunks already started playing; close cleanly without mixing engines.
            sendLine({type: 'done', provider: 'gemini', partial: true});
            res.end();
            return;
          }
          const msg = err instanceof Error ? err.message : String(err);
          if (cand.withMetadata && (msg.includes('speechMetadata') || msg.includes('Cannot find field'))) {
            continue;
          }
          if (recordTtsCandidateError(cand, voiceName, err)) {
            sawQuotaError = true;
          }
        }
      }
    }

    if (!clientClosed && !streamedAnyChunk) {
      const edgeMp3 = await synthesizeEdgePersianMp3(speechText, voiceName);
      if (edgeMp3) {
        sendLine({
          type: 'fallback_audio',
          audioBase64: edgeMp3,
          mimeType: 'audio/mpeg',
          voiceName,
          spokenText: speechText,
          provider: 'neural-fallback',
        });
        res.end();
        return;
      }

      sendLine({
        type: 'fallback_offline',
        spokenText: speechText,
        reason: sawQuotaError ? 'quota' : 'unavailable',
      });
    }
    if (!res.writableEnded) res.end();
  } catch (err) {
    console.info('TTS stream fallback notice:', err instanceof Error ? err.message : err);
    if (!clientClosed && !streamedAnyChunk) {
      sendLine({
        type: 'fallback_offline',
        spokenText: speechText,
        reason: 'error',
      });
    }
    if (!res.writableEnded) res.end();
  }
});

app.post('/api/caller-pronounce', async (req, res) => {
  const coinCheck = await consumeCoinReceipt(req, ['ai_phonetic']);
  if (!coinCheck.ok) {
    res.status(coinCheck.status).json({error: coinCheck.error});
    return;
  }

  const ai = getAiClient();
  if (!ai) {
    res.status(503).json({error: 'سرویس آنلاین در دسترس نیست.'});
    return;
  }

  const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const template = typeof req.body?.template === 'string' ? req.body.template.trim() : 'تماس ورودی از طرف {name}';
  if (!rawName) {
    res.status(400).json({error: 'نام مخاطب وارد نشده است.'});
    return;
  }

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `نام مخاطب: "${rawName}"
الگوی اعلام تماس: "${template}"
لطفاً متن نهایی اعلام تماس را طوری بنویس که یک گوینده دوزبانه فارسی و انگلیسی آن را کاملاً روان و بدون مکث اشتباه بخواند. اگر نام فینگلیش است، تلفظ طبیعی آن را حفظ کن و یک راهنمای آوایی کوتاه هم بده.`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            spokenScript: {type: Type.STRING, description: 'متن دقیق و روان برای خواندن توسط سیستم صوتی'},
            persianPhonetic: {type: Type.STRING, description: 'راهنمای تلفظ فارسی برای حالت آفلاین'},
            detectedLanguage: {type: Type.STRING, description: 'persian یا latin یا bilingual'},
          },
          required: ['spokenScript', 'persianPhonetic', 'detectedLanguage'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    res.json(parsed);
  } catch (err) {
    console.error('Caller pronounce helper failed:', err);
    res.status(500).json({error: 'خطا در تحلیل تلفظ نام مخاطب.'});
  }
});

app.post('/api/special-message', async (req, res) => {
  const coinCheck = await consumeCoinReceipt(req, ['ai_special_message']);
  if (!coinCheck.ok) {
    res.status(coinCheck.status).json({error: coinCheck.error});
    return;
  }

  const ai = getAiClient();
  if (!ai) {
    res.status(503).json({
      error: 'سرویس آنلاین پیام‌ساز در دسترس نیست؛ از قالب‌های آماده آفلاین استفاده کنید.',
      offlineFallback: true,
    });
    return;
  }

  const occasion = typeof req.body?.occasion === 'string' ? req.body.occasion.trim() : 'پیام مناسبتی';
  const recipient = typeof req.body?.recipient === 'string' ? req.body.recipient.trim() : 'عزیز دلم';
  const senderName = typeof req.body?.senderName === 'string' ? req.body.senderName.trim() : 'من';
  const tone = typeof req.body?.tone === 'string' ? req.body.tone.trim() : 'صمیمی و گرم';
  const details = typeof req.body?.details === 'string' ? req.body.details.trim() : '';

  try {
    const prompt = `یک پیام فارسی بسیار خوش‌بیان، ادبی اما صمیمی و غیرکلیشه‌ای بنویس.
مناسبت یا موضوع: ${occasion}
مخاطب پیام (برای چه کسی): ${recipient}
فرستنده: ${senderName}
لحن دلخواه: ${tone}
${details ? `نکات یا خاطرات دلخواه برای اشاره در متن: ${details}` : ''}
پیام باید طوری باشد که هم برای ارسال در پیام‌رسان/پیامک عالی باشد و هم وقتی با صدای بلند خوانده می‌شود بسیار دلنشین و طبیعی به گوش برسد.`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        systemInstruction:
          'تو نویسنده چیره‌دست فارسی برای متن‌های صمیمی، تبریک تولد، سالگرد، آشتی، قدردانی و دلگرمی هستی. فقط JSON خواسته‌شده را برگردان.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: {type: Type.STRING, description: 'عنوان کوتاه و زیبا برای پیام'},
            text: {type: Type.STRING, description: 'متن کامل پیام در ۳ تا ۵ جمله روان و احساسی'},
            shortVersion: {type: Type.STRING, description: 'نسخه کوتاه ۱ یا ۲ جمله‌ای مناسب پیامک'},
            occasion: {type: Type.STRING, description: 'نام مناسبت'},
          },
          required: ['title', 'text', 'shortVersion', 'occasion'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    res.json(parsed);
  } catch (err) {
    console.error('Special message generation failed:', err);
    res.status(500).json({error: 'خطا در ساخت پیام مناسبتی هوشمند.'});
  }
});

app.post('/api/batch-phonetic', async (req, res) => {
  const usageCheck = await consumeCoinReceipt(req, ['ai_phonetic']);
  if (!usageCheck.ok) {
    res.status(usageCheck.status).json({error: usageCheck.error});
    return;
  }
  const rawNames = Array.isArray(req.body?.names) ? (req.body.names as unknown[]) : [];
  const cleanNames = Array.from(
    new Set(
      rawNames
        .filter((n): n is string => typeof n === 'string')
        .map((n) => n.trim())
        .filter((n) => n.length > 0 && n.length <= 90)
    )
  ).slice(0, 160);

  if (cleanNames.length === 0) {
    res.json({phonetics: {}});
    return;
  }

  const phonetics: Record<string, string> = {};
  const latinNames: string[] = [];

  for (const name of cleanNames) {
    const lower = name.toLowerCase();
    if (!/[A-Za-z]/.test(name)) {
      phonetics[lower] = name;
    } else {
      phonetics[lower] = normalizeFinglishAndEnglishToPersian(name);
      latinNames.push(name);
    }
  }

  const ai = getAiClient();
  if (ai && latinNames.length > 0) {
    for (let i = 0; i < latinNames.length; i += 80) {
      const chunk = latinNames.slice(i, i + 80);
      try {
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `این فهرست نام‌های مخاطبین دفترچه تلفن است که بخشی یا تمام آن‌ها به خط انگلیسی یا فینگلیش نوشته شده‌اند.
برای هر نام، تلفظ دقیق و بسیار روان آن را به خط فارسی آوایی (با اعراب کوتاه در صورت نیاز مثل بَهمن موساعلی، زَری جان، دکتر احمدی، سارا دِیزاین، بابا، مامان) برگردان تا موتور صوتی فارسی بدون خطا و بدون نیاز به انگلیسی بخواند:
${JSON.stringify(chunk)}`,
          config: {
            thinkingConfig: {thinkingLevel: ThinkingLevel.LOW},
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                entries: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      raw: {type: Type.STRING, description: 'Exact input name string'},
                      persianPhonetic: {type: Type.STRING, description: 'Fluent Persian phonetic spelling'},
                    },
                    required: ['raw', 'persianPhonetic'],
                  },
                },
              },
              required: ['entries'],
            },
          },
        });
        const parsed = JSON.parse((response.text ?? '{}').trim()) as {
          entries?: {raw?: string; persianPhonetic?: string}[];
        };
        for (const item of parsed.entries ?? []) {
          const raw = typeof item.raw === 'string' ? item.raw.trim().toLowerCase() : '';
          const ph = typeof item.persianPhonetic === 'string' ? item.persianPhonetic.trim() : '';
          if (raw && ph && !/[A-Za-z]{2,}/.test(ph)) {
            phonetics[raw] = ph;
          }
        }
      } catch (err) {
        console.warn('Batch phonetic AI chunk fallback:', err instanceof Error ? err.message : err);
      }
    }
  }

  res.json({phonetics});
});

interface ServerMusicTrack {
  id: string;
  title: string;
  artist: string;
  album?: string;
  artworkUrl?: string;
  streamUrl: string;
  fallbackStreamUrls?: string[];
  durationSec?: number;
  isLiveStream?: boolean;
  country?: string;
  tags?: string;
  source: 'audius' | 'archive' | 'radio';
  externalUrl?: string;
}

function isSafePublicAudioUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host === '::1' ||
      host === '[::1]' ||
      host === '[::]' ||
      host === '0.0.0.0' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      host.startsWith('[fe80:') ||
      host.startsWith('fe80:') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function wrapRadioStreamUrl(rawUrl: string): string {
  const cleaned = rawUrl.trim();
  // Route both HTTP and HTTPS audio through Refigho's stream gateway.
  // This keeps the phone from having to reach third-party audio hosts directly.
  if (/^https?:\/\//i.test(cleaned)) {
    return `/api/audio-proxy?url=${encodeURIComponent(cleaned)}`;
  }
  return cleaned;
}

interface RadioBrowserStation {
  stationuuid?: string;
  name?: string;
  url?: string;
  url_resolved?: string;
  homepage?: string;
  favicon?: string;
  tags?: string;
  country?: string;
  countrycode?: string;
  language?: string;
  codec?: string;
  bitrate?: number;
  votes?: number;
}

const CURATED_IRAN_STATIONS: ServerMusicTrack[] = [
  {
    id: 'curated_irib_ava',
    title: 'رادیو آوا · IRIB Radio Ava',
    artist: 'صداوسیمای ایران · موسیقی پاپ، محلی و سنتی',
    streamUrl: 'https://tapnfc.ir/refigho-api/radio-proxy?url=https%3A%2F%2Fs2.cdn1.iranseda.ir%3A1935%2Fliveedge%2Fradio-avaa%2Fplaylist.m3u8',
    isLiveStream: true,
    country: 'ایران',
    tags: 'iran, persian, pop, folk, traditional, music',
    source: 'radio',
    externalUrl: 'https://radioava.ir/',
  },
  {
    id: 'curated_irib_javan',
    title: 'رادیو جوان · IRIB Radio Javan',
    artist: 'صداوسیمای ایران · سرگرمی و موسیقی',
    streamUrl: 'https://tapnfc.ir/refigho-api/radio-proxy?url=https%3A%2F%2Fs1.cdn1.iranseda.ir%3A1935%2Fliveedge%2Fradio-javan%2Fplaylist.m3u8',
    isLiveStream: true,
    country: 'ایران',
    tags: 'iran, persian, pop, entertainment, music',
    source: 'radio',
    externalUrl: 'https://radiojavan.ir/',
  },
  {
    id: 'curated_irib_varzesh',
    title: 'رادیو ورزش · IRIB Radio Varzesh',
    artist: 'صداوسیمای ایران · ورزش و مسابقات',
    streamUrl: 'https://tapnfc.ir/refigho-api/radio-proxy?url=https%3A%2F%2Fs0.cdn1.iranseda.ir%3A1935%2Fliveedge%2Fradio-varzesh%2Fplaylist.m3u8',
    isLiveStream: true,
    country: 'ایران',
    tags: 'iran, persian, sports, sport',
    source: 'radio',
    externalUrl: 'https://radiovarzesh.ir/',
  },
  {
    id: 'curated_navahang',
    title: 'رادیو نواهنگ (موزیک پاپ و آرام ایرانی)',
    artist: 'Radio Navahang · پخش زنده شبانه‌روزی',
    streamUrl: 'https://navairan.com/;stream.nsv',
    isLiveStream: true,
    country: 'ایران / فارسی',
    tags: 'persian, pop, iranian music',
    source: 'radio',
    externalUrl: 'https://navahang.com',
  },
  {
    id: 'curated_persian_vibe',
    title: 'رادیو پرشین وایب (موزیک شاد و مدرن ایرانی)',
    artist: 'Persian Vibe Radio · موسیقی فارسی',
    streamUrl: 'https://radio.aydayazdani.com/stream',
    isLiveStream: true,
    country: 'ایران / فارسی',
    tags: 'persian, pop, music',
    source: 'radio',
  },
  {
    id: 'curated_simorgh',
    title: 'رادیو سیمرغ (آهنگ‌های فارسی و دلنشین)',
    artist: 'Radio Simorgh · پخش زنده فارسی',
    streamUrl: 'https://stream.zeno.fm/9svfnobkrxrvv',
    isLiveStream: true,
    country: 'ایران / فارسی',
    tags: 'persian, music, nostalgic',
    source: 'radio',
  },
  {
    id: 'curated_faaz',
    title: 'رادیو فاز (آهنگ‌های جدید ایرانی)',
    artist: 'Radio Faaz · موزیک فارسی',
    streamUrl: 'https://free.rcast.net/230792',
    isLiveStream: true,
    country: 'ایران / فارسی',
    tags: 'persian, pop',
    source: 'radio',
  },
  {
    id: 'curated_hamsafar',
    title: 'رادیو همسفر (ترانه‌های فارسی و کلاسیک)',
    artist: 'Radio Hamsafar · پخش زنده',
    streamUrl: wrapRadioStreamUrl('http://n10.radiojar.com/pyea7q9h5ehvv'),
    isLiveStream: true,
    country: 'فارسی',
    tags: 'persian, music, traditional',
    source: 'radio',
  },
];

const CURATED_WORLD_CHILL_STATIONS: ServerMusicTrack[] = [
  {
    id: 'curated_somafm_groove',
    title: 'SomaFM Groove Salad (امبینت و آرامش)',
    artist: 'آمریکا · پخش زنده بدون تبلیغ',
    streamUrl: 'https://ice2.somafm.com/groovesalad-128-mp3',
    isLiveStream: true,
    country: 'United States',
    tags: 'ambient, chillout, downtempo',
    source: 'radio',
    externalUrl: 'https://somafm.com/groovesalad/',
  },
  {
    id: 'curated_smooth_chill',
    title: 'Smooth Chill (موزیک آرامش‌بخش شبانه)',
    artist: 'بریتانیا · پخش زنده لایت',
    streamUrl: 'https://media-ssl.musicradio.com/SmoothChill',
    isLiveStream: true,
    country: 'United Kingdom',
    tags: 'chill, lounge, relaxing',
    source: 'radio',
  },
  {
    id: 'curated_somafm_drone',
    title: 'SomaFM Drone Zone (مدیتیشن و خواب آرام)',
    artist: 'آمریکا · صدای فضایی و آرام',
    streamUrl: 'https://ice1.somafm.com/dronezone-128-mp3',
    isLiveStream: true,
    country: 'United States',
    tags: 'ambient, sleep, meditation',
    source: 'radio',
  },
];

const BLOCKED_RADIO_TERMS = [
  'ایران اینترنشنال', 'iran international', 'iranintl',
  'رادیو فردا', 'radio farda', 'radiofarda',
  'رادیو مجاهد', 'مجاهد', 'مجاهدین', 'radio mojahed', 'radio mujahed', 'mojahed', 'mujahed', 'mojahedin', 'mujahedin', 'mujahideen', 'radio mujahideen',
  'زن زندگی آزادی', 'زن، زندگی، آزادی', 'woman life freedom', 'woman life liberty', 'zan zendegi azadi', 'zendegi azadi',
  'رادیو زن زندگی آزادی', 'radio zan zendegi azadi',
  'رادیو پارسا', 'radio parsa', 'parsa radio', 'رادیو بی‌بی‌سی', 'bbc persian', 'bbc farsi', 'رادیو زمانه', 'radio zamaneh',
  'صدای آمریکا', 'voice of america', 'voa persian', 'voa farsi',
  'politics', 'political', 'politics talk', 'political talk', 'political commentary', 'political discussion',
  'political news', 'news', 'news radio', 'radio news', 'bulletin', 'headline', 'current affairs', 'election', 'government', 'opposition', 'activist', 'activism',
  'protest', 'regime change',
  'اخبار', 'خبر', 'خبرگزاری', 'رادیو خبر', 'اخبار فارسی',
  'اخبار سیاسی', 'گفتگوی سیاسی', 'گفت‌وگوی سیاسی', 'بحث سیاسی', 'فعال سیاسی', 'انتخابات', 'حکومت', 'اپوزیسیون', 'اعتراض', 'سیاسی',
  // Explicit/adult sexual-content stations and search terms (token-boundary matching).
  'sex', 'sexual', 'sex radio', 'adult', 'xxx', 'porn', 'pornography', 'erotic', 'nude', 'nudity',
  'سکس', 'پورن', 'پورنوگرافی', 'جنسی', 'محتوای جنسی', 'محتوای بزرگسال', 'بزرگسال', '۱۸+',
];

function normalizeRadioFilterText(value: string): string {
  return value
    .toLocaleLowerCase('fa')
    .replace(/[\u064A\u0649]/g, '\u06CC')
    .replace(/[\u0643]/g, '\u06A9')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

type RadioFilterMetadata = Partial<ServerMusicTrack> & {
  name?: string;
  homepage?: string;
  url?: string;
  url_resolved?: string;
  countrycode?: string;
  genre_id?: string;
  language?: string;
  description?: string;
  website?: string;
  stationuuid?: string;
};

function isBlockedRadioStation(station: RadioFilterMetadata): boolean {
  // Check every directory-provided identifier before a station is mapped or exposed.
  // Stream URLs are inspected as metadata only; their path is never used to infer music genre.
  const haystack = ` ${normalizeRadioFilterText([
    station.id, station.title, station.name, station.artist, station.tags,
    station.country, station.countrycode, station.language, station.genre_id,
    station.description, station.homepage, station.website, station.externalUrl,
    station.url, station.url_resolved, station.streamUrl, station.stationuuid,
  ].filter((value): value is string => typeof value === 'string').join(' '))} `;
  const tokens = new Set(haystack.trim().split(' '));
  if (
    (tokens.has('زن') && tokens.has('زندگی') && tokens.has('آزادی')) ||
    (tokens.has('woman') && tokens.has('life') && tokens.has('freedom')) ||
    (tokens.has('zan') && tokens.has('zendegi') && tokens.has('azadi')) ||
    tokens.has('zza') || haystack.includes(' radio zza ')
  ) return true;
  return BLOCKED_RADIO_TERMS.some((term) => {
    const normalizedTerm = normalizeRadioFilterText(term);
    return normalizedTerm.length > 0 && haystack.includes(` ${normalizedTerm} `);
  });
}

const WORLD_MUSIC_GENRES = [
  'pop', 'jazz', 'rock', 'classical', 'electronic', 'dance', 'country', 'blues',
  'reggae', 'metal', 'indie', 'soul', 'funk', 'ambient', 'chillout', 'lounge',
  'instrumental', 'house', 'techno', 'disco', 'rnb', 'r&b', 'folk', 'soundtrack',
];
const WORLD_SPOKEN_WORD_TERMS = [
  'news', 'talk', 'politics', 'political', 'speech', 'spoken', 'debate',
  'current affairs', 'interview', 'religion', 'sermon', 'preaching',
  'اخبار', 'گفتگو', 'گفت‌وگو', 'سیاسی', 'مذهبی',
];

function isMusicOnlyWorldStation(station: Pick<ServerMusicTrack, 'id' | 'title' | 'artist' | 'tags'>): boolean {
  if (station.id.startsWith('curated_somafm_') || station.id === 'curated_smooth_chill') return true;
  const normalized = normalizeRadioFilterText(`${station.title} ${station.artist} ${station.tags || ''}`);
  const words = new Set(normalized.split(' '));
  if (WORLD_SPOKEN_WORD_TERMS.some((term) => normalized.includes(normalizeRadioFilterText(term)))) return false;
  return WORLD_MUSIC_GENRES.some((genre) => {
    const normalizedGenre = normalizeRadioFilterText(genre);
    return normalizedGenre.includes(' ')
      ? normalized.includes(normalizedGenre)
      : words.has(normalizedGenre);
  });
}

async function queryRadioBrowser(queryPathAndParams: string): Promise<RadioBrowserStation[]> {
  const hosts = ['https://de1.api.radio-browser.info', 'https://all.api.radio-browser.info'];
  for (const host of hosts) {
    try {
      const r = await fetch(`${host}/json/stations/search?${queryPathAndParams}`, {
        headers: {'User-Agent': 'Refigho/1.0'},
        signal: AbortSignal.timeout(6500),
      });
      if (!r.ok) continue;
      const data = await r.json();
      if (Array.isArray(data) && data.length > 0) {
        return data as RadioBrowserStation[];
      }
    } catch {
      // try next mirror
    }
  }
  return [];
}

async function queryTuneInStations(query: string, maxResolve = 6): Promise<ServerMusicTrack[]> {
  const cleaned = query.trim();
  if (!cleaned) return [];
  try {
    const searchUrl = `https://opml.radiotime.com/Search.ashx?query=${encodeURIComponent(cleaned)}&filter=s:station&render=json`;
    const searchRes = await fetch(searchUrl, {
      headers: {'User-Agent': 'Refigho/1.0'},
      signal: AbortSignal.timeout(5500),
    });
    if (!searchRes.ok) return [];
    const json = (await searchRes.json()) as {
      body?: Array<{
        type?: string;
        guide_id?: string;
        preset_id?: string;
        text?: string;
        subtext?: string;
        image?: string;
        genre_id?: string;
      }>;
    };
    const items = (json.body ?? [])
      .filter((item) =>
        item?.type === 'audio' &&
        (item.guide_id || item.preset_id) &&
        item.text &&
        !isBlockedRadioStation({
          title: String(item.text || ''),
          artist: String(item.subtext || ''),
          tags: String(item.genre_id || ''),
          artworkUrl: String(item.image || ''),
        })
      )
      .slice(0, maxResolve);

    const resolved = await Promise.all(
      items.map(async (item): Promise<ServerMusicTrack | null> => {
        const stationId = String(item.guide_id || item.preset_id || '').trim();
        if (!stationId) return null;
        try {
          const tuneRes = await fetch(
            `https://opml.radiotime.com/Tune.ashx?id=${encodeURIComponent(stationId)}&render=json`,
            {
              headers: {'User-Agent': 'Refigho/1.0'},
              signal: AbortSignal.timeout(4500),
            }
          );
          if (!tuneRes.ok) return null;
          const tuneData = (await tuneRes.json()) as {
            body?: Array<{url?: string; media_type?: string; bitrate?: number}>;
          };
          const streams = tuneData.body ?? [];
          const picked = streams.find((s) => {
            const u = String(s?.url || '').trim();
            if (!u) return false;
            const low = u.toLowerCase();
            if (low.includes('georestricted') || low.includes('nostream') || low.includes('.m3u8') || low.includes('.pls')) {
              return false;
            }
            return Boolean(isSafePublicAudioUrl(u));
          });
          if (!picked?.url) return null;
          const parsedUrl = isSafePublicAudioUrl(picked.url);
          if (!parsedUrl) return null;
          return {
            id: `tunein_${stationId}`,
            title: String(item.text || '').trim(),
            artist: [item.subtext ? String(item.subtext).trim() : 'پخش زنده رادیویی', picked.bitrate ? `${picked.bitrate} kbps` : '']
              .filter(Boolean)
              .join(' · '),
            artworkUrl: item.image && String(item.image).startsWith('https://') ? String(item.image) : undefined,
            streamUrl: wrapRadioStreamUrl(parsedUrl.href),
            isLiveStream: true,
            tags: 'tunein, radio',
            source: 'radio',
          };
        } catch {
          return null;
        }
      })
    );
    return resolved.filter((x): x is ServerMusicTrack => x !== null);
  } catch {
    return [];
  }
}

function mapRadioStationsToTracks(stations: RadioBrowserStation[], maxItems = 24): ServerMusicTrack[] {
  const out: ServerMusicTrack[] = [];
  const seenStreams = new Set<string>();

  for (const st of stations) {
    if (isBlockedRadioStation({
      name: st?.name,
      title: st?.name,
      tags: st?.tags,
      country: st?.country,
      countrycode: st?.countrycode,
      homepage: st?.homepage,
      url: st?.url,
      url_resolved: st?.url_resolved,
      stationuuid: st?.stationuuid,
    })) continue;
    const rawName = String(st?.name || '').replace(/\s+/g, ' ').trim();
    const rawStream = String(st?.url_resolved || st?.url || '').trim();
    if (!rawName || rawName.length > 90 || rawName.includes('?ref=')) continue;
    if (rawStream.includes('.m3u8') || rawStream.includes('.pls')) continue;
    const parsedUrl = isSafePublicAudioUrl(rawStream);
    if (!parsedUrl) continue;

    const dedupeKey = parsedUrl.href.toLowerCase();
    if (seenStreams.has(dedupeKey)) continue;
    seenStreams.add(dedupeKey);

    const country = String(st.country || '').trim();
    const bitrateInfo = st.bitrate && st.bitrate > 0 ? `${st.bitrate} kbps` : '';
    const artistParts = ['پخش زنده رادیویی', country, bitrateInfo].filter(Boolean);

    out.push({
      id: `radio_${st.stationuuid || crypto.createHash('md5').update(dedupeKey).digest('hex').slice(0, 12)}`,
      title: rawName,
      artist: artistParts.join(' · '),
      artworkUrl: st.favicon && String(st.favicon).startsWith('https://') ? String(st.favicon) : undefined,
      streamUrl: wrapRadioStreamUrl(parsedUrl.href),
      isLiveStream: true,
      country: country || undefined,
      tags: String(st.tags || '').slice(0, 120) || undefined,
      source: 'radio',
      externalUrl: st.homepage && String(st.homepage).startsWith('http') ? String(st.homepage) : undefined,
    });
    if (out.length >= maxItems) break;
  }
  return out;
}

function buildFallbackMusicQueries(persianMood: string): {
  audiusQuery: string;
  archiveQuery: string;
  radioTag: string;
} {
  const m = persianMood.toLowerCase();
  if (m.includes('آریان') || m.includes('arian')) {
    return {audiusQuery: 'Arian Band', archiveQuery: 'Arian Band OR Persian Pop', radioTag: 'persian'};
  }
  if (m.includes('کالکشن') || m.includes('قدیمی') || m.includes('نوستالژی') || m.includes('خاطره')) {
    return {audiusQuery: 'Persian classics', archiveQuery: 'Persian OR Iranian music', radioTag: 'persian'};
  }
  if (m.includes('شجریان') || m.includes('سنتی') || m.includes('همایون')) {
    return {audiusQuery: 'shajarian persian', archiveQuery: 'shajarian OR santoor OR tar OR persian', radioTag: 'persian'};
  }
  if (m.includes('پاپ') || m.includes('عاشقانه') || m.includes('ملایم')) {
    return {audiusQuery: 'persian pop', archiveQuery: 'persian music OR iranian', radioTag: 'persian'};
  }
  if (m.includes('پیانو') || m.includes('باران') || m.includes('بی‌کلام') || m.includes('رمانتیک')) {
    return {audiusQuery: 'relaxing piano ambient', archiveQuery: 'relaxing piano OR ambient instrumental', radioTag: 'ambient'};
  }
  if (m.includes('رادیو') || m.includes('لایت') || m.includes('آرامش')) {
    return {audiusQuery: 'chill ambient instrumental', archiveQuery: 'ambient OR persian classical', radioTag: 'chillout'};
  }
  return {audiusQuery: 'persian chill', archiveQuery: 'persian OR relaxing instrumental', radioTag: 'ambient'};
}

async function fetchArchiveFullTracks(query: string): Promise<ServerMusicTrack[]> {
  try {
    const searchUrl = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(`(${query}) AND mediatype:(audio)`)}&fl[]=identifier,title,creator&sort[]=downloads+desc&rows=14&output=json`;
    const searchRes = await fetch(searchUrl, {signal: AbortSignal.timeout(5500)});
    if (!searchRes.ok) return [];
    const searchJson = (await searchRes.json()) as {
      response?: {docs?: {identifier?: string; title?: string; creator?: string | string[]}[]};
    };
    const docs = searchJson?.response?.docs ?? [];
    if (docs.length === 0) return [];

    const metaResults = await Promise.allSettled(
      docs.slice(0, 8).map(async (doc) => {
        if (!doc.identifier) return [];
        const mRes = await fetch(`https://archive.org/metadata/${encodeURIComponent(doc.identifier)}/files`, {
          signal: AbortSignal.timeout(4500),
        });
        if (!mRes.ok) return [];
        const mJson = (await mRes.json()) as {
          result?: {name?: string; format?: string; title?: string; artist?: string; length?: string}[];
        };
        const files = (mJson.result ?? []).filter((f) => {
          const name = String(f.name || '').toLowerCase();
          const secs = parseFloat(String(f.length || '0'));
          return (name.endsWith('.mp3') || name.endsWith('.ogg')) && (!Number.isFinite(secs) || secs === 0 || secs >= 45);
        });
        const tracksForDoc: ServerMusicTrack[] = [];
        for (const f of files.slice(0, 3)) {
          if (!f.name) continue;
          const secsRaw = parseFloat(String(f.length || '0'));
          const durationSec = Number.isFinite(secsRaw) && secsRaw >= 45 ? Math.round(secsRaw) : undefined;
          const cleanName = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
          const creator = Array.isArray(doc.creator) ? doc.creator[0] : doc.creator;
          tracksForDoc.push({
            id: `archive_${doc.identifier}_${tracksForDoc.length}`,
            title: String(f.title || doc.title || cleanName),
            artist: String(f.artist || creator || 'آرشیو موسیقی'),
            streamUrl: `https://archive.org/download/${encodeURIComponent(doc.identifier)}/${f.name.split('/').map(encodeURIComponent).join('/')}`,
            durationSec,
            source: 'archive',
            externalUrl: `https://archive.org/details/${encodeURIComponent(doc.identifier)}`,
          });
        }
        return tracksForDoc;
      })
    );

    const out: ServerMusicTrack[] = [];
    for (const r of metaResults) {
      if (r.status === 'fulfilled') out.push(...r.value);
    }
    return out;
  } catch {
    return [];
  }
}

const IRANIAN_MUSIC_SEARCH_HOSTS = [
  'radiojavan.com', 'radiojavan.top', 'navahang.com', 'avayeirani.com',
  'iranimusic.com', 'donyayeahang.ir', 'sonalos.com', 'iranibeat.ir',
  'iromusic.live', 'hailymusic.ir', 'biya2ahang.ir', 'music.iranseda.ir',
  'beeptunes.com', 'navaak.com',
] as const;

const PERSIAN_TO_ENGLISH_MUSIC_TOKENS: Record<string, string[]> = {
  سنتی: ['persian', 'traditional', 'iranian', 'santoor', 'tar', 'setar'],
  شجریان: ['shajarian', 'homayoun', 'homayun'],
  همایون: ['homayoun', 'shajarian'],
  پیانو: ['piano'],
  باران: ['rain', 'ambient', 'relaxing'],
  ملایم: ['soft', 'chill', 'calm', 'relaxing', 'ambient'],
  آرام: ['calm', 'chill', 'ambient', 'relaxing', 'peaceful'],
  آرامش: ['relaxing', 'calm', 'meditation', 'ambient'],
  پاپ: ['pop', 'persian'],
  ایرانی: ['persian', 'iranian', 'iran'],
  بی: ['instrumental'],
  کلام: ['instrumental'],
  بیکلام: ['instrumental'],
  رمانتیک: ['romantic', 'love', 'piano'],
  عاشقانه: ['romantic', 'love', 'persian'],
  لایت: ['light', 'lounge', 'chill', 'ambient'],
  آریان: ['arian', 'band'],
  قدیمی: ['classic', 'oldies', 'persian', 'nostalgia'],
  نوستالژی: ['nostalgia', 'classic', 'oldies', 'persian'],
  خاطره: ['nostalgia', 'classic', 'persian'],
  شاد: ['happy', 'upbeat', 'dance', 'persian'],
  غمگین: ['sad', 'melancholic', 'piano'],
  ویولن: ['violin'],
  گیتار: ['guitar', 'acoustic'],
  تار: ['tar', 'persian'],
  سه: ['setar'],
  سنتور: ['santoor', 'santur'],
  نی: ['ney', 'flute'],
  سیاوش: ['siavash'],
  قمیشی: ['ghomayshi', 'ghomeyshi', 'qomayshi'],
  داریوش: ['dariush', 'daryoush'],
  ابی: ['ebi'],
  گوگوش: ['googoosh', 'gougoush'],
  معین: ['moein'],
  هایده: ['hayedeh'],
  مهستی: ['mahasti'],
  شادمهر: ['shadmehr', 'aghili'],
  عقیلی: ['aghili'],
  چاوشی: ['chavoshi'],
  محسن: ['mohsen'],
  یگانه: ['yeganeh'],
  خواجه: ['khajeh'],
  امیری: ['amiri'],
  فرزاد: ['farzad'],
  فرزین: ['farzin'],
  بهنام: ['behnam'],
  بانی: ['bani'],
  رضا: ['reza'],
  صادقی: ['sadeghi'],
  علیرضا: ['alireza'],
  قربانی: ['ghorbani'],
  سالار: ['salar'],
  شهرام: ['shahram'],
  ناظری: ['nazeri'],
  کیهان: ['kayhan'],
  کلهر: ['kalhor'],
  لطفی: ['lotfi'],
  مشکاتیان: ['meshkatian'],
  علیزاده: ['alizadeh'],
  افتخاری: ['eftekhari'],
  اصفهانی: ['esfahani'],
  محمد: ['mohammad'],
  مجید: ['majid'],
  انتظامی: ['entezami'],
  حامد: ['hamed'],
  بابک: ['babak'],
  جهانبخش: ['jahanbakhsh'],
  مهدی: ['mehdi'],
  احمدوند: ['ahmadvand'],
  یراحی: ['yarahi'],
  راغب: ['ragheb'],
  مصطفی: ['mostafa'],
  حمید: ['hamid'],
  هیراد: ['hirad'],
  آرون: ['aron'],
  افشار: ['afshar'],
  گرشا: ['garsha'],
  رضایی: ['rezaei'],
  سینا: ['sina'],
  درخشنده: ['derakhshandeh'],
  ایهام: ['ehaam'],
  ماکان: ['macan'],
  بند: ['band'],
  هوروش: ['hoorosh'],
};

function musicQueryVariants(raw: string): string[] {
  const q = raw.replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/\u200c/g, ' ').replace(/\s+/g, ' ').trim();
  const cleaned = q.replace(/^(?:لطفا\s*)?(?:آهنگ|موزیک|موسیقی)\s+/, '').trim();
  const variants = [q, cleaned];
  const searchStopWords = new Set(['آلبوم', 'آلبوم‌های', 'آلبومهای', 'کالکشن', 'کالکشن‌های', 'مجموعه', 'آهنگ', 'آهنگ‌های', 'ترانه', 'گروه', 'خواننده', 'سبک', 'موزیک', 'موسیقی', 'جدید', 'قدیمی', 'های', 'ترین', 'و', 'بخش', 'برام']);
  const tokens = cleaned.split(/\s+/).map((word) => word.replace(/[،,.!?؟]/g, '')).filter(Boolean);
  const artist = tokens.filter((word) => !searchStopWords.has(word)).join(' ').trim();
  if (artist && artist !== cleaned) variants.push(artist);

  const mappedEnglish: string[] = [];
  for (const token of tokens) {
    const expansions = PERSIAN_TO_ENGLISH_MUSIC_TOKENS[token];
    if (expansions) {
      mappedEnglish.push(...expansions.slice(0, 2));
    }
  }
  if (mappedEnglish.length > 0) {
    variants.push([...new Set(mappedEnglish)].slice(0, 4).join(' '));
  }
  if (/(آریان|arian)/i.test(q)) variants.push('Arian', 'Arian Band');
  if (/(قدیمی|نوستالژی|خاطره|کالکشن|مجموعه)/.test(q)) variants.push('Persian oldies', 'Iranian classic');
  return [...new Set(variants.filter((v) => v.length >= 2))].slice(0, 5);
}

async function extractPublicMusicPage(result: PublicSearchResult): Promise<ServerMusicTrack | null> {
  const page = isSafePublicAudioUrl(result.url);
  if (!page || !(page.hostname.endsWith('.ir') || IRANIAN_MUSIC_SEARCH_HOSTS.some((host) => page.hostname === host || page.hostname.endsWith('.' + host)))) return null;
  try {
    const response = await fetch(page.href, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 12) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'fa-IR,fa;q=0.9,en;q=0.8',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(9000),
    });
    if (!response.ok) return null;
    const html = (await response.text()).slice(0, 2_000_000);
    const decode = (v: string) => decodeSearchHtml(v.replace(/\\\//g, '/').replace(/\\u0026/g, '&'));
    const candidates = new Set<string>();
    const add = (raw: string) => {
      const value = decode(raw).replace(/&amp;/g, '&').trim();
      if (!value || /^(?:blob:|data:|javascript:)/i.test(value)) return;
      try {
        const u = new URL(value, response.url || page.href);
        if (isSafePublicAudioUrl(u.href) && /\.(?:mp3|m4a|aac|ogg|oga|wav|flac)(?:$|[?#])/i.test(u.href)) candidates.add(u.href);
      } catch {}
    };
    for (const match of html.matchAll(/<(?:audio|source)\b[^>]*?src=["']([^"']+)["']/gi)) add(match[1]);
    for (const match of html.matchAll(/<meta\b[^>]*(?:property|name)=["'](?:og:audio|music:song|twitter:player:stream)["'][^>]*content=["']([^"']+)["']/gi)) add(match[1]);
    for (const match of html.matchAll(/(?:contentUrl|audioUrl|streamUrl|download_url)\s*["']?\s*:\s*["'](https?:[^"']+)["']/gi)) add(match[1]);
    for (const match of html.matchAll(/https?:[^\s"'<>]+?\.(?:mp3|m4a|aac|ogg|oga|wav|flac)(?:\?[^\s"'<>]*)?/gi)) add(match[0].replace(/\\/g, ''));
    const stream = [...candidates][0] || '';
    const title = decode(html.match(/<meta\b[^>]*property=["']og:title["'][^>]*content=["']([^"']+)/i)?.[1] || html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || result.title).slice(0, 160);
    const artist = decode(html.match(/<meta\b[^>]*name=["']author["'][^>]*content=["']([^"']+)/i)?.[1] || '');
    const album = decode(html.match(/<meta\b[^>]*property=["']music:album["'][^>]*content=["']([^"']+)/i)?.[1] || '');
    return {
      id: 'web_' + Buffer.from(result.url).toString('base64url').slice(0, 32),
      title,
      artist: artist || 'منبع موسیقی ایرانی',
      album: album || undefined,
      streamUrl: stream,
      source: 'archive',
      externalUrl: result.url,
    };
  } catch {
    return null;
  }
}

async function searchIranianMusicWeb(query: string): Promise<{tracks: ServerMusicTrack[]; links: {title: string; url: string}[]}> {
  // No scraping of copyrighted music files. Persian catalogs are linked to
  // their official search pages only; playable tracks come from Audius and
  // Archive.org in fetchPlayableMusicPlaylist.
  const q = encodeURIComponent(query.trim());
  return {
    tracks: [],
    links: [
      {title: 'جستجو در رادیو جوان', url: `https://www.radiojavan.com/search?q=${q}`},
      {title: 'جستجو در نواهنگ', url: `https://navahang.com/?s=${q}`},
      {title: 'جستجو در بیپ‌تونز', url: `https://beeptunes.com/search?q=${q}`},
    ],
  };
}

function normalizeMusicMatchText(value: string): string {
  return value.toLowerCase()
    .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
    .replace(/\u200c/g, ' ')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim();
}

function rankMusicTrack(track: ServerMusicTrack, rawQuery: string): number {
  if (!track.streamUrl) return 0;
  const titleArtist = normalizeMusicMatchText([track.title, track.artist].join(' '));
  const metadata = normalizeMusicMatchText([track.album || '', track.tags || ''].join(' '));
  const haystack = `${titleArtist} ${metadata}`.trim();
  if (!haystack) return 0;
  const stopWords = new Set([
    'آهنگ','آهنگهای','آهنگ‌های','موزیک','موسیقی','خواننده','ترانه','لطفا','لطفاً','برای','پخش','کن','بده','برام',
    'میخوام','میخواهم','و','از','با','در','به','یک','بخش','آرامش','the','a','an','please','music','song','songs','track','tracks'
  ]);
  const rawTerms = normalizeMusicMatchText(rawQuery).split(' ').filter((word) => word.length > 1 && !stopWords.has(word));
  const terms = [...new Set(rawTerms)];
  const englishAliases = [...new Set(
    rawTerms.flatMap((t) => PERSIAN_TO_ENGLISH_MUSIC_TOKENS[t] || [])
  )];
  const matchSets = [terms, englishAliases].filter((set) => set.length > 0);
  if (matchSets.length === 0) return 1;

  let bestScore = 0;
  for (const matchTerms of matchSets) {
    let titleMatches = 0;
    let metadataMatches = 0;
    for (const term of matchTerms) {
      if (titleArtist.includes(term)) titleMatches += 1;
      else if (metadata.includes(term)) metadataMatches += 1;
    }
    const matched = titleMatches + metadataMatches;
    if (matched === 0) continue;
    const coverage = matched / matchTerms.length;
    bestScore = Math.max(
      bestScore,
      titleMatches * 6 + metadataMatches * 2 + coverage * 4 + (track.artworkUrl ? 0.5 : 0)
    );
  }
  return bestScore;
}

async function fetchPlayableMusicPlaylist(moodOrGenre: string, _ai: GoogleGenAI | null): Promise<{tracks: ServerMusicTrack[]; links: {title: string; url: string}[]}> {
  const rawQuery = moodOrGenre.trim().slice(0, 180);
  if (!rawQuery) return {tracks: [], links: []};
  const fallback = buildFallbackMusicQueries(rawQuery);
  const variants = musicQueryVariants(rawQuery);
  const [iranian, audiusResults, archiveResults] = await Promise.all([
    searchIranianMusicWeb(rawQuery),
    Promise.allSettled([...new Set([fallback.audiusQuery, ...variants.slice(0, 3)])].slice(0, 3).map(async (query) => {
      const response = await fetch(
        `https://api.audius.co/v1/tracks/search?query=${encodeURIComponent(query)}&limit=15&app_name=roozhaye`,
        {signal: AbortSignal.timeout(6500)}
      );
      if (!response.ok) return [];
      const payload = await response.json();
      return Array.isArray(payload?.data) ? payload.data : [];
    })),
    Promise.allSettled([fallback.archiveQuery, ...variants.slice(0, 2)].slice(0, 2).map((query) => fetchArchiveFullTracks(query))),
  ]);
  const tracks: ServerMusicTrack[] = [...iranian.tracks];
  const seen = new Set(tracks.map((track) => track.id));
  for (const result of audiusResults) {
    if (result.status !== 'fulfilled') continue;
    for (const item of result.value) {
      if (!item?.id || !item?.title) continue;
      const duration = typeof item.duration === 'number' ? item.duration : 0;
      if (duration > 0 && duration < 45) continue;
      const id = `audius_${item.id}`;
      if (seen.has(id)) continue;
      seen.add(id);
      tracks.push({
        id,
        title: String(item.title),
        artist: String(item.user?.name || item.user?.handle || 'Audius Artist'),
        artworkUrl: item.artwork?.['150x150'] || item.artwork?.['480x480'] || undefined,
        streamUrl: `https://api.audius.co/v1/tracks/${encodeURIComponent(item.id)}/stream?app_name=roozhaye`,
        durationSec: duration >= 45 ? duration : undefined,
        source: 'audius',
        externalUrl: item.permalink ? `https://audius.co${item.permalink}` : undefined,
      });
    }
  }
  for (const result of archiveResults) {
    if (result.status !== 'fulfilled') continue;
    for (const track of result.value) {
      if (!track.streamUrl || seen.has(track.id)) continue;
      seen.add(track.id);
      tracks.push(track);
    }
  }
  const scored = tracks.map((track) => ({track, score: rankMusicTrack(track, rawQuery)}));
  const strictlyMatched = scored
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.track);
  const finalTracks = strictlyMatched;
  const playable = finalTracks.slice(0, 35).map((track) => {
    const direct = String(track.streamUrl || '').trim();
    if (!direct || direct.startsWith('/api/audio-proxy')) return track;
    return {
      ...track,
      streamUrl: wrapRadioStreamUrl(direct),
      fallbackStreamUrls: Array.from(new Set([...(track.fallbackStreamUrls || []), direct])),
    };
  });
  return {tracks: playable, links: iranian.links};
}
app.post('/api/radio-stations', async (req, res) => {
  const category = typeof req.body?.category === 'string' ? req.body.category : 'iran';
  const rawQuery = typeof req.body?.query === 'string' ? req.body.query.trim() : '';

  // Reject explicit/adult searches before querying external radio directories.
  if (rawQuery && isBlockedRadioStation({title: rawQuery, artist: '', tags: ''})) {
    res.json({
      category,
      stations: [],
      notice: 'این عبارت در جستجوی رادیو پشتیبانی نمی‌شود. لطفاً نام یا سبک موسیقی دیگری وارد کنید.',
    });
    return;
  }

  try {
    let tracks: ServerMusicTrack[] = [];
    let notice = '';

    const themedCategory = category.match(/^(traditional|sports|pop|classical|jazz|rock|comedy|children|rap|music)$/);
    if (themedCategory) {
      const [, genre] = themedCategory;
      const genreTags: Record<string, string[]> = {
        traditional: ['traditional', 'folk', 'classical iranian', 'persian traditional'],
        sports: ['sports', 'sport', 'football', 'soccer', 'basketball', 'athletics'],
        pop: ['pop', 'top40', 'hits', 'dance pop'],
        classical: ['classical', 'classical music', 'orchestra'],
        jazz: ['jazz', 'smooth jazz', 'bebop'],
        rock: ['rock', 'classic rock', 'alternative rock', 'metal'],
        comedy: ['comedy', 'humor', 'entertainment'],
        culture: ['culture', 'cultural', 'arts'],
        story: ['story', 'stories', 'radio drama', 'drama'],
        children: ['children', 'kids', 'childrens'],
        rap: ['rap', 'hip hop', 'hip-hop'],
        music: ['music', 'pop', 'top40', 'hits', 'rock', 'jazz', 'classical', 'dance', 'electronic', 'hip hop', 'rap', 'country', 'folk', 'reggae', 'soul', 'blues'],
      };
      const tags = genreTags[genre] || [genre];
      const queries = tags.map((tag) => queryRadioBrowser(new URLSearchParams({
        tag, limit: genre === 'music' ? '45' : '70', hidebroken: 'true', order: 'votes', reverse: 'true',
      }).toString()));
      const results = await Promise.all(queries);
      const directoryTracks = mapRadioStationsToTracks(results.flat(), 180);
      const relevancePatterns: Record<string, RegExp> = {
        sports: /\\b(sport|sports|football|soccer|basketball|athletic|baseball|tennis)\\b|ورزش|فوتبال|بسکتبال|والیبال|تنیس/i,
        traditional: /traditional|folk|classical iranian|persian traditional|سنتی|محلی/i,
        pop: /\\b(pop|top ?40|hits|dance pop)\\b|پاپ/i,
        classical: /classical|orchestra|سمفون|کلاسیک/i,
        jazz: /\\b(jazz|bebop)\\b|جاز/i,
        rock: /\\b(rock|metal|punk)\\b|راک/i,
        comedy: /comedy|humor|entertainment|طنز|کمدی/i,
        culture: /culture|cultural|arts|فرهنگ|هنر/i,
        story: /story|stories|drama|داستان|نمایش/i,
        children: /children|kids|childrens|کودک/i,
        rap: /\\b(rap|hip ?hop)\\b|رپ/i,
        music: /music|pop|top ?40|hits|rock|jazz|classical|dance|electronic|hip ?hop|rap|country|folk|reggae|soul|blues|موسیقی|موزیک|پاپ|رپ|جاز|راک/i,
      };
      const relevance = relevancePatterns[genre];
      const relevant = directoryTracks.filter((station) => {
        const metadata = normalizeRadioFilterText([station.title, station.artist, station.tags || ''].join(' '));
        return relevance.test(metadata);
      });
      const curatedGenre = CURATED_IRAN_STATIONS.filter((c) => relevance.test(normalizeRadioFilterText([c.title, c.artist, c.tags || ''].join(' '))));
      const seenGenre = new Set(curatedGenre.map((c) => c.streamUrl));
      tracks = [...curatedGenre, ...relevant.filter((t) => !seenGenre.has(t.streamUrl))].slice(0, 100);
    } else if (category === 'custom' && rawQuery) {
      let enQuery = rawQuery;
      const persianDict: Record<string, string> = {
        'ایران': 'iran',
        'تهران': 'tehran',
        'شیراز': 'shiraz',
        'اصفهان': 'isfahan',
        'مشهد': 'mashhad',
        'تبریز': 'tabriz',
        'فارسی': 'persian',
        'سنتی': 'persian',
        'پاپ': 'pop',
        'پیانو': 'piano',
        'آرام': 'chillout',
        'جاز': 'jazz',
        'کلاسیک': 'classical',
        'ترکیه': 'turkey',
        'فرانسه': 'france',
        'آلمان': 'germany',
        'آمریکا': 'usa',
        'انگلیس': 'uk',
        'رادیو جوان': 'radio javan',
        'رادیو خورشید': 'radio khorshid',
        'رادیو همراه': 'radio hamrah',
        'رادیو نواهنگ': 'radio navahang',
        'رادیو آوا': 'radio ava',
        'آوا': 'radio ava',
        'رادیو فرهنگ': 'radio farhang',
        'فرهنگ': 'radio farhang',
        'رادیو ورزش': 'radio varzesh',
        'ورزش': 'radio varzesh',
        'جوان': 'radio javan',
        'رادیو پیام': 'radio payam',
        'رادیو صبا': 'irib radio saba',
        'رادیو نمایش': 'irib radio namayesh',
        'رادیو گلها': 'radio golha',
        'رادیو گل ها': 'radio golha',
        'رادیو درویش': 'radio darvish',
        'رادیو فاز': 'radio faaz',
        'رادیو پارسا': 'radio parsa',
        'رادیو فردا': 'radio farda',
        'خورشید': 'radio khorshid',
        'همراه': 'radio hamrah',
        'نواهنگ': 'radio navahang',
        'پیام': 'radio payam',
        'صبا': 'radio saba',
        'نمایش': 'radio namayesh',
        'گلها': 'radio golha',
        'گل ها': 'radio golha',
        'درویش': 'radio darvish',
        'فاز': 'radio faaz',
        'پارسا': 'radio parsa',
        'طنز': 'comedy',
        'کمدی': 'comedy',
        'سرگرمی': 'entertainment',
        'داستان': 'story',
        'نمایش رادیویی': 'radio drama',
        'کودک': 'children',
        'فرهنگی': 'culture',
        'ورزشی': 'sports',
        'فردا': 'radio farda',
      };
      for (const [fa, en] of Object.entries(persianDict)) {
        if (rawQuery.includes(fa)) {
          enQuery = en;
          break;
        }
      }
      const ai = getAiClient();
      if (ai && /[\u0600-\u06FF]/.test(rawQuery) && enQuery === rawQuery) {
        try {
          const r = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `Translate this Persian radio station search query into 1 or 2 crisp English keywords or station name/country for Radio Browser search (no explanation): "${rawQuery}"`,
            config: {thinkingConfig: {thinkingLevel: ThinkingLevel.LOW}},
          });
          const cand = (r.text ?? '').replace(/["'\n]/g, '').trim();
          if (cand && cand.length <= 40) enQuery = cand;
        } catch {
          // keep fallback
        }
      }

      const curatedMatches = CURATED_IRAN_STATIONS.filter((st) => {
        const hay = `${st.title} ${st.artist} ${st.tags || ''}`.toLowerCase();
        return hay.includes(enQuery.toLowerCase()) || hay.includes(rawQuery.toLowerCase());
      });

      const isNamedStationSearch = /(radio|رادیو|ava|آوا|farhang|فرهنگ|varzesh|ورزش|javan|جوان|payam|پیام|saba|صبا|namayesh|نمایش)/i.test(rawQuery);
      const [byName, byTag, tuneInMatches] = await Promise.all([
        queryRadioBrowser(`name=${encodeURIComponent(enQuery)}&limit=30&hidebroken=true&order=votes&reverse=true`),
        isNamedStationSearch ? Promise.resolve([]) : queryRadioBrowser(`tag=${encodeURIComponent(enQuery.toLowerCase())}&limit=25&hidebroken=true&order=votes&reverse=true`),
        queryTuneInStations(enQuery, 12),
      ]);
      const browserTracks = mapRadioStationsToTracks([...byName, ...byTag], 40);
      const meaningfulTerms = (value: string) => normalizeRadioFilterText(value).split(' ').filter((term) => term.length > 1 && !['radio', 'رادیو', 'station', 'ایستگاه'].includes(term));
      const rawTerms = meaningfulTerms(rawQuery);
      const translatedTerms = meaningfulTerms(enQuery);
      const exactRelevant = (station: ServerMusicTrack) => {
        const haystack = normalizeRadioFilterText(`${station.title} ${station.artist} ${station.tags || ''} ${station.externalUrl || ''}`);
        return [rawTerms, translatedTerms].some((terms) => terms.length > 0 && terms.every((term) => haystack.includes(term)));
      };
      const seen = new Set<string>();
      for (const item of [...curatedMatches, ...tuneInMatches, ...browserTracks].filter(exactRelevant)) {
        const key = item.streamUrl || item.id;
        if (seen.has(key)) continue;
        seen.add(key);
        tracks.push(item);
      }

      if (tracks.length === 0) {
        notice = `برای «${rawQuery}» ایستگاه منطبق پیدا نشد. نام رسمی، املای انگلیسی یا نام شهر را هم امتحان کنید.`;
      }
    } else if (category === 'persian_music') {
      // One Persian-language catalog across countries. Search both language labels and
      // music-oriented tags so stations outside Iran are not missed by country-only queries.
      const persianQueries = [
        'tag=persian&limit=60&hidebroken=true&order=votes&reverse=true',
        'tag=iranian&limit=40&hidebroken=true&order=votes&reverse=true',
        'language=persian&limit=60&hidebroken=true&order=votes&reverse=true',
        'language=farsi&limit=35&hidebroken=true&order=votes&reverse=true',
        'name=persian&limit=30&hidebroken=true&order=votes&reverse=true',
        'language=persian&tag=pop&limit=25&hidebroken=true&order=votes&reverse=true',
        'language=persian&tag=music&limit=25&hidebroken=true&order=votes&reverse=true',
        'language=persian&tag=dance&limit=20&hidebroken=true&order=votes&reverse=true',
        'language=persian&tag=traditional&limit=20&hidebroken=true&order=votes&reverse=true',
        'language=persian&tag=chillout&limit=15&hidebroken=true&order=votes&reverse=true',
        'countrycode=IR&limit=35&hidebroken=true&order=votes&reverse=true',
      ];
      const directoryResults = await Promise.all(persianQueries.map((query) => queryRadioBrowser(query)));
      const mapped = mapRadioStationsToTracks(directoryResults.flat(), 60);
      const musicCurated = CURATED_IRAN_STATIONS.filter((c) => !c.tags?.includes('news'));
      const seen = new Set(musicCurated.map((c) => c.streamUrl));
      tracks = [...musicCurated, ...mapped.filter((m) => !seen.has(m.streamUrl))].slice(0, 48);
    } else if (category === 'iran') {
      // Keep the Iran category useful while also including Persian stations hosted abroad.
      const directoryResults = await queryRadioBrowser('countrycode=IR&limit=100&hidebroken=true&order=votes&reverse=true');
      const mapped = mapRadioStationsToTracks(directoryResults, 80);
      const iranCurated = CURATED_IRAN_STATIONS.filter((station) => normalizeRadioFilterText(station.country || '') === 'ایران');
      const seen = new Set(iranCurated.map((station) => station.streamUrl));
      tracks = [...iranCurated, ...mapped.filter((station) => !seen.has(station.streamUrl))].slice(0, 80);
    } else if (category === 'persian_fun') {
      // Persian non-political entertainment: comedy, sports, stories and cultural programs.
      const funTags = ['comedy', 'entertainment', 'children', 'music'];
      const funResults = await Promise.all(funTags.map((tag) =>
        queryRadioBrowser(`language=persian&tag=${encodeURIComponent(tag)}&limit=25&hidebroken=true&order=votes&reverse=true`)
      ));
      const farsiResults = await Promise.all(['farsi', 'persian'].map((language) =>
        queryRadioBrowser(`language=${language}&limit=35&hidebroken=true&order=votes&reverse=true`)
      ));
      tracks = mapRadioStationsToTracks([...funResults.flat(), ...farsiResults.flat()], 50);
    } else if (['sports','iran_sports','world_sports','pop','iran_pop','world_pop','traditional','iran_traditional','jazz','iran_jazz','world_jazz','rock','iran_rock','world_rock','rap','iran_rap','world_rap'].includes(category)) {
      const genreTag: Record<string,string> = {
        sports:'sports', iran_sports:'sports', world_sports:'sports',
        pop:'pop', iran_pop:'pop', world_pop:'pop',
        traditional:'traditional', iran_traditional:'traditional',
        jazz:'jazz', iran_jazz:'jazz', world_jazz:'jazz',
        rock:'rock', iran_rock:'rock', world_rock:'rock',
        rap:'rap', iran_rap:'rap', world_rap:'rap',
      };
      const tag = genreTag[category];
      const persianOnly = category.startsWith('iran_') || category === 'traditional';
      const queries = persianOnly
        ? [`language=persian&tag=${tag}&limit=30&hidebroken=true&order=votes&reverse=true`,
           `countrycode=IR&tag=${tag}&limit=30&hidebroken=true&order=votes&reverse=true`]
        : [`tag=${tag}&limit=40&hidebroken=true&order=votes&reverse=true`,
           `language=persian&tag=${tag}&limit=25&hidebroken=true&order=votes&reverse=true`];
      const directoryResults = await Promise.all(queries.map((query) => queryRadioBrowser(query)));
      const mapped = mapRadioStationsToTracks(directoryResults.flat(), 60);
      const curated = CURATED_IRAN_STATIONS.filter((c) => (c.tags || '').split(',').map((t) => t.trim()).includes(tag === 'sports' ? 'sports' : tag));
      const seen = new Set(curated.map((c) => c.streamUrl));
      tracks = [...curated, ...mapped.filter((m) => !seen.has(m.streamUrl))].slice(0, 48);
    } else if (category === 'chill') {
      const [ambient, lounge, piano] = await Promise.all([
        queryRadioBrowser('tag=chillout&limit=14&hidebroken=true&order=votes&reverse=true'),
        queryRadioBrowser('tag=ambient&limit=12&hidebroken=true&order=votes&reverse=true'),
        queryRadioBrowser('tag=piano&limit=10&hidebroken=true&order=votes&reverse=true'),
      ]);
      const mapped = mapRadioStationsToTracks([...ambient, ...lounge, ...piano], 24);
      const seen = new Set(mapped.map((m) => m.streamUrl));
      tracks = [...CURATED_WORLD_CHILL_STATIONS.filter((c) => !seen.has(c.streamUrl)), ...mapped].slice(0, 26);
    } else {
      // 'world'
      // International directory: request music genres only; never use the unfiltered global top list.
      // Global non-political music directory. Discover across many genres and countries,
      // then deduplicate and keep only stations whose metadata indicates music.
      const worldGenreQueries = [
        'pop', 'top40', 'hits', 'jazz', 'smooth jazz', 'rock', 'classic rock',
        'alternative', 'indie', 'classical', 'electronic', 'dance', 'edm',
        'house', 'deep house', 'techno', 'trance', 'disco', 'funk', 'soul',
        'rnb', 'blues', 'country', 'folk', 'reggae', 'latin', 'salsa',
        'bachata', 'afrobeats', 'kpop', 'jpop', 'soundtrack', 'instrumental',
        'ambient', 'chillout', 'lounge', 'easy listening', 'oldies', 'metal',
        'punk', 'world music', 'bollywood', 'arabic music',
      ];
      const worldResults = await Promise.all(
        worldGenreQueries.map((genre) =>
          queryRadioBrowser(`tag=${encodeURIComponent(genre)}&limit=18&hidebroken=true&order=votes&reverse=true`)
        )
      );
      const mapped = mapRadioStationsToTracks(worldResults.flat(), 180);
      const musicOnly = mapped.filter(isMusicOnlyWorldStation);
      tracks = musicOnly.length > 0 ? musicOnly.slice(0, 60) : CURATED_WORLD_CHILL_STATIONS;
    }

    tracks = tracks
      .filter(
        (station) =>
          (Boolean(rawQuery) || !normalizeRadioFilterText(`${station.title} ${station.artist} ${station.id} ${station.tags || ''} ${station.externalUrl || ''}`).includes('parsa')) &&
          !isBlockedRadioStation(station) &&
          !/(^|[,\s])(talk|news|politics|political)([,\s]|$)/i.test(station.tags || '') &&
          (category !== 'world' || isMusicOnlyWorldStation(station))
      )
      .map((station) => {
        const original = String(station.streamUrl || '').trim();
        if (!original) return station;
        let directUrl = original;
        if (original.startsWith('/api/audio-proxy?url=')) {
          try {
            directUrl = new URL(original, 'https://refigho.invalid').searchParams.get('url') || '';
          } catch {
            directUrl = '';
          }
        }
        const proxyUrl = directUrl.startsWith('https://tapnfc.ir/refigho-api/radio-proxy')
          ? directUrl
          : directUrl ? wrapRadioStreamUrl(directUrl) : original;
        const fallbacks = Array.from(new Set([
          ...(station.fallbackStreamUrls || []),
          ...(directUrl && /^https?:\/\//i.test(directUrl) ? [directUrl] : []),
        ])).filter((url) => url !== proxyUrl);
        return {...station, streamUrl: proxyUrl, fallbackStreamUrls: fallbacks};
      });

    res.json({
      category,
      stations: tracks,
      notice: notice || undefined,
    });
  } catch (err) {
    console.error('Radio stations lookup error:', err);
    res.json({
      category,
      stations: (category === 'iran' ? CURATED_IRAN_STATIONS.filter((station) => normalizeRadioFilterText(station.country || '') === 'ایران') : category === 'persian_music' ? CURATED_IRAN_STATIONS : CURATED_WORLD_CHILL_STATIONS).filter((station) => !isBlockedRadioStation(station) && (Boolean(rawQuery) || !normalizeRadioFilterText(`${station.title} ${station.artist} ${station.id}`).includes('parsa'))),
    });
  }
});

type MediaDiagnosticKind = 'radio' | 'music' | 'podcast';
type MediaDiagnosticResult = {
  id: string;
  title: string;
  kind: MediaDiagnosticKind;
  outcome: 'playable' | 'restricted' | 'not_found' | 'upstream_error' | 'not_audio' | 'empty_stream' | 'timeout' | 'connection_error' | 'invalid_url';
  status?: number;
  elapsedMs: number;
  contentType?: string;
  bytesRead?: number;
  rangeSupported?: boolean;
  finalHost?: string;
  reason: string;
};

async function probeMediaSource(source: unknown): Promise<MediaDiagnosticResult> {
  const item = source && typeof source === 'object' ? source as Record<string, unknown> : {};
  const id = typeof item.id === 'string' ? item.id.slice(0, 120) : crypto.randomUUID();
  const title = typeof item.title === 'string' ? item.title.slice(0, 120) : 'منبع بدون نام';
  const kind: MediaDiagnosticKind = item.kind === 'podcast' ? 'podcast' : item.kind === 'music' ? 'music' : 'radio';
  const startedAt = Date.now();
  const rawInput = typeof item.url === 'string' ? item.url.trim() : '';
  let target = rawInput;

  try {
    if (target.startsWith('/api/audio-proxy')) {
      target = new URL(target, 'https://refigho.ai.studio').searchParams.get('url') || '';
    } else if (/^https?:\/\/refigho\.ai\.studio\/api\/audio-proxy/i.test(target)) {
      target = new URL(target).searchParams.get('url') || '';
    }
  } catch {
    target = '';
  }

  const safeUrl = isSafePublicAudioUrl(target);
  if (!safeUrl) {
    return {id, title, kind, outcome: 'invalid_url', elapsedMs: Date.now() - startedAt, reason: 'نشانی منبع معتبر یا عمومی نیست.'};
  }

  try {
    const response = await fetch(safeUrl.href, {
      method: 'GET',
      headers: {
        'User-Agent': 'Refigho-Media-Diagnostics/1.0',
        Accept: 'audio/*, application/ogg, application/octet-stream, */*;q=0.5',
        Range: 'bytes=0-4095',
        'Accept-Encoding': 'identity',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(8000),
    });
    const elapsedMs = Date.now() - startedAt;
    const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const rangeSupported = response.status === 206 || /bytes/i.test(response.headers.get('accept-ranges') || '');
    const finalHost = (() => { try { return new URL(response.url || safeUrl.href).hostname; } catch { return safeUrl.hostname; } })();
    let bytesRead = 0;
    if (response.body) {
      const reader = response.body.getReader();
      try {
        const first = await reader.read();
        bytesRead = first.value?.byteLength || 0;
      } finally {
        try { await reader.cancel(); } catch { /* probe intentionally closes after first chunk */ }
      }
    }

    let outcome: MediaDiagnosticResult['outcome'] = 'playable';
    let reason = 'سرور پاسخ صوتی داده و ابتدای جریان دریافت شد.';
    if (response.status === 401 || response.status === 403) {
      outcome = 'restricted'; reason = 'منبع دسترسی را رد کرد (نیازمند مجوز، هدر یا محدودیت منطقه‌ای).';
    } else if (response.status === 404 || response.status === 410) {
      outcome = 'not_found'; reason = 'نشانی منبع پیدا نشد یا حذف شده است.';
    } else if (response.status === 429 || response.status >= 500) {
      outcome = 'upstream_error'; reason = 'سرور منبع موقتاً خطا می‌دهد یا درخواست‌ها را محدود کرده است.';
    } else if (!response.ok && response.status !== 206) {
      outcome = 'upstream_error'; reason = 'سرور منبع پاسخ موفقی نداد.';
    } else if (contentType.includes('text/html') || contentType.includes('application/json') || contentType.includes('text/xml')) {
      outcome = 'not_audio'; reason = 'به‌جای فایل یا جریان صوتی، صفحه وب یا داده متنی برگشت.';
    } else if (bytesRead === 0) {
      outcome = 'empty_stream'; reason = 'پاسخ دریافت شد اما داده صوتی در ابتدای جریان نرسید.';
    }

    return {id, title, kind, outcome, status: response.status, elapsedMs, contentType: contentType || undefined, bytesRead, rangeSupported, finalHost, reason};
  } catch (error) {
    const elapsedMs = Date.now() - startedAt;
    const message = error instanceof Error ? error.name : '';
    const timedOut = message === 'TimeoutError' || message === 'AbortError';
    return {
      id, title, kind, outcome: timedOut ? 'timeout' : 'connection_error', elapsedMs,
      reason: timedOut ? 'منبع در مهلت ۸ ثانیه پاسخ نداد.' : 'اتصال از سرور رفیقو به منبع برقرار نشد.',
    };
  }
}

app.post('/api/media-diagnostics', async (req, res) => {
  const rawSources = Array.isArray(req.body?.sources) ? req.body.sources.slice(0, 24) : [];
  if (rawSources.length === 0) {
    res.status(400).json({error: 'برای آزمایش، حداقل یک منبع لازم است.'});
    return;
  }

  const results: MediaDiagnosticResult[] = [];
  let nextIndex = 0;
  const worker = async () => {
    while (nextIndex < rawSources.length) {
      const index = nextIndex++;
      results[index] = await probeMediaSource(rawSources[index]);
    }
  };
  await Promise.all(Array.from({length: Math.min(4, rawSources.length)}, () => worker()));

  res.setHeader('Cache-Control', 'no-store');
  res.json({
    checkedAt: Date.now(),
    total: results.length,
    playable: results.filter((item) => item.outcome === 'playable').length,
    failed: results.filter((item) => item.outcome !== 'playable').length,
    results,
  });
});

app.get('/api/audio-proxy', async (req, res) => {
  const target = typeof req.query?.url === 'string' ? req.query.url : '';
  const parsedUrl = isSafePublicAudioUrl(target);
  if (!parsedUrl) {
    res.status(400).json({error: 'نشانی صوتی نامعتبر است.'});
    return;
  }

  // Live radio and full tracks can stream continuously for hours; disable Node request/socket idle timeout.
  req.setTimeout(0);
  res.setTimeout(0);
  req.socket?.setKeepAlive?.(true, 15000);

  const controller = new AbortController();
  const connectTimer = setTimeout(() => controller.abort(), 14000);
  // A GET request may close after its headers are consumed; using req.close here
  // aborts long-lived upstream radio streams. Cancel only when the client response closes.
  res.on('close', () => {
    clearTimeout(connectTimer);
    if (!res.writableEnded) controller.abort();
  });

  try {
    const reqHeaders: Record<string, string> = {'User-Agent': 'RoozhayeManOZari/1.0'};
    if (typeof req.headers.range === 'string') {
      reqHeaders.Range = req.headers.range;
    }
    const upstream = await fetch(parsedUrl.href, {
      headers: reqHeaders,
      redirect: 'follow',
      signal: controller.signal,
    });
    clearTimeout(connectTimer);

    if ((!upstream.ok && upstream.status !== 206) || !upstream.body) {
      res.status(502).json({error: 'پخش جریان صوتی در دسترس نیست.'});
      return;
    }
    res.status(upstream.status);
    const contentType = upstream.headers.get('content-type') || 'audio/mpeg';
    const isHlsPlaylist = /mpegurl|vnd\\.apple\\.mpegurl/i.test(contentType) || /\\.m3u8(?:$|[?#])/i.test(parsedUrl.href);
    if (isHlsPlaylist) {
      // HLS playlists contain relative segment/key/variant URLs. Rewrite every URI
      // through this same-origin gateway so nested playlists and media segments work
      // inside the Android WebView without direct cross-origin requests.
      const playlist = await upstream.text();
      const upstreamBase = upstream.url || parsedUrl.href;
      const toProxy = (raw: string) => {
        const value = raw.trim().replace(/^["']|["']$/g, '');
        if (!value || /^(?:data:|skd:)/i.test(value)) return raw;
        try {
          const absolute = new URL(value, upstreamBase);
          if (!/^https?:$/.test(absolute.protocol) || !isSafePublicAudioUrl(absolute.href)) return raw;
          return '/api/audio-proxy?url=' + encodeURIComponent(absolute.href);
        } catch {
          return raw;
        }
      };
      const rewritten = playlist
        .split(/\\r?\\n/)
        .map((line) => {
          const trimmed = line.trim();
          if (!trimmed) return line;
          if (trimmed.startsWith('#')) {
            return line.replace(/URI=(["'])(.*?)\\1/g, (_match, quote: string, uri: string) => 'URI=' + quote + toProxy(uri) + quote);
          }
          return toProxy(trimmed);
        })
        .join('\\n');
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.send(rewritten);
      return;
    }
    res.setHeader('Content-Type', contentType);
    const contentLength = upstream.headers.get('content-length');
    if (contentLength) res.setHeader('Content-Length', contentLength);
    const contentRange = upstream.headers.get('content-range');
    if (contentRange) res.setHeader('Content-Range', contentRange);
    res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
    res.setHeader('Cache-Control', contentLength ? 'public, max-age=300' : 'no-store');

    const nodeStream = Readable.fromWeb(upstream.body as unknown as Parameters<typeof Readable.fromWeb>[0]);
    nodeStream.on('error', () => {
      if (!res.writableEnded) res.end();
    });
    nodeStream.pipe(res);
  } catch (err) {
    clearTimeout(connectTimer);
    if ((err as {name?: string})?.name !== 'AbortError') {
      console.warn('Audio proxy error:', err instanceof Error ? err.message : err);
    }
    if (!res.headersSent) {
      res.status(502).json({error: 'خطا در دریافت جریان صوتی.'});
    }
  }
});

app.post('/api/night-discover', async (req, res) => {
  const mode = req.body?.mode === 'music' ? 'music' : 'movies';
  const expectedFeature = mode === 'music' ? 'ai_music_discover' : 'ai_movies_discover';
  const coinCheck = await consumeCoinReceipt(req, [expectedFeature]);
  if (!coinCheck.ok) {
    res.status(coinCheck.status).json({error: coinCheck.error});
    return;
  }

  const ai = getAiClient();
  const betaAi = getTtsAiClient();
  const moodOrGenre = typeof req.body?.moodOrGenre === 'string' ? req.body.moodOrGenre.trim() : '';
  const mediaType = typeof req.body?.mediaType === 'string' ? req.body.mediaType : 'both';

  if (mode === 'music') {
    try {
      const discovery = await fetchPlayableMusicPlaylist(moodOrGenre || 'پیانو و موسیقی آرامش‌بخش ایرانی', ai ?? betaAi);
      const tracks = discovery.tracks;
      const seenLinks = new Set<string>();
      const links: {title: string; url: string}[] = [];
      for (const l of discovery.links) {
        if (!l.url || seenLinks.has(l.url)) continue;
        seenLinks.add(l.url);
        links.push(l);
      }
      for (const t of tracks) {
        if (t.externalUrl && !seenLinks.has(t.externalUrl)) {
          seenLinks.add(t.externalUrl);
          links.push({title: `${t.title} — ${t.artist}`, url: t.externalUrl});
        }
      }

      const summaryList = tracks
        .slice(0, 5)
        .map((t, i) => `${i + 1}. ${t.title} اثر ${t.artist}`)
        .join('، ');

      res.json({
        mode: 'music',
        title: `پلی‌لیست آماده پخش: ${moodOrGenre || 'آرامش شبانه'}`,
        markdownText:
          tracks.some((track) => track.streamUrl)
            ? `${tracks.filter((track) => track.streamUrl).length} قطعه با لینک پخش مستقیم و ${discovery.links.length} صفحه از منابع موسیقی پیدا شد.`
            : discovery.links.length > 0
              ? `از سایت‌های موسیقی ${discovery.links.length} صفحه مرتبط پیدا شد؛ برای مواردی که پخش مستقیم در دسترس نیست، صفحه منبع را باز کنید.`
              : 'در منابع قابل دسترس نتیجه‌ای پیدا نشد؛ نام خواننده، آلبوم یا سبک را با املای دیگری هم امتحان کنید.',
        spokenSummary: summaryList
          ? `پلی‌لیست امشب شامل ${summaryList}`
          : 'پلی‌لیست موسیقی آماده است.',
        tracks,
        links,
        fetchedAt: Date.now(),
      });
      return;
    } catch (err) {
      console.error('Music playlist discovery failed:', err);
      res.status(500).json({error: 'خطا در جستجوی پلی‌لیست موسیقی.'});
      return;
    }
  }

  if (!ai && !betaAi) {
    res.status(503).json({
      error: 'برای جستجوی آنلاین شبانه به اتصال اینترنت نیاز است.',
      offlineFallback: true,
    });
    return;
  }

  try {
    const prompt = `۴ ${mediaType === 'series' ? 'سریال' : mediaType === 'movie' ? 'فیلم سینمایی' : 'فیلم سینمایی و سریال'} مطرح یا جدید با امتیاز IMDb بالا (ترجیحاً بالای ۷.۵) که **دوبله فارسی** رسمی یا حرفه‌ای آن در پلتفرم‌های معتبر یا سایت‌های فیلم موجود است را پیدا و معرفی کن${moodOrGenre ? ` در ژانر یا حال‌وهوای: ${moodOrGenre}` : ' (مناسب تماشای شبانه دو نفره، جذاب و خوش‌ساخت)'}.
برای هر مورد دقیقاً ذکر کن:
- نام فارسی و نام انگلیسی + سال انتشار
- امتیاز IMDb و وضعیت دوبله فارسی
- خلاصه داستان کوتاه و جذاب (بدون لو دادن پایان) و دلیل پیشنهاد امشب.`;

    let response;
    const groundedClient = betaAi ?? ai!;
    try {
      response = await groundedClient.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'پاسخ را کاملاً به فارسی روان، منظم و خوانا بنویس. با جستجوی وب فقط موارد واقعی و معتبر را معرفی کن.',
          tools: [{googleSearch: {}}],
        },
      });
    } catch (groundingErr) {
      console.warn(
        'Night discover googleSearch failed, falling back to direct model response:',
        groundingErr instanceof Error ? groundingErr.message : groundingErr,
      );
      const fallbackClient = ai ?? betaAi!;
      response = await fallbackClient.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'پاسخ را کاملاً به فارسی روان، منظم و خوانا بنویس. فقط آثار واقعی و شناخته‌شده با امتیاز واقعی IMDb و دوبله فارسی معروف را معرفی کن.',
        },
      });
    }

    const markdownText = (response.text ?? '').trim();
    const rawChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
    const seen = new Set<string>();
    const links: {title: string; url: string}[] = [];
    for (const chunk of rawChunks) {
      const uri = chunk?.web?.uri;
      if (uri && !seen.has(uri)) {
        seen.add(uri);
        links.push({
          title: chunk?.web?.title || uri,
          url: uri,
        });
      }
    }

    const plainLines = markdownText
      .replace(/[#*_`>[\]()]/g, ' ')
      .replace(/https?:\/\/\S+/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const spokenSummary =
      plainLines.length > 520 ? `${plainLines.slice(0, 520)}...` : plainLines;

    res.json({
      mode,
      title: 'پیشنهاد فیلم و سریال دوبله امتیاز بالا برای امشب',
      markdownText,
      spokenSummary,
      links: links.slice(0, 8),
      fetchedAt: Date.now(),
    });
  } catch (err) {
    console.error('Night discover failed:', err);
    res.status(500).json({error: 'خطا در جستجوی آنلاین شبانه.'});
  }
});



app.post('/api/podcast-search', async (req, res) => {
  const query = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 180) : '';
  if (!query) {
    res.status(400).json({error: 'نام یا موضوع پادکست را وارد کنید.'});
    return;
  }

  const normalizeFa = (value: string) =>
    value
      .replace(/ي/g, 'ی')
      .replace(/ك/g, 'ک')
      .replace(/[ۀة]/g, 'ه')
      .replace(/[\u200c\u200f\u064b-\u065f\u0670]/g, ' ')
      .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
      .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const PERSIAN_FILLER_WORDS = new Set([
    'کتاب',
    'کتابهای',
    'صوتی',
    'پادکست',
    'پادکستهای',
    'فارسی',
    'اپیزود',
    'قسمت',
    'بخش',
    'فصل',
    'جدید',
    'کامل',
    'دانلود',
    'پخش',
    'گوش',
    'در',
    'به',
    'با',
    'از',
    'برای',
    'رو',
    'را',
    'نوشته',
  ]);

  const rawTokens = normalizeFa(query)
    .split(' ')
    .filter((w) => w.length >= 2);
  let coreTokens = rawTokens.filter((w) => !PERSIAN_FILLER_WORDS.has(w));
  if (coreTokens.length === 0) {
    // Allow general topic searches like "کتاب صوتی داستان" when non-language tokens exist,
    // while keeping pure browse queries like "پادکست فارسی" empty so all recent episodes show.
    const strictBrowse = new Set(['پادکست', 'پادکستهای', 'فارسی', 'کتاب', 'صوتی']);
    coreTokens = rawTokens.filter((w) => !strictBrowse.has(w));
  }
  const coreQuery = coreTokens.join(' ');

  const PERSIAN_HUNDREDS: Record<string, number> = {
    صد: 100, یکصد: 100, دویست: 200, سیصد: 300, چهارصد: 400, پانصد: 500,
  };
  const PERSIAN_TENS: Record<string, number> = {
    بیست: 20, سی: 30, چهل: 40, پنجاه: 50, شصت: 60, هفتاد: 70, هشتاد: 80, نود: 90,
  };
  const PERSIAN_UNITS_AND_TEENS: Record<string, number> = {
    نوزدهم: 19, نوزده: 19,
    هجدهم: 18, هجده: 18,
    هفدهم: 17, هفده: 17,
    شانزدهم: 16, شانزده: 16,
    پانزدهم: 15, پانزده: 15,
    چهاردهم: 14, چهارده: 14,
    سیزدهم: 13, سیزده: 13,
    دوازدهم: 12, دوازده: 12,
    یازدهم: 11, یازده: 11,
    دهم: 10, ده: 10,
    نهم: 9, نه: 9,
    هشتم: 8, هشت: 8,
    هفتم: 7, هفت: 7,
    ششم: 6, شش: 6,
    پنجم: 5, پنج: 5,
    چهارم: 4, چهار: 4,
    سوم: 3, سه: 3,
    دوم: 2, دو: 2,
    اول: 1, یکم: 1, یک: 1,
  };

  const parsePersianWordsNumber = (phrase: string): number | null => {
    const clean = normalizeFa(phrase).replace(/\bو\b/g, ' ').replace(/\s+/g, ' ').trim();
    if (!clean) return null;
    const words = clean.split(' ');
    let total = 0;
    let consumed = 0;
    for (const w of words) {
      if (PERSIAN_HUNDREDS[w] !== undefined) {
        total += PERSIAN_HUNDREDS[w];
        consumed++;
      } else if (PERSIAN_TENS[w] !== undefined) {
        total += PERSIAN_TENS[w];
        consumed++;
      } else if (PERSIAN_UNITS_AND_TEENS[w] !== undefined) {
        total += PERSIAN_UNITS_AND_TEENS[w];
        consumed++;
      } else {
        break;
      }
    }
    return consumed > 0 && total > 0 ? total : null;
  };

  const extractEpisodeOrder = (title: string): number | null => {
    const nTitle = normalizeFa(title);
    const numMatch = nTitle.match(/(?:قسمت|اپیزود|بخش|فصل|جلسه|شماره|ep|episode|part)\s*(\d{1,4})/);
    if (numMatch?.[1]) return Number(numMatch[1]);

    const kwPhrase = nTitle.match(
      /(?:قسمت|اپیزود|بخش|فصل|جلسه|شماره)\s+([\u0600-\u06ff\s]{2,40})/
    );
    if (kwPhrase?.[1]) {
      const val = parsePersianWordsNumber(kwPhrase[1]);
      if (val !== null) return val;
    }

    const trailingDigits = nTitle.match(/\b(\d{1,3})\s*$/);
    if (trailingDigits?.[1]) return Number(trailingDigits[1]);

    // Last-resort scan for bounded ordinal tokens anywhere in title (compounds before standalone units)
    const tokens = nTitle.split(' ');
    for (let i = 0; i < tokens.length; i++) {
      if (
        PERSIAN_HUNDREDS[tokens[i]] !== undefined ||
        PERSIAN_TENS[tokens[i]] !== undefined ||
        PERSIAN_UNITS_AND_TEENS[tokens[i]] !== undefined
      ) {
        const val = parsePersianWordsNumber(tokens.slice(i, i + 5).join(' '));
        if (val !== null) return val;
      }
    }
    return null;
  };

  const unescapeXmlEntities = (value: string) =>
    value
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
      .trim();

  const decodeXml = (value: string) =>
    unescapeXmlEntities(value).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

  type ItunesPodcastEntry = {
    collectionId?: number;
    collectionName?: string;
    artistName?: string;
    feedUrl?: string;
    artworkUrl600?: string;
    artworkUrl100?: string;
    trackViewUrl?: string;
    collectionViewUrl?: string;
    primaryGenreName?: string;
    trackName?: string;
    episodeUrl?: string;
    releaseDate?: string;
    trackTimeMillis?: number;
    description?: string;
    shortDescription?: string;
  };

  type ServerPodcastEpisode = {
    title: string;
    audioUrl: string;
    publishedAt?: string;
    description?: string;
    duration?: string;
  };

  const fetchItunes = async (
    term: string,
    entity: 'podcast' | 'podcastEpisode',
    country: string,
    limit: number
  ): Promise<ItunesPodcastEntry[]> => {
    if (!term.trim()) return [];
    try {
      const searchUrl = new URL('https://itunes.apple.com/search');
      searchUrl.searchParams.set('term', term);
      searchUrl.searchParams.set('entity', entity);
      searchUrl.searchParams.set('limit', String(limit));
      searchUrl.searchParams.set('country', country);
      const searchRes = await fetch(searchUrl, {
        headers: {'User-Agent': 'Refigho/1.0'},
        signal: AbortSignal.timeout(6500),
      });
      if (!searchRes.ok) return [];
      const searchData = (await searchRes.json()) as {results?: ItunesPodcastEntry[]};
      return searchData.results ?? [];
    } catch {
      return [];
    }
  };

  const checkDirectAudioAlive = async (url: string): Promise<boolean> => {
    try {
      // Many podcast/CDN hosts reject HEAD while supporting normal streaming GET.
      // A tiny ranged GET is a more reliable availability probe and avoids downloading an episode.
      const r = await fetch(url, {
        method: 'GET',
        headers: {'User-Agent': 'Refigho/1.0', Range: 'bytes=0-1'},
        redirect: 'follow',
        signal: AbortSignal.timeout(9000),
      });
      const ct = (r.headers.get('content-type') || '').toLowerCase();
      const validStatus = r.ok || r.status === 206;
      const validType = !ct.includes('json') && !ct.includes('html') && !ct.includes('xml');
      try { await r.body?.cancel(); } catch { /* best-effort close */ }
      return validStatus && validType;
    } catch {
      return false;
    }
  };

  try {
    const [usPodcasts, corePodcasts, directEpisodes] = await Promise.all([
      fetchItunes(query, 'podcast', 'us', 12),
      coreQuery && normalizeFa(coreQuery) !== normalizeFa(query)
        ? fetchItunes(coreQuery, 'podcast', 'us', 12)
        : Promise.resolve([]),
      coreTokens.length > 0
        ? fetchItunes(coreQuery || query, 'podcastEpisode', 'us', 25)
        : Promise.resolve([]),
    ]);
    const irPodcasts =
      usPodcasts.length + corePodcasts.length < 4
        ? await fetchItunes(coreQuery || query, 'podcast', 'ir', 10)
        : [];

    const podcastMap = new Map<string, ItunesPodcastEntry>();
    const directEpisodesByFeed = new Map<string, Array<{rawAudioUrl: string; ep: ServerPodcastEpisode}>>();

    const registerShow = (p: ItunesPodcastEntry) => {
      const rawFeed = typeof p.feedUrl === 'string' ? p.feedUrl.trim() : '';
      if (!/^https?:\/\/\S+$/i.test(rawFeed) || !isSafePublicAudioUrl(rawFeed)) return '';
      const key = rawFeed.toLowerCase();
      if (!podcastMap.has(key)) {
        podcastMap.set(key, {
          collectionId: p.collectionId,
          collectionName: p.collectionName,
          artistName: p.artistName,
          feedUrl: rawFeed,
          artworkUrl600: p.artworkUrl600,
          artworkUrl100: p.artworkUrl100,
          trackViewUrl: p.trackViewUrl || p.collectionViewUrl,
          primaryGenreName: p.primaryGenreName,
        });
      }
      return key;
    };

    for (const p of [...usPodcasts, ...corePodcasts, ...irPodcasts]) {
      registerShow(p);
    }

    for (const epHit of directEpisodes) {
      const key = registerShow(epHit);
      if (!key || !epHit.episodeUrl || !epHit.trackName) continue;
      const safeEpUrl = isSafePublicAudioUrl(epHit.episodeUrl.trim());
      if (!safeEpUrl) continue;
      const durSec = epHit.trackTimeMillis ? Math.round(epHit.trackTimeMillis / 1000) : 0;
      const durText =
        durSec > 0
          ? `${Math.floor(durSec / 60)}:${String(durSec % 60).padStart(2, '0')}`
          : undefined;
      const arr = directEpisodesByFeed.get(key) ?? [];
      arr.push({
        rawAudioUrl: safeEpUrl.href,
        ep: {
          title: epHit.trackName.trim(),
          audioUrl: wrapRadioStreamUrl(safeEpUrl.href),
          publishedAt: epHit.releaseDate ? epHit.releaseDate.slice(0, 10) : undefined,
          duration: durText,
          description: (epHit.shortDescription || epHit.description || '').slice(0, 280) || undefined,
        },
      });
      directEpisodesByFeed.set(key, arr);
    }

    const candidateFeeds = Array.from(podcastMap.entries()).slice(0, 10);

    const scoredResults = await Promise.all(
      candidateFeeds.map(async ([feedKey, podcast]) => {
        const allParsedEpisodes: ServerPodcastEpisode[] = [];
        const seenEpTitles = new Set<string>();
        let rssReachableWithItems = false;

        try {
          const feedRes = await fetch(podcast.feedUrl!, {
            headers: {'User-Agent': 'Refigho/1.0'},
            signal: AbortSignal.timeout(7000),
          });
          if (feedRes.ok) {
            const xml = await feedRes.text();
            const items = xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? [];
            if (items.length > 0) rssReachableWithItems = true;
            for (const item of items) {
              const titleMatch = item.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
              const enclosureMatch = item.match(/<enclosure\b[^>]*\burl=["']([^"']+)["']/i);
              const mediaContentMatch = item.match(/<media:content\b[^>]*\burl=["']([^"']+)["']/i);
              const dateMatch = item.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i);
              const durationMatch = item.match(/<itunes:duration[^>]*>([\s\S]*?)<\/itunes:duration>/i);
              const descriptionMatch = item.match(
                /<(?:description|itunes:summary)[^>]*>([\s\S]*?)<\/(?:description|itunes:summary)>/i
              );
              const rawAudioUrl = unescapeXmlEntities(enclosureMatch?.[1] || mediaContentMatch?.[1] || '');
              const safeAudio = isSafePublicAudioUrl(rawAudioUrl);
              if (!safeAudio) continue;
              const cleanTitle = decodeXml(titleMatch?.[1] ?? 'قسمت بدون عنوان');
              const tKey = normalizeFa(cleanTitle);
              if (tKey && seenEpTitles.has(tKey)) continue;
              if (tKey) seenEpTitles.add(tKey);
              allParsedEpisodes.push({
                title: cleanTitle,
                audioUrl: wrapRadioStreamUrl(safeAudio.href),
                publishedAt: dateMatch ? decodeXml(dateMatch[1]) : undefined,
                duration: durationMatch ? decodeXml(durationMatch[1]) : undefined,
                description: descriptionMatch ? decodeXml(descriptionMatch[1]).slice(0, 320) : undefined,
              });
            }
          }
        } catch {
          // RSS unavailable or timed out
        }

        // Merge direct iTunes episode hits (rescues older SoundCloud/Anchor items missing from RSS head),
        // but skip dead deleted feeds where RSS was 0 items AND direct audio returns 404.
        const directHits = directEpisodesByFeed.get(feedKey) ?? [];
        if (directHits.length > 0) {
          const canUseDirect =
            rssReachableWithItems || (await checkDirectAudioAlive(directHits[0].rawAudioUrl));
          if (canUseDirect) {
            for (const hit of directHits) {
              const tKey = normalizeFa(hit.ep.title);
              if (tKey && seenEpTitles.has(tKey)) continue;
              if (tKey) seenEpTitles.add(tKey);
              allParsedEpisodes.push(hit.ep);
            }
          }
        }

        // Score & categorize episodes against coreTokens
        const showTitleNorm = normalizeFa(podcast.collectionName || '');
        const showTitleMatchesAll =
          coreTokens.length > 0 && coreTokens.every((t) => showTitleNorm.includes(t));

        const strongTitleMatches: ServerPodcastEpisode[] = [];
        const weakOrDescMatches: ServerPodcastEpisode[] = [];
        const nonMatchingEpisodes: ServerPodcastEpisode[] = [];

        if (coreTokens.length > 0) {
          for (const ep of allParsedEpisodes) {
            const tNorm = normalizeFa(ep.title);
            const dNorm = normalizeFa(ep.description || '');
            const titleHits = coreTokens.filter((t) => tNorm.includes(t)).length;
            const descHits = coreTokens.filter((t) => dNorm.includes(t)).length;
            if (titleHits === coreTokens.length) {
              strongTitleMatches.push(ep);
            } else if (
              (coreTokens.length >= 3 && titleHits >= Math.ceil(coreTokens.length / 2)) ||
              descHits === coreTokens.length
            ) {
              weakOrDescMatches.push(ep);
            } else {
              nonMatchingEpisodes.push(ep);
            }
          }
        }

        const matchedEpisodes =
          strongTitleMatches.length > 0 ? strongTitleMatches : weakOrDescMatches;
        const otherEpisodes =
          strongTitleMatches.length > 0
            ? [...weakOrDescMatches, ...nonMatchingEpisodes]
            : nonMatchingEpisodes;

        // If user searched a specific series/audiobook and episodes are numbered (اپیزود اول، دوم...)
        // sort matched episodes ascending from part 1 -> N so listening starts cleanly at Chapter 1!
        if (matchedEpisodes.length >= 2 || (showTitleMatchesAll && allParsedEpisodes.length >= 2)) {
          const targetArr = matchedEpisodes.length >= 2 ? matchedEpisodes : allParsedEpisodes;
          const orders = targetArr.map((ep) => extractEpisodeOrder(ep.title));
          if (orders.filter((n) => n !== null).length >= Math.min(3, targetArr.length)) {
            targetArr.sort((a, b) => {
              const oa = extractEpisodeOrder(a.title);
              const ob = extractEpisodeOrder(b.title);
              if (oa !== null && ob !== null) return oa - ob;
              if (oa !== null) return -1;
              if (ob !== null) return 1;
              return 0;
            });
          }
        }

        const primaryEpisodes =
          matchedEpisodes.length > 0
            ? matchedEpisodes.slice(0, 60)
            : allParsedEpisodes.slice(0, showTitleMatchesAll ? 60 : 20);
        const secondaryEpisodes =
          matchedEpisodes.length > 0 ? otherEpisodes.slice(0, 25) : [];

        const score =
          (primaryEpisodes.length > 0 ? 50 : -500) +
          (showTitleMatchesAll ? 200 : 0) +
          matchedEpisodes.length * 20;

        return {
          score,
          matchedCount: matchedEpisodes.length,
          showTitleMatchesAll,
          podcast: {
            id: String(podcast.collectionId ?? podcast.feedUrl),
            title: podcast.collectionName ?? 'پادکست بدون نام',
            author: podcast.artistName ?? '',
            artworkUrl: podcast.artworkUrl600 ?? podcast.artworkUrl100 ?? '',
            feedUrl: podcast.feedUrl,
            externalUrl: podcast.trackViewUrl ?? podcast.feedUrl,
            category: podcast.primaryGenreName ?? '',
            totalEpisodes: allParsedEpisodes.length,
            totalFeedEpisodes: allParsedEpisodes.length,
            matchedCount: matchedEpisodes.length,
            episodes: primaryEpisodes,
            otherEpisodes: secondaryEpisodes,
          },
        };
      })
    );

    const withPlayable = scoredResults.filter((r) => r.podcast.episodes.length > 0);
    const pool = withPlayable.length > 0 ? withPlayable : scoredResults;
    const hasTopicMatches =
      coreTokens.length > 0 &&
      pool.some((r) => r.matchedCount > 0 || r.showTitleMatchesAll);
    const filteredPool = hasTopicMatches
      ? pool.filter((r) => r.matchedCount > 0 || r.showTitleMatchesAll)
      : pool;

    filteredPool.sort((a, b) => b.score - a.score);

    res.json({
      query,
      coreQuery: coreQuery || undefined,
      podcasts: filteredPool.map((r) => r.podcast),
      fetchedAt: Date.now(),
    });
  } catch (err) {
    console.error('Podcast search failed:', err);
    res.status(502).json({error: 'جستجوی پادکست موقتاً در دسترس نیست؛ اتصال اینترنت را بررسی کنید.'});
  }
});

function isQuotaExhaustedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.toLowerCase().includes('quota');
}

function isModelNotFoundError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return msg.includes('404') || msg.includes('NOT_FOUND');
}

function isTimeoutError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return msg.includes('timed out') || msg.includes('AbortError');
}

function markTextModelCooldown(modelName: string, err: unknown): void {
  if (isQuotaExhaustedError(err) || isModelNotFoundError(err)) {
    const cooldownMs = isModelNotFoundError(err) ? 60 * 60 * 1000 : 15 * 60 * 1000;
    textModelCooldownUntil.set(modelName, Date.now() + cooldownMs);
  } else if (isTimeoutError(err)) {
    textModelCooldownUntil.set(modelName, Date.now() + 2 * 60 * 1000);
  }
}

function getAvailableTextModels(): string[] {
  const now = Date.now();
  return ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'].filter(
    (m) => now >= (textModelCooldownUntil.get(m) ?? 0)
  );
}

// Online reputation check for unknown callers: searches public web reports.
const callReputationCache = new Map<string, {at: number; reported: boolean; reports: number}>();
app.post('/api/call-reputation', async (req, res) => {
  const raw = String(req.body?.number || '').replace(/[^0-9+]/g, '');
  const digits = raw.replace(/^\+/, '').replace(/^0098/, '0').replace(/^98(?=9\d{9}$)/, '0');
  if (!/^0?9\d{9}$/.test(digits) && !/^\+?\d{7,15}$/.test(raw)) {
    return res.json({reported: false, reports: 0});
  }
  const cached = callReputationCache.get(digits);
  if (cached && Date.now() - cached.at < 24 * 3600 * 1000) {
    return res.json({reported: cached.reported, reports: cached.reports});
  }
  try {
    const results = await Promise.race([
      searchPublicWeb(`"${digits}" مزاحم OR کلاهبردار OR اسپم OR تبلیغاتی`),
      new Promise<PublicSearchResult[]>((resolve) => setTimeout(() => resolve([]), 3500)),
    ]);
    const spamWords = /(مزاحم|کلاهبردار|اسپم|spam|scam|تبلیغاتی|فیشینگ)/i;
    const reports = results.filter((r) =>
      (r.title + ' ' + r.snippet).replace(/[^0-9]/g, '').includes(digits.replace(/^0/, ''))
      && spamWords.test(r.title + ' ' + r.snippet)).length;
    const reported = reports >= 1;
    callReputationCache.set(digits, {at: Date.now(), reported, reports});
    return res.json({reported, reports});
  } catch {
    return res.json({reported: false, reports: 0});
  }
});

app.post('/api/assistant-chat', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    res.status(401).json({error: 'احراز هویت دستگاه انجام نشده است.'});
    return;
  }

  const ai = getAiClient();
  if (!ai) {
    res.status(503).json({error: 'موتور گفت‌وگوی آنلاین در دسترس نیست.'});
    return;
  }

  const assistantName = typeof req.body?.assistantName === 'string' ? req.body.assistantName.slice(0, 40) : 'رفیقو';
  const selfName = typeof req.body?.selfName === 'string' ? req.body.selfName.slice(0, 60) : 'دوست من';
  const partnerName = typeof req.body?.partnerName === 'string' ? req.body.partnerName.slice(0, 60) : '';
  const userMessage = typeof req.body?.userMessage === 'string' ? req.body.userMessage.trim().slice(0, 4000) : '';
  const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
  const history = rawHistory
    .filter((item: {role?: string; text?: string}) =>
      (item?.role === 'user' || item?.role === 'assistant') &&
      typeof item?.text === 'string' && item.text.trim()
    )
    .slice(-12)
    .map((item: {role: 'user' | 'assistant'; text: string}) => ({
      role: item.role === 'assistant' ? 'model' : 'user',
      parts: [{text: item.text.slice(0, 2000)}],
    }));

  if (!userMessage) {
    res.status(400).json({error: 'پیام خالی است.'});
    return;
  }

  try {
    const availableModels = getAvailableTextModels();
    const chatAttempts: Array<{model: string; useThinking: boolean}> = [];
    for (const model of availableModels) {
      if (model === 'gemini-4-hydrogen') {
        chatAttempts.push({model, useThinking: true});
        chatAttempts.push({model, useThinking: false});
      } else {
        chatAttempts.push({model, useThinking: false});
      }
    }
    const chatSystem = `تو مغز گفت‌وگوی «${assistantName}» هستی؛ یک همراه فارسی‌زبان صمیمی، باهوش، دقیق و طبیعی برای ${selfName}${partnerName ? ` و خانواده‌اش، از جمله ${partnerName}` : ''}.
قواعد:
- فارسی محاوره‌ای روان و طبیعی بنویس؛ نه لحن اداری، نه جمله‌های رباتی و کلیشه‌ای.
- سابقه همین مکالمه را واقعاً دنبال کن؛ اگر کاربر به «این»، «اون»، «همون» یا حرف قبلی اشاره کرد، از تاریخچه برای فهم منظور استفاده کن.
- پاسخ را متناسب با سؤال بده؛ برای سؤال ساده کوتاه و برای موضوع پیچیده با توضیح کافی.
- تو از طریق سرور رفیقو به اینترنت و جستجوی زنده وصل هستی؛ هرگز نگو «به اینترنت دسترسی ندارم» یا «آفلاین هستم». اگر پاسخ دقیق نیازمند اطلاعات به‌روز است، بگو همین حالا جستجو می‌کنی.
- اگر چیزی را نمی‌دانی، صادقانه بگو و اطلاعات یا خاطره‌ای جعل نکن.
- تو فقط موتور گفت‌وگویی هستی و به‌تنهایی هیچ تماس، پیام، خرید یا تغییر تنظیمات گوشی را اجرا نمی‌کنی. هر درخواست اجرایی باید به مسیریاب فرمان برنامه سپرده شود؛ هرگز ادعا نکن کاری انجام شده است.
- پاسخ را بدون عنوان و قالب JSON، فقط به صورت متن فارسی برگردان.`;

    let replyText = '';
    let lastChatErr: unknown = null;
    for (const attempt of chatAttempts) {
      if (Date.now() < (textModelCooldownUntil.get(attempt.model) ?? 0)) {
        continue;
      }
      try {
        const response = await withPromiseTimeout(
          ai.models.generateContent({
            model: attempt.model,
            contents: [
              ...history,
              {role: 'user', parts: [{text: userMessage}]},
            ],
            config: {
              systemInstruction: chatSystem,
              ...(attempt.useThinking ? {thinkingConfig: {thinkingLevel: ThinkingLevel.LOW}} : {}),
            },
          }),
          13000,
          `Assistant chat (${attempt.model})`
        );
        const parts = response.candidates?.[0]?.content?.parts ?? [];
        const partsText = parts
          .filter((p) => typeof p?.text === 'string' && !(p as {thought?: boolean}).thought)
          .map((p) => p.text || '')
          .join('')
          .trim();
        replyText = (response.text || partsText || '').trim();
        if (replyText) break;
      } catch (modelErr) {
        lastChatErr = modelErr;
        markTextModelCooldown(attempt.model, modelErr);
        if (isQuotaExhaustedError(modelErr)) {
          console.info(`Assistant chat quota cooldown activated for ${attempt.model}.`);
        } else {
          console.warn(
            `Assistant chat on ${attempt.model} (thinking=${attempt.useThinking}) failed:`,
            modelErr instanceof Error ? modelErr.message.slice(0, 180) : modelErr
          );
        }
      }
    }

    if (!replyText) {
      if (availableModels.length === 0 || isQuotaExhaustedError(lastChatErr)) {
        res.status(429).json({
          error:
            'سرویس هوشمند الان خیلی شلوغ است؛ چند دقیقه دیگر دوباره بپرسید.',
          quotaExceeded: true,
        });
        return;
      }
      if (lastChatErr) {
        console.error('Assistant conversation engine failed:', lastChatErr);
      }
      res.status(502).json({error: 'پاسخ خالی از موتور گفت‌وگو دریافت شد.'});
      return;
    }
    res.json({replyText});
  } catch (err) {
    console.error('Assistant conversation engine failed:', err);
    res.status(500).json({error: 'موتور گفت‌وگو نتوانست پاسخ بسازد.'});
  }
});

type PublicSearchResult = {title: string; url: string; snippet: string};

function decodeSearchHtml(value: string): string {
  return value
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/\s+/g, ' ')
    .trim();
}

function unwrapSearchUrl(rawUrl: string, base: string): string {
  try {
    const parsed = new URL(rawUrl, base);
    let redirected =
      parsed.searchParams.get('uddg') ||
      parsed.searchParams.get('url') ||
      parsed.searchParams.get('q');
    if (!redirected && /(?:^|\.)bing\.com$/i.test(parsed.hostname)) {
      const encoded = parsed.searchParams.get('u') || '';
      if (encoded.startsWith('a1')) {
        const decoded = Buffer.from(encoded.slice(2), 'base64').toString('utf8');
        if (/^https?:\/\//i.test(decoded)) redirected = decoded;
      }
    }
    const candidate = redirected ? decodeURIComponent(redirected) : parsed.href;
    if (
      /^https?:\/\//i.test(candidate) &&
      !/^(https?:\/\/)?(www\.)?(google|duckduckgo|bing)\.com\//i.test(candidate)
    ) {
      return candidate;
    }
  } catch {
    // Ignore malformed result links.
  }
  return '';
}

async function searchPublicWeb(query: string): Promise<PublicSearchResult[]> {
  const cleanQuery = query.trim().slice(0, 240);
  if (!cleanQuery) return [];

  const engines = [
    {kind: 'bing' as const, url: 'https://www.bing.com/search?q=' + encodeURIComponent(cleanQuery)},
    {kind: 'duckduckgo' as const, url: 'https://html.duckduckgo.com/html/?q=' + encodeURIComponent(cleanQuery)},
    {kind: 'google' as const, url: 'https://www.google.com/search?hl=fa&num=10&q=' + encodeURIComponent(cleanQuery)},
    {kind: 'brave' as const, url: 'https://search.brave.com/search?q=' + encodeURIComponent(cleanQuery)},
  ];

  const parseResults = (html: string, kind: 'bing' | 'duckduckgo' | 'google' | 'brave'): PublicSearchResult[] => {
    const found: PublicSearchResult[] = [];
    const seen = new Set<string>();
    const add = (rawHref: string, rawTitle: string, rawSnippet: string) => {
      const href = rawHref.replace(/&amp;/g, '&').replace(/&quot;/g, '"');
      const url = unwrapSearchUrl(href, kind === 'duckduckgo' ? 'https://html.duckduckgo.com' : kind === 'bing' ? 'https://www.bing.com' : kind === 'brave' ? 'https://search.brave.com' : 'https://www.google.com');
      const title = decodeSearchHtml(rawTitle).replace(/\s+/g, ' ').trim();
      const snippet = decodeSearchHtml(rawSnippet).replace(/\s+/g, ' ').trim();
      if (!url || !title || seen.has(url) || !/^https?:\/\//i.test(url)) return;
      seen.add(url);
      found.push({title: title.slice(0, 160), url, snippet: snippet.slice(0, 500)});
    };

    if (kind === 'bing') {
      const blocks = [...html.matchAll(/<li\b[^>]*class=["'][^"']*\bb_algo\b[^"']*["'][^>]*>([\s\S]*?)<\/li>/gi)];
      for (const block of blocks) {
        const anchor = block[1].match(/<h2\b[^>]*>\s*<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
        if (!anchor) continue;
        const snippet = block[1].match(/<p\b[^>]*>([\s\S]*?)<\/p>/i)?.[1] || '';
        add(anchor[1], anchor[2], snippet);
        if (found.length >= 8) break;
      }
    } else if (kind === 'duckduckgo') {
      const anchors = [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)]
        .filter((match) => /\bresult__a\b/i.test(match[1]));
      for (let i = 0; i < anchors.length; i++) {
        const match = anchors[i];
        const href = match[1].match(/\bhref=["']([^"']+)["']/i)?.[1] || '';
        const start = (match.index ?? 0) + match[0].length;
        const end = anchors[i + 1]?.index ?? Math.min(html.length, start + 2600);
        const block = html.slice(start, end);
        const snippet = block.match(/<(?:a|div)\b[^>]*class=["'][^"']*result__snippet[^"']*["'][^>]*>([\s\S]*?)<\/(?:a|div)>/i)?.[1] || '';
        add(href, match[2], snippet);
        if (found.length >= 8) break;
      }
    } else {
      const anchors = [...html.matchAll(/<a\b([^>]*)>([\s\S]*?<h3\b[\s\S]*?<\/h3>[\s\S]*?)<\/a>/gi)];
      for (let i = 0; i < anchors.length; i++) {
        const match = anchors[i];
        const href = match[1].match(/\bhref=["']([^"']+)["']/i)?.[1] || '';
        const next = anchors[i + 1]?.index ?? Math.min(html.length, (match.index ?? 0) + 4200);
        add(href, match[2], html.slice((match.index ?? 0) + match[0].length, next));
        if (found.length >= 8) break;
      }
    }
    return found;
  };

  const attempts = await Promise.allSettled(engines.map(async (engine) => {
    const response = await fetch(engine.url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 12) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'fa-IR,fa;q=0.9,en;q=0.8',
      },
      signal: AbortSignal.timeout(6500),
    });
    if (!response.ok) return [];
    return parseResults(await response.text(), engine.kind);
  }));

  const merged: PublicSearchResult[] = [];
  const seen = new Set<string>();
  for (const attempt of attempts) {
    if (attempt.status !== 'fulfilled') continue;
    for (const result of attempt.value) {
      if (seen.has(result.url)) continue;
      seen.add(result.url);
      merged.push(result);
    }
  }
  return merged.slice(0, 10);
}
async function fetchPublicPageContent(rawUrl: string): Promise<string> {
  const safe = isSafePublicAudioUrl(rawUrl);
  if (!safe) return '';
  try {
    const r = await fetch(safe.href, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 12) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,text/plain',
        'Accept-Language': 'fa-IR,fa;q=0.9,en;q=0.8',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(2400),
    });
    if (!r.ok) return '';
    const ct = (r.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('text/html') && !ct.includes('text/plain') && !ct.includes('xhtml')) {
      return '';
    }
    const rawHtml = await r.text();
    const cleaned = rawHtml
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|noscript|svg|nav|footer|header|aside|form)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<\/(p|div|li|tr|h[1-6]|br|td|th)>/gi, ' \n ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&zwnj;/gi, '\u200c')
      .replace(/&amp;/gi, '&')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n)))
      .replace(/[ \t]+/g, ' ')
      .replace(/\n\s+/g, '\n')
      .trim();
    if (!cleaned) return '';

    // Grab top window plus any key mid-page section (prioritize "مواد لازم", "نرخ فعلی", etc.)
    const head = cleaned.slice(0, 900);
    const bodyAfterIntro = cleaned.slice(600);
    const keyMatch =
      bodyAfterIntro.match(/(مواد لازم|نرخ فعلی|جدول قیمت|طلای ۱۸ عیار|طلای 18 عیار)/i) ??
      bodyAfterIntro.match(/(طرز تهیه|دستور پخت|قیمت لحظه|دمای هوا|پیش‌بینی)/i);
    if (keyMatch && keyMatch.index !== undefined) {
      const start = Math.max(600, 600 + keyMatch.index - 80);
      const focused = cleaned.slice(start, start + 2600);
      return `${head}\n...\n${focused}`.slice(0, 3600);
    }
    return cleaned.slice(0, 3400);
  } catch {
    return '';
  }
}

function describeWmoWeatherCode(code: number): string {
  if (code === 0) return 'صاف و آفتابی';
  if (code === 1 || code === 2) return 'کمی تا نیمه‌ابری';
  if (code === 3) return 'ابری';
  if (code === 45 || code === 48) return 'مه‌آلود';
  if ([51, 53, 55, 56, 57].includes(code)) return 'نم‌نم باران';
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return 'بارانی';
  if ([71, 73, 75, 77, 85, 86].includes(code)) return 'برفی';
  if ([95, 96, 99].includes(code)) return 'رگبار و رعدوبرق';
  return 'معتدل';
}

async function fetchWeatherSummaryIfRelevant(query: string): Promise<string> {
  const isWeather = /(آب\s*و\s*هوا|اب\s*و\s*هوا|آب‌وهوا|هواشناسی|دمای\s*هوا|وضعیت\s*هوا|هوای\s+[\u0600-\u06ff]{2,})/.test(
    query
  );
  if (!isWeather) return '';

  const stopWords = new Set([
    'آب', 'و', 'هوا', 'هوای', 'آب‌وهوا', 'اب', 'هواشناسی', 'دمای', 'دما', 'وضعیت',
    'امروز', 'فردا', 'پس‌فردا', 'الان', 'فعلی', 'چطوره', 'چگونه', 'است', 'چنده', 'چند',
    'درجه', 'شهر', 'استان', 'بگو', 'لطفاً', 'لطفا', 'را', 'رو', 'در', 'به',
  ]);
  const tokens = query
    .replace(/[^\p{L}\p{N}\s\u200c]+/gu, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !stopWords.has(t));
  const cityCandidate = tokens.join(' ').trim() || 'تهران';

  try {
    const geoRes = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cityCandidate)}&count=1&language=fa`,
      {signal: AbortSignal.timeout(4000)}
    );
    if (!geoRes.ok) return '';
    const geoData = (await geoRes.json()) as {
      results?: Array<{name?: string; country?: string; latitude?: number; longitude?: number}>;
    };
    const loc = geoData.results?.[0];
    if (!loc || loc.latitude === undefined || loc.longitude === undefined) return '';

    const forecastRes = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=2`,
      {signal: AbortSignal.timeout(4000)}
    );
    if (!forecastRes.ok) return '';
    const w = (await forecastRes.json()) as {
      current?: {
        temperature_2m?: number;
        relative_humidity_2m?: number;
        wind_speed_10m?: number;
        weather_code?: number;
      };
      daily?: {
        temperature_2m_max?: number[];
        temperature_2m_min?: number[];
      };
    };
    const temp = w.current?.temperature_2m;
    const hum = w.current?.relative_humidity_2m;
    const wind = w.current?.wind_speed_10m;
    const cond = describeWmoWeatherCode(Number(w.current?.weather_code ?? 0));
    const maxToday = w.daily?.temperature_2m_max?.[0];
    const minToday = w.daily?.temperature_2m_min?.[0];
    const maxTomorrow = w.daily?.temperature_2m_max?.[1];
    const minTomorrow = w.daily?.temperature_2m_min?.[1];

    if (temp === undefined) return '';
    const parts = [
      `هوای فعلی ${loc.name || cityCandidate}: ${cond}، دمای ${temp} درجه سانتی‌گراد`,
    ];
    if (minToday !== undefined && maxToday !== undefined) {
      parts.push(`کمینه امروز ${minToday} و بیشینه ${maxToday} درجه`);
    }
    if (hum !== undefined) parts.push(`رطوبت ${hum} درصد`);
    if (wind !== undefined) parts.push(`سرعت باد ${wind} کیلومتر بر ساعت`);
    if (minTomorrow !== undefined && maxTomorrow !== undefined) {
      parts.push(`پیش‌بینی فردا بین ${minTomorrow} تا ${maxTomorrow} درجه`);
    }
    return parts.join('، ') + '.';
  } catch {
    return '';
  }
}

function buildDeterministicContentFallback(
  query: string,
  results: PublicSearchResult[],
  pageTexts: string[],
  weatherSummary: string
): string {
  if (weatherSummary) return weatherSummary;

  const isPriceQuery = /(قیمت|نرخ|دلار|طلا|سکه|ارز|تومان|ریال|بورس|خودرو)/.test(query);
  const isRecipeQuery = /(دستور|طرز تهیه|پخت|درست کردن|مواد لازم|غذا|خورش|خورشت|پلو|کباب|آش|سوپ|کیک|دسر)/.test(
    query
  );

  if (isPriceQuery) {
    const allLines = pageTexts.flatMap((t) =>
      (t || '')
        .split(/\n+|(?<=[.!؟])\s+/)
        .map((l) => l.replace(/\s+/g, ' ').trim())
        .filter((l) => l.length >= 16 && l.length <= 260)
    );
    const strictPriceLines = allLines.filter(
      (l) =>
        /(\d[\d,٬.]{3,})/.test(l) &&
        /(تومان|ریال|نرخ فعلی|قیمت لحظه|دلار|سکه|طلای ۱۸|طلای 18|گرم طلا)/.test(l) &&
        !/(استاندارد جهانی|تقسیم کنیم|تعریف)/.test(l)
    );
    if (strictPriceLines.length > 0) {
      return strictPriceLines.slice(0, 3).join(' — ');
    }
  }

  for (const text of pageTexts) {
    if (!text) continue;
    const lines = text
      .split(/\n+|(?<=[.!؟])\s+/)
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter((l) => l.length >= 25 && l.length <= 260)
      .filter(
        (l) =>
          !/^(خانه|صفحه نخست|منو|جستجو|ورود|ثبت‌نام|ثبت نام|کلیه حقوق|تبلیغات|نظر|دیدگاه|لینک کوتاه)/i.test(l)
      );

    if (isPriceQuery) {
      const priceLines = lines.filter((l) => /(\d[\d,٬.]{3,})/.test(l) && /(تومان|ریال|دلار|طلا|سکه|نرخ|قیمت)/.test(l));
      if (priceLines.length > 0) {
        return priceLines.slice(0, 3).join(' — ');
      }
    }

    if (isRecipeQuery) {
      const recipeStartIdx = text.search(/مواد لازم/i);
      const focusedSlice = recipeStartIdx >= 0 ? text.slice(recipeStartIdx, recipeStartIdx + 1200) : '';
      const focusedLines = (focusedSlice || text)
        .split(/\n+|(?<=[.!؟])\s+/)
        .map((l) => l.replace(/\s+/g, ' ').trim())
        .filter((l) => l.length >= 12 && l.length <= 240);
      const ingLines = focusedLines.filter((l) =>
        /(مواد لازم|گرم|قاشق|پیمانه|عدد|کیلو|لیوان|فنجان|تفت|سرخ کنید|بپزید|اضافه کنید|دم بکشد|آب بریزید|خیس کنید)/.test(l)
      );
      if (ingLines.length >= 2) {
        return ingLines.slice(0, 6).join('، ');
      }
    }

    const keywords = query
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3);
    const matchingLines = lines.filter((l) => keywords.some((k) => l.includes(k)));
    if (matchingLines.length >= 2) {
      return matchingLines.slice(0, 3).join(' ');
    }
  }

  return results
    .slice(0, 3)
    .map((item, index) => `${index + 1}. ${item.title}: ${item.snippet || item.url}`)
    .join('\n');
}

function withPromiseTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

app.get('/api/quick-weather', async (req, res) => {
  const city = typeof req.query?.city === 'string' ? req.query.city.trim().slice(0, 40) : '';
  if (!city) { res.status(400).json({summary: ''}); return; }
  try {
    const geoResponse = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=fa&format=json`, {signal: AbortSignal.timeout(7000)});
    if (!geoResponse.ok) throw new Error('weather geocoding unavailable');
    const geo = await geoResponse.json() as {results?: Array<{latitude:number;longitude:number;name:string;country?:string}>};
    const place = geo.results?.[0];
    if (!place) { res.status(404).json({summary: ''}); return; }
    const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&timezone=auto`;
    const weatherResponse = await fetch(weatherUrl, {signal: AbortSignal.timeout(7000)});
    if (!weatherResponse.ok) throw new Error('weather forecast unavailable');
    const weather = await weatherResponse.json() as {current?:{time?:string;temperature_2m?:number;relative_humidity_2m?:number;apparent_temperature?:number;weather_code?:number;wind_speed_10m?:number}};
    const current = weather.current;
    if (!current || typeof current.temperature_2m !== 'number') throw new Error('weather data missing');
    const code = current.weather_code ?? -1;
    const condition = code === 0 ? 'صاف' : code <= 3 ? 'کمی تا نیمه‌ابری' : code <= 48 ? 'مه‌آلود' : code <= 67 ? 'بارانی' : code <= 77 ? 'برفی' : code <= 82 ? 'رگبار' : code <= 86 ? 'بارش برف' : code >= 95 ? 'رعدوبرق' : 'متغیر';
    const temp = Math.round(current.temperature_2m);
    const feels = typeof current.apparent_temperature === 'number' ? Math.round(current.apparent_temperature) : temp;
    const humidity = typeof current.relative_humidity_2m === 'number' ? Math.round(current.relative_humidity_2m) : null;
    const wind = typeof current.wind_speed_10m === 'number' ? Math.round(current.wind_speed_10m) : null;
    const observedAt = current.time || '';
    const summary = `${place.name}${place.country ? '، '+place.country : ''}: ${condition} · دما ${temp}° · دمای احساسی ${feels}°${humidity === null ? '' : ' · رطوبت '+humidity+'٪'}${wind === null ? '' : ' · سرعت باد '+wind+' کیلومتر بر ساعت'}${observedAt ? ' · زمان داده '+observedAt.replace('T',' ') : ''}`;
    res.json({summary, city: place.name, temperatureC: temp, feelsLikeC: feels, humidityPercent: humidity, windKph: wind, condition, observedAt});
  } catch {
    res.status(502).json({summary: ''});
  }
});

app.post('/api/assistant-command', async (req, res) => {
  const coinCheck = await consumeCoinReceipt(req, ['ai_assistant_online']);
  if (!coinCheck.ok) {
    res.status(coinCheck.status).json({error: coinCheck.error});
    return;
  }

  const utterance = typeof req.body?.utterance === 'string' ? req.body.utterance.trim() : '';
  if (!utterance) {
    res.status(400).json({error: 'دستور یا سوالی دریافت نشد.'});
    return;
  }

  const assistantName =
    typeof req.body?.assistantName === 'string' && req.body.assistantName.trim()
      ? req.body.assistantName.trim()
      : 'رفیقو';
  const deviceOwner = req.body?.deviceOwner === 'zari' ? 'zari' : 'man';
  const myName = typeof req.body?.myName === 'string' && req.body.myName.trim() ? req.body.myName.trim() : 'من';
  const partnerName =
    typeof req.body?.partnerName === 'string' && req.body.partnerName.trim() ? req.body.partnerName.trim() : 'همراه';
  const ownerSelf = deviceOwner === 'zari' ? partnerName : myName;
  const partnerOther = deviceOwner === 'zari' ? myName : partnerName;

  const localTimeText = typeof req.body?.localTimeText === 'string' ? req.body.localTimeText.trim() : '';
  const jalaliDate = typeof req.body?.jalaliDate === 'string' ? req.body.jalaliDate.trim() : '';
  const rawContacts = Array.isArray(req.body?.contacts) ? (req.body.contacts as {name?: string; phone?: string; persianPhonetic?: string}[]) : [];
  const needsContactsInPrompt = /(تماس|زنگ|شماره|پیام|مسیج|اس ام اس|اس‌ام‌اس|بفرست|بگو به|به .* بگو)/.test(
    utterance
  );
  const compactContacts = needsContactsInPrompt
    ? rawContacts
        .filter((c) => c && typeof c.name === 'string' && c.name.trim())
        .slice(0, 60)
        .map((c) => ({
          name: String(c.name).trim(),
          phone: String(c.phone || '').trim(),
          phonetic: String(c.persianPhonetic || '').trim(),
        }))
    : [];

  const ai = getAiClient();
  const isDirectLiveWebQuery =
    /(جستجو|جست‌وجو|جست و جو|جستجوی اینترنتی|سرچ|بگرد|برو تو اینترنت|برو اینترنت|اینترنت رو بگرد|در اینترنت پیدا|تو اینترنت پیدا|پیدا کن|بررسی کن|سایت های|سایت‌های|منابع معتبر|تو اینترنت|در اینترنت|تو وب|آب و هوا|اب و هوا|آب‌وهوا|هواشناسی|دمای هوا|وضعیت هوا|هوای |قیمت|نرخ|دلار|طلا|سکه|بورس|اخبار|خبر امروز|نتیجه بازی|امروز چنده|چند است|چقدر است|دستور پخت|طرز تهیه|مواد لازم|چطوری درست|چطور درست)/.test(
      utterance
    ) && !/(تماس|زنگ|پیامک|اس ام اس|باز کن|تلگرام|واتساپ|تایمر|آلارم|چراغ|رادیو|پادکست)/.test(utterance);

  if (!ai && !isDirectLiveWebQuery) {
    res.status(503).json({
      error: 'سرویس هوشمند آنلاین موقتاً در دسترس نیست؛ دستورات آفلاین همچنان فعالند.',
      offlineFallback: true,
    });
    return;
  }

  try {
    const prompt = `تو «${assistantName}» دستیار صوتی شخصی و همه‌کاره روی گوشی «${ownerSelf}» هستی (همراه زندگی او: «${partnerOther}»).
زمان فعلی گوشی: ${localTimeText || 'نامشخص'} — تاریخ امروز: ${jalaliDate || 'امروز'}.
${compactContacts.length > 0 ? `مخاطبین دفترچه تلفن برای تطبیق نام و شماره:\n${JSON.stringify(compactContacts)}` : ''}

درخواست ${ownerSelf}:
"${utterance}"

وظیفه:
۱. تشخیص بده کدام action دقیقاً اجرا شود:
- web_search: جستجوی زنده در اینترنت، اخبار روز، قیمت ارز/طلا/خودرو، آب‌وهوا، دستور پخت، آموزش، پیدا کردن سایت یا منبع دانلود و هر اطلاعات جدید اینترنتی (query را بنویس).
- download_url: وقتی کاربر لینک مستقیم دانلود می‌خواهد یا آدرس دانلود داده (اگر آدرس https:// مشخص نیست، query را بنویس تا با جستجوی اینترنتی لینک پیدا شود؛ اگر آدرس مشخص است در downloadUrl بگذار).
- open_url: باز کردن مستقیم یک سایت یا آدرس اینترنتی در مرورگر گوشی (آدرس کامل در downloadUrl یا query).
- open_app: باز کردن هر برنامه نصب‌شده روی گوشی مثل تلگرام، واتساپ، اینستاگرام، نشان، بلد، گوگل مپ، روبیکا، ایتا، اسنپ، ماشین حساب، تنظیمات، کروم، یوتیوب، گالری و... (نام برنامه در targetName).
- open_navigation: مسیریابی و باز کردن نقشه تا یک مکان یا آدرس (نام مقصد در query).
- flashlight_on / flashlight_off: روشن یا خاموش کردن چراغ قوه گوشی.
- open_wifi_settings / open_bluetooth_settings / open_mobile_data_settings / open_location_settings: باز کردن پنل سریع وای‌فای، اینترنت همراه، بلوتوث یا GPS.
- set_alarm / set_timer: تنظیم ساعت بیدارباش (alarmHour, alarmMinute با فرمت ۲۴ ساعته، عنوان در goalTitle) یا تایمر (timerMinutes به دقیقه).
- brightness_up / brightness_down / brightness_max / brightness_min: کم و زیاد کردن نور صفحه نمایش.
- tell_time: پرسیدن ساعت یا تاریخ امروز.
- ask_sms_body: درخواست ارسال پیامک به یک شخص وقتی متن پیامک هنوز گفته نشده.
- send_sms: ارسال پیامک وقتی هم مخاطب و هم متن پیام هر دو مشخص هستند (smsBody پر شود).
- make_call / end_call: فقط برقراری تماس عادی از طریق شماره‌گیر سیم‌کارت یا قطع تماس تلفنی. رفیقو نباید به‌جای کاربر صحبت کند یا سفارش ثبت کند.
- volume_up / volume_down / volume_max / volume_mute: تنظیم بلندی صدا.
- ringer_silent / ringer_vibrate / ringer_normal: گذاشتن گوشی روی سایلنت، ویبره یا حالت عادی.
- take_photo / record_video: باز کردن دوربین عکس یا فیلم‌برداری.
- record_audio_start / record_audio_stop: شروع یا توقف ضبط صدا.
- play_radio / play_music / play_podcast / stop_audio: پخش رادیو زنده، موزیک شبانه، جستجوی پادکست و توقف پخش.
- open_tab: باز کردن یکی از بخش‌های برنامه (tab: today | assistant | gratitude | night | voice | caller | sync). اگر کاربر بخش‌های داخلی امروز را خواست todaySection را یکی از planner | shopping_meals | finance_bills | health_vault | growth_lab بگذار.
- add_goal: افزودن یک هدف/یادآور جدید به لیست امروز (goalTitle پر شود).
- add_shopping_item: افزودن یک یا چند مورد به لیست خرید خانه (shoppingItems آرایه رشته‌ها پر شود).
- add_expense: ثبت هزینه روزانه به تومان (expenseTitle عنوان هزینه، expenseAmount مبلغ عدد صحیح به تومان، expenseCategory یکی از food | bills | transport | health | family | other).
- daily_briefing: گزارش هوشمند ۳۰ ثانیه‌ای صبحگاهی یا جمع‌بندی امشب (briefingMode: morning | evening).
- open_drive_mode: باز کردن حالت ایمن رانندگی با دکمه‌های بزرگ.
- daily_english: خواندن ۵ عبارت انگلیسی روزمره امروز همراه با تلفظ و ترجمه فارسی.
- answer: گفت‌وگو، مشورت یا پرسش عمومی. اگر پاسخ به اطلاعات به‌روز اینترنتی نیاز دارد needsLiveWeb را true کن.

۲. اگر در مخاطبین اسم مشابه یا هم‌آوا پیدا شد، دقیق‌ترین targetName و targetPhone را پر کن؛ اگر تطبیق مبهم است، مخاطب را حدس نزن و سؤال روشن‌کننده بپرس.
۳. اگر کاربر نام برنامه «تلگرام» را گفت و درخواست پیام دادن داشت، هرگز آن را به پیامک تبدیل نکن؛ action را open_app با targetName «تلگرام» قرار بده و توضیح بده ارسال پیام تلگرام باید داخل خود برنامه انجام شود.
۴. هرگز ادعا نکن پیام ارسال شده است؛ ارسال پیامک نیازمند تأیید صریح کاربر در مرحله بعدی است.
۵. replyText را به فارسی محاوره‌ای بسیار گرم و کوتاه (۱ تا ۲ جمله برای خواندن با صدای بلند) بنویس.`;

    const routerSchema = {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          enum: [
            'answer',
            'web_search',
            'download_url',
            'open_url',
            'open_app',
            'open_navigation',
            'flashlight_on',
            'flashlight_off',
            'open_wifi_settings',
            'open_bluetooth_settings',
            'open_mobile_data_settings',
            'open_location_settings',
            'set_alarm',
            'set_timer',
            'brightness_up',
            'brightness_down',
            'brightness_max',
            'brightness_min',
            'tell_time',
            'ask_sms_body',
            'send_sms',
            'make_call',
            'end_call',
            'volume_up',
            'volume_down',
            'volume_max',
            'volume_mute',
            'ringer_silent',
            'ringer_vibrate',
            'ringer_normal',
            'take_photo',
            'record_video',
            'record_audio_start',
            'record_audio_stop',
            'open_tab',
            'play_radio',
            'play_music',
            'play_podcast',
            'stop_audio',
            'add_goal',
            'add_gratitude',
            'add_shopping_item',
            'add_expense',
            'daily_briefing',
            'open_drive_mode',
            'daily_english',
          ],
        },
        replyText: {type: Type.STRING, description: 'Short warm spoken Persian reply for TTS'},
        needsLiveWeb: {type: Type.BOOLEAN, description: 'True if real-time web lookup improves the answer'},
        targetName: {type: Type.STRING, description: 'Matched contact name or app name'},
        targetPhone: {type: Type.STRING, description: 'Matched phone number if call/SMS'},
        smsBody: {type: Type.STRING, description: 'SMS body text if already spoken'},
        tab: {type: Type.STRING, description: 'Target app tab id if open_tab'},
        todaySection: {type: Type.STRING, description: 'Sub-section inside today tab: planner | shopping_meals | finance_bills | health_vault | growth_lab'},
        query: {type: Type.STRING, description: 'Search, music, radio, or navigation query'},
        goalTitle: {type: Type.STRING, description: 'Goal text or alarm label'},
        shoppingItems: {type: Type.ARRAY, items: {type: Type.STRING}, description: 'List of items to add to shopping list'},
        expenseTitle: {type: Type.STRING, description: 'Expense title if add_expense'},
        expenseAmount: {type: Type.INTEGER, description: 'Expense amount in Toman if add_expense'},
        expenseCategory: {type: Type.STRING, description: 'Expense category: food | bills | transport | health | family | other'},
        briefingMode: {type: Type.STRING, description: 'morning or evening if daily_briefing'},
        downloadUrl: {type: Type.STRING, description: 'Explicit https URL if user gave one or website domain'},
        downloadTitle: {type: Type.STRING, description: 'Short file/page title'},
        alarmHour: {type: Type.INTEGER, description: 'Alarm hour 0-23 if set_alarm'},
        alarmMinute: {type: Type.INTEGER, description: 'Alarm minute 0-59 if set_alarm'},
        timerMinutes: {type: Type.INTEGER, description: 'Timer duration in minutes if set_timer'},
      },
      required: ['action', 'replyText'],
    };

    type ParsedAssistantCommand = {
      action?: string;
      replyText?: string;
      needsLiveWeb?: boolean;
      targetName?: string;
      targetPhone?: string;
      smsBody?: string;
      tab?: string;
      todaySection?: string;
      query?: string;
      goalTitle?: string;
      shoppingItems?: string[];
      expenseTitle?: string;
      expenseAmount?: number;
      expenseCategory?: string;
      briefingMode?: 'morning' | 'evening';
      downloadUrl?: string;
      downloadTitle?: string;
      alarmHour?: number;
      alarmMinute?: number;
      timerMinutes?: number;
      links?: {title: string; url: string}[];
    };

    const extractJsonObject = (raw: string): ParsedAssistantCommand | null => {
      const cleaned = raw
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      if (!cleaned) return null;
      try {
        return JSON.parse(cleaned) as ParsedAssistantCommand;
      } catch {
        const firstBrace = cleaned.indexOf('{');
        const lastBrace = cleaned.lastIndexOf('}');
        if (firstBrace >= 0 && lastBrace > firstBrace) {
          try {
            return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as ParsedAssistantCommand;
          } catch {
            return null;
          }
        }
        return null;
      }
    };

    let parsed: ParsedAssistantCommand | null = null;
    let lastRouterErr: unknown = null;

    if (isDirectLiveWebQuery) {
      parsed = {
        action: 'web_search',
        query: utterance,
        replyText: 'در حال بررسی نتایج زنده اینترنت هستم.',
      };
    } else if (ai) {
      for (const modelName of getAvailableTextModels()) {
        try {
          const timeoutMs = modelName === 'gemini-4-hydrogen' ? 8500 : 10000;
          const response = await withPromiseTimeout(
            ai.models.generateContent({
              model: modelName,
              contents: prompt,
              config: {
                ...(modelName === 'gemini-4-hydrogen' ? {thinkingConfig: {thinkingLevel: ThinkingLevel.LOW}} : {}),
                responseMimeType: 'application/json',
                responseSchema: routerSchema,
              },
            }),
            timeoutMs,
            `Assistant command router (${modelName})`
          );
          const candidate = extractJsonObject(response.text ?? '');
          if (candidate && candidate.action) {
            parsed = candidate;
            break;
          }
        } catch (routerErr) {
          lastRouterErr = routerErr;
          markTextModelCooldown(modelName, routerErr);
          console.info(
            `Assistant router on ${modelName} switched to fallback:`,
            routerErr instanceof Error ? routerErr.message.slice(0, 120) : routerErr
          );
        }
      }
    }

    if (!parsed) {
      const looksLikeLiveWebQuery =
        /(جستجو|جست‌وجو|جست و جو|جستجوی اینترنتی|سرچ|بگرد|برو تو اینترنت|برو اینترنت|اینترنت رو بگرد|در اینترنت پیدا|تو اینترنت پیدا|پیدا کن|بررسی کن|سایت های|سایت‌های|منابع معتبر|تو اینترنت|در اینترنت|تو وب|آب و هوا|اب و هوا|آب‌وهوا|هواشناسی|دمای هوا|هوای |قیمت|نرخ|دلار|طلا|سکه|بورس|اخبار|خبر امروز|نتیجه بازی|امروز چنده|چند است|چقدر است|دستور پخت|طرز تهیه|مواد لازم|چطوری درست|چطور درست)/.test(
          utterance
        ) && !/(تماس|زنگ|پیامک|اس ام اس|باز کن|تلگرام|واتساپ|تایمر|آلارم|چراغ|رادیو|پادکست|موزیک|آهنگ)/.test(utterance);
      if (looksLikeLiveWebQuery) {
        parsed = {
          action: 'web_search',
          query: utterance,
          replyText: 'در حال بررسی نتایج زنده اینترنت هستم.',
        };
      } else if (getAvailableTextModels().length === 0 || isQuotaExhaustedError(lastRouterErr)) {
        res.status(429).json({
          error:
            'سرویس هوشمند الان خیلی شلوغ است؛ چند دقیقه دیگر دوباره بپرسید.',
          quotaExceeded: true,
        });
        return;
      } else {
        res.status(503).json({
          error: 'پاسخ‌گوی هوشمند آنلاین موقتاً با تاخیر مواجه است؛ از حالت آفلاین استفاده می‌شود.',
          offlineFallback: true,
        });
        return;
      }
    }

    const action = parsed.action || 'answer';
    const looksTimeSensitive = /(امروز|دیشب|الان|همین حالا|جدید|آخرین|قیمت|نتیجه|بازی|هوا|خبر|چند است|چقدر است|کی برگزار|برنده|جدول لیگ)/.test(utterance);
    const shouldSearchWeb =
      action === 'web_search' ||
      (action === 'download_url' && !parsed.downloadUrl) ||
      (action === 'answer' && (Boolean(parsed.needsLiveWeb) || looksTimeSensitive));

    if (shouldSearchWeb) {
      const searchClient = ai ? (getTtsAiClient() ?? ai) : null;
      const requestedQuery = (parsed.query || utterance).trim();
      let gotGroundedAnswer = false;
      const groundingModels = getAvailableTextModels();
      for (const groundingModel of groundingModels) {
        if (!searchClient) break;
        try {
          const searchPrompt =
            action === 'download_url'
              ? `کاربر (${ownerSelf}) این مورد را برای پیدا کردن صفحه معتبر دانلود در اینترنت خواسته است: "${requestedQuery}".
به فارسی کوتاه و شفاف نتیجه را بگو و منابع/صفحات معتبر وب را پیدا کن تا لینک آن‌ها به کاربر نمایش داده شود.`
              : `به درخواست «${ownerSelf}» با استفاده از جستجوی زنده گوگل به فارسی بسیار روان، دقیق و خلاصه (در ۲ تا ۴ جمله مناسب خواندن صوتی) پاسخ بده:
"${requestedQuery}"`;

          const webRes = await withPromiseTimeout(
            searchClient.models.generateContent({
              model: groundingModel,
              contents: searchPrompt,
              config: {
                systemInstruction:
                  'پاسخ را کوتاه، دقیق و به فارسی روان بنویس تا هم خواندنی باشد و هم با صدای بلند دلنشین پخش شود. اطلاعات به‌روز اینترنتی را از جستجوی گوگل بگیر. اگر جستجو انجام نشد یا منبع نداری، ادعای جستجو و آمار نکن.',
                tools: [{googleSearch: {}}],
              },
            }),
            9000,
            'Google Search grounding'
          );

          const webText = (webRes.text ?? '').replace(/[#*_`]/g, '').trim();
          const rawChunks = webRes.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
          const links: {title: string; url: string}[] = [];
          const seenUrls = new Set<string>();

          for (const ch of rawChunks) {
            const uri = ch?.web?.uri;
            if (uri && (uri.startsWith('https://') || uri.startsWith('http://')) && !seenUrls.has(uri)) {
              seenUrls.add(uri);
              links.push({
                title: (ch?.web?.title || uri).slice(0, 70),
                url: uri,
              });
            }
            if (links.length >= 6) break;
          }

          if (webText) {
            parsed.replyText = webText;
            parsed.links = links.length > 0
              ? links
              : [{title: 'مشاهده نتایج جستجوی گوگل', url: 'https://www.google.com/search?q=' + encodeURIComponent(requestedQuery)}];
            gotGroundedAnswer = true;
          }
          if (action === 'download_url' && links.length > 0 && !parsed.downloadUrl) {
            parsed.downloadUrl = links[0].url;
            parsed.downloadTitle = links[0].title;
          }
          if (gotGroundedAnswer) break;
        } catch (searchErr) {
          markTextModelCooldown(groundingModel, searchErr);
          console.info(
            'Google Search grounding skipped; using direct public search:',
            searchErr instanceof Error ? searchErr.message.slice(0, 120) : searchErr
          );
        }
      }

      if (!gotGroundedAnswer) {
        const [results, weatherSummary] = await Promise.all([
          searchPublicWeb(requestedQuery),
          fetchWeatherSummaryIfRelevant(requestedQuery),
        ]);
        const googleSearchUrl = 'https://www.google.com/search?q=' + encodeURIComponent(requestedQuery);

        if (results.length > 0 || weatherSummary) {
          const topResults = results.slice(0, 3);
          const pageTexts = await Promise.all(
            topResults.map((item) => fetchPublicPageContent(item.url))
          );

          const sourceBlocks: string[] = [];
          if (weatherSummary) {
            sourceBlocks.push(`[داده زنده هواشناسی Open-Meteo]\n${weatherSummary}`);
          }
          results.slice(0, 5).forEach((item, index) => {
            const pageBody = index < pageTexts.length ? pageTexts[index] : '';
            sourceBlocks.push(
              `[${index + 1}] ${item.title}\nURL: ${item.url}\nاسنیپت: ${item.snippet || 'ندارد'}${
                pageBody ? `\nمتن استخراج‌شده صفحه:\n${pageBody}` : ''
              }`
            );
          });
          const sourceText = sourceBlocks.join('\n\n');

          parsed.links = results.slice(0, 5).map(({title, url}) => ({title, url}));
          parsed.links.push({title: 'مشاهده در گوگل', url: googleSearchUrl});

          if (weatherSummary) {
            parsed.replyText = weatherSummary;
          } else {
            try {
              let summaryText = '';
              if (ai) {
                for (const sumModel of getAvailableTextModels()) {
                  try {
                    const summary = await withPromiseTimeout(
                      ai.models.generateContent({
                        model: sumModel,
                        contents: `پرسش کاربر: "${requestedQuery}"

اطلاعات و متن واقعی صفحات وب زیر را بخوان و مستقیماً «خودِ پاسخ و خلاصه واقعی موضوع» را به فارسی روان، شفاف و قابل خواندن با صدای بلند (در ۲ تا ۴ جمله) بگو:
- اگر قیمت یا نرخ خواسته شده: قیمت‌های دقیق، واحد (تومان/ریال/دلار) و تاریخ موجود در متن را بگو.
- اگر دستور پخت غذا خواسته شده: مواد لازم اصلی و خلاصه مراحل کلیدی پخت را خلاصه بگو.
- هرگز معرفیِ وب‌سایت ننویس. فقط جواب واقعی را از دل متن‌ها دربیاور و عدد/حقیقتی خارج از منابع نساز.

${sourceText}`,
                        config: {
                          systemInstruction:
                            'تو دستیار فارسی دقیق هستی. مستقیم اصل جواب را از متن واقعی صفحات استخراج کن و خلاصه و گویا بگو؛ از معرفی سایت‌ها خودداری کن و هیچ عدد یا واقعیتی نساز.',
                          ...(sumModel === 'gemini-4-hydrogen' ? {thinkingConfig: {thinkingLevel: ThinkingLevel.LOW}} : {}),
                        },
                      }),
                      4000,
                      `Public search summarization (${sumModel})`
                    );
                    summaryText = (summary.text ?? '').replace(/[#*_`]/g, '').trim();
                    if (summaryText) break;
                  } catch (sumErr) {
                    markTextModelCooldown(sumModel, sumErr);
                  }
                }
              }
              parsed.replyText =
                summaryText ||
                buildDeterministicContentFallback(requestedQuery, results, pageTexts, weatherSummary);
            } catch (summaryErr) {
              console.info(
                'Search summarization used direct page extraction:',
                summaryErr instanceof Error ? summaryErr.message : summaryErr
              );
              parsed.replyText = buildDeterministicContentFallback(
                requestedQuery,
                results,
                pageTexts,
                weatherSummary
              );
            }
          }
          if (action === 'download_url' && !parsed.downloadUrl && results.length > 0) {
            parsed.downloadUrl = results[0].url;
            parsed.downloadTitle = results[0].title;
          }
        } else {
          parsed.replyText =
            'برای این سؤال نتوانستم نتیجه زنده و قابل‌اعتماد دریافت کنم. جستجوی گوگل را باز می‌کنم تا مستقیم بررسی کنی.';
          parsed.links = [{title: 'جستجوی گوگل برای این سؤال', url: googleSearchUrl}];
        }
      }
    }

    if (action === 'open_url' && !parsed.downloadUrl && parsed.query) {
      const q = parsed.query.trim();
      parsed.downloadUrl = q.startsWith('http') ? q : `https://www.google.com/search?q=${encodeURIComponent(q)}`;
    }

    res.json(parsed);
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      res.status(429).json({
        error: 'سهمیه رایگان روزانه مدل هوشمند پر شده است؛ فعلاً از دستورات آفلاین یا جست‌وجوی وب استفاده کنید.',
        quotaExceeded: true,
      });
      return;
    }
    console.error('Assistant command AI error:', err);
    res.status(500).json({error: 'خطا در پردازش دستور صوتی.'});
  }
});

app.post('/api/summarize-text', async (req, res) => {
  const text = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 20000) : '';
  if (text.length < 30) {
    res.status(400).json({error: 'لطفاً متن طولانی‌تری برای خلاصه‌سازی وارد کنید (حداقل ۳۰ کاراکتر).'});
    return;
  }

  const ai = getAiClient();
  if (!ai) {
    res.status(503).json({
      error: 'سرویس خلاصه‌سازی هوشمند در دسترس نیست.',
      offlineFallback: true,
    });
    return;
  }

  try {
    const models = getAvailableTextModels();
    if (models.length === 0) {
      res.status(429).json({
        error: 'سهمیه موقت مدل هوشمند تکمیل شده است؛ از خلاصه‌ساز آفلاین استفاده می‌شود.',
        offlineFallback: true,
      });
      return;
    }

    const schema = {
      type: Type.OBJECT,
      properties: {
        title: {type: Type.STRING, description: 'Short Persian title summarizing the text'},
        bullets: {
          type: Type.ARRAY,
          items: {type: Type.STRING},
          description: 'Exactly 3 crisp, informative Persian key takeaway bullets',
        },
        spokenSummary: {
          type: Type.STRING,
          description: 'Fluent 2 to 4 sentence conversational Persian summary ready for text-to-speech playback',
        },
      },
      required: ['title', 'bullets', 'spokenSummary'],
    };

    const prompt = `متن زیر را با دقت بخوان و به فارسی روان و دقیق خلاصه کن:
۱. یک عنوان کوتاه و روشن (title) بساز.
۲. دقیقاً ۳ نکته کلیدی و کاربردی (bullets) استخراج کن.
۳. یک خلاصه شنیداری طبیعی و خوش‌آهنگ (spokenSummary، بین ۲ تا ۴ جمله) بنویس که بدون علامت‌های اضافه برای خواندن صوتی آماده باشد.
اطلاعات را تحریف یا اضافه نکن و فقط به محتوای همین متن تکیه کن.

متن:
${text}`;

    let parsedResult: {title?: string; bullets?: string[]; spokenSummary?: string} | null = null;
    let lastErr: unknown = null;

    for (const model of models) {
      try {
        const response = await withPromiseTimeout(
          ai.models.generateContent({
            model,
            contents: prompt,
            config: {
              responseMimeType: 'application/json',
              responseSchema: schema,
              ...(model === 'gemini-4-hydrogen' ? {thinkingConfig: {thinkingLevel: ThinkingLevel.LOW}} : {}),
            },
          }),
          10000,
          `Summarize text (${model})`
        );
        const raw = (response.text || '').trim();
        if (!raw) continue;
        const jsonCandidate = JSON.parse(raw) as {title?: string; bullets?: string[]; spokenSummary?: string};
        if (jsonCandidate && typeof jsonCandidate.spokenSummary === 'string' && Array.isArray(jsonCandidate.bullets)) {
          parsedResult = jsonCandidate;
          break;
        }
      } catch (err) {
        lastErr = err;
        markTextModelCooldown(model, err);
      }
    }

    if (!parsedResult) {
      if (isQuotaExhaustedError(lastErr)) {
        res.status(429).json({
          error: 'سهمیه رایگان مدل تکمیل شده است؛ خلاصه آفلاین فعال می‌شود.',
          offlineFallback: true,
        });
        return;
      }
      res.status(502).json({
        error: 'پاسخ خلاصه‌ساز آماده نشد؛ از خلاصه‌ساز آفلاین استفاده کنید.',
        offlineFallback: true,
      });
      return;
    }

    res.json({
      title: (parsedResult.title || 'خلاصه متن').trim(),
      bullets: (parsedResult.bullets || []).map((b) => String(b).trim()).filter(Boolean).slice(0, 3),
      spokenSummary: (parsedResult.spokenSummary || '').trim(),
    });
  } catch (err) {
    console.error('Summarize text endpoint error:', err);
    res.status(500).json({
      error: 'خطا در خلاصه‌سازی متن.',
      offlineFallback: true,
    });
  }
});

app.get('/api/download-source-zip', (_req, res) => {
  if (process.env.NODE_ENV === 'production') {
    res.status(404).json({error: 'یافت نشد.'});
    return;
  }
  const outZip = path.join(os.tmpdir(), `hamseda-app-upgrade-${Date.now()}.zip`);
  const pyScript = [
    'import os, sys, zipfile',
    'root, out_zip = sys.argv[1], sys.argv[2]',
    'skip_dirs = {".git", "node_modules", "dist", "dev-dist", ".aistudio", "workspace", ".gradle", "build"}',
    'skip_files = {".env", ".env.local"}',
    'with zipfile.ZipFile(out_zip, "w", zipfile.ZIP_DEFLATED) as zf:',
    '  for dirpath, dirnames, filenames in os.walk(root):',
    '    dirnames[:] = [d for d in dirnames if d not in skip_dirs]',
    '    for fn in filenames:',
    '      if fn in skip_files or (fn.startswith(".env.") and fn != ".env.example") or fn.endswith(".zip"):',
    '        continue',
    '      full = os.path.join(dirpath, fn)',
    '      rel = os.path.relpath(full, root)',
    '      zf.write(full, rel)',
  ].join('\n');

  execFile('python3', ['-c', pyScript, __dirname, outZip], {timeout: 30000}, (err) => {
    if (err || !fs.existsSync(outZip)) {
      console.error('Source zip generation error:', err);
      res.status(500).json({error: 'امکان ساخت فایل زیپ سورس پروژه نبود.'});
      return;
    }
    res.download(outZip, 'hamseda-app-upgrade.zip', (dlErr) => {
      fs.unlink(outZip, () => {});
      if (dlErr && !res.headersSent) {
        res.status(500).end();
      }
    });
  });
});

app.all('/api/*', (_req, res) => {
  res.status(404).json({error: 'مسیر API یافت نشد.'});
});

async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  app.use((req, res, next) => {
    const cleanPath = (req.url || '').split('?')[0];
    if (
      cleanPath === '/' ||
      cleanPath === '/index.html' ||
      cleanPath === '/sw.js' ||
      cleanPath === '/dev-sw.js' ||
      cleanPath === '/manifest.webmanifest'
    ) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
    }
    next();
  });

  if (!isProd) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) return next();
        const patched = result.code.replace(
          /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
          'const transport = normalizeModuleRunnerTransport({ connect() {}, disconnect() {}, send() {} });'
        );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.end(patched);
      } catch (e) {
        next(e);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distPath, {
        setHeaders(res, filePath) {
          const base = path.basename(filePath);
          if (base === 'index.html' || base === 'sw.js' || base === 'manifest.webmanifest') {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
            res.setHeader('Pragma', 'no-cache');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  const httpServer = http.createServer(app);
  // Keep long-lived audio/radio proxy streams open without Node's 5-minute requestTimeout cutting them off.
  httpServer.requestTimeout = 0;
  httpServer.keepAliveTimeout = 65000;
  httpServer.headersTimeout = 66000;
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Refigho server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();

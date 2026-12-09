import crypto from 'crypto';
import type {NextFunction, Request, Response} from 'express';

export const ANDROID_AUTH_COOKIE_NAME = 'refigho_oauth_android';
export const ANDROID_CALLBACK_URI = 'com.refigho.app://auth-callback';
const DEFAULT_PUBLIC_AUTH_ORIGIN = 'https://refigho.ai.studio';
const OAUTH_SESSION_TTL_MS = 5 * 60 * 1000;
const TICKET_TTL_MS = 90 * 1000;
const HANDOFF_COLLECTION = 'auth_handoff_tickets';

export interface FirebaseAuthHandoffConfig {
  projectId?: string;
  apiKey?: string;
  firestoreDatabaseId?: string;
}

export interface StoredHandoffTicket {
  codeChallenge: string;
  sealedIdToken: string;
  expiresAt: number;
}

export type ConsumeTicketResult =
  | {status: 'ok'; record: StoredHandoffTicket}
  | {status: 'not_found' | 'expired' | 'challenge_mismatch'};

export interface AndroidAuthFirestoreStore {
  createTicket(ticketHash: string, record: StoredHandoffTicket): Promise<void>;
  consumeTicket(ticketHash: string, expectedChallenge: string): Promise<ConsumeTicketResult>;
}

interface SealedSessionCookie {
  v: 1;
  sessionId: string;
  firebaseStateHash: string;
  codeChallenge: string;
  appState: string;
  origin: string;
  exp: number;
}

interface AndroidAuthDependencies {
  getFirebaseConfig: () => FirebaseAuthHandoffConfig;
  getFirestoreAdminAccessToken: () => Promise<string>;
  fetchImpl?: typeof fetch;
  now?: () => number;
  store?: AndroidAuthFirestoreStore;
}

const memoryTicketFallback = new Map<string, StoredHandoffTicket>();

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function sha256Base64Url(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('base64url');
}

function timingSafeEqualUtf8(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function deriveHandoffKey(): Buffer {
  const dedicated = process.env.OAUTH_HANDOFF_SECRET?.trim();
  const walletSecret = process.env.WALLET_SIGNING_SECRET?.trim();
  const geminiKey = process.env.GEMINI_API_KEY?.trim();

  const rawMaterial =
    (dedicated && dedicated.length >= 32 ? dedicated : null) ||
    (walletSecret && walletSecret.length >= 32 ? walletSecret : null) ||
    (geminiKey && geminiKey !== 'MY_GEMINI_API_KEY' && geminiKey.length >= 20 ? geminiKey : null);

  if (!rawMaterial) {
    throw new Error('کلید امنیتی سرور برای احراز هویت گوگل تنظیم نشده است.');
  }

  return Buffer.from(
    crypto.hkdfSync(
      'sha256',
      Buffer.from(rawMaterial, 'utf8'),
      Buffer.from('refigho-android-google-auth-v1', 'utf8'),
      Buffer.from('aes-256-gcm-handoff', 'utf8'),
      32
    )
  );
}

function sealJson(payload: unknown, aad: string): string {
  const key = deriveHandoffKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${encrypted.toString('base64url')}.${tag.toString('base64url')}`;
}

function unsealJson<T>(token: string, aad: string): T | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [ivB64, dataB64, tagB64] = parts;
    const iv = Buffer.from(ivB64, 'base64url');
    const data = Buffer.from(dataB64, 'base64url');
    const tag = Buffer.from(tagB64, 'base64url');
    if (iv.length !== 12 || tag.length !== 16 || data.length === 0) return null;
    const key = deriveHandoffKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(Buffer.from(aad, 'utf8'));
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    return JSON.parse(decrypted) as T;
  } catch {
    return null;
  }
}

export function parseCookieHeader(headerValue: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headerValue) return out;
  for (const part of headerValue.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  const forwarded = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return req.secure || forwarded === 'https';
}

function resolvePublicAuthOrigin(req: Request): string {
  const configured = process.env.APP_URL?.trim();
  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
  if (hostHeader === 'refigho.ai.studio' || hostHeader.endsWith('.refigho.ai.studio')) {
    return DEFAULT_PUBLIC_AUTH_ORIGIN;
  }
  if (configured && configured.startsWith('https://')) {
    try {
      const parsed = new URL(configured);
      if (parsed.hostname === 'refigho.ai.studio' || parsed.hostname.endsWith('.run.app')) {
        return parsed.origin;
      }
    } catch {
      // Fallback below.
    }
  }
  return DEFAULT_PUBLIC_AUTH_ORIGIN;
}

function isValidCodeChallenge(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{43,128}$/.test(value);
}

function isValidAppState(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{24,128}$/.test(value);
}

function isValidTicket(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{32,128}$/.test(value);
}

function isValidCodeVerifier(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9._~-]{43,128}$/.test(value);
}

function buildDeepLinkUrl(params: Record<string, string>): string {
  const search = new URLSearchParams(params);
  return `${ANDROID_CALLBACK_URI}?${search.toString()}`;
}

function escapeHtmlAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function renderDeepLinkBridgeHtml(deepLinkUrl: string, isError: boolean): string {
  const safeHref = escapeHtmlAttribute(deepLinkUrl);
  const safeJsUrl = JSON.stringify(deepLinkUrl);
  const title = isError ? 'بازگشت به رفیقو' : 'تایید ورود با حساب گوگل';
  const subtitle = isError
    ? 'در حال بازگشت به برنامه رفیقو هستید...'
    : 'احراز هویت با موفقیت انجام شد. در حال بازگشت امن به برنامه رفیقو...';
  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="referrer" content="no-referrer" />
  <title>${title}</title>
  <style>
    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#071124;color:#f8fafc;font-family:system-ui,-apple-system,sans-serif;padding:24px;text-align:center}
    .card{max-width:380px;width:100%;background:rgba(15,23,42,.92);border:1px solid rgba(148,163,184,.24);border-radius:20px;padding:28px 22px}
    h1{font-size:18px;margin:0 0 10px}
    p{font-size:14px;line-height:1.7;color:#cbd5e1;margin:0 0 20px}
    a.btn{display:inline-block;padding:12px 22px;border-radius:12px;background:#10b981;color:#022c22;font-weight:700;text-decoration:none;font-size:14px}
  </style>
</head>
<body>
  <div class="card">
    <h1>${title}</h1>
    <p>${subtitle}</p>
    <a class="btn" href="${safeHref}">بازگشت به رفیقو</a>
  </div>
  <script>
    (function(){
      try { window.location.replace(${safeJsUrl}); } catch (e) {}
    })();
  </script>
</body>
</html>`;
}

function createFirestoreTicketStore(deps: AndroidAuthDependencies): AndroidAuthFirestoreStore {
  const fetchFn = deps.fetchImpl || fetch;
  const nowFn = deps.now || Date.now;

  const docName = (ticketHash: string) => {
    const cfg = deps.getFirebaseConfig();
    const projectId = cfg.projectId;
    const databaseId = cfg.firestoreDatabaseId || '(default)';
    if (!projectId) throw new Error('Firebase projectId is missing.');
    return `projects/${projectId}/databases/${databaseId}/documents/${HANDOFF_COLLECTION}/${encodeURIComponent(ticketHash)}`;
  };

  const commitUrl = () => {
    const cfg = deps.getFirebaseConfig();
    const projectId = cfg.projectId;
    const databaseId = cfg.firestoreDatabaseId || '(default)';
    if (!projectId) throw new Error('Firebase projectId is missing.');
    return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents:commit`;
  };

  const cleanupMemoryFallback = () => {
    const current = nowFn();
    for (const [key, item] of memoryTicketFallback.entries()) {
      if (item.expiresAt <= current) {
        memoryTicketFallback.delete(key);
      }
    }
  };

  const isLocalMetadataUnavailable = (error: unknown): boolean => {
    if (process.env.K_SERVICE) {
      return false;
    }
    const name = error instanceof Error ? error.name : '';
    const message = error instanceof Error ? error.message : String(error || '');
    return (
      name === 'TimeoutError' ||
      name === 'AbortError' ||
      message.includes('Cloud Run') ||
      message.includes('ECONNREFUSED') ||
      message.includes('ENOTFOUND') ||
      message.includes('fetch failed') ||
      message.includes('timeout') ||
      message.includes('aborted')
    );
  };

  return {
    async createTicket(ticketHash: string, record: StoredHandoffTicket): Promise<void> {
      try {
        const token = await deps.getFirestoreAdminAccessToken();
        const response = await fetchFn(commitUrl(), {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            writes: [
              {
                update: {
                  name: docName(ticketHash),
                  fields: {
                    codeChallenge: {stringValue: record.codeChallenge},
                    sealedIdToken: {stringValue: record.sealedIdToken},
                    expiresAtMs: {integerValue: String(record.expiresAt)},
                  },
                },
                currentDocument: {exists: false},
              },
            ],
          }),
          signal: AbortSignal.timeout(8000),
        });
        if (!response.ok) {
          throw new Error(`Firestore ticket write failed (${response.status})`);
        }
      } catch (error) {
        if (isLocalMetadataUnavailable(error)) {
          cleanupMemoryFallback();
          memoryTicketFallback.set(ticketHash, record);
          return;
        }
        throw error;
      }
    },

    async consumeTicket(ticketHash: string, expectedChallenge: string): Promise<ConsumeTicketResult> {
      cleanupMemoryFallback();
      const memEntry = memoryTicketFallback.get(ticketHash);
      if (memEntry) {
        if (nowFn() > memEntry.expiresAt) {
          memoryTicketFallback.delete(ticketHash);
          return {status: 'expired'};
        }
        if (!timingSafeEqualUtf8(expectedChallenge, memEntry.codeChallenge)) {
          return {status: 'challenge_mismatch'};
        }
        memoryTicketFallback.delete(ticketHash);
        return {status: 'ok', record: memEntry};
      }

      let token: string;
      try {
        token = await deps.getFirestoreAdminAccessToken();
      } catch (error) {
        if (isLocalMetadataUnavailable(error)) {
          return {status: 'not_found'};
        }
        throw error;
      }
      const readUrl = `https://firestore.googleapis.com/v1/${docName(ticketHash)}`;
      const readRes = await fetchFn(readUrl, {
        headers: {Authorization: `Bearer ${token}`},
        signal: AbortSignal.timeout(8000),
      });
      if (readRes.status === 404) return {status: 'not_found'};
      if (!readRes.ok) {
        throw new Error(`Firestore ticket read failed (${readRes.status})`);
      }
      const doc = (await readRes.json()) as {
        updateTime?: string;
        fields?: {
          codeChallenge?: {stringValue?: string};
          sealedIdToken?: {stringValue?: string};
          expiresAtMs?: {integerValue?: string};
        };
      };
      if (!doc.updateTime) return {status: 'not_found'};

      const codeChallenge = doc.fields?.codeChallenge?.stringValue || '';
      const sealedIdToken = doc.fields?.sealedIdToken?.stringValue || '';
      const expiresAt = Number(doc.fields?.expiresAtMs?.integerValue || '0');
      if (!codeChallenge || !sealedIdToken || !Number.isFinite(expiresAt)) {
        return {status: 'not_found'};
      }
      if (nowFn() > expiresAt) {
        await fetchFn(commitUrl(), {
          method: 'POST',
          headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
          body: JSON.stringify({writes: [{delete: docName(ticketHash), currentDocument: {updateTime: doc.updateTime}}]}),
          signal: AbortSignal.timeout(8000),
        }).catch(() => {});
        return {status: 'expired'};
      }
      if (!timingSafeEqualUtf8(expectedChallenge, codeChallenge)) {
        return {status: 'challenge_mismatch'};
      }

      // Atomic single-use deletion guarded by updateTime prevents replay across Cloud Run instances.
      const deleteRes = await fetchFn(commitUrl(), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          writes: [
            {
              delete: docName(ticketHash),
              currentDocument: {updateTime: doc.updateTime},
            },
          ],
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!deleteRes.ok) {
        return {status: 'not_found'};
      }

      return {status: 'ok', record: {codeChallenge, sealedIdToken, expiresAt}};
    },
  };
}

export function createAndroidGoogleAuthHandlers(deps: AndroidAuthDependencies) {
  const fetchFn = deps.fetchImpl || fetch;
  const nowFn = deps.now || Date.now;
  const store = deps.store || createFirestoreTicketStore(deps);

  const buildCookieAttributes = (req: Request, maxAgeSeconds: number) => {
    const secureFlag = isHttpsRequest(req) ? '; Secure' : '';
    return `Path=/__/auth/handler; HttpOnly${secureFlag}; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
  };

  const clearAuthCookie = (req: Request, res: Response) => {
    res.setHeader('Set-Cookie', `${ANDROID_AUTH_COOKIE_NAME}=; ${buildCookieAttributes(req, 0)}`);
  };

  const sendDeepLink = (res: Response, params: Record<string, string>, isError: boolean) => {
    const deepLink = buildDeepLinkUrl(params);
    res.status(200);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.send(renderDeepLinkBridgeHtml(deepLink, isError));
  };

  const launchHandler = async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Referrer-Policy', 'no-referrer');

    const codeChallenge = req.query.code_challenge;
    const appState = req.query.app_state;
    if (!isValidCodeChallenge(codeChallenge) || !isValidAppState(appState)) {
      res.status(400).send('درخواست شروع ورود نامعتبر است.');
      return;
    }

    const apiKey = deps.getFirebaseConfig().apiKey?.trim();
    if (!apiKey) {
      res.status(500).send('تنظیمات فایربیس سرور کامل نیست.');
      return;
    }

    const origin = resolvePublicAuthOrigin(req);
    const continueUri = `${origin}/__/auth/handler`;

    try {
      const upstream = await fetchFn(
        `https://identitytoolkit.googleapis.com/v1/accounts:createAuthUri?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            continueUri,
            providerId: 'google.com',
            authFlowType: 'CODE_FLOW',
            customParameter: {
              prompt: 'select_account',
            },
          }),
          signal: AbortSignal.timeout(15000),
        }
      );

      if (!upstream.ok) {
        console.error(`[AndroidGoogleAuth] createAuthUri rejected with HTTP ${upstream.status}`);
        sendDeepLink(res, {error: 'oauth_init_failed', state: appState}, true);
        return;
      }

      const payload = (await upstream.json()) as {authUri?: string; sessionId?: string};
      if (!payload.authUri || !payload.sessionId) {
        sendDeepLink(res, {error: 'oauth_init_failed', state: appState}, true);
        return;
      }

      const parsedAuthUri = new URL(payload.authUri);
      const firebaseState = parsedAuthUri.searchParams.get('state');
      if (!firebaseState) {
        sendDeepLink(res, {error: 'oauth_init_failed', state: appState}, true);
        return;
      }

      const cookieData: SealedSessionCookie = {
        v: 1,
        sessionId: payload.sessionId,
        firebaseStateHash: sha256Hex(firebaseState),
        codeChallenge,
        appState,
        origin,
        exp: nowFn() + OAUTH_SESSION_TTL_MS,
      };
      const sealedCookie = sealJson(cookieData, 'android-oauth-cookie');
      res.setHeader(
        'Set-Cookie',
        `${ANDROID_AUTH_COOKIE_NAME}=${encodeURIComponent(sealedCookie)}; ${buildCookieAttributes(req, 300)}`
      );
      res.redirect(302, payload.authUri);
    } catch (error) {
      console.error('[AndroidGoogleAuth] Failed to launch Google OAuth flow:', error instanceof Error ? error.name : 'error');
      sendDeepLink(res, {error: 'oauth_init_failed', state: appState}, true);
    }
  };

  const authCallbackMiddleware = async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'GET' || req.path !== '/handler') {
      next();
      return;
    }

    const cookies = parseCookieHeader(req.headers.cookie);
    const rawSessionCookie = cookies[ANDROID_AUTH_COOKIE_NAME];
    if (!rawSessionCookie) {
      // Standard Firebase Web popup/redirect requests do not carry the Android cookie.
      next();
      return;
    }

    clearAuthCookie(req, res);

    const session = unsealJson<SealedSessionCookie>(rawSessionCookie, 'android-oauth-cookie');
    if (!session || session.v !== 1 || nowFn() > session.exp) {
      sendDeepLink(res, {error: 'session_expired'}, true);
      return;
    }

    const oauthError = typeof req.query.error === 'string' ? req.query.error : '';
    if (oauthError) {
      const mapped = oauthError === 'access_denied' ? 'cancelled' : 'oauth_rejected';
      sendDeepLink(res, {error: mapped, state: session.appState}, true);
      return;
    }

    const returnedState = typeof req.query.state === 'string' ? req.query.state : '';
    const returnedCode = typeof req.query.code === 'string' ? req.query.code : '';
    if (!returnedState || !returnedCode) {
      sendDeepLink(res, {error: 'missing_code', state: session.appState}, true);
      return;
    }

    if (!timingSafeEqualUtf8(sha256Hex(returnedState), session.firebaseStateHash)) {
      sendDeepLink(res, {error: 'invalid_state', state: session.appState}, true);
      return;
    }

    const apiKey = deps.getFirebaseConfig().apiKey?.trim();
    if (!apiKey) {
      sendDeepLink(res, {error: 'server_misconfigured', state: session.appState}, true);
      return;
    }

    try {
      const requestUri = `${session.origin}${req.originalUrl}`;
      const idpRes = await fetchFn(
        `https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            requestUri,
            sessionId: session.sessionId,
            returnSecureToken: true,
            returnIdpCredential: true,
          }),
          signal: AbortSignal.timeout(15000),
        }
      );

      if (!idpRes.ok) {
        console.error(`[AndroidGoogleAuth] signInWithIdp returned HTTP ${idpRes.status}`);
        sendDeepLink(res, {error: 'idp_exchange_failed', state: session.appState}, true);
        return;
      }

      const idpPayload = (await idpRes.json()) as {
        oauthIdToken?: string;
        emailVerified?: boolean;
      };

      if (!idpPayload.oauthIdToken || idpPayload.emailVerified !== true) {
        sendDeepLink(res, {error: 'unverified_account', state: session.appState}, true);
        return;
      }

      const ticket = crypto.randomBytes(32).toString('base64url');
      const ticketHash = sha256Hex(ticket);
      const sealedIdToken = sealJson({idToken: idpPayload.oauthIdToken}, 'android-oauth-ticket');
      await store.createTicket(ticketHash, {
        codeChallenge: session.codeChallenge,
        sealedIdToken,
        expiresAt: nowFn() + TICKET_TTL_MS,
      });

      sendDeepLink(res, {ticket, state: session.appState}, false);
    } catch (error) {
      console.error('[AndroidGoogleAuth] Callback handling failed:', error instanceof Error ? error.name : 'error');
      sendDeepLink(res, {error: 'handoff_failed', state: session.appState}, true);
    }
  };

  const exchangeHandler = async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');

    const body = (req.body || {}) as {ticket?: unknown; codeVerifier?: unknown};
    if (!isValidTicket(body.ticket) || !isValidCodeVerifier(body.codeVerifier)) {
      res.status(400).json({error: 'پارامترهای تبادل ورود نامعتبر است.'});
      return;
    }

    try {
      const ticketHash = sha256Hex(body.ticket);
      const computedChallenge = sha256Base64Url(body.codeVerifier);
      const result = await store.consumeTicket(ticketHash, computedChallenge);
      if (result.status === 'challenge_mismatch') {
        res.status(403).json({error: 'تاییدیه امنیتی PKCE مطابقت ندارد.'});
        return;
      }
      if (result.status !== 'ok') {
        res.status(401).json({error: 'تیکت ورود منقضی شده یا قبلاً استفاده شده است.'});
        return;
      }

      const unsealed = unsealJson<{idToken?: string}>(result.record.sealedIdToken, 'android-oauth-ticket');
      if (!unsealed?.idToken) {
        res.status(401).json({error: 'توکن احراز هویت نامعتبر است.'});
        return;
      }

      res.json({idToken: unsealed.idToken});
    } catch (error) {
      console.error('[AndroidGoogleAuth] Ticket exchange failed:', error instanceof Error ? error.name : 'error');
      res.status(500).json({error: 'خطا در تکمیل ورود گوگل.'});
    }
  };

  return {
    launchHandler,
    authCallbackMiddleware,
    exchangeHandler,
  };
}

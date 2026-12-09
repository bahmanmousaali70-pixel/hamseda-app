import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import {afterEach, describe, it} from 'node:test';
import express from 'express';
import {
  createAndroidGoogleAuthHandlers,
  sha256Base64Url,
  type AndroidAuthFirestoreStore,
  type ConsumeTicketResult,
  type StoredHandoffTicket,
} from '../src/server/androidGoogleAuth.ts';

function createMemoryStore(nowFn: () => number): AndroidAuthFirestoreStore {
  const map = new Map<string, StoredHandoffTicket>();
  return {
    async createTicket(ticketHash: string, record: StoredHandoffTicket): Promise<void> {
      if (map.has(ticketHash)) {
        throw new Error('Duplicate ticket hash');
      }
      map.set(ticketHash, record);
    },
    async consumeTicket(ticketHash: string, expectedChallenge: string): Promise<ConsumeTicketResult> {
      const record = map.get(ticketHash);
      if (!record) return {status: 'not_found'};
      if (nowFn() > record.expiresAt) {
        map.delete(ticketHash);
        return {status: 'expired'};
      }
      if (record.codeChallenge !== expectedChallenge) {
        return {status: 'challenge_mismatch'};
      }
      map.delete(ticketHash);
      return {status: 'ok', record};
    },
  };
}

function extractCookiePair(setCookieHeader: string | undefined): string {
  assert.ok(setCookieHeader, 'Set-Cookie header expected');
  return setCookieHeader.split(';')[0];
}

function extractDeepLinkFromHtml(html: string): URL {
  const match = html.match(/href="(com\.refigho\.app:\/\/auth-callback[^"]+)"/);
  assert.ok(match, `Expected Android callback deep link in HTML, got: ${html.slice(0, 240)}`);
  const decodedHref = match[1].replace(/&amp;/g, '&');
  return new URL(decodedHref);
}

async function startHarness(options?: {
  nowFn?: () => number;
  fetchImpl?: typeof fetch;
}) {
  let currentNow = 1_770_000_000_000;
  const nowFn = options?.nowFn || (() => currentNow);
  const store = createMemoryStore(nowFn);

  const defaultFetch: typeof fetch = async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('accounts:createAuthUri')) {
      return new Response(
        JSON.stringify({
          authUri: 'https://accounts.google.com/o/oauth2/auth?client_id=test&state=firebase-state-xyz&redirect_uri=https://refigho.ai.studio/__/auth/handler',
          sessionId: 'fb-session-999',
        }),
        {status: 200, headers: {'Content-Type': 'application/json'}}
      );
    }
    if (url.includes('accounts:signInWithIdp')) {
      return new Response(
        JSON.stringify({
          oauthIdToken: 'header.payload.fake-google-id-token-jwt',
          emailVerified: true,
          email: 'mehdi.secret7@gmail.com',
        }),
        {status: 200, headers: {'Content-Type': 'application/json'}}
      );
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };

  const handlers = createAndroidGoogleAuthHandlers({
    getFirebaseConfig: () => ({
      projectId: 'modified-transport-wv0ns',
      apiKey: 'test-firebase-api-key',
      firestoreDatabaseId: 'ai-studio-db',
    }),
    getFirestoreAdminAccessToken: async () => 'test-admin-token',
    fetchImpl: options?.fetchImpl || defaultFetch,
    now: nowFn,
    store,
  });

  const app = express();
  app.use(express.json());
  let webProxyReached = false;
  app.use('/__/auth', handlers.authCallbackMiddleware);
  app.use('/__/auth', (_req, res) => {
    webProxyReached = true;
    res.status(200).send('WEB_FIREBASE_PROXY');
  });
  app.get('/api/auth/google/launch', handlers.launchHandler);
  app.post('/api/auth/google/exchange', handlers.exchangeHandler);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  return {
    baseUrl,
    wasWebProxyReached: () => webProxyReached,
    advanceTime: (ms: number) => {
      currentNow += ms;
    },
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

describe('Android Chrome Custom Tabs Google OAuth PKCE Handoff', () => {
  const prevSecret = process.env.OAUTH_HANDOFF_SECRET;
  const prevWalletSecret = process.env.WALLET_SIGNING_SECRET;
  const prevGeminiKey = process.env.GEMINI_API_KEY;

  afterEach(() => {
    process.env.OAUTH_HANDOFF_SECRET = prevSecret;
    process.env.WALLET_SIGNING_SECRET = prevWalletSecret;
    process.env.GEMINI_API_KEY = prevGeminiKey;
  });

  it('rejects invalid launch parameters and leaves Web /__/auth/handler untouched without Android cookie', async () => {
    process.env.OAUTH_HANDOFF_SECRET = '0123456789abcdef0123456789abcdef_unit_test_secret';
    const harness = await startHarness();
    try {
      const badLaunch = await fetch(`${harness.baseUrl}/api/auth/google/launch?code_challenge=short&app_state=bad`);
      assert.equal(badLaunch.status, 400);

      const webCallback = await fetch(`${harness.baseUrl}/__/auth/handler?state=web-popup-state&code=web-code`);
      assert.equal(webCallback.status, 200);
      assert.equal(await webCallback.text(), 'WEB_FIREBASE_PROXY');
      assert.equal(harness.wasWebProxyReached(), true);
    } finally {
      await harness.close();
    }
  });

  it('completes full PKCE handoff without exposing tokens and enforces single-use exchange', async () => {
    process.env.OAUTH_HANDOFF_SECRET = '0123456789abcdef0123456789abcdef_unit_test_secret';
    let capturedCreateBody = null as Record<string, unknown> | null;
    let capturedIdpBody = null as Record<string, unknown> | null;

    const harness = await startHarness({
      fetchImpl: async (input, init) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
        if (url.includes('accounts:createAuthUri')) {
          capturedCreateBody = body;
          return new Response(
            JSON.stringify({
              authUri: 'https://accounts.google.com/o/oauth2/auth?client_id=test&state=fb-csrf-state-123',
              sessionId: 'fb-session-abc',
            }),
            {status: 200, headers: {'Content-Type': 'application/json'}}
          );
        }
        if (url.includes('accounts:signInWithIdp')) {
          capturedIdpBody = body;
          return new Response(
            JSON.stringify({
              oauthIdToken: 'header.payload.fake-google-id-token-jwt',
              emailVerified: true,
              email: 'mehdi.secret7@gmail.com',
            }),
            {status: 200, headers: {'Content-Type': 'application/json'}}
          );
        }
        throw new Error(`Unexpected fetch URL: ${url}`);
      },
    });

    try {
      const codeVerifier = crypto.randomBytes(32).toString('base64url');
      const wrongVerifier = crypto.randomBytes(32).toString('base64url');
      const codeChallenge = sha256Base64Url(codeVerifier);
      const appState = crypto.randomBytes(24).toString('base64url');

      const launchRes = await fetch(
        `${harness.baseUrl}/api/auth/google/launch?code_challenge=${codeChallenge}&app_state=${appState}`,
        {
          redirect: 'manual',
          headers: {'X-Forwarded-Proto': 'https', 'X-Forwarded-Host': 'refigho.ai.studio'},
        }
      );
      assert.equal(launchRes.status, 302);
      assert.ok(launchRes.headers.get('location')?.startsWith('https://accounts.google.com/o/oauth2/auth'));
      const setCookie = launchRes.headers.get('set-cookie') || '';
      assert.match(setCookie, /HttpOnly/i);
      assert.match(setCookie, /SameSite=Lax/i);
      assert.match(setCookie, /Secure/i);
      assert.match(setCookie, /Path=\/__\/auth\/handler/);
      assert.deepEqual(capturedCreateBody, {
        continueUri: 'https://refigho.ai.studio/__/auth/handler',
        providerId: 'google.com',
        authFlowType: 'CODE_FLOW',
        customParameter: {prompt: 'select_account'},
      });

      const cookiePair = extractCookiePair(setCookie);
      const callbackRes = await fetch(
        `${harness.baseUrl}/__/auth/handler?state=fb-csrf-state-123&code=google-secret-code-777`,
        {headers: {Cookie: cookiePair, 'X-Forwarded-Proto': 'https'}}
      );
      assert.equal(callbackRes.status, 200);
      assert.equal(harness.wasWebProxyReached(), false);
      assert.match(callbackRes.headers.get('cache-control') || '', /no-store/);
      assert.match(callbackRes.headers.get('set-cookie') || '', /Max-Age=0/);
      assert.ok(capturedIdpBody);
      const idpBody = capturedIdpBody as Record<string, unknown>;
      assert.equal(
        idpBody.requestUri,
        'https://refigho.ai.studio/__/auth/handler?state=fb-csrf-state-123&code=google-secret-code-777'
      );
      assert.equal(idpBody.sessionId, 'fb-session-abc');

      const html = await callbackRes.text();
      assert.equal(html.includes('fake-google-id-token-jwt'), false);
      assert.equal(html.includes('mehdi.secret7@gmail.com'), false);
      assert.equal(html.includes('google-secret-code-777'), false);

      const deepLink = extractDeepLinkFromHtml(html);
      assert.equal(deepLink.searchParams.get('state'), appState);
      assert.equal(deepLink.searchParams.get('error'), null);
      const ticket = deepLink.searchParams.get('ticket');
      assert.ok(ticket && ticket.length >= 32);

      // Wrong verifier fails with 403 and does not leak idToken.
      const badExchange = await fetch(`${harness.baseUrl}/api/auth/google/exchange`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ticket, codeVerifier: wrongVerifier}),
      });
      assert.equal(badExchange.status, 403);
      const badPayload = (await badExchange.json()) as {idToken?: string};
      assert.equal(badPayload.idToken, undefined);

      // Valid verifier succeeds once.
      const okExchange = await fetch(`${harness.baseUrl}/api/auth/google/exchange`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ticket, codeVerifier}),
      });
      assert.equal(okExchange.status, 200);
      const okPayload = (await okExchange.json()) as {idToken?: string};
      assert.equal(okPayload.idToken, 'header.payload.fake-google-id-token-jwt');

      // Replaying the same ticket fails with 401.
      const replayExchange = await fetch(`${harness.baseUrl}/api/auth/google/exchange`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ticket, codeVerifier}),
      });
      assert.equal(replayExchange.status, 401);
    } finally {
      await harness.close();
    }
  });

  it('rejects CSRF state mismatch, user cancellation, expired sessions, and expired tickets', async () => {
    process.env.OAUTH_HANDOFF_SECRET = '0123456789abcdef0123456789abcdef_unit_test_secret';
    let idpCalled = false;
    let clock = 1_770_000_000_000;
    const harness = await startHarness({
      nowFn: () => clock,
      fetchImpl: async (input) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        if (url.includes('accounts:createAuthUri')) {
          return new Response(
            JSON.stringify({
              authUri: 'https://accounts.google.com/o/oauth2/auth?state=expected-fb-state',
              sessionId: 'fb-session-sec',
            }),
            {status: 200, headers: {'Content-Type': 'application/json'}}
          );
        }
        idpCalled = true;
        return new Response(
          JSON.stringify({oauthIdToken: 'header.payload.sig', emailVerified: true}),
          {status: 200, headers: {'Content-Type': 'application/json'}}
        );
      },
    });

    try {
      const verifier = crypto.randomBytes(32).toString('base64url');
      const challenge = sha256Base64Url(verifier);
      const appState = crypto.randomBytes(24).toString('base64url');

      // 1. CSRF state mismatch
      const launch1 = await fetch(
        `${harness.baseUrl}/api/auth/google/launch?code_challenge=${challenge}&app_state=${appState}`,
        {redirect: 'manual'}
      );
      const cookie1 = extractCookiePair(launch1.headers.get('set-cookie') || undefined);
      const badStateRes = await fetch(
        `${harness.baseUrl}/__/auth/handler?state=attacker-state&code=some-code`,
        {headers: {Cookie: cookie1}}
      );
      const badStateLink = extractDeepLinkFromHtml(await badStateRes.text());
      assert.equal(badStateLink.searchParams.get('error'), 'invalid_state');
      assert.equal(badStateLink.searchParams.get('state'), appState);
      assert.equal(badStateLink.searchParams.get('ticket'), null);
      assert.equal(idpCalled, false);

      // 2. User cancellation (access_denied)
      const cancelRes = await fetch(
        `${harness.baseUrl}/__/auth/handler?error=access_denied`,
        {headers: {Cookie: cookie1}}
      );
      const cancelLink = extractDeepLinkFromHtml(await cancelRes.text());
      assert.equal(cancelLink.searchParams.get('error'), 'cancelled');
      assert.equal(cancelLink.searchParams.get('state'), appState);
      assert.equal(idpCalled, false);

      // 3. Expired cookie (> 5 min)
      clock += 6 * 60 * 1000;
      const expiredCookieRes = await fetch(
        `${harness.baseUrl}/__/auth/handler?state=expected-fb-state&code=late-code`,
        {headers: {Cookie: cookie1}}
      );
      const expiredCookieLink = extractDeepLinkFromHtml(await expiredCookieRes.text());
      assert.equal(expiredCookieLink.searchParams.get('error'), 'session_expired');
      assert.equal(idpCalled, false);

      // 4. Expired handoff ticket (> 90s)
      const launch2 = await fetch(
        `${harness.baseUrl}/api/auth/google/launch?code_challenge=${challenge}&app_state=${appState}`,
        {redirect: 'manual'}
      );
      const cookie2 = extractCookiePair(launch2.headers.get('set-cookie') || undefined);
      const okCallback = await fetch(
        `${harness.baseUrl}/__/auth/handler?state=expected-fb-state&code=good-code`,
        {headers: {Cookie: cookie2}}
      );
      const okLink = extractDeepLinkFromHtml(await okCallback.text());
      const ticket = okLink.searchParams.get('ticket');
      assert.ok(ticket);

      clock += 95 * 1000;
      const lateExchange = await fetch(`${harness.baseUrl}/api/auth/google/exchange`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ticket, codeVerifier: verifier}),
      });
      assert.equal(lateExchange.status, 401);
    } finally {
      await harness.close();
    }
  });

  it('fails closed when no server handoff secret is configured', async () => {
    delete process.env.OAUTH_HANDOFF_SECRET;
    delete process.env.WALLET_SIGNING_SECRET;
    process.env.GEMINI_API_KEY = 'MY_GEMINI_API_KEY';

    const harness = await startHarness();
    try {
      const challenge = sha256Base64Url(crypto.randomBytes(32).toString('base64url'));
      const appState = crypto.randomBytes(24).toString('base64url');
      const launchRes = await fetch(
        `${harness.baseUrl}/api/auth/google/launch?code_challenge=${challenge}&app_state=${appState}`,
        {redirect: 'manual'}
      );
      assert.equal(launchRes.status, 200);
      const link = extractDeepLinkFromHtml(await launchRes.text());
      assert.equal(link.searchParams.get('error'), 'oauth_init_failed');
      assert.equal(link.searchParams.get('ticket'), null);
    } finally {
      await harness.close();
    }
  });
});

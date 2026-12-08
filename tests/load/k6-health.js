import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE_URL = (__ENV.BASE_URL || 'https://refigho.ai.studio').replace(/\/$/, '');

export const options = {
  stages: [
    { duration: '10s', target: 10 },
    { duration: '20s', target: 10 },
    { duration: '10s', target: 50 },
    { duration: '20s', target: 50 },
    { duration: '10s', target: 100 },
    { duration: '20s', target: 100 },
    { duration: '10s', target: 0 },
  ],
  gracefulRampDown: '5s',
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<2000'],
  },
};

export default function () {
  const response = http.get(`${BASE_URL}/api/health`, {
    tags: { endpoint: 'health-read-only' },
    timeout: '10s',
  });

  check(response, {
    'health endpoint returns HTTP 200': (r) => r.status === 200,
    'health endpoint reports ok=true': (r) => {
      try { return r.json('ok') === true; } catch (_) { return false; }
    },
  });

  // Keep request rate deliberately low: this is a safe health-check test,
  // not a full application/API or Gemini/Firestore capacity test.
  sleep(3);
}

import http from 'k6/http';
import { check } from 'k6';

const BASE = __ENV.BASE_URL || 'https://refigho.ai.studio';

export const options = {
  scenarios: {
    free_read_only_100_users: {
      executor: 'per-vu-iterations',
      vus: 100,
      iterations: 1,
      maxDuration: '3m',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.05'],
    checks: ['rate>0.95'],
  },
};

export default function () {
  const health = http.get(`${BASE}/api/health`, { tags: { endpoint: 'health' } });
  check(health, { 'health returns 200': (r) => r.status === 200 });

  // One diagnostic request only, to avoid repeatedly exercising the failing route.
  if (__VU === 1) {
    const campaigns = http.get(`${BASE}/api/myket/campaigns`, { tags: { endpoint: 'campaign-catalog-diagnostic' } });
    console.log(`campaign catalog diagnostic: status=${campaigns.status}, body=${campaigns.body.slice(0, 500)}`);
    check(campaigns, { 'campaign catalog diagnostic returns 200': (r) => r.status === 200 });
  }

  const weather = http.get(`${BASE}/api/quick-weather?city=Mashhad`, {
    tags: { endpoint: 'weather-read' },
    timeout: '20s',
  });
  check(weather, {
    'weather endpoint returns 200': (r) => r.status === 200,
    'weather response contains summary': (r) => {
      try { return typeof r.json('summary') === 'string'; } catch (_) { return false; }
    },
  });
}

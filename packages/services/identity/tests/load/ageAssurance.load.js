// The age confirmation's two routes: record it, then read it (ADR-0116).
//
// @loadTier deployed-capable — needs only a valid bearer, and a second confirmation changes nothing
//
//   npm run test:load:tokens
//   npm run test:load:db                     # DATABASE_URL=…
//   k6 run -e IDENTITY_API_BASE_URL=http://localhost:3001 tests/load/ageAssurance.load.js
//
// A threshold breach exits k6 non-zero and fails the invoking job.

import http from 'k6/http';
import { check, sleep } from 'k6';
import { SharedArray } from 'k6/data';

import {
    BASE_URL,
    PEAK_VUS,
    SUMMARY_TREND_STATS,
    TOKENS,
    authHeaders,
    jsonHeaders,
    rampStages,
    warmTokenForIteration,
    whenSubstrate,
} from './lib/common.js';

// One copy across all VUs.
const warmTokens = new SharedArray('warm-tokens', () => TOKENS.warm);

const URL_PATH = `${BASE_URL}/api/v1/users/me/age-assurance`;
const BODY = JSON.stringify({ floor: 16, wordingVersion: 'ageConfirm.v1', locale: 'de' });
const P95_MS = 500;

export const options = {
    summaryTrendStats: SUMMARY_TREND_STATS,
    scenarios: {
        age: { executor: 'ramping-vus', startVUs: 0, stages: rampStages(PEAK_VUS) },
    },
    thresholds: {
        http_req_failed: [{ threshold: 'rate<0.01', abortOnFail: true, delayAbortEval: '30s' }],
        checks: ['rate>0.99'],
        ...whenSubstrate({
            'http_req_duration{operation:recordAgeAssurance}': [`p(95)<${P95_MS}`],
            'http_req_duration{operation:getAgeAssurance}': [`p(95)<${P95_MS}`],
        }),
    },
};

export default function ageAssurancePath() {
    const token = warmTokenForIteration(warmTokens);
    const written = http.post(URL_PATH, BODY, {
        headers: jsonHeaders(token),
        tags: { operation: 'recordAgeAssurance' },
    });
    check(written, { 'recordAgeAssurance 204': (r) => r.status === 204 });

    const read = http.get(URL_PATH, { headers: authHeaders(token), tags: { operation: 'getAgeAssurance' } });
    check(read, { 'getAgeAssurance answers 16': (r) => r.status === 200 && r.json('floorMet') === 16 });
    sleep(1);
}

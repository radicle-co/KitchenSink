// Public address lookups: `GET /api/v1/public/{locale}/recipes/{id}/retired` and `/address`.
//
// @loadTier deployed-capable — no credential and no fixture; every id is minted per iteration
//
// Callers without a login share one read budget (120 a minute for each route), so the arrival rate stays under it and a
// `429` here would be a finding. A minted id has no recipe: the run measures each lookup's read that finds nothing.
//
//   k6 run -e RECIPE_API_BASE_URL=http://localhost:3000 tests/load/publicAddressLookups.load.js

import http from 'k6/http';
import { check } from 'k6';

import { BASE_URL, uuidv4, whenSubstrate } from './lib/common.js';

const P95_MS = Number(__ENV['RECIPE_PUBLIC_LOOKUP_P95_MS'] || 500);
const PER_MINUTE = Number(__ENV['RECIPE_PUBLIC_LOOKUP_PER_MINUTE'] || 60);

export const options = {
    scenarios: {
        lookups: {
            executor: 'constant-arrival-rate',
            rate: PER_MINUTE,
            timeUnit: '1m',
            duration: __ENV['RECIPE_PUBLIC_LOOKUP_DURATION'] || '2m',
            preAllocatedVUs: 5,
        },
    },
    thresholds: {
        'checks{operation:publicRetired}': ['rate>0.99'],
        'checks{operation:publicAddress}': ['rate>0.99'],
        // REPORTED, not gated, on the deployed profile: see `whenSubstrate` in lib/common.js.
        ...whenSubstrate({
            'http_req_duration{operation:publicRetired}': [`p(95)<${P95_MS}`],
            'http_req_duration{operation:publicAddress}': [`p(95)<${P95_MS}`],
        }),
    },
};

export default function lookups() {
    const recipe = `${BASE_URL}/api/v1/public/en-US/recipes/${uuidv4()}`;

    const retired = http.get(`${recipe}/retired`, { tags: { operation: 'publicRetired' } });
    check(
        retired,
        { 'says not ended': (r) => r.status === 200 && r.json('retired') === false },
        { operation: 'publicRetired' },
    );

    const address = http.get(`${recipe}/address`, {
        responseCallback: http.expectedStatuses(404),
        tags: { operation: 'publicAddress' },
    });
    check(
        address,
        { 'says not available': (r) => r.status === 404 && r.json('code') === 'NOT_AVAILABLE' },
        { operation: 'publicAddress' },
    );
}

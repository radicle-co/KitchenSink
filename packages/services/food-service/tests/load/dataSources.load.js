// The Data sources read under load — `GET /api/v1/foods/sources` (curated plan R55, U25).
//
// @loadTier deployed-capable — it only READS, needs no fixture a preview lacks, and an empty catalog is a valid answer
//
// WHAT IT PROVES: the route holds this rate with a well-formed answer and no refusal. The service keeps the answer for a
// minute, so few requests reach the database and no percentile here says anything about the query's own cost.
//
// ⚠️ NO SUCCESS CRITERION NAMES THIS ROUTE, so the latency bar is DERIVED, not quoted: it is one read, so it must beat
// SC-001's single-read budget (`READ_P95_MS`), and it is gated only on the calibrated substrate (`whenSubstrate`). What
// gates on EVERY profile is correctness a slow machine cannot cause: `200`, the published shape, no source listed
// twice, and every entry carrying the words the page shows.
//
// WHY THE RATE IS FIXED. The route needs no token and is capped at 300 requests a minute for each address
// (`PUBLIC_READ_PER_ADDRESS_LIMIT`), and a load generator is one address. So the script asks at a constant 4 a second,
// which is 240 a minute, whatever the answer time.
//
//   k6 run tests/load/dataSources.load.js
//
// A threshold breach exits k6 non-zero and fails the invoking job.

import http from 'k6/http';
import { check } from 'k6';
import { Trend } from 'k6/metrics';

import { BASE_URL, READ_P95_MS, SUMMARY_TREND_STATS, whenSubstrate } from './lib/common.js';

const listTrend = new Trend('food_sources_list_duration', true);

export const options = {
    summaryTrendStats: SUMMARY_TREND_STATS,
    scenarios: {
        list: {
            executor: 'constant-arrival-rate',
            exec: 'listPath',
            rate: 4,
            timeUnit: '1s',
            duration: '2m',
            preAllocatedVUs: 4,
            maxVUs: 20,
            tags: { op: 'list' },
        },
    },
    thresholds: {
        // Correctness — carried on every profile.
        'checks{op:list}': ['rate>0.99'],
        'http_req_failed{op:list}': ['rate<0.01'],
        // Latency — the derived bar (see the header), in force only on the calibrated substrate.
        ...whenSubstrate({
            'http_req_duration{operation:listSources}': [`p(95)<${READ_P95_MS}`],
        }),
    },
};

/** The fields every listed source must carry, because the page shows each one and maps no id to anything. */
const REQUIRED_FIELDS = ['id', 'name', 'publisher', 'edition', 'licenceName', 'licenceUrl', 'attribution', 'homepage'];

/**
 * Whether `res` is a well-formed listing.
 *
 * ⚠️ Asserts the BODY, not only the status: a `200` that lists a source twice, or drops the licence of one, is still a
 * `200`, and the latency of a wrong answer says nothing.
 */
function isListing(res) {
    if (res.status !== 200) {
        return false;
    }

    const sources = res.json('sources');

    if (!Array.isArray(sources)) {
        return false;
    }

    const ids = new Set(sources.map((source) => source.id));

    return (
        ids.size === sources.length &&
        sources.every(
            (source) =>
                REQUIRED_FIELDS.every((field) => typeof source[field] === 'string' && source[field].length > 0) &&
                typeof source.attributionLanguage === 'string' &&
                typeof source.converted === 'boolean',
        )
    );
}

/** One read with no token, as a reader's browser makes it. */
export function listPath() {
    const res = http.get(`${BASE_URL}/api/v1/foods/sources`, {
        headers: { Accept: 'application/json' },
        tags: { operation: 'listSources' },
    });

    listTrend.add(res.timings.duration);
    check(res, { 'the listing is well-formed': (r) => isListing(r) });
}

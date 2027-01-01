import { describe, expect, it } from 'vitest';

import { refusedCallFacts } from '../refusedCall.js';

describe('refusedCallFacts', () => {
    it('gives the name and the HTTP status of a refusal', () => {
        const fault = Object.assign(new Error('no'), { name: 'AccessDenied', $metadata: { httpStatusCode: 403 } });

        expect(refusedCallFacts(fault)).toEqual({ code: 'AccessDenied', status: 403 });
    });

    it('gives the code of a network fault, whose name says only Error', () => {
        expect(refusedCallFacts(Object.assign(new Error('reset'), { code: 'ECONNRESET' }))).toEqual({
            code: 'ECONNRESET',
            status: undefined,
        });
    });

    it('keeps a name of its own over a code', () => {
        const fault = Object.assign(new Error('slow'), { name: 'TimeoutError', code: 'ETIMEDOUT' });

        expect(refusedCallFacts(fault).code).toBe('TimeoutError');
    });

    it('says unknown for a thrown value that is no error', () => {
        expect(refusedCallFacts('boom')).toEqual({ code: 'unknown error', status: undefined });
    });
});

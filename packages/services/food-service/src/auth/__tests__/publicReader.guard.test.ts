/**
 * The gate of food's public-read routes. Every refusal is one `401` that says nothing about why; the verification
 * itself is `publicReaderAuth.service.test.ts`'s job.
 */
import { UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';
import { describe, expect, it, vi } from 'vitest';

import { PublicReaderGuard } from '../publicReader.guard.js';

const contextFor = (authorization?: string): ExecutionContext =>
    new ExecutionContextHost([{ headers: { authorization } }]);

describe('PublicReaderGuard', () => {
    it('passes a bearer that the verifier accepts', async () => {
        const verify = vi.fn<(token: string) => Promise<void>>(() => Promise.resolve());

        await expect(new PublicReaderGuard({ verify }).canActivate(contextFor('Bearer tok'))).resolves.toBe(true);
        expect(verify).toHaveBeenCalledExactlyOnceWith('tok');
    });

    it.each([[undefined], ['Basic dXNlcg=='], ['Bearer ']])(
        'answers the bare 401 for %j without asking the verifier',
        async (authorization) => {
            const verify = vi.fn<(token: string) => Promise<void>>(() => Promise.resolve());

            await expect(
                new PublicReaderGuard({ verify }).canActivate(contextFor(authorization)),
            ).rejects.toStrictEqual(new UnauthorizedException());
            expect(verify).not.toHaveBeenCalled();
        },
    );

    it('lets the verifier’s refusal through', async () => {
        const verify = vi.fn<(token: string) => Promise<void>>(() => Promise.reject(new UnauthorizedException()));

        await expect(new PublicReaderGuard({ verify }).canActivate(contextFor('Bearer tok'))).rejects.toStrictEqual(
            new UnauthorizedException(),
        );
    });
});

/**
 * The fingerprint key reader as the service wires it: the booted app, Nest's injector and the config value, with the
 * Secrets Manager client replaced. What the real client does with a failing answer is in the unit tier
 * (`fingerprintKeyClient.test.ts`), because no integration suite builds an AWS client.
 */
import 'reflect-metadata';

import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';

import {
    FINGERPRINT_SECRETS_CLIENT,
    FingerprintKeyModule,
} from '../../../src/import/publicVersion/fingerprintKey.module.js';
import { FingerprintKeys } from '../../../src/import/publicVersion/fingerprintKey.js';
import { bootMockedRecipeApp } from '../../../tests/support/mockedRecipeApp.js';

const SECRET_NAME = 'kitchensink-recipe-sandbox-fingerprint-keyring';
const KEY = 'k'.repeat(43);

/** The keys as the module builds them from `config`, and what its client was asked. */
async function keysFrom(config: Record<string, string>) {
    const send = vi.fn<(command: { input: { SecretId?: string } }) => Promise<{ SecretString: string }>>(() =>
        Promise.resolve({ SecretString: JSON.stringify({ 1: KEY }) }),
    );
    const moduleRef = await Test.createTestingModule({
        imports: [
            ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, ignoreEnvVars: true, load: [() => config] }),
            FingerprintKeyModule,
        ],
    })
        .overrideProvider(FINGERPRINT_SECRETS_CLIENT)
        .useValue({ send })
        .compile();

    return { keys: moduleRef.get(FingerprintKeys), send };
}

describe('the fingerprint key reader of the service', () => {
    it('is part of the booted service', async () => {
        const booted = await bootMockedRecipeApp({ doubles: [] });

        try {
            expect(booted.app.get(FingerprintKeys)).toBeInstanceOf(FingerprintKeys);
        } finally {
            await booted.close();
        }
    });

    it('reads the secret that the setting names and gives its key', async () => {
        const { keys, send } = await keysFrom({ FINGERPRINT_KEYRING_SECRET: SECRET_NAME });

        await expect(keys.newest()).resolves.toEqual({ keyVersion: 1, key: KEY });
        expect(send.mock.calls.map(([command]) => command.input.SecretId)).toEqual([SECRET_NAME]);
    });

    it('starts without the setting and answers unreadable without a call', async () => {
        const { keys, send } = await keysFrom({});

        await expect(keys.newest()).rejects.toMatchObject({ reason: 'unreadable' });
        expect(send).not.toHaveBeenCalled();
    });
});

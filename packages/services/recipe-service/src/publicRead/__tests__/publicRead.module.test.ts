/** The readings that production binds. A test's module replaces them; nothing else does. */
import 'reflect-metadata';

import { MODULE_METADATA } from '@nestjs/common/constants.js';
import { describe, expect, it } from 'vitest';

import { CONTENT_READINGS } from '../contentReadings.provider.js';
import { PENDING_READINGS } from '../domain/pendingReadings.js';
import { PublicReadModule } from '../publicRead.module.js';

describe('PublicReadModule', () => {
    it('binds the pending readings, the constant itself', () => {
        const providers = Reflect.getMetadata(MODULE_METADATA.PROVIDERS, PublicReadModule) as {
            provide?: unknown;
            useValue?: unknown;
        }[];
        const bindings = providers.filter((provider) => provider.provide === CONTENT_READINGS);

        expect(bindings).toHaveLength(1);
        expect(bindings.at(0)?.useValue).toBe(PENDING_READINGS);
    });
});

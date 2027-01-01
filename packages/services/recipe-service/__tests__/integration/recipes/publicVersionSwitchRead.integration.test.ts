/**
 * The public-version switch as the running service reads it (FR-090): from the stage's configuration, through the
 * real config module, and from nothing that a request carries. Only the environment is set here.
 */
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ApiConfig } from '../../../src/config/config.types.js';
import { publicVersionMarketsIn, publicVersionsOpen } from '../../../src/import/publicVersion/publicVersionSwitch.js';
import { RECIPE_APP_ENV_DEFAULTS } from '../../../tests/support/recipeAppEnv.js';

/** A queue address nothing listens on: the config asks for one, and this suite sends nothing. */
const UNUSED_QUEUE = 'http://127.0.0.1:9/000000000000/unused';

/** Whether the switch is open for a service that starts with `setting` in its environment. */
async function openFor(setting: string | undefined): Promise<boolean> {
    for (const [name, value] of Object.entries(RECIPE_APP_ENV_DEFAULTS)) {
        vi.stubEnv(name, value);
    }

    for (const name of ['ACCOUNT_ERASURE_QUEUE_URL', 'INGREDIENT_VERIFICATION_QUEUE_URL', 'RECIPE_PARSE_QUEUE_URL']) {
        vi.stubEnv(name, UNUSED_QUEUE);
    }

    vi.stubEnv('NODE_ENV', 'staging');
    vi.stubEnv('MEDIA_DISTRIBUTION_ID', 'E1234567890');
    vi.stubEnv('DATABASE_URL', 'postgres://127.0.0.1:9/mocked-tier');
    vi.stubEnv('PUBLIC_VERSION_MARKETS', setting);
    // `ConfigModule.forRoot` reads the environment when the module is imported.
    vi.resetModules();
    const { AppConfigModule } = await import('../../../src/config/config.module.js');
    const moduleRef = await Test.createTestingModule({ imports: [AppConfigModule] }).compile();
    const markets = publicVersionMarketsIn(moduleRef.get<ConfigService<ApiConfig, true>>(ConfigService));

    await moduleRef.close();

    return publicVersionsOpen(markets);
}

describe('the public-version switch of a started service', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it('is closed when the stage says nothing', async () => {
        await expect(openFor(undefined)).resolves.toBe(false);
    });

    it('starts, closed, on a value it cannot read', async () => {
        await expect(openFor('yes please')).resolves.toBe(false);
    });

    it('is open when the stage names a market', async () => {
        await expect(openFor('us')).resolves.toBe(true);
    });
});

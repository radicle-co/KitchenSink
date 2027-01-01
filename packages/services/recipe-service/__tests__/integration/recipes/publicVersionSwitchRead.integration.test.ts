/**
 * The public-version switch as the running service reads it (FR-090): from the stage's configuration, through the
 * real config module, and from nothing that a request carries. Only the environment is set here.
 */
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { publicVersionMarketsOf, publicVersionsOpen } from '../../../src/import/publicVersion/publicVersionSwitch.js';

/** Whether the switch is open for a service that starts with `setting` in its environment. */
async function openFor(setting: string | undefined): Promise<boolean> {
    for (const [name, value] of Object.entries({
        NODE_ENV: 'staging',
        CLERK_JWT_KEY: 'key',
        CLERK_AUTHORIZED_PARTIES: 'https://commise.app',
        S3_BUCKET_PHOTOS: 'photos',
        S3_BUCKET_VERSIONS: 'versions',
        DATABASE_URL: 'postgres://recipe_app@localhost:5432/kitchensink_recipes',
        ACCOUNT_ERASURE_QUEUE_URL: 'https://sqs.us-east-1.amazonaws.com/000000000000/account-erasure',
        INGREDIENT_VERIFICATION_QUEUE_URL: 'https://sqs.us-east-1.amazonaws.com/000000000000/recipe-verification',
        RECIPE_PARSE_QUEUE_URL: 'https://sqs.us-east-1.amazonaws.com/000000000000/recipe-parse-line',
        MEDIA_CDN_URL: 'https://media.commise.app',
        MEDIA_DISTRIBUTION_ID: 'E1234567890',
        FOOD_SERVICE_URL: 'https://food.commise.app',
        PUBLIC_VERSION_MARKETS: setting,
    })) {
        vi.stubEnv(name, value);
    }
    // `ConfigModule.forRoot` reads the environment when the module is imported.
    vi.resetModules();
    const { AppConfigModule } = await import('../../../src/config/config.module.js');
    const moduleRef = await Test.createTestingModule({ imports: [AppConfigModule] }).compile();
    const configured = moduleRef.get(ConfigService).getOrThrow<string>('PUBLIC_VERSION_MARKETS');

    await moduleRef.close();

    return publicVersionsOpen(publicVersionMarketsOf(configured));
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

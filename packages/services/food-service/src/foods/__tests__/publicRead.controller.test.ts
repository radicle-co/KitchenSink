/**
 * What makes a public read hold nothing (ADR-0040): the controller has no way to. The routes' behaviour over HTTP is
 * `tests/publicRead.integration.test.ts`'s job.
 */
import 'reflect-metadata';

import { describe, expect, it } from 'vitest';

import { FoodsService } from '../foods.service.js';
import { PublicReadController } from '../publicRead.controller.js';

describe('PublicReadController', () => {
    it('is built from the read service alone, so it cannot hold a root against the test purge', () => {
        expect(Reflect.getMetadata('design:paramtypes', PublicReadController)).toStrictEqual([FoodsService]);
    });
});

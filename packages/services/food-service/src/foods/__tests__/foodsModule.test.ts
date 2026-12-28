/**
 * The wiring of `FoodsModule` that decides who needs a session and how often the data sources list reads the database.
 * The integration harness mounts the same pieces itself, so only this and the local e2e load the real module.
 */
import 'reflect-metadata';

import type { MiddlewareConsumer } from '@nestjs/common';
import { MODULE_METADATA } from '@nestjs/common/constants.js';
import type { MiddlewareConfigProxy } from '@nestjs/common/interfaces/index.js';
import { describe, expect, it, vi } from 'vitest';

import { FoodAuthGuard } from '../../auth/foodAuth.guard.js';
import { FoodsAdminController } from '../admin/foodsAdmin.controller.js';
import { CitedSourcesService } from '../citedSources.service.js';
import { CitedSourcesDao } from '../dao/citedSources.dao.js';
import { FoodsController } from '../foods.controller.js';
import { FoodsModule } from '../foods.module.js';
import { PUBLIC_FOOD_ROUTES } from '../publicFoodRoutes.js';
import { FoodPublicationController } from '../publication.controller.js';

describe('FoodsModule', () => {
    it('asks a session on every route of its controllers but the public ones', () => {
        const forRoutes = vi.fn((): MiddlewareConsumer => consumer);
        const exclude = vi.fn((): MiddlewareConfigProxy => proxy);
        const proxy: MiddlewareConfigProxy = { exclude, forRoutes };
        const apply = vi.fn((): MiddlewareConfigProxy => proxy);
        const consumer: MiddlewareConsumer = { apply };

        new FoodsModule().configure(consumer);

        expect(apply).toHaveBeenCalledWith(FoodAuthGuard);
        expect(exclude).toHaveBeenCalledWith(...PUBLIC_FOOD_ROUTES);
        expect(forRoutes).toHaveBeenCalledWith(FoodsController, FoodPublicationController, FoodsAdminController);
    });

    it('builds the data sources service over the kept read', async () => {
        const read = vi.spyOn(CitedSourcesDao.prototype, 'listCitedDatasets').mockResolvedValue([]);
        const providers: unknown = Reflect.getMetadata(MODULE_METADATA.PROVIDERS, FoodsModule);
        const provider: unknown = Array.isArray(providers)
            ? providers.find((candidate: unknown) => Reflect.get(Object(candidate), 'provide') === CitedSourcesService)
            : undefined;
        const factory: unknown = Reflect.get(Object(provider), 'useFactory');
        const service: unknown = typeof factory === 'function' ? Reflect.apply(factory, undefined, [{}]) : undefined;

        expect(service).toBeInstanceOf(CitedSourcesService);

        if (service instanceof CitedSourcesService) {
            await service.list();
            await service.list();
        }

        expect(read).toHaveBeenCalledTimes(1);
        read.mockRestore();
    });
});

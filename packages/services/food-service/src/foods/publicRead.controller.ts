/**
 * The two reads food answers for a reader with no account (specs/003A-signed-out-reading/contracts/publicReaderToken.md).
 * Each answers the schema of its twin in `FoodsController`, asked as `svc_public-reader`, so the authorship gate
 * answers every private food as absent.
 *
 * ⛔ A public read holds no catalog root against the test purge: this controller is built without `AnsweredRoots`, so
 * it cannot. That is an exception to ADR-0040, whose routes that hold include `POST /refs/resolve`.
 */
import { Body, Controller, Get, Header, HttpCode, HttpStatus, Post, Query, UseGuards } from '@nestjs/common';

import { PUBLIC_READER_TOKEN_SUBJECT } from '@kitchensink/recipe-core/public-reader-token';

import { PublicReaderGuard } from '../auth/publicReader.guard.js';
import { FoodNutritionQueryDto, ResolveFoodRefsBodyDto } from './dto/foods.dto.js';
import type { FoodNutritionBatchResponse, ResolveFoodRefsResponse } from './foods.schema.js';
import { FoodsService } from './foods.service.js';
import { requireNutritionIds } from './requireNutritionIds.js';

@Controller('api/v1/internal/foods')
@UseGuards(PublicReaderGuard)
export class PublicReadController {
    public constructor(private readonly foodsService: FoodsService) {}

    /** `POST /api/v1/internal/foods/refs/resolve` — what a reader with no account may know about each food. */
    @Post('refs/resolve')
    @HttpCode(HttpStatus.OK)
    @Header('Cache-Control', 'private, no-store')
    public async resolveRefs(@Body() body: ResolveFoodRefsBodyDto): Promise<ResolveFoodRefsResponse> {
        return this.foodsService.resolveRefs(body.refs, PUBLIC_READER_TOKEN_SUBJECT);
    }

    /** `GET /api/v1/internal/foods/nutrition?ids=` — catalog nutrition, as `GET /api/v1/foods/nutrition` reads it. */
    @Get('nutrition')
    @Header('Cache-Control', 'private, no-store')
    public async getNutritionBatch(@Query() query: FoodNutritionQueryDto): Promise<FoodNutritionBatchResponse> {
        return this.foodsService.getNutritionBatch(requireNutritionIds(query.ids));
    }
}

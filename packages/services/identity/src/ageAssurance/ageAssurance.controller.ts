import { Body, Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common';

import { CurrentAuthorizerContext } from '../auth/decorators/currentUser.decorator.js';
import type { AuthorizerContext } from '../auth/decorators/currentUser.decorator.js';
import type { AgeAssurance } from './ageAssurance.schema.js';
import { AgeAssuranceService } from './ageAssurance.service.js';
import { RecordAgeAssuranceBodyDto } from './dto/ageAssurance.dto.js';

// ONLY the canonical `/api/v1/` path: this surface has no consumer of the bare `v1/...` alias (ADR-0011), pinned by
// `tests/apiRoutePaths.test.ts`.
@Controller('api/v1/users/me/age-assurance')
export class AgeAssuranceController {
    constructor(private readonly ageAssuranceService: AgeAssuranceService) {}

    @Get()
    async getAgeAssurance(@CurrentAuthorizerContext() ctx: AuthorizerContext): Promise<AgeAssurance> {
        return this.ageAssuranceService.getAgeAssurance(ctx);
    }

    /** `204` with no body, also when the confirmation is on record already. */
    @Post()
    @HttpCode(HttpStatus.NO_CONTENT)
    async recordAgeAssurance(
        @CurrentAuthorizerContext() ctx: AuthorizerContext,
        @Body() body: RecordAgeAssuranceBodyDto,
    ): Promise<void> {
        await this.ageAssuranceService.recordAgeAssurance(ctx, body);
    }
}

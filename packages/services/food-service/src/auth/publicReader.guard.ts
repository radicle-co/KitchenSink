/**
 * The gate of food's public-read routes (specs/003A-signed-out-reading/contracts/publicReaderToken.md). It is a path of
 * its own: `FoodAuthGuard` does not cover those routes, and no user token passes here.
 */
import { Inject, Injectable, UnauthorizedException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

import { extractBearer } from './bearer.js';
import { PublicReaderAuthService } from './publicReaderAuth.service.js';

@Injectable()
export class PublicReaderGuard implements CanActivate {
    public constructor(
        @Inject(PublicReaderAuthService) private readonly auth: Pick<PublicReaderAuthService, 'verify'>,
    ) {}

    /**
     * Let a request with a valid public-reader token pass.
     *
     * @param context - The current request.
     * @returns `true` when the token verifies.
     * @throws {UnauthorizedException} (→ 401) on a missing bearer or any verification failure, with no reason in it.
     */
    public async canActivate(context: ExecutionContext): Promise<boolean> {
        const bearer = extractBearer(context.switchToHttp().getRequest<Request>().headers['authorization']);

        if (bearer === undefined) {
            throw new UnauthorizedException();
        }

        await this.auth.verify(bearer);

        return true;
    }
}

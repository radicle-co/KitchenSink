/**
 * The two lookups of a public recipe's address, for our web server. Neither takes a credential, and `AppModule`
 * leaves both out of the login check.
 *
 * Both path parts are plain text and the `404` is returned, not thrown: a parsing pipe or the exception filter would
 * answer with other bytes.
 */
import { Controller, Get, Header, Param, Res } from '@nestjs/common';
import type { Response } from 'express';

import type {
    PublicRecipeAddressResponse,
    PublicRecipeNotAvailable,
    PublicRecipeRetiredResponse,
} from './publicAddress.schema.js';
import { PublicAddressService } from './publicAddress.service.js';

@Controller('api/v1/public/:locale/recipes/:id')
export class PublicAddressController {
    public constructor(private readonly addresses: PublicAddressService) {}

    /** `GET …/retired` — whether the id is a public id that ended. */
    @Get('retired')
    @Header('Cache-Control', 'no-store')
    public async getRetired(
        @Param('locale') locale: string,
        @Param('id') id: string,
    ): Promise<PublicRecipeRetiredResponse> {
        return { retired: await this.addresses.isRetired(locale, id) };
    }

    /** `GET …/address` — the public id of the open recipe that a row id or a current public id names. */
    @Get('address')
    @Header('Cache-Control', 'no-store')
    public async getAddress(
        @Param('locale') locale: string,
        @Param('id') id: string,
        @Res({ passthrough: true }) response: Response,
    ): Promise<PublicRecipeAddressResponse | PublicRecipeNotAvailable> {
        const publicId = await this.addresses.publicIdOf(locale, id);

        if (publicId === undefined) {
            response.status(404);

            return { code: 'NOT_AVAILABLE' };
        }

        return { publicId };
    }
}

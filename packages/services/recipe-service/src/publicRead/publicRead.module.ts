/**
 * The public read of recipes, for a reader without an account. No route of this module takes a credential.
 */
import { Module } from '@nestjs/common';

import type { RecipeDrizzle } from '../database/client.js';
import { DrizzleProvider } from '../database/database.module.js';
import { contentReadingsProvider } from './contentReadings.provider.js';
import { PublicAddressDal } from './dal/publicAddress.dal.js';
import { PublicAddressController } from './publicAddress.controller.js';
import { PublicAddressService } from './publicAddress.service.js';

@Module({
    controllers: [PublicAddressController],
    providers: [
        {
            provide: PublicAddressDal,
            inject: [DrizzleProvider],
            useFactory: (db: RecipeDrizzle): PublicAddressDal => new PublicAddressDal(db),
        },
        contentReadingsProvider,
        PublicAddressService,
    ],
})
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- a Nest module is its decorator; the class is empty by design.
export class PublicReadModule {}

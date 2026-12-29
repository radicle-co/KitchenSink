import { Module } from '@nestjs/common';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { AgeAssuranceDAO } from '@kitchensink/identity-db';

import { DrizzleProvider } from '../database/database.module.js';
import { AgeAssuranceController } from './ageAssurance.controller.js';
import { AgeAssuranceService } from './ageAssurance.service.js';

@Module({
    controllers: [AgeAssuranceController],
    providers: [
        {
            provide: AgeAssuranceDAO,
            useFactory: (db: NodePgDatabase): AgeAssuranceDAO => new AgeAssuranceDAO(db),
            inject: [DrizzleProvider],
        },
        AgeAssuranceService,
    ],
})
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- a Nest module is its decorator; the class is empty by design.
export class AgeAssuranceModule {}

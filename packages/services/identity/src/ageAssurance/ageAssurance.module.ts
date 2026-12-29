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
export class AgeAssuranceModule {}

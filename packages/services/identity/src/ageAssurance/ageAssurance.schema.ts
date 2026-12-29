import { z } from 'zod';

export const recordAgeAssuranceRequestSchema = z.object({
    floor: z.literal(16),
    wordingVersion: z.literal('ageConfirm.v1'),
    locale: z.string(),
});

export type RecordAgeAssuranceRequest = z.infer<typeof recordAgeAssuranceRequestSchema>;

export const ageAssuranceSchema = z.object({ floorMet: z.number().nullable() });

export type AgeAssurance = z.infer<typeof ageAssuranceSchema>;

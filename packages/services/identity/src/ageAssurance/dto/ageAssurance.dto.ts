import { createZodDto } from 'nestjs-zod';

import { recordAgeAssuranceRequestSchema } from '../ageAssurance.schema.js';

/** The Nest DTO of the `POST` body, derived from the authored zod. Strict: an unknown field is a `400`. */
export class RecordAgeAssuranceBodyDto extends createZodDto(recordAgeAssuranceRequestSchema) {}

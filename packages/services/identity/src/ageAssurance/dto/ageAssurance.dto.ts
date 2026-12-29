/** The Nest DTO class for `POST /api/v1/users/me/age-assurance`, derived from the authored zod. */
import { createZodDto } from 'nestjs-zod';

import { recordAgeAssuranceRequestSchema } from '../ageAssurance.schema.js';

/** Request body for `POST /api/v1/users/me/age-assurance`. Strict: an unknown field is a `400`. */
export class RecordAgeAssuranceBodyDto extends createZodDto(recordAgeAssuranceRequestSchema) {}

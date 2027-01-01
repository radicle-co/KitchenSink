/**
 * The readings that the open-to-web rule gets. ⛔ One binding, no environment variable: only a test's module replaces
 * it.
 *
 * @pattern Dependency Injection — the token the public read asks for its readings
 */
import type { Provider } from '@nestjs/common';

import { PENDING_READINGS } from './domain/pendingReadings.js';

export const CONTENT_READINGS = Symbol('CONTENT_READINGS');

export const contentReadingsProvider: Provider = { provide: CONTENT_READINGS, useValue: PENDING_READINGS };

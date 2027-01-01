/** The one hash of the model test. */
import { createHash } from 'node:crypto';

/** @returns SHA-256 of the text or bytes, in lower-case hex. Pure. */
export function sha256Hex(content: string | Uint8Array): string {
    return createHash('sha256').update(content).digest('hex');
}

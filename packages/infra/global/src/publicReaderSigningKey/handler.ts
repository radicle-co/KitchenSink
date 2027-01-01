/**
 * The public-reader signing key provisioner's entry point, in `PublicReaderKeyStack`.
 *
 * @module
 */
import { signingKeyHandler } from '../signingKey/signingKeyHandler.js';
import { ed25519JwkKind } from './ed25519JwkKind.js';

export const handler = signingKeyHandler(ed25519JwkKind, 'public reader signing key provisioned');

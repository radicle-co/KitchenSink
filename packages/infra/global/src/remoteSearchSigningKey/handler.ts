/**
 * The remote search signing key provisioner's entry point, in `RemoteSearchSharedStack`.
 *
 * @module
 */
import { rsa2048PemKind } from './rsa2048PemKind.js';
import { signingKeyHandler } from '../signingKey/signingKeyHandler.js';

export const handler = signingKeyHandler(rsa2048PemKind, 'remote search signing key provisioned');

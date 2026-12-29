/**
 * The `403` an account that is not active gets.
 *
 * ⛔ Two bodies are in use for a suspended account: the text `User is suspended`, and the suspension code object that
 * the age routes send. Each caller passes its own, kept on purpose because it is today's wire. One body for all is a
 * wire decision for later.
 *
 * @pattern Specification
 */
import { ForbiddenException } from '@nestjs/common';
import type { UserRow } from '@kitchensink/identity-db';

/**
 * @returns The refusal of a closed account, for the caller to throw.
 */
export function accountClosed(): ForbiddenException {
    return new ForbiddenException('Account is closed');
}

/**
 * The refusal for a status that is not `active`, which the type excludes so that no caller can refuse an active account.
 *
 * @param status - The account's status as the database has it, `undefined` for no user row.
 * @param suspendedBody - What a suspended account is told on this route.
 * @returns The refusal, for the caller to throw. Every status but `suspended` is a closed account.
 */
export function inactiveAccountRefusal(
    status: Exclude<UserRow['status'], 'active'> | undefined,
    suspendedBody: string | Record<string, unknown>,
): ForbiddenException {
    return status === 'suspended' ? new ForbiddenException(suspendedBody) : accountClosed();
}

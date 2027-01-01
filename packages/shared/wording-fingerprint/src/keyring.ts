/**
 * The parse of the keyring: a JSON object from a key version to that version's key (ADR-0115, rule 6). No error here
 * holds a part of the text it was given, and none carries the parser's own error, whose message can quote it.
 */

/** One key of the keyring and its version. */
export interface VersionedKey {
    readonly keyVersion: number;
    readonly key: string;
}

/** Why a key cannot be given. `unreadable` is the reader's: the keyring text could not be fetched. */
export type FingerprintKeyFault = 'notJson' | 'versionMissing' | 'malformedKey' | 'unreadable';

/** A key is missing, unreadable or malformed. It is never an answer of "no copy found" (FR-050a). */
export class FingerprintKeyError extends Error {
    /**
     * @param reason - Which fault.
     * @param sourceName - The name of the error behind an `unreadable`; only the name, never its message.
     */
    public constructor(
        public readonly reason: FingerprintKeyFault,
        public readonly sourceName?: string,
    ) {
        super(`The fingerprint key is not available: ${reason}.`);
        this.name = 'FingerprintKeyError';
        Object.setPrototypeOf(this, FingerprintKeyError.prototype);
    }
}

/** Type guard for {@link FingerprintKeyError}. */
export function isFingerprintKeyError(error: unknown): error is FingerprintKeyError {
    return error instanceof FingerprintKeyError;
}

const VERSION = /^[1-9][0-9]*$/;
const KEY = /^[A-Za-z0-9]{43,}$/;

/** The keyring's entries by version name. */
function entriesOf(text: string): Map<string, unknown> {
    let parsed: unknown;

    try {
        parsed = JSON.parse(text);
    } catch {
        throw new FingerprintKeyError('notJson');
    }

    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        throw new FingerprintKeyError('notJson');
    }

    return new Map(Object.entries(parsed));
}

/** The checked key of one entry. */
function versionedKey(keyVersion: number, key: unknown): VersionedKey {
    if (typeof key !== 'string' || !KEY.test(key)) {
        throw new FingerprintKeyError('malformedKey');
    }

    return { keyVersion, key };
}

/**
 * The key of one version, for a comparison with a stored fingerprint.
 *
 * @param text - The keyring's text.
 * @param keyVersion - The version the stored fingerprint names.
 * @returns That version's key.
 * @throws {FingerprintKeyError} when the text, the version or the key is not usable.
 */
export function keyOfVersion(text: string, keyVersion: number): VersionedKey {
    const entries = entriesOf(text);
    const name = String(keyVersion);

    if (!entries.has(name)) {
        throw new FingerprintKeyError('versionMissing');
    }

    return versionedKey(keyVersion, entries.get(name));
}

/**
 * The key of the highest version, for a new record.
 *
 * @param text - The keyring's text.
 * @returns The newest key. A malformed newest key throws; an older one is never used in its place.
 * @throws {FingerprintKeyError} when the text holds no version, or the newest key is not usable.
 */
export function newestKeyOf(text: string): VersionedKey {
    const entries = entriesOf(text);
    const versions = [...entries.keys()].filter((name) => VERSION.test(name)).map(Number);

    if (versions.length === 0) {
        throw new FingerprintKeyError('versionMissing');
    }

    const newest = Math.max(...versions);

    return versionedKey(newest, entries.get(String(newest)));
}

export interface KeyedHasher {
    readonly keyVersion: number;
    readonly hash: (message: string) => bigint;
}

export interface Fingerprint {
    readonly formatVersion: number;
    readonly keyVersion: number;
    readonly size: number;
    readonly shortText: boolean;
    readonly hashes: ReadonlySet<bigint>;
}

export function stepsText(_steps: readonly string[]): string {
    throw new Error('not built');
}

export function fingerprint(_text: string, _size: number, _hasher: KeyedHasher): Fingerprint {
    throw new Error('not built');
}

export function titleHash(_title: string, _hasher: KeyedHasher): bigint {
    throw new Error('not built');
}

export function jaccard(_a: Fingerprint, _b: Fingerprint): number | undefined {
    throw new Error('not built');
}

export function containment(_part: Fingerprint, _whole: Fingerprint): number | undefined {
    throw new Error('not built');
}

export function isFingerprintMismatchError(_error: unknown): boolean {
    throw new Error('not built');
}

export interface BannedCopyBreach {
    readonly locale: string;
    readonly key: string;
    readonly entry: string;
}

export function bannedCopyIn(_dictionaries: { editor: unknown; imports: unknown }): {
    read: readonly string[];
    breaches: readonly BannedCopyBreach[];
    absent: readonly string[];
} {
    return { read: [], breaches: [], absent: [] };
}

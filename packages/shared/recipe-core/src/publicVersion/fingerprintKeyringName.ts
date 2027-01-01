/**
 * The name of the secret that holds the keys of the fingerprints of a public version's source (FR-050a). The global
 * app makes it and the recipe service's app grants it, so the rule lives here.
 *
 * ⛔ Keep this module free of imports, and import it by its subpath, for the reason `recipeDatabaseName.ts` gives: a
 * CDK app that runs as compiled JavaScript loads it.
 */

/**
 * One per base stage: a preview reads its base stage's. It ends in seven letters, so it cannot be taken for the random
 * suffix AWS adds to a secret's ARN.
 *
 * @param baseStage - `prod` or `sandbox`.
 * @returns The secret's name.
 */
export function fingerprintKeyringSecretName(baseStage: string): string {
    return `kitchensink-recipe-${baseStage}-fingerprint-keyring`;
}

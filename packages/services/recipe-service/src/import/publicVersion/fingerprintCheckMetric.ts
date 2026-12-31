/**
 * The metric that a failed fingerprint check writes. The alarm in the service stack reads the same two names, so this
 * module imports nothing that a CDK synth cannot load.
 */

/** CloudWatch namespace of the public version metrics. */
export const PUBLIC_VERSION_NAMESPACE = 'Commise/RecipePublicVersion';

/** The metric the alarm watches. */
export const FINGERPRINT_CHECK_FAILED_METRIC = 'FingerprintCheckFailed';

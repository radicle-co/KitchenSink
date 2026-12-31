/**
 * The identity of the metric that a failed fingerprint check writes. The service writes the line and the service stack
 * alarms on it, and the infra app may not import service source.
 */

/** The CloudWatch namespace of the public version metrics. */
export const PUBLIC_VERSION_NAMESPACE = 'Commise/RecipePublicVersion';

/** The metric the alarm watches. One failure is enough: a process that fails stores no fingerprint. */
export const FINGERPRINT_CHECK_FAILED_METRIC = 'FingerprintCheckFailed';

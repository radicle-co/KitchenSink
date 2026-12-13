/**
 * The one way a temperature is written in a step line: "180 °C", "180°F", "180C", "350 degrees" and "350 degrees F".
 * The word reader, the cue reader and the oven-setting pattern all build on this source, so they cannot disagree.
 */
export const TEMPERATURE_SOURCE = String.raw`\d+(?:\.\d+)?(?:\s*[°º]\s*[CF]\b|\s+degrees(?:\s+[CF]\b)?|[CF]\b)`;

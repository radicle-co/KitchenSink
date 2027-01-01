import { createScrubbers, type ScrubbableEvent } from '@kitchensink/observability-scrubbers/core';

export { DENYLIST_KEYS, isDeniedKey, looksLikeBearerToken } from '@kitchensink/observability-scrubbers/denylist';
export type { ScrubbableEvent, ScrubbableLog } from '@kitchensink/observability-scrubbers/core';

/**
 * The web app's binding of the shared PII scrubbers (KTD8) — `beforeSend` / `beforeSendLog` for all three
 * Sentry configs (client, server, edge).
 *
 * ⛔ THIS FILE USED TO BE A SECOND IMPLEMENTATION, and it drifted in both of the ways a copy does. The
 * prototype-pollution sink CodeQL found in the shared module survived here, in the browser, where the keys
 * come from whatever shape an error event has; and the email/bearer patterns stayed UNANCHORED long after
 * the shared ones were bounded, costing 38,638 ms on a 200 KB input — synchronously, inside `beforeSend`,
 * on the UI thread.
 *
 * ⚠️ The blocker was real and is now gone rather than waived: the shared package's entry imports
 * `node:crypto` for `pseudonymizeId`, which no browser bundle can take. `./core` is that package's engine
 * with no Node built-ins, so the web app gets the one implementation and its patterns without the hash.
 *
 * How the browser SDK describes an element is a matter for the web app alone, so that rule is this file's own.
 *
 * ⚠️ NO PSEUDONYMIZATION HERE, and that is the deliberate difference rather than a missing feature.
 * `createScrubbers()` with no argument redacts without pseudonymizing, which is exactly what this file
 * already did — a browser has no synchronous hash to do it with (`crypto.subtle` is async). The services
 * pass `pseudonymizeId` and get the correlation-preserving behaviour; the policy is one argument.
 */
const scrubbers = createScrubbers();

/**
 * Redact email- and bearer-token-shaped substrings from free text (error messages, log bodies).
 *
 * @param text - The free text to scrub.
 * @returns The text with secrets redacted in place. Pure.
 */
export const scrubText = (text: string): string => scrubbers.scrubText(text);

/**
 * Deep-scrub an arbitrary structure: redact denied keys and bearer-shaped strings.
 *
 * @param value - The structure to scrub.
 * @returns A scrubbed copy of the same shape. Pure.
 */
export const scrubAttributes = <T>(value: T): T => scrubbers.scrubAttributes(value);

/** What the SDK writes before the value of a text attribute, when it describes an element. */
const TEXT_ATTRIBUTE = /\[(?:aria-label|name|title|alt)="/u;

/** The trace data entries that hold an element description. */
const ELEMENT_DATA_KEY = /^(?:lcp\.element|cls\.source\.\d+)$/u;

/** What follows an attribute value, given the text after its opening quote: nothing when the value never closes. Pure. */
const textAfterValue = (part: string): string => {
    const end = part.lastIndexOf('"]');

    return end === -1 ? '' : part.slice(end + 2);
};

/** What a report may hold that describes an element: breadcrumbs, extra and the page load's trace data. */
interface DescribingEvent extends ScrubbableEvent {
    breadcrumbs?: Array<{ category?: string; message?: string; data?: Record<string, unknown> }>;
    contexts?: Record<string, unknown> & { trace?: { data?: Record<string, unknown> } };
}

/**
 * The tag, id, class and type of a described element, from the text the SDK writes for it.
 *
 * The SDK does not escape an attribute value, which may itself hold `"]`, so a value ends at the LAST `"]` before the
 * next text attribute. `type` is unquoted first, so that it survives that cut.
 *
 * @param description - The SDK's description of an element and its parents.
 * @returns The description's structure. Pure.
 */
export const elementStructureOf = (description: string): string => {
    const [head = '', ...values] = description.replace(/\[type="([\w-]+)"\]/gu, '[type=$1]').split(TEXT_ATTRIBUTE);

    return head + values.map(textAfterValue).join('');
};

/** What the SDK writes before an element's description, when it serializes a value that is one. */
const ELEMENT_MARK = '[HTMLElement: ';

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/** A value with every string that names a serialized element reduced to that element's structure. Pure. */
const withElementStructure = (value: unknown): unknown => {
    if (typeof value === 'string') {
        return value.includes(ELEMENT_MARK) ? elementStructureOf(value) : value;
    }

    if (Array.isArray(value)) {
        return value.map(withElementStructure);
    }

    return isRecord(value) ? withElementStructureIn(value) : value;
};

const withElementStructureIn = (record: Record<string, unknown>): Record<string, unknown> =>
    Object.fromEntries(Object.entries(record).map(([key, value]) => [key, withElementStructure(value)]));

/**
 * `beforeSend` and `beforeSendTransaction` hook: scrub user-data-bearing parts of a report, preserving the opaque
 * user id.
 *
 * @param event - The Sentry event about to be sent.
 * @returns The same event, scrubbed. @sideEffect Mutates the event it is given.
 */
export const scrubEvent = <T extends DescribingEvent>(event: T): T => {
    for (const breadcrumb of event.breadcrumbs ?? []) {
        const { category, message, data } = breadcrumb;

        if (typeof message === 'string' && (category?.startsWith('ui.') || message.includes(ELEMENT_MARK))) {
            breadcrumb.message = elementStructureOf(message);
        }

        if (data !== undefined) {
            breadcrumb.data = withElementStructureIn(data);
        }
    }

    if (event.extra !== undefined) {
        event.extra = withElementStructureIn(event.extra);
    }

    const data = event.contexts?.trace?.data ?? {};

    for (const [key, value] of Object.entries(data)) {
        if (ELEMENT_DATA_KEY.test(key) && typeof value === 'string') {
            data[key] = elementStructureOf(value);
        }
    }

    return scrubbers.scrubEvent(event);
};

/**
 * `beforeSendLog` hook: drop debug logs, then redact PII from the message body and attributes.
 *
 * @param log - The Sentry log entry about to be sent.
 * @returns The scrubbed entry, or `null` to drop it. @sideEffect Mutates the entry it is given.
 */
export const scrubLog = <T extends Parameters<typeof scrubbers.scrubLog>[0]>(log: T): T | null =>
    scrubbers.scrubLog(log);

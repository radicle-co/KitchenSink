/**
 * What a log or a report can say about a refused call of an AWS client: its code and HTTP status, none of its text.
 *
 * @param fault - What the client threw.
 * @returns The error's name, or its `code` when the name says only `Error` (a network fault); and the HTTP status,
 *   when the fault carries one. Pure.
 */
export function refusedCallFacts(fault: unknown): { readonly code: string; readonly status: number | undefined } {
    const name = fault instanceof Error ? fault.name : 'unknown error';
    const networkCode = fault instanceof Error && 'code' in fault ? fault.code : undefined;
    const metadata: unknown =
        typeof fault === 'object' && fault !== null && '$metadata' in fault ? fault.$metadata : undefined;

    return {
        code: name === 'Error' && typeof networkCode === 'string' ? networkCode : name,
        status:
            typeof metadata === 'object' &&
            metadata !== null &&
            'httpStatusCode' in metadata &&
            typeof metadata.httpStatusCode === 'number'
                ? metadata.httpStatusCode
                : undefined,
    };
}

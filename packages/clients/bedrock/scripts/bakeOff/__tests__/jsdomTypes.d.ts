/// <reference lib="dom" />
/**
 * The slice of jsdom the page test uses. `@types/jsdom` is not installed; a test that reaches for more fails to
 * compile.
 */
declare module 'jsdom' {
    export type JsdomWindow = Window & typeof globalThis;

    export class JSDOM {
        constructor(
            html: string,
            options?: {
                readonly url?: string;
                readonly runScripts?: 'dangerously';
                readonly beforeParse?: (window: JsdomWindow) => void;
            },
        );
        readonly window: JsdomWindow;
    }
}

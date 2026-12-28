/**
 * Native component tests for the full-screen modal sheet primitive (rendered via react-native-web under
 * jsdom). This primitive exists because three feature leaves — `PullUpdatesDialog`, `VersionPreviewModal`
 * and `VersionCompareView` — each hand-rolled the SAME `Modal` + `{ flex: 1, padding: 20 }` container, and
 * all three shipped the same defect: an Android full-screen `Modal` window spans the whole display, so with
 * a flat 20dp pad the sheet's heading rendered UNDER the status bar (invisible, and absent from the
 * accessibility hierarchy — how Maestro `collectionsPull` caught it) while the Cancel/confirm row rendered
 * UNDER the navigation bar. Owning the inset math once is what stops a fourth leaf repeating it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, screen } from '@testing-library/react';
import { fireEvent } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createElement, type ComponentProps } from 'react';
import { AccessibilityInfo, Platform, Text, type Modal as ModalType } from 'react-native';

// Explicit `.native.js` — tsc and the native config's resolver both map it to the `.native.tsx` leaf.
import { render } from '../../testing/tamaguiTesting.native.js';
import { useSurfaceTone } from '../../surfaceTone/surfaceToneContext.js';
import { FullScreenSheet, SHEET_PADDING } from '../FullScreenSheet.native.js';
import { SHEET_EXIT_FALLBACK_MS } from '../sheetEngineLifecycle.js';

// A DISTINCT value per edge, so an assertion cannot pass on a leaf that adds the wrong inset to the wrong
// side (the config-level stub serves a realistic top/bottom-only set; these four differ deliberately).
// Restated inside the factory because `vi.mock` is hoisted above every module-level binding.
vi.mock('react-native-safe-area-context', () => ({
    useSafeAreaInsets: () => ({ top: 24, right: 8, bottom: 16, left: 4 }),
}));

const INSETS = { top: 24, right: 8, bottom: 16, left: 4 } as const;

const recorded = vi.hoisted(() => ({ modal: undefined as ComponentProps<typeof ModalType> | undefined }));

// The real Modal, with the props it was given recorded: its motion is the contract under test.
// react-native-web reports a dismissal by itself, on no device's timing, so the tests send that report themselves.
vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        Modal: (props: ComponentProps<typeof ModalType>) => {
            recorded.modal = props;

            return createElement(actual.Modal, { ...props, onDismiss: undefined });
        },
    };
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

/**
 * Resolve the value react-native-web actually APPLIED for a CSS property. Two sources have to be consulted:
 * `StyleSheet.create` styles compile to atomic `r-*` classes (walked back to their rules here, since
 * `getComputedStyle` does not resolve them), while styles computed per-render — such as this sheet's
 * inset-derived padding — land in the inline `style` attribute. Checking only one source would read
 * `undefined` for exactly the geometry under test. Extends the `appliedStyle` helper in
 * `RecipeHero.native.test.tsx` with the inline half.
 */
function appliedStyle(element: Element, property: string): string | undefined {
    const inline = (element as HTMLElement).style.getPropertyValue(property);

    if (inline !== '') {
        return inline;
    }

    const classNames = element.className.split(' ').filter((name) => name.startsWith('r-'));
    const sheets = document.styleSheets;
    let resolved: string | undefined;

    for (const className of classNames) {
        for (let sheetIndex = 0; sheetIndex < sheets.length; sheetIndex += 1) {
            const rules = sheets[sheetIndex]?.cssRules;

            for (let ruleIndex = 0; ruleIndex < (rules?.length ?? 0); ruleIndex += 1) {
                const rule = rules?.[ruleIndex];

                if (rule instanceof CSSStyleRule && rule.selectorText === `.${className}`) {
                    const value = rule.style.getPropertyValue(property);

                    if (value !== '') {
                        resolved = value;
                    }
                }
            }
        }
    }

    return resolved;
}

/** The sheet's own padded surface — the labelled element `FullScreenSheet` renders around its children. */
function surface(label: string): HTMLElement {
    return screen.getByLabelText(label);
}

describe('FullScreenSheet (native) — content', () => {
    it('renders its children under the supplied accessible label', () => {
        render(
            <FullScreenSheet label="Pull sheet" onRequestClose={() => undefined}>
                <Text>{'SHEET BODY'}</Text>
            </FullScreenSheet>,
        );

        expect(screen.getByText('SHEET BODY')).toBeTruthy();
        expect(surface('Pull sheet')).toBeTruthy();
    });
});

describe('FullScreenSheet (native) — safe-area insets', () => {
    // The defect this primitive exists to prevent: a flat pad puts the heading behind the status bar and the
    // action row behind the navigation bar. Each edge must be the base pad PLUS that edge's device inset.
    it('adds the device top inset to the top padding, so the heading clears the status bar', () => {
        render(
            <FullScreenSheet label="Pull sheet" onRequestClose={() => undefined}>
                <Text>{'SHEET BODY'}</Text>
            </FullScreenSheet>,
        );

        expect(appliedStyle(surface('Pull sheet'), 'padding-top')).toBe(`${SHEET_PADDING + INSETS.top}px`);
    });

    it('adds the device bottom inset to the bottom padding, so the actions clear the navigation bar', () => {
        render(
            <FullScreenSheet label="Pull sheet" onRequestClose={() => undefined}>
                <Text>{'SHEET BODY'}</Text>
            </FullScreenSheet>,
        );

        expect(appliedStyle(surface('Pull sheet'), 'padding-bottom')).toBe(`${SHEET_PADDING + INSETS.bottom}px`);
    });

    it('adds the device left/right insets so nothing sits under a landscape cutout', () => {
        render(
            <FullScreenSheet label="Pull sheet" onRequestClose={() => undefined}>
                <Text>{'SHEET BODY'}</Text>
            </FullScreenSheet>,
        );

        const element = surface('Pull sheet');

        expect(appliedStyle(element, 'padding-left')).toBe(`${SHEET_PADDING + INSETS.left}px`);
        expect(appliedStyle(element, 'padding-right')).toBe(`${SHEET_PADDING + INSETS.right}px`);
    });
});

// An inverse sheet is a surface of its own. A `ToneScope` composed AROUND the sheet cannot make it one: the sheet states
// its own scope and paints its own fill inside the Modal, so the tone is a token-only appearance prop.
describe('FullScreenSheet (native) — tone', () => {
    const fillOf = (tone?: 'paper' | 'inverse'): string | undefined => {
        render(
            <FullScreenSheet
                label="Tone sheet"
                onRequestClose={() => undefined}
                {...(tone === undefined ? {} : { tone })}
            >
                <Text>{'SHEET BODY'}</Text>
            </FullScreenSheet>,
        );

        const fill = appliedStyle(surface('Tone sheet'), 'background-color');

        cleanup();

        return fill;
    };

    it('paints the paper surface by default, and says so when asked', () => {
        expect(fillOf()).toBeTruthy();
        expect(fillOf('paper')).toBe(fillOf());
    });

    it('states the tone to the content, so it reads inverse ink on an inverse fill', () => {
        const Probe = () => <Text>{`reads:${useSurfaceTone()}`}</Text>;

        render(
            <FullScreenSheet label="Tone sheet" onRequestClose={() => undefined} tone="inverse">
                <Probe />
            </FullScreenSheet>,
        );

        expect(screen.getByText('reads:inverse')).toBeTruthy();

        cleanup();
        render(
            <FullScreenSheet label="Tone sheet" onRequestClose={() => undefined}>
                <Probe />
            </FullScreenSheet>,
        );

        expect(screen.getByText('reads:paper')).toBeTruthy();
    });

    it('paints the inverse surface when the tone is inverse', () => {
        expect(fillOf('inverse')).toBeTruthy();
        expect(fillOf('inverse')).not.toBe(fillOf('paper'));
    });
});

describe('FullScreenSheet (native) — dismissal', () => {
    it('wires the RN Modal onRequestClose (Android hardware back / web Escape) to the supplied callback', async () => {
        const user = userEvent.setup();
        const onRequestClose = vi.fn();
        render(
            <FullScreenSheet label="Pull sheet" onRequestClose={onRequestClose}>
                <Text>{'SHEET BODY'}</Text>
            </FullScreenSheet>,
        );

        // react-native-web's Modal only wires its Escape listener once its `animationType="slide"` entrance
        // animation completes (`ModalContent`'s `active` flag, driven by an `animationend` DOM event) — jsdom
        // never fires real CSS animation events, so this dispatches the same `animationend` a real browser
        // would once the transition finishes, driving the SAME real library code path Escape/the Android back
        // button use. Mirrors `PullUpdatesDialog.native.test.tsx`, which established this idiom.
        const portalRoot = document.body.lastElementChild;
        const animatedLayer = portalRoot?.firstElementChild;
        expect(animatedLayer).toBeTruthy();
        fireEvent.animationEnd(animatedLayer as Element);

        await user.keyboard('{Escape}');

        expect(onRequestClose).toHaveBeenCalledTimes(1);
    });
});

// Curated D10 (WCAG 2.3.3): a sheet that slides in moves the whole screen. It slides only when the platform has said
// reduce motion is off, the rule `@commise/ui/sheet` keeps.
describe('FullScreenSheet (native) — reduce motion', () => {
    it.each([
        { setting: 'on', answer: Promise.resolve(true), animationType: 'none' },
        { setting: 'off', answer: Promise.resolve(false), animationType: 'slide' },
        { setting: 'not answered yet', answer: new Promise<boolean>(() => undefined), animationType: 'none' },
    ])('with reduce motion $setting, the sheet enters by $animationType', async ({ answer, animationType }) => {
        vi.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockReturnValue(answer);

        render(
            <FullScreenSheet label="Data sources" onRequestClose={() => undefined}>
                <Text>{'SHEET BODY'}</Text>
            </FullScreenSheet>,
        );
        await act(async () => {
            await Promise.resolve();
        });

        expect(recorded.modal?.animationType).toBe(animationType);
    });
});

/**
 * A host that opens another window next waits for this one to go: iOS presents one window at a time, and a window asked
 * for while another leaves never appears.
 */
describe('FullScreenSheet — reporting that it has gone', () => {
    const os = Platform.OS;

    afterEach(() => {
        Platform.OS = os;
        vi.useRealTimers();
    });

    const sheet = (open: boolean, onDismissed: () => void) => (
        <FullScreenSheet open={open} onRequestClose={() => undefined} onDismissed={onDismissed}>
            <Text>Body</Text>
        </FullScreenSheet>
    );

    it('⛔ on iOS reports only once the window has gone', () => {
        Platform.OS = 'ios';
        const onDismissed = vi.fn();
        const view = render(sheet(true, onDismissed));

        view.rerender(sheet(false, onDismissed));

        expect(recorded.modal?.visible).toBe(false);
        expect(onDismissed).not.toHaveBeenCalled();

        act(() => {
            recorded.modal?.onDismiss?.();
        });

        expect(onDismissed).toHaveBeenCalledTimes(1);
    });

    it('⛔ on iOS a lost report never strands the host: it is told after the longest exit', () => {
        vi.useFakeTimers();
        Platform.OS = 'ios';
        const onDismissed = vi.fn();
        const view = render(sheet(true, onDismissed));

        view.rerender(sheet(false, onDismissed));
        act(() => {
            vi.advanceTimersByTime(SHEET_EXIT_FALLBACK_MS);
        });

        expect(onDismissed).toHaveBeenCalled();
    });

    it('⛔ on iOS one close is reported once: the wait for a lost report ends when the report comes', () => {
        vi.useFakeTimers();
        Platform.OS = 'ios';
        const onDismissed = vi.fn();
        const view = render(sheet(true, onDismissed));

        view.rerender(sheet(false, onDismissed));
        act(() => {
            recorded.modal?.onDismiss?.();
        });
        act(() => {
            vi.advanceTimersByTime(SHEET_EXIT_FALLBACK_MS);
        });

        expect(onDismissed).toHaveBeenCalledTimes(1);
    });

    // React Native drops the next report after one that arrives while the window is up (`useWindowDismissal`).
    it('⛔ on iOS a close that a late report stranded is told at once', () => {
        Platform.OS = 'ios';
        const onDismissed = vi.fn();
        const view = render(sheet(true, onDismissed));

        act(() => {
            recorded.modal?.onDismiss?.();
        });
        expect(onDismissed).not.toHaveBeenCalled();

        view.rerender(sheet(false, onDismissed));

        expect(onDismissed).toHaveBeenCalledTimes(1);
    });

    it('⛔ a sheet that has never been open reports nothing', () => {
        Platform.OS = 'android';
        const onDismissed = vi.fn();

        render(sheet(false, onDismissed));

        expect(onDismissed).not.toHaveBeenCalled();
    });

    it('on Android, which reports no dismissal, reports as it closes, and never while open', () => {
        Platform.OS = 'android';
        const onDismissed = vi.fn();
        const view = render(sheet(true, onDismissed));

        expect(onDismissed).not.toHaveBeenCalled();

        view.rerender(sheet(false, onDismissed));

        expect(onDismissed).toHaveBeenCalledTimes(1);
    });
});

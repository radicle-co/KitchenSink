/**
 * The dock and its two buttons on native.
 *
 * Mutation lens: swap the two buttons, drop a name, keep a press while disabled, or paint the wrong ground, and a row fails.
 */
import { useSurfaceTone } from '@commise/ui/surface-tone-scope';
import { reportResizeOf, resizeObserver } from '@commise/ui/testing/resize-observer';
import { createFocusRequestStore, FocusRequestProvider } from '@commise/ui/focus-request';
import { role } from '@commise/ui/colors';
import { render, resolvedStyle } from '@commise/ui/testing/tamagui';
import { Text } from '@commise/ui/text';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { AccessibilityInfo } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';

const viewport = vi.hoisted(() => ({ width: 390, height: 844 }));

// react-native-web does not implement `sendAccessibilityEvent`; the focus move is asserted as the call it makes.
vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        useWindowDimensions: () => ({ ...actual.useWindowDimensions(), ...viewport }),
        AccessibilityInfo: { ...actual.AccessibilityInfo, sendAccessibilityEvent: vi.fn() },
    };
});

import { DockHeightContext } from '../../dockHeightContext.js';
import { COOKING_FORWARD_FOCUS_ID } from '../../cookingFocusIds.js';
import { CookingDock } from '../CookingDock.native.js';
import { CookingDockActions } from '../CookingDockActions.native.js';

afterEach(() => {
    cleanup();
    Object.assign(viewport, { width: 390, height: 844 });
    vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mockClear();
});

const pair = (over: { disabled?: boolean } = {}) => {
    const quiet = {
        label: 'Back',
        accessibilityLabel: 'Back to step 1',
        icon: 'chevronLeft',
        onPress: vi.fn(),
    } as const;
    const primary = { label: 'Next step', icon: 'chevronRight', onPress: vi.fn() } as const;

    return { quiet, primary, ...over };
};

describe('CookingDockActions', () => {
    it('draws the quiet button before the primary one, each named and pressable', () => {
        const props = pair();
        render(<CookingDockActions {...props} />);
        const [back, next] = screen.getAllByRole('button');

        expect(back).toBe(screen.getByRole('button', { name: 'Back to step 1' }));
        expect(next).toBe(screen.getByRole('button', { name: 'Next step' }));
        fireEvent.click(back);
        fireEvent.click(next);
        expect(props.quiet.onPress).toHaveBeenCalledTimes(1);
        expect(props.primary.onPress).toHaveBeenCalledTimes(1);
    });

    // jsdom drops the `flex` shorthand, so each long name is read.
    it('lets the pair shrink beside the section, and gives the forward button its words', () => {
        render(<CookingDockActions {...pair()} />);
        const next = screen.getByRole('button', { name: 'Next step' });
        const back = screen.getByRole('button', { name: 'Back to step 1' });
        let box: HTMLElement = next;

        // The forward button's own box is the child of the row that holds both buttons.
        while (!(box.parentElement ?? document.body).contains(back)) {
            box = box.parentElement ?? document.body;
        }

        expect([resolvedStyle(box, 'flexGrow'), resolvedStyle(box, 'flexShrink')]).toEqual(['1', '0']);
        expect([
            resolvedStyle(box.parentElement ?? document.body, 'flexGrow'),
            resolvedStyle(box.parentElement ?? document.body, 'flexShrink'),
        ]).toEqual(['1', '1']);
    });

    it('draws the glyphs only where the pair still stands in one row', () => {
        const { container, unmount } = render(<CookingDockActions {...pair()} />);

        expect(container.querySelectorAll('[data-commise-stub="icon"]')).toHaveLength(2);
        unmount();

        Object.assign(viewport, { width: 200, height: 568 });
        const narrow = render(<CookingDockActions {...pair()} />);

        expect(narrow.container.querySelectorAll('[data-commise-stub="icon"]')).toHaveLength(0);
    });

    it('shows the short words where the full ones have no row, as its name', () => {
        Object.assign(viewport, { width: 150, height: 568 });
        render(
            <CookingDockActions
                quiet={pair().quiet}
                primary={{ label: 'Back to the recipe', shortLabel: 'Back to recipe', onPress: vi.fn() }}
            />,
        );

        expect(screen.getByRole('button', { name: 'Back to recipe' }).textContent).toBe('Back to recipe');
    });

    it('moves the screen reader to the button for the step forward when the store asks', () => {
        const store = createFocusRequestStore();
        render(
            <FocusRequestProvider store={store}>
                <CookingDockActions {...pair()} />
            </FocusRequestProvider>,
        );

        act(() => {
            store.request(COOKING_FORWARD_FOCUS_ID);
        });

        expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledTimes(1);
    });

    it('keeps the pair at least 340 wide sideways', () => {
        Object.assign(viewport, { width: 844, height: 390 });
        render(<CookingDockActions {...pair()} />);
        const [back, next] = screen.getAllByRole('button');
        let row = back.parentElement ?? document.body;

        while (!row.contains(next)) {
            row = row.parentElement ?? document.body;
        }

        expect(resolvedStyle(row, 'minWidth')).toBe('340px');
    });

    it('presses nothing while disabled', () => {
        const props = pair({ disabled: true });
        render(<CookingDockActions {...props} />);

        fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
        fireEvent.click(screen.getByRole('button', { name: 'Back to step 1' }));

        expect(props.primary.onPress).not.toHaveBeenCalled();
        expect(props.quiet.onPress).not.toHaveBeenCalled();
    });
});

describe('CookingDock', () => {
    afterEach(() => {
        resizeObserver.observed.clear();
    });

    it('reports its height to the snackbar, and 0 when it goes', async () => {
        const report = vi.fn();
        const { unmount } = render(
            <DockHeightContext.Provider value={report}>
                <CookingDock ground="paperRaised">
                    <Text>x</Text>
                </CookingDock>
            </DockHeightContext.Provider>,
        );

        act(() => {
            reportResizeOf(resizeObserver.observed);
        });
        // react-native-web measures on a later tick.
        await vi.waitFor(() => {
            expect(report).toHaveBeenCalled();
        });
        unmount();
        expect(report).toHaveBeenLastCalledWith(0);
    });

    it('states the surface it is handed to what stands on it', () => {
        const Tone = () => <Text>{useSurfaceTone()}</Text>;
        render(
            <CookingDock ground="paperRaised">
                <Tone />
            </CookingDock>,
        );

        expect(screen.getByText('paperRaised')).toBeTruthy();
    });

    it('draws its children on the ground it is handed', () => {
        render(
            <CookingDock ground="paperRaised">
                <Text>x</Text>
            </CookingDock>,
        );

        expect(resolvedStyle(screen.getByTestId('cooking-foot'), 'backgroundColor')).toBe(role.paperRaised);
        expect(screen.getByText('x')).toBeTruthy();
    });
});

describe('the dock’s edge (native)', () => {
    it('casts its shadow up through boxShadow, with a 1 pt line on top', () => {
        render(<CookingDock ground="paperRaised">x</CookingDock>);
        const dock = screen.getByTestId('cooking-foot');

        expect(resolvedStyle(dock, 'boxShadow')).toContain('-8px 26px');
        expect(resolvedStyle(dock, 'borderTopWidth')).toBe('1px');
        expect(resolvedStyle(dock, 'borderTopColor')).toBe(role.raisedEdge);
        expect([resolvedStyle(dock, 'borderTopLeftRadius'), resolvedStyle(dock, 'borderTopRightRadius')]).toEqual([
            '24px',
            '24px',
        ]);
    });
});

describe('the dock’s room (native)', () => {
    const heightsIn = (node: Element) =>
        [...node.querySelectorAll('div')].map((div) => getComputedStyle(div).minHeight);

    it('grows both buttons with the text', () => {
        Object.assign(viewport, { fontScale: 2 });
        render(<CookingDockActions {...pair()} />);

        for (const button of screen.getAllByRole('button')) {
            expect(heightsIn(button)).toContain('64px');
        }

        Object.assign(viewport, { fontScale: 1 });
    });

    it.each([
        ['a phone', 390, 844, 'column', '16px'],
        ['a phone sideways', 844, 390, 'row', '24px'],
    ])('pads and runs as the picture does on %s', (_name, width, height, direction, side) => {
        Object.assign(viewport, { width, height });
        render(<CookingDock ground="paperRaised">x</CookingDock>);
        const dock = screen.getByTestId('cooking-foot');

        expect(resolvedStyle(dock, 'flexDirection')).toBe(direction);
        expect(resolvedStyle(dock, 'paddingLeft')).toBe(side);
    });

    it('keeps the pair in the second column of a desktop dock', () => {
        Object.assign(viewport, { width: 1280, height: 800 });
        render(<CookingDockActions {...pair()} />);
        const [back, next] = screen.getAllByRole('button');
        let row = back.parentElement ?? document.body;

        while (!row.contains(next)) {
            row = row.parentElement ?? document.body;
        }

        expect([resolvedStyle(row, 'width'), resolvedStyle(row, 'marginInlineStart')]).toEqual(['512px', 'auto']);
    });
});

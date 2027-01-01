/**
 * The dock's ground and the end page's column on native (D202).
 *
 * Mutation lens: drop the second ground behind a desktop's dock, give the end page the recipe column's width, or pad the
 * end title twice, and a row fails.
 */
import { createFocusRequestStore, FocusRequestProvider } from '@commise/ui/focus-request';
import { render, resolvedStyle } from '@commise/ui/testing/tamagui';
import { Text } from '@commise/ui/text';
import { cleanup, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const viewport = vi.hoisted(() => ({ width: 1280, height: 800 }));

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return { ...actual, useWindowDimensions: () => ({ ...actual.useWindowDimensions(), ...viewport }) };
});

import { CookingDock } from '../CookingDock.native.js';
import { CookingEnd } from '../CookingEnd.native.js';
import { CookingEndReading } from '../CookingEndReading.native.js';
import { CookingReading } from '../CookingReading.native.js';

afterEach(() => {
    cleanup();
    Object.assign(viewport, { width: 1280, height: 800 });
});

const provided = (node: ReactElement) =>
    render(<FocusRequestProvider store={createFocusRequestStore()}>{node}</FocusRequestProvider>);

const groundOf = (testID: string) => resolvedStyle(screen.getByTestId(testID), 'backgroundColor');

describe('the ground behind a desktop’s dock', () => {
    it('is calm to the recipe column’s edge and the given ground beyond it', () => {
        provided(
            <CookingDock ground="paperRaised">
                <Text>Next</Text>
            </CookingDock>,
        );
        const beyond = screen.getByTestId('cooking-beyond-dock');

        expect(resolvedStyle(beyond, 'left')).toBe('704px');
        expect(groundOf('cooking-beyond-dock')).not.toBe(groundOf('cooking-behind-dock'));
    });

    it('is calm over the whole width where the dock is told so', () => {
        provided(
            <CookingDock ground="paperRaised" beyond="paperCalm">
                <Text>Done</Text>
            </CookingDock>,
        );

        expect(groundOf('cooking-beyond-dock')).toBe(groundOf('cooking-behind-dock'));
    });

    it('is one ground on a phone', () => {
        Object.assign(viewport, { width: 390, height: 844 });
        provided(
            <CookingDock ground="paperRaised">
                <Text>Next</Text>
            </CookingDock>,
        );

        expect(screen.queryByTestId('cooking-beyond-dock')).toBeNull();
    });
});

describe('the end page', () => {
    it('takes the whole width of a desktop, where a step keeps its column', () => {
        provided(
            <>
                <CookingEndReading label="Roast">
                    <Text>Done</Text>
                </CookingEndReading>
                <CookingReading label="Roast">
                    <Text>Step</Text>
                </CookingReading>
            </>,
        );

        expect(resolvedStyle(screen.getByTestId('cooking-step-column'), 'width')).toBe('704px');
        expect(resolvedStyle(screen.getByTestId('cooking-end-column'), 'width')).not.toBe('704px');
    });

    it('takes no top pad of its own', () => {
        provided(<CookingEnd title="All done" words="Enjoy it." />);
        const region = screen.getByRole('region', { name: 'All done' });

        expect(resolvedStyle(region, 'paddingBottom')).not.toBe('');
        expect(resolvedStyle(region, 'paddingTop')).toBe('0');
    });
});

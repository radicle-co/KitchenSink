/**
 * `SourceOutsideLink` (native): a link role that opens its address through the injected opener.
 */
import { fireEvent } from '@testing-library/dom';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { touchFloor } from '@commise/ui/layout';
import { rgb, rolesFor } from '@commise/ui/testing/system-color-scheme';
import { renderWithTamagui, render, resolvedColour, resolvedStyle } from '@commise/ui/testing/tamagui';

import { SourceOutsideLink } from '../SourceOutsideLink.native.js';

afterEach(cleanup);

describe('SourceOutsideLink (native)', () => {
    it('is a link with its words that opens its own address, once', () => {
        const onOpen = vi.fn();
        render(<SourceOutsideLink text="Ask us" href="https://commise.app/support?recipe=r1" onOpen={onOpen} />);

        fireEvent.click(screen.getByRole('link', { name: 'Ask us' }));

        expect(onOpen).toHaveBeenCalledExactlyOnceWith('https://commise.app/support?recipe=r1');
    });

    it('is as tall as the touch floor, and underlined so it is not told by colour alone', () => {
        render(<SourceOutsideLink text="Ask us" href="https://commise.app/support" onOpen={vi.fn()} />);

        const link = screen.getByRole('link', { name: 'Ask us' });
        const words = screen.getByText('Ask us');

        const touch = link.firstElementChild;

        if (touch === null) {
            throw new Error('the link has no touch child');
        }

        expect(Number.parseFloat(resolvedStyle(touch, 'minHeight'))).toBeGreaterThanOrEqual(touchFloor());
        expect(resolvedStyle(touch, 'justifyContent')).toBe('center');
        expect(resolvedStyle(words, 'textDecorationLine')).toContain('underline');
    });

    it.each(['light', 'dark'] as const)('paints its words in actionText in the %s scheme', (scheme) => {
        renderWithTamagui(
            <SourceOutsideLink text="Ask us" href="https://commise.app/support" onOpen={vi.fn()} />,
            scheme,
        );

        expect(resolvedColour(screen.getByText('Ask us'), 'color')).toBe(rgb(rolesFor(scheme).actionText));
    });
});

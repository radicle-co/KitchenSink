/**
 * `SourceOutsideLink` (native): a link role that opens its address through the injected opener.
 */
import { fireEvent } from '@testing-library/dom';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { render } from '@commise/ui/testing/tamagui';

import { SourceOutsideLink } from '../SourceOutsideLink.native.js';

afterEach(cleanup);

describe('SourceOutsideLink (native)', () => {
    it('is a link with its words that opens its own address, once', () => {
        const onOpen = vi.fn();
        render(<SourceOutsideLink text="Ask us" href="https://commise.app/support?recipe=r1" onOpen={onOpen} />);

        fireEvent.click(screen.getByRole('link', { name: 'Ask us' }));

        expect(onOpen).toHaveBeenCalledExactlyOnceWith('https://commise.app/support?recipe=r1');
    });
});

// @vitest-environment jsdom
/**
 * `SourceOutsideLink` (web): a link to another page, opened in a new tab without handing it this page.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { SourceOutsideLink } from '../SourceOutsideLink.js';

afterEach(cleanup);

describe('SourceOutsideLink (web)', () => {
    it('is a link with its words to its address, in a new tab that cannot reach this page', () => {
        render(<SourceOutsideLink text="Ask us" href="https://commise.app/support?recipe=r1" />);
        const link = screen.getByRole('link', { name: 'Ask us' });

        expect(link.getAttribute('href')).toBe('https://commise.app/support?recipe=r1');
        expect(link.getAttribute('target')).toBe('_blank');
        expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    });
});

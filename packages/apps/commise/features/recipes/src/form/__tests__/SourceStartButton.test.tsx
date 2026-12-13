// @vitest-environment jsdom
/**
 * `SourceStartButton` (web): the ghost button the Source row's commands use, at the start of its column.
 */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SourceStartButton } from '../SourceStartButton.js';

afterEach(cleanup);

describe('SourceStartButton (web)', () => {
    it('is a button with its label that reports a press once', async () => {
        const onPress = vi.fn();
        render(<SourceStartButton label="Change answer" onPress={onPress} />);

        await userEvent.click(screen.getByRole('button', { name: 'Change answer' }));

        expect(onPress).toHaveBeenCalledOnce();
    });
});

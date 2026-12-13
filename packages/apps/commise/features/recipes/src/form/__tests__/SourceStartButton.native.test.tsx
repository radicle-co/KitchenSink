/**
 * `SourceStartButton` (native): the ghost button the Source row's commands use.
 */
import { fireEvent } from '@testing-library/dom';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { render } from '@commise/ui/testing/tamagui';

import { SourceStartButton } from '../SourceStartButton.native.js';

afterEach(cleanup);

describe('SourceStartButton (native)', () => {
    it('is a button with its label that reports a press once', () => {
        const onPress = vi.fn();
        render(<SourceStartButton label="Change answer" onPress={onPress} />);

        fireEvent.click(screen.getByRole('button', { name: 'Change answer' }));

        expect(onPress).toHaveBeenCalledOnce();
    });
});

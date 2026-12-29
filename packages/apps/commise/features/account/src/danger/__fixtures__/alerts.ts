/**
 * @module @commise/features-account/danger/__fixtures__/alerts — what the erase dialog's tests read of a failure.
 */
import { screen } from '@testing-library/react';

import { accountDangerMessages } from '../messages.js';

/** What the alert regions say; an empty region says nothing. */
export const said = (): string[] =>
    screen
        .queryAllByRole('alert')
        .map((region) => region.textContent ?? '')
        .filter((text) => text !== '');

/** The failure line that is seen, as against the hidden region that speaks it. */
export const seenLine = (): HTMLElement | undefined =>
    screen.queryAllByText(accountDangerMessages.en.erase.error).find((node) => node.closest('[role="alert"]') === null);

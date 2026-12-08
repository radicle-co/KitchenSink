/**
 * `expectWebFooter` and `rowSlotOf` are the oracle every sheet footer suite leans on, so each must fail for the
 * footer it is meant to refuse: a control outside any `DialogActions`, a control outside the row's slots, the wrong
 * threshold or shares, and the wrong button order.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { DialogActions } from '../../dialogActions/DialogActions.js';
import { expectWebFooter, rowSlotOf } from '../dialogActionsFooter.js';

afterEach(cleanup);

const footer = () =>
    render(
        <DialogActions sideBySideFrom={440} shares="equal">
            <button type="button">Cancel</button>
            <button type="button">Save</button>
        </DialogActions>,
    );

describe('rowSlotOf', () => {
    it('returns the row child that holds the control', () => {
        footer();

        expect(rowSlotOf(screen.getByRole('button', { name: 'Save' })).contains(screen.getByText('Save'))).toBe(true);
    });

    it('throws for a control that is not inside a DialogActions', () => {
        expect(() => rowSlotOf(document.createElement('button'))).toThrow(/not inside a DialogActions/u);
    });
});

describe('expectWebFooter', () => {
    it('accepts the footer with its own threshold, shares and order', () => {
        footer();

        expect(() => {
            expectWebFooter(screen.getByRole('button', { name: 'Save' }), { sideBySideFrom: 440, shares: 'equal' }, [
                'Cancel',
                'Save',
            ]);
        }).not.toThrow();
    });

    it('refuses a different threshold', () => {
        footer();

        expect(() => {
            expectWebFooter(screen.getByRole('button', { name: 'Save' }), { sideBySideFrom: 400, shares: 'equal' }, [
                'Cancel',
                'Save',
            ]);
        }).toThrow();
    });

    it('refuses different shares', () => {
        footer();

        expect(() => {
            expectWebFooter(screen.getByRole('button', { name: 'Save' }), { sideBySideFrom: 440, shares: 'content' }, [
                'Cancel',
                'Save',
            ]);
        }).toThrow();
    });

    it('refuses the buttons in a different order', () => {
        footer();

        expect(() => {
            expectWebFooter(screen.getByRole('button', { name: 'Save' }), { sideBySideFrom: 440, shares: 'equal' }, [
                'Save',
                'Cancel',
            ]);
        }).toThrow();
    });
});

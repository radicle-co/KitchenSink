/**
 * The page's arrangement for a room (spec sections 2 and 17, D183). The expected numbers are typed here from the
 * pictures' boxes and designer2's rule, never read from the module.
 *
 * Mutation lens: drop the text size from the desktop, beside or number rule, move a breakpoint by one, or give a
 * sideways section the page's width, and a row fails.
 */
import { describe, expect, it } from 'vitest';

import { PAGE_CLASS, pageLayout } from '../pageLayout.js';
import { textWidths } from '../pageLayout.js';

const at = (width: number, height: number, scale = 1) => pageLayout({ width, height, scale });

describe('pageLayout', () => {
    it('stacks an upright phone: no aside, one coming block, the number shown', () => {
        expect(at(390, 844)).toEqual({
            sectionWidth: 358,
            dockIsOneRow: false,
            comingBeside: false,
            hasAside: false,
            showsStepNumber: true,
            comingFlowsOn: false,
        });
    });

    it('sets a phone on its side in one dock row, with the coming steps beside the step', () => {
        expect(at(844, 390)).toEqual({
            sectionWidth: 424,
            dockIsOneRow: true,
            comingBeside: true,
            hasAside: false,
            showsStepNumber: true,
            comingFlowsOn: false,
        });
        expect(at(667, 375).sectionWidth).toBe(247);
    });

    it('keeps one dock row at large text sideways, but stacks the coming steps and drops the number', () => {
        expect(at(844, 390, 2)).toMatchObject({ dockIsOneRow: true, comingBeside: false, showsStepNumber: false });
    });

    it('leaves the number out on any page no wider than 240 times the text size, as the large-text pictures show', () => {
        expect(at(390, 844, 2).showsStepNumber).toBe(false);
        expect(at(320, 568, 2).showsStepNumber).toBe(false);
        expect(at(480, 900, 2).showsStepNumber).toBe(false);
        expect(at(481, 900, 2).showsStepNumber).toBe(true);
        expect(at(320, 568).showsStepNumber).toBe(true);
    });

    it('writes the same numbers into the web classes', () => {
        expect(PAGE_CLASS.noNumber).toContain('max-[15rem]:hidden');
        expect(PAGE_CLASS.noNumber).toContain('(min-width:640px)_and_(max-height:416px)_and_(max-width:39.99rem)');

        for (const rule of [PAGE_CLASS.flows, PAGE_CLASS.phoneOnly]) {
            expect(rule).toContain('(min-width:640px)_and_(min-height:416.02px)');
            expect(rule).toContain('min-[1024px]:min-[62rem]:');
        }
    });

    it('takes the side rules from 640 wide and up to 416 high', () => {
        expect(at(640, 416)).toMatchObject({ dockIsOneRow: true, comingBeside: true });
        expect(at(639, 416).dockIsOneRow).toBe(false);
        expect(at(640, 417).dockIsOneRow).toBe(false);
    });

    it('flows the coming steps on for a tablet, in a column of at most 640', () => {
        expect(at(768, 1024)).toMatchObject({ comingFlowsOn: true, dockIsOneRow: false, sectionWidth: 640 });
        expect(at(640, 900)).toMatchObject({ comingFlowsOn: true, sectionWidth: 592 });
        expect(at(639, 900).comingFlowsOn).toBe(false);
    });

    it('adds the aside from 1024 wide, with the section 640 wide in a one-row dock', () => {
        expect(at(1280, 800)).toMatchObject({
            hasAside: true,
            dockIsOneRow: true,
            comingFlowsOn: true,
            sectionWidth: 640,
        });
        expect(at(1024, 768).hasAside).toBe(true);
        expect(at(1023, 768).hasAside).toBe(false);
    });

    it('needs 62 times the text size for the aside too, so 1280 at 200% is the tablet arrangement', () => {
        expect(at(1280, 800, 2)).toMatchObject({ hasAside: false, dockIsOneRow: false, comingFlowsOn: true });
        expect(at(1984, 1100, 2).hasAside).toBe(true);
        expect(at(1983, 1100, 2).hasAside).toBe(false);
    });
});

describe('textWidths', () => {
    const widths = (width: number, height: number, scale = 1) => textWidths({ width, height, scale });

    it('takes the number margin and the end pad off the section', () => {
        // 390 - 2 x 16 = 358, less 48 and 16.
        expect(widths(390, 844)).toMatchObject({ now: 294, coming: 294 });
    });

    it('keeps only the side pads where the number goes', () => {
        expect(widths(320, 568, 2)).toMatchObject({ now: 288 - 32 });
    });

    it('gives the coming column its own width where it stands beside the step', () => {
        expect(widths(844, 390)).toMatchObject({ now: 844 - 420 - 64, coming: 420 - 64 });
    });

    it('takes both pads, the tick and its gap off the step before', () => {
        expect(widths(1280, 800)).toMatchObject({ previous: 640 - 96 });
    });
});

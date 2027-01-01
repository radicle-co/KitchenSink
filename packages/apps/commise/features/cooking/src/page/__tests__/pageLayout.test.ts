/**
 * The page's arrangement for a room (spec sections 2 and 17, D183). The expected numbers are typed here from the
 * pictures' boxes and designer2's rule, never read from the module.
 *
 * Mutation lens: drop the text size from the desktop, beside or number rule, move a breakpoint by one, or give a
 * sideways section the page's width, and a row fails.
 */
import { describe, expect, it } from 'vitest';

import { behindDock, frameEdges, PAGE_CLASS, pageClass, pageLayout, stepSpaceAbove } from '../pageLayout.js';
import { pageEdges, textWidths } from '../pageLayout.js';

const at = (width: number, height: number, scale = 1) => pageLayout({ width, height, scale });

describe('pageLayout', () => {
    it('stacks an upright phone: no aside, one coming block, the number shown', () => {
        expect(at(390, 844)).toEqual({
            sectionWidth: 358,
            openSectionWidth: 358,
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
            openSectionWidth: 424,
            dockIsOneRow: true,
            comingBeside: true,
            hasAside: false,
            showsStepNumber: true,
            comingFlowsOn: false,
        });
        expect(at(667, 375).sectionWidth).toBe(247);
    });

    it('gives the open section the whole width of a sideways page below 832 px of normal text (spec 17)', () => {
        expect(at(831, 390).openSectionWidth).toBe(783);
        expect(at(832, 390).openSectionWidth).toBe(at(832, 390).sectionWidth);
        expect(at(1200, 390, 2).openSectionWidth).toBe(1152);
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
        expect(PAGE_CLASS.noNumber).toContain('[@media(max-width:15rem)]:hidden');
        expect(PAGE_CLASS.noNumber).toContain('(min-width:640px)_and_(max-height:416px)_and_(max-width:39.99rem)');

        for (const rule of [PAGE_CLASS.flows, PAGE_CLASS.phoneOnly]) {
            expect(rule).toContain('(min-width:640px)_and_(min-height:416.02px)');
            expect(rule).toContain('min-[1024px]:min-[62rem]:');
        }
    });

    it('gives a sideways page without the number 24 at both sides, and its tick rows no margin', () => {
        const unnumbered = '[@media(min-width:640px)_and_(max-height:416px)_and_(max-width:39.99rem)]';

        expect(pageEdges({ width: 667, height: 375, scale: 2 }).now).toEqual({ start: 24, end: 24 });
        expect(textWidths({ width: 667, height: 375, scale: 2 }).now).toBe(619);
        expect(PAGE_CLASS.now).toContain(`${unnumbered}:ps-[24px]`);
        expect(PAGE_CLASS.coming).toContain(`${unnumbered}:ps-[24px]`);
        expect(PAGE_CLASS.tickRow).toContain(`${unnumbered}:ms-0`);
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

// The widths are the approved pictures' own (mockups r7-page-final, boxes.json).
describe('textWidths', () => {
    const widths = (width: number, height: number, scale = 1) => textWidths({ width, height, scale });

    it.each([
        ['a phone', 390, 844, 1, 326],
        ['a phone with no room for the number', 320, 568, 2, 288],
        ['a tablet upright', 820, 1180, 1, 600],
        ['a desktop', 1280, 800, 1, 592],
    ] as const)('gives %s the picture’s width for the step and the coming steps', (_name, width, height, scale, px) => {
        expect(widths(width, height, scale)).toEqual({ now: px, coming: px });
    });

    it.each([
        [844, 390, 443, 271],
        [667, 375, 333, 204],
    ] as const)('splits a %i by %i sideways page into two columns', (width, height, now, coming) => {
        expect(widths(width, height)).toEqual({ now, coming });
    });

    it('keeps one column sideways where the coming steps do not stand beside', () => {
        expect(widths(844, 390, 2)).toEqual({ now: 796, coming: 796 });
    });
});

describe('pageEdges', () => {
    const edges = (width: number, height: number, scale = 1) => pageEdges({ width, height, scale });

    it.each([
        ['a phone', 390, 844, 1, { start: 48, end: 16 }, 32, undefined, 16],
        ['a phone with no room for the number', 320, 568, 2, { start: 16, end: 16 }, 0, undefined, 16],
        ['a tablet upright', 820, 1180, 1, { start: 40, end: 0 }, 40, 640, 0],
        ['a desktop', 1280, 800, 1, { start: 80, end: 32 }, 48, undefined, 32],
    ] as const)(
        'gives %s its pads and the pull of a tick row',
        (_name, width, height, scale, pads, pull, column, number) => {
            expect(edges(width, height, scale)).toEqual({ now: pads, coming: pads, pull, column, number });
        },
    );

    it.each([
        [6, 80, 48],
        [12, 85, 53],
    ])('starts the words of %i steps on a desktop at 125%% text at %i', (stepCount, start, pull) => {
        const pads = pageEdges({ width: 1280, height: 800, scale: 1.25 }, stepCount);

        expect([pads.now.start, pads.pull]).toEqual([start, pull]);
    });

    it('pads the two sideways columns apart', () => {
        expect(edges(844, 390)).toEqual({
            now: { start: 56, end: 24 },
            coming: { start: 24, end: 24 },
            pull: 32,
            number: 24,
        });
    });
});

describe('pageEdges: the column', () => {
    it('centres a tablet’s column of at most 640 with 24 at each side, and no other width has one', () => {
        expect(pageEdges({ width: 820, height: 1180, scale: 1 }).column).toBe(640);
        expect(pageEdges({ width: 660, height: 900, scale: 1 }).column).toBe(612);
        expect(pageEdges({ width: 390, height: 844, scale: 1 }).column).toBeUndefined();
        expect(pageEdges({ width: 1280, height: 800, scale: 1 }).column).toBeUndefined();
    });
});

describe('the margin of a recipe with ten steps or more', () => {
    const wordsAt = (width: number, height: number, stepCount: number, scale = 1) => {
        const { now, number } = pageEdges({ width, height, scale }, stepCount);

        return { number, start: now.start };
    };

    it.each([
        ['a phone', 390, 844, { number: 16, start: 60 }],
        ['a tablet upright', 820, 1180, { number: 0, start: 44 }],
        ['a sideways page', 844, 390, { number: 24, start: 68 }],
        ['a desktop', 1280, 800, { number: 32, start: 80 }],
    ] as const)('starts the words of %s two digits past its number', (_name, width, height, expected) => {
        expect(wordsAt(width, height, 10)).toEqual(expected);
        expect(wordsAt(width, height, 12)).toEqual(expected);
    });

    it('keeps the narrow margin up to nine steps', () => {
        expect(wordsAt(390, 844, 9)).toEqual({ number: 16, start: 48 });
    });

    it('takes the number out at 20 times the text size or less, not 15', () => {
        expect(pageLayout({ width: 390, height: 844, scale: 1.5 }, 10).showsStepNumber).toBe(false);
        expect(pageLayout({ width: 390, height: 844, scale: 1.5 }, 9).showsStepNumber).toBe(true);
        expect(wordsAt(320, 568, 10).start).toBe(16);
        expect(wordsAt(321, 568, 10).start).toBe(60);
    });

    it('writes the same numbers into the web classes', () => {
        const { now, coming, tickRow, noNumber } = pageClass(10);

        expect(now).toContain('ps-[calc(24px+2.25rem)]');
        expect(coming).toContain('ps-[calc(24px+2.25rem)]');
        expect(now).toContain('[@media(max-width:20rem)]:ps-[16px]');
        expect(noNumber).toContain('[@media(max-width:20rem)]:hidden');
        expect(tickRow).toContain('-ms-[calc(8px+2.25rem)]');
        expect(pageClass(9)).toBe(PAGE_CLASS);
    });

    it('keeps every web pad in px, so it does not grow with the text', () => {
        for (const set of [pageClass(9), pageClass(10)]) {
            for (const value of Object.values(set)) {
                expect(value).not.toMatch(/(^|:| )-?(p[xyse]|m[se]|gap|start)-[1-9]/);
            }
        }
    });
});

describe('frameEdges', () => {
    it.each([
        [
            'a phone',
            390,
            844,
            { top: 16, side: 16 },
            { top: 16, side: 16, bottom: 16, gap: 16 },
            { side: 16, above: 8, under: 12, corner: 24 },
            { start: 16, end: 16, strip: 12, bar: 8 },
        ],
        [
            'a tablet upright',
            820,
            1180,
            { top: 24, side: 90 },
            { top: 16, side: 90, bottom: 16, gap: 16 },
            { side: 90, above: 8, under: 12, corner: 24 },
            { start: 90, end: 90, strip: 12, bar: 8 },
        ],
        [
            'a narrow tablet',
            660,
            900,
            { top: 24, side: 24 },
            { top: 16, side: 24, bottom: 16, gap: 16 },
            { side: 24, above: 8, under: 12, corner: 24 },
            { start: 24, end: 24, strip: 12, bar: 8 },
        ],
        [
            'a phone sideways',
            844,
            390,
            { top: 12, side: 24 },
            { top: 24, side: 24, bottom: 12, gap: 32 },
            { side: 0, above: 0, under: 0, corner: 0 },
            { start: 24, end: 0, strip: 8, bar: 8 },
        ],
        [
            'a desktop',
            1280,
            800,
            { top: 24, side: 32 },
            { top: 24, side: 32, bottom: 24, gap: 64 },
            { side: 0, above: 0, under: 0, corner: 0 },
            { start: 32, end: 0, strip: 12, bar: 8 },
        ],
        [
            'a narrow phone sideways',
            667,
            375,
            { top: 12, side: 24 },
            { top: 24, side: 24, bottom: 12, gap: 32 },
            { side: 0, above: 0, under: 0, corner: 0 },
            { start: 24, end: 24, strip: 16, bar: 6 },
        ],
    ] as const)(
        'pads the header, the dock and the section of %s',
        (_name, width, height, header, dock, section, openSection) => {
            expect(frameEdges({ width, height, scale: 1 })).toEqual({ header, dock, section, openSection });
        },
    );

    // The top row of the open section (spec 17): a button and 16, and 8 on a narrow page, 12 sideways from 640 px.
    it.each([
        ['a phone at 200%', 320, 568, 2, 8],
        ['a phone sideways at 200%', 844, 390, 2, 16],
    ])('pads over the header of %s by its text size', (_name, width, height, scale, top) => {
        expect(frameEdges({ width, height, scale }).header.top).toBe(top);
    });

    it('pads the web header by the same two conditions', () => {
        expect(PAGE_CLASS.header).toContain('[@media(max-width:15rem)]:pt-[8px]');
        expect(PAGE_CLASS.header).toContain(
            '[@media(min-width:640px)_and_(min-width:40rem)_and_(max-height:416px)]:pt-[12px]',
        );
    });
});

describe('stepSpaceAbove', () => {
    it.each([
        [0.85, 16],
        [1, 20],
        [1.5, 28],
        [2, 36],
    ])('at a text scale of %s is %i', (scale, space) => {
        expect(stepSpaceAbove({ width: 390, height: 844, scale })).toBe(space);
    });
});

describe('the ground behind the dock', () => {
    it.each([
        ['a phone upright', 390, 844, undefined],
        ['a tablet upright', 820, 1180, undefined],
        ['a page sideways with the coming steps beside', 844, 390, 0],
        ['a desktop', 1280, 800, 704],
    ] as const)('on %s', (_name, width, height, behind) => {
        expect(behindDock({ width, height, scale: 1 })).toEqual(behind);
    });
});

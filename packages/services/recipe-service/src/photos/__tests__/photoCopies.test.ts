/**
 * The two copies of a recipe photo, on real bytes: what they show, what they hold, and which files are
 * refused.
 */
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';

import { isPhotoCopyError, isWithinDecodeLimits, makePhotoCopies } from '../photoCopies.js';
import { HIDDEN, HIDDEN_PLACE, makeDeepPng, makePhoneJpeg } from '../__fixtures__/pictureBytes.js';

const SMALL = { maxPx: 400, quality: 80 } as const;

/** The size of a copy. */
async function sizeOf(bytes: Uint8Array): Promise<[number, number]> {
    const { width, height } = await sharp(bytes).metadata();

    return [width, height];
}

/** The colour of one point, as red, green, blue. */
async function colourAt(bytes: Uint8Array, left: number, top: number): Promise<number[]> {
    const data = await sharp(bytes).extract({ left, top, width: 1, height: 1 }).raw().toBuffer();

    return [...data.subarray(0, 3)];
}

/** Why the bytes were refused. */
async function refusalOf(bytes: Uint8Array): Promise<string> {
    try {
        await makePhotoCopies(bytes, SMALL);
    } catch (error) {
        if (isPhotoCopyError(error)) {
            return error.reason;
        }

        throw error;
    }

    return 'accepted';
}

/** A one-colour picture. */
function plain(width: number, height: number) {
    return sharp({ create: { width, height, channels: 3, background: { r: 10, g: 120, b: 200 } } });
}

describe('makePhotoCopies — a photo from a phone', () => {
    it('turns it upright and holds nothing of what was hidden in it', async () => {
        const { bytes, preview } = await makePhoneJpeg();
        const marks = [...Object.values(HIDDEN).map((text) => Buffer.from(text)), HIDDEN_PLACE, preview];

        // Each mark is in the original, so its absence below says something.
        expect(marks.map((mark) => bytes.includes(mark))).toEqual(marks.map(() => true));
        const source = await sharp(bytes).metadata();
        expect(source.orientation).toBe(6);
        expect(source.icc).toBeDefined();

        const { large, small } = await makePhotoCopies(bytes, SMALL);

        for (const copy of [large, small]) {
            const held = Buffer.from(copy);
            const meta = await sharp(held).metadata();

            expect(marks.filter((mark) => held.includes(mark))).toEqual([]);
            expect([meta.format, meta.exif, meta.xmp, meta.iptc, meta.icc, meta.orientation]).toEqual([
                'jpeg',
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
            ]);
            expect([...held.subarray(-2)]).toEqual([0xff, 0xd9]);
        }

        expect(await sizeOf(large)).toEqual([1536, 2048]);
        expect(await sizeOf(small)).toEqual([300, 400]);
        // The stored top left corner is the top right one once turned.
        const [red, , blue] = await colourAt(large, 1500, 30);
        expect(red).toBeGreaterThan(180);
        expect(blue).toBeLessThan(80);
    });
});

describe('makePhotoCopies — size, see-through and moving pictures', () => {
    it('never enlarges', async () => {
        const { large, small } = await makePhotoCopies(await plain(900, 600).png().toBuffer(), SMALL);

        expect(await sizeOf(large)).toEqual([900, 600]);
        expect(await sizeOf(small)).toEqual([400, 267]);
        // A copy is a JPEG whatever the source is: these come from a PNG.
        await expect(sharp(large).metadata()).resolves.toMatchObject({ format: 'jpeg' });
        await expect(sharp(small).metadata()).resolves.toMatchObject({ format: 'jpeg' });
    });

    it('puts white behind a see-through picture, in both copies', async () => {
        const seeThrough = await sharp({
            create: { width: 500, height: 500, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
        })
            .png()
            .toBuffer();

        const { large, small } = await makePhotoCopies(seeThrough, SMALL);

        expect(await colourAt(large, 250, 250)).toEqual([255, 255, 255]);
        expect(await colourAt(small, 200, 200)).toEqual([255, 255, 255]);
    });

    it('makes one still of a moving picture, from its first frame', async () => {
        const frame = async (r: number, b: number): Promise<Buffer> =>
            sharp({ create: { width: 64, height: 64, channels: 3, background: { r, g: 0, b } } })
                .raw()
                .toBuffer();
        const moving = await sharp(Buffer.concat([await frame(255, 0), await frame(0, 255)]), {
            raw: { width: 64, height: 128, channels: 3, pageHeight: 64 },
        })
            .webp({ lossless: true })
            .toBuffer();
        await expect(sharp(moving).metadata()).resolves.toMatchObject({ pages: 2 });

        const { large, small } = await makePhotoCopies(moving, SMALL);

        for (const copy of [large, small]) {
            expect(await sizeOf(copy)).toEqual([64, 64]);
            const [red, , blue] = await colourAt(copy, 32, 32);
            expect(red).toBeGreaterThan(200);
            expect(blue).toBeLessThan(60);
        }
    });
});

describe('makePhotoCopies — files that can never be read', () => {
    const jpeg = async (): Promise<Buffer> => plain(600, 600).jpeg().toBuffer();

    it.each<[string, () => Promise<Buffer>]>([
        [
            'rubbish behind the start of a JPEG',
            () => Promise.resolve(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5])),
        ],
        ['a JPEG that is cut off', async () => (await jpeg()).subarray(0, 900)],
        ['a WebP that is cut off', async () => (await plain(600, 600).webp().toBuffer()).subarray(0, 60)],
        ['an empty file', () => Promise.resolve(Buffer.alloc(0))],
    ])('refuses %s', async (_name, make) => {
        await expect(refusalOf(await make())).resolves.toBe('unreadable');
    });

    it('refuses a picture of 65 million points', async () => {
        const huge = await sharp({
            create: { width: 8125, height: 8000, channels: 3, background: { r: 1, g: 2, b: 3 } },
            limitInputPixels: false,
        })
            .png()
            .toBuffer();

        await expect(refusalOf(huge)).resolves.toBe('tooLarge');
    });

    // Under the points limit; 511 million bytes once opened.
    it('refuses a small file that is too large once opened', async () => {
        await expect(refusalOf(await makeDeepPng(8000, 7990))).resolves.toBe('tooLarge');
    });

    // With the picture data cut off, only a check made before opening can say "too large".
    it('refuses it from its header, without opening it', async () => {
        await expect(refusalOf(await makeDeepPng(8000, 7990, { cutData: true }))).resolves.toBe('tooLarge');
    });

    it('accepts a JPEG with two extra bytes in it', async () => {
        const good = await jpeg();
        // Before the first table: the reader warns, and the picture is all there.
        const table = good.indexOf(Buffer.from([0xff, 0xdb]));
        const extra = Buffer.concat([good.subarray(0, table), Buffer.from([0, 0]), good.subarray(table)]);

        await expect(refusalOf(extra)).resolves.toBe('accepted');
    });
});

describe('isWithinDecodeLimits', () => {
    const header = (width: number, height: number, channels = 4, depth = 'uchar') => ({
        width,
        height,
        channels,
        depth,
    });

    it('takes exactly 256,000,000 opened bytes, and not one point more', () => {
        expect(isWithinDecodeLimits(header(8000, 8000))).toBe(true);
        expect(isWithinDecodeLimits(header(16_000, 4000, 4))).toBe(true);
        expect(isWithinDecodeLimits(header(32_000_001, 1, 8))).toBe(false);
        expect(isWithinDecodeLimits(header(8000, 4000, 4, 'ushort'))).toBe(true);
        expect(isWithinDecodeLimits(header(8000, 4001, 4, 'ushort'))).toBe(false);
    });

    it('takes a 50 million point phone photo', () => {
        expect(isWithinDecodeLimits(header(8160, 6144, 3))).toBe(true);
    });

    it('refuses over 64 million points, however few bytes each takes', () => {
        expect(isWithinDecodeLimits(header(64_000_001, 1, 1))).toBe(false);
    });

    it('refuses a depth it cannot size', () => {
        expect(isWithinDecodeLimits(header(10, 10, 3, 'float'))).toBe(false);
    });
});

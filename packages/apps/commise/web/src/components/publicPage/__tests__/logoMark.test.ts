// @vitest-environment node
/**
 * The header's logo is a small copy of the logo file, not a drawing (003A-DATASOURCES2): the same outline, cut to the
 * logo and scaled. Only its opacity is used, as a mask.
 */
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

const COPY = fileURLToPath(new URL('../logoMark.png', import.meta.url));
const ORIGINAL = fileURLToPath(new URL('../../../../public/images/logo.png', import.meta.url));

/** Where the logo stands in the original file, in its pixels. */
const LOGO_BOX = { left: 355, top: 70, width: 348, height: 870 };

describe('logoMark', () => {
    it('is two fifths as wide as it is high, and small enough for a first page', async () => {
        const { width, height } = await sharp(COPY).metadata();

        expect(width / height).toBeCloseTo(0.4, 5);
        expect(statSync(COPY).size).toBeLessThan(10_240);
    });

    it('has the opacity of the original, cut to the logo and scaled to the same size', async () => {
        const { width, height } = await sharp(COPY).metadata();
        const copy = await sharp(readFileSync(COPY)).extractChannel('alpha').raw().toBuffer();
        const original = await sharp(readFileSync(ORIGINAL))
            .extract(LOGO_BOX)
            .resize(width, height)
            .extractChannel('alpha')
            .raw()
            .toBuffer();
        const difference = copy.reduce((sum, value, index) => sum + Math.abs(value - (original[index] ?? 0)), 0);

        expect(difference / copy.length).toBeLessThanOrEqual(4);
    });
});

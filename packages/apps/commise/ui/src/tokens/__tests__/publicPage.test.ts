/**
 * The colours of a web page that anybody may read (003A-DATASOURCES2): its ground, the sea, and the floating header. The
 * values are the designer's. Each is one custom property with a light value, and a dark one in the dark block, so no
 * component needs `dark:`.
 */
import { describe, expect, it } from 'vitest';

import { palette } from '../colors.js';
import { publicPage, publicPageDark } from '../publicPage.js';
import { themeCss } from '../themeCss.js';

const css = themeCss();
const darkStart = css.indexOf('@media (prefers-color-scheme: dark)');

describe('publicPage', () => {
    it('has the designer’s ground, light and dark', () => {
        expect(publicPage['public-ground']).toBe(
            'linear-gradient(180deg, #D3E3F0 0, #E6EEF4 420px, #F4F3F0 1100px, #FAF6EF 1900px)',
        );
        expect(publicPageDark['public-ground']).toBe('linear-gradient(180deg, #213A50 0, #1E3447 700px)');
    });

    it('has the header’s glass fill, and a logo in the two blues of the focus line', () => {
        expect(publicPage['color-capsule-fill']).toBe('rgba(250, 253, 255, 0.54)');
        expect(publicPageDark['color-capsule-fill']).toBe('rgba(18, 32, 46, 0.4)');
        expect(publicPage['color-public-logo']).toBe(palette.steel);
        expect(publicPageDark['color-public-logo']).toBe(palette['steel-light']);
    });

    it('declares every name once in @theme and overrides each one in the dark block', () => {
        expect(Object.keys(publicPageDark)).toEqual(Object.keys(publicPage));

        for (const [name, value] of Object.entries(publicPage)) {
            const declared = css.indexOf(`--${name}: ${value};`);

            expect(declared).toBeGreaterThan(-1);
            expect(declared).toBeLessThan(darkStart);
        }

        for (const [name, value] of Object.entries(publicPageDark)) {
            expect(css.slice(darkStart)).toContain(`--${name}: ${value};`);
        }
    });
});

import { describe, expect, it } from 'vitest';

import { ALARM_TWO_COLUMN_MIN_WIDTH_PX } from '../../layout/alarmTwoColumn.js';
import { themeCss } from '../themeCss.js';

describe('the alarm-two-column variant', () => {
    it('is generated from the alarm threshold: a window held sideways and shorter than it', () => {
        const css = themeCss().replace(/\s+/gu, ' ');

        expect(css).toContain(
            `@custom-variant alarm-two-column (@media (orientation: landscape) and (height < 26rem) and (min-width: ${String(ALARM_TWO_COLUMN_MIN_WIDTH_PX)}px));`,
        );
    });

    it('also names the alarm-short variant: any orientation, its own threshold (the "Not yet?" line moves when short)', () => {
        const css = themeCss().replace(/\s+/gu, ' ');

        expect(css).toContain(
            '@custom-variant alarm-short (@media (height < 26rem) or ((height < 30rem) and (width < 40rem)));',
        );
    });
});

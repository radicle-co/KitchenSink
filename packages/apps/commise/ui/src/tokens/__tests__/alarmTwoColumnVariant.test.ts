import { describe, expect, it } from 'vitest';

import { ALARM_TWO_COLUMN_BELOW_REM } from '../../layout/alarmTwoColumn.js';
import { themeCss } from '../themeCss.js';

describe('the alarm-two-column variant', () => {
    it('is generated from the alarm threshold: a window held sideways and shorter than it', () => {
        const css = themeCss().replace(/\s+/gu, ' ');

        expect(css).toContain(
            `@custom-variant alarm-two-column (@media (orientation: landscape) and (height < ${String(ALARM_TWO_COLUMN_BELOW_REM)}rem));`,
        );
    });
});

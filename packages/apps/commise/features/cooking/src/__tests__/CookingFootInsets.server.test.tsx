/**
 * @vitest-environment node
 *
 * The cooking screen can arrive in the server HTML, where `document` is not defined: the foot insets' column and watch
 * must not read it while rendering. Mutation lens: a memo that reads the `document` global during render throws here,
 * and under the package's default jsdom it would not, which is why this case has its own file.
 */
import { PopupInsetsRegistryContext } from '@commise/ui/popup-insets';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { COOKING_FOOT_ID, CookingFootInsets } from '../CookingFootInsets.js';

describe('CookingFootInsets on the server', () => {
    it('renders without touching document', () => {
        expect(typeof document).toBe('undefined');

        const html = renderToString(
            <PopupInsetsRegistryContext value={{ register: () => () => undefined }}>
                <CookingFootInsets>
                    <div id={COOKING_FOOT_ID} />
                </CookingFootInsets>
            </PopupInsetsRegistryContext>,
        );

        // The literal, so a rename of the id fails here and not only in the code that draws it.
        expect(html).toContain('cooking-foot');
    });
});

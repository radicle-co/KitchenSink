import { resolveHomeWidgets } from '@commise/features-core';
import { createHomeContainer } from '@commise/features-core/home';
import { describe, expect, it } from 'vitest';

import { addCookingFeature, RESUME_COOKING_WIDGET_ID } from '../descriptor.js';
import { ResumeSection } from '../ResumeSection.js';

describe('the Home widget of the open dishes', () => {
    it('registers one live widget that waits on no service, above the recent recipes, and loads the section', async () => {
        const container = createHomeContainer({ features: [addCookingFeature], errorReporter: () => undefined });
        const descriptors = resolveHomeWidgets(container);

        expect(descriptors).toEqual([
            { id: RESUME_COOKING_WIDGET_ID, load: descriptors[0]?.load, defaultWeight: 1100 },
        ]);
        expect(await descriptors[0]?.load()).toMatchObject({ default: ResumeSection });
    });
});

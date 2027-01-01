/**
 * @module home/descriptor — the Home widget of the open dishes (discovery layer).
 *
 * It names no capability: the kept record is on the device, so no service has to ship first.
 */
import { registerHomeWidget, type AddFeature } from '@commise/features-core';

/** The id the "Resume cooking" placeholder had, so the live widget takes its place. */
export const RESUME_COOKING_WIDGET_ID = 'resume-cooking';

/**
 * The cooking feature's Home registration. It leads Home, above the recent recipes.
 *
 * @param container - The appShell container.
 * @sideEffect Binds the widget descriptor onto the container.
 */
export const addCookingFeature: AddFeature = (container) => {
    registerHomeWidget(container, {
        id: RESUME_COOKING_WIDGET_ID,
        load: () => import('./ResumeSection.js'),
        defaultWeight: 1100,
    });
};

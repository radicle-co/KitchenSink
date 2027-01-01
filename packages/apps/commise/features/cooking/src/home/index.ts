/**
 * @module @commise/features-cooking/home — what an app registers and hosts on Home. A package-export entry.
 */
export { addCookingFeature, RESUME_COOKING_WIDGET_ID } from './descriptor.js';
export { ResumeSection, type ResumeSectionProps } from './ResumeSection.js';
export { ResumeShownContext } from './resumeShownContext.js';
export { ResumeOfflineContext } from './resumeOfflineContext.js';
export { createButtonAway, LOW_BELOW_REM } from './createButtonAway.js';
export { useAppReturns } from './useAppReturns.js';
export { useDishOpen } from './useDishOpen.js';

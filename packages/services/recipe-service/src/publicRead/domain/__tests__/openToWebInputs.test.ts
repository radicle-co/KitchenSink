/**
 * 003A T014: leaving out any input of the open-to-web rule does not compile. `npm run typecheck` is what fails; vitest
 * does not check types.
 */
import { describe, expectTypeOf, it } from 'vitest';

import type { ContentReadings, OpenToWebInput } from '../openToWebInputs.js';
import type { openToWeb } from '../openToWebSpecification.js';

type Accepted = Parameters<typeof openToWeb>[0];
type Recipe = OpenToWebInput['recipe'];

/** For each key of `T`, whether `Holder<T without that key>` is still accepted. All must be `false`. */
type StillAccepted<T, Holder extends Record<keyof T, unknown>> = {
    [K in keyof T]-?: Holder[K] extends Accepted ? true : false;
};
type NeverTrue<T> = { [K in keyof T]-?: false };

type WithoutTopLevel = { [K in keyof OpenToWebInput]: Omit<OpenToWebInput, K> };
type WithoutRecipeField = { [K in keyof Recipe]: { recipe: Omit<Recipe, K>; readings: ContentReadings } };
type WithoutReading = { [K in keyof ContentReadings]: { recipe: Recipe; readings: Omit<ContentReadings, K> } };

describe('openToWeb takes every input', () => {
    it('refuses a call without the recipe or without the readings', () => {
        expectTypeOf<StillAccepted<OpenToWebInput, WithoutTopLevel>>().toEqualTypeOf<NeverTrue<OpenToWebInput>>();
    });

    it('refuses a recipe without any one of its fields', () => {
        expectTypeOf<StillAccepted<Recipe, WithoutRecipeField>>().toEqualTypeOf<NeverTrue<Recipe>>();
    });

    it('refuses readings without any one of them', () => {
        expectTypeOf<StillAccepted<ContentReadings, WithoutReading>>().toEqualTypeOf<NeverTrue<ContentReadings>>();
    });
});

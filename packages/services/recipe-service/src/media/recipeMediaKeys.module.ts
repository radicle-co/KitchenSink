import { Module } from '@nestjs/common';

import { RecipeMediaKeysDal } from './recipeMediaKeys.dal.js';

/** Provides the media keys that name a recipe's stored objects, to each module that addresses them. */
@Module({
    providers: [RecipeMediaKeysDal],
    exports: [RecipeMediaKeysDal],
})
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- a Nest module is its decorator; the class is empty by design.
export class RecipeMediaKeysModule {}

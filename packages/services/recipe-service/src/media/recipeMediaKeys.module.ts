import { Module } from '@nestjs/common';

import { RecipeMediaKeysDal } from './recipeMediaKeys.dal.js';

/** Provides the media keys that name a recipe's stored objects, to each module that addresses them. */
@Module({
    providers: [RecipeMediaKeysDal],
    exports: [RecipeMediaKeysDal],
})
export class RecipeMediaKeysModule {}

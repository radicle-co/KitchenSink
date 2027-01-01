/**
 * The two lookups of a public recipe's address. A locale that is no route locale and an id that is no UUID get the
 * answer of an unknown id.
 *
 * What is open is the public read's rule, {@link openToWeb}. A recipe with the erasure marker is found by its public id
 * only.
 *
 * @sideEffect Reads Postgres through {@link PublicAddressDal}.
 */
import { Inject, Injectable } from '@nestjs/common';
import { isRouteLocale } from '@kitchensink/recipe-core/locales/route-locales';
import { z } from 'zod';

import { CONTENT_READINGS } from './contentReadings.provider.js';
import { PublicAddressDal } from './dal/publicAddress.dal.js';
import type { ContentReadings } from './domain/openToWebInputs.js';
import { openToWeb } from './domain/openToWebSpecification.js';

const uuid = z.uuid();

function namesAnAddress(locale: string, id: string): boolean {
    return isRouteLocale(locale) && uuid.safeParse(id).success;
}

@Injectable()
export class PublicAddressService {
    public constructor(
        @Inject(PublicAddressDal) private readonly dal: Pick<PublicAddressDal, 'isRetired' | 'findRecipe'>,
        @Inject(CONTENT_READINGS) private readonly readings: ContentReadings,
    ) {}

    /**
     * @param locale - The locale in the path, as asked.
     * @param id - The id in the path, as asked.
     * @returns Whether it is an ended public id.
     * @sideEffect Reads Postgres.
     */
    public async isRetired(locale: string, id: string): Promise<boolean> {
        return namesAnAddress(locale, id) && this.dal.isRetired(id);
    }

    /**
     * @param locale - The locale in the path, as asked.
     * @param id - A row id or a current public id, as asked.
     * @returns The public id of the open recipe it names, or `undefined`.
     * @sideEffect Reads Postgres.
     */
    public async publicIdOf(locale: string, id: string): Promise<string | undefined> {
        if (!namesAnAddress(locale, id)) {
            return undefined;
        }

        const recipe = await this.dal.findRecipe(id);

        // Postgres matches a UUID in either letter case and answers in lower case.
        if (recipe === undefined || (recipe.authorErased && recipe.publicId !== id.toLowerCase())) {
            return undefined;
        }

        return openToWeb({ recipe, readings: this.readings }) === 'full' ? recipe.publicId : undefined;
    }
}

'use client';

/**
 * @module @commise/ui/recipe-cover — the web design-system {@link RecipeCover} (spec §1.8).
 *
 * With a photo that loads it draws the photo: lazily loaded, decoded off the main thread, cropped to cover its box
 * from the centre 40% down. Without one, or when the photo does not load, it draws a monogram: the recipe's own tint
 * (`coverTintOf`), the title's first letter in
 * Manrope 600 `ink` at 40% of the cover's height, and the cuisine as a `caption` under it on a cover 96 px tall or
 * taller, unless the caller lays a chip over the cover (`showCuisine={false}`). The cover is a SIZE container, so both rules read its own height (`cqh`, a container query), never the
 * viewport. It is decorative either way — the photo has an empty `alt` and the monogram is hidden — because the title
 * is the name of the link the cover sits in. Each aspect reserves its box, so nothing shifts as an image arrives.
 *
 * The letter's region is the whole cover, so the letter is centred in it. No measuring. Its line is trimmed to the cap band
 * (`text-box: trim-both cap alphabetic`), so it is the capital that is centred; a browser without it keeps the line box, which
 * for Manrope is 0.023 em low.
 *
 * `'use client'`: which address failed to load is local view state. On a server-made page a photo can fail before
 * React takes the element over, and its `error` event is not sent again, so the image is also asked when it mounts.
 *
 * @pattern Null Object — the monogram stands in for a missing photo, so a caller never branches on one
 * @pattern Adapter over the image element's load result
 */
import { useState, type FC } from 'react';

import type { CoverTintName } from '../tokens/covers.js';
import { coverTintOf, monogramOf } from './coverTint.js';
import type { CoverAspect, RecipeCoverProps } from './props.js';

/** The box each aspect reserves. */
const ASPECT: Readonly<Record<CoverAspect, string>> = {
    '4:3': 'aspect-[4/3] w-full',
    '1:1': 'aspect-square',
    band: 'h-24 w-full',
};

/**
 * Each tint's ground as a LITERAL class, so Tailwind generates all six; each reads `var(--color-cover-*)`, which the
 * dark block overrides (D15).
 */
const COVER_CLASS: Readonly<Record<CoverTintName, string>> = {
    steel: 'bg-cover-steel',
    cream: 'bg-cover-cream',
    sky: 'bg-cover-sky',
    peach: 'bg-cover-peach',
    success: 'bg-cover-success',
    warning: 'bg-cover-warning',
};

/** The web design-system recipe cover. */
export const RecipeCover: FC<RecipeCoverProps> = ({
    recipeId,
    title,
    cuisine,
    photoUrl,
    aspect,
    showCuisine = true,
}) => {
    // The address that failed, and not a yes or no: another address is tried again.
    const [failedUrl, setFailedUrl] = useState<string>();
    const shownUrl = photoUrl === failedUrl ? undefined : photoUrl;

    return (
        <div
            className={`relative flex flex-col overflow-hidden [container-name:cover] [container-type:size] ${ASPECT[aspect]} ${
                shownUrl === undefined ? COVER_CLASS[coverTintOf(recipeId)] : ''
            }`}
        >
            {shownUrl === undefined ? (
                // The region: the whole cover, with the letter centred in it.
                <div aria-hidden="true" className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1">
                    <span className="font-display font-bold leading-none text-ink text-[40cqh] [text-box:trim-both_cap_alphabetic]">
                        {monogramOf(title)}
                    </span>
                    {cuisine === undefined || !showCuisine ? null : (
                        <span className="hidden text-caption text-ink [@container_cover_(height>=6rem)]:block">
                            {cuisine}
                        </span>
                    )}
                </div>
            ) : (
                <img
                    src={shownUrl}
                    onError={() => {
                        setFailedUrl(shownUrl);
                    }}
                    // A ref, because the browser keeps the load's result outside React. A lazy photo that has not
                    // started is not `complete`.
                    ref={(image) => {
                        if (image?.complete === true && image.naturalWidth === 0) {
                            setFailedUrl(shownUrl);
                        }
                    }}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="absolute inset-0 size-full object-cover object-[center_40%]"
                />
            )}
        </div>
    );
};

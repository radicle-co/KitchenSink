/**
 * @module @commise/features-recipes — the native recipe hero's no-photo band (ADR-0080): the ONE no-photo gradient the cards
 * use (sky to cream, leaning 170 degrees; designer ruling C2), 96 pt tall, alone: no disc and no letter on it (designer,
 * 2026-11-02). Feature-local and TEMPORARY: `RecipeCover` on fix/im-recipescard draws the same gradient at `aspect="band"`, and
 * this file goes when that lands, the hero then rendering `<RecipeCover aspect="band" />`.
 */
import { nativeTokens } from '@commise/ui/native';
import { GradientSurface } from '@commise/ui/surface';
import type { FC } from 'react';
import { styled, YStack } from 'tamagui';

/** The shared cover wash, laid over the whole band. */
const Wash = styled(GradientSurface, { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 });

const Box = styled(YStack, {
    name: 'HeroBand',
    width: '100%',
    height: nativeTokens.mediaHeight.heroPlaceholder,
    borderRadius: '$lg',
    overflow: 'hidden',
});

/**
 * The no-photo band: render (props to JSX), and decorative, because the title below names the recipe.
 *
 * @componentKind render
 */
export const HeroBand: FC = () => (
    <Box aria-hidden>
        <Wash gradient="cover" />
    </Box>
);

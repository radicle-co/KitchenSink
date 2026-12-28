/**
 * @module publicPage/PublicSea — the still sea of a public web page: three waves, drawn once, with no motion and nothing
 * for a screen reader. Its two places are two components; `globals.css` sets where each stands.
 */
import { useId, type FC } from 'react';

/** One wave: its height on the drawing, its crest, its half length, how far left it starts, and its token. */
const WAVES = [
    { top: 190, crest: 6, length: 70, shift: 0, token: 'back' },
    { top: 226, crest: 14, length: 130, shift: 60, token: 'middle' },
    { top: 280, crest: 24, length: 220, shift: 30, token: 'front' },
] as const;

/** A wave that runs past both edges of the drawing and closes below it. */
const wavePath = ({ top, crest, length, shift }: (typeof WAVES)[number]): string => {
    const nextCrest = `t${String(length)} 0`;

    return (
        `M${String(-shift)} ${String(top)}q${String(length / 2)} ${String(-crest)} ${String(length)} 0` +
        `${nextCrest.repeat(Math.floor(1700 / length))}V${String(top + 420)}H${String(-shift)}Z`
    );
};

/**
 * The drawing, anchored at its lower right.
 *
 * @returns The waves.
 * @componentKind render
 */
const Waves: FC = () => {
    const id = useId();

    return (
        <svg viewBox="0 0 700 400" preserveAspectRatio="xMaxYMax slice" className="block size-full">
            <defs>
                {WAVES.map(({ token }) => (
                    <linearGradient key={token} id={`${id}${token}`} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" stopColor={`var(--color-sea-${token})`} stopOpacity="0.82" />
                        <stop offset="0.4" stopColor={`var(--color-sea-${token})`} />
                    </linearGradient>
                ))}
            </defs>
            {WAVES.map((wave) => (
                <path key={wave.token} fill={`url(#${id}${wave.token})`} d={wavePath(wave)} />
            ))}
        </svg>
    );
};

/**
 * The sea behind the first card of a list.
 *
 * @returns The sea.
 * @componentKind render
 */
export const PublicSeaBehindList: FC = () => (
    <div aria-hidden="true" data-public-sea="list">
        <Waves />
    </div>
);

/**
 * The sea that ends a page with no list, below the words.
 *
 * @returns The sea.
 * @componentKind render
 */
export const PublicSeaAtFoot: FC = () => (
    <div aria-hidden="true" data-public-sea="foot">
        <Waves />
    </div>
);

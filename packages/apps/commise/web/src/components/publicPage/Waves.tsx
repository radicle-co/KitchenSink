/**
 * @module publicPage/Waves — the still sea's drawing: three waves, with no motion.
 */
import { useId, type FC } from 'react';

/** One wave: its height on the drawing, its crest, its half length, how far left it starts, and its colour. */
const WAVES = [
    { top: 190, crest: 6, length: 70, shift: 0, colour: 'var(--color-sea-back)' },
    { top: 226, crest: 14, length: 130, shift: 60, colour: 'var(--color-sea-middle)' },
    { top: 280, crest: 24, length: 220, shift: 30, colour: 'var(--color-sea-front)' },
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
export const Waves: FC = () => {
    const id = useId();

    return (
        <svg viewBox="0 0 700 400" preserveAspectRatio="xMaxYMax slice" className="block size-full">
            <defs>
                {WAVES.map(({ colour, top }) => (
                    <linearGradient key={colour} id={`${id}${String(top)}`} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" stopColor={colour} stopOpacity="0.82" />
                        <stop offset="0.4" stopColor={colour} />
                    </linearGradient>
                ))}
            </defs>
            {WAVES.map((wave) => (
                <path key={wave.colour} fill={`url(#${id}${String(wave.top)})`} d={wavePath(wave)} />
            ))}
        </svg>
    );
};

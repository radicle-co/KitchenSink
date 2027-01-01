/**
 * @module cookingLayout — the widths and heights of the cooking surface, written once with the complete Tailwind class
 * each one drives. Tailwind builds only class text it can find, so a class is written whole here next to its number. A
 * test pins that each class contains its number.
 */

/**
 * The widest the Undo snackbar's bar draws over the step column when two panes show: 27.5rem, 440 px at the default
 * text size, in rem so it grows with the cook's text. Its source is the `.colStep .snack` rule (`max-width: 440px`) on
 * the owned board CookingModeDockRowWeb.
 */
export const SNACKBAR_COLUMN = { maxRem: 27.5 } as const;

/** The narrower centred column of the notice screens (load error, no steps, gone), with its complete web class. */
export const NOTICE_COLUMN = { maxPx: 480, webClassName: 'max-w-[480px]' } as const;

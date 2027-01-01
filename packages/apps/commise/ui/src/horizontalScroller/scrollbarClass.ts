/**
 * The scrollbar of a sideways scroller, the part that needs no script: thin, clear at rest, coloured under a fine
 * pointer. With no script it keeps the browser's own colour.
 */
export const SIDEWAYS_SCROLLBAR_CLASS =
    'overflow-x-auto [scrollbar-width:thin] ' +
    '[@media(scripting:enabled)]:[scrollbar-color:transparent_transparent] ' +
    '[@media(hover:hover)_and_(pointer:fine)]:hover:[scrollbar-color:var(--color-line-control)_transparent]';

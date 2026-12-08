'use client';

/**
 * @module @commise/features-recipes/editor — one editor section (build spec §7.1, §7.10): a region named by its H2, the
 * heading row with the section's own controls at its end, then the body.
 *
 * The H2's id is the section's id (`sections.ts`), which is what the section index links to, the hash names and the
 * page's `ScrollHost` jumps to; it carries `tabIndex={-1}` so a jump can move focus to it. A jump lands it 16 px under
 * the sticky chrome (build spec §7.2): the document's `scroll-padding-top` is the chrome (`useEditorScrollPadding`,
 * §7.10) and `scrollIntoView` adds this heading's `scroll-margin-top` to it, so the margin is the 16 px alone.
 *
 * It tells the leaves inside whether it is the section the cook is in (`sectionPresence.ts`).
 *
 * @pattern Provider — tells the leaves inside whether it is the section the cook is in, through
 *     `SectionPresenceContext`
 */
import type { FC } from 'react';

import type { EditorSectionProps } from './frameProps.js';
import { SectionPresenceContext } from './sectionPresence.js';

/**
 * One section of the web editor.
 *
 * @componentKind orchestration
 */
export const EditorSection: FC<EditorSectionProps> = ({ id, title, action, current, children }) => (
    <section aria-labelledby={id} className="flex flex-col gap-4">
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h2 id={id} tabIndex={-1} className="scroll-mt-4 text-section-title text-ink focus:outline-none">
                {title}
            </h2>
            {action}
        </div>
        <SectionPresenceContext value={current}>{children}</SectionPresenceContext>
    </section>
);

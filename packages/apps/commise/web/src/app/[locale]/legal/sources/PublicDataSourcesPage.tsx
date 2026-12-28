'use client';

/**
 * The frame of the public Data sources page (003A-DATASOURCES2): the title and the two sentences, then the read's state.
 */
import { dataSourcesMessages } from '@commise/features-recipes';
import { useMessages } from '@commise/i18n/react';
import { LargeTitleHeader } from '@commise/ui/large-title-header';
import { useId, type FC, type ReactNode } from 'react';

/** Props for {@link PublicDataSourcesPage}. */
export interface PublicDataSourcesPageProps {
    /** The read's state. */
    readonly children: ReactNode;
    /** Advances when a retry takes the failure off the page: the heading then takes focus. */
    readonly headingFocusSignal: number;
}

/**
 * @param props - The read's state and when the heading takes focus.
 * @returns The page's `main`.
 * @componentKind render
 */
export const PublicDataSourcesPage: FC<PublicDataSourcesPageProps> = ({ children, headingFocusSignal }) => {
    const messages = useMessages(dataSourcesMessages);
    const headingId = useId();

    return (
        <main className="mx-auto flex w-full max-w-reading flex-col gap-4 px-4 pb-12">
            <LargeTitleHeader headingId={headingId} title={messages.title} focusSignal={headingFocusSignal} />
            <div className="flex flex-col gap-2">
                <p className="text-body text-ink">{messages.intro}</p>
                <p className="text-body text-ink-muted">{messages.closeMatchNote}</p>
            </div>
            {children}
        </main>
    );
};

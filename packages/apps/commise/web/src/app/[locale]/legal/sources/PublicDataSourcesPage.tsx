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
 * The public page's title and two sentences, then the read's state.
 *
 * @param props - The read's state and when the heading takes focus.
 * @returns The page's `main`.
 * @componentKind render
 */
export const PublicDataSourcesPage: FC<PublicDataSourcesPageProps> = ({ children, headingFocusSignal }) => {
    const messages = useMessages(dataSourcesMessages);
    const headingId = useId();

    return (
        <main className="overflow-x-clip">
            <div
                className={
                    'mx-auto flex w-full max-w-reading flex-col gap-8 px-[20px] pt-4 pb-14 ' +
                    'min-[40rem]:max-w-none min-[40rem]:gap-12 min-[40rem]:px-10 min-[40rem]:pt-9 min-[40rem]:pb-16 ' +
                    'min-[62.5rem]:grid min-[62.5rem]:max-w-[1200px] min-[62.5rem]:grid-cols-[380px_1fr] ' +
                    'min-[62.5rem]:items-start min-[62.5rem]:gap-x-12 min-[62.5rem]:pt-11 min-[62.5rem]:pb-18'
                }
            >
                <div className="flex flex-col gap-3 min-[62.5rem]:sticky min-[62.5rem]:top-28">
                    <LargeTitleHeader headingId={headingId} title={messages.title} focusSignal={headingFocusSignal} />
                    <div className="flex flex-col gap-2">
                        <p className="text-body text-ink">{messages.intro}</p>
                        <p className="text-body text-ink-muted">{messages.closeMatchNote}</p>
                    </div>
                </div>
                {children}
            </div>
        </main>
    );
};

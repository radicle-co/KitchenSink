'use client';

/**
 * @module dataSources/DataSourcesOffline — what the Data sources page says while the read waits for a connection, web.
 */
import { offlineNoticeMessages } from '@commise/features-core/offline';
import { useMessages } from '@commise/i18n/react';
import { OfflineReadSlot } from '@commise/ui/offline-notice';
import type { FC } from 'react';

/**
 * The offline slot with its words.
 *
 * @returns The slot, with no Try again.
 * @componentKind render
 */
export const DataSourcesOffline: FC = () => {
    const { readOffline } = useMessages(offlineNoticeMessages);

    return <OfflineReadSlot message={readOffline} />;
};

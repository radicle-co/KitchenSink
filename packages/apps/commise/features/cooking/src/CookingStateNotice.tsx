'use client';

/**
 * @module CookingStateNotice — the web cooking notices: the load error, no steps and recipe gone, drawn as the end page
 * draws its words (D203), and said as an alert. The ways out stand in the dock (R33).
 *
 * @pattern Decorator — the alert role around the end page's words
 */
import type { FC } from 'react';

import { CookingEnd } from './page/CookingEnd.js';
import type { CookingStateNoticeProps } from './page/dockProps.js';

/**
 * The web cooking notice.
 *
 * @componentKind orchestration
 */
export const CookingStateNotice: FC<CookingStateNoticeProps> = ({ title, body }) => (
    <div role="alert">
        <CookingEnd title={title} {...(body === undefined ? {} : { words: body })} />
    </div>
);

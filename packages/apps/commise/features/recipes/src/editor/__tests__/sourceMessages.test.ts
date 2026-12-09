/**
 * The Source row's own words (ADR-0100), pinned as the designer's text: an empty or reworded key must fail here, because
 * the surface tests find each control by the key itself and so cannot tell (qse #488 round 2, finding 5).
 */
import { describe, expect, it } from 'vitest';

import { editorMessages } from '../messages.js';

const source = editorMessages.en.source;

describe('editorMessages.en.source — the row sheet’s words', () => {
    it('names the change and the Ask us links as the designer wrote them', () => {
        expect({
            changeAnswer: source.changeAnswer,
            changeOwn: source.changeOwn,
            askChangeWeb: source.askChangeWeb,
            askChangeNative: source.askChangeNative,
            askOtherWeb: source.askOtherWeb,
            askOtherNative: source.askOtherNative,
            ownLinkLeftOut: source.ownLinkLeftOut,
        }).toEqual({
            changeAnswer: 'Change where it’s from',
            changeOwn: 'Change where it’s from',
            askChangeWeb: 'Ask us to change it (opens in a new tab)',
            askChangeNative: 'Ask us to change it, opens in your browser',
            askOtherWeb: 'From somewhere else? Ask us to change it (opens in a new tab)',
            askOtherNative: 'From somewhere else? Ask us to change it, opens in your browser',
            ownLinkLeftOut:
                'Left out the link, because this recipe says you wrote it. If it came from that page, use the link under Source to ask us.',
        });
    });
});

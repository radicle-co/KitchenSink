/**
 * @module CheckBoxGlyph.card — the design-system card of CheckBoxGlyph: unchecked, checked and disabled, each beside a
 * list line, on both platforms.
 */
import { defineCard } from '../../../../src/cards/defineCard.js';

const LINES = [
    { checked: false, text: '2 cups arborio rice' },
    { checked: true, text: '1 yellow onion, diced' },
    { checked: false, text: 'Fresh thyme' },
    { checked: true, disabled: true, text: '2 tbsp butter' },
] as const;

export default defineCard({
    group: 'Selection',
    height: 280,
    platforms: 'both',
    uses: ['CheckBoxGlyph'],
    render: ({ CheckBoxGlyph }) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxWidth: 320 }}>
            {LINES.map(({ text, ...state }) => (
                <div
                    key={text}
                    style={{
                        display: 'flex',
                        gap: 12,
                        alignItems: 'center',
                        background: 'var(--paper)',
                        padding: 12,
                        borderRadius: 12,
                    }}
                >
                    <CheckBoxGlyph {...state} />
                    <span style={{ textDecoration: state.checked ? 'line-through' : 'none' }}>{text}</span>
                </div>
            ))}
        </div>
    ),
});

/**
 * @module CardStrip.card — the design-system card of the CardStrip: three cards and the closing tile in a phone-wide page,
 * on both platforms. One name takes two lines, so the equal height of a row shows.
 */
import { defineCard } from '../../../../src/cards/defineCard.js';

const noop = (): void => undefined;

const DISHES = ['Weeknight ragu', 'Slow-roasted shoulder of lamb with spring greens', 'Birria tacos'];

/** The phone's page with its 16 px gutters, which the strip reaches over. */
const PAGE = { width: 390, padding: '0 16px', boxSizing: 'border-box' } as const;

/** A sample card: it grows to the row's height, and its button stands at its foot. */
const CARD = {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    gap: 12,
    padding: 12,
    borderRadius: 20,
    background: 'var(--paper)',
    border: '1px solid var(--line-control)',
} as const;

const NAME = { flexGrow: 1, margin: 0, font: '600 18px/24px Manrope,system-ui', color: 'var(--ink)' } as const;

export default defineCard({
    group: 'Layout',
    height: 300,
    staging: { phoneViewport: true },
    platforms: 'both',
    uses: ['CardStrip', 'CardStripItem', 'CardStripWide', 'Button'],
    render: ({ CardStrip, CardStripItem, CardStripWide, Button }) => (
        <div className="@container/main" style={PAGE}>
            <CardStrip label="Pick up where you left off">
                {DISHES.map((dish) => (
                    <CardStripItem key={dish}>
                        <div style={CARD}>
                            <p style={NAME}>{dish}</p>
                            <Button variant="secondary" width="fill" onPress={noop}>
                                Continue cooking
                            </Button>
                        </div>
                    </CardStripItem>
                ))}
                <CardStripWide>
                    <Button variant="ghost" onPress={noop}>
                        Show all 8
                    </Button>
                </CardStripWide>
            </CardStrip>
        </div>
    ),
});

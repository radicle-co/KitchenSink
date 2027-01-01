/**
 * @module CardStrip.card — the design-system card of the CardStrip: three cards and the closing tile in a 320 px page, on
 * both platforms. A strip holds the controls of its cards, so each sample card has a button.
 */
import { defineCard } from '../../../../src/cards/defineCard.js';

const noop = (): void => undefined;

const DISHES = ['Weeknight ragu', 'Green curry', 'Birria tacos'];

/** A 320 px page with its 16 px gutters, which the strip reaches over. */
const PAGE = { width: 320, padding: '0 16px', boxSizing: 'border-box' } as const;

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
                        <Button variant="secondary" onPress={noop}>
                            {dish}
                        </Button>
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

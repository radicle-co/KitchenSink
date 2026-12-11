/**
 * @module RunningTimerRow.card — the design-system card of the cooking timer rows (Running, Paused and Done): a
 * running, a paused and a finished
 * timer, each with a summary in the body, on both platforms.
 */
import { defineCard } from '../../../../src/cards/defineCard.js';

const noop = (): void => undefined;

export default defineCard({
    group: 'Feedback',
    height: 330,
    platforms: 'both',
    uses: ['RunningTimerRow', 'PausedTimerRow', 'DoneTimerRow', 'CookingTimerSummary'],
    render: ({ RunningTimerRow, PausedTimerRow, DoneTimerRow, CookingTimerSummary }, { stack }) => (
        <div className={stack}>
            <RunningTimerRow
                pause={{ label: 'Pause Roast timer', onPress: noop, focusId: 'Pause Roast timer' }}
                cancel={{ label: 'Cancel Roast timer', onPress: noop, focusId: 'Cancel Roast timer' }}
            >
                {
                    <CookingTimerSummary
                        figure="4:30"
                        meta="Roast, step 4"
                        accessibilityLabel="Roast, 4 minutes 30 seconds left"
                    />
                }
            </RunningTimerRow>
            <PausedTimerRow
                resume={{ label: 'Resume Roast timer', onPress: noop, focusId: 'Resume Roast timer' }}
                cancel={{ label: 'Cancel Roast timer', onPress: noop, focusId: 'Cancel Roast timer' }}
            >
                {
                    <CookingTimerSummary
                        figure="1:09:50"
                        status="Paused"
                        meta="Stock, step 2"
                        accessibilityLabel="Stock, paused, 1 hour 9 minutes 50 seconds left"
                    />
                }
            </PausedTimerRow>
            <DoneTimerRow stop={{ label: 'Stop Rice timer', onPress: noop, focusId: 'Stop Rice timer' }}>
                {
                    <CookingTimerSummary
                        figure="0:00"
                        status="Done"
                        meta="Rice, step 3"
                        accessibilityLabel="Rice timer is done"
                    />
                }
            </DoneTimerRow>
        </div>
    ),
});

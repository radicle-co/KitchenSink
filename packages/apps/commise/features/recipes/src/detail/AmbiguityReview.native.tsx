/**
 * The U13 AMBIGUITY REVIEW surface (native) — the web `AmbiguityReview.tsx`'s sibling, per the cross-platform mandate.
 * Same shared pure models, same pick controller (`useAmbiguityPick`), same row hook (`useAmbiguityReviewRow`), same
 * owner gate; only the markup differs: a source's chips sit under header text naming it (P10), and a taken pick moves
 * the screen-reader cursor rather than keyboard focus.
 *
 * ORCHESTRATION: the exported component selects the owner's review or the banner alone, by `viewerIsOwner`.
 *
 * @pattern Command — each pick is one rebind (`useAmbiguityPick`), serialised across rows because every pick edits the
 *     same recipe version
 */
import { useMessages } from '@commise/i18n/react';
import { tint } from '@commise/ui';
import { LiveRegion } from '@commise/ui/live-region';
import { nativeTokens } from '@commise/ui/native';
import { useScreenReaderFocusOnSignal } from '@commise/ui/screen-reader-focus';
import { useTheme, type Theme } from '@commise/ui/theme';
import { useState, type FC, type JSX } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAmbiguityPick, type AmbiguityPickController } from '../hooks/useAmbiguityPick.js';
import { spokenAmountsLabel } from '../format/cookAmount.js';
import { recipeMessages } from '../messages.js';
import {
    ambiguityReviewLines,
    ambiguousNotice,
    clonePrivateFoodsBannerText,
    type AmbiguityReviewLine,
} from './model.js';
import type { AmbiguityReviewProps } from './AmbiguityReview.js';
import { useAmbiguityReviewRow } from './useAmbiguityReviewRow.js';

/** The clone notice: its own sentence, because a private food is not ambiguity and has no pick here. */
const ClonePrivateFoodsBanner: FC<{ readonly text: string }> = ({ text }): JSX.Element | null => {
    const { detail } = useMessages(recipeMessages);
    // One-time: dismissal is local and final for this view.
    const [dismissed, setDismissed] = useState(false);
    const paint = paintOf(useTheme());

    if (dismissed) {
        return null;
    }

    return (
        <View style={[styles.banner, paint.banner]}>
            <Text style={[styles.bannerText, paint.ink]}>{text}</Text>
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={detail.clonePrivateFoodsDismiss}
                onPress={() => setDismissed(true)}
                style={[styles.candidate, paint.chip]}
            >
                <Text style={[styles.candidateLabel, paint.chipLabel]}>{detail.clonePrivateFoodsDismiss}</Text>
            </Pressable>
        </View>
    );
};

/** One review row: one ambiguous line, its fresh shortlist (`useAmbiguityReviewRow`), and its pick's failure. */
const AmbiguityReviewRow: FC<{ readonly review: AmbiguityReviewLine; readonly picker: AmbiguityPickController }> = ({
    review,
    picker,
}): JSX.Element => {
    const { detail, amountWords } = useMessages(recipeMessages);
    const row = useAmbiguityReviewRow(review, picker);
    const paint = paintOf(useTheme());

    return (
        // Named by the line's summary, its header (`AmbiguityReviewRowModel.summary`; `nativeContainerNames.md` N1).
        <View style={[styles.row, paint.card]}>
            <Text
                accessibilityRole="header"
                accessibilityLabel={spokenAmountsLabel(row.summary, amountWords)}
                style={[styles.rowPhrase, paint.ink]}
            >
                {row.summary}
            </Text>

            {row.groups.map((group) => (
                <View key={group.key}>
                    {group.label !== undefined && (
                        <Text accessibilityRole="header" style={[styles.muted, paint.muted]}>
                            {group.label}
                        </Text>
                    )}
                    <View style={styles.candidates}>
                        {group.candidates.map((candidate) => (
                            <Pressable
                                key={candidate.key}
                                accessibilityRole="button"
                                accessibilityLabel={candidate.accessibleName ?? candidate.name}
                                disabled={picker.picking}
                                onPress={() => row.onPick(candidate.pick)}
                                style={[styles.candidate, paint.chip, picker.picking && styles.disabled]}
                            >
                                <Text style={[styles.candidateLabel, paint.chipLabel]}>{candidate.name}</Text>
                            </Pressable>
                        ))}
                    </View>
                </View>
            ))}

            {/* Shown, not live: the busy chips say it to the screen reader (V3-9). */}
            {row.adding !== undefined && <Text style={[styles.muted, paint.muted]}>{row.adding}</Text>}

            {/* Mounted while empty, so each change of the sentence is spoken (`LiveRegion`, WCAG 4.1.3); after the
                chips, so a sentence that empties at the end moves none of them (P12). */}
            <LiveRegion politeness="polite" typeRole="meta" tone="inkMuted">
                {row.status}
            </LiveRegion>
            {row.refreshed && <Text style={[styles.muted, paint.muted]}>{detail.ambiguousReviewRefreshed}</Text>}

            {/* ⛔ Row-scoped: a refused pick disturbs THIS row alone. Said again at each press the limit refuses (R8). */}
            <LiveRegion politeness="assertive" occurrence={picker.limitRefusals} style={[styles.error, paint.danger]}>
                {row.alert}
            </LiveRegion>

            {row.offersRetry && (
                <View style={styles.failedRow}>
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={row.retryLabel}
                        onPress={row.onRetry}
                        style={[styles.candidate, paint.chip]}
                    >
                        <Text style={[styles.candidateLabel, paint.chipLabel]}>{detail.ambiguousReviewRetry}</Text>
                    </Pressable>
                </View>
            )}
        </View>
    );
};

/** The owner's review: the entry, a row per ambiguous line, the pick command, and the banner when there is one. */
const OwnerAmbiguityReview: FC<Pick<AmbiguityReviewProps, 'recipe'>> = ({ recipe }): JSX.Element | null => {
    const { detail } = useMessages(recipeMessages);
    const picker = useAmbiguityPick(recipe);
    const paint = paintOf(useTheme());
    const [open, setOpen] = useState(false);
    const lines = ambiguityReviewLines(recipe.ingredients);
    // Every taken pick sends the reading cursor to the saved sentence: React Native cannot tell whether the cursor was
    // on the row that went, so it does not wait for the row as the web leaf does (`reviewRowsGone`).
    const savedRef = useScreenReaderFocusOnSignal<Text>(picker.saves);
    const notice = ambiguousNotice(recipe.ingredients, detail);
    const banner = clonePrivateFoodsBannerText(recipe.clonePrivateFoodLineCount, detail);
    // A pick in flight or taken keeps the review, so its sentence, and the cursor it takes, outlive the last row.
    const reviewing = notice !== undefined || picker.picking || picker.takenAt !== undefined;

    if (!reviewing && banner === undefined) {
        return null;
    }

    return (
        <View style={styles.section}>
            {banner !== undefined && <ClonePrivateFoodsBanner text={banner} />}

            {notice !== undefined && (
                <>
                    <Pressable
                        accessibilityRole="button"
                        // The count sentence then the badge, as drawn (WCAG 1.3.1, 2.5.3); written out because React
                        // Native on Android does not reliably compute a Pressable's name from its children.
                        accessibilityLabel={`${notice} ${detail.ambiguousReviewToggle}`}
                        accessibilityState={{ expanded: open }}
                        aria-expanded={open}
                        onPress={() => setOpen((value) => !value)}
                        style={[styles.entry, paint.card]}
                    >
                        <Text style={[styles.entryText, paint.ink]}>{notice}</Text>
                        <View style={[styles.entryBadge, paint.chip]}>
                            <Text style={[styles.entryBadgeLabel, paint.chipLabel]}>
                                {detail.ambiguousReviewToggle}
                            </Text>
                        </View>
                    </Pressable>

                    {open &&
                        lines.map((review) => (
                            <AmbiguityReviewRow key={review.position} review={review} picker={picker} />
                        ))}
                </>
            )}

            {/* The reading cursor is sent here each time a pick is taken, which reads it; a live region as well would
                say it twice. */}
            {picker.takenAt !== undefined && (
                <Text ref={savedRef} style={[styles.saved, paint.chipLabel]}>
                    {detail.ambiguousReviewSaved}
                </Text>
            )}
        </View>
    );
};

/**
 * The ambiguity review and the clone banner for the recipe's owner; the clone banner alone for anyone else.
 *
 * @componentKind orchestration
 */
export function AmbiguityReview({ recipe, viewerIsOwner }: AmbiguityReviewProps): JSX.Element | null {
    const { detail } = useMessages(recipeMessages);

    if (viewerIsOwner) {
        return <OwnerAmbiguityReview recipe={recipe} />;
    }

    const banner = clonePrivateFoodsBannerText(recipe.clonePrivateFoodLineCount, detail);

    return banner === undefined ? null : (
        <View style={styles.section}>
            <ClonePrivateFoodsBanner text={banner} />
        </View>
    );
}

/**
 * The review's paint in a theme (D15), the web leaf's roles: a card is `paper` inside a `lineDivider` edge
 * (`darkTheme.md` §4), a chip is `actionText` on the `action` 10% tint (the web leaf's `bg-action/10`), the clone banner
 * the caution fill under `ink`. Pure.
 *
 * @param theme - The current theme.
 * @returns The colour half of each style.
 */
function paintOf({ colors }: Theme) {
    return {
        banner: { backgroundColor: colors.attentionTint },
        card: { backgroundColor: colors.paper, borderColor: colors.lineDivider },
        chip: { backgroundColor: tint(colors.action, 0.1) },
        chipLabel: { color: colors.actionText },
        ink: { color: colors.ink },
        muted: { color: colors.inkMuted },
        danger: { color: colors.dangerText },
    };
}

/** The native target floor the spec sets (2.5.8: 48 × 48 dp), as `@commise/ui`'s own controls take it. */
const TARGET_DP = 48;

const styles = StyleSheet.create({
    section: { gap: 10 },
    banner: { borderRadius: nativeTokens.radius.lg, flexDirection: 'row', gap: 10, padding: 12 },
    bannerText: { ...nativeTokens.type.meta, flex: 1 },
    entry: {
        alignItems: 'center',
        borderRadius: nativeTokens.radius.lg,
        borderWidth: 1,
        flexDirection: 'row',
        gap: 8,
        padding: 12,
    },
    entryText: { ...nativeTokens.type.caption, flex: 1 },
    entryBadge: { borderRadius: nativeTokens.radius.full, paddingHorizontal: 10, paddingVertical: 4 },
    entryBadgeLabel: { ...nativeTokens.type.label },
    row: { borderRadius: nativeTokens.radius.lg, borderWidth: 1, gap: 8, padding: 10 },
    rowPhrase: { ...nativeTokens.type.label },
    candidates: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    candidate: {
        borderRadius: nativeTokens.radius.full,
        justifyContent: 'center',
        minHeight: TARGET_DP,
        paddingHorizontal: nativeTokens.spacing[3],
    },
    candidateLabel: { ...nativeTokens.type.meta },
    disabled: { opacity: 0.6 },
    failedRow: { alignItems: 'center', flexDirection: 'row', gap: 8 },
    muted: { ...nativeTokens.type.meta },
    saved: { ...nativeTokens.type.meta },
    error: { ...nativeTokens.type.meta },
});

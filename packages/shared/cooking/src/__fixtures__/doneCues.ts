/**
 * The hand-labelled corpus for the doneness-cue reader (plan 0016, U1).
 *
 * Labelled as a cook reads the line, before any reader existed and never by running one. Every row is one step line
 * with exactly ONE time in it, so the reader is handed that line's own reading. `cue` is the text a cook points at as
 * the sign of done-ness, or `undefined` when the line must show today's alarm body.
 *
 * Labelling rules (the border list of the plan, R1-4, and the precision-first rule D6):
 * - The cue is the sign itself, from its subject when the sign has one ("the juices run clear", "a skewer comes out
 *   clean", "it reaches 74 °C"), or the adjective phrase alone ("golden brown", "golden and crisp"). A qualifier such
 *   as "on top" is not part of the cue.
 * - The cue must come after the time, in the clause the time starts, joined by "until" or "till". A cue before the
 *   time, in a later action, behind a negation or a condition, or in a process phrase is not a cue.
 * - "until reduced by half", "until cool enough to handle" and "until the rice is cooked" are not cues. "Bake for 25
 *   minutes and until golden" is one, and its cue is "golden".
 * - The whole line must be English. One word outside the allow-list means today's body, however good the cue.
 *
 * `read` names the cue a cook would read in a line the rule leaves out on purpose, so the report can say how much
 * recall each precision rule costs. Those rows have no `cue`.
 *
 * Second labeller (designer, 2026-12-12): read nine process rows as cues. Five are `cue` rows since the P71 cue words
 * (the dough is elastic, stiff peaks form, thickened, firm, soft peaks form). Four are `lost` rows with `read`, because
 * the path leaves them out on purpose: "until stiff", "until elastic", "until peaks form" and "until the water is
 * absorbed" are checks a cook makes. The other process rows stay `none`: "combined", "just combined", "smooth" and
 * "thick" are mixing end points any stir reaches, and "needed", "ready to serve" and "ready to bake" are timing. The
 * designer also read "Bake for 25 minutes, at 200 °C, until golden." as a cue: a `lost` row.
 *
 * Changing a label or a group after the reader's first commit is a TEST-CHANGE and needs qse's record.
 */

/** Why a row is in the corpus. */
export type CueGroup =
    | 'cue'
    | 'process'
    | 'border'
    | 'beforeSpan'
    | 'leftOfTime'
    | 'otherClause'
    | 'conditional'
    | 'timeOrStorage'
    | 'perRepeat'
    | 'preUntil'
    | 'afterUntil'
    | 'unlistedCue'
    | 'codeSwitch'
    | 'nonEnglish'
    | 'unknownWord';

/** One labelled step line. */
export interface CueRow {
    readonly line: string;
    /** The cue text the full path must return, or `undefined` for today's body. */
    readonly cue: string | undefined;
    readonly group: CueGroup;
    /** The cue a cook would read in a line the rule leaves out on purpose. Set only when `cue` is `undefined`. */
    readonly read?: string;
    /** One of the named must-hit rows: each must return its label, whatever the ratchet says. */
    readonly mustHit?: true;
    /** The word that is missing from the allow-list is an ingredient of the recipe (`unknownWord` rows). */
    readonly ingredientWord?: true;
}

const cue = (line: string, label: string, mustHit = false): CueRow => ({
    line,
    cue: label,
    group: 'cue',
    ...(mustHit ? { mustHit: true as const } : {}),
});

const none = (group: CueGroup, line: string): CueRow => ({ line, cue: undefined, group });

const lost = (group: CueGroup, line: string, read: string, ingredientWord = false): CueRow => ({
    line,
    cue: undefined,
    group,
    read,
    ...(ingredientWord ? { ingredientWord: true as const } : {}),
});

export const DONE_CUE_ROWS: readonly CueRow[] = [
    // ── Cues the reader must find ────────────────────────────────────────────────────────────────────────────
    cue('Roast for 40 minutes, until the juices run clear.', 'the juices run clear', true),
    cue('Bake for 25 minutes until golden.', 'golden', true),
    cue('Cook each side for 3 minutes until golden.', 'golden'),
    cue('Heat the oil for 5 minutes until the oil reaches 180 °C.', 'the oil reaches 180 °C'),
    cue('Heat the oil for 5 minutes until the oil reads 180 °C.', 'the oil reads 180 °C'),
    cue('Bake for 25 minutes or until golden brown.', 'golden brown', true),
    cue(
        'Bake for 30 minutes, or until a toothpick inserted into the center comes out clean.',
        'a toothpick inserted into the center comes out clean',
        true,
    ),
    cue('Heat the oil for 5 minutes, until it reaches 180 °C.', 'it reaches 180 °C', true),
    cue('Fry the onions for 8 minutes until browned.', 'browned', true),
    cue('Simmer the potatoes for 15 minutes until tender.', 'tender', true),
    cue('Bake the custard for 35 minutes until set.', 'set', true),
    cue('Cook the fish for 4 minutes until opaque.', 'opaque', true),
    cue('Toast the nuts for 5 minutes, until golden and crisp.', 'golden and crisp', true),
    cue('Chill the jelly for 4 hours until set.', 'set', true),
    cue('Bake for 20 minutes, or until golden or until a skewer comes out clean.', 'golden'),
    cue('Bake for 25 minutes and until golden.', 'golden'),
    cue('Bake for 45 minutes at 180 °C until golden brown.', 'golden brown'),
    cue('Bake for 45 minutes in a 180 °C oven until the top is golden.', 'golden'),
    cue('Boil the beans for 10 minutes till tender.', 'tender'),
    cue('Roast the vegetables for 30 minutes until lightly browned and tender.', 'lightly browned and tender'),
    cue('Bake for 20 to 25 minutes, until golden.', 'golden'),
    cue('Saute the mushrooms for ten minutes until soft.', 'soft'),
    cue('Cook the onions for twenty minutes until deeply golden.', 'deeply golden'),
    cue('Bake the bread for 35 minutes until the crust is golden brown on top.', 'golden brown'),
    cue('Bake for 12 minutes until the edges are set.', 'set'),
    cue('Simmer for 40 minutes, until the meat is tender.', 'tender'),
    cue('Roast for 2 hours until the thermometer reads 63 °C.', 'the thermometer reads 63 °C'),
    cue('Roast the chicken for 1 hour 15 minutes until it reaches 74 °C.', 'it reaches 74 °C'),
    cue(
        'Grill the steaks for 6 minutes until the internal temperature reaches 54 °C.',
        'the internal temperature reaches 54 °C',
    ),
    cue('Pan-fry the fillets for 4 minutes until crisp.', 'crisp'),
    cue('Roast the potatoes for 45 minutes until crispy and golden.', 'crispy and golden'),
    cue(
        'Bake the cake for 50 minutes until a knife inserted in the middle comes out clean.',
        'a knife inserted in the middle comes out clean',
    ),
    cue('Bake for 25 minutes until fragrant.', 'fragrant'),
    cue('Cook the onion for 10 minutes until translucent.', 'translucent'),
    cue('Simmer for 1½ hours until the beans are tender.', 'tender'),
    cue('Roast for 90 minutes, until golden brown all over.', 'golden brown'),
    cue('Cook for 8 minutes until browned on both sides.', 'browned'),
    cue('Bake for 20 minutes until the top is golden and the edges are crisp.', 'golden'),
    cue('Bake for 35 minutes until risen or until golden.', 'golden'),
    cue(
        'Roast the beef for 1 hour until the thermometer reads 57 °C in the thickest part.',
        'the thermometer reads 57 °C',
    ),
    cue('Bake the pie for 50 minutes at 350 degrees until the juices run clear.', 'the juices run clear'),
    cue('Fry the sausages for 12 minutes until brown.', 'brown'),
    cue('Bake the tart for 40 minutes until the filling is set in the center.', 'set'),
    cue('Toast the bread for 3 minutes, until golden underneath.', 'golden'),
    cue('Bake the muffins for 18 minutes until evenly golden.', 'evenly golden'),
    cue('Cook the pancakes for 3 minutes, till golden.', 'golden'),
    cue('Bake for 30 minutes until the cake tester comes out clean.', 'the cake tester comes out clean'),
    cue('Roast the pork for 2 hours until it reads 71 °C.', 'it reads 71 °C'),
    cue('Bake for 25 min until golden.', 'golden'),
    cue('Simmer for 1 hour, until the chicken is tender.', 'tender'),

    // ── Process and timing phrases: not a sign of done-ness ──────────────────────────────────────────────────
    none('process', 'Simmer for 10 minutes until combined.'),
    none('process', 'Stir for 2 minutes until smooth.'),
    none('process', 'Whisk for 3 minutes until thick.'),
    none('process', 'Mix for 5 minutes until just combined.'),
    none('process', 'Soak the beans for 30 minutes until needed.'),
    none('process', 'Chill for 2 hours until ready to serve.'),
    cue('Knead for 10 minutes until the dough is elastic.', 'the dough is elastic'),
    cue('Beat for 4 minutes until stiff peaks form.', 'stiff peaks form'),
    cue('Simmer for 20 minutes until thickened.', 'thickened'),
    cue('Freeze for 3 hours until firm.', 'firm'),
    none('process', 'Rest the dough for 20 minutes until you are ready to bake.'),
    lost('process', 'Beat for 4 minutes until stiff.', 'stiff'),
    lost('process', 'Knead for 10 minutes until elastic.', 'elastic'),
    lost('process', 'Whip for 3 minutes until peaks form.', 'peaks form'),
    lost('process', 'Cook the rice for 12 minutes until the water is absorbed.', 'the water is absorbed'),
    cue('Cook for 5 minutes until soft peaks form.', 'soft peaks form'),

    // ── The border list (plan R1-4) ──────────────────────────────────────────────────────────────────────────
    lost('border', 'Simmer for 15 minutes until reduced by half.', 'reduced by half'),
    none('border', 'Rest for 10 minutes until cool enough to handle.'),
    none('border', 'Cook the rice for 12 minutes until the rice is cooked.'),

    // ── A cue before the time (AE7): modern phrasing, left out on purpose ────────────────────────────────────
    lost('beforeSpan', 'Bake until golden, about 25 minutes.', 'golden'),
    lost('beforeSpan', 'Cook until tender, 10 to 12 minutes.', 'tender'),
    lost('beforeSpan', 'Roast until the juices run clear, about 40 minutes.', 'the juices run clear'),
    lost('beforeSpan', 'Fry until crisp, 5 minutes.', 'crisp'),
    lost('beforeSpan', 'Bake until a toothpick comes out clean, 30 to 35 minutes.', 'a toothpick comes out clean'),
    lost('beforeSpan', 'Saute the onions until soft, about 8 minutes.', 'soft'),
    lost('beforeSpan', 'Bake until set, about 20 minutes.', 'set'),
    lost('beforeSpan', 'Cook the fish until opaque, 4 minutes.', 'opaque'),
    lost('beforeSpan', 'Roast until it reaches 74 °C, about 1 hour.', 'it reaches 74 °C'),
    lost('beforeSpan', 'Toast the nuts until golden and fragrant, about 6 minutes.', 'golden and fragrant'),
    lost('beforeSpan', 'Bake until golden brown, 35 minutes.', 'golden brown'),
    lost('beforeSpan', 'Simmer until the beans are tender, roughly 90 minutes.', 'tender'),

    // ── A cue in a later part of the same line, with no "until" ──────────────────────────────────────────────
    lost('otherClause', 'Roast for 40 minutes; the juices run clear when it is done.', 'the juices run clear'),
    lost('otherClause', 'Bake for 25 minutes; it should be golden.', 'golden'),
    lost('otherClause', 'Cook for 10 minutes (the onions should be golden).', 'golden'),
    lost('otherClause', 'Bake for 20 minutes, the top should be set.', 'set'),
    lost('otherClause', 'Boil for 8 minutes: the pasta should be tender.', 'tender'),
    lost('otherClause', 'Roast for 1 hour; look for the juices running clear.', 'the juices running clear'),
    none('otherClause', 'Bake for 25 minutes at 200 °C.'),
    none('otherClause', 'Bake for 40 minutes in a 180 °C oven.'),

    // ── Negated or conditional lines ─────────────────────────────────────────────────────────────────────────
    none('conditional', 'Bake for 25 minutes; if not golden, bake a little more.'),
    none('conditional', 'Cook for 2 minutes, not until browned.'),
    none('conditional', 'Bake for 15 minutes; it will not look set yet.'),
    lost('conditional', "Don't stir for 5 minutes until the sides are golden.", 'golden'),
    lost('conditional', 'Bake for 25 minutes until golden, but do not let it brown further.', 'golden'),
    lost(
        'conditional',
        'Roast for 40 minutes, until the juices run clear, but never overcook it.',
        'the juices run clear',
    ),
    lost('conditional', 'Cook for 10 minutes until golden, if your oven runs hot.', 'golden'),
    lost('conditional', 'Simmer for 10 minutes until tender, then season if needed.', 'tender'),
    lost('conditional', 'Bake for 20 minutes until set, and do not open the oven.', 'set'),

    // ── Time and storage phrases ─────────────────────────────────────────────────────────────────────────────
    none('timeOrStorage', 'Keep for 3 hours until needed.'),
    none('timeOrStorage', 'Chill the dough for 2 hours, until needed or overnight.'),
    none('timeOrStorage', 'Rest for 10 minutes until ready to serve.'),
    none('timeOrStorage', 'Store for 2 hours until the guests arrive.'),

    // ── A repeat: the first ring comes after side one ────────────────────────────────────────────────────────
    lost('perRepeat', 'Fry for 3 minutes per side, until golden.', 'golden'),
    lost('perRepeat', 'Grill for 4 minutes each side until browned.', 'browned'),
    lost('perRepeat', 'Bake for 12 minutes per batch until golden.', 'golden'),

    // ── A second action sits between the time and the "until" (RT2, RT9) ─────────────────────────────────────
    none('preUntil', 'Bake for 25 minutes, then grill until golden.'),
    none('preUntil', 'Boil the pasta for 10 minutes; meanwhile fry the bacon until crisp.'),
    none('preUntil', 'Simmer for 20 minutes, take off the heat and leave until set.'),
    none('preUntil', 'Roast for 1 hour, then cover and roast until it reads 74 °C.'),
    none('preUntil', 'Bake for 25 minutes: then broil until golden.'),
    none('preUntil', 'Bake for 25 minutes while the sauce simmers until golden.'),
    none('preUntil', 'Bake for 25 minutes before grilling until golden.'),
    none('preUntil', 'Bake for 25 minutes after browning until golden.'),
    none('preUntil', 'Bake for 25 minutes and grill until golden.'),
    lost('preUntil', 'Bake for 25 minutes, at 200 °C, until golden.', 'golden'),

    // ── A cook reads this timer's cue and a precision rule leaves it out: counted, not hidden (R4-9, R4-10, RT12) ──
    lost('leftOfTime', 'Grill, turning once, for 8 minutes until golden.', 'golden'),
    lost('leftOfTime', 'Bake, uncovered, for the last 10 minutes, until golden.', 'golden'),
    lost('leftOfTime', 'Bake, covered, for 20 minutes, until golden.', 'golden'),
    lost('leftOfTime', 'Make sure that it bakes for 20 minutes until golden.', 'golden'),
    lost('leftOfTime', 'Cover the pot as it simmers for 20 minutes until thickened.', 'thickened'),
    lost('leftOfTime', 'Turning once, cook for 8 minutes until golden.', 'golden'),
    lost('leftOfTime', 'Bake, covered, for 25 minutes at 200 °C, until golden.', 'golden'),
    lost('leftOfTime', 'Heat until it sizzles, then fry for 2 minutes until golden.', 'golden'),
    lost('leftOfTime', 'Bake once it browns; cook for 20 minutes until golden.', 'golden'),
    lost('leftOfTime', 'Bake once it browns: cook for 20 minutes until golden.', 'golden'),
    lost('leftOfTime', 'Bake, once it browns, for 20 minutes until golden.', 'golden'),
    lost('leftOfTime', 'Bake once it browns, then; cook for 20 minutes until golden.', 'golden'),
    lost('leftOfTime', 'When the oven is hot, then, fry for 2 minutes, until golden.', 'golden'),
    lost('leftOfTime', 'Turn the fish after it has cooked, covered, for 4 minutes until golden.', 'golden'),
    lost('leftOfTime', 'Turn the fish after it has cooked; covered for 4 minutes until golden.', 'golden'),
    lost('leftOfTime', 'Turn the fish after it has cooked: covered for 4 minutes until golden.', 'golden'),
    lost('leftOfTime', 'Bake after brushing with egg for 20 minutes until golden.', 'golden'),
    lost('leftOfTime', 'And then bake 25 minutes until golden.', 'golden'),
    lost('leftOfTime', 'Bake for the next 10 minutes until golden.', 'golden'),
    lost('preUntil', 'Bake for 25 minutes at 180 until golden.', 'golden'),
    lost('afterUntil', 'Bake for 20 minutes until the top of the pie is golden.', 'the top of the pie is golden'),
    lost(
        'afterUntil',
        'Heat the oil for 5 minutes, until the oil in the pan reaches 180 °C.',
        'the oil in the pan reaches 180 °C',
    ),

    // ── The stretch after "until" ends before a cue (RT9) ────────────────────────────────────────────────────
    lost('afterUntil', 'Bake the case for 15 minutes until dry, pour in the custard and bake until set.', 'dry'),
    lost(
        'afterUntil',
        'Roast for 1 hour until the skin blisters, baste and roast until it reads 74 °C.',
        'the skin blisters',
    ),
    lost('afterUntil', 'Simmer for 20 minutes until thick, tip into a dish and chill until firm.', 'thick'),
    lost('afterUntil', 'Cook for 15 minutes until bubbling, golden and crisp on top.', 'bubbling, golden and crisp'),
    none('afterUntil', 'Bake for 20 minutes until risen; golden is the goal.'),
    none('afterUntil', 'Bake for 20 minutes until risen: it should be golden.'),
    none('afterUntil', 'Bake for 20 minutes until risen then the top turns golden.'),
    lost('afterUntil', 'Bake for 20 minutes until risen and golden.', 'risen and golden'),
    lost('afterUntil', 'Bake for 20 minutes until risen or golden.', 'risen or golden'),
    none('afterUntil', 'Bake for 20 minutes until risen while the top turns golden.'),
    none('afterUntil', 'Bake for 20 minutes until risen before the top turns golden.'),
    none('afterUntil', 'Bake for 20 minutes until risen after the edges turn golden.'),
    none('afterUntil', 'Bake for 20 minutes until risen meanwhile the top turns golden.'),
    none('afterUntil', 'Bake for 20 minutes until risen (the top turns golden).'),
    none('afterUntil', 'Bake for 20 minutes until risen – the top turns golden.'),

    // ── A cue word that names no sign, or sits in a longer phrase ────────────────────────────────────────────
    lost('unlistedCue', 'Simmer for 10 minutes until the brown sugar dissolves.', 'the brown sugar dissolves'),
    lost('unlistedCue', 'Cook for 8 minutes until the tender greens wilt.', 'the tender greens wilt'),
    cue('Cook the pasta for 9 minutes until al dente.', 'al dente'),
    none('unlistedCue', 'Fry for 5 minutes until the oil is hot.'),
    cue('Bake for 15 minutes until puffed and golden.', 'puffed and golden'),

    // ── English cue words inside a line that is not English (RT4, RT7) ───────────────────────────────────────
    none('codeSwitch', 'Faire dorer 10 minutes until golden.'),
    none('codeSwitch', 'Hornear 40 min, until golden.'),
    none('codeSwitch', 'Bake for 25 minutes until golden (dorar bien).'),
    none('codeSwitch', 'Faire cuire 10 minutes until golden and crisp.'),
    none('codeSwitch', 'Bhuno for 10 minute until golden ho jaye.'),
    none('codeSwitch', 'Sofreír for 5 minutes until golden, sin quemar.'),
    none('codeSwitch', 'Bhuno for 10 minute until masala chhod de oil.'),
    none('codeSwitch', 'Cuire 20 minutes au four until tender.'),
    none('codeSwitch', 'Backen Sie 25 min until golden brown.'),

    // ── Lines in other languages ─────────────────────────────────────────────────────────────────────────────
    none('nonEnglish', "Cuire 40 minutes, jusqu'à ce que le jus soit clair."),
    none('nonEnglish', 'Backen Sie 25 min, bis goldbraun.'),
    none('nonEnglish', 'Hornear 30 min hasta que esté dorado.'),
    none('nonEnglish', 'Cuocere 20 min fino a doratura.'),
    none('nonEnglish', 'Asse 40 min até dourar.'),
    none('nonEnglish', 'Bak 25 min tot goudbruin.'),
    none('nonEnglish', 'Paista 20 min kunnes kullanruskea.'),
    none('nonEnglish', 'Piecz 30 min do zrumienienia.'),
    none('nonEnglish', 'Faire revenir 5 min jusqu’à ce que doré.'),
    none('nonEnglish', 'Coce durante 45 min hasta que esté tierno.'),
    none('nonEnglish', 'Kochen Sie 10 min bis zart.'),
    none('nonEnglish', 'Варить 10 min до готовности.'),
    none('nonEnglish', '焼く 20 min きつね色になるまで。'),

    // ── English lines with one word the allow-list does not hold: today's body, the cost is reported ─────────
    lost('unknownWord', 'Simmer the quinoa for 15 minutes until tender.', 'tender', true),
    lost('unknownWord', 'Bake the halloumi for 20 minutes until golden.', 'golden', true),
    lost('unknownWord', 'Fry the paneer for 6 minutes until golden.', 'golden', true),
    lost(
        'unknownWord',
        'Roast the harissa chicken for 40 minutes until the juices run clear.',
        'the juices run clear',
        true,
    ),
    lost('unknownWord', 'Cook the dal for 25 minutes until tender.', 'tender', true),
    lost('unknownWord', 'Bake for 25 minutes until dorado.', 'dorado'),
    lost('unknownWord', 'Roast for 40 minutes until the jus runs clear.', 'the jus runs clear'),
];

/** The rows with a label: the ones the reader is measured against for recall. */
export const DONE_CUE_POSITIVES: readonly CueRow[] = DONE_CUE_ROWS.filter((row) => row.cue !== undefined);

/** Every row where a cook reads a cue: a labelled cue, or a cue a precision rule leaves out. */
export const DONE_CUE_READABLE: readonly CueRow[] = DONE_CUE_ROWS.filter(
    (row) => row.cue !== undefined || row.read !== undefined,
);

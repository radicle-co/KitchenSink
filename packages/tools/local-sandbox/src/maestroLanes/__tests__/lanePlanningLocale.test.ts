/** `--locale` option parsing (LOCALEDOOR T3): the refusals before any lane starts, and the one flow en-DE may run. */
import { describe, expect, it } from 'vitest';

import { flowsAllowedUnder, parseLaneArgs } from '../lanePlanning.js';

const ANDROID = ['--platform', 'android'];
const NUMBER_FLOW = flowsAllowedUnder('en-DE')?.[0] ?? 'missing';

describe('the en-DE flow is named the way `--flows` names flows', () => {
    it('is a flow id (`recipes/decimalInput`), never a file name: an id with `.yaml` is unknown and would expand to the whole suite', () => {
        expect(flowsAllowedUnder('en-DE')).toEqual(['recipes/decimalInput']);
    });
});

describe('--locale (AE1, AE6)', () => {
    it('reads the three locales, and leaves it absent when the run does not ask', () => {
        expect(parseLaneArgs(ANDROID, {}).locale).toBeUndefined();
        expect(parseLaneArgs([...ANDROID, '--locale', 'default'], {}).locale).toBe('default');
        expect(parseLaneArgs([...ANDROID, '--locale', 'en-GB'], {}).locale).toBe('en-GB');
        expect(parseLaneArgs([...ANDROID, '--locale', 'en-DE', '--flows', NUMBER_FLOW], {}).locale).toBe('en-DE');
    });

    it.each(['fr-FR', '', 'en-US', 'en_GB', 'EN-GB'])('refuses the locale %j and names the allowed values', (raw) => {
        expect(() => parseLaneArgs([...ANDROID, '--locale', raw], {})).toThrow(/--locale .* default\|en-GB\|en-DE/u);
    });

    it('refuses a text size and a locale together, naming the one-setting rule', () => {
        expect(() => parseLaneArgs([...ANDROID, '--text-size', 'largest', '--locale', 'en-GB'], {})).toThrow(
            /--text-size and --locale .* one device setting/u,
        );
    });
});

describe('--locale en-DE runs only the number flow, so versions.yaml can never run under it', () => {
    it('names exactly one allowed flow, and it is not versions.yaml', () => {
        expect(flowsAllowedUnder('en-DE')).toHaveLength(1);
        expect(NUMBER_FLOW).not.toContain('versions');
        expect(flowsAllowedUnder('en-GB')).toBeUndefined();
        expect(flowsAllowedUnder('default')).toBeUndefined();
    });

    it.each([
        ['no flows named (the selector would pick)', []],
        ['another flow', ['--flows', 'recipes/versions.yaml']],
        ['the number flow beside another', ['--flows', NUMBER_FLOW, 'recipes/versions.yaml']],
        ['a one-off flow', ['--one-off', 'flows/x.yaml']],
    ])('refuses en-DE with %s', (_name, extra) => {
        expect(() => parseLaneArgs([...ANDROID, '--locale', 'en-DE', ...extra], {})).toThrow(/en-DE .* only/u);
    });

    it('refuses en-DE under FULL_SUITE=1 even with the number flow named, so only that clause refuses it', () => {
        expect(() =>
            parseLaneArgs([...ANDROID, '--locale', 'en-DE', '--flows', NUMBER_FLOW], { FULL_SUITE: '1' }),
        ).toThrow(/en-DE .* only/u);
        expect(parseLaneArgs([...ANDROID, '--locale', 'en-DE', '--flows', NUMBER_FLOW], {}).selection).toEqual([
            NUMBER_FLOW,
        ]);
    });

    it('lets en-GB and the default run any selection', () => {
        expect(parseLaneArgs([...ANDROID, '--locale', 'en-GB', '--flows', 'recipes/versions.yaml'], {}).locale).toBe(
            'en-GB',
        );
        expect(parseLaneArgs([...ANDROID, '--locale', 'default'], { FULL_SUITE: '1' }).selection).toBe('all');
    });
});

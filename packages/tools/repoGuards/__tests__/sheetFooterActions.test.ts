/**
 * Sheet and dialog footers go through `DialogActions` (board C2). The predicate is proven shape by shape, then run over
 * the real tree: the files that still hand-roll a button row must be exactly the baselined ones, each with its reason,
 * and the migrated files must still be read and still hold a `DialogActions`.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { appSourceModules } from './appSources.js';
import { baselineHistory, over, raisedAgainst, stale, type FileCounts } from './ratchetBaseline.js';
import { repoRoot } from './serviceSources.js';
import { OVERLAY_MODULES, sheetFooterRows } from './sheetFooterActions.js';

const FEATURE = 'packages/apps/commise/features/recipes/src/thing/Thing.tsx';

const lines = (...parts: readonly string[]): string => parts.join('\n');

const SHEET = `import { Sheet } from '@commise/ui/sheet';\n`;
const BUTTON = `import { Button } from '@commise/ui/button';\n`;
const RN = (names: string): string => `import { ${names} } from 'react-native';\n`;
const RADIX = `import * as Dialog from '@radix-ui/react-dialog';\n`;
const wrap = (body: string, head = `${SHEET}${BUTTON}`): string => `${head}const A = () => (${body});`;

describe('sheetFooterActions: shapes that are a hand-built button row', () => {
    it.each([
        ['two Buttons in a flex row', wrap(`<div className="flex"><Button>a</Button><Button>b</Button></div>`)],
        ['three Buttons', wrap(`<div><Button>a</Button><Button>b</Button><Button>c</Button></div>`)],
        ['a second Button in a conditional', wrap(`<div><Button>a</Button>{cond && <Button>b</Button>}</div>`)],
        [
            'each Button in its own div',
            wrap(`<div><div className="hidden nav:block"><Button>a</Button></div><div><Button>b</Button></div></div>`),
        ],
        [
            'a file that imports DialogActions but hand-rolls a row beside it',
            wrap(
                `<><DialogActions sideBySideFrom={400}><Button>a</Button><Button>b</Button></DialogActions><div><Button>c</Button><Button>d</Button></div></>`,
                `${SHEET}${BUTTON}import { DialogActions } from '@commise/ui/dialog-actions';\n`,
            ),
        ],
        [
            'a renamed Button import',
            wrap(`<div><B>a</B><B>b</B></div>`, `${SHEET}import { Button as B } from '@commise/ui/button';\n`),
        ],
        [
            'two Buttons each in a View',
            wrap(
                `<View><View><Button>a</Button></View><View><Button>b</Button></View></View>`,
                `${SHEET}${BUTTON}${RN('View')}`,
            ),
        ],
        [
            'two Buttons each in an XStack',
            wrap(
                `<XStack><XStack><Button>a</Button></XStack><XStack><Button>b</Button></XStack></XStack>`,
                `${SHEET}${BUTTON}import { XStack } from 'tamagui';\n`,
            ),
        ],
        [
            'two Buttons each in a renamed YStack',
            wrap(
                `<Col><Col><Button>a</Button></Col><Col><Button>b</Button></Col></Col>`,
                `${SHEET}${BUTTON}import { YStack as Col } from 'tamagui';\n`,
            ),
        ],
        ['a JSX comment between two Buttons', wrap(`<div><Button>a</Button>{/* the gap */}<Button>b</Button></div>`)],
        [
            'a Button beside a raw button that wears buttonSurfaceClass',
            wrap(
                `<div><Button>a</Button><button className={buttonSurfaceClass('secondary')}>b</button></div>`,
                `${SHEET}${BUTTON}import { buttonSurfaceClass } from '@commise/ui/button';\n`,
            ),
        ],
        [
            'a Radix Dialog.Close beside a Button',
            wrap(`<div><Dialog.Close>a</Dialog.Close><Button>b</Button></div>`, `${RADIX}${BUTTON}`),
        ],
        [
            'two Pressables with the button role',
            wrap(
                `<View><Pressable accessibilityRole="button">a</Pressable><Pressable accessibilityRole="button">b</Pressable></View>`,
                `${SHEET}${RN('View, Pressable')}`,
            ),
        ],
        [
            'a bare fragment of two Buttons handed to the footer prop',
            wrap(`<Sheet footer={<><Button>a</Button><Button>b</Button></>} />`),
        ],
        [
            'a conditional fragment of two Buttons handed to the footer prop',
            wrap(`<Sheet footer={cond && <><Button>a</Button><Button>b</Button></>} />`),
        ],
        [
            'a conditional fragment of two Buttons in a div',
            wrap(`<div>{cond && <><Button>a</Button><Button>b</Button></>}</div>`),
        ],
        [
            'a ternary of two Buttons beside a third',
            wrap(`<div>{cond ? <Button>a</Button> : <Button>b</Button>}<Button>c</Button></div>`),
        ],
        [
            'two Pressables with the button role through a react-native namespace',
            wrap(
                `<RN.View><RN.Pressable accessibilityRole="button">a</RN.Pressable><RN.Pressable accessibilityRole="button">b</RN.Pressable></RN.View>`,
                `${SHEET}import * as RN from 'react-native';\n`,
            ),
        ],
        [
            'a named Radix Close beside a Button',
            wrap(
                `<div><Close>a</Close><Button>b</Button></div>`,
                `${BUTTON}import { Close } from '@radix-ui/react-dialog';\n`,
            ),
        ],
        [
            'an AlertDialog Cancel and Action',
            wrap(
                `<div><AlertDialog.Cancel>a</AlertDialog.Cancel><AlertDialog.Action>b</AlertDialog.Action></div>`,
                `import * as AlertDialog from '@radix-ui/react-alert-dialog';\n`,
            ),
        ],
        [
            'a Button beside a raw button that wears dialogActionSlotClass',
            wrap(
                `<div><Button>a</Button><button className={dialogActionSlotClass()}>b</button></div>`,
                `${SHEET}${BUTTON}import { dialogActionSlotClass } from '@commise/ui/dialog-actions';\n`,
            ),
        ],
        ['a fragment row on the right of ||', wrap(`<div>{cond || <><Button>a</Button><Button>b</Button></>}</div>`)],
        ['a fragment row on the right of ??', wrap(`<div>{cond ?? <><Button>a</Button><Button>b</Button></>}</div>`)],
        [
            'a fragment row inside && that is itself the left of ||',
            wrap(`<div>{(cond && <><Button>a</Button><Button>b</Button></>) || null}</div>`),
        ],
        [
            'a fragment row beside a text branch of a ternary',
            wrap(`<div>{cond ? <><Button>a</Button><Button>b</Button></> : <p>x</p>}</div>`),
        ],
        [
            'a fragment row in parentheses, read once by its parent',
            wrap(`<div>{(<><Button>a</Button><Button>b</Button></>)}</div>`),
        ],
        [
            'a fragment row under an as, read once by its parent',
            wrap(`<div>{(<><Button>a</Button><Button>b</Button></>) as ReactNode}</div>`),
        ],
        [
            'a fragment row under satisfies, read once by its parent',
            wrap(`<div>{(<><Button>a</Button><Button>b</Button></>) satisfies ReactNode}</div>`),
        ],
        [
            'a fragment row under a non-null, read once by its parent',
            wrap(`<div>{(<><Button>a</Button><Button>b</Button></>)!}</div>`),
        ],
        [
            'two Pressables with the button role through the role prop',
            wrap(
                `<View><Pressable role="button">a</Pressable><Pressable role="button">b</Pressable></View>`,
                `${SHEET}${RN('View, Pressable')}`,
            ),
        ],
        [
            'a fragment row under an as, handed to the footer prop',
            wrap(`<Sheet footer={(<><Button>a</Button><Button>b</Button></>) as ReactNode} />`),
        ],
        [
            'a fragment row under satisfies, handed to the footer prop',
            wrap(`<Sheet footer={(<><Button>a</Button><Button>b</Button></>) satisfies ReactNode} />`),
        ],
        [
            'a fragment row under a non-null, handed to the footer prop',
            wrap(`<Sheet footer={(<><Button>a</Button><Button>b</Button></>)!} />`),
        ],
        [
            'a fragment row on the right of || inside another fragment',
            wrap(`<>{cond || <><Button>a</Button><Button>b</Button></>}</>`),
        ],
        [
            'Buttons read through a namespace import, <UI.Button>',
            wrap(
                `<div><UI.Button>a</UI.Button><UI.Button>b</UI.Button></div>`,
                `${SHEET}import * as UI from '@commise/ui/button';\n`,
            ),
        ],
        [
            'a Button beside a raw button that wears a namespaced buttonSurfaceClass',
            wrap(
                `<div><Button>a</Button><button className={UI.buttonSurfaceClass('secondary')}>b</button></div>`,
                `${SHEET}${BUTTON}import * as UI from '@commise/ui/button';\n`,
            ),
        ],
        [
            'a namespaced dialogActionSlotClass and a Button',
            wrap(
                `<div><Button>a</Button><span className={DA.dialogActionSlotClass('content')}>b</span></div>`,
                `${SHEET}${BUTTON}import * as DA from '@commise/ui/dialog-actions';\n`,
            ),
        ],
        [
            'Buttons inside a namespaced stack wrapper, <T.XStack>',
            wrap(
                `<div><T.XStack><Button>a</Button></T.XStack><Button>b</Button></div>`,
                `${SHEET}${BUTTON}import * as T from 'tamagui';\n`,
            ),
        ],
        [
            'Pressables inside a namespaced View wrapper, <RN.View>',
            wrap(
                `<div><RN.View><RN.Pressable role="button">a</RN.Pressable></RN.View><RN.Pressable role="button">b</RN.Pressable></div>`,
                `${SHEET}import * as RN from 'react-native';\n`,
            ),
        ],
        [
            'a fragment row on the left of &&, which the parent never reads',
            wrap(`<div>{<><Button>a</Button><Button>b</Button></> && <Text>x</Text>}</div>`),
        ],
        [
            'a fragment row as a ternary condition, which the parent never reads',
            wrap(`<div>{<><Button>a</Button><Button>b</Button></> ? null : null}</div>`),
        ],
        [
            'Buttons inside a tamagui View wrapper',
            wrap(
                `<div><View><Button>a</Button></View><Button>b</Button></div>`,
                `${SHEET}${BUTTON}import { View } from 'tamagui';\n`,
            ),
        ],
        [
            'Buttons inside a namespaced tamagui View wrapper, <T.View>',
            wrap(
                `<div><T.View><Button>a</Button></T.View><Button>b</Button></div>`,
                `${SHEET}${BUTTON}import * as T from 'tamagui';\n`,
            ),
        ],
        [
            'a Fragment row handed to the footer prop',
            wrap(
                `<Sheet footer={<Fragment><Button>a</Button><Button>b</Button></Fragment>} />`,
                `${SHEET}${BUTTON}import { Fragment } from 'react';\n`,
            ),
        ],
        [
            'a React.Fragment row handed to the footer prop',
            wrap(
                `<Sheet footer={<React.Fragment key="k"><Button>a</Button><Button>b</Button></React.Fragment>} />`,
                `${SHEET}${BUTTON}import * as React from 'react';\n`,
            ),
        ],
        [
            'a ternary whose longer branch is the false one',
            wrap(`<div>{cond ? <Button>a</Button> : <><Button>b</Button><Button>c</Button></>}</div>`),
        ],
        [
            'a Fragment of Buttons as a child of a div',
            wrap(
                `<div><Fragment><Button>a</Button><Button>b</Button></Fragment></div>`,
                `${SHEET}${BUTTON}import { Fragment } from 'react';\n`,
            ),
        ],
        [
            'a Fragment of Buttons in a ternary inside a div',
            wrap(
                `<div>{c ? <Fragment><Button>a</Button><Button>b</Button></Fragment> : null}</div>`,
                `${SHEET}${BUTTON}import { Fragment } from 'react';\n`,
            ),
        ],
        [
            'a Button in a ternary whose other branch is false, beside a Button in a div',
            wrap(`<div>{c ? <Button>a</Button> : false}<Button>b</Button></div>`),
        ],
        [
            'a React.Fragment row from a default import, handed to the footer prop',
            wrap(
                `<Sheet footer={<React.Fragment><Button>a</Button><Button>b</Button></React.Fragment>} />`,
                `${SHEET}${BUTTON}import React from 'react';\n`,
            ),
        ],
        [
            'a locally declared Fragment inside DialogActions, which is a component and not a fragment',
            wrap(
                `<DialogActions sideBySideFrom={400}><Fragment><Button>a</Button><Button>b</Button></Fragment></DialogActions>`,
                `${SHEET}${BUTTON}import { DialogActions } from '@commise/ui/dialog-actions';\nconst Fragment = ({ children }: { children: unknown }) => children;\n`,
            ),
        ],
        [
            'a no-brace attribute fragment row',
            wrap(`<Sheet footer=<><Button>a</Button><Button>b</Button></> />`, `${SHEET}${BUTTON}`),
        ],
        [
            'a spinner-or-buttons outer fragment built in .map inside DialogActions (a named limit)',
            wrap(
                `<DialogActions sideBySideFrom={400}>{xs.map((x) => <>{c ? <Spinner /> : <><Button>a</Button><Button>b</Button></>}</>)}</DialogActions>`,
                `${SHEET}${BUTTON}import { DialogActions } from '@commise/ui/dialog-actions';\n`,
            ),
        ],
        [
            'a fragment row with a div between it and DialogActions',
            wrap(
                `<DialogActions sideBySideFrom={400}><div>{c ? <Spinner /> : <><Button>a</Button><Button>b</Button></>}</div></DialogActions>`,
                `${SHEET}${BUTTON}import { DialogActions } from '@commise/ui/dialog-actions';\n`,
            ),
        ],
    ])('flags %s', (_name, source) => {
        expect(sheetFooterRows(source, FEATURE)).toHaveLength(1);
    });

    it('reports a Fragment row by its opening tag and a fragment row as <>', () => {
        const head = `${SHEET}${BUTTON}import { Fragment } from 'react';\n`;

        expect(
            sheetFooterRows(
                wrap(`<Sheet footer={<Fragment><Button>a</Button><Button>b</Button></Fragment>} />`, head),
                FEATURE,
            )[0]?.text,
        ).toBe('<Fragment>');
        expect(
            sheetFooterRows(wrap(`<Sheet footer={<><Button>a</Button><Button>b</Button></>} />`, head), FEATURE)[0]
                ?.text,
        ).toBe('<>');
    });
});

describe('sheetFooterActions: shapes that are not', () => {
    it.each([
        [
            'the same rows on DialogActions',
            wrap(
                `<DialogActions sideBySideFrom={400}><Button>a</Button><Button>b</Button></DialogActions>`,
                `${SHEET}${BUTTON}import { DialogActions } from '@commise/ui/dialog-actions';\n`,
            ),
        ],
        ['one Button', wrap(`<div><Button>a</Button></div>`)],
        [
            'a pair in a commented-out block',
            lines(SHEET, BUTTON, `// const A = () => <div><Button>a</Button><Button>b</Button></div>;`),
        ],
        [
            'two Buttons in a file that imports no overlay module',
            wrap(`<div><Button>a</Button><Button>b</Button></div>`, BUTTON),
        ],
        [
            'a body of two sections, each a Button among other content',
            wrap(`<div><div><p>x</p><Button>a</Button></div><div><p>y</p><Button>b</Button></div></div>`),
        ],
        [
            'two Buttons each inside a component outside the wrapper list',
            wrap(`<div><Card><Button>a</Button></Card><Card><Button>b</Button></Card></div>`),
        ],
        [
            'the FoodEditSheet.native shape: Buttons among fields in a body column',
            wrap(`<div><Field /><Field /><Button>a</Button><Button>b</Button></div>`),
        ],
        [
            'two Pressables without the button role',
            wrap(`<View><Pressable>a</Pressable><Pressable>b</Pressable></View>`, `${SHEET}${RN('View, Pressable')}`),
        ],
        [
            'Buttons held in local consts (a named limit)',
            wrap(
                `<div>{first}{second}</div>`,
                `${SHEET}${BUTTON}const first = <Button>a</Button>;\nconst second = <Button>b</Button>;\n`,
            ),
        ],
        ['a .map row (a named limit)', wrap(`<div>{items.map((i) => <Button key={i}>{i}</Button>)}</div>`)],
        [
            'a fragment of two Buttons inside DialogActions',
            wrap(
                `<DialogActions sideBySideFrom={400}><><Button>a</Button><Button>b</Button></></DialogActions>`,
                `${SHEET}${BUTTON}import { DialogActions } from '@commise/ui/dialog-actions';\n`,
            ),
        ],
        [
            'Buttons inside a namespaced DialogActions, <DA.DialogActions>',
            wrap(
                `<DA.DialogActions sideBySideFrom={400}><Button>a</Button><Button>b</Button></DA.DialogActions>`,
                `${SHEET}${BUTTON}import * as DA from '@commise/ui/dialog-actions';\n`,
            ),
        ],
        ['a fragment of a Button and text', wrap(`<div><><Button>a</Button><p>x</p></></div>`)],
        ['a ternary of two Buttons alone', wrap(`<div>{cond ? <Button>a</Button> : <Button>b</Button>}</div>`)],
        [
            'a fragment of two Buttons held in a const and placed in DialogActions',
            `${SHEET}${BUTTON}import { DialogActions } from '@commise/ui/dialog-actions';\nconst actions = <><Button>a</Button><Button>b</Button></>;\nconst A = () => (<Sheet footer={<DialogActions sideBySideFrom={400}>{actions}</DialogActions>} />);`,
        ],
        [
            'a fragment of two Buttons returned from a function (a named limit)',
            wrap(`<><Button>a</Button><Button>b</Button></>`),
        ],
        [
            'a fragment row in a ternary inside DialogActions',
            wrap(
                `<DialogActions sideBySideFrom={400}>{busy ? <Spinner /> : <><Button>a</Button><Button>b</Button></>}</DialogActions>`,
                `${SHEET}${BUTTON}import { DialogActions } from '@commise/ui/dialog-actions';\n`,
            ),
        ],
        [
            'a fragment row after ?? inside DialogActions',
            wrap(
                `<DialogActions sideBySideFrom={400}>{extra ?? <><Button>a</Button><Button>b</Button></>}</DialogActions>`,
                `${SHEET}${BUTTON}import { DialogActions } from '@commise/ui/dialog-actions';\n`,
            ),
        ],
        [
            'a fragment row in (c && <>..</>) || null inside DialogActions',
            wrap(
                `<DialogActions sideBySideFrom={400}>{(c && <><Button>a</Button><Button>b</Button></>) || null}</DialogActions>`,
                `${SHEET}${BUTTON}import { DialogActions } from '@commise/ui/dialog-actions';\n`,
            ),
        ],
        [
            'a fragment row in a ternary inside a namespaced DialogActions',
            wrap(
                `<DA.DialogActions sideBySideFrom={400}>{busy ? <Spinner /> : <><Button>a</Button><Button>b</Button></>}</DA.DialogActions>`,
                `${SHEET}${BUTTON}import * as DA from '@commise/ui/dialog-actions';\n`,
            ),
        ],
        [
            'a Fragment of Buttons inside DialogActions',
            wrap(
                `<DialogActions sideBySideFrom={400}><Fragment><Button>a</Button><Button>b</Button></Fragment></DialogActions>`,
                `${SHEET}${BUTTON}import { DialogActions } from '@commise/ui/dialog-actions';\nimport { Fragment } from 'react';\n`,
            ),
        ],
        [
            'a keyed React.Fragment of Buttons inside DialogActions',
            wrap(
                `<DialogActions sideBySideFrom={400}><React.Fragment key="k"><Button>a</Button><Button>b</Button></React.Fragment></DialogActions>`,
                `${SHEET}${BUTTON}import { DialogActions } from '@commise/ui/dialog-actions';\nimport * as React from 'react';\n`,
            ),
        ],
        [
            'an array literal of Buttons (a named limit)',
            wrap(`<div>{[<Button key="a">a</Button>, <Button key="b">b</Button>]}</div>`),
        ],
        [
            'a fragment row inside a fragment inside DialogActions',
            wrap(
                `<DialogActions sideBySideFrom={400}><>{busy ? <Spinner /> : <><Button>a</Button><Button>b</Button></>}</></DialogActions>`,
                `${SHEET}${BUTTON}import { DialogActions } from '@commise/ui/dialog-actions';\n`,
            ),
        ],
        [
            'a fragment row inside a Fragment inside DialogActions',
            wrap(
                `<DialogActions sideBySideFrom={400}><Fragment>{busy ? <Spinner /> : <><Button>a</Button><Button>b</Button></>}</Fragment></DialogActions>`,
                `${SHEET}${BUTTON}import { DialogActions } from '@commise/ui/dialog-actions';\nimport { Fragment } from 'react';\n`,
            ),
        ],
        [
            'an edit-mode group of a fragment row and a Button inside DialogActions',
            wrap(
                `<DialogActions sideBySideFrom={400}>{editing && (<>{busy ? <Spinner /> : <><Button>a</Button><Button>b</Button></>}<Button>Delete</Button></>)}</DialogActions>`,
                `${SHEET}${BUTTON}import { DialogActions } from '@commise/ui/dialog-actions';\n`,
            ),
        ],
        [
            'a keyed Fragment row built in .map (a named limit)',
            wrap(
                `<div>{items.map((i) => <Fragment key={i}><Button>a</Button><Button>b</Button></Fragment>)}</div>`,
                `${SHEET}${BUTTON}import { Fragment } from 'react';\n`,
            ),
        ],
        [
            'an XStack from @commise/ui, which exports none, so it wraps nothing',
            wrap(
                `<div><XStack><Button>a</Button></XStack><Button>b</Button></div>`,
                `${SHEET}${BUTTON}import { XStack } from '@commise/ui';\n`,
            ),
        ],
        [
            'a React.Fragment of Buttons inside DialogActions, React from a default import',
            wrap(
                `<DialogActions sideBySideFrom={400}><React.Fragment><Button>a</Button><Button>b</Button></React.Fragment></DialogActions>`,
                `${SHEET}${BUTTON}import { DialogActions } from '@commise/ui/dialog-actions';\nimport React from 'react';\n`,
            ),
        ],
        [
            'a Fragment of Buttons held in a const (a named limit)',
            wrap(
                `<DialogActions sideBySideFrom={400}>{actions}</DialogActions>`,
                `${SHEET}${BUTTON}import { DialogActions } from '@commise/ui/dialog-actions';\nimport { Fragment } from 'react';\nconst actions = <Fragment><Button>a</Button><Button>b</Button></Fragment>;\n`,
            ),
        ],
        [
            'a Fragment of Buttons returned from a function (a named limit)',
            wrap(
                `<DialogActions sideBySideFrom={400}>{footer()}</DialogActions>`,
                `${SHEET}${BUTTON}import { DialogActions } from '@commise/ui/dialog-actions';\nimport { Fragment } from 'react';\nconst footer = () => { return <Fragment><Button>a</Button><Button>b</Button></Fragment>; };\n`,
            ),
        ],
    ])('passes %s', (_name, source) => {
        expect(sheetFooterRows(source, FEATURE)).toEqual([]);
    });
});

const BASELINE_PATH = 'packages/tools/repoGuards/__tests__/sheetFooterActionsBaseline.json';

/** `files` is the row count of each file that still hand-rolls a footer; `reasons` says why, per file. */
interface Baseline {
    readonly files: FileCounts;
    readonly reasons: Readonly<Record<string, string>>;
}

const read = (file: string): string => readFileSync(path.join(repoRoot, file), 'utf8');

const baseline = JSON.parse(read(BASELINE_PATH)) as Baseline;

const scanned = appSourceModules().filter((file) => file.endsWith('.tsx'));

/** The rows each flagged file holds. */
const counts: FileCounts = Object.fromEntries(
    scanned
        .map((file): [string, number] => [file, sheetFooterRows(read(file), file).length])
        .filter(([, rows]) => rows > 0),
);

const APPS = 'packages/apps/commise';
const RECIPES = `${APPS}/features/recipes/src`;
const both = (stem: string): readonly string[] => [`${stem}.tsx`, `${stem}.native.tsx`];

/** Every file C2 moves onto `DialogActions`: each is scanned, in scope and holds a `DialogActions` element. */
const MIGRATED: readonly string[] = [
    ...both(`${RECIPES}/editor/PrivateFoodsRefusalSheet`),
    ...both(`${RECIPES}/editor/PublishBlockedSheet`),
    ...both(`${RECIPES}/actions/RecipeUpsellSheet`),
    ...both(`${RECIPES}/collections/CollectionUpsellSheet`),
    ...both(`${RECIPES}/import/ImportWizardLeave`),
    ...both(`${RECIPES}/editor/PublishOpenChoicesSheet`),
    `${RECIPES}/filters/FilterSheet.tsx`,
    `${RECIPES}/collections/CollectionSheet.tsx`,
    `${RECIPES}/form/PasteListSheet.tsx`,
    `${RECIPES}/form/PasteStepsControl.tsx`,
    ...both(`${RECIPES}/details/VariantDetailsDialog`),
    ...both(`${APPS}/features/account/src/danger/AccountEraseDialog`),
    `${APPS}/mobile/src/components/home/SubscriptionNudge.tsx`,
    `${APPS}/web/src/components/home/SubscriptionNudge.tsx`,
];

describe('sheetFooterActions: the real tree', () => {
    it('reads real files, so an empty scan cannot pass', () => {
        expect(scanned.length).toBeGreaterThan(100);
        expect(OVERLAY_MODULES.length).toBeGreaterThan(0);
    });

    it('lets no file hold more rows than recorded, and no unrecorded file hold any', () => {
        expect(over(counts, baseline.files)).toEqual([]);
    });

    it('records no file above its true count; a removed row is written down in the same change', () => {
        expect(stale(counts, baseline.files)).toEqual([]);
    });

    it('gives every baselined file a reason, and no reason to an unbaselined file', () => {
        expect(new Set(Object.keys(baseline.reasons))).toEqual(new Set(Object.keys(baseline.files)));
        expect(Object.values(baseline.reasons).filter((reason) => reason.trim().length === 0)).toEqual([]);
    });

    it('only lowers the baseline: no count above the lowest its history recorded, and no path added to it', () => {
        // Versions from before the counts were recorded hold reasons, not numbers.
        const history = baselineHistory<Baseline>(BASELINE_PATH).filter(({ baseline: version }) =>
            Object.values(version.files).every((rows) => typeof rows === 'number'),
        );

        expect(history.length, 'no committed baseline found in history').toBeGreaterThan(0);
        expect(
            raisedAgainst(history, [
                [baseline.files, (version) => version.files, (file, source) => sheetFooterRows(source, file).length],
            ]),
        ).toEqual([]);
    });

    it.each(MIGRATED)('%s is scanned, in scope and builds its footer with DialogActions', (file) => {
        expect(existsSync(path.join(repoRoot, file))).toBe(true);
        expect(scanned).toContain(file);
        const text = read(file);

        expect(text).toMatch(/<DialogActions\b/u);
        expect(OVERLAY_MODULES.some((module) => text.includes(`'${module}'`))).toBe(true);
    });
});

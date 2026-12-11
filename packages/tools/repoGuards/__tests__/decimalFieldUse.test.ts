/**
 * Every field a cook types a number into reaches its value through the format tag's parser (003A U12, R2-KTD11):
 * `readAmountField` for the ingredient Amount, `parseLocaleNumber` (through the authored-food model) for the macros. The
 * guard has three parts:
 *
 *  1. the set of numeric entry fields in app source is exactly the audited list, so a new one needs a decision;
 *  2. a field that reads a region's number never calls `Number()`, `parseFloat()` or `parseInt()` itself;
 *  3. the modules that do the reading import the locale parser and call it.
 *
 * Each reader is proven against a fixture it must flag and one it must pass, then run over every app module.
 *
 * @pattern Fitness Function over the source of every app
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { appSourceModules } from './appSources.js';
import { callsImported, importsFrom, numericEntryHints, regionBlindParses } from './decimalFieldUse.js';
import { repoRoot } from './serviceSources.js';

const FEATURES = 'packages/apps/commise/features/recipes/src';

/** The files that hold a numeric entry field and read it with the format tag's parser. */
const REGIONAL_FIELDS: readonly string[] = [
    `${FEATURES}/form/IngredientLineEditor.tsx`,
    `${FEATURES}/form/IngredientLineEditor.native.tsx`,
    `${FEATURES}/form/AuthoredFoodSheet.tsx`,
    `${FEATURES}/form/AuthoredFoodSheet.native.tsx`,
    `${FEATURES}/foodPage/FoodEditSheet.tsx`,
    `${FEATURES}/foodPage/FoodEditSheet.native.tsx`,
];

/** The numeric entry fields that are not a region's number, each with the reason. */
const AUDITED_EXCEPTIONS: Readonly<Record<string, string>> = {
    'packages/apps/commise/ui/src/durationField/DurationField.tsx':
        'whole hours and minutes in a type=number box: an integer, no decimal mark to read',
    'packages/apps/commise/ui/src/durationField/DurationField.native.tsx':
        'whole hours and minutes: an integer, no decimal mark to read',
    'packages/apps/commise/mobile/src/components/auth/AuthCodeFields.tsx': 'a verification code, not a number',
    'packages/apps/commise/mobile/src/components/auth/SignUpFields.tsx':
        'sign-up text fields (name, email, password): no number',
    'packages/apps/commise/ui/src/input/Input.tsx':
        'the design-system Input forwards its caller’s hint; each numeric caller is a regional field above',
    'packages/apps/commise/ui/src/input/Input.native.tsx': 'the same forwarding, native',
    'packages/apps/commise/features/recipes/src/actions/SourceStatementSheet.tsx': 'the hints are url and text',
    'packages/apps/commise/features/recipes/src/actions/SourceStatementSheet.native.tsx': 'the hints are url and text',
};

/** The modules that read the text, and the locale parser export each must import. */
const READERS: readonly (readonly [file: string, name: string])[] = [
    [`${FEATURES}/form/leadingMeasure.ts`, 'parseLocaleNumber'],
    [`${FEATURES}/hooks/authoredFoodCreate.model.ts`, 'parseLocaleNumber'],
];

const modules = appSourceModules();
const read = (file: string): string => readFileSync(path.join(repoRoot, file), 'utf8');

describe('the readers', () => {
    it.each([
        '<input inputMode="decimal" />',
        '<input inputMode="numeric" />',
        "<TextInput keyboardType={n ? 'decimal-pad' : 'default'} />",
        '<input inputMode={inputMode} />',
        '<input type="number" />',
        "<input type={'number'} />",
        'const n = event.currentTarget.valueAsNumber;',
    ])('numericEntryHints flags %s', (source) => {
        expect(numericEntryHints('f.tsx', source).length).toBeGreaterThan(0);
    });

    it.each([
        '<input inputMode="url" />',
        "<input inputMode={'text'} />",
        '// inputMode="decimal"',
        "const style = 'decimal';",
        '<input type="text" />',
        '// event.currentTarget.valueAsNumber',
    ])('numericEntryHints passes %s', (source) => {
        expect(numericEntryHints('f.tsx', source)).toEqual([]);
    });

    it.each(['const v = Number(text);', 'const v = parseFloat(text);', 'Number.parseInt(text, 10);'])(
        'regionBlindParses flags %s',
        (source) => {
            expect(regionBlindParses('f.ts', source)).toHaveLength(1);
        },
    );

    it.each(['const v = parseLocaleNumber(text, tag);', '// Number(text)', 'const n = String(x);'])(
        'regionBlindParses passes %s',
        (source) => {
            expect(regionBlindParses('f.ts', source)).toEqual([]);
        },
    );

    it('callsImported wants the import AND a call of it, so Number(text) beside a kept import is flagged', () => {
        const from = "import { parseLocaleNumber } from '@kitchensink/recipe-core/locales/locale-number';\n";

        expect(callsImported('f.ts', `${from}const v = parseLocaleNumber(text, tag);`, 'parseLocaleNumber')).toBe(true);
        expect(callsImported('f.ts', `${from}const v = Number(text);`, 'parseLocaleNumber')).toBe(false);
        expect(callsImported('f.ts', 'const v = parseLocaleNumber(text, tag);', 'parseLocaleNumber')).toBe(false);
    });

    it('importsFrom sees a named import and not another module’s', () => {
        const source = "import { parseLocaleNumber } from '@kitchensink/recipe-core/locales/locale-number';";

        expect(importsFrom('f.ts', source, 'parseLocaleNumber', 'locale-number')).toBe(true);
        expect(importsFrom('f.ts', source, 'parseLocaleNumber', 'other')).toBe(false);
        expect(importsFrom('f.ts', source, 'formatLocaleNumber', 'locale-number')).toBe(false);
    });
});

describe('every numeric entry field is audited', () => {
    it('reads app modules', () => {
        expect(modules.length).toBeGreaterThan(500);
    });

    it('the files with a numeric entry field are exactly the regional fields and the audited exceptions', () => {
        const holders = modules.filter((file) => numericEntryHints(file, read(file)).length > 0);

        expect(holders).toEqual(
            [...REGIONAL_FIELDS, ...Object.keys(AUDITED_EXCEPTIONS)].sort((a, b) => a.localeCompare(b)),
        );
    });
});

describe('a regional field never parses a number itself', () => {
    it.each(REGIONAL_FIELDS)('%s', (file) => {
        expect(regionBlindParses(file, read(file))).toEqual([]);
    });
});

describe('the modules that read the text use the locale parser', () => {
    it.each(READERS)('%s imports and calls %s', (file, name) => {
        expect(importsFrom(file, read(file), name, 'locale-number')).toBe(true);
        expect(callsImported(file, read(file), name)).toBe(true);
    });
});

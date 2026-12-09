import { describe, expect, it } from 'vitest';

import { classifyTextSize, textSizeValue } from '../textSizeValues.js';

describe('textSizeValue', () => {
    it('names the value each platform writes for each size', () => {
        expect(textSizeValue('ios', 'default')).toBe('large');
        expect(textSizeValue('ios', 'largest')).toBe('accessibility-extra-extra-extra-large');
        expect(textSizeValue('android', 'default')).toBe('1.0');
        expect(textSizeValue('android', 'largest')).toBe('2.0');
    });
});

describe('classifyTextSize', () => {
    it('reads Android unset and 1.0 as default, 2.0 as largest, anything else as other', () => {
        expect(classifyTextSize('android', null)).toBe('default');
        expect(classifyTextSize('android', '1.0')).toBe('default');
        expect(classifyTextSize('android', '1')).toBe('default');
        expect(classifyTextSize('android', '2.0')).toBe('largest');
        expect(classifyTextSize('android', '1.5')).toBe('other');
        expect(classifyTextSize('android', '')).toBe('other');
        expect(classifyTextSize('android', 'abc')).toBe('other');
    });

    it('reads iOS by its exact category and never reads null as default', () => {
        expect(classifyTextSize('ios', 'large')).toBe('default');
        expect(classifyTextSize('ios', 'accessibility-extra-extra-extra-large')).toBe('largest');
        expect(classifyTextSize('ios', 'medium')).toBe('other');
        expect(classifyTextSize('ios', null)).toBe('other');
    });
});

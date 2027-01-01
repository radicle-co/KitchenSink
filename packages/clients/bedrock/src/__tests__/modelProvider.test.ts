import { describe, expect, it } from 'vitest';

import { isRefusedModelId } from '../modelProvider.js';

const ARN = 'arn:aws:bedrock:us-east-1';

describe('isRefusedModelId', () => {
    it.each([
        'anthropic.claude-haiku-4-5-20251001-v1:0',
        'us.anthropic.claude-haiku-4-5-20251001-v1:0',
        'eu.anthropic.claude-3-haiku-20240307-v1:0',
        'apac.anthropic.claude-3-haiku-20240307-v1:0',
        'global.anthropic.claude-sonnet-4-20250514-v1:0',
        // A region prefix that nobody listed here is refused all the same.
        'jp.anthropic.claude-sonnet-4-5-v1:0',
        'US.Anthropic.claude-x',
        'us.amazon.ANTHROPIC.x',
        `${ARN}::foundation-model/anthropic.claude-3-haiku-20240307-v1:0`,
        `${ARN}:123456789012:inference-profile/us.anthropic.claude-haiku-4-5-20251001-v1:0`,
    ])('refuses the Anthropic id %s', (id) => {
        expect(isRefusedModelId(id)).toBe(true);
    });

    it.each([
        `${ARN}:123456789012:application-inference-profile/abc123def456`,
        `${ARN}:123456789012:provisioned-model/abc123def456`,
        `${ARN}:123456789012:provisioned-model/amazon.nova-pro-v1:0`,
        'abc123def456',
        '',
        'amazon.',
        '.nova-pro-v1:0',
    ])('refuses %j, which names no provider', (id) => {
        expect(isRefusedModelId(id)).toBe(true);
    });

    it.each([
        'amazon.nova-pro-v1:0',
        'us.amazon.nova-2-lite-v1:0',
        'us.meta.llama3-3-70b-instruct-v1:0',
        'mistral.mistral-large-3-675b-instruct',
        'openai.gpt-oss-120b-1:0',
        `${ARN}::foundation-model/amazon.nova-pro-v1:0`,
        `${ARN}:123456789012:inference-profile/us.amazon.nova-pro-v1:0`,
    ])('lets the honest id %s pass', (id) => {
        expect(isRefusedModelId(id)).toBe(false);
    });
});

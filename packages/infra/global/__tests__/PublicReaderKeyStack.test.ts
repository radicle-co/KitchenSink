/**
 * The public-reader key stack on its synthesized template (003A, T026): no secret value in the template, the two SSM
 * parameters, a provisioner outside the VPC, the tags the execution role condition matches, and a pointer that is
 * always one of the trusted generations.
 */
import { Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';

import { PublicReaderKeyStack, type PublicReaderKeyStackProps } from '../lib/platform/PublicReaderKeyStack.js';
import { testApp } from './testApp.js';

const env = { account: '123456789012', region: 'us-east-1' };

/** Synthesize the stack for a stage. */
function synth(stage: string, props: Pick<PublicReaderKeyStackProps, 'keys'> = {}): Template {
    return Template.fromStack(
        new PublicReaderKeyStack(testApp(), `PublicReaderKey-${stage}`, {
            env,
            stackName: `kitchensink-public-reader-key-${stage}`,
            stage,
            ...props,
        }),
    );
}

interface Resource {
    readonly Properties: Record<string, unknown>;
    readonly DependsOn?: readonly string[];
    readonly DeletionPolicy?: string;
}

/** The resources of a type, by logical id. */
function resourcesOf(template: Template, type: string): [string, Resource][] {
    return Object.entries(template.findResources(type) as Record<string, Resource>);
}

/** One parameter by name. */
function parameterNamed(template: Template, name: string): Resource {
    const found = resourcesOf(template, 'AWS::SSM::Parameter').find(([, entry]) => entry.Properties['Name'] === name);

    if (found === undefined) {
        throw new Error(`no parameter ${name}`);
    }

    return found[1];
}

describe.each(['prod', 'sandbox'])('PublicReaderKeyStack at %s', (stage) => {
    const template = synth(stage);
    const [[secretId, secret]] = resourcesOf(template, 'AWS::SecretsManager::Secret') as [[string, Resource]];
    const [[provisionedId]] = resourcesOf(template, 'Custom::PublicReaderSigningKey') as [[string, Resource]];

    it('keeps the private key in a retained secret the template holds no value for', () => {
        expect(secret.Properties).not.toHaveProperty('SecretString');
        expect(secret.DeletionPolicy).toBe('Retain');
    });

    it('tags the secret with this key and its own stage', () => {
        expect(secret.Properties['Tags']).toEqual(
            expect.arrayContaining([
                { Key: 'kitchensink:key', Value: 'public-reader-signing' },
                { Key: 'kitchensink:base-stage', Value: stage },
            ]),
        );
    });

    it('publishes the JWK set from the provisioner answer and the pointer to the secret', () => {
        const jwks = parameterNamed(template, `/kitchensink/${stage}/public-reader/jwks`);
        const pointer = parameterNamed(template, `/kitchensink/${stage}/public-reader/signing-key-secret-arn`);

        expect(jwks.Properties['Value']).toEqual({
            'Fn::Join': ['', ['{"keys":[', { 'Fn::GetAtt': [provisionedId, 'PublicJwk'] }, ']}']],
        });
        expect(pointer.Properties['Value']).toEqual({ Ref: secretId });
        expect(pointer.DependsOn).toContain(provisionedId);
    });

    it('attaches no function to a VPC', () => {
        for (const [, fn] of resourcesOf(template, 'AWS::Lambda::Function')) {
            expect(fn.Properties).not.toHaveProperty('VpcConfig');
        }
    });
});

describe('PublicReaderKeyStack generations', () => {
    it('puts two keys in the set and points at one', () => {
        const template = synth('prod', { keys: { trusted: [1, 2], signing: 2 } });
        const ids = resourcesOf(template, 'Custom::PublicReaderSigningKey').map(([id]) => id);
        const jwks = parameterNamed(template, '/kitchensink/prod/public-reader/jwks');
        const pointer = parameterNamed(template, '/kitchensink/prod/public-reader/signing-key-secret-arn');

        expect(ids).toStrictEqual(['SigningKey1', 'SigningKey2']);
        expect(jwks.Properties['Value']).toEqual({
            'Fn::Join': [
                '',
                [
                    '{"keys":[',
                    { 'Fn::GetAtt': ['SigningKey1', 'PublicJwk'] },
                    ',',
                    { 'Fn::GetAtt': ['SigningKey2', 'PublicJwk'] },
                    ']}',
                ],
            ],
        });
        expect(JSON.stringify(pointer.Properties['Value'])).toMatch(/SigningKey2Secret/u);
        expect(pointer.DependsOn).toStrictEqual(['SigningKey2']);
    });

    it('refuses a pointer outside the trusted set', () => {
        expect(() => synth('prod', { keys: { trusted: [1], signing: 2 } })).toThrow(/not in the trusted set/u);
    });
});

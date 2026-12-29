/**
 * Really signed Clerk-shaped session tokens for the integration tier: a throwaway RSA key, no network.
 */
import crypto from 'node:crypto';

/** The authorized party every token here is minted for. */
export const AZP = 'https://roles.example.com';

/** A throwaway RSA keypair: the SPKI public PEM (the `jwtKey`) and the PKCS#8 private PEM that signs. */
export function keypair(): { readonly publicPem: string; readonly privatePem: string } {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
        modulusLength: 2048,
        publicKeyEncoding: { type: 'spki', format: 'pem' },
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });

    return { publicPem: publicKey, privatePem: privateKey };
}

/**
 * A Clerk-shaped RS256 session token carrying `claims` on top of the standard time and `azp` claims.
 *
 * @sideEffect Reads the clock and signs with the private key.
 */
export function sign(privatePem: string, claims: Record<string, unknown>): string {
    const now = Math.floor(Date.now() / 1000);
    const encode = (value: unknown): string => Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
    const input = `${encode({ alg: 'RS256', typ: 'JWT', kid: 'local' })}.${encode({
        sub: 'user_roles',
        azp: AZP,
        iat: now,
        nbf: now - 5,
        exp: now + 600,
        ...claims,
    })}`;

    return `${input}.${crypto.sign('RSA-SHA256', Buffer.from(input), privatePem).toString('base64url')}`;
}

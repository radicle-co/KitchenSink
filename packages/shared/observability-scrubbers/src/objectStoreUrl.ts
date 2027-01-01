/**
 * Whether a URL is a request to S3, in either host form (`bucket.s3.region…` or `s3.region…/bucket`). Such a URL
 * holds the object's address, so an SDK that records outgoing requests must leave it out. Pure.
 *
 * @param url - The absolute URL of an outgoing request.
 */
export function isObjectStoreUrl(url: string): boolean {
    if (!URL.canParse(url)) {
        return false;
    }

    const { hostname } = new URL(url);

    return (
        hostname.endsWith('.amazonaws.com') &&
        hostname.split('.').some((label) => label === 's3' || label.startsWith('s3-'))
    );
}

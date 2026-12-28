/**
 * The source files whose absence from the phone app's bundle shows they cannot change a flow (SELECT-R13): code under
 * the source folder of an app, a shared package or a service client. A tool or infrastructure file can change how the
 * app is built without ever being in it, so none is a candidate.
 */
export const isBundleCandidatePath = (file: string): boolean =>
    /^packages\/(?:apps\/commise|shared|clients)\/(?:[^/]+\/)+src\/(?:[^/]+\/)*[^/]+\.[cm]?[jt]sx?$/u.test(file) &&
    !/\.d\.[cm]?ts$/u.test(file);

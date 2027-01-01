import { jsdomPolyfillsSetup } from '@kitchensink/vitest';
import { preferNativeLeaves } from '@kitchensink/vitest/preferNativeLeaves';
import { fileURLToPath } from 'node:url';

import { lucideNativeStub } from '@commise/ui/testing/lucide-native';
import { defineConfig } from 'vitest/config';

/**
 * Native test config for the cooking feature. There is no React Native runtime under Vitest, so `react-native` is
 * aliased to `react-native-web` and the specs run under jsdom through `@testing-library/react`. Native specs are named
 * `*.native.test.tsx` and owned by this config. `npm test` runs it after the web config.
 */
export default defineConfig({
    plugins: [preferNativeLeaves(), lucideNativeStub()],
    test: {
        globals: true,
        environment: 'jsdom',
        setupFiles: [jsdomPolyfillsSetup, '@commise/ui/testing/screen-reader-shim', './vitest.setup.native.ts'],
        // Above `ASYNC_UTIL_TIMEOUT_MS` (`@commise/test-utils/async-util-budget`).
        testTimeout: 15_000,
        include: ['**/__tests__/**/*.native.test.tsx'],
        exclude: ['node_modules', 'dist'],
    },
    resolve: {
        alias: {
            'react-native': 'react-native-web',
            // The device driver throws on Tamagui's web build, which this lane runs.
            '@tamagui/animations-react-native': fileURLToPath(
                import.meta.resolve('@commise/ui/testing/animations-shim'),
            ),
            // The timer id's native leaf draws its random bytes from `expo-crypto`, which binds native code.
            'expo-crypto': fileURLToPath(new URL('./test-utils/expoCryptoStub.ts', import.meta.url)),
            // The alarm sound's native adapter binds native audio, which has no jsdom runtime; the stub records calls.
            'expo-audio': fileURLToPath(new URL('./test-utils/expoAudioStub.ts', import.meta.url)),
            // The recipe cover's photo is `expo-image`, a native module; the design system's stand-in renders it.
            'expo-image': fileURLToPath(import.meta.resolve('@commise/ui/testing/expo-image')),
            // The phone's notifications bind native code; the stub is a phone that was never asked.
            'expo-notifications': fileURLToPath(new URL('./test-utils/expoNotificationsStub.ts', import.meta.url)),
            // `@commise/ui/keep-awake`'s native hold calls a native module with no jsdom runtime; the stub records holds.
            'expo-keep-awake': fileURLToPath(import.meta.resolve('@commise/ui/testing/expo-keep-awake')),
            // `react-native-safe-area-context` reports window insets from a native module with no jsdom runtime.
            'react-native-safe-area-context': fileURLToPath(
                import.meta.resolve('@commise/ui/testing/safe-area-context'),
            ),
        },
    },
});

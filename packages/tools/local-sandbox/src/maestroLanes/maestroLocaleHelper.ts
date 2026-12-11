/**
 * Maestro's own driver app as the Android locale helper: what it is called, how a broadcast reaches it, and the shell that
 * installs it from the pinned Maestro CLI's jar. A leaf module: it imports nothing local, so a host and the driver can both
 * use it without a cycle. One of the files that may name these commands (`textSizeScan.test.ts`).
 *
 * The app holds `CHANGE_CONFIGURATION`, so a broadcast to its receiver changes the SYSTEM locale live, with no restart, and
 * a system locale survives `pm clear` (a per-app one does not).
 */
import path from 'node:path';

/** The helper's package. */
export const HELPER_PACKAGE = 'dev.mobile.maestro';

/** The component that takes the locale broadcast. */
export const HELPER_RECEIVER = `${HELPER_PACKAGE}/.receivers.LocaleSettingReceiver`;

/** The broadcast action the receiver answers. */
export const HELPER_ACTION = 'dev.mobile.maestro.locale';

/**
 * Where the pinned Maestro keeps the jar that holds the helper APK: `lib/` beside the `bin/` of its executable. Pure.
 *
 * @param maestroBin - Absolute path of the `maestro` executable, symlinks resolved.
 */
export const maestroJarOf = (maestroBin: string): string =>
    path.posix.join(path.posix.dirname(path.posix.dirname(maestroBin)), 'lib/maestro-client.jar');

/**
 * The shell that installs the helper from the pinned Maestro CLI's own jar and grants it the permission. Never a copy of
 * the APK in the repository. `adb` is whatever the host puts on PATH. Pure.
 *
 * @param jar - Path of `maestro-client.jar`, which holds `maestro-app.apk`.
 * @param serial - The emulator serial, as `emulator-5560`.
 * @throws When the serial or the jar path is not plain: both go into a shell.
 */
export function helperInstallScript(jar: string, serial: string): string {
    if (!/^emulator-\d{4}$/u.test(serial) || !/^[A-Za-z0-9._/@%+=:,-]+\.jar$/u.test(jar)) {
        throw new Error(`locale helper: refusing a serial or jar path that is not plain (${serial}, ${jar})`);
    }

    return [
        'set -euo pipefail',
        'dir="$(mktemp -d)"',
        'trap \'rm -rf "$dir"\' EXIT',
        `unzip -p ${jar} maestro-app.apk >"$dir/maestro-app.apk"`,
        `adb -s ${serial} install -r -t "$dir/maestro-app.apk"`,
        `adb -s ${serial} shell pm grant ${HELPER_PACKAGE} android.permission.CHANGE_CONFIGURATION`,
    ].join('\n');
}

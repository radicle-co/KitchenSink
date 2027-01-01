/**
 * The emulator console port a serial names.
 *
 * @param serial - Such as `emulator-5556`.
 * @returns Such as `5556`.
 */
export const consolePort = (serial: string): string => serial.replace(/^emulator-/u, '');

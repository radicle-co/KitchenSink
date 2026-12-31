/** Metro resolves a bundled sound to the number its asset registry hands `expo-audio`. */
declare module '*.wav' {
    const source: number;
    export default source;
}

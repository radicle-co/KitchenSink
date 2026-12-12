/**
 * Vitest stand-in for `expo-audio` under the native lane. The real module binds native code jsdom cannot load. The
 * stub writes every audio-mode call and every player call to ONE shared list, in order, so a test can assert that the
 * mode was set before the first `play` (the silent-switch rule).
 */

/** One call, written as `name` or `name:argument`, in the order the code made them. */
export const expoAudioCalls: string[] = [];

/** A player the stub made, so a test can read and change what the device would report. */
export interface StubPlayer {
    playing: boolean;
    loop: boolean;
    /** Make the next `play` throw, as a failing device would. */
    failPlay: boolean;
    /** Make `pause` throw, as a player the OS released would. */
    failPause: boolean;
    play(): void;
    pause(): void;
    seekTo(seconds: number): Promise<void>;
    remove(): void;
}

/** Every player made since the last reset. */
export const stubPlayers: StubPlayer[] = [];

/** What the mode promise does: settle by hand with `release()`, reject once with `failNext`, else resolve at once. */
export const modeGate: { held: boolean; failNext: boolean; release: () => void; pending: (() => void)[] } = {
    held: false,
    failNext: false,
    pending: [],
    release() {
        this.held = false;
        this.pending.splice(0).forEach((settle) => {
            settle();
        });
    },
};

/** Forget every call, player and hold. Call it in `beforeEach`. */
export function resetExpoAudio(): void {
    expoAudioCalls.length = 0;
    stubPlayers.length = 0;
    modeGate.held = false;
    modeGate.failNext = false;
    modeGate.pending.length = 0;
}

export function setAudioModeAsync(mode: Record<string, unknown>): Promise<void> {
    expoAudioCalls.push(`setAudioMode:${JSON.stringify(mode)}`);

    if (modeGate.failNext) {
        modeGate.failNext = false;

        return Promise.reject(new Error('the audio mode was refused'));
    }

    if (!modeGate.held) {
        return Promise.resolve();
    }

    return new Promise((resolve) => {
        modeGate.pending.push(resolve);
    });
}

export function createAudioPlayer(source: unknown): StubPlayer {
    expoAudioCalls.push(`createPlayer:${JSON.stringify(source)}`);

    const player: StubPlayer = {
        playing: false,
        loop: false,
        failPlay: false,
        failPause: false,
        play() {
            expoAudioCalls.push(`play:loop=${String(player.loop)}`);

            if (player.failPlay) {
                throw new Error('the device refused to play');
            }

            player.playing = true;
        },
        pause() {
            expoAudioCalls.push('pause');

            if (player.failPause) {
                throw new Error('the player was released');
            }

            player.playing = false;
        },
        remove() {
            expoAudioCalls.push('remove');
        },
        seekTo(seconds) {
            expoAudioCalls.push(`seekTo:${String(seconds)}`);

            return Promise.resolve();
        },
    };

    stubPlayers.push(player);

    return player;
}

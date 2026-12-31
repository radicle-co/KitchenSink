/**
 * A stand-in for `navigator.locks` with the browser's behaviour for exclusive locks: waiting requests are granted in
 * order, `steal` ends the holder's request with an `AbortError`, a `signal` ends a waiting one, and both together are
 * an error.
 */
interface Request {
    readonly name: string;
    readonly grant: () => void;
    readonly fail: (error: Error) => void;
}

const abortError = (): Error => new DOMException('The lock request was aborted', 'AbortError');

export function makeFakeLockManager() {
    const holders = new Map<string, Request>();
    const waiting: Request[] = [];

    const next = (name: string): void => {
        const index = waiting.findIndex((request) => request.name === name);

        if (holders.has(name) || index < 0) {
            return;
        }

        const [request] = waiting.splice(index, 1);

        if (request !== undefined) {
            holders.set(name, request);
            request.grant();
        }
    };

    const request = (
        name: string,
        options: { readonly steal?: boolean; readonly signal?: AbortSignal },
        callback: () => unknown,
    ): Promise<unknown> => {
        if (options.steal === true && options.signal !== undefined) {
            return Promise.reject(new DOMException('steal and signal', 'NotSupportedError'));
        }

        return new Promise((resolve, reject) => {
            const self: Request = {
                name,
                fail: reject,
                grant: () => {
                    void Promise.resolve()
                        .then(callback)
                        .then((value) => {
                            if (holders.get(name) === self) {
                                holders.delete(name);
                                next(name);
                            }

                            return resolve(value);
                        }, reject);
                },
            };

            options.signal?.addEventListener('abort', () => {
                const index = waiting.indexOf(self);

                if (index >= 0) {
                    waiting.splice(index, 1);
                    reject(abortError());
                }
            });

            if (options.steal === true) {
                holders.get(name)?.fail(abortError());
                holders.set(name, self);
                self.grant();
            } else {
                waiting.push(self);
                next(name);
            }
        });
    };

    return { request, isHeld: (name: string): boolean => holders.has(name), waitingCount: () => waiting.length };
}

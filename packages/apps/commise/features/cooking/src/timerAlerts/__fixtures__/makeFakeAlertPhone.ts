import type { AlertPermission, AlertPhone, AlertRef, PhoneAlert } from '../alertPhone.js';

type Call = 'permission' | 'ask' | 'openSettings' | 'list' | 'set' | 'cancel' | 'dismissAll' | 'removeAll';

/**
 * A phone in memory, with only what the library was read to do: the same id replaces, and an alert that comes while the
 * app is in front leaves the list. `failing` rejects a call, `held` keeps its answer back until released.
 */
export function makeFakeAlertPhone(start: AlertPermission = 'on') {
    const pending = new Map<string, PhoneAlert>();
    const shown: PhoneAlert[] = [];
    const calls: string[] = [];
    const failing = new Set<Call>();
    const held = new Map<Call, Promise<void>>();
    let permission = start;
    let received: ((alert: AlertRef) => void) | undefined;

    const answer = async <T>(call: Call, work: () => T): Promise<T> => {
        calls.push(call);
        await held.get(call);

        if (failing.has(call)) {
            throw new Error(`library says no: ${call}`);
        }

        return work();
    };

    const phone: AlertPhone = {
        permission: () => answer('permission', () => permission),
        ask: () =>
            answer('ask', () => {
                permission = 'on';
            }),
        openSettings: () => answer('openSettings', () => undefined),
        list: () => answer('list', () => [...pending.values()]),
        set: (alert) =>
            answer('set', () => {
                pending.set(alert.id, alert);
            }),
        cancel: (id) =>
            answer('cancel', () => {
                pending.delete(id);
            }),
        dismissAll: () =>
            answer('dismissAll', () => {
                shown.splice(0);
            }),
        removeAll: () =>
            answer('removeAll', () => {
                pending.clear();
                shown.splice(0);
            }),
        onTap: () => () => undefined,
        onReceived: (listener) => {
            received = listener;

            return () => undefined;
        },
    };

    return {
        phone,
        pending,
        shown,
        calls,
        failing,
        permit: (next: AlertPermission) => {
            permission = next;
        },
        /** Keeps the answers of `call` back. Returns the release. */
        hold: (call: Call) => {
            let release = (): void => undefined;

            held.set(call, new Promise<void>((resolve) => (release = resolve)));

            return () => {
                held.delete(call);
                release();
            };
        },
        /** The phone gives the alert now: shown when away, only reported when in front. */
        fire: (id: string, inFront: boolean) => {
            const alert = pending.get(id);

            if (alert === undefined) {
                return;
            }

            pending.delete(id);

            if (inFront) {
                received?.(alert);
            } else {
                shown.push(alert);
            }
        },
    };
}

import { describe, expect, it } from 'vitest';

import { handlerOf } from '../handlerOf.js';

class Routes {
    declare public readonly label: string;

    public list(): string {
        return 'listed';
    }
}

describe('handlerOf', () => {
    it('answers the same function the prototype holds, which is the one that carries the route metadata', () => {
        expect(handlerOf(Routes, 'list')).toBe(Object.getOwnPropertyDescriptor(Routes.prototype, 'list')?.value);
    });

    it('throws, naming the controller and the member, for a member that is not a method', () => {
        expect(() => handlerOf(Routes, 'label')).toThrow('Routes has no handler named label');
    });
});

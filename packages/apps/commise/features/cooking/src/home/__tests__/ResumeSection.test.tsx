import { fireEvent, render } from '@testing-library/react';
import { expect } from 'vitest';

import { describeResumeSection } from '../__fixtures__/describeResumeSection.js';

describeResumeSection({
    name: 'web',
    render,
    nameRole: 'button',
    drawsEveryForm: true,
    // From the keyboard: the menu's pointer path needs events jsdom does not make.
    openMenu: (trigger) => fireEvent.keyDown(trigger, { key: 'Enter' }),
    expectFocusOn: (element) => {
        expect(document.activeElement).toBe(element);
    },
});

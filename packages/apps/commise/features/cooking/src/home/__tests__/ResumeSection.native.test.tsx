import { render } from '@commise/ui/testing/tamagui';
import { fireEvent } from '@testing-library/react';
import { AccessibilityInfo } from 'react-native';
import { beforeEach, expect, vi } from 'vitest';

import { describeResumeSection } from '../__fixtures__/describeResumeSection.js';

// react-native-web answers that a screen reader runs, and a snackbar does not time out then.
beforeEach(() => {
    vi.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false);
});

beforeEach(() => {
    vi.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => undefined);
});

describeResumeSection({
    name: 'native',
    render,
    nameRole: 'link',
    drawsEveryForm: false,
    openMenu: (trigger) => fireEvent.click(trigger),
    expectFocusOn: (element) => {
        expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenLastCalledWith(element, 'focus');
    },
});

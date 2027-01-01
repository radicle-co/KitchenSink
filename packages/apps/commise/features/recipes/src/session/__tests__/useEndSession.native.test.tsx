import { render } from '@commise/ui/testing/tamagui';
import { AccessibilityInfo } from 'react-native';
import { beforeEach, vi } from 'vitest';

import { describeEndSession } from '../__fixtures__/describeEndSession.js';

// react-native-web answers that a screen reader runs, and a snackbar does not time out then.
beforeEach(() => {
    vi.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false);
});

describeEndSession('native', render);

/** The timer provider under the native config: the cases are shared with the web file (`timerProviderCases.tsx`). */
import { afterEach, describe } from 'vitest';
import { cleanup } from '@testing-library/react';

import { heldKeepAwakeTags } from '@commise/ui/testing/expo-keep-awake';

import { timerProviderCases } from './timerProviderCases.js';

afterEach(() => {
    cleanup();
    heldKeepAwakeTags.clear();
});

describe('TimerProvider (native)', () => {
    timerProviderCases(() => heldKeepAwakeTags.size);
});

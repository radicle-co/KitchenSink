import { baseConfig } from '@kitchensink/vitest';

/** Unit tier: `baseConfig` collects `__tests__` only. */
export default {
    ...baseConfig,
    test: { ...baseConfig.test },
};

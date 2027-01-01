/** `expo-localization` reads the region from a native module with no jsdom runtime. A suite mocks it to choose one. */
export const getLocales = () => [{ regionCode: 'US' }];
export const useLocales = getLocales;

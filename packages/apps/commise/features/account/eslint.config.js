import { createConfig } from '@kitchensink/eslint';

// Two projects: the check project, and the font-measuring fit tests with Node's types (tsconfig.fit.json says why).
const base = createConfig(['./tsconfig.json', './tsconfig.fit.json'], import.meta.dirname);
export default [...base];

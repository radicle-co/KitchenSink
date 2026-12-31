import { createConfig } from '@kitchensink/eslint';

// Two projects: the check project, and the Node scripts, which carry Node's types (`scripts/tsconfig.json` says why).
export default [...createConfig(['./tsconfig.json', './scripts/tsconfig.json'], import.meta.dirname)];

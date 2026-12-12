import { createConfig } from '@kitchensink/eslint';

// Two projects: the check project, and the Node scripts, which carry Node's types (`tsconfig.scripts.json` says why).
export default [...createConfig(['./tsconfig.json', './tsconfig.scripts.json'], import.meta.dirname)];

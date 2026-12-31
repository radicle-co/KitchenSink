import { createConfig } from '@kitchensink/eslint';

// Three projects: the check project, then the layout tests and the Node scripts, which carry Node's types.
export default [
    ...createConfig(['./tsconfig.json', './tsconfig.fit.json', './scripts/tsconfig.json'], import.meta.dirname),
];

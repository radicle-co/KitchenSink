// A dependency-cruiser finding needs the import that made it, or it has no line and counts as on every changed line.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { depcruiseEdgeSpecifier } from '../findingLocations.mjs';

const modules = [
    { source: 'app/esbuild.mjs', dependencies: [{ resolved: 'app/esbuild.mjs', module: 'esbuild' }] },
    { source: 'app/a.ts', dependencies: [{ resolved: 'app/b.ts', module: './b.js' }] },
];

test('a module whose import resolves to itself gives the specifier it wrote', () => {
    const violation = { type: 'cycle', from: 'app/esbuild.mjs', to: 'app/esbuild.mjs' };

    assert.equal(depcruiseEdgeSpecifier(violation, modules, 'app/esbuild.mjs'), 'esbuild');
});

test('a violation about a whole module has no specifier', () => {
    const violation = { type: 'module', from: 'app/a.ts', to: 'app/a.ts' };

    assert.equal(depcruiseEdgeSpecifier(violation, modules, 'app/a.ts'), null);
});

test('an ordinary edge gives the specifier the file wrote', () => {
    const violation = { type: 'dependency', from: 'app/a.ts', to: 'app/b.ts' };

    assert.equal(depcruiseEdgeSpecifier(violation, modules, 'app/a.ts'), './b.js');
});

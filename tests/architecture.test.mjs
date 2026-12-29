import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MODULES_DIR = path.resolve(__dirname, '../src/modules');

async function walkFiles(dir) {
  const out = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walkFiles(full)));
    else if (entry.name.endsWith('.mjs')) out.push(full);
  }
  return out;
}

function extractImports(source) {
  const results = [];
  const regex = /(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;
  let match;
  while ((match = regex.exec(source)) !== null) {
    results.push(match[1]);
  }
  return results;
}

function moduleNameOf(filePath) {
  const rel = path.relative(MODULES_DIR, filePath);
  const parts = rel.split(path.sep);
  return parts.length >= 2 ? parts[0] : null;
}

test('Modular Monolith: every module exposes an index.mjs public facade', async () => {
  const entries = await readdir(MODULES_DIR, { withFileTypes: true });
  const moduleDirs = entries.filter((e) => e.isDirectory()).map((e) => e.name);
  assert.ok(moduleDirs.length >= 7, 'Expected at least 7 domain modules');

  for (const mod of moduleDirs) {
    const files = await readdir(path.join(MODULES_DIR, mod));
    assert.ok(files.includes('index.mjs'), `Module "${mod}" must expose index.mjs`);
  }
});

test('Modular Monolith: no cross-module imports into /internal/ files', async () => {
  const files = await walkFiles(MODULES_DIR);
  const violations = [];

  for (const file of files) {
    const owner = moduleNameOf(file);
    const content = await readFile(file, 'utf8');
    const imports = extractImports(content);

    for (const spec of imports) {
      if (!spec.startsWith('.')) continue;
      const target = path.resolve(path.dirname(file), spec);
      if (!target.startsWith(MODULES_DIR)) continue;

      const targetModule = moduleNameOf(target);
      if (targetModule && targetModule !== owner) {
        const relInsideTarget = path.relative(path.join(MODULES_DIR, targetModule), target);
        if (relInsideTarget.startsWith('internal')) {
          violations.push(`${owner} (${path.basename(file)}) illegally imports ${targetModule}/${relInsideTarget}`);
        }
      }
    }
  }

  assert.deepEqual(violations, [], `Architecture boundary violations found:\n${violations.join('\n')}`);
});

test('Modular Monolith: no circular dependencies between modules', async () => {
  const files = await walkFiles(MODULES_DIR);
  const graph = new Map();

  for (const file of files) {
    const owner = moduleNameOf(file);
    if (!owner) continue;
    if (!graph.has(owner)) graph.set(owner, new Set());
    const content = await readFile(file, 'utf8');
    for (const spec of extractImports(content)) {
      if (!spec.startsWith('.')) continue;
      const target = path.resolve(path.dirname(file), spec);
      if (!target.startsWith(MODULES_DIR)) continue;
      const targetModule = moduleNameOf(target);
      if (targetModule && targetModule !== owner) {
        graph.get(owner).add(targetModule);
      }
    }
  }

  const visiting = new Set();
  const visited = new Set();
  const cycles = [];

  function dfs(node, trail) {
    visiting.add(node);
    for (const next of graph.get(node) || []) {
      if (visiting.has(next)) {
        cycles.push([...trail, next].join(' -> '));
      } else if (!visited.has(next)) {
        dfs(next, [...trail, next]);
      }
    }
    visiting.delete(node);
    visited.add(node);
  }

  for (const mod of graph.keys()) {
    if (!visited.has(mod)) dfs(mod, [mod]);
  }

  assert.deepEqual(cycles, [], `Circular module dependencies found:\n${cycles.join('\n')}`);
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const publicDir = path.join(__dirname, '..', 'public');
const htmlFiles = fs.readdirSync(publicDir).filter((name) => name.endsWith('.html'));

for (const name of htmlFiles) {
  test(`HTML sin IDs duplicados: ${name}`, () => {
    const html = fs.readFileSync(path.join(publicDir, name), 'utf8');
    const ids = Array.from(html.matchAll(/\bid="([^"]+)"/g), (match) => match[1]);
    const duplicated = ids.filter((id, index) => ids.indexOf(id) !== index);
    assert.deepEqual(duplicated, [], `IDs duplicados en ${name}: ${duplicated.join(', ')}`);
  });
}

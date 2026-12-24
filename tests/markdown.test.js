'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { renderMarkdown } = require('../src/markdown');

test('markdown: títulos, párrafos, negritas, código y listas', () => {
  const html = renderMarkdown([
    '# Título principal',
    '',
    'Texto con **negritas** y `código` en línea.',
    '',
    '- primero',
    '- segundo',
    '',
    '1. uno',
    '2. dos',
    '',
    '---',
    ''
  ].join('\n'));
  assert.match(html, /^<h1>Título principal<\/h1>/);
  assert.match(html, /<p>Texto con <strong>negritas<\/strong> y <code>código<\/code> en línea\.<\/p>/);
  assert.match(html, /<ul><li>primero<\/li><li>segundo<\/li><\/ul>/);
  assert.match(html, /<ol><li>uno<\/li><li>dos<\/li><\/ol>/);
  assert.match(html, /<hr>/);
});

test('markdown: escapa HTML y rechaza enlaces peligrosos', () => {
  const html = renderMarkdown([
    '![imagen](x) <script>alert(1)</script>',
    '',
    '```',
    '<img src=x onerror=alert(1)>',
    '```',
    '',
    '[BotFather](https://t.me/BotFather) y [malo](javascript:alert(1))'
  ].join('\n'));
  assert.doesNotMatch(html, /<script>/);
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /<pre><code>&lt;img src=x onerror=alert\(1\)&gt;<\/code><\/pre>/);
  assert.match(html, /<a href="https:\/\/t\.me\/BotFather" target="_blank" rel="noopener">BotFather<\/a>/);
  assert.doesNotMatch(html, /javascript:/);
  assert.match(html, /y malo/);
});

test('markdown: párrafos multilínea y documento vacío', () => {
  assert.equal(renderMarkdown(''), '');
  assert.equal(renderMarkdown('uno\ndos\n\ntres'), '<p>uno dos</p>\n<p>tres</p>');
});

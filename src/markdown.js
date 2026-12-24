'use strict';

function escapeHtml(value) {
  return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
}

function renderInline(text) {
  let value = escapeHtml(text);
  const code = [];
  value = value.replace(/`([^`\n]+)`/g, (match, chunk) => {
    code.push('<code>' + chunk + '</code>');
    return '\u0000' + (code.length - 1) + '\u0000';
  });
  value = value.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  value = value.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (match, label, url) => {
    if (!/^(https?:\/\/|\/|#)/.test(url)) return label;
    return '<a href="' + url + '" target="_blank" rel="noopener">' + label + '</a>';
  });
  value = value.replace(/\u0000(\d+)\u0000/g, (match, index) => code[Number(index)]);
  return value;
}

function renderMarkdown(source) {
  const lines = String(source === null || source === undefined ? '' : source)
    .replace(/\r\n?/g, '\n')
    .split('\n');
  const out = [];
  let paragraph = [];
  let listType = null;
  let listItems = [];
  let codeLines = null;

  function flushParagraph() {
    if (!paragraph.length) return;
    out.push('<p>' + renderInline(paragraph.join(' ')) + '</p>');
    paragraph = [];
  }

  function flushList() {
    if (!listType) return;
    out.push('<' + listType + '>' + listItems.map((item) => '<li>' + renderInline(item) + '</li>').join('') + '</' + listType + '>');
    listType = null;
    listItems = [];
  }

  function flushAll() {
    flushParagraph();
    flushList();
  }

  for (const raw of lines) {
    if (codeLines !== null) {
      if (/^```\s*$/.test(raw)) {
        out.push('<pre><code>' + escapeHtml(codeLines.join('\n')) + '</code></pre>');
        codeLines = null;
      } else {
        codeLines.push(raw);
      }
      continue;
    }
    if (/^```/.test(raw)) {
      flushAll();
      codeLines = [];
      continue;
    }
    if (!raw.trim()) {
      flushAll();
      continue;
    }
    const heading = /^(#{1,4})\s+(.*?)\s*#*\s*$/.exec(raw);
    if (heading) {
      flushAll();
      const level = heading[1].length;
      out.push('<h' + level + '>' + renderInline(heading[2]) + '</h' + level + '>');
      continue;
    }
    if (/^\s*(?:-{3,}|\*{3,})\s*$/.test(raw)) {
      flushAll();
      out.push('<hr>');
      continue;
    }
    const unordered = /^\s*[-*]\s+(.*)$/.exec(raw);
    const ordered = /^\s*\d+\.\s+(.*)$/.exec(raw);
    if (unordered || ordered) {
      flushParagraph();
      const type = unordered ? 'ul' : 'ol';
      if (listType && listType !== type) flushList();
      if (!listType) listType = type;
      listItems.push((unordered || ordered)[1]);
      continue;
    }
    flushList();
    paragraph.push(raw.trim());
  }

  if (codeLines !== null) out.push('<pre><code>' + escapeHtml(codeLines.join('\n')) + '</code></pre>');
  flushAll();
  return out.join('\n');
}

module.exports = { renderMarkdown, renderInline, escapeHtml };

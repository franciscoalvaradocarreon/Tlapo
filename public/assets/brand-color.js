(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.TlapoBrandColor = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var HEX_RE = /^#[0-9a-f]{6}$/i;

  function normalize(value) {
    if (typeof value !== 'string') return null;
    var text = value.trim().toLowerCase();
    return HEX_RE.test(text) ? text : null;
  }

  function parse(value) {
    var hex = normalize(value);
    if (!hex) return null;
    return {
      r: parseInt(hex.slice(1, 3), 16),
      g: parseInt(hex.slice(3, 5), 16),
      b: parseInt(hex.slice(5, 7), 16)
    };
  }

  function toHex(color) {
    function channel(value) {
      return Math.round(value).toString(16).padStart(2, '0');
    }
    return '#' + channel(color.r) + channel(color.g) + channel(color.b);
  }

  function mix(a, b, t) {
    return {
      r: Math.round(a.r + (b.r - a.r) * t),
      g: Math.round(a.g + (b.g - a.g) * t),
      b: Math.round(a.b + (b.b - a.b) * t)
    };
  }

  function linearChannel(value) {
    var channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);
  }

  function luminance(color) {
    var parsed = typeof color === 'string' ? parse(color) : color;
    if (!parsed) return null;
    return 0.2126 * linearChannel(parsed.r) + 0.7152 * linearChannel(parsed.g) + 0.0722 * linearChannel(parsed.b);
  }

  function contrastColors(a, b) {
    var first = typeof a === 'string' ? parse(a) : a;
    var second = typeof b === 'string' ? parse(b) : b;
    if (!first || !second) return null;
    var high = Math.max(luminance(first), luminance(second));
    var low = Math.min(luminance(first), luminance(second));
    return (high + 0.05) / (low + 0.05);
  }

  function contrast(a, b) {
    var value = contrastColors(a, b);
    return value === null ? null : Math.round(value * 100) / 100;
  }

  function ensureContrast(base, backgrounds, direction, target) {
    if (backgrounds.every(function (bg) { return contrastColors(base, bg) >= target; })) return base;
    var edge = direction === 'lighten' ? { r: 255, g: 255, b: 255 } : { r: 0, g: 0, b: 0 };
    if (!backgrounds.every(function (bg) { return contrastColors(edge, bg) >= target; })) return base;
    var low = 0;
    var high = 1;
    for (var i = 0; i < 24; i += 1) {
      var mid = (low + high) / 2;
      var candidate = mix(base, edge, mid);
      if (backgrounds.every(function (bg) { return contrastColors(candidate, bg) >= target; })) high = mid;
      else low = mid;
    }
    return mix(base, edge, high);
  }

  function palette(value, theme) {
    var normalized = normalize(value);
    var base = parse(normalized);
    if (!base) return null;
    var dark = theme === 'dark';
    if (normalized === '#a2381f') {
      return dark
        ? {
            '--accent': '#df8d6b',
            '--accent-strong': '#efa98b',
            '--accent-soft': 'rgba(223, 141, 107, 0.14)',
            '--accent-line': 'rgba(223, 141, 107, 0.35)',
            '--selection': 'rgba(223, 141, 107, 0.28)',
            '--ticket-margin': 'rgba(223, 141, 107, 0.22)'
          }
        : {
            '--accent': '#a2381f',
            '--accent-strong': '#872d18',
            '--accent-soft': 'rgba(162, 56, 31, 0.08)',
            '--accent-line': 'rgba(162, 56, 31, 0.25)',
            '--selection': 'rgba(162, 56, 31, 0.18)',
            '--ticket-margin': 'rgba(162, 56, 31, 0.16)'
          };
    }
    var backgrounds = dark
      ? [parse('#211c15'), parse('#17140f')]
      : [parse('#fffdf9'), parse('#f2eee5')];
    var accent = ensureContrast(base, backgrounds, dark ? 'lighten' : 'darken', 4.5);
    var strongEdge = dark ? { r: 255, g: 255, b: 255 } : { r: 0, g: 0, b: 0 };
    var strong = mix(accent, strongEdge, 0.16);
    var rgb = Math.round(base.r) + ', ' + Math.round(base.g) + ', ' + Math.round(base.b);
    return {
      '--accent': toHex(accent),
      '--accent-strong': toHex(strong),
      '--accent-soft': 'rgba(' + rgb + ', ' + (dark ? '0.14' : '0.08') + ')',
      '--accent-line': 'rgba(' + rgb + ', ' + (dark ? '0.35' : '0.25') + ')',
      '--selection': 'rgba(' + rgb + ', ' + (dark ? '0.28' : '0.18') + ')',
      '--ticket-margin': 'rgba(' + rgb + ', ' + (dark ? '0.22' : '0.16') + ')'
    };
  }

  return {
    normalize: normalize,
    palette: palette,
    contrast: contrast
  };
});

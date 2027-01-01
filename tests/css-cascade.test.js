const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const stripComments = css => css.replace(/\/\*[\s\S]*?\*\//g, '');

// styles.css has no @layer: source order is the cascade layering, and
// polish.css wins equal-specificity ties only because index.html loads it
// second. The layer map and z-index scale live in the styles.css header.
test('index.html loads styles.css before polish.css', () => {
  const html = read('index.html');
  const styles = html.indexOf('styles.css');
  const polish = html.indexOf('polish.css');
  assert.ok(styles !== -1 && polish !== -1, 'both stylesheets are linked');
  assert.ok(styles < polish, 'polish.css must load after styles.css');
});

// Preludes of top-level rules only; rules inside @media/@supports/@keyframes
// are conditional variants, not duplicates of the top-level rule.
function topLevelSelectors(css) {
  const selectors = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (ch === '{') {
      if (depth === 0) selectors.push(css.slice(start, i).trim().replace(/\s+/g, ' '));
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) start = i + 1;
    } else if (ch === ';' && depth === 0) {
      start = i + 1;
    }
  }
  assert.equal(depth, 0, 'balanced braces');
  return selectors;
}

// Selectors already deduped to a single top-level rule. Re-adding a second
// rule for one of these reopens the cascade-order question the merge closed;
// extend the existing rule or document the split in the header instead.
// body x3 / html, body x3 / .settings-drawer x2 are intentional layer
// splits, explained in the styles.css header.
const EXPECTED_COUNTS = {
  '*': 1,
  html: 1,
  body: 3,
  'html, body': 3,
  button: 1,
  'button, input, select, textarea': 1,
  '.mono': 1,
  '.topbar': 1,
  '.toast': 1,
  '.settings-drawer': 2,
  '.settings-drawer.open': 1
};

test('deduped selectors stay deduped in styles.css', () => {
  const selectors = topLevelSelectors(stripComments(read('styles.css')));
  for (const [selector, expected] of Object.entries(EXPECTED_COUNTS)) {
    const actual = selectors.filter(s => s === selector).length;
    assert.equal(actual, expected, `${selector}: expected ${expected} top-level rule(s), found ${actual}`);
  }
});

test('documented z-index scale matches the declarations', () => {
  const styles = read('styles.css');
  const header = styles.slice(0, styles.indexOf('*/') + 2);
  const documented = [...header.matchAll(/^\s*\*\s+(\d+)\s{2,}/gm)].map(m => Number(m[1]));
  const declared = [...`${stripComments(styles)}\n${stripComments(read('polish.css'))}`
    .matchAll(/z-index:\s*(-?\d+)/g)].map(m => Number(m[1]));
  const scale = values => [...new Set(values)].sort((a, b) => a - b);
  assert.deepEqual(scale(declared), scale(documented),
    'every z-index value must be on the scale documented in the styles.css header');
});

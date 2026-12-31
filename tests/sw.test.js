const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../sw.js'), 'utf8');

function worker(cached) {
  const context = vm.createContext({
    self: { addEventListener() {} },
    caches: { open: async () => ({ match: async () => cached }) },
    Response
  });
  vm.runInContext(source, context);
  return context;
}

test('repeat navigation returns cached shell while network is still pending', async () => {
  const cached = new Response('saved shell');
  const context = worker(cached);
  let networkRead = false;
  const pendingNetwork = { then() { networkRead = true; } };
  // Let the cache's microtasks finish without resolving the network at all.
  let result;
  context.navigationCacheFirst(pendingNetwork).then(value => { result = value; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(networkRead, false);
  assert.equal(result, cached);
});

test('navigation without a cached shell uses a successful network response', async () => {
  const fresh = new Response('fresh shell');
  assert.equal(await worker().navigationCacheFirst(Promise.resolve(fresh)), fresh);
});

test('navigation without cache fails cleanly on offline or HTTP errors', async () => {
  for (const response of [null, new Response('unavailable', { status: 503 })]) {
    const result = await worker().navigationCacheFirst(Promise.resolve(response));
    assert.equal(result.type, 'error');
  }
});

// The precached shell and the page must agree exactly: an asset index.html
// loads but APP_SHELL misses (or versions differently) can keep serving a
// stale cached copy after a release, e.g. an old calc.js salary formula.
test('APP_SHELL matches the local assets index.html loads, with release versions', () => {
  const release = require('../release.json');
  const key = `${release.version}-b${release.build}`;
  const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');

  const shellBlock = source.match(/const APP_SHELL = \[([\s\S]*?)\];/);
  assert.ok(shellBlock, 'APP_SHELL list not found in sw.js');
  const shell = [...shellBlock[1].matchAll(/'([^']*)'/g)].map(m => m[1].replace(/^\.\//, ''));
  assert.deepEqual(shell.filter((entry, i) => shell.indexOf(entry) !== i), [], 'duplicate APP_SHELL entries');

  const loaded = [...new Set(
    [...html.matchAll(/\b(?:src|href)="([^"]+)"/g)]
      .map(m => m[1].replace(/^\.\//, ''))
      .filter(url => !/^(?:[a-z][a-z\d+.-]*:)?\/\//i.test(url) && !/^(?:data:|#)/.test(url))
  )];

  const missing = loaded.filter(url => !shell.includes(url));
  assert.deepEqual(missing, [], 'assets loaded by index.html but missing from APP_SHELL');

  // Precached on purpose although index.html does not reference them:
  // the navigation document itself and the header icons app.js swaps in.
  const shellOnly = ['', 'index.html', 'icon-header-copper.png', 'icon-header-teal.png'];
  const unexpected = shell.filter(entry => !loaded.includes(entry) && !shellOnly.includes(entry));
  assert.deepEqual(unexpected, [], 'APP_SHELL entries index.html does not load');

  // Every script/style must carry the release key scripts/release.cjs
  // rewrites, otherwise a release bump would not bust its cache.
  for (const url of loaded.filter(url => /\.(?:js|css)(?:\?|$)/.test(url))) {
    assert.ok(url.endsWith(`?v=${key}`), `${url} is not versioned with ?v=${key}`);
  }
  assert.ok(source.includes(`const CACHE_NAME = 'attendance-shell-${key}';`), 'CACHE_NAME does not match release.json');
});

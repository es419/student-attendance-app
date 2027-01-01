// Stage 9 hardening guards. Static checks only: they read the shipped files
// as text (no live Supabase/Telegram) and fail when the pieces that must
// agree -- CSP hashes vs inline scripts, app vs bot link-code shape, bot
// constants vs the rate-limit migration -- drift apart.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const html = read('index.html');
const appSource = read('app.js');
const botSource = read('supabase/functions/attendance-telegram/index.ts');
const migration = read('supabase/migrations/20270101_telegram_link_rate_limit.sql');

function cspDirectives() {
  const meta = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
  assert.ok(meta, 'index.html must carry a CSP meta tag');
  const directives = {};
  for (const part of meta[1].split(';')) {
    const [name, ...values] = part.trim().split(/\s+/).filter(Boolean);
    if (name) directives[name] = values;
  }
  return directives;
}

test('CSP: scripts are self + inline hashes, never unsafe-inline/eval', () => {
  const csp = cspDirectives();
  assert.deepEqual(csp['default-src'], ["'self'"]);
  assert.ok(csp['script-src'].includes("'self'"));
  assert.ok(!csp['script-src'].includes("'unsafe-inline'"));
  assert.ok(!csp['script-src'].includes("'unsafe-eval'"));
  assert.deepEqual(csp['object-src'], ["'none'"]);
  assert.deepEqual(csp['base-uri'], ["'self'"]);
  assert.deepEqual(csp['form-action'], ["'self'"]);
  assert.deepEqual(csp['frame-src'], ["'none'"]);
  // frame-ancestors is ignored in a <meta> CSP; listing it only adds noise.
  assert.equal(csp['frame-ancestors'], undefined);
});

test('CSP: every inline script is allow-listed by its exact hash', () => {
  const csp = cspDirectives();
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.ok(inline.length > 0, 'expected the theme/SW inline scripts');
  for (const body of inline) {
    const hash = 'sha256-' + crypto.createHash('sha256').update(body, 'utf8').digest('base64');
    assert.ok(
      csp['script-src'].includes(`'${hash}'`),
      `inline script hash ${hash} missing from script-src (edited the inline script? update the CSP)`
    );
  }
  // And no stale hashes for scripts that no longer exist.
  const hashes = csp['script-src'].filter((v) => v.startsWith("'sha256-"));
  assert.equal(hashes.length, inline.length);
});

test('CSP: network/images/fonts stay local except the Supabase project', () => {
  const csp = cspDirectives();
  // REST/Auth over https, Realtime over wss -- same project as app.js.
  const supabaseUrl = appSource.match(/const SUPABASE_URL = 'https:\/\/([^']+)'/)[1];
  assert.ok(csp['connect-src'].includes("'self'"));
  assert.ok(csp['connect-src'].includes(`https://${supabaseUrl}`));
  assert.ok(csp['connect-src'].includes(`wss://${supabaseUrl}`));
  // The browser never talks to Telegram; the bot is server-side.
  assert.ok(!csp['connect-src'].some((v) => v.includes('telegram')));
  assert.deepEqual(csp['font-src'], ["'self'"]);
  assert.deepEqual(csp['worker-src'], ["'self'"]);
  assert.deepEqual(csp['manifest-src'], ["'self'"]);
  // data:/blob: images for export previews; Excel/PDF downloads are blob URLs.
  assert.ok(csp['img-src'].includes('data:') && csp['img-src'].includes('blob:'));
  // Inline style attributes exist (index.html + app.js-generated bar widths),
  // so style-src still needs 'unsafe-inline'. Scripts must not (see above).
  assert.ok(csp['style-src'].includes("'unsafe-inline'"));
});

test('password reset: generic reply, recovery return handled in the app', () => {
  assert.ok(html.includes('id="authForgotPassword"'));
  assert.ok(appSource.includes('resetPasswordForEmail(email, { redirectTo })'));
  assert.ok(appSource.includes('window.location.origin + window.location.pathname'));
  // The success text must not reveal whether the account exists.
  assert.ok(appSource.includes('אם קיים חשבון עם האימייל הזה'));
  assert.ok(appSource.includes("event === 'PASSWORD_RECOVERY'"));
  assert.ok(appSource.includes('auth.updateUser({ password })'));
});

test('telegram link code: 12 chars, same alphabet in app and bot', () => {
  const alphabetOf = (source) =>
    source.match(/TELEGRAM_LINK_CODE_ALPHABET = ['"]([A-Z0-9]+)['"]/)[1];
  const lengthOf = (source) =>
    Number(source.match(/TELEGRAM_LINK_CODE_LENGTH = (\d+)/)[1]);
  assert.equal(alphabetOf(appSource), alphabetOf(botSource));
  assert.equal(alphabetOf(appSource).length, 32);
  assert.equal(lengthOf(appSource), 12);
  assert.equal(lengthOf(botSource), 12);
  // The bot only accepts exactly that shape (old 8-char codes are rejected;
  // they expire after 10 minutes and can be regenerated in the app).
  assert.ok(botSource.includes(`([${alphabetOf(botSource)}]{12})`));
});

test('telegram rate limit: bot constants match the migration', () => {
  const maxFailures = Number(botSource.match(/TELEGRAM_LINK_MAX_FAILURES = (\d+)/)[1]);
  const windowMinutes = Number(botSource.match(/TELEGRAM_LINK_WINDOW_MINUTES = (\d+)/)[1]);
  assert.equal(maxFailures, 5);
  assert.equal(windowMinutes, 15);
  assert.ok(migration.includes(`>= ${maxFailures}`));
  assert.ok(migration.includes(`interval '${windowMinutes} minutes'`));
  assert.ok(botSource.includes('telegram_link_blocked_until'));
  assert.ok(botSource.includes('telegram_record_link_failure'));
  // Idempotent and service-role only: RLS on, no policies, no anon/authenticated.
  assert.ok(migration.includes('create table if not exists public.telegram_link_attempts'));
  assert.ok(migration.includes('enable row level security'));
  assert.ok(!/create policy/i.test(migration));
  assert.ok(migration.includes('revoke all on table public.telegram_link_attempts from anon, authenticated'));
  assert.ok(migration.includes('grant execute on function public.telegram_record_link_failure(text) to service_role'));
});

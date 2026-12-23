'use strict';
// Offline. All writes, including pushes, stay in disposable repositories.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'flabs test '));
const A = path.join(tmp, 'เครื่องหนึ่ง');
const B = path.join(tmp, 'second');
const remote = path.join(tmp, 'remote.git');
process.env.USERPROFILE = process.env.HOME = tmp;
process.env.GIT_CONFIG_NOSYSTEM = '1';
process.env.GIT_CONFIG_GLOBAL = path.join(tmp, 'no-global-config');
for (const k of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE', 'GIT_COMMON_DIR']) delete process.env[k];
const scripts = '../../plugins/flabs-knowledge/skills/global-knowledge/scripts/';
const cli = require.resolve(scripts + 'gk.cjs');
const hook = require.resolve('../../plugins/flabs-knowledge/hooks/run.cjs');
const { repo, notes, rank, config } = require(scripts + 'vault.cjs');
const { queue, queueFile, push, pull, locked } = require(scripts + 'sync.cjs');
const { save, check } = require(scripts + 'capture.cjs');
assert.equal(config, path.join(tmp, '.config', 'flabs-knowledge'));
after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }));
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();
function commit(cwd, file, body) {
  fs.mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
  fs.writeFileSync(path.join(cwd, file), body);
  git(cwd, 'add', '--', file);
  git(
    cwd,
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.invalid',
    'commit',
    '-m',
    'local test',
  );
  return git(cwd, 'rev-parse', 'HEAD');
}
const run = (file, args, input) =>
  JSON.parse(
    execFileSync(process.execPath, [file, ...args], {
      cwd: tmp,
      input: JSON.stringify(input || {}),
      encoding: 'utf8',
      stdio: 'pipe',
    }),
  );
const note = 'Knowledge/Demo/Test.md';
git(tmp, 'init', '--bare', '--initial-branch=main', remote);
git(tmp, 'clone', remote, A);
commit(A, note, '---\nverified_on: 2026-01-02\nscope: project\n---\n# ระบบ\nTest evidence 42\n');
commit(A, 'Knowledge/Daily or Hourly Updates/news.md', 'obsolete-keyword');
git(A, 'push', 'origin', 'main');
git(tmp, 'clone', remote, B);
const localOnly = (db) =>
  assert.equal(
    db.text('remote', 'get-url', 'origin').replaceAll('\\', '/'),
    remote.replaceAll('\\', '/'),
  );
const a = repo(A),
  b = repo(B);
run(cli, ['setup', A]);

test('query committed notes by path and Thai text, exclude private and archived data', () => {
  fs.writeFileSync(path.join(A, 'Knowledge/private.md'), 'untracked-only');
  try {
    assert.equal(run(cli, ['search', 'ระบบ Test'])[0].path, note);
    assert.equal(run(cli, ['read', note, '6', '6']).lines[0][1], 'Test evidence 42');
    assert.deepEqual(run(cli, ['search', 'untracked-only']), []);
    assert.deepEqual(rank(notes(a), 'obsolete-keyword'), []);
    assert.equal(run(cli, ['search', '--archive', 'obsolete-keyword'])[0].archive, true);
    assert.throws(() => notes(a, '../.git/config'));
    assert.throws(() => run(cli, ['read', note, '1', '200']));
    assert.throws(() => pull(a, localOnly), /clean/);
  } finally {
    fs.unlinkSync(path.join(A, 'Knowledge/private.md'));
  }
});
test('a validated local draft is idempotent and isolated by session', () => {
  const data = {
    title: 'RLS',
    subject: 'Test',
    finding: 'Checked',
    evidence: 'sample',
    scope: 'project',
    status: 'verified',
    verified_on: '2026-01-02',
  };
  const file = save(data, 'xyz');
  assert.equal(file, save(data, 'xyz'));
  assert.equal(check('xyz'), 1);
  assert.equal(check('other'), 0);
  assert.throws(() => save({ ...data, finding: 'password=example' }, 'xyz'));
  assert.throws(() => save({ ...data, verified_on: null }, 'xyz'));
  assert.throws(() => save({ ...data, transcript: 'do not copy' }, 'xyz'));
  assert.deepEqual(
    run(hook, [], {
      hook_event_name: 'Stop',
      session_id: 'xyz',
      last_assistant_message: 'secret=never-store',
    }),
    {},
  );
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /never-store/);
  assert.match(
    run(hook, [], { hook_event_name: 'SessionStart', source: 'startup' }).hookSpecificOutput
      .additionalContext,
    /global-knowledge/,
  );
  fs.appendFileSync(file, ' ');
  assert.ok(run(hook, [], { hook_event_name: 'Stop', session_id: 'xyz' }).systemMessage);
});
test('queue only the approved commit, preserve queue on wrong remote, sync both directions', () => {
  assert.equal(push(a), 'Nothing queued');
  let sha = commit(A, note, 'new result 23');
  assert.throws(() => queue(a, sha.slice(0, 8)));
  queue(a, sha);
  assert.throws(() => push(a), /connect/);
  assert.ok(fs.existsSync(queueFile));
  assert.match(push(a, localOnly), /^Published/);
  assert.match(pull(b, localOnly), /^Updated/);
  assert.equal(b.text('rev-parse', 'HEAD'), sha);
  sha = commit(B, note, 'new result 24');
  queue(b, sha);
  assert.throws(() => push(a, localOnly), /approval/i);
  push(b, localOnly);
  pull(a, localOnly);
  assert.equal(a.text('rev-parse', 'HEAD'), sha);
  assert.equal(pull(a, localOnly), 'Current');
  assert.throws(() => locked(() => locked(() => true)), /EEXIST/);
});
test('do not overwrite diverged work, push secrets or accept code changes', () => {
  const local = commit(A, note, 'my changes');
  queue(a, local);
  const other = commit(B, note, 'different changes');
  git(B, 'push', 'origin', 'main');
  assert.throws(() => push(a, localOnly), /Remote changed/);
  assert.throws(() => pull(a, localOnly), /diverged/);
  assert.equal(a.text('rev-parse', 'HEAD'), local);
  assert.equal(git(tmp, '--git-dir=' + remote, 'rev-parse', 'main'), other);
  assert.ok(fs.existsSync(queueFile));
  run(cli, ['unqueue']);
  assert.throws(() => queue(a, commit(A, note, 'api_key: sample-not-real')), /sensitive/);
  assert.throws(() => queue(b, commit(B, 'plugins/sample.js', '0')), /Markdown/);
  git(B, 'push', 'origin', 'main');
  const C = path.join(tmp, 'third');
  git(tmp, 'clone', remote, C);
  commit(B, 'tools/new-code.js', '1');
  git(B, 'push', 'origin', 'main');
  assert.throws(() => pull(repo(C), localOnly), /Markdown/);
  assert.ok(!fs.existsSync(path.join(C, 'tools/new-code.js')));
});
test('reject oversized notes before queueing or updating another checkout', () => {
  const c = path.join(tmp, 'size');
  git(tmp, 'clone', remote, c);
  const d = path.join(tmp, 'reader');
  git(tmp, 'clone', remote, d);
  const rev = commit(c, 'Knowledge/large.md', 'x'.repeat(1024 * 1024 + 1));
  assert.throws(() => queue(repo(c), rev), /Oversized/);
  git(c, 'push', 'origin', 'main');
  assert.throws(() => pull(repo(d), localOnly), /Oversized/);
  assert.ok(!fs.existsSync(path.join(d, 'Knowledge/large.md')));
});
test('custom folder and branch round trip, pin mismatch preserves queue and disconnect stops automation', () => {
  const { connect, disconnect, required, mode, setMode } = require(scripts + 'profile.cjs');
  const dest = path.join(tmp, 'personal.git');
  const left = path.join(tmp, 'left'),
    right = path.join(tmp, 'right');
  git(tmp, 'init', '--bare', '--initial-branch=trunk', dest);
  git(tmp, 'clone', dest, left);
  const file = 'My Docs/ภาษาไทย.md';
  commit(left, file, 'first');
  git(left, 'push', 'origin', 'trunk');
  git(tmp, 'clone', dest, right);
  const db = repo(left, 'My Docs'),
    reader = repo(right, 'My Docs');
  const pin = { repository: 'owner/notes', repositoryId: 470, branch: 'trunk' };
  const verifyLocal = (target) => {
    assert.equal(
      target.text('remote', 'get-url', 'origin').replaceAll('\\', '/'),
      dest.replaceAll('\\', '/'),
    );
    return pin;
  };
  connect(db, pin.repository, verifyLocal);
  assert.equal(mode(db), 'manual');
  assert.equal(setMode(db, 'reviewed'), 'reviewed');
  assert.throws(() => required(reader), /match/);
  const hash = commit(left, file, 'second');
  queue(db, hash);
  assert.throws(() => disconnect(db), /Unqueue/);
  assert.throws(
    () =>
      push(db, () => {
        throw Error('identity changed');
      }),
    /identity/,
  );
  assert.ok(fs.existsSync(queueFile));
  assert.match(push(db, verifyLocal), /Published/);
  assert.match(pull(reader, verifyLocal), /Updated/);
  assert.equal(notes(reader)[0].body, 'second');
  disconnect(db);
  assert.equal(mode(db), 'manual');
  assert.throws(() => pull(db), /connect/i);
});
test('binary notes and hidden folders are excluded from sync', () => {
  const e = path.join(tmp, 'binary');
  git(tmp, 'clone', remote, e);
  assert.throws(() => queue(repo(e), commit(e, 'Knowledge/binary.md', 'a\0b')), /Binary/);
  assert.throws(() => queue(repo(e), commit(e, 'Knowledge/_drafts/test.md', 'private')), /Markdown/);
});

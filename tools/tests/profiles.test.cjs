'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-profiles-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }));
const scripts = path.resolve(__dirname, '../../plugins/flabs-knowledge/skills/global-knowledge/scripts');
const cli = path.join(scripts, 'gk.cjs');
const homeFor = (name) => path.join(tmp, name);
function user(name) {
  const home = homeFor(name);
  fs.mkdirSync(home, { recursive: true });
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: path.join(tmp, 'unused'),
    GIT_ALLOW_PROTOCOL: 'file',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.invalid',
  };
  const root = path.join(home, 'notes');
  const opts = { env, cwd: home, encoding: 'utf8' };
  function call(...args) {
    const r = spawnSync(process.execPath, [cli, ...args], opts);
    if (r.status !== 0) throw Error(r.stderr);
    return JSON.parse(r.stdout);
  }
  const git = (...args) => execFileSync('git', ['-C', root, ...args], opts).trim();
  return { home, root, call, git, config: path.join(home, '.config', 'flabs-knowledge') };
}
test('two independent local users, custom directory, archive and committed data only', () => {
  const a = user('Alice'),
    b = user('Bob');
  for (const [u, dir, word, other] of [
    [a, 'Notes', 'alpha', 'bravo'],
    [b, 'Knowledge', 'bravo', 'alpha'],
  ]) {
    u.call('init', u.root, '--directory', dir);
    assert.equal(u.call('status').mode, 'manual');
    assert.equal(u.call('status').repository, null);
    assert.equal(u.call('status').knowledgeDirectory, dir);
    assert.equal(u.git('remote'), '');
    assert.ok(fs.existsSync(path.join(u.root, 'Catalog.md')));
    const note = path.join(u.root, dir, 'Demo.md');
    fs.writeFileSync(note, word);
    u.git('add', '--', dir);
    u.git('commit', '-m', 'add note');
    fs.writeFileSync(note, other);
    assert.equal(u.call('search', word).length, 1);
    assert.equal(u.call('search', other).length, 0);
    assert.throws(() => u.call('mode', 'reviewed'), /connect/i);
    assert.throws(() => u.call('queue', u.git('rev-parse', 'HEAD')), /connect/i);
    assert.throws(() => u.call('pull'), /connect/i);
    assert.throws(() => u.call('setup', u.root), /profile/i);
  }
  assert.throws(() => a.call('setup', b.root), /profile/i);
  assert.equal(a.call('status').vault, fs.realpathSync(a.root));
});
test('reject unsafe directories, existing init targets and mismatched repositories before network access', () => {
  const u = user('safe');
  for (const dir of ['..', '.git', '../data', 'abc/def', 'C:\\temp', '.', 'Catalog.md'])
    assert.throws(() => u.call('init', u.root, '--directory', dir), /directory/);
  assert.throws(() => u.call('init', u.home), /exist/i);
  u.call('init', u.root);
  u.git('remote', 'add', 'origin', 'git@github.com:alice/notes.git');
  assert.throws(() => u.call('connect', 'bob/notes'), /origin/);
  u.git('remote', 'set-url', '--push', 'origin', 'https://github.com/bob/notes.git');
  assert.throws(() => u.call('connect', 'alice/notes'), /origin/);
  assert.equal(u.call('status').repository, null);
});
test('bind private GitHub repository and default branch, detect renamed, replaced or public destinations', () => {
  const { identity } = require(path.join(scripts, 'sync.cjs'));
  const info = { id: 51, full_name: 'alice/notes', private: true, default_branch: 'trunk' };
  const db = { text: () => 'git@github.com:alice/notes.git' };
  const expect = { repository: 'alice/notes', repositoryId: 51, branch: 'trunk' };
  assert.deepEqual(
    identity(db, 'alice/notes', () => info),
    expect,
  );
  for (const delta of [
    { id: 52 },
    { full_name: 'bob/notes' },
    { private: false },
    { default_branch: 'main' },
  ]) {
    assert.throws(() => identity(db, expect, () => ({ ...info, ...delta })), /identity/);
  }
  for (const url of [
    'https://github.com/alice/notes.git\nhttps://github.com/bob/notes.git',
    'git@github.com:alice/notesXgit',
    'https://github.com/other/notes.git',
  ]) {
    assert.throws(() => identity({ text: () => url }, expect, () => info), /origin/);
  }
});
test('legacy profiles remain readable and cannot auto-sync until connected explicitly', () => {
  const u = user('legacy');
  u.call('init', u.root);
  fs.writeFileSync(path.join(u.config, 'profile.json'), JSON.stringify({ vault: u.root }));
  fs.writeFileSync(path.join(u.config, 'sync.json'), JSON.stringify({ mode: 'reviewed' }));
  assert.equal(u.call('status').mode, 'manual');
  assert.throws(() => u.call('pull'), /connect/i);
});
test('the marketplace installs a portable plugin with its hook and skill', () => {
  const p = path.resolve(scripts, '../../..');
  const manifest = require(path.join(p, 'plugin.json'));
  const marketplace = require('../../.agents/plugins/marketplace.json');
  const items = marketplace.plugins.filter((item) => item.name === manifest.name);
  assert.equal(items.length, 1);
  assert.equal(items[0].source.source, 'local');
  assert.equal(path.resolve(__dirname, '../..', items[0].source.path), p);
  const hooks = require(path.join(p, manifest.extensions['com.openai'].hooks));
  assert.deepEqual(Object.keys(hooks.hooks), ['SessionStart', 'Stop']);
  assert.match(
    fs.readFileSync(path.join(scripts, '../SKILL.md'), 'utf8'),
    /^---\r?\nname: global-knowledge\r?\n/,
  );
});

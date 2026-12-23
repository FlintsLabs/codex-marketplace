'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { config, invoke, repo, directoryName } = require('./vault.cjs');
const profileFile = path.join(config, 'profile.json');
const connectionFile = path.join(config, 'connection.json');
const queueFile = path.join(config, 'approved.json');
const modeFile = path.join(config, 'sync.json');

function load(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}
function create(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
}

function setup(action, args) {
  const [folder, flag, dir] = args;
  if (!folder || !(args.length === 1 || (args.length === 3 && flag === '--directory')))
    throw Error('Use setup <vault> or init <new-folder> with optional --directory Notes');
  const directory = directoryName(dir);
  if ([profileFile, queueFile, connectionFile].some((file) => fs.existsSync(file)))
    throw Error('Existing profile, queue or connection. Review local settings before switching.');
  if (action === 'init') {
    if (fs.existsSync(folder))
      throw Error('Destination already exists. Use setup for an existing vault.');
    fs.mkdirSync(folder, { mode: 0o700 });
    invoke(folder, 'git', ['init', '--initial-branch=main']);
    fs.mkdirSync(path.join(folder, directory));
    const note = directory + '/Welcome.md';
    fs.writeFileSync(
      path.join(folder, note),
      '# Welcome\n\nRecord findings, scope, dates and evidence here.\n',
      { flag: 'wx' },
    );
    fs.writeFileSync(
      path.join(folder, 'Catalog.md'),
      '# Catalog\n\n- [Welcome](' + encodeURIComponent(directory) + '/Welcome.md)\n',
      { flag: 'wx' },
    );
    fs.writeFileSync(
      path.join(folder, '.gitignore'),
      '.obsidian/\n.trash/\n.DS_Store\n.env\n.env.*\n*.pem\n*.key\n*.pfx\n*.p12\n',
      { flag: 'wx' },
    );
    invoke(folder, 'git', ['add', '--', note, 'Catalog.md', '.gitignore']);
    invoke(folder, 'git', [
      '-c',
      'user.name=Knowledge',
      '-c',
      'user.email=knowledge@example.invalid',
      'commit',
      '-m',
      'Initialize local knowledge vault',
    ]);
  }
  const vault = fs.realpathSync(folder);
  repo(vault, directory);
  fs.mkdirSync(config, { recursive: true, mode: 0o700 });
  create(profileFile, { vault, knowledgeDirectory: directory });
  return 'Local profile created. Sync is disabled until you connect a private repository.';
}

function binding(db) {
  const pin = load(connectionFile, null);
  if (!pin) return null;
  if (
    pin.vault !== db.root ||
    pin.knowledgeDirectory !== db.directory ||
    !Number.isSafeInteger(pin.repositoryId) ||
    pin.repositoryId < 1 ||
    typeof pin.repository !== 'string' ||
    !pin.branch ||
    typeof pin.branch !== 'string'
  )
    throw Error('Connection does not match the current profile. Disconnect and review.');
  return pin;
}
function required(db) {
  const pin = binding(db);
  if (!pin) throw Error('Local-only profile. Use connect OWNER/REPO to enable sync.');
  return pin;
}
function mode(db) {
  if (!binding(db)) return 'manual';
  const value = load(modeFile, {}).mode || 'manual';
  if (!['manual', 'pull', 'reviewed'].includes(value)) throw Error('Unknown sync mode.');
  return value;
}
function setMode(db, value) {
  if (!['manual', 'pull', 'reviewed'].includes(value)) throw Error('Choose manual, pull or reviewed.');
  if (value !== 'manual') required(db);
  fs.writeFileSync(modeFile, JSON.stringify({ mode: value }) + '\n', { mode: 0o600 });
  return value;
}
function connect(db, name, verify) {
  if (fs.existsSync(queueFile)) throw Error('Unqueue the existing approval before connecting.');
  if (fs.existsSync(connectionFile)) throw Error('Already connected. Disconnect before rebinding.');
  const pin = verify(db, name);
  setMode(db, 'manual');
  create(connectionFile, { vault: db.root, knowledgeDirectory: db.directory, ...pin });
  return { ...pin, mode: 'manual' };
}
function disconnect(db) {
  if (fs.existsSync(queueFile)) throw Error('Unqueue the existing approval before disconnecting.');
  setMode(db, 'manual');
  fs.rmSync(connectionFile, { force: true });
  return 'Disconnected. The local vault and Git remote are unchanged.';
}
module.exports = { setup, load, queueFile, binding, required, mode, setMode, connect, disconnect };

'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { config, invoke, repo, directoryName } = require('./vault.cjs');
const profileFile = path.join(config, 'profile.json');
const stateFile = (db, name) => path.join(db?.state || config, name);
const approval = (db) => stateFile(db, 'approved.json');
const queueFile = approval();
function allow(db, direct = false) {
  const access = db.access || 'read-write';
  if (access === 'read-only') throw Error('This vault has read-only access.');
  if (direct && (access !== 'read-write' || db.type === 'organization'))
    throw Error('Contribute access requires a proposal branch and pull request.');
}
function load(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}
function create(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
}

// Avoid registering one checkout under two different sharing policies.
// Resolve existing parents before creating a new directory.
function checkLocation(folder, init) {
  const absolute = path.resolve(folder);
  if (init && fs.existsSync(absolute))
    throw Error('Destination already exists. Use setup for an existing vault.');
  const root = init
    ? path.join(fs.realpathSync(path.dirname(absolute)), path.basename(absolute))
    : fs.realpathSync(absolute);
  const vaults = path.join(config, 'vaults');
  const other = [profileFile];
  if (fs.existsSync(vaults)) {
    for (const entry of fs.readdirSync(vaults, { withFileTypes: true })) {
      if (entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'sync.lock')
        other.push(path.join(vaults, entry.name, 'profile.json'));
    }
  }
  for (const target of [config, ...other.map((file) => load(file, null)?.vault).filter(Boolean)]) {
    const existing = fs.existsSync(target) ? fs.realpathSync(target) : path.resolve(target);
    const inside = (a, b) => {
      const rel = path.relative(a, b);
      return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep);
    };
    if (inside(existing, root) || inside(root, existing))
      throw Error('Vault paths must not overlap other checkouts or plugin settings.');
  }
  return root;
}
function initialize(folder, directory) {
  if (fs.existsSync(folder)) throw Error('Destination already exists. Use setup for an existing vault.');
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
function setup(action, args) {
  const [folder, flag, dir] = args;
  if (!folder || !(args.length === 1 || (args.length === 3 && flag === '--directory')))
    throw Error('Use setup <vault> or init <new-folder> with optional --directory Notes');
  const directory = directoryName(dir);
  if ([profileFile, queueFile, stateFile(null, 'connection.json')].some((file) => fs.existsSync(file)))
    throw Error('Existing profile, queue or connection. Review local settings before switching.');
  checkLocation(folder, action === 'init');
  if (action === 'init') initialize(folder, directory);
  const vault = fs.realpathSync(folder);
  repo(vault, directory);
  fs.mkdirSync(config, { recursive: true, mode: 0o700 });
  create(profileFile, { vault, knowledgeDirectory: directory });
  return 'Local profile created. Sync is disabled until you connect a private repository.';
}

function binding(db) {
  const pin = load(stateFile(db, 'connection.json'), null);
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
  const value = load(stateFile(db, 'sync.json'), {}).mode || 'manual';
  if (!['manual', 'pull', 'reviewed'].includes(value)) throw Error('Unknown sync mode.');
  return value;
}
function setMode(db, value) {
  if (!['manual', 'pull', 'reviewed'].includes(value)) throw Error('Choose manual, pull or reviewed.');
  if (value === 'reviewed') allow(db, true);
  if (value !== 'manual') required(db);
  fs.writeFileSync(stateFile(db, 'sync.json'), JSON.stringify({ mode: value }) + '\n', { mode: 0o600 });
  return value;
}
function connect(db, name, verify) {
  if (fs.existsSync(approval(db))) throw Error('Unqueue the existing approval before connecting.');
  if (fs.existsSync(stateFile(db, 'connection.json')))
    throw Error('Already connected. Disconnect before rebinding.');
  const pin = verify(db, name);
  setMode(db, 'manual');
  if (db.state && db.state !== config && !fs.existsSync(stateFile(db, 'requires-connection')))
    create(stateFile(db, 'requires-connection'), true);
  create(stateFile(db, 'connection.json'), { vault: db.root, knowledgeDirectory: db.directory, ...pin });
  return { ...pin, mode: 'manual' };
}
function disconnect(db) {
  if (fs.existsSync(approval(db))) throw Error('Unqueue the existing approval before disconnecting.');
  setMode(db, 'manual');
  fs.rmSync(stateFile(db, 'connection.json'), { force: true });
  return 'Disconnected. The local vault and Git remote are unchanged.';
}
module.exports = {
  checkLocation,
  initialize,
  stateFile,
  allow,
  approval,
  setup,
  load,
  queueFile,
  binding,
  required,
  mode,
  setMode,
  connect,
  disconnect,
};

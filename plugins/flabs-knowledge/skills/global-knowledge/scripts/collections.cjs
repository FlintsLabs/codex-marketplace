'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { config, repo, directoryName, notes, rank } = require('./vault.cjs');
const { checkLocation, initialize, load, approval, binding, connect } = require('./profile.cjs');
const { locked, identity, gitHub, metadata } = require('./sync.cjs');
const vaultDir = path.join(config, 'vaults');
const priority = ['organization', 'team', 'shared', 'personal'];
function validName(name) {
  if (
    typeof name !== 'string' ||
    !/^[a-z][a-z0-9-]{0,39}$/.test(name) ||
    /^(all|personal|con|prn|aux|nul|com[0-9]|lpt[0-9])$/.test(name)
  )
    throw Error('Invalid or reserved vault name.');
  return name;
}
function validate({ name, type, access, knowledgeDirectory }) {
  validName(name);
  if (!priority.slice(0, 3).includes(type)) throw Error('Choose shared, team or organization.');
  if (
    !['read-only', 'contribute', 'read-write'].includes(access) ||
    (type === 'organization' && access === 'read-write')
  )
    throw Error('Invalid access. Organization allows read-only or contribute.');
  directoryName(knowledgeDirectory);
}
function names() {
  const list = fs.existsSync(path.join(config, 'profile.json')) ? ['personal'] : [];
  if (fs.existsSync(vaultDir))
    for (const entry of fs.readdirSync(vaultDir, { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name !== 'sync.lock' && !entry.name.startsWith('.'))
        list.push(validName(entry.name));
    }
  return list;
}
function settings(name) {
  const state = name === 'personal' ? config : path.join(vaultDir, validName(name));
  if (name !== 'personal' && !fs.lstatSync(state, { throwIfNoEntry: false })?.isDirectory())
    throw Error('Unknown vault.');
  const data = load(path.join(state, 'profile.json'), null);
  if (!data || typeof data.vault !== 'string' || !path.isAbsolute(data.vault))
    throw Error('Missing profile. Use setup or init.');
  const result = {
    state,
    name,
    vault: data.vault,
    directory: directoryName(data.knowledgeDirectory),
    type: name === 'personal' ? 'personal' : data.type,
    access: name === 'personal' ? 'read-write' : data.access,
  };
  if (name !== 'personal') validate({ ...result, knowledgeDirectory: result.directory });
  return result;
}
function open(name = 'personal') {
  const item = settings(name);
  const root = fs.realpathSync(item.vault);
  if (name !== 'personal' && root !== item.vault)
    throw Error('Vault path changed. Review registration.');
  return { ...repo(root, item.directory), ...item };
}
// A connected collaborative vault must still be readable with the current GitHub account.
function readable(db) {
  if (db.name !== 'personal' && binding(db)) {
    const pin = gitHub(db);
    // Limit evidence to commits present on both the local base and its tracked remote.
    db.revisionRef = db.text(
      'merge-base',
      'refs/heads/' + pin.branch,
      'refs/remotes/origin/' + pin.branch,
    );
  } else if (db.name !== 'personal' && fs.existsSync(path.join(db.state, 'requires-connection'))) {
    throw Error('Reconnect this vault before reading shared knowledge.');
  }
  return db;
}
function list() {
  return names().map((name) => {
    try {
      const item = settings(name);
      const db = open(name);
      return {
        name,
        type: item.type,
        access: item.access,
        vault: db.root,
        knowledgeDirectory: db.directory,
        repository: binding(db)?.repository ?? null,
      };
    } catch {
      return { name, error: 'Unavailable. Check the local checkout and settings.' };
    }
  });
}
function register(
  name,
  type,
  folder,
  access = 'read-only',
  directory = 'Knowledge',
  remote,
  init = false,
) {
  validate({ name, type, access, knowledgeDirectory: directory });
  if (!folder) throw Error('Provide an existing checkout.');
  fs.mkdirSync(vaultDir, { recursive: true, mode: 0o700 });
  return locked(
    () => {
      if (names().includes(name)) throw Error('Duplicate vault name.');
      const root = checkLocation(folder, init);
      if (init) initialize(root, directory);
      const db = repo(root, directory);
      notes(db);
      const state = fs.mkdtempSync(path.join(vaultDir, '.register-'));
      try {
        fs.writeFileSync(
          path.join(state, 'profile.json'),
          JSON.stringify({ vault: root, type, access, knowledgeDirectory: directory }) + '\n',
          { flag: 'wx', mode: 0o600 },
        );
        if (remote)
          connect({ ...db, state }, remote, (target, pin) => identity(target, pin, undefined, 'pull'));
        fs.renameSync(state, path.join(vaultDir, name));
      } catch (e) {
        fs.rmSync(state, { recursive: true, force: true });
        throw e;
      }
      return { name, type, access, repository: remote?.repository ?? null, mode: 'manual' };
    },
    { state: vaultDir },
  );
}
function remove(name) {
  const state = path.join(vaultDir, validName(name));
  return locked(
    () => {
      settings(name);
      if (fs.existsSync(approval({ state })) || fs.existsSync(path.join(state, 'sync.lock')))
        throw Error('Check active sync and unqueue before removing.');
      const archive = path.join(config, 'retired');
      fs.mkdirSync(archive, { mode: 0o700, recursive: true });
      const backup = path.join(archive, name + '-' + randomUUID());
      fs.renameSync(state, backup);
      return { removed: name, backup, checkoutPreserved: true };
    },
    { state: vaultDir },
  );
}
function searchMany(query, archive, type) {
  if (type !== undefined && !priority.includes(type)) throw Error('Unknown vault type.');
  rank([], query, archive);
  const results = [],
    errors = [];
  for (const name of names()) {
    try {
      if (type && settings(name).type !== type) continue;
      const db = readable(open(name));
      const hits = rank(notes(db), query, archive);
      for (const hit of hits) results.push({ ...hit, vault: name, type: db.type });
    } catch (e) {
      errors.push({ vault: name, error: e.message });
    }
  }
  results.sort(
    (a, b) =>
      b.score - a.score ||
      priority.indexOf(a.type) - priority.indexOf(b.type) ||
      a.vault.localeCompare(b.vault),
  );
  return { results, errors };
}
// Read a human-reviewed manifest only. Never run commands, create clones,
// grant access or accept local filesystem paths supplied by the registry.
function registry(file) {
  const entries = load(file, null)?.vaults;
  if (!Array.isArray(entries) || entries.length > 100) throw Error('Invalid registry.');
  const seen = new Set();
  return entries.map(({ name, type, repository, repositoryId, knowledgeDirectory = 'Knowledge' }) => {
    validate({ name, type, access: 'read-only', knowledgeDirectory });
    if (
      seen.has(name) ||
      typeof repository !== 'string' ||
      !/^[a-z0-9][a-z0-9-]*\/[a-z0-9_.-]+$/i.test(repository) ||
      ['.', '..'].includes(repository.split('/')[1])
    )
      throw Error('Invalid or duplicate registry entry.');
    seen.add(name);
    return { name, type, repository, repositoryId, knowledgeDirectory };
  });
}
function inspect(entry) {
  const info = metadata(entry.repository, process.cwd());
  if (
    (entry.repositoryId !== undefined && entry.repositoryId !== info.id) ||
    info.private !== true ||
    info.permissions?.pull !== true ||
    info.full_name?.toLowerCase() !== entry.repository.toLowerCase() ||
    !Number.isSafeInteger(info.id) ||
    !info.default_branch
  )
    throw Error('Private repository unavailable.');
  return {
    ...entry,
    repositoryId: info.id,
    branch: info.default_branch,
    canContribute: info.permissions.push === true,
  };
}
function discover(file) {
  return registry(file).flatMap((entry) => {
    try {
      return [inspect(entry)];
    } catch {
      return [];
    }
  });
}
function join(file, name, folder, access = 'read-only') {
  const entry = registry(file).find((v) => v.name === name);
  if (!entry) throw Error('Unknown registry entry.');
  const pin = inspect(entry);
  if (access !== 'read-only' && !pin.canContribute) throw Error('Write access unavailable.');
  return register(name, pin.type, folder, access, entry.knowledgeDirectory, pin);
}
module.exports = { names, open, readable, list, register, remove, searchMany, discover, join };

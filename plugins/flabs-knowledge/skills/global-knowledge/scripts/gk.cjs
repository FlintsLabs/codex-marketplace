#!/usr/bin/env node
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const {
  setup,
  connect,
  disconnect,
  required,
  binding,
  mode,
  setMode,
  load,
  allow,
  approval,
} = require('./profile.cjs');
const { notes, rank } = require('./vault.cjs');
const { identity, gitHub, locked, queue, push, pull, propose } = require('./sync.cjs');
const { save } = require('./capture.cjs');
const {
  open,
  readable,
  register,
  remove,
  list,
  searchMany,
  discover,
  join,
} = require('./collections.cjs');
const { preview, apply } = require('./share.cjs');

function parse(args, permitted) {
  const options = {},
    pos = [];
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (!token.startsWith('--')) {
      pos.push(token);
      continue;
    }
    const key = token.slice(2);
    if (!permitted.includes(key) || Object.hasOwn(options, key))
      throw Error('Unexpected or repeated option.');
    if (['all', 'archive'].includes(key)) options[key] = true;
    else {
      const value = args[++i];
      if (!value || value.startsWith('--')) throw Error('Missing option value.');
      options[key] = value;
    }
  }
  return { pos, options };
}
function count(args, n) {
  if (args.length !== n) throw Error('Unexpected number of arguments. See the plugin guide.');
}
function manage([action, ...args]) {
  if (action === 'list') {
    count(args, 0);
    return list();
  }
  if (action === 'remove') {
    count(args, 1);
    return remove(args[0]);
  }
  if (action === 'add' || action === 'init') {
    const { pos, options } = parse(args, ['access', 'directory']);
    count(pos, 3);
    return register(...pos, options.access, options.directory, undefined, action === 'init');
  }
  throw Error('Use vault list, vault add/init NAME TYPE PATH or vault remove NAME.');
}
function main([action, ...raw]) {
  if (['setup', 'init'].includes(action)) return setup(action, raw);
  if (action === 'vault') return manage(raw);
  if (action === 'discover') {
    count(raw, 1);
    return discover(raw[0]);
  }
  if (action === 'join') {
    const { pos, options } = parse(raw, ['access']);
    count(pos, 3);
    return join(...pos, options.access);
  }
  const extra =
    action === 'search'
      ? ['archive', 'all', 'type']
      : ['share', 'promote'].includes(action)
        ? ['to', 'lines']
        : [];
  const { pos, options } = parse(raw, ['vault', ...extra]);
  const [arg, start = '1', end = '40'] = pos;
  if (action === 'search') {
    if ([options.vault, options.type, options.all].filter(Boolean).length > 1)
      throw Error('Choose one search scope.');
    if (options.type || options.all) return searchMany(pos.join(' '), !!options.archive, options.type);
  } else if (action !== 'read') {
    count(
      pos,
      ['connect', 'mode', 'queue', 'share', 'promote', 'apply', 'propose'].includes(action) ? 1 : 0,
    );
  }
  if (action === 'draft' && !options.vault)
    return save(
      JSON.parse(fs.readFileSync(0, 'utf8').replace(/^\uFEFF/, '')),
      process.env.CODEX_THREAD_ID,
    );
  const db = open(options.vault);
  const exclusive = (fn) => locked(fn, db);
  switch (action) {
    case 'draft':
      allow(db);
      readable(db);
      return save(
        JSON.parse(fs.readFileSync(0, 'utf8').replace(/^\uFEFF/, '')),
        process.env.CODEX_THREAD_ID,
        db.state,
      );
    case 'share':
    case 'promote':
      if (!options.to) throw Error('Specify --to DESTINATION.');
      return preview(action, db, arg, options.to, options.lines);
    case 'apply':
      if (!options.vault) throw Error('Specify --vault DESTINATION.');
      return apply(db, arg);
    case 'propose':
      if (!options.vault) throw Error('Specify --vault DESTINATION.');
      return exclusive(() => propose(db, arg));
    case 'connect':
      return exclusive(() => connect(db, arg, identity));
    case 'disconnect':
      return exclusive(() => disconnect(db));
    case 'verify':
      return gitHub(db);
    case 'search': {
      const hits = rank(notes(readable(db)), pos.join(' '), !!options.archive);
      return options.vault ? hits.map((h) => ({ ...h, vault: db.name, type: db.type })) : hits;
    }
    case 'read': {
      if (
        !arg ||
        pos.length > 3 ||
        !/^\d+$/.test(start) ||
        !/^\d+$/.test(end) ||
        +start < 1 ||
        +end < +start ||
        +end - +start >= 100
      )
        throw Error('Provide an exact note path and a range of 1–100 lines.');
      const [n] = notes(readable(db), arg);
      return {
        ...(options.vault ? { vault: db.name, type: db.type } : {}),
        path: n.file,
        revision: n.rev,
        lines: n.lines.slice(+start - 1, +end).map((line, i) => [i + Number(start), line]),
      };
    }
    case 'status': {
      const all = notes(db);
      const pin = binding(db);
      return {
        ...(options.vault ? { name: db.name, type: db.type, access: db.access } : {}),
        vault: db.root,
        revision: all[0].rev,
        notes: all.length,
        archives: all.filter((n) => n.archive).length,
        knowledgeDirectory: db.directory,
        repository: pin?.repository ?? null,
        branch: pin?.branch ?? null,
        mode: mode(db),
        queued: load(approval(db), null)?.sha || null,
        locked: fs.existsSync(path.join(db.state, 'sync.lock')),
        inbox: path.join(db.state, 'inbox'),
      };
    }
    case 'mode':
      return exclusive(() => setMode(db, arg));
    case 'queue':
      return exclusive(() => {
        allow(db, true);
        required(db);
        return queue(db, arg);
      });
    case 'unqueue':
      return exclusive(() => {
        fs.unlinkSync(approval(db));
        return 'Approval removed. Commit preserved.';
      });
    case 'push':
      return exclusive(() => push(db));
    case 'pull':
      return exclusive(() => pull(db));
    default:
      throw Error(
        'Commands: init, setup, vault, discover, join, connect, verify, disconnect, status, search, read, draft, share, promote, apply, propose, mode, queue, unqueue, pull, push.',
      );
  }
}
try {
  console.log(JSON.stringify(main(process.argv.slice(2)), null, 2));
} catch (e) {
  console.error(e instanceof SyntaxError ? 'Invalid JSON. Check the input locally.' : e.message);
  process.exitCode = 1;
}

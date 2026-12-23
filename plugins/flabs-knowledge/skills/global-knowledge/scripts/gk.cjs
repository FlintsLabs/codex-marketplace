#!/usr/bin/env node
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { setup, connect, disconnect, required, binding, mode, setMode, load } = require('./profile.cjs');
const { config, repo, notes, rank } = require('./vault.cjs');
const { identity, gitHub, queueFile, locked, queue, push, pull } = require('./sync.cjs');
const { save } = require('./capture.cjs');

function main([action, ...args]) {
  const [arg, start = '1', end = '40'] = args;
  if (['setup', 'init'].includes(action)) return setup(action, args);
  if (action === 'draft')
    return save(
      JSON.parse(fs.readFileSync(0, 'utf8').replace(/^\uFEFF/, '')),
      process.env.CODEX_THREAD_ID,
    );
  const db = repo();
  switch (action) {
    case 'connect':
      if (args.length !== 1) throw Error('Use connect OWNER/REPO');
      return locked(() => connect(db, arg, identity));
    case 'disconnect':
      return locked(() => disconnect(db));
    case 'verify':
      return gitHub(db);
    case 'search':
      return rank(
        notes(db),
        args.filter((a) => a !== '--archive').join(' '),
        args.includes('--archive'),
      );
    case 'read': {
      if (
        !arg ||
        !/^\d+$/.test(start) ||
        !/^\d+$/.test(end) ||
        +start < 1 ||
        +end < +start ||
        +end - +start >= 100
      )
        throw Error('Provide an exact note path and a range of 1–100 lines.');
      const [n] = notes(db, arg);
      return {
        path: n.file,
        revision: n.rev,
        lines: n.lines.slice(+start - 1, +end).map((line, i) => [i + Number(start), line]),
      };
    }
    case 'status': {
      const all = notes(db);
      const pin = binding(db);
      return {
        vault: db.root,
        revision: all[0].rev,
        notes: all.length,
        archives: all.filter((n) => n.archive).length,
        knowledgeDirectory: db.directory,
        repository: pin?.repository ?? null,
        branch: pin?.branch ?? null,
        mode: mode(db),
        queued: load(queueFile, null)?.sha || null,
        locked: fs.existsSync(path.join(config, 'sync.lock')),
        inbox: path.join(config, 'inbox'),
      };
    }
    case 'mode':
      return locked(() => setMode(db, arg));
    case 'queue':
      return locked(() => {
        required(db);
        return queue(db, arg);
      });
    case 'unqueue':
      return locked(() => {
        fs.unlinkSync(queueFile);
        return 'Approval removed. Commit preserved.';
      });
    case 'push':
      return locked(() => push(db));
    case 'pull':
      return locked(() => pull(db));
    default:
      throw Error(
        'Commands: init, setup, connect, verify, disconnect, status, search, read, draft, mode, queue, unqueue, pull, push.',
      );
  }
}

try {
  console.log(JSON.stringify(main(process.argv.slice(2)), null, 2));
} catch (e) {
  console.error(e instanceof SyntaxError ? 'Invalid JSON. Check the input locally.' : e.message);
  process.exitCode = 1;
}

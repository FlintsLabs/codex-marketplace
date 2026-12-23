'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { config, invoke } = require('./vault.cjs');
const sensitive =
  /(?:-----BEGIN [^-]*PRIVATE KEY-----|(?:gh[pousr]_|github_pat_|sk-|xox[baprs]-|AKIA)[\w-]{12,}|(?:password|api[ _-]?key|access[ _-]?token|secret)\s*[:=]\s*\S+|authorization:\s*bearer\s+\S+|https?:\/\/[^/\s]+:[^/\s]+@)/i;
const { allow, approval, load, queueFile, required, binding } = require('./profile.cjs');

// An explicit connect pins the numeric ID as well as the name. Check both
// effective Git destinations again before contacting the selected repository.
function metadata(name, root = config) {
  return JSON.parse(
    invoke(root, 'gh', ['api', '--hostname', 'github.com', 'repos/' + name], null, 8000),
  );
}
function identity(db, selection, lookup = (name) => metadata(name, db.root), permission) {
  const name = typeof selection === 'string' ? selection : selection?.repository;
  if (
    typeof name !== 'string' ||
    !/^[a-z0-9][a-z0-9-]*\/[a-z0-9_.-]+$/i.test(name) ||
    ['.', '..'].includes(name.split('/')[1])
  )
    throw Error('Expected GitHub OWNER/REPO.');
  for (const args of [['--all'], ['--push', '--all']]) {
    const url = db.text('remote', 'get-url', ...args, 'origin').toLowerCase();
    if (
      !['https://github.com/', 'git@github.com:', 'ssh://git@github.com/'].some((prefix) =>
        [prefix + name.toLowerCase(), prefix + name.toLowerCase() + '.git'].includes(url),
      )
    )
      throw Error('Unexpected origin. Sync stopped.');
  }
  const info = lookup(name);
  if (
    !Number.isSafeInteger(info.id) ||
    info.id < 1 ||
    info.private !== true ||
    info.full_name?.toLowerCase() !== name.toLowerCase() ||
    typeof info.default_branch !== 'string' ||
    !info.default_branch ||
    (typeof selection !== 'string' &&
      (info.id !== selection.repositoryId || info.default_branch !== selection.branch))
  )
    throw Error('Private repository identity or branch changed. Sync stopped.');
  if (permission && info.permissions?.[permission] !== true) throw Error('GitHub access unavailable.');
  return { repository: info.full_name, repositoryId: info.id, branch: info.default_branch };
}
function gitHub(db, permission) {
  return identity(
    db,
    required(db),
    undefined,
    permission || (db.state && db.state !== config ? 'pull' : undefined),
  );
}
function clean(db, branch) {
  if (
    db.text('symbolic-ref', '--short', 'HEAD') !== branch ||
    db.text('status', '--porcelain', '--untracked-files=normal')
  )
    throw Error('Sync paused. Expected a clean checkout on the configured branch.');
  for (const file of [
    'MERGE_HEAD',
    'CHERRY_PICK_HEAD',
    'REVERT_HEAD',
    'rebase-merge',
    'rebase-apply',
    'sequencer',
  ]) {
    if (fs.existsSync(path.resolve(db.root, db.text('rev-parse', '--git-path', file))))
      throw Error('Git operation in progress.');
  }
  return db.text('rev-parse', 'HEAD');
}
function scope(db, from, to) {
  const rows = db
    .git(['diff', '--raw', '--no-abbrev', '--no-renames', '-z', from, to])
    .toString()
    .split('\0');
  if (rows.length < 3) throw Error('No note changes.');
  for (let i = 0; i < rows.length - 1; i += 2) {
    const file = rows[i + 1];
    const note =
      file.startsWith(db.directory + '/') && /\.md$/i.test(file) && !/\/[._]|[\\\x00-\x1f]/.test(file);
    const match = /^:(?:000000|100644) 100644 \w+ (\w+) [AM]$/.exec(rows[i]);
    if (!match || (!note && file !== 'Catalog.md'))
      throw Error(
        'Only added or modified Markdown notes and Catalog.md can sync. Review other changes manually.',
      );
    const bytes = Number(db.text('cat-file', '-s', match[1]));
    if (!Number.isSafeInteger(bytes) || bytes > 1024 * 1024)
      throw Error('Oversized Markdown. Maximum 1 MiB per file.');
    if (db.git(['cat-file', 'blob', match[1]]).includes(0)) throw Error('Binary Markdown cannot sync.');
  }
}
function review(db, sha, branch) {
  if (!/^[a-f0-9]{40}$/.test(sha) || sha !== clean(db, branch))
    throw Error('Expected the full reviewed HEAD hash.');
  const parent = db.text('show', '-s', '--format=%P', sha);
  if (!/^[a-f0-9]{40}$/.test(parent)) throw Error('Queue one non-merge note commit at a time.');
  scope(db, parent, sha);
  const patch = db.text('show', '--no-ext-diff', '--no-textconv', '--format=%B', '--unified=0', sha);
  if (sensitive.test(patch) || /^(Binary files |GIT binary patch)/m.test(patch))
    throw Error('Possible sensitive or binary content. Review locally.');
  return parent;
}
function queue(db, sha) {
  allow(db, true);
  const pin = binding(db);
  const parent = review(db, sha, pin?.branch || 'main');
  fs.writeFileSync(
    approval(db),
    JSON.stringify({ root: db.root, sha, parent, repositoryId: pin?.repositoryId ?? null }),
    { flag: 'wx', mode: 0o600 },
  );
  return 'Queued one reviewed commit. No files were staged.';
}
function pull(db, verify = gitHub) {
  const branch = verify(db)?.branch || 'main';
  const head = clean(db, branch);
  db.git([
    'fetch',
    '--no-tags',
    '--no-recurse-submodules',
    'origin',
    'refs/heads/' + branch + ':refs/remotes/origin/' + branch,
  ]);
  const next = db.text('rev-parse', 'refs/remotes/origin/' + branch);
  if (head === next) return 'Current';
  const base = db.text('merge-base', head, next);
  if (base === next) return 'Local commits pending';
  if (base !== head) throw Error('Branches diverged. Resolve manually.');
  scope(db, head, next);
  if (clean(db, branch) !== head) throw Error('Checkout changed. Retry later.');
  db.git(['merge', '--ff-only', '--no-autostash', '--no-overwrite-ignore', next]);
  return 'Updated ' + next.slice(0, 12);
}
function push(db, verify = gitHub) {
  allow(db, true);
  const item = load(approval(db), null);
  if (!item) return 'Nothing queued';
  const pin = binding(db);
  const branch = pin?.branch || 'main';
  if (
    item.root !== db.root ||
    item.repositoryId !== (pin?.repositoryId ?? null) ||
    item.parent !== review(db, item.sha, branch)
  )
    throw Error('Approval does not match this checkout.');
  if (verify === gitHub && db.state && db.state !== config) gitHub(db, 'push');
  else verify(db);
  const remote = db.text('ls-remote', '--exit-code', 'origin', 'refs/heads/' + branch).split(/\s/)[0];
  if (remote !== item.sha) {
    if (remote !== item.parent) throw Error('Remote changed. Reconcile before reapproval.');
    db.git([
      'push',
      '--no-follow-tags',
      '--recurse-submodules=no',
      'origin',
      item.sha + ':refs/heads/' + branch,
    ]);
  }
  fs.unlinkSync(approval(db));
  return 'Published ' + item.sha.slice(0, 12);
}
function locked(fn, db) {
  const lock = path.join(db?.state || config, 'sync.lock');
  fs.mkdirSync(lock);
  const pid = path.join(lock, 'pid');
  try {
    fs.writeFileSync(pid, String(process.pid));
    return fn();
  } finally {
    fs.rmSync(pid, { force: true });
    fs.rmdirSync(lock);
  }
}
// Push a reviewed, single-commit topic branch only. Never merge automatically.
function propose(db, sha) {
  allow(db);
  const pin = gitHub(db, 'push');
  const branch = db.text('symbolic-ref', '--short', 'HEAD');
  if (branch === pin.branch) throw Error('Create a separate proposal branch first.');
  const parent = review(db, sha, branch);
  const head = 'knowledge/' + sha;
  if (head === pin.branch) throw Error('Invalid proposal branch.');
  const tip = db.text('ls-remote', '--exit-code', 'origin', 'refs/heads/' + pin.branch).split(/\s/)[0];
  if (tip !== parent) throw Error('Remote changed. Review one commit on the current remote base.');
  db.git(['push', '--no-follow-tags', '--recurse-submodules=no', 'origin', sha + ':refs/heads/' + head]);
  try {
    const created = JSON.parse(
      invoke(
        db.root,
        'gh',
        [
          'api',
          '--hostname',
          'github.com',
          '--method',
          'POST',
          'repos/' + pin.repository + '/pulls',
          '--input',
          '-',
        ],
        JSON.stringify({ title: 'Review knowledge update ' + sha.slice(0, 12), head, base: pin.branch }),
      ),
    );
    return { number: created.number, url: created.html_url, branch: head };
  } catch {
    throw Error('Branch ' + head + ' was pushed. Check GitHub for an open PR before retrying.');
  }
}
module.exports = {
  metadata,
  propose,
  identity,
  sensitive,
  queueFile,
  queue,
  push,
  pull,
  locked,
  gitHub,
};

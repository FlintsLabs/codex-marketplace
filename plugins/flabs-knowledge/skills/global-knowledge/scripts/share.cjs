'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { notes } = require('./vault.cjs');
const { allow, binding } = require('./profile.cjs');
const { locked, sensitive } = require('./sync.cjs');
const { open, readable } = require('./collections.cjs');
const hash = (body) => crypto.createHash('sha256').update(body).digest('hex');

function endpoint(db) {
  return {
    name: db.name,
    root: db.root,
    directory: db.directory,
    type: db.type,
    access: db.access,
    pin: binding(db),
    revision: db.text('rev-parse', '--verify', db.revisionRef || 'HEAD'),
    head: db.text('rev-parse', 'HEAD'),
  };
}
function preview(action, source, file, to, lines) {
  const dest = open(to);
  allow(dest);
  if (source.name === to || source.root === dest.root) throw Error('Choose a different destination.');
  if (action === 'promote' && !['team', 'organization'].includes(dest.type))
    throw Error('Promote to a team or organization vault.');
  readable(source);
  readable(dest);
  const [note] = notes(source, file);
  if (!file || note.file !== file) throw Error('Select one committed source note.');
  let content = note.body;
  if (lines !== undefined) {
    const match = /^([1-9]\d*)-([1-9]\d*)$/.exec(lines);
    if (!match || +match[1] > +match[2] || +match[2] > note.lines.length)
      throw Error('Use an inclusive line range like 2-9.');
    content = note.lines.slice(+match[1] - 1, +match[2]).join('\n') + '\n';
  }
  if (
    !content.trim() ||
    content.includes('\0') ||
    Buffer.byteLength(content) > 1024 * 1024 ||
    sensitive.test(content)
  )
    throw Error('Empty, oversized, binary or potentially sensitive selection. Review locally.');
  const origin = endpoint(source);
  if (note.rev !== origin.revision) throw Error('Source changed. Preview again.');
  const body = JSON.stringify({
    action,
    origin,
    target: endpoint(dest),
    file,
    lines: lines || null,
    content,
  });
  const digest = hash(body);
  const dir = path.join(dest.state, 'previews');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const record = path.join(dir, digest + '.json');
  if (!fs.existsSync(record)) fs.writeFileSync(record, body, { flag: 'wx', mode: 0o600 });
  return {
    action,
    from: source.name,
    to,
    sourcePath: file,
    sourceRevision: note.rev,
    lines: lines || null,
    content,
    digest,
    destination: dest.directory + '/share-' + digest.slice(0, 16) + '.md',
  };
}
function apply(db, digest) {
  allow(db);
  if (!/^[a-f0-9]{64}$/.test(digest)) throw Error('Use the full reviewed preview digest.');
  return locked(() => {
    const record = path.join(db.state, 'previews', digest + '.json');
    if (!fs.existsSync(record)) throw Error('Unknown preview for this destination.');
    const body = fs.readFileSync(record, 'utf8');
    if (hash(body) !== digest) throw Error('Preview changed. Review again.');
    const item = JSON.parse(body);
    const src = readable(open(item.origin.name));
    readable(db);
    for (const [now, then] of [
      [endpoint(src), item.origin],
      [endpoint(db), item.target],
    ]) {
      if (JSON.stringify(now) !== JSON.stringify(then))
        throw Error('Vault changed. Review a fresh preview.');
    }
    const file = db.directory + '/share-' + digest.slice(0, 16) + '.md';
    const absolute = path.join(db.root, file);
    if (fs.realpathSync(path.dirname(absolute)) !== path.join(db.root, db.directory))
      throw Error('Destination changed.');
    fs.writeFileSync(absolute, item.content, { flag: 'wx', mode: 0o600 });
    return { vault: db.name, path: file, staged: false, receipt: record };
  }, db);
}
module.exports = { preview, apply };

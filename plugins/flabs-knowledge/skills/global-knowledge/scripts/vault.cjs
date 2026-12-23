'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const config = path.join(os.homedir(), '.config', 'flabs-knowledge');

function profile() {
  const file = path.join(config, 'profile.json');
  if (!fs.existsSync(file))
    throw Error('Missing profile. Run gk.cjs setup <vault> or init <new-folder>.');
  const { vault, knowledgeDirectory } = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  if (typeof vault !== 'string' || !path.isAbsolute(vault)) throw Error('Vault path must be absolute.');
  return { root: fs.realpathSync(vault), directory: directoryName(knowledgeDirectory) };
}

let deadline;
function setDeadline(value) {
  deadline = value;
}
function invoke(root, exe, args, input, timeout = 8000) {
  if (deadline) {
    timeout = Math.min(timeout, deadline - Date.now());
    if (timeout < 100) throw Error('Hook deadline reached. Use manual sync.');
  }
  const env = {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
    GCM_INTERACTIVE: 'never',
    GH_PROMPT_DISABLED: '1',
  };
  for (const key of Object.keys(env)) {
    if (
      /^GIT_(DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|CONFIG.*|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|SSH.*|ASKPASS|EXEC_PATH|NAMESPACE|REPLACE_REF_BASE)$/i.test(
        key,
      )
    )
      delete env[key];
  }
  env.GIT_SSH_COMMAND = 'ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=4';
  try {
    return execFileSync(exe, args, {
      cwd: root,
      env,
      input,
      timeout,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      maxBuffer: 32 * 1024 * 1024,
    });
  } catch {
    throw Error(
      exe +
        ' ' +
        (exe === 'git' ? args[args.indexOf('--no-replace-objects') + 1] : 'api') +
        ' failed. Check the vault, access, network and locks.',
    );
  }
}

function directoryName(value = 'Knowledge') {
  if (
    typeof value !== 'string' ||
    !/^[\p{L}\p{N}][\p{L}\p{M}\p{N} _-]{0,79}$/u.test(value) ||
    value.trim() !== value
  )
    throw Error('Invalid knowledge directory. Use one folder name.');
  return value;
}

function repo(root, directory = 'Knowledge') {
  if (root === undefined) ({ root, directory } = profile());
  directoryName(directory);
  const git = (args, input) =>
    invoke(root, 'git', ['-c', 'maintenance.auto=false', '--no-replace-objects', ...args], input);
  const text = (...args) => git(args).toString('utf8').trimEnd();
  if (
    !fs.existsSync(path.join(root, '.git')) ||
    text('rev-parse', '--show-prefix') ||
    !fs.lstatSync(path.join(root, directory), { throwIfNoEntry: false })?.isDirectory()
  ) {
    throw Error('Expected a vault checkout with the selected notes directory at the Git root.');
  }
  return { root, directory, git, text };
}

// Read only regular Markdown blobs at one immutable revision. No local drafts,
// .obsidian, symlink targets, filters or files from other projects.
function notes(db, only) {
  const rev = db.text('rev-parse', '--verify', db.revisionRef || 'HEAD');
  const rows = db
    .git(['ls-tree', '-rzl', rev, '--', db.directory + '/'])
    .toString()
    .split('\0');
  const selected = [];
  for (const row of rows) {
    const m = /^100(?:644|755) blob ([0-9a-f]+)\s+(\d+)\t([^\r\n\t]+\.md)$/iu.exec(row);
    if (!m || !m[3].startsWith(db.directory + '/') || (only && m[3] !== only) || /\/[._]/.test(m[3]))
      continue;
    if (+m[2] > 1024 * 1024) throw Error('Oversized note. Review the vault before indexing.');
    selected.push({ id: m[1], file: m[3], bytes: +m[2] });
  }
  if (!selected.length) throw Error(only ? 'No tracked note at that exact path.' : 'No tracked notes.');
  const batch = db.git(['cat-file', '--batch'], selected.map((n) => n.id).join('\n') + '\n');
  let offset = 0;
  return selected.map(({ file, id, bytes }) => {
    const start = batch.indexOf(10, offset) + 1;
    if (batch.toString('ascii', offset, start - 1) !== id + ' blob ' + bytes)
      throw Error('Invalid Git object.');
    offset = start + bytes + 1;
    const body = batch.toString('utf8', start, start + bytes).replace(/^\uFEFF/, '');
    const meta = body.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1] || '';
    const field = (key) => meta.match(new RegExp('^' + key + ':[ \\t]*([^\\r\\n]+)', 'm'))?.[1]?.trim();
    return {
      file,
      rev,
      body,
      meta,
      field,
      lines: body.split(/\r?\n/),
      archive:
        / Addendum |\/Daily or Hourly Updates\/|\/Archive\//i.test(file) ||
        field('status') === 'superseded',
    };
  });
}

const normalize = (value) => value.normalize('NFC').toLowerCase();
// Expand only single, unambiguous terms. Retain literal Thai matches.
const aliases = new Map(
  Object.entries({
    ดิฟาย: 'dify',
    ดิฟี่: 'dify',
    เวกเตอร์: 'vector',
    กิตฮับ: 'github',
    กิทฮับ: 'github',
    ซูพาเบส: 'supabase',
    โพสต์เกรส: 'postgres',
    โคเด็กซ์: 'codex',
    ปลั๊กอิน: 'plugin',
    เอเจนต์: 'agent',
    แอซัวร์: 'azure',
  }),
);
const matches = (value, t) => value.includes(t) || (aliases.has(t) && value.includes(aliases.get(t)));
function rank(items, query, archive = false) {
  const terms = [...new Set(normalize(query).split(/\s+/).filter(Boolean))];
  if (!terms.length || terms.length > 12 || query.length > 250)
    throw Error('Supply 1–12 short search terms.');
  const hits = [];
  for (const n of items) {
    if (n.archive && !archive) continue;
    const title = normalize(path.basename(n.file, '.md') + ' ' + (n.field('title') || ''));
    const meta = normalize(n.meta);
    const body = normalize(n.body);
    if (!terms.every((t) => matches(title, t) || matches(body, t))) continue;
    let score = terms.reduce((v, t) => v + (matches(title, t) ? 10 : matches(meta, t) ? 4 : 1), 0);
    if (n.archive) score -= 5;
    if (/\/Categories\/|\/Indexes\//.test(n.file)) score -= 2;
    if (normalize(path.basename(n.file, '.md')) === normalize(query.trim())) score += 10;
    if (n.field('status') === 'proposed') score -= 2;
    if (n.field('status') === 'verified') score += 1;
    const top = n.lines
      .map((line, i) => ({
        num: i + 1,
        line,
        hits: terms.filter((t) => matches(normalize(line), t)).length,
      }))
      .filter((r) => r.hits && !/^---$/.test(r.line))
      .sort((a, b) => b.hits - a.hits)
      .slice(0, 2);
    hits.push({
      score,
      path: n.file,
      revision: n.rev.slice(0, 12),
      archive: n.archive,
      scope: n.field('scope') || 'unspecified',
      subject: n.field('subject') || null,
      status: n.field('status') || 'unspecified',
      verified_on: n.field('verified_on') || null,
      updated: n.field('last_updated') || n.field('updated') || null,
      checked: n.field('last_checked') || null,
      created: n.field('created') || null,
      published: n.field('published') || n.field('date') || null,
      lines: top.map((r) => [r.num, r.line.slice(0, 200)]),
    });
  }
  return hits.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path, 'en')).slice(0, 5);
}

module.exports = { setDeadline, config, directoryName, profile, invoke, repo, notes, rank };

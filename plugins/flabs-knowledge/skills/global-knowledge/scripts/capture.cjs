'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { config } = require('./vault.cjs');
const { sensitive } = require('./sync.cjs');

const digest = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 24);
function validate(data) {
  const required = ['title', 'scope', 'subject', 'finding', 'evidence', 'status'];
  if (
    !data ||
    required.some((k) => typeof data[k] !== 'string' || !data[k].trim()) ||
    Object.keys(data).some((k) => ![...required, 'verified_on', 'caveats', 'supersedes'].includes(k)) ||
    ['caveats', 'supersedes'].some((k) => k in data && typeof data[k] !== 'string') ||
    !['global', 'machine', 'project'].includes(data.scope) ||
    !['proposed', 'historical', 'verified'].includes(data.status)
  )
    throw Error('Invalid draft fields. See SKILL.md.');
  const date = data.verified_on;
  if (date !== null || data.status === 'verified') {
    if (
      typeof date !== 'string' ||
      !/^\d{4}-\d\d-\d\d$/.test(date) ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date ||
      Date.parse(date) > Date.now() + 86400000
    )
      throw Error('Provide an actual verification date, or null for unverified findings.');
  }
  const text = JSON.stringify(data);
  if (text.length > 12000 || sensitive.test(Object.values(data).join('\n')))
    throw Error('Review oversized or possibly sensitive draft locally.');
}
function save(data, session, state = config) {
  const inbox = path.join(state, 'inbox');
  validate(data);
  fs.mkdirSync(inbox, { recursive: true, mode: 0o700 });
  const body = JSON.stringify(data, Object.keys(data).sort(), 2) + '\n';
  const file = path.join(inbox, digest(session || 'local') + '-' + digest(body) + '.json');
  try {
    fs.writeFileSync(file, body, { flag: 'wx', mode: 0o600 });
  } catch (e) {
    if (e.code !== 'EEXIST' || fs.readFileSync(file, 'utf8') !== body) throw e;
  }
  return file;
}
function check(session, state = config) {
  const inbox = path.join(state, 'inbox');
  if (!session || !fs.existsSync(inbox)) return 0;
  const prefix = digest(session) + '-';
  const files = fs
    .readdirSync(inbox, { withFileTypes: true })
    .filter((f) => f.isFile() && f.name.startsWith(prefix) && f.name.endsWith('.json'));
  for (const f of files) {
    const body = fs.readFileSync(path.join(inbox, f.name), 'utf8');
    validate(JSON.parse(body));
    if (f.name !== prefix + digest(body) + '.json')
      throw Error('Draft changed after validation. Review locally.');
  }
  return files.length;
}
module.exports = { save, validate, check };

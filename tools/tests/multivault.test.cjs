'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const base = path.resolve(__dirname, '../../plugins/flabs-knowledge');
const cli = path.join(base, 'skills/global-knowledge/scripts/gk.cjs');
const hook = path.join(base, 'hooks/run.cjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vault-groups-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }));
// Remote transfers stay on disk. Simulate only the GitHub metadata and PR endpoint.
const stub = path.join(tmp, 'offline.cjs');
fs.writeFileSync(
  stub,
  [
    "const cp=require('node:child_process'),run=cp.execFileSync;",
    'cp.execFileSync=(bin,args,opts)=>{',
    " if(bin==='gh'){",
    " const endpoint=args.find(s=>s.startsWith('repos/'));",
    " const name=endpoint.split('/')[2];",
    " if(name==='blocked'||process.env.DENY===name)throw Error('unavailable');",
    " if(endpoint.endsWith('/pulls')){const body=JSON.parse(opts.input);if(body.base!=='main'||!body.head.startsWith('knowledge/'))throw Error('bad PR');return Buffer.from(JSON.stringify({number:10,html_url:'https://github.com/sample/'+name+'/pull/10'}))}",
    " return Buffer.from(JSON.stringify({id:name.charCodeAt(0),full_name:'sample/'+name,private:name!=='public',default_branch:'main',permissions:{pull:true,push:name!=='policy'}}));",
    ' }',
    " if(bin==='git'&&args.includes('get-url'))return Buffer.from('git@github.com:sample/'+require('node:path').basename(opts.cwd)+'.git');",
    ' return run(bin,args,opts);',
    '};',
  ].join('\n'),
);
function fixture(t) {
  const home = fs.mkdtempSync(path.join(tmp, 'user-'));
  const config = path.join(home, '.config', 'flabs-knowledge');
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: path.join(home, 'unused'),
    GIT_ALLOW_PROTOCOL: 'file',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.invalid',
  };
  for (const k of Object.keys(env))
    if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|COMMON_DIR)$/.test(k)) delete env[k];
  function run(bin, args, input = '') {
    try {
      return execFileSync(bin, args, { cwd: home, env, input, stdio: 'pipe', encoding: 'utf8' }).trim();
    } catch (e) {
      throw Error(e.stderr || e.message);
    }
  }
  const invoke = (file, args, data) =>
    JSON.parse(run(process.execPath, ['--require', stub, file, ...args], JSON.stringify(data)));
  const call = (...args) => invoke(cli, args);
  const folder = (name) => path.join(home, name);
  const git = (name, ...args) => run('git', ['-C', folder(name), ...args]);
  const commit = (name, file, text) => {
    fs.writeFileSync(path.join(folder(name), 'Knowledge', file), text);
    git(name, 'add', 'Knowledge/' + file);
    git(name, 'commit', '-m', 'sample');
    return git(name, 'rev-parse', 'HEAD');
  };
  function seed(name) {
    run('git', ['init', '--initial-branch=main', name]);
    fs.mkdirSync(path.join(home, name, 'Knowledge'));
    commit(name, 'Common.md', 'ทุกคน ' + name + '\nexample\n');
    run('git', ['init', '--bare', '--initial-branch=main', name + '.git']);
    git(name, 'remote', 'add', 'origin', folder(name + '.git'));
    git(name, 'push', 'origin', 'main');
  }
  function add(name, type, access = 'read-only') {
    seed(name);
    call('vault', 'add', name, type, folder(name), '--access', access);
  }
  seed('own');
  call('setup', folder('own'));
  return { home, config, env, call, folder, git, commit, add, seed, invoke };
}
test('legacy personal stays byte identical, four sources preserve provenance and select exact reads', (t) => {
  const { call, config, add, folder } = fixture(t);
  const old = fs.readFileSync(path.join(config, 'profile.json'));
  const original = call('search', 'ทุกคน');
  add('friends', 'shared', 'read-write');
  add('dev', 'team', 'contribute');
  add('policy', 'organization');
  assert.deepEqual(call('search', 'ทุกคน'), original);
  assert.deepEqual(fs.readFileSync(path.join(config, 'profile.json')), old);
  assert.equal(call('status').vault, fs.realpathSync(folder('own')));
  assert.equal(call('vault', 'list').length, 4);
  const all = call('search', 'ทุกคน', '--all');
  assert.equal(all.errors.length, 0);
  assert.deepEqual(
    all.results.map((r) => r.type),
    ['organization', 'team', 'shared', 'personal'],
  );
  for (const hit of all.results) {
    assert.equal(
      call('read', hit.path, '1', '1', '--vault', hit.vault).lines[0][1],
      'ทุกคน ' + (hit.vault === 'personal' ? 'own' : hit.vault),
    );
  }
  assert.equal(call('search', 'ทุกคน', '--type', 'team').results[0].vault, 'dev');
  fs.renameSync(folder('dev'), folder('gone'));
  const partial = call('search', 'ทุกคน', '--all');
  assert.equal(partial.results.length, 3);
  assert.equal(partial.errors[0].vault, 'dev');
  assert.throws(() => call('read', 'Knowledge/Common.md', '--vault', 'unknown'));
  assert.throws(() => call('push', '--all'));
});
test('deny ambiguous targets, aliases, read-only mutations and organization direct writes', (t) => {
  const { call, add, folder, seed } = fixture(t);
  add('base', 'organization');
  seed('other');
  for (const name of ['personal', '../escape', 'all', 'CON', '-v'])
    assert.throws(() => call('vault', 'add', name, 'team', folder('other')));
  assert.throws(() => call('vault', 'add', 'spy', 'team', folder('own')));
  assert.throws(() =>
    call('vault', 'add', 'corp', 'organization', folder('other'), '--access', 'read-write'),
  );
  for (const args of [['queue', 'x'], ['mode', 'reviewed'], ['draft'], ['push'], ['propose', 'x']])
    assert.throws(() => call(...args, '--vault', 'base'), /read-only|access/i);
  assert.throws(() => call('share', 'Knowledge/Common.md', '--to', 'base'), /read-only/);
  assert.throws(() => call('mode', 'manual', '--vault=other'));
  assert.throws(() => call('mode', 'manual', '--vault', 'personal', '--vault', 'base'));
  assert.throws(() => call('vault', 'remove', 'personal'));
  assert.throws(() => call('vault', 'remove', 'missing'));
  call('vault', 'remove', 'base');
  assert.ok(fs.existsSync(folder('base')));
  assert.equal(call('vault', 'list').length, 1);
});
test('share and promote preview only selected lines, bind both revisions and never stage or overwrite', (t) => {
  const { call, add, git, commit, folder } = fixture(t);
  add('friends', 'shared', 'read-write');
  add('dev', 'team', 'contribute');
  commit('own', 'Private.md', 'secret=example\nsafe line\nrestricted');
  assert.throws(() => call('share', 'Knowledge/Private.md', '--to', 'friends'), /sensitive/);
  const preview = () => call('share', 'Knowledge/Private.md', '--lines', '2-2', '--to', 'friends');
  const first = preview();
  assert.equal(first.content, 'safe line\n');
  assert.equal(git('friends', 'status', '--porcelain'), '');
  assert.throws(() => call('apply', first.digest, '--vault', 'dev'));
  commit('friends', 'Moved.md', 'other');
  assert.throws(() => call('apply', first.digest, '--vault', 'friends'), /changed/);
  const next = preview();
  const applied = call('apply', next.digest, '--vault', 'friends');
  assert.equal(fs.readFileSync(path.join(folder('friends'), applied.path), 'utf8'), next.content);
  assert.equal(git('friends', 'diff', '--cached', '--name-only'), '');
  assert.throws(() => call('apply', next.digest, '--vault', 'friends'));
  const pr = call('promote', 'Knowledge/Common.md', '--vault', 'friends', '--to', 'dev');
  commit('friends', 'New.md', 'moved');
  assert.throws(() => call('apply', pr.digest, '--vault', 'dev'), /changed/);
  assert.throws(() => call('share', 'Knowledge/Common.md', '--to', 'personal'));
});
test('registry checks current private membership and does not register or clone inaccessible entries', (t) => {
  const { call, folder, seed, env } = fixture(t);
  const file = folder('registry.json');
  fs.writeFileSync(
    file,
    JSON.stringify({
      vaults: ['policy', 'dev', 'blocked', 'public'].map((name) => ({
        name,
        type: name === 'policy' ? 'organization' : 'team',
        repository: 'sample/' + name,
      })),
    }),
  );
  const registry = call('discover', file);
  assert.deepEqual(
    registry.map((x) => x.name),
    ['policy', 'dev'],
  );
  assert.equal(call('vault', 'list').length, 1);
  seed('policy');
  call('join', file, 'policy', folder('policy'));
  assert.equal(call('status', '--vault', 'policy').access, 'read-only');
  assert.equal(call('search', 'ทุกคน', '--all').results.length, 2);
  env.DENY = 'policy';
  const denied = call('search', 'ทุกคน', '--all');
  assert.equal(denied.results.length, 1);
  assert.equal(denied.errors[0].vault, 'policy');
  assert.throws(() => call('read', 'Knowledge/Common.md', '--vault', 'policy'));
  assert.throws(() => call('join', file, 'blocked', folder('policy')));
});
test('isolated queues and locks, local drafts and opt-in hooks publish only the selected vault', (t) => {
  const { call, add, invoke, commit, git, config, folder } = fixture(t);
  const data = {
    title: 'sample',
    scope: 'project',
    subject: 'demo',
    finding: 'new',
    evidence: 'trial',
    status: 'proposed',
    verified_on: null,
  };
  const personal = invoke(cli, ['draft'], data);
  for (const name of ['friends', 'dev']) {
    add(name, name === 'dev' ? 'team' : 'shared', 'read-write');
    call('connect', 'sample/' + name, '--vault', name);
    const draft = invoke(cli, ['draft', '--vault', name], data);
    assert.notEqual(draft, personal);
    assert.ok(draft.includes(path.join('vaults', name, 'inbox')));
    const sha = commit(name, 'New.md', 'verified');
    call('queue', sha, '--vault', name);
    assert.throws(() => call('vault', 'remove', name), /queue/i);
  }
  call('mode', 'reviewed', '--vault', 'friends');
  assert.equal(call('status').queued, null);
  fs.mkdirSync(path.join(config, 'sync.lock'));
  assert.deepEqual(invoke(hook, [], { hook_event_name: 'Stop', agent_id: 'child' }), {});
  assert.match(
    invoke(hook, [], { hook_event_name: 'Stop', session_id: 'trial' }).systemMessage,
    /friends/,
  );
  assert.equal(call('status', '--vault', 'friends').queued, null);
  assert.equal(call('status', '--vault', 'dev').queued, git('dev', 'rev-parse', 'HEAD'));
  assert.notEqual(git('dev.git', 'rev-parse', 'main'), git('dev', 'rev-parse', 'HEAD'));
  assert.equal(git('friends.git', 'rev-parse', 'main'), git('friends', 'rev-parse', 'HEAD'));
  fs.rmdirSync(path.join(config, 'sync.lock'));
  call('unqueue', '--vault', 'dev');
  assert.ok(fs.existsSync(folder('dev')));
});
test('organization contribution requires separate reviewed branch and leaves default branch unchanged', (t) => {
  const { call, add, git, commit } = fixture(t);
  add('corp', 'organization', 'contribute');
  call('connect', 'sample/corp', '--vault', 'corp');
  const base = git('corp', 'rev-parse', 'HEAD');
  assert.throws(() => call('propose', base, '--vault', 'corp'), /branch/);
  git('corp', 'switch', '-c', 'proposal');
  const sha = commit('corp', 'Proposal.md', 'proposed knowledge');
  assert.throws(() => call('queue', sha, '--vault', 'corp'), /access|contribute/i);
  assert.throws(() => call('mode', 'reviewed', '--vault', 'corp'));
  assert.throws(() => call('propose', sha.slice(0, 8), '--vault', 'corp'));
  assert.equal(call('propose', sha, '--vault', 'corp').number, 10);
  assert.equal(git('corp.git', 'rev-parse', 'main'), base);
  assert.equal(git('corp.git', 'rev-parse', 'knowledge/' + sha), sha);
});
test('approved branch evidence excludes proposals, denied membership cannot be downgraded to offline access', (t) => {
  const { call, add, git, commit, env } = fixture(t);
  add('company', 'organization', 'contribute');
  call('connect', 'sample/company', '--vault', 'company');
  git('company', 'switch', '-c', 'candidate');
  commit('company', 'Policy.md', 'untested-standard');
  assert.deepEqual(call('search', 'untested-standard', '--vault', 'company'), []);
  assert.throws(() => call('read', 'Knowledge/Policy.md', '--vault', 'company'), /tracked/);
  env.DENY = 'company';
  assert.throws(() => call('search', 'ทุกคน', '--vault', 'company'));
  call('disconnect', '--vault', 'company');
  assert.throws(() => call('search', 'ทุกคน', '--vault', 'company'), /reconnect/i);
});
test('named init, no accidental fallback to Personal, preview tampering and preserved draft isolation', (t) => {
  const { call, folder, config } = fixture(t);
  call('vault', 'init', 'work', 'team', folder('work'), '--directory', 'Docs', '--access', 'contribute');
  assert.equal(call('status', '--vault', 'work').knowledgeDirectory, 'Docs');
  assert.equal(call('status').knowledgeDirectory, 'Knowledge');
  assert.throws(() => call('vault', 'init', 'work', 'team', folder('dup')));
  assert.ok(!fs.existsSync(folder('dup')));
  const p = call('share', 'Knowledge/Common.md', '--to', 'work');
  const file = path.join(config, 'vaults', 'work', 'previews', p.digest + '.json');
  fs.appendFileSync(file, ' ');
  assert.throws(() => call('apply', p.digest, '--vault', 'work'), /changed/);
  assert.ok(!fs.existsSync(path.join(folder('work'), p.destination)));
});
test('registry refuses mismatched pinned IDs and changing the effective destination', (t) => {
  const { call, folder, seed } = fixture(t);
  seed('team');
  const f = folder('conf.json');
  fs.writeFileSync(
    f,
    JSON.stringify({
      vaults: [{ name: 'team', type: 'team', repository: 'sample/team', repositoryId: 999 }],
    }),
  );
  assert.deepEqual(call('discover', f), []);
  assert.throws(() => call('join', f, 'team', folder('team')));
  assert.deepEqual(
    call('vault', 'list').map((v) => v.name),
    ['personal'],
  );
});
test('an unavailable team cannot stop SessionStart pulling an update from another vault', (t) => {
  const { call, folder, add, git, commit, invoke } = fixture(t);
  add('bad', 'team');
  add('help', 'shared');
  call('connect', 'sample/help', '--vault', 'help');
  call('mode', 'pull', '--vault', 'help');
  git('own', 'clone', folder('help.git'), folder('publisher'));
  commit('publisher', 'News.md', 'release bulletin');
  git('publisher', 'push', 'origin', 'main');
  fs.renameSync(folder('bad'), folder('gone'));
  const start = invoke(hook, [], { hook_event_name: 'SessionStart', source: 'startup' });
  assert.match(start.hookSpecificOutput.additionalContext, /bad paused/);
  assert.match(start.hookSpecificOutput.additionalContext, /help Updated/);
  assert.equal(call('search', 'bulletin', '--vault', 'help').length, 1);
});
test('group-only users cannot accidentally alias an existing group as personal or nest another checkout', (t) => {
  const { config, call, folder, add } = fixture(t);
  add('central', 'organization');
  fs.unlinkSync(path.join(config, 'profile.json'));
  assert.equal(call('vault', 'list').length, 1);
  assert.throws(() => call('setup', folder('central')), /overlap/);
  assert.throws(() => call('init', path.join(folder('central'), 'inner')), /overlap/);
  assert.throws(() => call('vault', 'init', 'sub', 'team', path.join(config, 'inside')), /overlap/);
  assert.equal(call('search', 'ทุกคน', '--all').results.length, 1);
});
test('a public or read-only remote cannot receive a contribution through a local access label', (t) => {
  const { call, add, git, commit } = fixture(t);
  add('policy', 'team', 'contribute');
  call('connect', 'sample/policy', '--vault', 'policy');
  git('policy', 'switch', '-c', 'change');
  const sha = commit('policy', 'Policy.md', 'proposal');
  assert.throws(() => call('propose', sha, '--vault', 'policy'), /access/);
  assert.equal(git('policy.git', 'branch', '--list', 'knowledge/*'), '');
  add('public', 'shared', 'read-write');
  assert.throws(() => call('connect', 'sample/public', '--vault', 'public'), /identity/);
});

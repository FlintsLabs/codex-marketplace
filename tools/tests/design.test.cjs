'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '../..')
const dir = path.join(root,'plugins/flintslabs-design')
const read = f => fs.readFileSync(path.join(dir,f),'utf8').replace(/\r\n/g,'\n')
const json = f => JSON.parse(read(f))
const catalog = JSON.parse(fs.readFileSync(path.join(root,'.agents/plugins/marketplace.json'),'utf8'))
const names = ['flintslabs-motion','flintslabs-ux-ui']

test('one opt-in design entry and two discoverable skills',()=>{
  const entries = catalog.plugins.filter(p=>p.name==='flintslabs-design')
  assert.equal(entries.length,1)
  const entry=entries[0]
  assert.equal(entry.policy.installation,'AVAILABLE')
  assert.deepEqual(entry.source,{source:'local',path:'./plugins/flintslabs-design'})
  const manifest=json('plugin.json')
  assert.equal(manifest.name,entry.name)
  assert.match(manifest.version,/^\d+\.\d+\.\d+$/)
  assert.deepEqual(fs.readdirSync(path.join(dir,'skills')).sort(),names)
  for (const name of names) {
    const doc=read('skills/'+name+'/SKILL.md')
    assert.equal(doc.split('\n')[1],'name: '+name)
    assert.match(doc,/^description: .+/m)
    for(const ref of doc.matchAll(/\]\(([^)]+)\)/g)){
      const target=path.resolve(dir,'skills',name,ref[1])
      assert.ok(target.startsWith(dir+path.sep) && fs.statSync(target).isFile(),ref[1])
    }
  }
})

test('design ships only reviewed text files, no scripts, symlinks, hooks or MCP',()=>{
  const expected=['README.md','plugin.json','references/external-plugins.json','references/motion-patterns.json',...names.map(n=>'skills/'+n+'/SKILL.md')]
  const files=[]
  function visit(folder){
    for(const e of fs.readdirSync(folder,{withFileTypes:true})){
      const file=path.join(folder,e.name)
      if(e.isDirectory()) visit(file)
      else {
        assert.ok(e.isFile() && !e.isSymbolicLink(),file)
        files.push(path.relative(dir,file).split(path.sep).join('/'))
      }
    }
  }
  visit(dir)
  assert.deepEqual(files.sort(),expected.sort())
  const m=json('plugin.json')
  assert.deepEqual(Object.keys(m.extensions),['com.openai'])
  assert.deepEqual(Object.keys(m.extensions['com.openai']),['interface'])
  for (const field of ['hooks','mcpServers','apps','dependencies','scripts']) assert.ok(!(field in m))
})

test('only metadata in optional references and all ten examples have an offline alternative',()=>{
  const refs=json('references/external-plugins.json')
  assert.ok(refs.length)
  for(const ref of refs){
    assert.deepEqual(Object.keys(ref).sort(),['capabilities','name','optional','repository'])
    assert.equal(ref.optional,true)
    assert.match(ref.repository,/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/)
    for(const cap of ref.capabilities) assert.match(cap,/^[a-z-]+$/)
  }
  const patterns=json('references/motion-patterns.json')
  assert.deepEqual(patterns.map(p=>p.id),Array.from({length:10},(_,i)=>String(i+1).padStart(2,'0')))
  assert.equal(new Set(patterns.map(p=>p.name)).size,10)
  for(const p of patterns){
    assert.ok(p.reduced && p.when && p.check && p.demoMs>0)
    assert.equal(new URL(p.inspiration).protocol,'https:')
  }
})

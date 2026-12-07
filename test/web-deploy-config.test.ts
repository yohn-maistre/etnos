import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
// @ts-expect-error: a plain .mjs script without type declarations
import {stripJsonc,withoutServices} from '../scripts/web-deploy-config.mjs'

test('deploy config: the web Worker config parses, and a named service binding is left out',()=>{
  const config=JSON.parse(stripJsonc(readFileSync('wrangler.web.jsonc','utf8')))
  assert.equal(config.name,'strata-preview','the live Worker name is kept')
  assert.match(config.vars.ETNOS_SOURCE_ORIGINS,/^https:\/\//,'// inside a string is not a comment')
  assert.deepEqual(config.services.map((s:{binding:string})=>s.binding).sort(),['RESIDENT_PI','WATCH_NEWS'])
  const fresh=withoutServices(config,['WATCH_NEWS'])
  assert.deepEqual(fresh.services.map((s:{binding:string})=>s.binding),['RESIDENT_PI'])
  assert.deepEqual({...fresh,services:undefined},{...config,services:undefined},'nothing else changes')
  assert.equal('services' in withoutServices(config,['WATCH_NEWS','RESIDENT_PI']),false)
  assert.throws(()=>withoutServices(config,['WATCH_NEW']),/No service binding named WATCH_NEW/,'a typo fails the deploy')
})

test('deploy config: comments and trailing commas go, strings stay',()=>{
  assert.deepEqual(JSON.parse(stripJsonc('{\n // note\n "a": "x // y /* z */", /* block */ "b": [1, 2,],\n}')),{a:'x // y /* z */',b:[1,2]})
  assert.deepEqual(JSON.parse(stripJsonc('{"q": "say \\"hi\\" // ok"}')),{q:'say "hi" // ok'})
})

test('deploy configs: vars use the ETNOS_ names; secrets and the Durable Object binding keep their historical names',()=>{
  for(const file of ['wrangler.jsonc','wrangler.web.jsonc','wrangler.web-test.jsonc','wrangler.test.jsonc']){
    const config=JSON.parse(stripJsonc(readFileSync(file,'utf8')))
    assert.deepEqual(Object.keys(config.vars).filter(k=>!k.startsWith('ETNOS_')),[],`${file} vars`)
    assert.deepEqual(config.durable_objects.bindings.map((b:{name:string})=>b.name),['STRATA'],`${file} keeps the binding the live Worker has`)
  }
  const web=JSON.parse(stripJsonc(readFileSync('wrangler.web.jsonc','utf8')))
  assert.deepEqual(web.secrets.required,['STRATA_OAUTH_JWK','STRATA_AUTH_SEAL_KEY'],'secret values cannot be read back, so their names stay')
})

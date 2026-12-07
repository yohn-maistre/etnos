import {test} from 'node:test'
import assert from 'node:assert/strict'
import {etnosEnv} from '../src/core/env.ts'

test('ETNOS_ settings are read first and the older STRATA_ names still work',()=>{
  const binding={getByName(){return 'stub'}}
  const env=etnosEnv({STRATA_ORIGIN:'https://old.example',ETNOS_ORIGIN:'https://etnos.example',STRATA_NODE:'preview',STRATA:binding,OPENALEX_API_KEY:'k'})
  assert.equal(env.ETNOS_ORIGIN,'https://etnos.example')
  assert.equal(env.ETNOS_NODE,'preview','a deployment that only sets the old name keeps working')
  assert.equal(env.STRATA,binding,'bindings pass through unchanged')
  assert.equal(env.OPENALEX_API_KEY,'k')
  assert.equal('STRATA_ORIGIN' in env,false,'code reads one name for each setting')
  assert.deepEqual(etnosEnv({STRATA_MODEL_KEY:'secret'}),{ETNOS_MODEL_KEY:'secret'})
  assert.deepEqual(etnosEnv({ETNOS_MODEL_KEY:'new',STRATA_MODEL_KEY:'old'}),{ETNOS_MODEL_KEY:'new'})
})

test('each deployment setting: the old name alone, the new name alone, and the new name winning over the old',()=>{
  const names=['ORIGIN','NODE','AUTH_MODE','ENROLLMENT_MODE','CLIENT_NAME','STEWARD_DID','COLLECTION','PUBLISHING_ENABLED','OAUTH_HOSTS','DECISIONS_ENABLED','RESIDENT_RESEARCH','CATALOGUE','SITUS_SUBDOMAINS','SOURCE_ORIGINS','ACCOUNT_HOST','MODEL_FAST','MODEL_SYNTHESIS','MODEL_BASE_URL','RESIDENT_DAILY_CALLS']
  for(const name of names){
    const read=(env:Record<string,string>)=>(etnosEnv(env) as Record<string,string>)['ETNOS_'+name]
    assert.equal(read({['STRATA_'+name]:'old'}),'old',`STRATA_${name} alone`)
    assert.equal(read({['ETNOS_'+name]:'new'}),'new',`ETNOS_${name} alone`)
    assert.equal(read({['STRATA_'+name]:'old',['ETNOS_'+name]:'new'}),'new',`ETNOS_${name} wins`)
    assert.equal(read({['ETNOS_'+name]:'new',['STRATA_'+name]:'old'}),'new',`ETNOS_${name} wins whatever the order`)
    assert.equal(read({['STRATA_'+name]:'old',['ETNOS_'+name]:''}),'','an empty ETNOS_ value is still the value set')
  }
})

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {estimate,newMeter,addUsage} from '../src/modules/ai/meter.ts'

test('Missing token counts and rates stay unknown',()=>{
 assert.deepEqual(estimate(null,{input:2,output:4}),{tokens:null,cost:null})
 assert.deepEqual(estimate({total_tokens:45},{input:2,output:4}),{tokens:45,cost:null})
 assert.equal(estimate({prompt_tokens:5,completion_tokens:3},{input:null,output:4}).cost,null)
})
test('Monthly estimates use the rates at the time of each call',()=>{
 const m=newMeter()
 addUsage(m,{prompt_tokens:200000,completion_tokens:100000},{input:3,output:4})
 addUsage(m,null,{input:1,output:2})
 assert.deepEqual([m.calls,m.tokens,m.cost,m.unmetered,m.unpriced],[2,300000,1,1,1])
 m.period='2000-01'
 addUsage(m,{total_tokens:2},{input:null,output:null})
 assert.deepEqual([m.calls,m.tokens,m.cost],[1,2,0])
})

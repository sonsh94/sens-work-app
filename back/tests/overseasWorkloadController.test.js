'use strict';
const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm'), path=require('node:path');
function setup() {
  const calls=[];let released=false;
  const conn={query:async(sql,vals)=>{calls.push({sql,vals});return [[]];},release:()=>{released=true;}};
  const context={require:p=>p.includes('database')?{pool:{getConnection:async()=>conn}}:require('../src/services/overseasWorkload'),exports:{},console};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../src/controllers/overseasWorkloadController.js'),'utf8'),context);
  const response={code:200,body:null,status(s){this.code=s;return this;},json(b){this.body=b;}};
  return {get:context.exports.get,response,calls,released:()=>released};
}
test('invalid, reversed and oversized periods are rejected before querying',async()=>{
  for(const [from,to] of [['2026-02-30','2026-03-01'],['2026-12-02','2026-12-01'],['2020-01-01','2026-12-01']]){
    const s=setup();await s.get({query:{from,to}},s.response);assert.equal(s.response.code,400);assert.equal(s.calls.length,0);
  }
});
test('query is approved overseas only, parameterized and unpaginated for accurate totals',async()=>{
  const s=setup();
  await s.get({query:{from:'2026-12-01',to:'2026-12-31',worker:"x' OR 1=1",country:'TW'}},s.response);
  assert.equal(s.response.code,200);assert.equal(s.calls.length,1);
  const {sql,vals}=s.calls[0];
  assert.match(sql,/approval_status = 'APPROVED'/);assert.match(sql,/<> 'KR'/);assert.match(sql,/IS NOT NULL/);
  assert.ok(!sql.includes("x' OR"));assert.ok(vals.includes("%x' OR 1=1%"));
  assert.ok(!sql.includes('LIMIT'));assert.ok(s.released());
});

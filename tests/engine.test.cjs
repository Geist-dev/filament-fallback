'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {analyze,normalize,LIMITS}=require('../src/engine.js');
const sample=require('../examples/weekend.json');
function scenario(caps,needs,unc=0) {
  return {spools:caps.map((net,i)=>({id:'s'+i,profile:'P',net,reserve:0,uncertainty:Math.min(net,unc)})),
    jobs:needs.map((grams,i)=>({id:'j'+i,profile:'P',grams,overhead:0}))};
}
// Independent oracle: brute force complete assignments, using original job order,
// no sorting, symmetry pruning, greedy seed or memoization.
function oracle(input,caps) {
  const remain=caps.slice();
  function visit(i) {
    if(i===input.jobs.length)return true;
    const j=input.jobs[i],n=j.grams+j.overhead;
    for(let s=0;s<remain.length;s++) if(input.spools[s].profile===j.profile&&remain[s]>=n){
      remain[s]-=n;
      const ok=visit(i+1);remain[s]+=n;
      if(ok)return true;
    }
    return false;
  }
  return visit(0);
}
function validatePlan(input,caps,p) {
  assert.ok(p);
  assert.equal(p.assignments.length,input.jobs.length);
  assert.equal(new Set(p.assignments.map(a=>a.job)).size,input.jobs.length);
  const loads=caps.map(()=>0);
  for(const a of p.assignments){
    const j=input.jobs.find(j=>j.id===a.job), s=input.spools.findIndex(s=>s.id===a.spool);
    assert.ok(j&&s!==-1);assert.equal(j.profile,input.spools[s].profile);assert.equal(a.profile,j.profile);
    assert.equal(a.required,j.grams+j.overhead);loads[s]+=a.required;
  }
  assert.equal(p.spools.length,caps.length);
  p.spools.forEach((s,i)=>{
    assert.equal(s.id,input.spools[i].id);assert.equal(s.usable,caps[i]);
    assert.equal(s.assigned,loads[i]);assert.equal(s.slack,caps[i]-loads[i]);assert.ok(s.slack>=0);
  });
}
function verify(r,input,exactRequired=true) {
  const caps=input.spools.map(s=>s.net-s.reserve),low=input.spools.map(s=>Math.max(0,s.net-s.reserve-s.uncertainty));
  for(const [result,cs] of [[r.nominal,caps],[r.simultaneous,low]]) {
    const expected=oracle(input,cs);
    if(exactRequired||result.status!=='unknown')assert.equal(result.status,expected?'fits':'no-fit');
    if(result.status==='fits')validatePlan(input,cs,result.plan);
    else assert.equal(result.plan,null);
  }
  if(r.nominal.status!=='fits'){assert.deepEqual(r.tolerance,[]);return;}
  assert.equal(r.tolerance.length,caps.length);
  for(const [i,t] of r.tolerance.entries()){
    let max=-1;
    for(let loss=0;loss<=caps[i];loss++){
      const c=caps.slice();c[i]-=loss;
      if(oracle(input,c))max=loss;
    }
    assert.ok(t.lower>=t.fixed&&t.lower<=max&&max<=t.upper&&t.upper<=caps[i]);
    assert.equal(t.exact,t.lower===t.upper);
    if(exactRequired)assert.equal(t.lower,max);
    const c=caps.slice();c[i]-=t.lower;validatePlan(input,c,t.lowerPlan);
    const u=Math.min(input.spools[i].uncertainty,caps[i]);
    if(t.uncertaintyStatus!=='unknown')assert.equal(t.uncertaintyStatus,u<=max?'fits':'no-fit');
  }
}
test('example: each uncertainty fits separately, all together do not',()=>{
  const r=analyze(sample);
  assert.equal(r.nominal.status,'fits');assert.equal(r.simultaneous.status,'no-fit');
  assert.deepEqual(r.tolerance.map(t=>[t.fixed,t.lower,t.upper,t.uncertaintyStatus]),
    [[10,40,40,'fits'],[10,40,40,'fits'],[20,40,40,'fits'],[30,30,30,'fits']]);
  verify(r,sample);
});
test('exact search succeeds when first-fit-decreasing fails',()=>{
  const s=scenario([100,100],[60,50,30,20,20,20]),r=analyze(s);
  assert.equal(r.nominal.status,'fits');assert.ok(r.states>0);verify(r,s);
});
test('enough total mass, but whole-job fragmentation proves infeasible',()=>{
  const s=scenario([100,100],[60,60,60]);
  const r=analyze(s);assert.equal(r.nominal.status,'no-fit');
  assert.equal(r.nominal.profiles[0].reason,'fragmentation');verify(r,s);
});
test('one job too big, total sufficient',()=>{
  const r=analyze(scenario([30,30],[50]));
  assert.equal(r.nominal.profiles[0].reason,'single-job');
});
test('no mixing profiles, even if labels differ only by case',()=>{
  const s=scenario([100],[50]);s.jobs[0].profile='p';const r=analyze(s);
  assert.equal(r.nominal.status,'no-fit');verify(r,s);
});
test('reserve never allocated and uncertainty clamps effective capacity at zero',()=>{
  const s=scenario([50,20],[10],30);
  s.spools[0].reserve=48;s.spools[1].reserve=10;
  const r=analyze(s);assert.equal(r.nominal.status,'fits');assert.equal(r.simultaneous.status,'no-fit');
  assert.equal(r.tolerance[0].effectiveLoss,2);verify(r,s);
});
test('unused profile and empty spool can be lost completely',()=>{
  const s=scenario([10,0,20],[10]);s.spools[2].profile='Other';
  const r=analyze(s);assert.deepEqual(r.tolerance.map(t=>t.lower),[0,0,20]);verify(r,s);
});
test('bounded search never claims impossibility from an incomplete search',()=>{
  const s=scenario([100,100],[60,50,30,20,20,20]),r=analyze(s,{maxStates:0});
  assert.equal(r.nominal.status,'unknown');verify(r,s,false);
  const b=analyze(sample,{maxStates:0});
  assert.ok(b.tolerance.some(x=>!x.exact));verify(b,sample,false);
});
test('witnesses and exact bounds match exhaustive oracle on 600 randomized batches',()=>{
  let seed=38457;
  const rand=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return (seed>>>8)%n;};
  for(let trial=0;trial<600;trial++){
    const s=scenario(Array.from({length:1+rand(4)},()=>rand(22)),Array.from({length:1+rand(6)},()=>1+rand(15)));
    s.spools.forEach(x=>{x.profile=rand(4)?'P':'Q';x.reserve=rand(x.net+1);x.uncertainty=rand(x.net+1);});
    s.jobs.forEach(x=>{x.profile=rand(4)?'P':'Q';x.overhead=rand(3);});
    verify(analyze(s),s);
  }
});
test('bounded intervals contain oracle truth on 250 seeded cases',()=>{
  let seed=92897;
  const rand=n=>{seed=(Math.imul(seed,1103515245)+12345)>>>0;return (seed>>>8)%n;};
  for(let t=0;t<250;t++){
    const s=scenario(Array.from({length:2+rand(3)},()=>5+rand(15)),Array.from({length:3+rand(4)},()=>1+rand(12)),4);
    verify(analyze(s,{maxStates:rand(4)}),s,false);
  }
});
test('largest input has bounded work and valid full plan',()=>{
  const s=scenario(Array(12).fill(10000),Array(24).fill(100),100);
  const r=analyze(s);assert.equal(r.nominal.status,'fits');
  assert.equal(r.simultaneous.status,'fits');assert.ok(r.tolerance.every(x=>x.exact&&x.lower===10000));
  validatePlan(s,Array(12).fill(10000),r.nominal.plan);
});
test('input validation, duplicate IDs and integer grams',()=>{
  const base=scenario([10],[8]);
  for(const mutate of [
    s=>{s.spools=[];},s=>{s.jobs=[];},s=>{s.spools[0].net=1.5;},
    s=>{s.spools[0].reserve=11;},s=>{s.spools[0].uncertainty=11;},
    s=>{s.jobs[0].grams=0;},s=>{s.jobs[0].overhead=-1;},
    s=>{s.jobs.push(s.jobs[0]);},s=>{s.spools.push(s.spools[0]);},
    s=>{s.jobs[0].profile=' ';},s=>{s.jobs[0].id='a\nb';},
    s=>{s.jobs[0].extra=0;},s=>{s.spools[0].net='10';},
    s=>{s.jobs=Array.from({length:25},(_,i)=>({...s.jobs[0],id:String(i)}));}
  ]) {const s=structuredClone(base);mutate(s);assert.throws(()=>analyze(s));}
  assert.throws(()=>analyze(base,{maxStates:LIMITS.maxStates+1}));
});
test('determinism, input immutable and JSON serializable',()=>{
  const before=JSON.stringify(sample),a=analyze(sample),b=analyze(sample);
  assert.equal(JSON.stringify(a),JSON.stringify(b));
  assert.equal(JSON.stringify(sample),before);
  assert.deepEqual(normalize(sample),sample);assert.deepEqual(JSON.parse(JSON.stringify(a)),a);
});

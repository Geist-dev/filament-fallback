/* Filament Fallback — independent, deterministic integer-gram planner. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FilamentFallback = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const LIMITS = Object.freeze({ spools: 12, jobs: 24, grams: 10000, maxStates: 50000, defaultStates: 10000 });
  const sum = xs => xs.reduce((a,b) => a+b, 0);
  function exactObject(x, fields, label) {
    if (!x || typeof x !== 'object' || Array.isArray(x) ||
        Object.keys(x).sort().join('|') !== fields.slice().sort().join('|'))
      throw new TypeError(label + ': expected fields ' + fields.join(', '));
  }
  function label(x, at) {
    if (typeof x !== 'string' || x.length < 1 || x.length > 64 || x !== x.trim() || /[\u0000-\u001f\u007f]/.test(x))
      throw new TypeError(at + ': use 1–64 visible characters, without surrounding whitespace');
    return x;
  }
  function grams(x, at, min=0) {
    if (!Number.isInteger(x) || x < min || x > LIMITS.grams)
      throw new RangeError(at + ': use whole grams ' + min + '–' + LIMITS.grams);
    return x;
  }
  function normalize(input) {
    exactObject(input, ['spools','jobs'], 'Scenario');
    if (!Array.isArray(input.spools) || input.spools.length < 1 || input.spools.length > LIMITS.spools)
      throw new RangeError('Use 1–' + LIMITS.spools + ' spools');
    if (!Array.isArray(input.jobs) || input.jobs.length < 1 || input.jobs.length > LIMITS.jobs)
      throw new RangeError('Use 1–' + LIMITS.jobs + ' print jobs');
    const seenSpools = new Set(), seenJobs = new Set();
    const spools = input.spools.map((x,i) => {
      const at = 'Spool ' + (i+1);
      exactObject(x, ['id','profile','net','reserve','uncertainty'], at);
      const id = label(x.id, at+' ID'), profile = label(x.profile, at+' profile');
      if (seenSpools.has(id)) throw new TypeError('Duplicate spool ID: '+id);
      seenSpools.add(id);
      const net=grams(x.net, at+' net'), reserve=grams(x.reserve, at+' reserve'), uncertainty=grams(x.uncertainty, at+' uncertainty');
      if (reserve > net || uncertainty > net) throw new RangeError(at + ': reserve and uncertainty each must not exceed net');
      return {id,profile,net,reserve,uncertainty};
    });
    const jobs = input.jobs.map((x,i) => {
      const at='Job '+(i+1);
      exactObject(x,['id','profile','grams','overhead'],at);
      const id=label(x.id,at+' ID'), profile=label(x.profile,at+' profile');
      if (seenJobs.has(id)) throw new TypeError('Duplicate job ID: '+id);
      seenJobs.add(id);
      return {id,profile,grams:grams(x.grams,at+' slicer estimate',1),overhead:grams(x.overhead,at+' overhead')};
    });
    return {spools,jobs};
  }
  // Returns an assignment indexed by the original job IDs, never a partial plan.
  function solveGroup(spools, jobs, caps, maxStates) {
    const ordered=jobs.slice().sort((a,b)=>b.need-a.need || a.index-b.index);
    const capacity=spools.map(s=>caps[s.index]);
    if (sum(ordered.map(j=>j.need)) > sum(capacity))
      return {status:'no-fit', reason:'total-capacity', states:0};
    if (ordered.some(j=>j.need > Math.max(0,...capacity)))
      return {status:'no-fit', reason:'single-job', states:0};
    const remaining=capacity.slice(), choices=[];
    function witness() { return choices.map((s,i)=>({jobIndex:ordered[i].index,spoolIndex:spools[s].index})); }
    // First fit descending: fast complete witness, not a proof of failure.
    let greedy=true;
    for (const j of ordered) {
      const s=remaining.findIndex(c=>c>=j.need);
      if (s<0) { greedy=false; break; }
      choices.push(s); remaining[s]-=j.need;
    }
    if (greedy) return {status:'fits', assignments:witness(),states:0};
    capacity.forEach((v,i)=>{remaining[i]=v;});
    choices.length=0;
    let states=0;
    const failed=new Set();
    function visit(i) {
      if (i===ordered.length) return 'fits';
      if (states>=maxStates) return 'unknown';
      states++;
      // Equal residual capacities are interchangeable within an exact profile.
      const key=i+':'+remaining.slice().sort((a,b)=>a-b).join(',');
      if (failed.has(key)) return 'no-fit';
      const need=ordered[i].need;
      const candidates=remaining.map((v,s)=>({v,s})).filter(c=>c.v>=need).sort((a,b)=>a.v-b.v||a.s-b.s);
      const tried=new Set();
      for (const {v,s} of candidates) {
        if (tried.has(v)) continue;
        tried.add(v);
        remaining[s]-=need; choices.push(s);
        const status=visit(i+1);
        if (status==='fits') return status;
        choices.pop(); remaining[s]+=need;
        if (status==='unknown') return status; // Never memoize an unsearched state.
      }
      failed.add(key);
      return 'no-fit';
    }
    const status=visit(0);
    return status==='fits' ? {status,assignments:witness(),states}
      : {status,reason:status==='unknown'?'search-bound':'fragmentation',states};
  }
  function analyze(input, options={}) {
    const data=normalize(input);
    const maxStates=options.maxStates===undefined?LIMITS.defaultStates:options.maxStates;
    if (!Number.isInteger(maxStates)||maxStates<0||maxStates>LIMITS.maxStates) throw new RangeError('Invalid maxStates');
    const spools=data.spools.map((s,index)=>({...s,index}));
    const jobs=data.jobs.map((j,index)=>({...j,index,need:j.grams+j.overhead}));
    const profiles=[...new Set(jobs.map(j=>j.profile))];
    const byProfile=profiles.map(profile=>({profile,spools:spools.filter(s=>s.profile===profile),jobs:jobs.filter(j=>j.profile===profile)}));
    const nominalCaps=spools.map(s=>s.net-s.reserve);
    const lowCaps=spools.map(s=>Math.max(0,s.net-s.reserve-s.uncertainty));
    let explored=0;
    function one(g,caps) { const result=solveGroup(g.spools,g.jobs,caps,maxStates); explored+=result.states; return result; }
    function plan(assignments,caps) {
      const sorted=assignments.slice().sort((a,b)=>a.jobIndex-b.jobIndex);
      const load=caps.map(()=>0);
      const rows=sorted.map(a=>{
        const job=jobs[a.jobIndex], spool=spools[a.spoolIndex];
        load[a.spoolIndex]+=job.need;
        return {job:job.id,spool:spool.id,profile:job.profile,required:job.need};
      });
      return {assignments:rows,spools:spools.map((s,i)=>({id:s.id,profile:s.profile,usable:caps[i],assigned:load[i],slack:caps[i]-load[i]}))};
    }
    function solveAll(caps) {
      const results=byProfile.map(g=>({profile:g.profile,...one(g,caps)}));
      const status=results.some(r=>r.status==='no-fit')?'no-fit':results.some(r=>r.status==='unknown')?'unknown':'fits';
      return {status,profiles:results.map(({profile,status,reason,states})=>({profile,status,reason:reason||null,states})),
        plan:status==='fits'?plan(results.flatMap(r=>r.assignments),caps):null};
    }
    const nominal=solveAll(nominalCaps), simultaneous=solveAll(lowCaps);
    const tolerance=[];
    // Only a known feasible nominal solution provides a valid lower bound.
    if (nominal.status==='fits') {
      const nominalAssignments=nominal.plan.assignments.map(a=>({
        jobIndex:jobs.findIndex(j=>j.id===a.job), spoolIndex:spools.findIndex(s=>s.id===a.spool)
      }));
      for (const s of spools) {
        const g=byProfile.find(x=>x.profile===s.profile);
        const capacity=nominalCaps[s.index], fixed=nominal.plan.spools[s.index].slack;
        let lo=fixed, hi=capacity+1, lowerAssignments=nominalAssignments;
        const test = loss => {
          const caps=nominalCaps.slice(); caps[s.index]-=loss;
          if (!g) return {status:'fits',assignments:[]};
          return one(g,caps);
        };
        function adopt(loss,r) {
          lo=loss;
          if (g) lowerAssignments=nominalAssignments.filter(a=>jobs[a.jobIndex].profile!==s.profile).concat(r.assignments);
        }
        let bounded=false;
        if (lo<capacity) {
          const end=test(capacity);
          if (end.status==='fits') adopt(capacity,end);
          else if (end.status==='no-fit') hi=capacity;
          else bounded=true;
        }
        if (!bounded) {
          while (hi-lo>1) {
            const mid=Math.floor((lo+hi)/2), r=test(mid);
            if (r.status==='fits') adopt(mid,r);
            else if (r.status==='no-fit') hi=mid;
            else {bounded=true;break;}
          }
        }
        const lowerCaps=nominalCaps.slice(); lowerCaps[s.index]-=lo;
        const upper=hi-1;
        const enteredLoss=Math.min(capacity,s.uncertainty);
        tolerance.push({spool:s.id,profile:s.profile,usable:capacity,fixed,lower:lo,upper,
          exact:lo===upper,uncertainty:s.uncertainty,effectiveLoss:enteredLoss,
          uncertaintyStatus:enteredLoss<=lo?'fits':enteredLoss>upper?'no-fit':'unknown',
          lowerPlan:plan(lowerAssignments,lowerCaps)});
      }
    }
    return {version:1,scenario:data,nominal,simultaneous,tolerance,states:explored,maxStatesPerSolve:maxStates};
  }
  return Object.freeze({LIMITS,normalize,analyze});
});

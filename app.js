'use strict';
(() => {
  const {analyze,normalize,LIMITS}=globalThis.FilamentFallback;
  const $=id=>document.getElementById(id);
  const fields={
    spool:[['id','Spool ID','text'],['profile','Compatibility profile','text'],['net','Net (g)','number'],['reserve','Reserve (g)','number'],['uncertainty','Uncertainty (g)','number']],
    job:[['id','Job ID','text'],['profile','Compatibility profile','text'],['grams','Estimate (g)','number'],['overhead','Overhead (g)','number']]
  };
  let report=null, rowCounter=0;
  function element(tag,text,cls) {
    const n=document.createElement(tag);
    if(text!==undefined)n.textContent=text;
    if(cls)n.className=cls;
    return n;
  }
  function showError(error) {$('error').hidden=!error;$('error').textContent=error||'';}
  function invalidate() {report=null;$('results').hidden=true;showError('');}
  function updateButtons() {
    $('add-spool').disabled=$('spool-rows').children.length>=LIMITS.spools;
    $('add-job').disabled=$('job-rows').children.length>=LIMITS.jobs;
    for(const kind of ['spool','job']) {
      const body=$(kind+'-rows');
      for(const row of body.children) row.querySelector('button').disabled=body.children.length<=1;
    }
  }
  function addRow(kind,data) {
    const body=$(kind+'-rows'), limit=LIMITS[kind==='spool'?'spools':'jobs'];
    if(body.children.length>=limit)return;
    const tr=element('tr'); const num=++rowCounter;
    for(const [key,name,type] of fields[kind]){
      const td=element('td');td.dataset.label=name;
      const input=element('input');input.type=type;input.value=String(data[key]);input.dataset.key=key;
      input.setAttribute('aria-label',kind+' '+num+' '+name);
      if(type==='number'){input.min=key==='grams'?'1':'0';input.max=String(LIMITS.grams);input.step='1';input.inputMode='numeric';}
      else input.maxLength=64;
      td.append(input);tr.append(td);
    }
    const td=element('td');td.dataset.label='Action';
    const button=element('button','Remove','remove');button.type='button';button.setAttribute('aria-label','Remove '+kind+' '+num);
    button.addEventListener('click',()=>{tr.remove();invalidate();updateButtons();});
    td.append(button);tr.append(td);body.append(tr);updateButtons();
  }
  function read() {
    const collect=kind=>Array.from($(kind+'-rows').children,row=>Object.fromEntries(Array.from(row.querySelectorAll('input'),input=>{
      const value=input.type==='number'?(input.value.trim()===''?NaN:Number(input.value)):input.value.trim();
      return [input.dataset.key,value];
    })));
    return normalize({spools:collect('spool'),jobs:collect('job')});
  }
  function load(data) {
    data=normalize(data);invalidate();rowCounter=0;
    $('spool-rows').replaceChildren();$('job-rows').replaceChildren();
    data.spools.forEach(s=>addRow('spool',s));data.jobs.forEach(j=>addRow('job',j));updateButtons();
  }
  const statusLabel={'fits':'Fits','no-fit':'Does not fit','unknown':'Not proven'};
  const reasons={'total-capacity':'insufficient total usable mass','single-job':'a whole job exceeds every compatible spool','fragmentation':'whole-job combinations cannot fit','search-bound':'search limit reached'};
  function showMetric(id,scenario) {
    $(id==='nominal'?'nominal-card':'low-card').dataset.status=scenario.status;
    $(id).textContent=statusLabel[scenario.status];
    $(id+'-detail').textContent=scenario.status==='fits'?'Complete, compatible assignment found.':
      scenario.profiles.filter(p=>p.status!=='fits').map(p=>p.profile+': '+reasons[p.reason]).join('; ');
  }
  function renderPlan(plan,title) {
    $('plan-title').textContent=title;
    $('plan').replaceChildren();
    if(!plan){$('plan').append(element('p','No complete assignment is available for this scenario.','hint'));return;}
    for(const spool of plan.spools){
      const card=element('article',undefined,'spool-card');
      card.append(element('h4',spool.id),element('p',spool.profile),
        element('p',spool.assigned+' g assigned / '+spool.usable+' g usable · '+spool.slack+' g spare'));
      const bar=element('div',undefined,'bar'), part=element('span',undefined,'fixed');
      part.style.width=(spool.usable?100*spool.assigned/spool.usable:0)+'%';bar.append(part);bar.setAttribute('aria-hidden','true');card.append(bar);
      const jobs=element('ul',undefined,'job-list');
      for(const a of plan.assignments.filter(a=>a.spool===spool.id)){
        const li=element('li');li.append(element('span',a.job),element('span',a.required+' g'));jobs.append(li);
      }
      if(!jobs.children.length)card.append(element('p','No jobs assigned.'));
      else card.append(jobs);
      $('plan').append(card);
    }
  }
  function deselect(){for(const b of $('margins').children)b.setAttribute('aria-pressed','false');}
  function render(r){
    $('results').hidden=false;
    showMetric('nominal',r.nominal);showMetric('low',r.simultaneous);
    $('states').textContent=r.states.toLocaleString('en-US');
    $('profile-results').replaceChildren();
    for(const p of r.nominal.profiles) {
      const low=r.simultaneous.profiles.find(q=>q.profile===p.profile);
      const row=element('div',undefined,'profile-row');
      row.append(element('b',p.profile),element('span','Nominal: '+statusLabel[p.status]),element('span','All-low: '+statusLabel[low.status]));
      $('profile-results').append(row);
    }
    $('margins-wrap').hidden=!r.tolerance.length;$('margins').replaceChildren();
    for(const m of r.tolerance) {
      const row=element('button',undefined,'margin-row');row.type='button';row.setAttribute('aria-pressed','false');
      const heading=element('span');
      heading.append(element('span',m.spool,'name'),element('small',m.profile+' · '+m.usable+' usable g'));
      const middle=element('span'), bar=element('span',undefined,'bar');bar.setAttribute('aria-hidden','true');
      for(const [cls,amt] of [['fixed',m.fixed],['replan',m.lower-m.fixed],['unknown',m.upper-m.lower]]){
        const part=element('span',undefined,cls);part.style.width=(m.usable?100*amt/m.usable:0)+'%';bar.append(part);
      }
      const proven=m.exact?m.lower+' g':m.lower+'–'+m.upper+' g';
      middle.append(bar,element('span','Fixed '+m.fixed+' g · replan '+proven,'numbers'));
      const right=element('span');const verdict=element('span',statusLabel[m.uncertaintyStatus]+' at '+m.uncertainty+' g loss','verdict');
      verdict.dataset.status=m.uncertaintyStatus;
      right.append(verdict,element('small',m.exact?'Exact model limit':'Bounded interval (not exact)'));
      row.append(heading,middle,right);
      row.addEventListener('click',()=>{deselect();row.setAttribute('aria-pressed','true');renderPlan(m.lowerPlan,m.spool+' · '+m.lower+' g proven loss');$('plan-title').scrollIntoView({block:'nearest'});});
      $('margins').append(row);
    }
    $('show-nominal').disabled=!r.nominal.plan;$('show-low').disabled=!r.simultaneous.plan;
    renderPlan(r.nominal.plan||r.simultaneous.plan,r.nominal.plan?'Nominal allocation':r.simultaneous.plan?'All-low allocation':'No complete assignment');
  }
  function calculate() {
    invalidate();
    try {report=analyze(read());render(report);}
    catch(e){showError(e.message);}
  }
  function download(value,name){
    const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)+'\n'],{type:'application/json'}));
    const a=element('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  $('setup').addEventListener('input',e=>{if(e.target.type!=='file')invalidate();});
  $('setup').addEventListener('submit',e=>{e.preventDefault();calculate();});
  $('add-spool').addEventListener('click',()=>{
    invalidate();let i=$('spool-rows').children.length+1;
    const used=new Set(Array.from($('spool-rows').querySelectorAll('[data-key=id]'),n=>n.value));
    while(used.has('Spool '+i))i++;
    addRow('spool',{id:'Spool '+i,profile:'PLA graphite',net:100,reserve:5,uncertainty:5});
  });
  $('add-job').addEventListener('click',()=>{
    invalidate();let i=$('job-rows').children.length+1;
    const used=new Set(Array.from($('job-rows').querySelectorAll('[data-key=id]'),n=>n.value));
    while(used.has('Job '+i))i++;
    addRow('job',{id:'Job '+i,profile:'PLA graphite',grams:20,overhead:2});
  });
  $('reset').addEventListener('click',()=>{load(globalThis.FALLBACK_EXAMPLE);calculate();});
  $('export-scenario').addEventListener('click',()=>{try{download(read(),'filament-scenario.json');showError('');}catch(e){showError(e.message);}});
  $('import-scenario').addEventListener('change',async e=>{
    const f=e.target.files[0];if(!f)return;
    try {
      if(f.size>65536)throw new Error('Scenario file exceeds 64 KiB.');
      const data=normalize(JSON.parse(await f.text()));
      load(data);calculate();
    } catch(e){invalidate();showError('Cannot load scenario: '+e.message);}
    finally{ $('import-scenario').value='';}
  });
  $('export-report').addEventListener('click',()=>{if(report)download(report,'filament-stress-test.json');});
  $('show-nominal').addEventListener('click',()=>{if(report){deselect();renderPlan(report.nominal.plan,'Nominal allocation');}});
  $('show-low').addEventListener('click',()=>{if(report){deselect();renderPlan(report.simultaneous.plan,'All-low allocation');}});
  load(globalThis.FALLBACK_EXAMPLE);calculate();
})();

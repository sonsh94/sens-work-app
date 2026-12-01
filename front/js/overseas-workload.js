(() => {
  'use strict';
  const $ = id => document.getElementById(id), form = $('filters');
  const token = localStorage.getItem('x-access-token');
  if (!token) { location.replace('./signin.html'); return; }
  const n = value => Number(value || 0).toLocaleString('ko-KR', { maximumFractionDigits: 1 });
  const hours = minutes => n(minutes / 60);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let data = null, criteria = null, request = 0, detailRequest = 0, selected = '', detailPage = 1;
  const localDate = date => {
    const parts = new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);
    return ['year','month','day'].map(key => parts.find(p=>p.type===key).value).join('-');
  };
  function preset(kind) {
    const now = localDate(new Date()), [y,m,d] = now.split('-').map(Number);
    let from = now.slice(0,7) + '-01', to = now;
    if (kind === 'last') {
      from = localDate(new Date(Date.UTC(y,m-2,1)));
      to = localDate(new Date(Date.UTC(y,m-1,0)));
    }
    if (kind === 'quarter') from = localDate(new Date(Date.UTC(y,m-3,1)));
    form.elements.from.value = from; form.elements.to.value = to;
  }
  async function api(params) {
    const response = await fetch('/wl/overseas-workload?' + params, {headers:{'x-access-token':token}});
    if (response.status === 401) { location.replace('./signin.html'); throw Error('로그인이 만료되었습니다.'); }
    const result = await response.json();
    if (!response.ok) throw Error(result.error || '조회에 실패했습니다.');
    return result;
  }
  async function load() {
    const seq = ++request;
    ++detailRequest; $('detail').close();
    data = null; $('dashboard').hidden = true;
    $('status').className = 'status'; $('status').textContent = '해외출장 작업이력을 불러오는 중입니다.';
    const params = new URLSearchParams(new FormData(form));
    params.set('country', params.get('country').trim().toUpperCase());
    params.set('worker', params.get('worker').trim());
    try {
      const result = await api(params);
      if (seq !== request) return;
      data = result; criteria = params;
      render();
      $('dashboard').hidden = false;
      $('status').textContent = result.summary.jobs ? '조회 완료 · ' + new Date().toLocaleTimeString('ko-KR') + ' 기준' : '이 기간에 승인된 해외 작업이력이 없습니다. 기간과 국가 조건을 확인해주세요.';
    } catch (err) {
      if (seq !== request) return;
      $('status').className = 'status error'; $('status').textContent = err.message;
    }
  }
  function render() {
    const s = data.summary;
    $('period').textContent = criteria.get('from') + ' — ' + criteria.get('to') + ' · 승인 이력';
    for (const [id,value] of [['k-jobs',n(s.jobs)],['k-hours',hours(s.minutes)],['k-total',hours(s.totalMinutes)],['k-none',hours(s.noneMinutes)],['k-move',hours(s.moveMinutes)],['k-people',n(s.people)]]) $(id).textContent = value;
    $('k-days').textContent = '기록된 인원·일수 ' + n(s.personDays) + '일';
    $('quality').hidden = !s.missing;
    $('quality').textContent = '시간 확인 필요 ' + n(s.missing) + '개 작업자 기록 · 누락 또는 잘못된 시간의 실작업시간은 합계에서 제외됩니다. NONE/MOVE는 유효한 기록값만 합산하며 총 투입시간은 불완전할 수 있습니다.';
    const workers = [...data.workers].sort((a,b)=>b.totalMinutes-a.totalMinutes).slice(0,10);
    const max = Math.max(1,...workers.map(p=>p.totalMinutes));
    $('ranking').innerHTML = workers.map(p=>'<div class="rank-row"><button class="rank-name" data-person="'+esc(p.key)+'">'+esc(p.name)+'</button><div class="bar-track" aria-label="'+esc(p.name)+' 실작업 '+hours(p.minutes)+'시간, NONE '+hours(p.noneMinutes)+'시간, MOVE '+hours(p.moveMinutes)+'시간">'+stack(p,max)+'</div><span class="rank-value">'+hours(p.totalMinutes)+' h</span></div>').join('') || '<p class="empty">조회된 작업이 없습니다.</p>';
    renderTrend(); renderBreakdown('country-breakdown',data.countries); renderBreakdown('type-breakdown',data.types); renderPeople();
    $('countries').replaceChildren(...data.countries.map(c=>{const o=document.createElement('option');o.value=c.label;return o;}));
  }
  function stack(p,max) {
    return [['minutes',''],['noneMinutes','none'],['moveMinutes','move']].map(([key,cls])=>'<span class="bar '+cls+'" style="width:'+Math.max(0,p[key]/max*100)+'%"></span>').join('');
  }
  function renderTrend() {
    const span = (Date.parse(criteria.get('to')) - Date.parse(criteria.get('from'))) / 86400000;
    const month = span > 62, map = new Map();
    // Include zero-work days/months in the requested interval.
    for (let t=Date.parse(criteria.get('from'));t<=Date.parse(criteria.get('to'));t+=86400000) {
      const date = new Date(t).toISOString().slice(0,10), key = month ? date.slice(0,7) : date;
      if (!map.has(key)) map.set(key,{label:key,totalMinutes:0,jobs:0});
    }
    for (const day of data.daily) { const b=map.get(month?day.label.slice(0,7):day.label); if (b) {b.totalMinutes+=day.totalMinutes;b.jobs+=day.jobs;} }
    const values=[...map.values()], max=Math.max(1,...values.map(d=>d.totalMinutes));
    $('trend-caption').textContent = (month?'월별':'일별')+' 총 투입시간과 작업건수';
    $('trend').innerHTML = values.map(d=>'<div class="trend-col" title="'+esc(d.label)+' · '+hours(d.totalMinutes)+'시간 / '+n(d.jobs)+'건"><strong>'+hours(d.totalMinutes)+'</strong><div class="stem"><span class="bar" style="height:'+(d.totalMinutes/max*100)+'%" aria-label="'+esc(d.label)+' '+hours(d.totalMinutes)+'시간"></span></div><small>'+esc(month?d.label.slice(2):d.label.slice(5))+'</small><small>'+n(d.jobs)+'건</small></div>').join('');
  }
  function renderBreakdown(id,values) {
    const max=Math.max(1,...values.map(v=>v.totalMinutes));
    $(id).innerHTML=[...values].sort((a,b)=>b.totalMinutes-a.totalMinutes).map(v=>'<div class="break-row"><strong>'+esc(v.label)+'</strong><div class="bar-track">'+stack(v,max)+'</div><small>'+n(v.jobs)+'건 · '+hours(v.totalMinutes)+' h</small></div>').join('') || '<p class="empty">조회된 작업이 없습니다.</p>';
  }
  function renderPeople() {
    const sort=$('sort').value;
    const workers=[...data.workers].sort((a,b)=>sort==='name'?a.name.localeCompare(b.name,'ko'):b[sort]-a[sort]);
    $('people').innerHTML=workers.map(p=>'<tr><td><button data-person="'+esc(p.key)+'">'+esc(p.name)+'</button></td><td>'+esc(p.countries.join(', '))+'</td><td>'+n(p.jobs)+'</td><td>'+n(p.main)+' / '+n(p.support)+'</td><td>'+hours(p.minutes)+' h</td><td>'+hours(p.noneMinutes)+' h</td><td>'+hours(p.moveMinutes)+' h</td><td><strong>'+hours(p.totalMinutes)+' h</strong></td><td>'+n(p.days)+'일</td><td>'+hours(p.minutesPerDay)+' h</td><td>'+n(p.missing)+'</td></tr>').join('') || '<tr><td colspan="11" class="empty">조회된 인원이 없습니다.</td></tr>';
  }
  async function showDetails(key,page=1) {
    selected=key;detailPage=page;const seq=++detailRequest;
    const person=data.workers.find(p=>p.key===key);
    $('detail-title').textContent=(person?.name || '')+' · 작업 상세';
    if (!$('detail').open) $('detail').showModal();
    $('detail-status').textContent='불러오는 중입니다.';$('detail-rows').replaceChildren();$('prev').disabled=true;$('next').disabled=true;
    const params=new URLSearchParams(criteria);params.set('person',key);params.set('page',page);
    try {
      const result=await api(params);if(seq!==detailRequest)return;
      const detail=result.details;
      $('detail-status').textContent='작업자 기록 '+n(detail.total)+'개 · 조회 조건과 동일한 기준';
      $('detail-rows').innerHTML=detail.rows.map(r=>'<tr><td>'+esc(r.task_date)+'</td><td>'+esc(r.country)+'</td><td>'+esc(r.task_name)+'<br><small>'+esc(r.equipment_name)+' · '+esc(r.work_code)+'</small></td><td>'+esc(r.work_type)+'</td><td>'+esc(r.role)+'</td><td>'+(r.minutes===null?'확인 필요':hours(r.minutes)+' h')+'</td><td>'+hours(r.noneMinutes)+' h</td><td>'+hours(r.moveMinutes)+' h</td><td>'+(r.minutes===null?'확인 필요':hours(r.minutes+r.noneMinutes+r.moveMinutes)+' h')+'</td></tr>').join('');
      $('page').textContent=page+' / '+Math.max(1,Math.ceil(detail.total/100));$('prev').disabled=page<=1;$('next').disabled=page*100>=detail.total;
    } catch(err) {if(seq===detailRequest)$('detail-status').textContent=err.message;}
  }
  function csv() {
    if(!data)return;
    const cell=v=>'"'+String(v??'').replace(/^[=+\-@\t\r]/,"'$&").replace(/"/g,'""')+'"';
    const header=['작업자','국가','작업건수','main','support','실작업시간(h)','NONE(h)','MOVE(h)','총 투입시간(h)','기록일수','기록일당 평균(h)','시간 확인 필요'];
    const rows=data.workers.map(p=>[p.name,p.countries.join('/'),p.jobs,p.main,p.support,...[p.minutes,p.noneMinutes,p.moveMinutes,p.totalMinutes].map(v=>(v/60).toFixed(2)),p.days,(p.minutesPerDay/60).toFixed(2),p.missing]);
    const blob=new Blob(['\uFEFF'+[header,...rows].map(r=>r.map(cell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8;'});
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='해외출장_Workload_'+criteria.get('from')+'_'+criteria.get('to')+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  form.addEventListener('submit',e=>{e.preventDefault();load();});
  document.querySelectorAll('[data-range]').forEach(b=>b.addEventListener('click',()=>{preset(b.dataset.range);load();}));
  $('sort').addEventListener('change',()=>{if(data)renderPeople();});
  $('dashboard').addEventListener('click',e=>{const b=e.target.closest('[data-person]');if(b)showDetails(b.dataset.person);});
  $('export').addEventListener('click',csv);
  $('close-detail').addEventListener('click',()=>{$('detail').close();++detailRequest;});
  $('detail').addEventListener('cancel',()=>{++detailRequest;});
  $('prev').addEventListener('click',()=>showDetails(selected,detailPage-1));
  $('next').addEventListener('click',()=>showDetails(selected,detailPage+1));
  preset('month');load();
})();

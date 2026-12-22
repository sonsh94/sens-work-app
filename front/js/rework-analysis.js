(() => {
'use strict';
const $=id=>document.getElementById(id), token=localStorage.getItem('x-access-token');
if(!token){location.replace('./signin.html');return;}
let role;try{role=JSON.parse(atob(token.split('.')[1])).role}catch(_){}
if(role!=='admin'){$('status').textContent='관리자만 조회할 수 있습니다.';return;}
const form=$('filters'), esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>Number(n||0).toLocaleString('ko-KR');
let records=[];
const now=new Date(), local=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
form.elements.to.value=local(now);form.elements.from.value=local(new Date(now.getFullYear(),now.getMonth(),1));
$('logout-btn').onclick=()=>{localStorage.removeItem('x-access-token');location.replace('./signin.html')};
function history(row,title){
 if(!row)return '<div class="history"><h3>원작업 미연결</h3><p>앞선 이력과 연결되지 않았습니다.</p></div>';
 return '<div class="history"><h3>'+title+' · '+esc(row.task_date)+'</h3><p><b>'+esc(row.equipment_name)+' / '+esc(row.task_name)+'</b></p>'+
  '<p><b>ACTION</b> '+esc(row.task_description||'—')+'</p><p><b>CAUSE</b> '+esc(row.task_cause||'—')+'</p>'+
  '<p><b>RESULT</b> '+esc(row.task_result||'—')+'</p><p><b>Work Item</b> '+esc(row.work_items||'—')+'</p></div>';
}
function render(){
 const level=$('level').value, rows=level?records.filter(x=>x.level===level):records;
 $('items').innerHTML=rows.length?rows.map(x=>'<article class="case"><div class="case-head"><div><span class="badge '+(x.confirmed?'confirmed':x.level==='검토 필요'?'review':'')+'">'+esc(x.level)+'</span> <strong>'+esc(x.current.equipment_name)+' · '+esc(x.current.task_name)+'</strong></div><span>'+esc(x.current.task_date)+' · '+esc(x.reason)+'</span></div><div class="pair">'+history(x.previous,'원작업')+history(x.current,'후속 작업')+'</div><p class="evidence"><b>판정 근거:</b> '+esc(x.evidence)+'</p></article>').join(''):'<p>해당 조건의 이력이 없습니다.</p>';
}
$('level').onchange=render;
form.onsubmit=async e=>{
 e.preventDefault();$('status').textContent='작업 이력을 분석하는 중입니다.';$('dashboard').hidden=true;
 try{
 const response=await fetch('/wl/rework-analysis?'+new URLSearchParams(new FormData(form)),{headers:{'x-access-token':token}});
 const data=await response.json();if(!response.ok)throw Error(data.error||'조회 실패');
 const s=data.summary;records=data.items;
 $('total').textContent=fmt(s.total);$('confirmed').textContent=fmt(s.confirmed);$('rate').textContent=s.rate+'%';
 $('hours').textContent=(s.extra_minutes/60).toLocaleString('ko-KR',{maximumFractionDigits:1})+'시간';$('candidates').textContent=fmt(s.candidates);
 const max=Math.max(1,...Object.values(s.reasons));$('reasons').innerHTML=Object.entries(s.reasons).sort((a,b)=>b[1]-a[1]).map(([k,v])=>'<div class="reason"><span>'+esc(k)+'</span><div class="bar"><i style="width:'+Math.round(v/max*100)+'%"></i></div><strong>'+fmt(v)+'</strong></div>').join('')||'<p>확정된 원인 데이터가 없습니다.</p>';
 $('level').value='';render();$('dashboard').hidden=false;$('status').textContent='분석 완료';
 }catch(err){$('status').textContent=err.message;}
};
form.requestSubmit();
})();
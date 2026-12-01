/**
 * worklog_new.js — 4단계 · EQ TYPE 그룹 매핑 · 검색형 Work Items/Parts
 */
'use strict';
document.addEventListener('DOMContentLoaded', async () => {
  const API = 'http://13.125.122.202:3001';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const getV = id => (document.getElementById(id)?.value || '').trim();
  const normalizeLooseText = s => String(s || '').replace(/[\s\u00A0]+/g, '').trim().toLowerCase();

  if (!localStorage.getItem('x-access-token')) { alert('로그인이 필요합니다.'); location.replace('./signin.html'); return; }
  const authH = () => ({ 'Content-Type': 'application/json', 'x-access-token': localStorage.getItem('x-access-token') });
  const me = (() => { try { return JSON.parse(atob(localStorage.getItem('x-access-token').split('.')[1])); } catch { return null; } })();
  if (me) { $$('.sign-container.unsigned').forEach(e => e.classList.add('hidden')); $$('.sign-container.signed').forEach(e => e.classList.remove('hidden')); if (me.role !== 'admin') $$('.admin-only').forEach(e => e.style.display = 'none'); }
  $('#sign-out')?.addEventListener('click', () => { localStorage.removeItem('x-access-token'); location.replace('./signin.html'); });
  $('.menu-btn')?.addEventListener('click', () => $('.menu-bar')?.classList.toggle('open'));

  const today = () => { const t = new Date(); return `${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,'0')}-${String(t.getDate()).padStart(2,'0')}`; };
  const td = document.getElementById('task_date'); if (td && !td.value) td.value = today();
  $('#worklogForm')?.addEventListener('keydown', e => { if (e.key === 'Enter' && document.activeElement?.tagName !== 'TEXTAREA') e.preventDefault(); });

  function showToast(type, msg) { const r = document.getElementById('toast-root'); if (!r) return; const el = document.createElement('div'); el.className = `toast ${type === 'error' ? 'danger' : type}`; el.textContent = msg; r.appendChild(el); setTimeout(() => el.remove(), 5000); }

  /* ══ EQ TYPE 그룹 매핑 (요청 3) ══ */
  const EQ_GROUP_MAP = {
    'SUPRA N': 'SUPRA N', 'SUPRA NM': 'SUPRA N', 'SUPRA III': 'SUPRA N',
    'SUPRA IV': 'SUPRA N', 'SUPRA V': 'SUPRA N', 'SUPRA Vplus': 'SUPRA N',
    'SUPRA VM': 'SUPRA N', 'SUPRA Q': 'SUPRA N', 'SUPRA XQ': 'SUPRA N',
    'INTEGER Plus': 'INTEGER Plus', 'INTEGER IVr': 'INTEGER Plus', 'INTEGER XP': 'INTEGER Plus',
    'ECOLITE 300': 'ECOLITE 300', 'ECOLITE 400': 'ECOLITE 300',
    'ECOLITE 3000': 'ECOLITE 300', 'ECOLITE XP': 'ECOLITE 300', 'TERA21': 'ECOLITE 300',
  };
  function getMasterEqType(eqType) { return EQ_GROUP_MAP[eqType] || eqType; }

  /* ══ STEPS ══ */
  let curStep = 1; const STEPS = 4;
  function goStep(n) { const c = $(`.form-step[data-step="${curStep}"]`), x = $(`.form-step[data-step="${n}"]`); if (!x || c === x) return; c?.classList.remove('active'); x.classList.add('active'); curStep = n; updInd(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  function updInd() { $$('.step-dot').forEach(d => { const t = +d.dataset.target; d.classList.toggle('active', t === curStep); d.classList.toggle('completed', t < curStep); }); $$('.step-line').forEach((l, i) => l.classList.toggle('done', i + 1 < curStep)); }
  $$('.next-step').forEach(b => b.addEventListener('click', () => { goStep(curStep + 1); }));
  $$('.prev-step').forEach(b => b.addEventListener('click', () => goStep(curStep - 1)));
  // Step dot 직접 클릭으로 이동 허용
  $$('.step-dot').forEach(d => d.addEventListener('click', () => goStep(+d.dataset.target)));

  /* ══ EMS ══ */
  let emsOvr = false;
  const emsH = document.getElementById('ems-hint');
  function recEms() { const w = getV('warranty'); if (!w || w === 'SELECT') return null; return w === 'WO' ? 1 : 0; }
  function applyEms(f = false) { const r = recEms(); if (r === null) { if (emsH) emsH.textContent = '권고: -'; return; } if (emsH) emsH.textContent = `권고: ${r === 1 ? '유상' : '무상'}`; if (!emsOvr || f) { const rd = $(`input[name="emsChoice"][value="${r}"]`); if (rd) rd.checked = true; } }
  document.getElementById('warranty')?.addEventListener('change', () => { emsOvr = false; applyEms(); });
  $$('input[name="emsChoice"]').forEach(r => r.addEventListener('change', () => { emsOvr = true; }));
  document.getElementById('ems-auto-btn')?.addEventListener('click', () => { emsOvr = false; applyEms(true); });
  function curEms() { const c = $('input[name="emsChoice"]:checked'); return c ? Number(c.value) : null; }

  /* ══ WORK TYPE ══ */
  let masterItems = [], masterParts = [];
  const selectedWI = []; // { master_id?, item_name_free? }
  const selectedParts = []; // { master_id?, part_name_free?, qty }
  let lastFetchedEqGroup = '';
  let selectedReworkRefId = null;
  let selectedReworkRefLabel = '';
  let suspectReqSeq = 0;
  let suspectDebounce = null;
  let lastOpenedSuspectKey = '';
  let lastSuspectRows = [];
  let lastSuspectTotal = 0;

  document.getElementById('workType')?.addEventListener('change', function () {
    const isSetup = this.value === 'SET UP' || this.value === 'RELOCATION';
    const isMaint = this.value === 'MAINT';
    document.getElementById('setup-item-row')?.classList.toggle('hidden', !isSetup);
    document.getElementById('worksort-row')?.classList.toggle('hidden', !isMaint);
    document.getElementById('work-items-section')?.classList.toggle('hidden', !isMaint);
    document.getElementById('parts-section')?.classList.toggle('hidden', !isMaint);
    if (isMaint) {
      fetchMasterData();
      scheduleReworkCheck();
    } else {
      clearReworkSuspects(true);
    }
  });

  document.getElementById('equipment_type')?.addEventListener('change', () => {
    if (getV('workType') === 'MAINT') fetchMasterData();
  });

  async function fetchMasterData() {
    const eqType = getV('equipment_type');
    if (!eqType || eqType === 'SELECT') return;
    const masterEq = getMasterEqType(eqType);
    if (masterEq === lastFetchedEqGroup) return; // 같은 그룹이면 재요청 안 함
    lastFetchedEqGroup = masterEq;
    try {
      const [wiRes, ptRes] = await Promise.all([
        axios.get(`${API}/wl/master/work-items?equipment_type=${encodeURIComponent(masterEq)}`, { headers: authH() }),
        axios.get(`${API}/wl/master/parts?equipment_type=${encodeURIComponent(masterEq)}`, { headers: authH() }),
      ]);
      masterItems = wiRes.data.items || [];
      masterParts = ptRes.data.parts || [];
    } catch { /* silent */ }
  }

  /* ══ Work Items Picker (모달형 — 모바일 친화) ══ */
  document.getElementById('wi-open-btn')?.addEventListener('click', async () => {
    if (getV('workType') === 'MAINT') await fetchMasterData();
    openPicker('wi');
  });
  document.getElementById('part-open-btn')?.addEventListener('click', async () => {
    if (getV('workType') === 'MAINT') await fetchMasterData();
    openPicker('part');
  });

  let pickerMode = ''; // 'wi' or 'part'
  function openPicker(mode) {
    pickerMode = mode;
    const modal = document.getElementById('picker-modal');
    const overlay = document.getElementById('modal-overlay');
    document.getElementById('picker-title').textContent = mode === 'wi' ? 'Work Items 선택' : 'Replacement Parts 선택';
    document.getElementById('picker-search').value = '';
    renderPickerList('');
    modal.style.display = 'block';
    overlay.style.display = 'block';
    document.getElementById('picker-search').focus();
  }

  function closePickerModal() {
    document.getElementById('picker-modal').style.display = 'none';
    document.getElementById('modal-overlay').style.display = 'none';
    pickerMode = '';
    renderSelectedChips();
  }

  document.getElementById('picker-close')?.addEventListener('click', closePickerModal);
  document.getElementById('picker-done')?.addEventListener('click', closePickerModal);

  document.getElementById('picker-search')?.addEventListener('input', e => renderPickerList(e.target.value));

  function renderPickerList(filter) {
    const list = document.getElementById('picker-list');
    const f = filter.toLowerCase();
    let items, selected;
    if (pickerMode === 'wi') {
      items = masterItems;
      selected = selectedWI;
    } else {
      items = masterParts;
      selected = selectedParts;
    }

    const filtered = items.filter(it => {
      const name = it.item_name || it.part_name || '';
      const nameKr = it.item_name_kr || it.part_name_kr || '';
      return !f || name.toLowerCase().includes(f) || nameKr.toLowerCase().includes(f);
    });

    // 카테고리별 그룹핑
    const grouped = {};
    filtered.forEach(it => {
      const cat = it.category || '기타';
      if (!grouped[cat]) grouped[cat] = [];
      grouped[cat].push(it);
    });

    let html = '';
    for (const [cat, arr] of Object.entries(grouped)) {
      html += `<div class="picker-cat">${cat}</div>`;
      arr.forEach(it => {
        const id = it.id;
        const name = it.item_name || it.part_name || '';
        const nameKr = it.item_name_kr || it.part_name_kr || '';
        const isChosen = pickerMode === 'wi'
          ? selected.some(s => s.master_id === id)
          : selected.some(s => s.master_id === id);
        html += `<label class="picker-item ${isChosen ? 'checked' : ''}">
          <input type="checkbox" data-mid="${id}" ${isChosen ? 'checked' : ''}>
          <span class="picker-name">${name}</span>
          ${nameKr ? `<span class="picker-name-kr">${nameKr}</span>` : ''}
        </label>`;
      });
    }

    if (!filtered.length) html = '<div class="picker-empty">항목이 없습니다.</div>';
    list.innerHTML = html;

    // 체크박스 이벤트
    list.querySelectorAll('input[type="checkbox"]').forEach(cb => {
      cb.addEventListener('change', () => {
        const mid = +cb.dataset.mid;
        if (pickerMode === 'wi') {
          const idx = selectedWI.findIndex(s => s.master_id === mid);
          if (cb.checked && idx < 0) selectedWI.push({ master_id: mid });
          if (!cb.checked && idx >= 0) selectedWI.splice(idx, 1);
        } else {
          const idx = selectedParts.findIndex(s => s.master_id === mid);
          if (cb.checked && idx < 0) selectedParts.push({ master_id: mid, qty: 1 });
          if (!cb.checked && idx >= 0) selectedParts.splice(idx, 1);
        }
        cb.closest('.picker-item').classList.toggle('checked', cb.checked);
      });
    });
  }

  // 직접 입력
  document.getElementById('picker-free-add')?.addEventListener('click', () => {
    const input = document.getElementById('picker-free-input');
    const v = input.value.trim();
    if (!v) return;
    if (pickerMode === 'wi') selectedWI.push({ item_name_free: v });
    else selectedParts.push({ part_name_free: v, qty: 1 });
    input.value = '';
    renderPickerList(document.getElementById('picker-search')?.value || '');
    showToast('success', `"${v}" 추가됨`);
  });

  // 칩 렌더링
  function renderSelectedChips() {
    // Work Items
    const wiC = document.getElementById('wi-chips');
    wiC.innerHTML = selectedWI.map((s, i) => {
      const label = s.master_id ? (masterItems.find(m => m.id === s.master_id)?.item_name || `#${s.master_id}`) : s.item_name_free;
      return `<span class="sel-chip">${label}<button class="sel-chip-x" data-type="wi" data-idx="${i}">×</button></span>`;
    }).join('') || '<span class="sel-placeholder">선택된 항목 없음</span>';

    // Parts
    const ptC = document.getElementById('part-chips');
    ptC.innerHTML = selectedParts.map((s, i) => {
      const label = s.master_id ? (masterParts.find(m => m.id === s.master_id)?.part_name || `#${s.master_id}`) : s.part_name_free;
      return `<span class="sel-chip">${label} ×${s.qty}<button class="sel-chip-x" data-type="pt" data-idx="${i}">×</button></span>`;
    }).join('') || '<span class="sel-placeholder">선택된 항목 없음</span>';

    // 칩 삭제 이벤트
    document.querySelectorAll('.sel-chip-x').forEach(b => {
      b.addEventListener('click', e => {
        e.stopPropagation();
        const type = b.dataset.type, idx = +b.dataset.idx;
        if (type === 'wi') selectedWI.splice(idx, 1);
        else selectedParts.splice(idx, 1);
        renderSelectedChips();
      });
    });
  }


  let memberNames = null;
  const workerList = document.createElement('datalist');
  workerList.id = 'registered-worker-names';
  document.body.appendChild(workerList);
  async function loadMemberNames() {
    try {
      const response = await axios.get(`${API}/wl/workers`, { headers: authH() });
      if (!Array.isArray(response.data.names)) throw new Error('Invalid member list');
      memberNames = new Set(response.data.names);
      workerList.replaceChildren(...[...memberNames].map(name => {
        const option = document.createElement('option');
        option.value = name;
        return option;
      }));
    } catch {
      memberNames = null;
      showToast('error', '회원 목록을 불러오지 못했습니다. 저장 시 다시 확인합니다.');
    }
  }
  function bindWorkerName(input) {
    input.setAttribute('list', workerList.id);
    input.placeholder = '등록된 회원 이름 입력/선택';
    input.addEventListener('input', () => input.setCustomValidity(''));
    input.addEventListener('change', () => {
      const valid = memberNames?.has(input.value.trim());
      input.setCustomValidity(valid ? '' : '등록된 회원 이름과 정확히 일치해야 합니다.');
    });
  }
  function validateWorkerNames() {
    if (!memberNames) {
      showToast('error', '회원 목록을 확인한 후 다시 저장해주세요.');
      return false;
    }
    const inputs = $('.task-man-input');
    for (const input of inputs) {
      if (!memberNames.has(input.value.trim())) {
        input.setCustomValidity('등록된 회원 이름과 정확히 일치해야 합니다.');
        goStep(3);
        input.focus();
        input.reportValidity();
        showToast('error', '작업자는 등록된 회원 이름으로 입력/선택해주세요.');
        return false;
      }
      input.setCustomValidity('');
    }
    return inputs.length > 0;
  }
  $('.task-man-input').forEach(bindWorkerName);
  await loadMemberNames();

  /* ══ Worker 관련 ══ */
  function calcWD(c) {
    const s = c.querySelector('.worker-start-time')?.value || '', e = c.querySelector('.worker-end-time')?.value || '';
    const n = Number(c.querySelector('.worker-none-time')?.value) || 0, m = Number(c.querySelector('.worker-move-time')?.value) || 0;
    const el = c.querySelector('.worker-calc-duration'); if (!el) return;
    if (!s || !e) { el.textContent = '—'; return; }
    const toM = t => { const [h, mm] = t.split(':').map(Number); return h * 60 + mm; };
    const realWork = toM(e) - toM(s) - n;      // 실작업 = END - START - NONE
    const totalWork = toM(e) - toM(s) + m - n;  // 전체 = END - START + MOVE - NONE
    const fmtM = v => v <= 0 ? '0분' : `${Math.floor(v/60)}시간 ${v%60}분`;
    el.textContent = `실작업 ${fmtM(realWork)} / 전체 ${fmtM(totalWork)}`;
  }
  function bindWTC(c) { ['worker-start-time','worker-end-time','worker-none-time','worker-move-time'].forEach(cls => c.querySelector(`.${cls}`)?.addEventListener('input', () => calcWD(c))); }
  const firstW = $('.task-man-container'); if (firstW) bindWTC(firstW);

  function mkWorker(name = '', role = 'main') {
    const d = document.createElement('div'); d.className = 'task-man-container';
    d.innerHTML = `<div class="worker-main-row"><input type="text" class="task-man-input" placeholder="이름" value="${name.replace(/"/g,'&quot;')}" required><select class="task-man-role"><option value="main"${role==='main'?' selected':''}>main</option><option value="support"${role==='support'?' selected':''}>support</option></select><button type="button" class="btn-remove remove-worker">−</button></div><div class="worker-time-row"><div><label>START</label><input type="time" class="worker-start-time"></div><div><label>END</label><input type="time" class="worker-end-time"></div><div><label>NONE(분)</label><input type="number" class="worker-none-time" min="0" value="0"></div><div><label>MOVE(분)</label><input type="number" class="worker-move-time" min="0" value="0"></div></div><div class="worker-duration-preview">실 작업: <span class="worker-calc-duration">—</span></div>`;
    d.querySelector('.remove-worker').addEventListener('click', () => { d.remove(); updRmBtns(); });
    bindWTC(d); bindWorkerName(d.querySelector('.task-man-input')); return d;
  }
  function updRmBtns() { const b = $$('.remove-worker'); b.forEach((x, i) => { x.disabled = (i === 0 && b.length === 1); }); }
  document.getElementById('add-worker')?.addEventListener('click', () => { const c = document.getElementById('task-mans-container'), ba = c.querySelector('.worker-bulk-actions'); c.insertBefore(mkWorker(), ba); updRmBtns(); });
  document.getElementById('copy-time-all')?.addEventListener('click', () => {
    const cs = $$('.task-man-container'); if (cs.length < 2) return;
    const src = cs[0]; const sv = src.querySelector('.worker-start-time')?.value||'', ev = src.querySelector('.worker-end-time')?.value||'', nv = src.querySelector('.worker-none-time')?.value||'0', mv = src.querySelector('.worker-move-time')?.value||'0';
    cs.slice(1).forEach(c => { c.querySelector('.worker-start-time').value = sv; c.querySelector('.worker-end-time').value = ev; c.querySelector('.worker-none-time').value = nv; c.querySelector('.worker-move-time').value = mv; calcWD(c); });
    showToast('success', '시간이 전체 복사되었습니다.');
  });

  /* ══ Dynamic textarea ══ */
  function addDyn(cid, ic, inp, rc, aid) { document.getElementById(aid)?.addEventListener('click', () => { const c = document.getElementById(cid), b = document.getElementById(aid); const d = document.createElement('div'); d.className = ic; d.innerHTML = `<textarea class="${inp}" rows="3"></textarea><button type="button" class="btn-remove ${rc}">−</button>`; d.querySelector(`.${rc}`).addEventListener('click', () => d.remove()); c.insertBefore(d, b); }); }
  addDyn('task-descriptions-container','task-desc-item','task-description-input','remove-desc','add-desc');
  addDyn('task-causes-container','task-cause-item','task-cause-input','remove-cause','add-cause');
  addDyn('task-results-container','task-result-item','task-result-input','remove-result','add-result');

  /* ══ Validation ══ */
  function valStep(s) {
    switch (s) {
      case 1: {
        if (!getV('task_date')) { showToast('error','WORK DATE를 입력하세요.'); return false; }
        if (!getV('equipment_name')) { showToast('error','EQ NAME을 입력하세요.'); return false; }
        if (getV('group') === 'SELECT') { showToast('error','GROUP을 선택하세요.'); return false; }
        if (getV('site') === 'SELECT') { showToast('error','SITE를 선택하세요.'); return false; }
        if (getV('equipment_type') === 'SELECT') { showToast('error','EQ TYPE을 선택하세요.'); return false; }
        if (getV('warranty') === 'SELECT') { showToast('error','WARRANTY를 선택하세요.'); return false; }
        if (curEms() === null) { showToast('error','EMS를 선택하세요.'); return false; }
        return true;
      }
      case 2: { if (getV('workType') === 'SELECT') { showToast('error','WORK TYPE을 선택하세요.'); return false; } return true; }
      case 3: {
        if (!validateWorkerNames()) return false;
        const cs = $$('.task-man-container');
        const ns = cs.map(c => c.querySelector('.task-man-input')?.value.trim()).filter(Boolean);
        if (!ns.length) { showToast('error','작업자를 1명 이상 입력하세요.'); return false; }
        for (const c of cs) { const n = c.querySelector('.task-man-input')?.value.trim(); if (!n) continue; const s = c.querySelector('.worker-start-time')?.value, e = c.querySelector('.worker-end-time')?.value; if (!s || !e) { showToast('error', `${n}의 시작/종료 시간을 입력하세요.`); return false; } }
        return true;
      }
      case 4: { if (!getV('task_name')) { showToast('error','TITLE을 입력하세요.'); return false; } return true; }
      default: return true;
    }
  }

  /* ══ REWORK suspect helper ══ */
  function getTaskCauseValue() {
    return $$('.task-cause-input').map(el => el.value.trim()).filter(Boolean).join('\n');
  }

  function getReworkDetailPlaceholder(reason) {
    switch (String(reason || '').trim()) {
      case 'Human error':
        return '예: 체결 순서를 놓쳐 O-ring 재조립 필요, 배선 연결 위치를 잘못 확인함';
      case 'EQ error':
        return '예: Valve 응답 지연으로 재작업, Pump down 불량 재발 등 설비 이상 내용을 구체적으로 작성';
      case 'Part error':
        return '예: O-ring 손상, 센서 불량, 규격 상이 등 부품 문제를 구체적으로 작성';
      case '원인 모름':
        return '예: 동일 증상 재발했으나 명확한 원인은 아직 확인되지 않음';
      default:
        return '예: 어떤 실수/이상/부품 문제였는지 구체적으로 작성';
    }
  }

  function syncReworkUi() {
    const isRw = document.getElementById('is-rework')?.checked;
    const reasonRow = document.getElementById('rework-reason-row');
    const detailRow = document.getElementById('rework-detail-row');
    const detailEl = document.getElementById('rework-detail');
    const reason = getV('rework-reason');
    reasonRow?.classList.toggle('hidden', !isRw);
    detailRow?.classList.toggle('hidden', !isRw);
    if (detailEl) detailEl.placeholder = getReworkDetailPlaceholder(reason);
    if (!isRw) {
      selectedReworkRefId = null;
      selectedReworkRefLabel = '';
      setReworkRefInfo('');
    }
  }

  function setReworkRefInfo(label = '') {
    const box = document.getElementById('rework-ref-info');
    if (!box) return;
    if (!label) {
      box.classList.add('hidden');
      box.textContent = '';
      return;
    }
    box.classList.remove('hidden');
    box.textContent = `선택된 기준 이력: ${label}`;
  }

  function escHtml(v) {
    return String(v || '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function buildSuspectCardsHtml(rows) {
    return rows.map(row => {
      const refLabel = `${row.task_date || '-'} / ${row.site || '-'} / ${row.equipment_name || '-'} / ${row.task_name || '-'}`;
      const badge = row.is_rework ? `<span class="suspect-badge warn">REWORK${row.rework_reason ? ` · ${escHtml(row.rework_reason)}` : ''}</span>` : '<span class="suspect-badge">일반 이력</span>';
      const daysText = Number.isFinite(Number(row.days_diff)) ? `<span class="suspect-meta-chip">${row.days_diff}일 전</span>` : '';
      return `
        <div class="suspect-card">
          <div class="suspect-card-head">
            <div>
              <div class="suspect-title-row">
                <strong>${escHtml(row.task_name || '-')}</strong>
                ${badge}
              </div>
              <div class="suspect-meta">${escHtml(row.task_date || '-')} · ${escHtml(row.site || '-')} / ${escHtml(row.line || '-')} · ${escHtml(row.equipment_type || '-')} · ${escHtml(row.equipment_name || '-')} ${daysText}</div>
              <div class="suspect-meta">WORK CODE: ${escHtml(row.work_code || '-')} · 작업자: ${escHtml(row.workers_str || '-')}</div>
            </div>
            <button type="button" class="btn-chip suspect-use-btn" data-ref-id="${row.id}" data-ref-label="${escHtml(refLabel)}">이 이력 기준으로 Rework 체크</button>
          </div>
          <div class="suspect-body">
            <div><span class="suspect-label">ACTION</span><p>${escHtml(row.task_description || '-').replace(/\n/g, '<br>')}</p></div>
            <div><span class="suspect-label">CAUSE</span><p>${escHtml(row.task_cause || '-').replace(/\n/g, '<br>')}</p></div>
            <div><span class="suspect-label">RESULT</span><p>${escHtml(row.task_result || '-').replace(/\n/g, '<br>')}</p></div>
          </div>
        </div>
      `;
    }).join('');
  }

  function bindSuspectCardActions(root) {
    root?.querySelectorAll('.suspect-use-btn').forEach(btn => btn.addEventListener('click', () => {
      selectedReworkRefId = Number(btn.dataset.refId) || null;
      selectedReworkRefLabel = btn.dataset.refLabel || '';
      const rw = document.getElementById('is-rework');
      if (rw) rw.checked = true;
      syncReworkUi();
      setReworkRefInfo(selectedReworkRefLabel);
      hideAll();
      showToast('success', '관련 이력을 기준으로 REWORK 선택 준비가 되었습니다. 사유를 확인하세요.');
    }));
  }

  function clearReworkSuspects(resetRef = false) {
    const box = document.getElementById('rework-suspect-box');
    const msg = document.getElementById('rework-suspect-message');
    const openBtn = document.getElementById('rework-suspect-open');
    const modalList = document.getElementById('rework-suspect-list');
    const modalMsg = document.getElementById('rework-suspect-modal-message');
    if (box) box.classList.add('hidden');
    if (msg) msg.textContent = '2주 이내 동일 TITLE + 동일 CAUSE의 MAINT 이력이 있으면 여기 표시됩니다.';
    if (openBtn) openBtn.classList.add('hidden');
    if (modalList) modalList.innerHTML = '';
    if (modalMsg) modalMsg.textContent = '관련 작업이력 목록';
    lastSuspectRows = [];
    lastSuspectTotal = 0;
    lastOpenedSuspectKey = '';
    if (resetRef) {
      selectedReworkRefId = null;
      selectedReworkRefLabel = '';
      setReworkRefInfo('');
    }
  }

  function renderReworkSuspects(rows, total, options = {}) {
    const box = document.getElementById('rework-suspect-box');
    const msg = document.getElementById('rework-suspect-message');
    const openBtn = document.getElementById('rework-suspect-open');
    const modalList = document.getElementById('rework-suspect-list');
    const modalMsg = document.getElementById('rework-suspect-modal-message');
    if (!box || !msg || !openBtn || !modalList || !modalMsg) return;

    if (!rows.length) {
      clearReworkSuspects(true);
      return;
    }

    lastSuspectRows = rows.slice();
    lastSuspectTotal = total;

    box.classList.remove('hidden');
    msg.textContent = `2주 이내 동일 TITLE + 동일 CAUSE의 MAINT 이력이 ${total}건 있습니다. 관련 이력을 확인하고 REWORK 여부를 직접 판단하세요.`;
    openBtn.classList.remove('hidden');

    modalMsg.textContent = `2주 이내 동일 TITLE + 동일 CAUSE의 MAINT 이력 ${total}건`;
    modalList.innerHTML = buildSuspectCardsHtml(rows);
    bindSuspectCardActions(modalList);

    const modalKey = rows.map(r => r.id).join(',');
    if (options.autoOpen && modalKey && modalKey !== lastOpenedSuspectKey) {
      lastOpenedSuspectKey = modalKey;
      showOverlay('rework-suspect-modal');
    }
  }

  async function checkReworkCandidates(force = false) {
    const workType = getV('workType');
    const taskName = getV('task_name');
    const taskCause = getTaskCauseValue();
    const taskDate = getV('task_date');

    if (workType !== 'MAINT') {
      clearReworkSuspects(true);
      return;
    }
    if (!taskDate || !normalizeLooseText(taskName) || !normalizeLooseText(taskCause)) {
      clearReworkSuspects(false);
      return;
    }

    const box = document.getElementById('rework-suspect-box');
    const msg = document.getElementById('rework-suspect-message');
    if (!box || !msg) return;

    const seq = ++suspectReqSeq;
    box.classList.remove('hidden');
    msg.textContent = '2주 이내 동일 TITLE + 동일 CAUSE의 MAINT 이력을 확인 중입니다...';
    document.getElementById('rework-suspect-open')?.classList.add('hidden');

    try {
      const res = await axios.get(`${API}/wl/rework-candidates`, {
        params: { task_name: taskName, task_cause: taskCause, task_date: taskDate, days: 14, limit: 8 },
        headers: authH()
      });
      if (seq !== suspectReqSeq) return;
      const rows = Array.isArray(res.data?.rows) ? res.data.rows : [];
      const total = Number(res.data?.total) || rows.length;
      renderReworkSuspects(rows, total, { autoOpen: force || curStep === 4 });
    } catch (err) {
      if (seq !== suspectReqSeq) return;
      clearReworkSuspects(false);
      showToast('error', err.response?.data?.error || 'REWORK 의심 이력 조회 실패');
    }
  }

  function scheduleReworkCheck() {
    clearTimeout(suspectDebounce);
    suspectDebounce = setTimeout(() => checkReworkCandidates(false), 350);
  }


  /* ══ Overlay ══ */
  const overlay = document.getElementById('modal-overlay');
  const MODAL_IDS = ['preview-modal','result-modal','popup','picker-modal','rework-suspect-modal'];
  let activeModal = null;
  function showOverlay(modalId) {
    const modal = document.getElementById(modalId);
    if (!overlay || !modal) return;
    MODAL_IDS.forEach(id => {
      const el = document.getElementById(id);
      if (el && id !== modalId) el.style.display = 'none';
    });
    overlay.style.display = 'block';
    modal.style.display = modalId === 'picker-modal' ? 'block' : 'block';
    activeModal = modalId;
  }
  function hideAll() {
    if (overlay) overlay.style.display = 'none';
    MODAL_IDS.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.style.display = 'none';
    });
    activeModal = null;
  }
  overlay?.addEventListener('click', hideAll);

  /* ══ 최종 검증 (결재 요청 시에만) — 누락 시 해당 Step으로 이동 ══ */
  function validateAll() {
    // Step 1
    if (!getV('task_date')) { showToast('error','WORK DATE를 입력하세요.'); goStep(1); return false; }
    if (!getV('equipment_name')) { showToast('error','EQ NAME을 입력하세요.'); goStep(1); return false; }
    if (getV('group') === 'SELECT') { showToast('error','GROUP을 선택하세요.'); goStep(1); return false; }
    if (getV('site') === 'SELECT') { showToast('error','SITE를 선택하세요.'); goStep(1); return false; }
    if (getV('equipment_type') === 'SELECT') { showToast('error','EQ TYPE을 선택하세요.'); goStep(1); return false; }
    if (getV('warranty') === 'SELECT') { showToast('error','WARRANTY를 선택하세요.'); goStep(1); return false; }
    if (curEms() === null) { showToast('error','EMS를 선택하세요.'); goStep(1); return false; }
    // Step 2
    if (getV('workType') === 'SELECT') { showToast('error','WORK TYPE을 선택하세요.'); goStep(2); return false; }
    // Step 3
    const cs = $$('.task-man-container');
    const ns = cs.map(c => c.querySelector('.task-man-input')?.value.trim()).filter(Boolean);
    if (!ns.length) { showToast('error','작업자를 1명 이상 입력하세요.'); goStep(3); return false; }
    for (const c of cs) {
      const n = c.querySelector('.task-man-input')?.value.trim(); if (!n) continue;
      const s = c.querySelector('.worker-start-time')?.value, e = c.querySelector('.worker-end-time')?.value;
      if (!s || !e) { showToast('error', `${n}의 시작/종료 시간을 입력하세요.`); goStep(3); return false; }
    }
    // Step 4
    if (!getV('task_name')) { showToast('error','TITLE을 입력하세요.'); goStep(4); return false; }
    // Rework reason
    if (document.getElementById('is-rework')?.checked && !getV('rework-reason')) {
      showToast('error','Rework 사유를 선택하세요.'); goStep(4); return false;
    }
    return true;
  }

  // Rework 체크박스 / 사유 → 상세 입력 UI
  document.getElementById('is-rework')?.addEventListener('change', syncReworkUi);
  document.getElementById('rework-reason')?.addEventListener('change', syncReworkUi);
  syncReworkUi();

  /* ══ Preview ══ */
  document.getElementById('preview-save')?.addEventListener('click', () => {
    if (!validateAll()) return;
    const now = new Date(); if (now.getHours() < 11 && getV('task_date') === today()) { if (!confirm('오전 11시 이전입니다. 오늘 작업이 맞습니까?')) { goStep(1); return; } }
    const ws = $$('.task-man-container').map(c => { const n = c.querySelector('.task-man-input')?.value.trim() || '', r = c.querySelector('.task-man-role')?.value || 'main', s = c.querySelector('.worker-start-time')?.value || '', e = c.querySelector('.worker-end-time')?.value || '', nn = c.querySelector('.worker-none-time')?.value || '0', mm = c.querySelector('.worker-move-time')?.value || '0'; return n ? `${n}(${r}) ${s}~${e} 논:${nn}분 무브:${mm}분` : ''; }).filter(Boolean);
    const wiStr = selectedWI.map(s => s.master_id ? (masterItems.find(m => m.id === s.master_id)?.item_name || '') : s.item_name_free).join(', ');
    const ptStr = selectedParts.map(p => { const nm = p.master_id ? (masterParts.find(m => m.id === p.master_id)?.part_name || '') : p.part_name_free; return `${nm} ×${p.qty}`; }).join(', ');
    document.getElementById('pv-date').textContent = getV('task_date');
    document.getElementById('pv-ems').textContent = curEms() === 1 ? '유상' : '무상';
    document.getElementById('pv-site').textContent = `${getV('site')} / ${getV('line')}`;
    document.getElementById('pv-eqname').textContent = getV('equipment_name');
    document.getElementById('pv-eqtype').textContent = getV('equipment_type');
    document.getElementById('pv-worktype').textContent = `${getV('workType')} / ${getV('workType2') || getV('additionalWorkType') || '-'}`;
    document.getElementById('pv-workitems').textContent = wiStr || '—';
    document.getElementById('pv-parts').textContent = ptStr || '—';
    document.getElementById('pv-workers').textContent = ws.join('\n');
    document.getElementById('pv-title').textContent = getV('task_name');
    const isRw = document.getElementById('is-rework')?.checked;
    const rwReason = getV('rework-reason');
    const rwDetail = getV('rework-detail');
    document.getElementById('pv-rework').textContent = isRw ? `✅ Rework (${rwReason || '사유 미선택'})` : '-';
    document.getElementById('pv-rework-detail').textContent = isRw ? (rwDetail || '-') : '-';
    document.getElementById('pv-rework-ref').textContent = isRw ? (selectedReworkRefLabel || '-') : '-';
    showOverlay('preview-modal');
  });
  document.getElementById('cancel-save')?.addEventListener('click', hideAll);

  /* ══ Submit ══ */
  document.getElementById('confirm-save')?.addEventListener('click', async () => {
    if (!memberNames) await loadMemberNames();
    if (!validateWorkerNames()) return;
    hideAll();
    const workers = $$('.task-man-container').map(c => ({ name: c.querySelector('.task-man-input')?.value.trim() || '', role: c.querySelector('.task-man-role')?.value || 'main', start_time: c.querySelector('.worker-start-time')?.value ? c.querySelector('.worker-start-time').value + ':00' : null, end_time: c.querySelector('.worker-end-time')?.value ? c.querySelector('.worker-end-time').value + ':00' : null, none_time: Number(c.querySelector('.worker-none-time')?.value) || 0, move_time: Number(c.querySelector('.worker-move-time')?.value) || 0 })).filter(w => w.name);
    const task_description = $$('.task-description-input').map(el => el.value.trim()).filter(Boolean).join('\n');
    const task_cause = $$('.task-cause-input').map(el => el.value.trim()).filter(Boolean).join('\n');
    const task_result = $$('.task-result-input').map(el => el.value.trim()).filter(Boolean).join('\n');
    const payload = { task_name: getV('task_name'), task_date: getV('task_date'), country: getV('country') || 'KR', group: getV('group'), site: getV('site'), line: getV('line'), equipment_type: getV('equipment_type'), equipment_name: getV('equipment_name'), warranty: getV('warranty'), ems: curEms(), work_type: getV('workType'), work_type2: getV('workType2') || null, setup_item: getV('additionalWorkType') || null, status: getV('status'), task_description, task_cause, task_result, SOP: getV('SOP'), tsguide: getV('tsguide'), start_time: null, end_time: null, none_time: 0, move_time: 0, is_rework: document.getElementById('is-rework')?.checked ? 1 : 0, rework_reason: getV('rework-reason') || null, rework_detail: getV('rework-detail') || null, rework_ref_id: selectedReworkRefId || null, workers, workItems: selectedWI, parts: selectedParts };
    try {
      const res = await axios.post(`${API}/wl/submit`, payload, { headers: authH() });
      if (res.status === 201) { document.getElementById('result-msg').textContent = '결재 대기 등록이 완료되었습니다.'; document.getElementById('result-code').textContent = `Work Code: ${res.data.work_code || '-'}`; showOverlay('result-modal'); }
    } catch (err) { const s = err.response?.status, m = err.response?.data?.error || err.message; let t = '저장 실패'; if (s === 401) t = '인증 만료'; if (s === 400) t = '입력 오류'; if (s === 403) t = '권한 없음'; showToast('error', `${t}: ${m}`); }
  });
  document.getElementById('result-ok')?.addEventListener('click', () => { hideAll(); $('#worklogForm')?.reset(); selectedWI.length = 0; selectedParts.length = 0; renderSelectedChips(); clearReworkSuspects(true); syncReworkUi(); goStep(1); });

  /* ══ PASTE ══ */
  const pasteTA = document.getElementById('paste-textarea');
  document.getElementById('paste-button')?.addEventListener('click', () => showOverlay('popup'));
  document.getElementById('paste-cancel')?.addEventListener('click', hideAll);
  pasteTA?.addEventListener('input', () => { document.getElementById('paste-lines').textContent = pasteTA.value.split('\n').length; document.getElementById('paste-chars').textContent = pasteTA.value.length; });
  document.getElementById('paste-submit')?.addEventListener('click', () => { const t = pasteTA?.value || ''; if (!t.trim()) return; parsePaste(t); hideAll(); });

  function parsePaste(raw) {
    const lines = raw.split('\n'); let title = '', statusL = [], actL = [], cauL = [], resL = [], wLine = '', tLine = '', sec = '';
    for (const l of lines) { const t = l.trim(); if (!t) continue; if (!title && !t.match(/^\d\)/)) { title = t; continue; } if (t.match(/^1\)\s*STATUS/i)) { sec = 'st'; continue; } if (t.match(/^2\)\s*ACTION/i)) { sec = 'ac'; continue; } if (t.match(/^3\)\s*CAUSE/i)) { sec = 'ca'; continue; } if (t.match(/^4\)\s*RESULT/i)) { sec = 're'; continue; } if (t.match(/^5\)/)) { sec = ''; continue; } if (t.match(/^작업자\s*[:：]/)) { wLine = t; continue; } if (t.match(/^작업\s*시간\s*[:：]/)) { tLine = t; continue; } if (sec === 'st') statusL.push(t); else if (sec === 'ac') actL.push(t); else if (sec === 'ca') cauL.push(t); else if (sec === 're') resL.push(t); }
    if (title) { const el = document.getElementById('task_name'); if (el) el.value = title; }
    if (statusL.length) { const el = document.getElementById('status'); if (el) el.value = statusL.join('\n'); }
    fillDyn('task-descriptions-container', '.task-description-input', 'task-desc-item', 'remove-desc', 'add-desc', actL);
    fillDyn('task-causes-container', '.task-cause-input', 'task-cause-item', 'remove-cause', 'add-cause', [...new Set(cauL)]);
    fillDyn('task-results-container', '.task-result-input', 'task-result-item', 'remove-result', 'add-result', [...new Set(resL)]);
    let pS = '', pE = '', pN = 0, pM = 0;
    if (tLine) { const m = tLine.match(/(\d{1,2}:\d{2})\s*[-~]\s*(\d{1,2}:\d{2})/); if (m) { pS = m[1].padStart(5,'0'); pE = m[2].padStart(5,'0'); } const nm = tLine.match(/논\s*(\d+)/); const mm = tLine.match(/무브\s*(\d+)/); if (nm) pN = +nm[1]; if (mm) pM = +mm[1]; }
    if (wLine) { const names = wLine.replace(/^작업자\s*[:：]\s*/,'').split(/[,，、]/).map(s=>s.trim()).filter(Boolean); const con = document.getElementById('task-mans-container'), ba = con.querySelector('.worker-bulk-actions'); $$('.task-man-container').slice(1).forEach(el => el.remove()); if (names[0]) { const f = $('.task-man-container'); if (f) { f.querySelector('.task-man-input').value = names[0]; if (pS) f.querySelector('.worker-start-time').value = pS; if (pE) f.querySelector('.worker-end-time').value = pE; f.querySelector('.worker-none-time').value = pN; f.querySelector('.worker-move-time').value = pM; calcWD(f); } } names.slice(1).forEach(name => { const r = mkWorker(name); r.querySelector('.worker-start-time').value = pS; r.querySelector('.worker-end-time').value = pE; r.querySelector('.worker-none-time').value = pN; r.querySelector('.worker-move-time').value = pM; con.insertBefore(r, ba); calcWD(r); }); updRmBtns(); }
    goStep(4);
    scheduleReworkCheck();
  }
  function fillDyn(cid, isel, ic, rc, aid, lines) { if (!lines.length) return; const c = document.getElementById(cid), b = document.getElementById(aid); c.querySelectorAll(`.${ic}`).forEach(el => el.remove()); const d = document.createElement('div'); d.className = ic; d.innerHTML = `<textarea class="${isel.replace('.','')}" rows="4"></textarea><button type="button" class="btn-remove ${rc}">−</button>`; d.querySelector('textarea').value = lines.join('\n'); d.querySelector(`.${rc}`).addEventListener('click', () => d.remove()); c.insertBefore(d, b); }


  document.getElementById('task_name')?.addEventListener('input', scheduleReworkCheck);
  document.getElementById('task_date')?.addEventListener('change', scheduleReworkCheck);
  document.getElementById('task-causes-container')?.addEventListener('input', e => {
    if (e.target.classList.contains('task-cause-input')) scheduleReworkCheck();
  });
  document.getElementById('rework-suspect-refresh')?.addEventListener('click', () => checkReworkCandidates(true));
  document.getElementById('rework-suspect-open')?.addEventListener('click', () => {
    if (!lastSuspectRows.length) return;
    renderReworkSuspects(lastSuspectRows, lastSuspectTotal || lastSuspectRows.length, { autoOpen: false });
    showOverlay('rework-suspect-modal');
  });
  document.getElementById('rework-suspect-close')?.addEventListener('click', hideAll);
  document.getElementById('rework-suspect-close-footer')?.addEventListener('click', hideAll);

  /* ══ Equipment Modal ══ */
  document.querySelector('.equipment-add-modal-close')?.addEventListener('click', () => document.getElementById('equipment-add-modal')?.classList.remove('active'));
  document.getElementById('cancel-equipment-add')?.addEventListener('click', () => document.getElementById('equipment-add-modal')?.classList.remove('active'));
});

'use strict';

const endpoint = '/api/myworks-hwaseong-dispatch';
const auth = localStorage.getItem('x-access-token');
const board = document.querySelector('#board');
const message = document.querySelector('#message');
const list = document.querySelector('#tasks');
const refresh = document.querySelector('#reload');
const applicantRefreshMs = 10000;
let applicantCells = new Map();
let refreshingApplicants = false;
const requestTime = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function showMessage(text = '') {
  message.textContent = text;
  message.hidden = !text;
}

async function request(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    cache: 'no-store',
    headers: { 'x-access-token': auth, ...options.headers },
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      board.hidden = true;
      list.replaceChildren();
    }
    throw new Error(result.message || '요청을 처리하지 못했습니다.');
  }
  return result;
}

function displayApplicants(applicants) {
  return applicants.map(({ name }) => name).join('\n') || '-';
}

async function refreshApplicants() {
  if (document.hidden || board.hidden || refreshingApplicants || !applicantCells.size) return;
  const currentCells = applicantCells;
  refreshingApplicants = true;
  try {
    const { tasks, isOwner } = await request(endpoint, { signal: AbortSignal.timeout(15000) });
    if (applicantCells !== currentCells || board.hidden) return;
    if (!isOwner) {
      await load();
      return;
    }
    const applicantsByTask = new Map(tasks.map(task => [task.id, task.applicants]));
    for (const [id, cell] of currentCells) {
      const text = displayApplicants(applicantsByTask.get(id) ?? []);
      if (cell.textContent !== text) cell.textContent = text;
    }
  } catch (error) {
    if (board.hidden && applicantCells === currentCells) showMessage(error.message);
  } finally {
    refreshingApplicants = false;
  }
}

function renderRow(task, date, canApply, isOwner, updateCount) {
  const row = document.createElement('tr');
  const facility = [task.line, task.equipment].filter(Boolean).join(' / ');
  for (const value of [Number.isFinite(task.requestedAt) ? requestTime.format(task.requestedAt) : null, facility, task.issue]) {
    row.insertCell().textContent = value || '—';
  }

  if (canApply) {
    const label = document.createElement('label');
    label.className = 'interest';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = task.interested;
    checkbox.setAttribute('aria-label', `${[facility, task.issue].filter(Boolean).join(" ") || "작업"} 참여 희망`);
    checkbox.addEventListener('change', async () => {
      checkbox.disabled = true;
      try {
        const { interested } = await request(`${endpoint}/${encodeURIComponent(task.id)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ interested: checkbox.checked, date }),
        });
        task.interested = interested;
        if (isOwner) await load();
        else updateCount();
        showMessage(interested ? '참여 신청을 저장했습니다.' : '참여 신청을 취소했습니다.');
      } catch (error) {
        checkbox.checked = task.interested;
        showMessage(error.message);
      } finally {
        checkbox.disabled = false;
      }
    });
    label.append(checkbox, '참여 희망');
    row.insertCell().append(label);
  }
  if (isOwner) {
    const applicants = row.insertCell();
    applicants.style.whiteSpace = 'pre';
    applicants.textContent = displayApplicants(task.applicants);
    applicantCells.set(task.id, applicants);
  }
  return row;
}

async function load() {
  refresh.disabled = true;
  applicantCells = new Map();
  board.hidden = true;
  list.replaceChildren();
  showMessage('오늘 작업을 불러오는 중입니다.');
  try {
    const { date, tasks, canApply, isOwner } = await request(endpoint);
    document.querySelector('#date').textContent = `${date} · 한국 시간`;
    document.querySelector('#apply-heading').hidden = !canApply;
    document.querySelector('#applicants-heading').hidden = !isOwner;
    const updateCount = () => {
      const count = tasks.filter(task => task.interested).length;
      document.querySelector('#summary').textContent =
        canApply ? `전체 ${tasks.length}건 · 내 신청 ${count}건` : `전체 ${tasks.length}건`;
    };
    updateCount();
    for (const task of tasks) list.append(renderRow(task, date, canApply, isOwner, updateCount));
    if (!tasks.length) {
      const cell = list.insertRow().insertCell();
      cell.colSpan = 3 + Number(canApply) + Number(isOwner);
      cell.textContent = 'MyWorks 조회 결과에 오늘 화성 작업이 없습니다.';
    }
    board.hidden = false;
    showMessage();
  } catch (error) {
    showMessage(error.message);
  } finally {
    refresh.disabled = false;
  }
}

if (auth) {
  refresh.addEventListener('click', load);
  window.setInterval(refreshApplicants, applicantRefreshMs);
  document.addEventListener('visibilitychange', refreshApplicants);
  load();
} else {
  showMessage('로그인이 필요합니다.');
  document.querySelector('#signin').hidden = false;
}

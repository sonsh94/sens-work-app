'use strict';

const endpoint = '/api/myworks-hwaseong-dispatch';
const auth = localStorage.getItem('x-access-token');
const board = document.querySelector('#board');
const message = document.querySelector('#message');
const list = document.querySelector('#tasks');
const refresh = document.querySelector('#reload');
const labels = { same_day: '당일 완료', delayed: '딜레이', missing: '누락', pending: '처리 대기' };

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

function renderRow(task, workers, date, updateCount) {
  const row = document.createElement('tr');
  const facility = [task.line, task.equipment].filter(Boolean).join(' / ');
  for (const value of [task.orderNo || task.id, facility, task.issue, labels[task.outcome] || task.outcome]) {
    row.insertCell().textContent = value || '—';
  }

  const cell = row.insertCell();
  const controls = document.createElement('div');
  controls.className = 'assignment';
  const picker = document.createElement('select');
  picker.setAttribute('aria-label', `${task.orderNo || task.id} 작업자`);
  picker.add(new Option('미배정', ''));
  for (const worker of workers) {
    picker.add(new Option([worker.name, worker.team].filter(Boolean).join(' · '), worker.id));
  }
  if (task.workerId && !workers.some(worker => worker.id === task.workerId)) {
    const inactive = new Option('현재 배정된 작업자 (선택 불가)', task.workerId);
    inactive.disabled = true;
    picker.add(inactive);
  }
  picker.value = task.workerId ?? '';
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = '저장';
  button.disabled = true;
  picker.addEventListener('change', () => {
    button.disabled = (picker.value || null) === task.workerId;
  });
  button.addEventListener('click', async () => {
    picker.disabled = true;
    button.disabled = true;
    refresh.disabled = true;
    try {
      const { workerId } = await request(`${endpoint}/${encodeURIComponent(task.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workerId: picker.value || null, date }),
      });
      task.workerId = workerId;
      updateCount();
      showMessage(workerId ? '작업자를 저장했습니다.' : '배정을 해제했습니다.');
    } catch (error) {
      showMessage(error.message);
    } finally {
      picker.disabled = false;
      button.disabled = (picker.value || null) === task.workerId;
      refresh.disabled = false;
    }
  });
  controls.append(picker, button);
  cell.append(controls);
  return row;
}

async function load() {
  refresh.disabled = true;
  board.hidden = true;
  list.replaceChildren();
  showMessage('오늘 작업을 불러오는 중입니다.');
  try {
    const { date, tasks, workers } = await request(endpoint);
    document.querySelector('#date').textContent = `${date} · 한국 시간`;
    const updateCount = () => {
      const assigned = tasks.filter(task => task.workerId !== null).length;
      document.querySelector('#summary').textContent = `전체 ${tasks.length}건 · 배정 ${assigned}건 · 미배정 ${tasks.length - assigned}건`;
    };
    updateCount();
    for (const task of tasks) list.append(renderRow(task, workers, date, updateCount));
    if (!tasks.length) {
      const cell = list.insertRow().insertCell();
      cell.colSpan = 5;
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
  load();
} else {
  showMessage('로그인이 필요합니다.');
  document.querySelector('#signin').hidden = false;
}

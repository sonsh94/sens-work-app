// ===============================
// Admin Gate & Bootstrap
// ===============================
let currentUserNickname = '';

document.addEventListener('DOMContentLoaded', async () => {
  const userRole = localStorage.getItem('user-role');
  console.log("User role:", userRole);
  if (userRole !== 'admin') {
    alert("접근 권한이 없습니다.");
    window.location.replace("./index.html");
    return;
  }

  async function getCurrentUser() {
    try {
      const response = await axios.get('/user-info', {
        headers: { 'x-access-token': localStorage.getItem('x-access-token') }
      });
      console.log('response.data:', response.data);
      currentUserNickname = response.data?.result?.NAME || '';
      console.log('현재 로그인한 사용자 이름:', currentUserNickname);
    } catch (error) {
      console.error('현재 사용자 정보를 가져오는 중 오류 발생:', error);
    }
  }
  // 필요시 활성화
  // await getCurrentUser();

  bindTabs();
  bindModal();
  wireStaticUI();

  // ✅ 초기 로딩 기본 선택값 보정: task=true, none=false, move=true
  const chkTask = document.getElementById("includeTask");
  const chkNone = document.getElementById("includeNone");
  const chkMove = document.getElementById("includeMove");
  if (chkTask) chkTask.checked = true;
  if (chkNone) chkNone.checked = false;
  if (chkMove) chkMove.checked = true;

  ensureDefaultDateRange();

  await run();

  // 상단 버튼/네비 등 이벤트
  document.getElementById("searchBtn")?.addEventListener("click", () => applyAndRender(false));
  document.getElementById("resetBtn")?.addEventListener("click", onReset);
  document.getElementById('prevMonth')?.addEventListener('click', (e)=>{ e.preventDefault(); shiftCalendarMonth(-1); applyAndRender(true); });
  document.getElementById('nextMonth')?.addEventListener('click', (e)=>{ e.preventDefault(); shiftCalendarMonth(1);  applyAndRender(true); });

  // 가동율 기준/분모 변경 즉시 반영
  document.getElementById('utilMode')?.addEventListener('change', ()=>applyAndRender(false));
  document.getElementById('utilBase')?.addEventListener('change', ()=>applyAndRender(false));
});

// ===============================
// Holidays (옵션 목록)
// ===============================
const HOLIDAYS = [
  '2024-01-01','2024-02-09','2024-02-10','2024-02-11','2024-02-12',
  '2024-03-01','2024-05-05','2024-05-06','2024-05-15','2024-06-06',
  '2024-08-15','2024-09-16','2024-09-17','2024-09-18','2024-10-03',
  '2024-10-09','2024-12-25','2024-10-01','2025-01-01','2025-01-27',
  '2025-01-28','2025-01-29','2025-01-30','2025-03-03','2025-05-01',
  '2025-05-06','2025-05-05','2025-06-03','2025-06-06','2025-08-15',
  '2025-10-03','2025-10-06','2025-10-07','2025-10-08','2025-10-09',
  '2025-12-25',
  // 2026년 월력요항 + 근로자의 날(사내 근무일 산정 기준)
  '2026-01-01','2026-02-16','2026-02-17','2026-02-18','2026-03-01',
  '2026-03-02','2026-05-01','2026-05-05','2026-05-24','2026-05-25',
  '2026-06-03','2026-06-06','2026-08-15','2026-08-17','2026-09-24',
  '2026-09-25','2026-09-26','2026-10-03','2026-10-05','2026-10-09',
  '2026-12-25'
];

// ===============================
// Chart.js Plugins
// ===============================
Chart.register(ChartDataLabels);

const centerTextPlugin = {
  id: 'centerText',
  afterDraw(chart, args, opts) {
    const { ctx, chartArea } = chart;
    if (!opts || !opts.text || !chartArea) return;
    const x = (chartArea.left + chartArea.right) / 2;
    const y = (chartArea.top + chartArea.bottom) / 2;
    ctx.save();
    ctx.font = opts.font || '700 20px Inter, Arial';
    ctx.fillStyle = opts.color || '#e9eef5';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(opts.text, x, y);
    ctx.restore();
  }
};
Chart.register(centerTextPlugin);

// ===============================
// Date/Format Utils
// ===============================
const pad2 = (n) => String(n).padStart(2, '0');
const toYMDLocal = (d) => `${d.getFullYear()}-${pad2(d.getMonth()+1)}-${pad2(d.getDate())}`;

function ymdFromAny(x) {
  if (!x) return null;
  if (typeof x === 'string') {
    const m = x.match(/^(\d{4}-\d{2}-\d{2})/);
    if (m) return m[1];
    const d = new Date(x);
    return isNaN(d) ? null : toYMDLocal(d);
  }
  if (x instanceof Date && !isNaN(x)) return toYMDLocal(x);
  const d = new Date(x);
  return isNaN(d) ? null : toYMDLocal(d);
}
function parseYMDToLocal(ymd) {
  if (!ymd) return null;
  const [y,m,d] = ymd.split('-').map(v=>parseInt(v,10));
  return new Date(y, (m||1)-1, d||1);
}
const fmtHour = (h) => (Math.round(h * 100) / 100).toFixed(2);
const fmtPct  = (v) => (Math.round(v * 100) / 100).toFixed(2);

// ===============================
// Data Utils
// ===============================
function parseDurationToMinutes(val) {
  if (val == null) return 0;
  if (typeof val === "number") return val;
  if (typeof val !== "string") return 0;
  const s = val.trim();
  if (!s) return 0;
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  const parts = s.split(":").map((x) => parseInt(x, 10));
  if (parts.length >= 2 && !parts.some(isNaN)) {
    const [h, m, sec] = parts;
    return (h || 0) * 60 + (m || 0) + Math.floor((sec || 0) / 60);
  }
  return 0;
}

function splitWorkers(raw) {
  if (!raw) return [];
  return String(raw)
    .split(/[,;/]+/)
    .map((s) => s.replace(/\(.*?\)/g, "").replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

// 날짜 카테고리 & 포함 여부
function dayCategory(ymd) {
  const d = parseYMDToLocal(ymd);
  const dow = d.getDay(); // 0 Sun .. 6 Sat
  const isWeekend = (dow === 0 || dow === 6);
  const isHoliday = HOLIDAYS.includes(ymd);
  return (!isWeekend && !isHoliday) ? 'weekday' : 'holiday';
}
// utilMode: 'weekday' | 'holiday' | 'all'
function includeByMode(ymd, utilMode) {
  if (utilMode === 'all') return true;
  return dayCategory(ymd) === utilMode;
}

// 국내 가용인원 워크로드 분류. 배열 순서가 화면 표시 순서다.
const WORKLOAD_CATEGORIES = [
  { key: 'SUPRA_PT', label: 'SUPRA PT', groups: ['PEE1'], sites: ['PT'] },
  { key: 'SUPRA_HS', label: 'SUPRA HS', groups: ['PEE1'], sites: ['HS'] },
  { key: 'CJ', label: 'CJ', groups: ['PEE1', 'PEE2'], sites: ['CJ'] },
  { key: 'IC', label: 'IC', groups: ['PEE1', 'PEE2'], sites: ['IC'] },
  { key: 'PRECIA', label: 'PRECIA', groups: ['PEE1', 'PEE2'], sites: ['PT', 'HS', 'CJ', 'IC'] },
  { key: 'INTEGER_HS', label: 'INTEGER HS', groups: ['PEE2'], sites: ['HS'] },
  { key: 'INTEGER_PT', label: 'INTEGER PT', groups: ['PEE2'], sites: ['PT'] },
  { key: 'PSKH', label: 'PSKH', groups: ['PSKH'], sites: ['PSKH', 'PT', 'HS', 'CJ', 'IC'] }
];

const SITE_KEYS = WORKLOAD_CATEGORIES.map(category => category.key);
const categoryByKey = key =>
  WORKLOAD_CATEGORIES.find(category => category.key === key) || null;
const normalizedEquipment = value =>
  String(value || '').trim().toUpperCase().replace(/\s+/g, '_');

function baseWorkloadCategory(row) {
  const group = String(row?.group || '').trim().toUpperCase();
  const site = String(row?.site || '').trim().toUpperCase();

  if (group === 'PSKH') return 'PSKH';
  if (site === 'CJ' && ['PEE1', 'PEE2'].includes(group)) return 'CJ';
  if (site === 'IC' && ['PEE1', 'PEE2'].includes(group)) return 'IC';
  if (group === 'PEE1' && site === 'PT') return 'SUPRA_PT';
  if (group === 'PEE1' && site === 'HS') return 'SUPRA_HS';
  if (group === 'PEE2' && site === 'HS') return 'INTEGER_HS';
  if (group === 'PEE2' && site === 'PT') return 'INTEGER_PT';
  return null;
}

function classifyWorkLog(row) {
  if (normalizedEquipment(row?.equipment_type).startsWith('PRECIA')) {
    return 'PRECIA';
  }
  return baseWorkloadCategory(row);
}

function classifyWorkloadEngineer(engineer) {
  // 복수설비가 아닌 주설비를 기준으로 가용인원을 한 분류에만 배정한다.
  if (normalizedEquipment(engineer?.main_equipment).startsWith('PRECIA')) {
    return 'PRECIA';
  }
  return baseWorkloadCategory(engineer);
}

function isDomesticWorkLog(row) {
  return Boolean(classifyWorkLog(row));
}
// 선택 모드의 일수 카운트
function countDaysByMode(startYMD, endYMD, utilMode) {
  const s = parseYMDToLocal(startYMD);
  const e = parseYMDToLocal(endYMD);
  if (!s || !e) return 0;
  let d = new Date(s), cnt = 0;
  while (d <= e) {
    const ymd = toYMDLocal(d);
    if (includeByMode(ymd, utilMode)) cnt++;
    d.setDate(d.getDate() + 1);
  }
  return cnt;
}

// ===============================
// Aggregations / Metrics
// ===============================
function aggregateWorkerHoursFull(logs, { includeTask, includeNone, includeMove }) {
  const totalsMin = new Map(); // name -> minutes
  for (const row of logs) {
    const workers = splitWorkers(row.task_man);
    if (!workers.length) continue;

    const taskMin = includeTask ? parseDurationToMinutes(row.task_duration) : 0;
    const noneMin = includeNone ? (parseInt(row.none_time, 10) || 0) : 0;
    const moveMin = includeMove ? (parseInt(row.move_time, 10) || 0) : 0;
    const totalMin = taskMin + noneMin + moveMin;
    if (totalMin <= 0) continue;

    for (const w of workers) {
      totalsMin.set(w, (totalsMin.get(w) || 0) + totalMin);
    }
  }
  return Array.from(totalsMin.entries())
    .map(([name, min]) => [name, min / 60])
    .filter(([, h]) => h > 0);
}


/*
 * Workload 라인 분산 부하
 *
 * 계산 단위:
 *   작업자 × 작업일
 *
 * 동일 작업일 고유 라인 수:
 *   1개 이하 = 1.00
 *   2개      = 1.05
 *   3개      = 1.10
 *   4개      = 1.15
 *   5개 이상 = 1.20
 */
function normalizeWorkLine(value) {
  let line = String(value ?? '')
    .trim()
    .toUpperCase();

  if (!line) return '';

  if (
    ['SELECT', 'NONE', 'NULL', 'N/A', 'NA', '미정', '없음', '-']
      .includes(line)
  ) {
    return '';
  }

  /*
   * P4 D, P4-D, P4_D → P4D
   * P1 F → P1F
   */
  line = line
    .replace(/\s+/g, '')
    .replace(/[-_]/g, '');

  /*
   * 평택 주요 라인 형식만 표준화한다.
   * 그 외 실제 등록 라인은 원문 정규화값으로 유지한다.
   */
  const matched = line.match(/^P(\d+)([A-Z]+)$/);

  if (matched) {
    return `P${matched[1]}${matched[2]}`;
  }

  return line;
}

function getLineLoadFactor(lineCount) {
  const count = Math.max(0, Number(lineCount || 0));

  if (count <= 1) return 1;

  return Math.min(
    1.20,
    1 + ((count - 1) * 0.05)
  );
}

function calculateLineLoadMetrics(
  logs = [],
  toggles = {},
  utilMode = 'weekday'
) {
  const {
    includeTask = true,
    includeNone = false,
    includeMove = true
  } = toggles || {};

  /*
   * key: 작업자명 + 작업일
   * value:
   *   minutes = 당일 총 작업시간
   *   lines   = 당일 고유 라인
   */
  const workerDayMap = new Map();
  const allLines = new Set();

  for (const row of Array.isArray(logs) ? logs : []) {
    const ymd = ymdFromAny(row.task_date);

    if (!ymd || !includeByMode(ymd, utilMode)) {
      continue;
    }

    const workers = splitWorkers(row.task_man);

    if (!workers.length) {
      continue;
    }

    const taskMin = includeTask
      ? parseDurationToMinutes(row.task_duration)
      : 0;

    const noneMin = includeNone
      ? (parseInt(row.none_time, 10) || 0)
      : 0;

    const moveMin = includeMove
      ? (parseInt(row.move_time, 10) || 0)
      : 0;

    const totalMin = taskMin + noneMin + moveMin;

    if (totalMin <= 0) {
      continue;
    }

    const line = normalizeWorkLine(row.line);

    if (line) {
      allLines.add(line);
    }

    for (const worker of workers) {
      const key = `${worker}|||${ymd}`;

      if (!workerDayMap.has(key)) {
        workerDayMap.set(key, {
          worker,
          ymd,
          minutes: 0,
          lines: new Set()
        });
      }

      const entry = workerDayMap.get(key);

      entry.minutes += totalMin;

      if (line) {
        entry.lines.add(line);
      }
    }
  }

  let originalMinutes = 0;
  let adjustedMinutes = 0;
  let lineCountSum = 0;
  let lineRecordedPersonDays = 0;
  let multiLinePersonDays = 0;
  let maxLinesPerDay = 0;

  const workerAdjustedMinutes = new Map();
  const lineUsage = new Map();

  for (const entry of workerDayMap.values()) {
    const lineCount = entry.lines.size;
    const factor = getLineLoadFactor(lineCount);
    const adjusted = entry.minutes * factor;

    originalMinutes += entry.minutes;
    adjustedMinutes += adjusted;

    if (lineCount > 0) {
      lineCountSum += lineCount;
      lineRecordedPersonDays += 1;
    }

    if (lineCount >= 2) {
      multiLinePersonDays += 1;
    }

    maxLinesPerDay = Math.max(
      maxLinesPerDay,
      lineCount
    );

    workerAdjustedMinutes.set(
      entry.worker,
      (workerAdjustedMinutes.get(entry.worker) || 0) +
        adjusted
    );

    for (const line of entry.lines) {
      lineUsage.set(
        line,
        (lineUsage.get(line) || 0) + 1
      );
    }
  }

  const adjustedWorkerHours =
    Array.from(workerAdjustedMinutes.entries())
      .map(([name, minutes]) => [
        name,
        minutes / 60
      ])
      .filter(([, hours]) => hours > 0);

  const topLines = Array.from(lineUsage.entries())
    .map(([line, personDays]) => ({
      line,
      personDays
    }))
    .sort((a, b) =>
      b.personDays - a.personDays ||
      a.line.localeCompare(b.line)
    );

  const totalHours = originalMinutes / 60;
  const adjustedTotalHours = adjustedMinutes / 60;

  return {
    uniqueLineCount: allLines.size,
    lines: Array.from(allLines).sort(),
    workerDayCount: workerDayMap.size,
    lineRecordedPersonDays,
    multiLinePersonDays,
    averageLinesPerDay:
      lineRecordedPersonDays > 0
        ? lineCountSum / lineRecordedPersonDays
        : 0,
    maxLinesPerDay,
    totalHours,
    adjustedTotalHours,
    lineExtraHours: Math.max(
      0,
      adjustedTotalHours - totalHours
    ),
    adjustedWorkerHours,
    topLines
  };
}

function weightedHDay(workerHours, dStd) {
  if (!dStd || dStd <= 0) return 0;
  let num = 0, den = 0;
  for (const [, h] of workerHours) {
    if (h > 0) { num += (h * h) / dStd; den += h; }
  }
  return den > 0 ? num / den : 0;
}


// =========================================================
// KPI 공통 계산
// 총 작업자시간 ÷ 총 근무가능 인일
// 총 근무가능 인일 = 대상 작업자 수 × 포함 근무일수
// =========================================================
function calculateKpiPersonDayMetrics({
  logs = [],
  toggles = {},
  startDate = '',
  endDate = '',
  utilMode = 'weekday',
  group = '',
  site = '',
  category = '',
  baseHours = 8,
  workDays = null,
  manualFixedBySite = {}
} = {}) {
  // 분자와 분모가 같은 날짜 유형과 국내 사이트 범위를 사용하도록 맞춘다.
  const scopedLogs = (Array.isArray(logs) ? logs : []).filter(row => {
    const ymd = ymdFromAny(row.task_date);
    return ymd && includeByMode(ymd, utilMode) && isDomesticWorkLog(row);
  });
  const workerHours = aggregateWorkerHoursFull(scopedLogs, toggles);

  const totalHours = workerHours.reduce(
    (sum, [, hours]) => sum + Number(hours || 0),
    0
  );

  const lineLoad = calculateLineLoadMetrics(
    scopedLogs,
    toggles,
    utilMode
  );

  const start = String(startDate || '').slice(0, 10);
  const end = String(endDate || '').slice(0, 10);

  /*
   * 달력·일자 모달의 기존 호출 호환용.
   * startDate/endDate가 없으면 기존 작업자 수 기준 계산을 유지한다.
   */
  if (!start || !end || start > end) {
    const legacyWorkDays = Math.max(0, Number(workDays || 0));
    const workerCount = workerHours.length;
    const personDays = workerCount * legacyWorkDays;
    const hday = personDays > 0 ? totalHours / personDays : 0;
    const util = baseHours > 0 ? (hday / baseHours) * 100 : 0;

    return {
      workerHours,
      workerCount,
      workDays: legacyWorkDays,
      grossPersonDays: personDays,
      tripPersonDays: 0,
      fixedPersonDays: 0,
      personDays,
      totalHours,
      hday,
      util,
      adjustedTotalHours: lineLoad.adjustedTotalHours,
      lineExtraHours: lineLoad.lineExtraHours,
      adjustedHday:
        personDays > 0
          ? lineLoad.adjustedTotalHours / personDays
          : 0,
      adjustedUtil:
        baseHours > 0 && personDays > 0
          ? (
              (
                lineLoad.adjustedTotalHours /
                personDays
              ) /
              baseHours
            ) * 100
          : 0,
      uniqueLineCount: lineLoad.uniqueLineCount,
      multiLinePersonDays: lineLoad.multiLinePersonDays,
      averageLinesPerDay: lineLoad.averageLinesPerDay,
      maxLinesPerDay: lineLoad.maxLinesPerDay,
      topLines: lineLoad.topLines,
      adjustedWorkerHours: lineLoad.adjustedWorkerHours
    };
  }

  const targetGroup = String(group || '').trim();
  const targetSite = String(site || '').trim();
  const targetCategory = String(category || '').trim();

  const engineers = workloadEngineers.filter(engineer => {
    const engineerCategory = classifyWorkloadEngineer(engineer);

    if (!engineerCategory) return false;
    if (targetCategory && engineerCategory !== targetCategory) return false;

    if (
      targetGroup &&
      String(engineer.group || '').trim() !== targetGroup
    ) {
      return false;
    }

    if (
      targetSite &&
      String(engineer.site || '').trim() !== targetSite
    ) {
      return false;
    }

    return true;
  });

  const businessTrips =
    workloadAvailability.businessTrips || [];

  const fixedExclusions =
    workloadAvailability.fixedExclusions || [];

  const parseDate = ymd => {
    const [year, month, day] = String(ymd)
      .slice(0, 10)
      .split('-')
      .map(Number);

    return new Date(year, month - 1, day, 12, 0, 0, 0);
  };

  const activeOnDate = (engineer, ymd) => {
    const hireDate =
      String(engineer.hire_date || '').slice(0, 10);

    const resignedAt =
      String(engineer.resigned_at || '').slice(0, 10);

    if (hireDate && ymd < hireDate) return false;

    /*
     * 퇴사일 당일까지 재직 인일로 포함.
     */
    if (resignedAt && ymd > resignedAt) return false;

    return true;
  };

  let includedWorkDays = 0;
  let grossPersonDays = 0;
  let tripPersonDays = 0;
  let fixedPersonDays = 0;
  let personDays = 0;

  const activeEngineerIds = new Set();

  const current = parseDate(start);
  const last = parseDate(end);

  while (current <= last) {
    const ymd = toYMDLocal(current);

    if (includeByMode(ymd, utilMode)) {
      includedWorkDays += 1;

      for (const engineer of engineers) {
        if (!activeOnDate(engineer, ymd)) continue;

        const engineerId = Number(engineer.engineer_id);

        activeEngineerIds.add(engineerId);
        grossPersonDays += 1;

        const onTrip = businessTrips.some(trip =>
          Number(trip.engineer_id) === engineerId &&
          String(trip.start_date || '').slice(0, 10) <= ymd &&
          String(trip.end_date || '').slice(0, 10) >= ymd
        );

        let fixedRatio = fixedExclusions
          .filter(exclusion =>
            Number(exclusion.engineer_id) === engineerId &&
            String(exclusion.start_date || '').slice(0, 10) <= ymd &&
            String(exclusion.end_date || '').slice(0, 10) >= ymd
          )
          .reduce(
            (sum, exclusion) =>
              sum + Number(exclusion.exclusion_ratio ?? 1),
            0
          );

        fixedRatio = Math.min(
          1,
          Math.max(0, fixedRatio)
        );

        const tripRatio = onTrip ? 1 : 0;

        /*
         * 출장과 고정 서류가 겹치면 최대 1인일만 차감한다.
         */
        const totalExclusion = Math.min(
          1,
          tripRatio + fixedRatio
        );

        tripPersonDays += tripRatio;

        fixedPersonDays += Math.max(
          0,
          totalExclusion - tripRatio
        );

        personDays += Math.max(
          0,
          1 - totalExclusion
        );
      }
    }

    current.setDate(current.getDate() + 1);
  }

  /*
   * 직접 입력한 고정 서류 인원:
   * 입력 인원 × 선택 기간의 포함 근무일수만큼 차감한다.
   *
   * 개인 지정이 아니므로 기존 출장/서류 차감 후 남은
   * 가용 인일을 초과해서 차감하지 않는다.
   */
  /*
   * Site별 직접 입력한 고정 서류 인원 차감.
   *
   * Site KPI: 해당 Site 입력값만 사용
   * Group KPI: 해당 Group 소속 Site 입력값 합산
   * 전체 KPI: 모든 Site 입력값 합산
   */
  const selectedManualFixedCount = Object.entries(
    manualFixedBySite || {}
  ).reduce((sum, [key, rawCount]) => {
    const inputCategory = categoryByKey(String(key));

    if (!inputCategory) return sum;

    if (targetCategory && inputCategory.key !== targetCategory) {
      return sum;
    }

    if (
      targetGroup &&
      !inputCategory.groups.includes(targetGroup)
    ) {
      return sum;
    }

    if (
      targetSite &&
      !inputCategory.sites.includes(targetSite)
    ) {
      return sum;
    }

    return sum + Math.max(0, Number(rawCount || 0));
  }, 0);

  const manualFixedPersonDays = Math.min(
    personDays,
    selectedManualFixedCount * includedWorkDays
  );

  fixedPersonDays += manualFixedPersonDays;
  personDays = Math.max(
    0,
    personDays - manualFixedPersonDays
  );

  const hday = personDays > 0
    ? totalHours / personDays
    : 0;

  const util = baseHours > 0
    ? (hday / baseHours) * 100
    : 0;

  const adjustedTotalHours =
    lineLoad.adjustedTotalHours;

  const adjustedHday = personDays > 0
    ? adjustedTotalHours / personDays
    : 0;

  const adjustedUtil = baseHours > 0
    ? (adjustedHday / baseHours) * 100
    : 0;

  return {
    workerHours,
    workerCount: activeEngineerIds.size,
    workDays: includedWorkDays,
    grossPersonDays,
    tripPersonDays,
    fixedPersonDays,
    manualFixedCount: selectedManualFixedCount,
    manualFixedPersonDays,
    personDays,
    totalHours,
    hday,
    util,
    adjustedTotalHours,
    lineExtraHours: lineLoad.lineExtraHours,
    adjustedHday,
    adjustedUtil,
    uniqueLineCount: lineLoad.uniqueLineCount,
    multiLinePersonDays: lineLoad.multiLinePersonDays,
    averageLinesPerDay: lineLoad.averageLinesPerDay,
    maxLinesPerDay: lineLoad.maxLinesPerDay,
    topLines: lineLoad.topLines,
    adjustedWorkerHours: lineLoad.adjustedWorkerHours
  };
}

function computeSiteMetrics(
  logs,
  startDate,
  endDate,
  toggles,
  utilMode,
  baseHours,
  manualFixedBySite = {}
) {
  return WORKLOAD_CATEGORIES.map(category => {
    const subset = logs.filter(row =>
      classifyWorkLog(row) === category.key
    );

    const metric = calculateKpiPersonDayMetrics({
      logs: subset,
      toggles,
      startDate,
      endDate,
      utilMode,
      category: category.key,
      baseHours,
      manualFixedBySite
    });

    return {
      key: category.label,
      category: category.key,
      util: metric.util,
      hday: metric.hday,
      personDays: metric.personDays,
      workerCount: metric.workerCount,
      totalHours: metric.totalHours,
      adjustedTotalHours: metric.adjustedTotalHours,
      lineExtraHours: metric.lineExtraHours,
      adjustedHday: metric.adjustedHday,
      adjustedUtil: metric.adjustedUtil,
      uniqueLineCount: metric.uniqueLineCount,
      multiLinePersonDays: metric.multiLinePersonDays,
      averageLinesPerDay: metric.averageLinesPerDay,
      maxLinesPerDay: metric.maxLinesPerDay,
      topLines: metric.topLines
    };
  });
}

// ISO Week helpers
function getISOWeek(date) {
  const dt = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((dt - yearStart) / 86400000) + 1) / 7);
  return { year: dt.getUTCFullYear(), week: weekNo };
}
function getISOWeekRange(date) {
  const d = new Date(date);
  const day = (d.getDay() + 6) % 7; // Mon=0..Sun=6
  const monday = new Date(d); monday.setDate(d.getDate() - day);
  const sunday = new Date(monday); sunday.setDate(monday.getDate() + 6);
  return { start: monday, end: sunday };
}

function computeWeeklyMetrics(
  logs,
  toggles,
  utilMode,
  baseHours,
  group = '',
  site = '',
  rangeStart = '',
  rangeEnd = ''
) {
  const bucket = new Map();

  const ensureWeekBucket = date => {
    const { year, week } = getISOWeek(date);
    const key = `${year}-W${String(week).padStart(2, '0')}`;

    if (!bucket.has(key)) {
      const { start, end } = getISOWeekRange(date);
      bucket.set(key, { logs: [], start, end });
    }

    return bucket.get(key);
  };

  // 로그가 0건인 주도 가용인원 대비 0시간으로 보여야 한다.
  if (rangeStart && rangeEnd && rangeStart <= rangeEnd) {
    const current = parseYMDToLocal(rangeStart);
    const last = parseYMDToLocal(rangeEnd);

    while (current <= last) {
      ensureWeekBucket(current);
      current.setDate(current.getDate() + 1);
    }
  }

  for (const row of logs) {
    const dateText = ymdFromAny(row.task_date);
    if (!dateText) continue;

    const date = parseYMDToLocal(dateText);
    ensureWeekBucket(date).logs.push(row);
  }

  let rows = [];

  for (const [key, value] of bucket.entries()) {
    const weekStart = toYMDLocal(value.start);
    const weekEnd = toYMDLocal(value.end);
    // 첫째/마지막 주는 조회기간과 겹치는 날짜까지만 분모에 포함한다.
    const startY = rangeStart && rangeStart > weekStart ? rangeStart : weekStart;
    const endY = rangeEnd && rangeEnd < weekEnd ? rangeEnd : weekEnd;

    const metric = calculateKpiPersonDayMetrics({
      logs: value.logs,
      toggles,
      startDate: startY,
      endDate: endY,
      utilMode,
      group,
      site,
      baseHours
    });

    rows.push({
      key,
      util: metric.util,
      hday: metric.hday,
      personDays: metric.personDays,
      workerCount: metric.workerCount,
      totalHours: metric.totalHours,
      adjustedTotalHours: metric.adjustedTotalHours,
      lineExtraHours: metric.lineExtraHours,
      adjustedHday: metric.adjustedHday,
      adjustedUtil: metric.adjustedUtil,
      uniqueLineCount: metric.uniqueLineCount,
      multiLinePersonDays: metric.multiLinePersonDays,
      averageLinesPerDay: metric.averageLinesPerDay,
      maxLinesPerDay: metric.maxLinesPerDay,
      topLines: metric.topLines
    });
  }

  rows.sort((a, b) => a.key.localeCompare(b.key));

  if (rows.length > 30) {
    rows = rows.slice(-30);
  }

  return rows;
}

// ===============================
// Calendar State
// ===============================
let calYear, calMonth; // 0-index
function setCalendarToCurrentMonth(){ const now=new Date(); calYear=now.getFullYear(); calMonth=now.getMonth(); }
function setCalendarByEndDate(endDateStr){ const d=endDateStr?parseYMDToLocal(endDateStr):new Date(); calYear=d.getFullYear(); calMonth=d.getMonth(); }
function shiftCalendarMonth(delta){ const d=new Date(calYear,calMonth+delta,1); calYear=d.getFullYear(); calMonth=d.getMonth(); }

// 일자별 원시 합계
function dayCountsAndSums(dayLogs){
  const countPerWorker=new Map();
  let taskMin=0, moveMin=0, noneMin=0;

  for(const r of dayLogs){
    const workers=splitWorkers(r.task_man);
    for(const w of workers){ countPerWorker.set(w,(countPerWorker.get(w)||0)+1); }
    taskMin += parseDurationToMinutes(r.task_duration);
    moveMin += (parseInt(r.move_time,10)||0);
    noneMin += (parseInt(r.none_time,10)||0);
  }
  let single=0, multi=0;
  for(const [,cnt] of countPerWorker){ if(cnt===1) single++; else if(cnt>=2) multi++; }
  return {
    totalWorkers: countPerWorker.size,
    singleWorkers: single,
    multiWorkers: multi,
    taskHours: taskMin/60,
    moveHours: moveMin/60,
    noneHours: noneMin/60
  };
}

// Calendar build (utilMode & baseHours 반영)
function buildCalendar(logs,toggles,utilMode,baseHours,group='',site='',manualFixedBySite={}){
  const grid=document.getElementById('calendarGrid');
  const title=document.getElementById('calTitle');
  if (!grid) return;
  grid.innerHTML="";

  const first=new Date(calYear,calMonth,1);
  const last =new Date(calYear,calMonth+1,0);
  if (title) title.textContent=`${calYear}-${pad2(calMonth+1)}`;

  const weekdays=['월','화','수','목','금','토','일'];
  weekdays.forEach(w=>{ const h=document.createElement('div'); h.className='cal-head'; h.textContent=w; grid.appendChild(h); });

  const startIdx=(first.getDay()+6)%7; // Mon=0
  for(let i=0;i<startIdx;i++){ const empty=document.createElement('div'); empty.className='cal-cell'; empty.style.visibility='hidden'; grid.appendChild(empty); }

  for(let day=1; day<=last.getDate(); day++){
    const date=new Date(calYear,calMonth,day);
    const ymd = toYMDLocal(date);

    const weekd=date.getDay(); const isWeekend=(weekd===0||weekd===6);
    const isHoliday=HOLIDAYS.includes(ymd);

    const dayLogs = logs.filter(r => ymdFromAny(r.task_date) === ymd);
    const included = includeByMode(ymd, utilMode);

    const metric = included
      ? calculateKpiPersonDayMetrics({
          logs: dayLogs,
          toggles,
          startDate: ymd,
          endDate: ymd,
          utilMode,
          group,
          site,
          baseHours,
          manualFixedBySite
        })
      : calculateKpiPersonDayMetrics({
          logs: [],
          toggles,
          workDays: 0,
          baseHours
        });

    const workerHours = metric.workerHours;
    const hday = metric.hday;
    const util = metric.util;

    const sums = dayCountsAndSums(dayLogs);

    const cell=document.createElement('div');
    cell.className='cal-cell'+((isWeekend||isHoliday)?' holiday':'');

    if (included && workerHours.length) {
      if (util > 100) cell.classList.add('util100');
      else if (util > 70) cell.classList.add('util70');
      else cell.classList.add('util0');
    }

    cell.dataset.date   = ymd;
    cell.dataset.hday   = hday;
    cell.dataset.util   = util;
    cell.dataset.workers= sums.totalWorkers;
    cell.dataset.single = sums.singleWorkers;
    cell.dataset.multi  = sums.multiWorkers;
    cell.dataset.taskh  = sums.taskHours;
    cell.dataset.moveh  = sums.moveHours;
    cell.dataset.noneh  = sums.noneHours;

    const dayEl=document.createElement('div'); dayEl.className='day'; dayEl.textContent=day;
    const utilEl=document.createElement('div'); utilEl.className='util'; utilEl.textContent=(included && workerHours.length)?`${fmtPct(util)}%`:'-';

    cell.appendChild(dayEl); cell.appendChild(utilEl);
    grid.appendChild(cell);
  }
}

// ===============================
// Ranking (색/스크롤/라벨)
// ===============================
const GREY_TASK = 'rgba(156,163,175,0.85)';
const GREY_NONE = 'rgba(107,114,128,0.85)';
const GREY_MOVE = 'rgba(75,85,99,0.85)';
const GREY_COUNT= 'rgba(163,163,163,0.85)';
const HL_TASK   = '#60a5fa';
const HL_NONE   = '#93c5fd';
const HL_MOVE   = '#bfdbfe';
const HL_COUNT  = '#60a5fa';

function buildRankColors(labels, query){
  const q = (query||'').trim().toLowerCase();
  const hit = (name) => q && name.toLowerCase().includes(q);
  return {
    task: labels.map(n=> hit(n)? HL_TASK : GREY_TASK),
    none: labels.map(n=> hit(n)? HL_NONE : GREY_NONE),
    move: labels.map(n=> hit(n)? HL_MOVE : GREY_MOVE),
    cnt:  labels.map(n=> hit(n)? HL_COUNT: GREY_COUNT),
  };
}

function setRankCanvasSizing(canvas, labelCount){
  const parent = canvas.parentElement;
  const useScroll = labelCount >= 25;
  if (useScroll) {
    const width = Math.max(900, labelCount * 36);
    canvas.width = width;
    canvas.height = 400;
    if (parent) parent.style.overflowX = 'auto';
    return { responsive:false, maintainAspectRatio:false };
  } else {
    // 스크롤 없이 꽉 채우기
    if (parent) parent.style.overflowX = 'hidden';
    canvas.removeAttribute('width');
    canvas.removeAttribute('height');
    canvas.style.width = '100%';
    canvas.style.height = '400px';
    return { responsive:true, maintainAspectRatio:false };
  }
}

// 시간 랭킹
let rankTimeChart, rankCountChart;
function upsertRankTime(canvas, allRows, query){
  const labels = allRows.map(r=>r.name);
  const task   = allRows.map(r=>r.taskH);
  const none   = allRows.map(r=>r.noneH);
  const move   = allRows.map(r=>r.moveH);
  const totals = allRows.map(r=>r.totalH);
  const avg    = totals.reduce((a,b)=>a+b,0) / (totals.length||1);
  const colors = buildRankColors(labels, query);

  const sizing = setRankCanvasSizing(canvas, labels.length);

  const cfg = {
    type: 'bar',
    data: {
      labels,
      datasets: [
        { label:'작업(task)', data: task, stack:'t', backgroundColor: colors.task, barPercentage:0.9, categoryPercentage:0.9 },
        { label:'대기(none)', data: none, stack:'t', backgroundColor: colors.none, barPercentage:0.9, categoryPercentage:0.9 },
        { label:'이동(move)', data: move, stack:'t', backgroundColor: colors.move, barPercentage:0.9, categoryPercentage:0.9 },
        { type:'line', label:`평균 ${fmtHour(avg)}h`, data: labels.map(()=>avg), yAxisID:'y',
          borderDash:[6,4], pointRadius:0, borderWidth:2, borderColor:'#e5e7eb', fill:false, tension:0 }
      ]
    },
    options:{
      ...sizing,
      scales:{
        y:{ beginAtZero:true, title:{display:true, text:'시간(h)'} },
        x:{ ticks:{ autoSkip:false, maxRotation:40, minRotation:0 } }
      },
      plugins:{
        legend:{ display:true },
        datalabels:{
          display:true, anchor:'end', align:'end', offset:2, clamp:true,
          color:'#e5e7eb', font:{ weight:700, size:10 },
          // 스택 최상단에서 총합 라벨만
          formatter:(value, ctx)=>{
            if (ctx.dataset.type === 'line') return null;
            const isTopStack = (ctx.datasetIndex === 2);
            if (!isTopStack) return '';
            const i = ctx.dataIndex;
            const sum = (ctx.chart.data.datasets[0].data[i]||0)
                      + (ctx.chart.data.datasets[1].data[i]||0)
                      + (ctx.chart.data.datasets[2].data[i]||0);
            return `${Math.round(sum)}h`;
          }
        },
        tooltip:{
          callbacks:{
            label:(ctx)=> ctx.dataset.type==='line'
              ? `평균: ${fmtHour(ctx.parsed.y)}h`
              : `${ctx.dataset.label}: ${fmtHour(ctx.parsed.y)}h`
          }
        }
      }
    }
  };
  if (rankTimeChart) rankTimeChart.destroy();
  rankTimeChart = new Chart(canvas.getContext('2d'), cfg);
}

// 건수 랭킹
function upsertRankCount(canvas, allRows, query){
  const labels = allRows.map(r=>r.name);
  const counts = allRows.map(r=>r.count);
  const avg = counts.reduce((a,b)=>a+b,0) / (counts.length||1);
  const colors = buildRankColors(labels, query);

  const sizing = setRankCanvasSizing(canvas, labels.length);

  const cfg = {
    type:'bar',
    data:{
      labels,
      datasets:[
        { label:'작업 건수', data: counts, backgroundColor: colors.cnt, barPercentage:0.9, categoryPercentage:0.9 },
        { type:'line', label:`평균 ${avg.toFixed(2)}건`, data: labels.map(()=>avg), yAxisID:'y',
          borderDash:[6,4], pointRadius:0, borderWidth:2, borderColor:'#e5e7eb', fill:false, tension:0 }
      ]
    },
    options:{
      ...sizing,
      scales:{
        y:{ beginAtZero:true, title:{display:true, text:'건수'} },
        x:{ ticks:{ autoSkip:false, maxRotation:40, minRotation:0 } }
      },
      plugins:{
        legend:{ display:true },
        datalabels:{
          display:true, anchor:'end', align:'end', offset:2, clamp:true,
          color:'#e5e7eb', font:{ weight:700, size:10 },
          formatter:(value, ctx)=> ctx.dataset.type === 'line' ? null : `${value}건`
        },
        tooltip:{
          callbacks:{
            label:(ctx)=> ctx.dataset.type==='line'
              ? `평균: ${ctx.parsed.y.toFixed(2)}건`
              : `${ctx.dataset.label}: ${ctx.parsed.y}건`
          }
        }
      }
    }
  };
  if (rankCountChart) rankCountChart.destroy();
  rankCountChart = new Chart(canvas.getContext('2d'), cfg);
}

// ===============================
// Site / Weekly Combo Charts (스타일 튠)
// ===============================
let siteChart, weeklyChart;

function computeYAxisMax(values){
  const m = Math.max(0, ...values);
  const target = Math.max(100, m * 1.1);
  return Math.ceil(target / 10) * 10;
}

function upsertSiteCombo(canvas, rows) {
  const labels   = rows.map(row => row.key);
  const utilVals = labels.map(k => rows.find(r=>r.key===k)?.util || 0);
  const hdayVals = labels.map(k => rows.find(r=>r.key===k)?.hday || 0);
  const yMax     = computeYAxisMax(utilVals);

  const ctx  = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  grad.addColorStop(0,  'rgba(0, 90, 201, 0.95)');
  grad.addColorStop(1,  'rgba(0, 81, 255, 0.85)');

  const cfg = {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          type: 'bar',
          label: '가동율(%)',
          data: utilVals,
          yAxisID: 'y',
          borderWidth: 0,
          backgroundColor: grad,
          datalabels: {
            anchor: 'end',
            align: 'end',
            offset: 4,
            clip: true,
            color: '#e6f0ff',
            backgroundColor: 'rgba(2,6,23,0.45)',
            borderRadius: 6,
            padding: {top:2,right:6,bottom:2,left:6},
            font: { weight: 700, size: 11 },
            formatter: (v) => `${fmtPct(v)}%`
          }
        },
        {
          type: 'line',
          label: 'H/Day(시간)',
          data: hdayVals,
          yAxisID: 'y1',
          tension: 0.25,
          pointRadius: 3,
          pointHoverRadius: 4,
          borderWidth: 2,
          borderColor: 'rgba(34,211,238,0.95)',
          pointBackgroundColor: 'rgba(34,211,238,1)',
          pointBorderColor: 'rgba(11,15,20,1)',
          backgroundColor: 'transparent',
          datalabels: {
            align: 'top',
            anchor: 'end',
            offset: 2,
            color: '#cbd5e1',
            font: { weight: 600, size: 10 },
            backgroundColor: 'rgba(2,6,23,0.35)',
            borderRadius: 6,
            padding: {top:1,right:5,bottom:1,left:5},
            formatter: (v)=> `${fmtHour(v)}h`
          }
        }
      ]
    },
    options: {
      responsive: true,
      aspectRatio: 3.2,
      scales: {
        y:  {
          beginAtZero: true,
          max: yMax,
          grid: { color: 'rgba(148,163,184,0.12)' },
          ticks:{ color:'#9fb2c7', callback: v => `${v}%` },
          title:{ display:true, text:'가동율(%)', color:'#cfe0f5', font:{weight:700} }
        },
        y1: {
          beginAtZero: true,
          position: 'right',
          grid: { drawOnChartArea: false },
          ticks:{ color:'#9fb2c7' },
          title:{ display:true, text:'H/Day(시간)', color:'#cfe0f5', font:{weight:700} }
        }
      },
      plugins: {
        legend: { display: true, labels: { color: '#cfe0f5', boxWidth: 12, boxHeight: 12 } },
        tooltip: {
          backgroundColor: 'rgba(15,23,42,0.92)',
          titleColor: '#e6f0ff',
          bodyColor: '#d5e2f1',
          borderColor: 'rgba(96,165,250,0.45)',
          borderWidth: 1,
          callbacks: {
            label: (ctx) => ctx.dataset.yAxisID === 'y'
              ? `가동율: ${fmtPct(ctx.parsed.y)}%`
              : `H/Day: ${fmtHour(ctx.parsed.y)}h`
          }
        }
      }
    }
  };

  if (siteChart) siteChart.destroy();
  siteChart = new Chart(ctx, cfg);
}

function upsertWeeklyCombo(canvas, rows) {
  const labels   = rows.map(r => r.key);
  const utilVals = rows.map(r => r.util);
  const hdayVals = rows.map(r => r.hday);
  const yMax     = computeYAxisMax(utilVals);

  const ctx  = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  grad.addColorStop(0,  'rgba(0, 91, 196, 0.95)');
  grad.addColorStop(1,  'rgba(0, 98, 255, 0.85)');

  const cfg = {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          type: 'bar',
          label: '가동율(%)',
          data: utilVals,
          yAxisID: 'y',
          borderWidth: 0,
          backgroundColor: grad,
          datalabels: {
            anchor: 'end',
            align: 'end',
            offset: 4,
            clip: true,
            color: '#eef5ff',
            backgroundColor: 'rgba(2,6,23,0.45)',
            borderRadius: 6,
            padding: {top:2,right:6,bottom:2,left:6},
            font: { weight: 700, size: 11 },
            formatter: (v)=> `${fmtPct(v)}%`
          }
        },
        {
          type: 'line',
          label: 'H/Day(시간)',
          data: hdayVals,
          yAxisID: 'y1',
          tension: 0.25,
          pointRadius: 3,
          pointHoverRadius: 4,
          borderWidth: 2,
          borderColor: 'rgba(125,211,252,0.95)',
          pointBackgroundColor: 'rgba(125,211,252,1)',
          pointBorderColor: 'rgba(11,15,20,1)',
          backgroundColor: 'transparent',
          datalabels: {
            align: 'top',
            anchor: 'end',
            offset: 2,
            color: '#cad6e6',
            font: { weight: 600, size: 10 },
            backgroundColor: 'rgba(2,6,23,0.35)',
            borderRadius: 6,
            padding: {top:1,right:5,bottom:1,left:5},
            formatter: (v)=> `${fmtHour(v)}h`
          }
        }
      ]
    },
    options: {
      responsive: true,
      aspectRatio: 3.2,
      scales: {
        y:  {
          beginAtZero: true,
          max: yMax,
          grid: { color: 'rgba(148,163,184,0.12)' },
          ticks:{ color:'#9fb2c7', callback: v => `${v}%` },
          title:{ display:true, text:'가동율(%)', color:'#cfe0f5', font:{weight:700} }
        },
        y1: {
          beginAtZero: true,
          position: 'right',
          grid: { drawOnChartArea: false },
          ticks:{ color:'#9fb2c7' },
          title:{ display:true, text:'H/Day(시간)', color:'#cfe0f5', font:{weight:700} }
        }
      },
      plugins: {
        legend: { display: true, labels: { color: '#cfe0f5', boxWidth: 12, boxHeight: 12 } },
        tooltip: {
          backgroundColor: 'rgba(15,23,42,0.92)',
          titleColor: '#e6f0ff',
          bodyColor: '#d5e2f1',
          borderColor: 'rgba(96,165,250,0.45)',
          borderWidth: 1,
          callbacks: {
            label: (ctx) => ctx.dataset.yAxisID === 'y'
              ? `가동율: ${fmtPct(ctx.parsed.y)}%`
              : `H/Day: ${fmtHour(ctx.parsed.y)}h`
          }
        }
      }
    }
  };

  if (weeklyChart) weeklyChart.destroy();
  weeklyChart = new Chart(ctx, cfg);
}

// ===============================
// API / Filtering
// ===============================
let workloadEngineers = [];
let workloadAvailability = {
  businessTrips: [],
  fixedExclusions: []
};

async function loadWorkloadEngineers() {
  try {
    const response = await axios.get(
      '/workload/engineers',
      {
        headers: {
          'x-access-token': localStorage.getItem('x-access-token')
        }
      }
    );

    return Array.isArray(response.data?.rows)
      ? response.data.rows
      : [];
  } catch (error) {
    console.error('[WORKLOAD ENGINEERS ERROR]', error);
    return [];
  }
}

async function loadWorkloadAvailability() {
  try {
    const response = await axios.get(
      '/workload/availability',
      {
        headers: {
          'x-access-token': localStorage.getItem('x-access-token')
        }
      }
    );

    return {
      businessTrips: Array.isArray(response.data?.businessTrips)
        ? response.data.businessTrips
        : [],
      fixedExclusions: Array.isArray(response.data?.fixedExclusions)
        ? response.data.fixedExclusions
        : []
    };
  } catch (error) {
    console.error('[WORKLOAD AVAILABILITY ERROR]', error);

    return {
      businessTrips: [],
      fixedExclusions: []
    };
  }
}

async function loadWorkLogs() {
  try {
    const response = await axios.get('/workload/logs', {
      headers: {
        'x-access-token': localStorage.getItem('x-access-token')
      }
    });

    const rows = Array.isArray(response.data)
      ? response.data
      : Array.isArray(response.data?.rows)
        ? response.data.rows
        : [];

    console.log('[WORKLOAD API]', {
      url: '/workload/logs',
      rowCount: rows.length,
      legacyCount: rows.filter(r => r.workload_source === 'LEGACY').length,
      myworksCount: rows.filter(r => r.workload_source === 'MYWORKS').length,
      newestDates: rows.slice(0, 5).map(r => r.task_date)
    });

    return rows;
  } catch (e) {
    console.error('[WORKLOAD API ERROR]', {
      status: e.response?.status,
      data: e.response?.data,
      message: e.message
    });
    return [];
  }
}

function filterLogs(logs, { startDate, endDate, group, site }) {
  const rows = Array.isArray(logs) ? logs : [];

  const s = startDate ? String(startDate).slice(0, 10) : '';
  const e = endDate ? String(endDate).slice(0, 10) : '';

  const normalizeFilter = (value) => {
    const v = String(value ?? '').trim();

    if (
      !v ||
      v === '전체' ||
      v.toUpperCase() === 'ALL' ||
      v.toUpperCase() === 'TOTAL'
    ) {
      return '';
    }

    return v;
  };

  const selectedGroup = normalizeFilter(group);
  const selectedSite = normalizeFilter(site);

  const filtered = rows.filter((row) => {
    const rowYMD = ymdFromAny(row.task_date);
    if (!rowYMD) return false;

    if (s && rowYMD < s) return false;
    if (e && rowYMD > e) return false;

    const rowGroup = String(row.group ?? '').trim();
    const rowSite = String(row.site ?? '').trim();

    if (selectedGroup && rowGroup !== selectedGroup) return false;
    if (selectedSite && rowSite !== selectedSite) return false;

    return true;
  });

  console.log('[WORKLOAD FILTER]', {
    totalRows: rows.length,
    filteredRows: filtered.length,
    startDate: s,
    endDate: e,
    rawGroup: group,
    rawSite: site,
    selectedGroup,
    selectedSite,
    sampleDates: rows.slice(0, 5).map(row => ({
      raw: row.task_date,
      normalized: ymdFromAny(row.task_date),
      group: row.group,
      site: row.site,
      source: row.workload_source
    }))
  });

  return filtered;
}

function inferDateRangeIfEmpty(startDate, endDate, logs) {
  if (startDate && endDate) return { start: startDate, end: endDate };
  let min = null, max = null;
  for (const r of logs) {
    const y = ymdFromAny(r.task_date);
    if (!y) continue;
    if (!min || y < min) min = y;
    if (!max || y > max) max = y;
  }
  return { start: min, end: max };
}

// ===============================
// Views / Modal / UI wiring
// ===============================
let allLogs = [];
let rankAllRows = [];

function bindTabs() {
  const tabs = document.querySelectorAll('.tab');
  tabs.forEach(btn => btn.addEventListener('click', ()=>{
    tabs.forEach(b=>b.classList.remove('active'));
    btn.classList.add('active');
    const view = btn.dataset.view;
    document.querySelectorAll('.view').forEach(v=>{
      v.classList.toggle('active', v.id === `view-${view}`);
    });
  }));
}

// ✅ 모달: 해당 날짜의 계산과정까지 표기
// ✅ 모달: 해당 날짜의 계산과정까지 표기
function openDayModal(dateYMD){
  // 현재 토글/설정 읽기
  const includeTask = document.getElementById("includeTask")?.checked ?? true;
  const includeNone = document.getElementById("includeNone")?.checked ?? false;
  const includeMove = document.getElementById("includeMove")?.checked ?? true;
  const toggles = { includeTask, includeNone, includeMove };

  const utilMode = (document.getElementById('utilMode')?.value) || 'weekday';
  let baseHours = parseFloat(document.getElementById('utilBase')?.value);
  if (!isFinite(baseHours) || baseHours <= 0) baseHours = 4;

  // 날짜별 로그 / 포함여부
  const group = (document.getElementById('groupSelect')?.value) || '';
  const site = (document.getElementById('siteSelect')?.value) || '';
  const manualFixedBySite = readManualFixedBySite();
  const logsForDay = filterLogs(allLogs, {
    startDate: dateYMD,
    endDate: dateYMD,
    group: group || null,
    site: site || null
  });
  const included   = includeByMode(dateYMD, utilMode);
  const dayTypeLbl = (dayCategory(dateYMD) === 'weekday') ? '평일' : '휴일/주말';
  const modeLbl    = utilMode === 'weekday' ? '평일만'
                    : utilMode === 'holiday' ? '공휴일만' : '전체';

  // 요약(기존 KPI들)
  const sums = dayCountsAndSums(logsForDay);
  const metric = included
    ? calculateKpiPersonDayMetrics({
        logs: logsForDay,
        toggles,
        startDate: dateYMD,
        endDate: dateYMD,
        utilMode,
        group,
        site,
        baseHours,
        manualFixedBySite
      })
    : calculateKpiPersonDayMetrics({
        logs: [],
        toggles,
        workDays: 0,
        baseHours
      });

  const workerHours = metric.workerHours;
  const sumH = metric.totalHours;
  const personDays = metric.personDays;
  const hday = metric.hday;
  const util = metric.util;

  // 모달 상단 숫자 채우기
  document.getElementById('modalDate').textContent = dateYMD;
  document.getElementById('mHDay').textContent     = (included && sumH>0) ? fmtHour(hday) : '-';
  document.getElementById('mUtil').textContent     = (included && sumH>0) ? `${fmtPct(util)}%` : '-';

  document.getElementById('mSingle').textContent   = sums.singleWorkers;
  document.getElementById('mMulti').textContent    = sums.multiWorkers;
  document.getElementById('mWorkers').textContent  = sums.totalWorkers;
  document.getElementById('mTaskH').textContent    = fmtHour(Number(sums.taskHours));
  document.getElementById('mMoveH').textContent    = fmtHour(Number(sums.moveHours));
  document.getElementById('mNoneH').textContent    = fmtHour(Number(sums.noneHours));

  // 계산식 영역 HTML
  let html = '';
  if (!included) {
    html = `
      <div class="note excluded">
        이 날짜는 <b>${dayTypeLbl}</b>이며, '가동율 기준'이 <b>${modeLbl}</b>로 설정되어 있어
        <b>계산에서 제외</b>되었습니다.
      </div>
    `;
  } else if (workerHours.length === 0) {
    html = `<div class="note">이 날짜에 계산에 포함된 시간이 없습니다.</div>`;
  } else {
    const items = workerHours
      .sort((a,b)=>b[1]-a[1])
      .map(([n,h])=>`<li><code>${n}</code> : ${fmtHour(h)}h</li>`)
      .join('');
    html = `
      <div class="formula">
        <div><b>공식</b> : H/Day = 총 작업자시간 ÷ 총 근무가능 인일</div>
        <div><b>총 작업자시간</b> = ${fmtHour(sumH)} h</div>
        <div><b>대상 작업자</b> = ${metric.workerCount}명</div>
        <div><b>총 근무가능 인일</b> = ${metric.workerCount}명 × 1일 = ${personDays} 인일</div>
        <div><b>H/Day</b> = ${fmtHour(sumH)} ÷ ${personDays} = <b>${fmtHour(hday)} h</b></div>
        <div><b>가동율</b> = H/Day ÷ 기준(${baseHours}h) × 100% = <b>${fmtPct(util)}%</b></div>
        <div class="hint dim">* 포함 항목: ${
          [includeTask?'작업':'', includeMove?'이동':'', includeNone?'대기':''].filter(Boolean).join(', ') || '없음'
        }</div>
      </div>
      <details class="workers"><summary>작업자별 시간 목록 (${workerHours.length}명)</summary>
        <ol>${items}</ol>
      </details>
    `;
  }
  const calcBox = document.getElementById('mCalc');
  if (calcBox) calcBox.innerHTML = html;

  document.getElementById('dayModal').classList.remove('hidden');
}


function bindModal(){
  document.getElementById('closeModal')?.addEventListener('click',()=>{ document.getElementById('dayModal').classList.add('hidden'); });
  document.getElementById('dayModal')?.addEventListener('click',(e)=>{ if(e.target.id==='dayModal') e.currentTarget.classList.add('hidden'); });
}



function ensureLineLoadPanel() {
  if (document.getElementById('lineLoadPanel')) {
    return;
  }

  const siteCanvas = document.getElementById('siteCombo');

  if (!siteCanvas) {
    return;
  }

  const chartContainer =
    siteCanvas.closest('.chart-card') ||
    siteCanvas.parentElement;

  if (!chartContainer?.parentElement) {
    return;
  }

  const panel = document.createElement('section');

  panel.id = 'lineLoadPanel';

  panel.style.cssText = [
    'margin:16px 0',
    'padding:16px',
    'border:1px solid rgba(96,165,250,.28)',
    'border-radius:14px',
    'background:rgba(15,23,42,.62)'
  ].join(';');

  panel.innerHTML = `
    <div style="
      display:flex;
      align-items:flex-start;
      justify-content:space-between;
      flex-wrap:wrap;
      gap:10px;
      margin-bottom:14px;
    ">
      <div>
        <div style="
          font-weight:900;
          color:#e6f0ff;
          font-size:15px;
        ">
          라인 분산 부하
        </div>

        <div style="
          margin-top:4px;
          color:#9fb2c7;
          font-size:12px;
          line-height:1.5;
        ">
          작업자별 동일 날짜의 고유 라인 수를 기준으로
          추가 부하를 계산합니다.
        </div>
      </div>

      <div style="
        color:#93c5fd;
        font-size:12px;
        font-weight:700;
      ">
        2라인 +5% · 3라인 +10% · 최대 +20%
      </div>
    </div>

    <div id="lineLoadSummary"></div>

    <div style="
      margin-top:16px;
      overflow-x:auto;
    ">
      <table style="
        width:100%;
        min-width:980px;
        border-collapse:collapse;
        font-size:12px;
        color:#d5e2f1;
      ">
        <thead>
          <tr style="
            border-bottom:1px solid rgba(148,163,184,.28);
            color:#9fb2c7;
          ">
            <th style="padding:9px;text-align:left;">Site</th>
            <th style="padding:9px;text-align:right;">모수</th>
            <th style="padding:9px;text-align:right;">라인 수</th>
            <th style="padding:9px;text-align:right;">평균 라인</th>
            <th style="padding:9px;text-align:right;">복수라인 인일</th>
            <th style="padding:9px;text-align:right;">기존 H/Day</th>
            <th style="padding:9px;text-align:right;">보정 H/Day</th>
            <th style="padding:9px;text-align:right;">추가 부하</th>
            <th style="padding:9px;text-align:right;">보정 Util</th>
            <th style="padding:9px;text-align:left;">주요 라인</th>
          </tr>
        </thead>

        <tbody id="lineLoadSiteBody"></tbody>
      </table>
    </div>
  `;

  /*
   * Site 그래프 바로 아래에 표시한다.
   */
  chartContainer.insertAdjacentElement(
    'afterend',
    panel
  );
}

function renderLineLoadPanel(metric, siteRows = []) {
  ensureLineLoadPanel();

  const panel =
    document.getElementById('lineLoadPanel');

  const summary =
    document.getElementById('lineLoadSummary');

  const tbody =
    document.getElementById('lineLoadSiteBody');

  if (!panel || !summary || !tbody) {
    return;
  }

  const topLines = (metric.topLines || [])
    .slice(0, 8)
    .map(item =>
      `${item.line} ${item.personDays}인일`
    )
    .join(' · ');

  summary.innerHTML = `
    <div style="
      display:grid;
      grid-template-columns:repeat(
        auto-fit,
        minmax(135px, 1fr)
      );
      gap:10px;
    ">
      ${[
        ['고유 라인', `${metric.uniqueLineCount || 0}개`],
        [
          '평균 담당 라인',
          `${fmtHour(metric.averageLinesPerDay || 0)}개/인일`
        ],
        [
          '복수라인 작업',
          `${metric.multiLinePersonDays || 0}인일`
        ],
        [
          '라인 추가 부하',
          `+${fmtHour(metric.lineExtraHours || 0)}h`
        ],
        [
          '기존 H/Day',
          `${fmtHour(metric.hday || 0)}h`
        ],
        [
          '보정 H/Day',
          `${fmtHour(metric.adjustedHday || 0)}h`
        ],
        [
          '보정 Util',
          `${fmtPct(metric.adjustedUtil || 0)}%`
        ]
      ].map(([label, value]) => `
        <div style="
          padding:12px;
          border:1px solid rgba(148,163,184,.18);
          border-radius:10px;
          background:rgba(30,41,59,.66);
        ">
          <div style="
            color:#9fb2c7;
            font-size:11px;
          ">
            ${label}
          </div>

          <div style="
            margin-top:4px;
            color:#f8fafc;
            font-size:17px;
            font-weight:900;
          ">
            ${value}
          </div>
        </div>
      `).join('')}
    </div>

    <div style="
      margin-top:11px;
      padding:10px 12px;
      border-radius:9px;
      background:rgba(30,41,59,.52);
      color:#bfd0e4;
      font-size:12px;
      line-height:1.6;
    ">
      <b style="color:#e6f0ff;">주요 라인:</b>
      ${topLines || '조회기간 내 유효한 라인 정보가 없습니다.'}
    </div>
  `;

  tbody.innerHTML = siteRows.map(row => {
    const rowTopLines = (row.topLines || [])
      .slice(0, 4)
      .map(item => `${item.line}(${item.personDays})`)
      .join(', ');

    const hasLineData =
      Number(row.uniqueLineCount || 0) > 0 ||
      Number(row.totalHours || 0) > 0;

    if (!hasLineData) {
      return '';
    }

    return `
      <tr style="
        border-bottom:1px solid rgba(148,163,184,.13);
      ">
        <td style="
          padding:10px 9px;
          font-weight:800;
          color:#e6f0ff;
          white-space:nowrap;
        ">
          ${row.key}
        </td>

        <td style="padding:10px 9px;text-align:right;">
          ${row.workerCount || 0}명
        </td>

        <td style="padding:10px 9px;text-align:right;">
          ${row.uniqueLineCount || 0}개
        </td>

        <td style="padding:10px 9px;text-align:right;">
          ${fmtHour(row.averageLinesPerDay || 0)}
        </td>

        <td style="padding:10px 9px;text-align:right;">
          ${row.multiLinePersonDays || 0}
        </td>

        <td style="padding:10px 9px;text-align:right;">
          ${fmtHour(row.hday || 0)}h
        </td>

        <td style="
          padding:10px 9px;
          text-align:right;
          color:#93c5fd;
          font-weight:900;
        ">
          ${fmtHour(row.adjustedHday || 0)}h
        </td>

        <td style="
          padding:10px 9px;
          text-align:right;
          color:#fbbf24;
          font-weight:800;
        ">
          +${fmtHour(row.lineExtraHours || 0)}h
        </td>

        <td style="
          padding:10px 9px;
          text-align:right;
          color:#86efac;
          font-weight:800;
        ">
          ${fmtPct(row.adjustedUtil || 0)}%
        </td>

        <td style="
          padding:10px 9px;
          color:#bfd0e4;
          white-space:nowrap;
        ">
          ${rowTopLines || '-'}
        </td>
      </tr>
    `;
  }).join('');

  if (!tbody.innerHTML.trim()) {
    tbody.innerHTML = `
      <tr>
        <td colspan="10"
            style="
              padding:24px;
              text-align:center;
              color:#8294aa;
            ">
          조회기간에 유효한 라인 작업이력이 없습니다.
        </td>
      </tr>
    `;
  }
}

function ensureAvailabilityPanel() {
  if (document.getElementById('workloadAvailabilityPanel')) return;

  const siteCanvas = document.getElementById('siteCombo');
  if (!siteCanvas) return;

  const chartContainer =
    siteCanvas.closest('.chart-card') ||
    siteCanvas.parentElement;

  if (!chartContainer?.parentElement) return;

  const panel = document.createElement('section');
  panel.id = 'workloadAvailabilityPanel';

  panel.style.cssText = [
    'margin:16px 0',
    'padding:16px',
    'border:1px solid rgba(148,163,184,.2)',
    'border-radius:14px',
    'background:rgba(15,23,42,.55)'
  ].join(';');

  panel.innerHTML = `
    <div style="
      display:flex;
      flex-direction:column;
      align-items:stretch;
      gap:12px;
      margin-bottom:14px;
    ">
      <div>
        <div style="font-weight:800;color:#e6f0ff;font-size:15px;">
          가용 인원 제외 내역
        </div>
        <div id="availabilitySummary"
             style="margin-top:4px;color:#9fb2c7;font-size:12px;">
          조회기간과 필터를 기준으로 계산합니다.
        </div>
      </div>

      <div style="
        width:100%;
        padding:12px 14px;
        border:1px solid rgba(96,165,250,.35);
        border-radius:10px;
        background:rgba(30,41,59,.75);
      ">
        <div style="
          margin-bottom:10px;
          font-weight:800;
          color:#e6f0ff;
        ">
          분류별 고정 서류 인원 제외
        </div>

        <div id="manualFixedSiteInputs" style="
          display:grid;
          grid-template-columns:repeat(
            auto-fit,
            minmax(150px, 1fr)
          );
          gap:10px;
        ">
          ${WORKLOAD_CATEGORIES.map(category => `
            <label style="
              display:flex;
              align-items:center;
              justify-content:space-between;
              gap:8px;
              padding:9px 10px;
              border:1px solid rgba(148,163,184,.2);
              border-radius:8px;
              background:#0f172a;
              color:#cfe0f5;
            ">
              <span style="font-size:12px;font-weight:700;">
                ${category.label}
              </span>

              <span style="
                display:flex;
                align-items:center;
                gap:5px;
              ">
                <input
                  class="manual-fixed-site"
                  data-site-key="${category.key}"
                  type="number"
                  min="0"
                  step="1"
                  value="0"
                  style="
                    width:60px;
                    padding:7px 8px;
                    border-radius:7px;
                    border:1px solid rgba(96,165,250,.55);
                    background:#111827;
                    color:#fff;
                    font-weight:800;
                    text-align:right;
                  "
                />
                명
              </span>
            </label>
          `).join('')}
        </div>

        <div style="
          margin-top:9px;
          color:#9fb2c7;
          font-size:12px;
        ">
          각 분류 입력 인원 × 선택 기간 근무일수를 해당 분류 가용 인일에서 제외
        </div>
      </div>
    </div>

    <div style="overflow-x:auto;">
      <table style="
        width:100%;
        min-width:760px;
        border-collapse:collapse;
        font-size:12px;
        color:#d5e2f1;
      ">
        <thead>
          <tr style="border-bottom:1px solid rgba(148,163,184,.25);">
            <th style="padding:9px;text-align:left;">이름</th>
            <th style="padding:9px;text-align:left;">소속</th>
            <th style="padding:9px;text-align:left;">출장지</th>
            <th style="padding:9px;text-align:left;">출장 사유</th>
            <th style="padding:9px;text-align:left;">출장 기간</th>
            <th style="padding:9px;text-align:right;">차감 인일</th>
          </tr>
        </thead>
        <tbody id="businessTripTableBody">
          <tr>
            <td colspan="6"
                style="padding:18px;text-align:center;color:#9fb2c7;">
              조회된 출장자가 없습니다.
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  `;

  chartContainer.insertAdjacentElement(
    'afterend',
    panel
  );

  document
    .querySelectorAll('.manual-fixed-site')
    .forEach(input => {
      input.addEventListener('input', () => {
        applyAndRender(false);
      });
    });
}

function readManualFixedBySite() {
  const result = {};

  document
    .querySelectorAll('.manual-fixed-site')
    .forEach(input => {
      const key = String(
        input.dataset.siteKey || ''
      ).trim();

      if (!key) return;

      result[key] = Math.max(
        0,
        parseInt(input.value, 10) || 0
      );
    });

  return result;
}

function countIncludedDays(startDate, endDate, utilMode) {
  const start = String(startDate || '').slice(0, 10);
  const end = String(endDate || '').slice(0, 10);

  if (!start || !end || start > end) return 0;

  const [sy, sm, sd] = start.split('-').map(Number);
  const [ey, em, ed] = end.split('-').map(Number);

  const current = new Date(sy, sm - 1, sd, 12, 0, 0, 0);
  const last = new Date(ey, em - 1, ed, 12, 0, 0, 0);

  let count = 0;

  while (current <= last) {
    const ymd = toYMDLocal(current);

    if (includeByMode(ymd, utilMode)) {
      count += 1;
    }

    current.setDate(current.getDate() + 1);
  }

  return count;
}

function renderBusinessTripTable({
  startDate,
  endDate,
  group = '',
  site = '',
  utilMode = 'weekday',
  metric = null
} = {}) {
  ensureAvailabilityPanel();

  const body = document.getElementById(
    'businessTripTableBody'
  );

  const summary = document.getElementById(
    'availabilitySummary'
  );

  if (!body) return;

  const start = String(startDate || '').slice(0, 10);
  const end = String(endDate || '').slice(0, 10);

  const targetGroup = String(group || '').trim();
  const targetSite = String(site || '').trim();

  const trips = (
    workloadAvailability.businessTrips || []
  )
    .filter(trip => {
      const tripStart =
        String(trip.start_date || '').slice(0, 10);

      const tripEnd =
        String(trip.end_date || '').slice(0, 10);

      if (!tripStart || !tripEnd) return false;
      if (tripStart > end || tripEnd < start) return false;

      if (
        targetGroup &&
        String(trip.group || '').trim() !== targetGroup
      ) {
        return false;
      }

      if (
        targetSite &&
        String(trip.site || '').trim() !== targetSite
      ) {
        return false;
      }

      return true;
    })
    .map(trip => {
      const overlapStart =
        String(trip.start_date).slice(0, 10) > start
          ? String(trip.start_date).slice(0, 10)
          : start;

      const overlapEnd =
        String(trip.end_date).slice(0, 10) < end
          ? String(trip.end_date).slice(0, 10)
          : end;

      return {
        ...trip,
        deductedDays: countIncludedDays(
          overlapStart,
          overlapEnd,
          utilMode
        )
      };
    })
    .filter(trip => trip.deductedDays > 0)
    .sort((a, b) => {
      const siteCompare = `${a.group}-${a.site}`
        .localeCompare(`${b.group}-${b.site}`);

      if (siteCompare !== 0) return siteCompare;

      return String(a.engineer_name || '')
        .localeCompare(String(b.engineer_name || ''));
    });

  if (!trips.length) {
    body.innerHTML = `
      <tr>
        <td colspan="6"
            style="padding:18px;text-align:center;color:#9fb2c7;">
          선택 기간에 차감된 출장자가 없습니다.
        </td>
      </tr>
    `;
  } else {
    body.innerHTML = trips.map(trip => `
      <tr style="border-bottom:1px solid rgba(148,163,184,.12);">
        <td style="padding:9px;">
          ${trip.engineer_name || '-'}
        </td>
        <td style="padding:9px;">
          ${trip.group || '-'} / ${trip.site || '-'}
        </td>
        <td style="padding:9px;">
          ${
            [
              trip.country,
              trip.city,
              trip.customer
            ].filter(Boolean).join(' / ') || '-'
          }
        </td>
        <td style="padding:9px;">
          ${
            [
              trip.trip_reason,
              trip.equipment
            ].filter(Boolean).join(' / ') || '-'
          }
        </td>
        <td style="padding:9px;">
          ${trip.start_date} ~ ${trip.end_date}
        </td>
        <td style="padding:9px;text-align:right;font-weight:700;">
          ${fmtHour(trip.deductedDays)}
        </td>
      </tr>
    `).join('');
  }

  if (summary && metric) {
    summary.textContent =
      `출장 ${trips.length}명/건 · ` +
      `출장 차감 ${fmtHour(metric.tripPersonDays)}인일 · ` +
      `서류 차감 ${fmtHour(metric.fixedPersonDays)}인일 · ` +
      `실제 가용 ${fmtHour(metric.personDays)}인일`;
  }
}

function wireStaticUI(){
  // date 아이콘 버튼 → 기본 달력 오픈
  document.querySelectorAll('.cal-btn-input').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      const id = btn.dataset.target;
      const input = document.getElementById(id);
      if (input && typeof input.showPicker === 'function') input.showPicker();
      else input?.focus();
    });
  });

  // 최근 3개월 / 30일 상호배타
  const recent3m = document.getElementById('recent3m');
  const recent30 = document.getElementById('recent30');

  recent3m?.addEventListener('change', (e)=>{
    if (e.target.checked){
      if (recent30) recent30.checked = false;
      setRecent3mDates();
    } else clearDateInputs();
  });
  recent30?.addEventListener('change', (e)=>{
    if (e.target.checked){
      if (recent3m) recent3m.checked = false;
      setRecent30Dates();
    } else clearDateInputs();
  });

  // 시작/종료 변경 시 토글 해제
  ['startDate','endDate'].forEach(id=>{
    const el = document.getElementById(id);
    el?.addEventListener('change', ()=>{
      if (recent3m?.checked) recent3m.checked = false;
      if (recent30?.checked) recent30.checked = false;
    });
  });

  // 랭킹 검색
  const rankSearch    = document.getElementById('rankSearch');
  const rankSearchBtn = document.getElementById('rankSearchBtn');
  const rankClear     = document.getElementById('rankClear');
  const doRankSearch  = ()=>{
    const q = rankSearch?.value || '';
    upsertRankTime(document.getElementById('rankTime'), rankAllRows, q);
    upsertRankCount(document.getElementById('rankCount'), rankAllRows, q);
  };
  rankSearch?.addEventListener('input', doRankSearch);
  rankSearch?.addEventListener('keydown', (e)=>{ if(e.key==='Enter') doRankSearch(); });
  rankSearchBtn?.addEventListener('click', doRankSearch);
  rankClear?.addEventListener('click', ()=>{ if(rankSearch) rankSearch.value=''; doRankSearch(); });
}

// ===============================
// Main flow
// ===============================
async function run(){
  const [logs, engineers, availability] = await Promise.all([
    loadWorkLogs(),
    loadWorkloadEngineers(),
    loadWorkloadAvailability()
  ]);

  allLogs = logs;
  workloadEngineers = engineers;
  workloadAvailability = availability;

  console.log('[WORKLOAD AVAILABILITY]', {
    engineers: workloadEngineers.length,
    businessTrips: workloadAvailability.businessTrips.length,
    fixedExclusions: workloadAvailability.fixedExclusions.length
  });

  ensureAvailabilityPanel();
  setCalendarToCurrentMonth();
  applyAndRender(false);
}

// ===============================
// Worker ranking aggregation (시간/건수 집계)
// ===============================
function computeWorkerAggRaw(logs) {
  const agg = new Map(); // name -> { task, none, move, count }
  for (const r of logs) {
    const workers = splitWorkers(r.task_man);
    if (!workers.length) continue;

    const taskMin = parseDurationToMinutes(r.task_duration);
    const noneMin = parseInt(r.none_time, 10) || 0;
    const moveMin = parseInt(r.move_time, 10) || 0;

    for (const w of workers) {
      if (!agg.has(w)) agg.set(w, { task: 0, none: 0, move: 0, count: 0 });
      const o = agg.get(w);
      o.task += taskMin;
      o.none += noneMin;
      o.move += moveMin;
      o.count += 1;
    }
  }

  // 배열화 + 총 시간 기준 내림차순 정렬
  return Array.from(agg.entries()).map(([name, v]) => ({
    name,
    taskH:  v.task / 60,
    noneH:  v.none / 60,
    moveH:  v.move / 60,
    totalH: (v.task + v.none + v.move) / 60,
    count:  v.count
  })).sort((a, b) => b.totalH - a.totalH);
}


// keepCalMonth: true면 endDate 기준으로 월 이동하지 않음
function applyAndRender(keepCalMonth=false){
  // 최근 기간 토글 적용
  const use3m   = document.getElementById("recent3m")?.checked;
  const use30   = document.getElementById("recent30")?.checked;
  if (use3m) setRecent3mDates();
  else if (use30) setRecent30Dates();

  // 입력값 수집
  const inputStart = document.getElementById("startDate")?.value || null;
  const inputEnd   = document.getElementById("endDate")?.value   || null;
  const group      = document.getElementById("groupSelect")?.value.trim() || '';
  const site       = document.getElementById("siteSelect")?.value.trim()  || '';

  const includeTask = document.getElementById("includeTask")?.checked ?? true;
  const includeNone = document.getElementById("includeNone")?.checked ?? false;
  const includeMove = document.getElementById("includeMove")?.checked ?? true; // ✅ 기본값 true
  const toggles = { includeTask, includeNone, includeMove };

  const utilMode = (document.getElementById('utilMode')?.value) || 'weekday'; // weekday|holiday|all
  let baseHours = parseFloat(document.getElementById('utilBase')?.value);
  if (!isFinite(baseHours) || baseHours <= 0) baseHours = 4;

  // 1차 필터
  const filteredByInputs = filterLogs(allLogs, {
    startDate: inputStart, endDate: inputEnd,
    group: group || null, site: site || null
  });

  // 날짜 미선택 시 자동 범위
  const baseLogs = filteredByInputs.length ? filteredByInputs : allLogs;
  const { start: inferredStart, end: inferredEnd } = inferDateRangeIfEmpty(inputStart, inputEnd, baseLogs);
  const finalStart = inputStart || inferredStart;
  const finalEnd   = inputEnd   || inferredEnd;

  // 최종 필터
  const filtered = filterLogs(allLogs, {
    startDate: finalStart, endDate: finalEnd,
    group: group || null, site: site || null
  });

  const manualFixedBySite =
    readManualFixedBySite();

  // KPI
  const metric = calculateKpiPersonDayMetrics({
    logs: filtered,
    toggles,
    startDate: finalStart,
    endDate: finalEnd,
    utilMode,
    group,
    site,
    baseHours,
    manualFixedBySite
  });

  const dStd = metric.workDays;
  const workerHours = metric.workerHours;
  const hday = metric.hday;
  const utilPct = metric.util;
  

  // KPI 출력
  document.getElementById("kpiHDay").textContent = (dStd > 0 && isFinite(hday)) ? fmtHour(hday) : "-";
  const modeLabel = utilMode === 'weekday' ? '평일 기준'
                  : utilMode === 'holiday' ? '공휴일 기준'
                  : '전체일 기준';
  document.getElementById("kpiHDayDetail").textContent = dStd > 0
    ? `총 작업자시간 ÷ 실제 가용 인일 • 재직 ${fmtHour(metric.grossPersonDays)} - 출장 ${fmtHour(metric.tripPersonDays)} - 서류 ${fmtHour(metric.fixedPersonDays)} • 라인 보정 ${fmtHour(metric.adjustedHday)}h/Day (${fmtPct(metric.adjustedUtil)}%) • ${modeLabel} • 기준 ${baseHours}h`
    : "기간을 선택하거나 자동 범위 사용";
  document.getElementById("kpiUtil").textContent = (dStd > 0 && isFinite(utilPct)) ? `${fmtPct(utilPct)}%` : "-";
  document.getElementById("kpiWorkers").textContent = metric.workerCount;
  document.getElementById("kpiTotalHours").textContent = fmtHour(workerHours.reduce((a,[,h])=>a+h,0));
  document.getElementById("kpiDstd").textContent = metric.personDays > 0 ? fmtHour(metric.personDays) : "-";

  renderBusinessTripTable({
    startDate: finalStart,
    endDate: finalEnd,
    group,
    site,
    utilMode,
    metric
  });

  // 그래프(사이트/주차)
  const siteRows = computeSiteMetrics(
    filtered,
    finalStart,
    finalEnd,
    toggles,
    utilMode,
    baseHours,
    manualFixedBySite
  );
  const weeklyRows = computeWeeklyMetrics(
    filtered,
    toggles,
    utilMode,
    baseHours,
    group,
    site,
    finalStart,
    finalEnd
  );
  upsertSiteCombo(document.getElementById('siteCombo'), siteRows);
  upsertWeeklyCombo(document.getElementById('weeklyCombo'), weeklyRows);

  renderLineLoadPanel(
    metric,
    siteRows
  );

  // 달력
  const endForCalendar = inputEnd || finalEnd;
  if(!keepCalMonth && endForCalendar) setCalendarByEndDate(endForCalendar);
  buildCalendar(filtered, toggles, utilMode, baseHours, group, site, manualFixedBySite);

  // 달력 클릭 -> 모달 (날짜만 전달하고 내부에서 재계산)
  document.querySelectorAll('#calendarGrid .cal-cell').forEach(cell=>{
    const ymd = cell.dataset.date;
    if(!ymd) return;
    cell.addEventListener('click', ()=> openDayModal(ymd));
  });

  // 랭킹
  rankAllRows = computeWorkerAggRaw(filtered);
  const q = (document.getElementById('rankSearch')?.value) || '';
  upsertRankTime(document.getElementById('rankTime'),  rankAllRows, q);
  upsertRankCount(document.getElementById('rankCount'), rankAllRows, q);
}

// ===============================
// Range Helpers / Reset
// ===============================
function setRecent30Dates() {
  const end = new Date();
  end.setHours(12, 0, 0, 0);

  const start = new Date(end);
  start.setDate(start.getDate() - 29);

  const startEl = document.getElementById('startDate');
  const endEl = document.getElementById('endDate');

  if (startEl) startEl.value = toYMDLocal(start);
  if (endEl) endEl.value = toYMDLocal(end);
}

function ensureDefaultDateRange() {
  const startEl = document.getElementById('startDate');
  const endEl = document.getElementById('endDate');

  if (startEl?.value && endEl?.value) return;

  const recent30 = document.getElementById('recent30');
  const recent3m = document.getElementById('recent3m');

  if (recent3m) recent3m.checked = false;
  if (recent30) recent30.checked = true;
  setRecent30Dates();
}
function setRecent3mDates(){
  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - 89);
  document.getElementById("startDate").value = toYMDLocal(start);
  document.getElementById("endDate").value   = toYMDLocal(end);
}
function clearDateInputs(){
  document.getElementById("startDate").value = "";
  document.getElementById("endDate").value   = "";
}

function onReset(){
  document.getElementById("groupSelect").value = "";
  document.getElementById("siteSelect").value  = "";
  document.getElementById("includeTask").checked = true;
  document.getElementById("includeNone").checked = false;
  document.getElementById("includeMove").checked = true; // ✅ 리셋 후에도 move 기본 체크

  document.getElementById("recent3m").checked = false;
  document.getElementById("recent30").checked = false;
  clearDateInputs();
  setCalendarToCurrentMonth();

  // 검색 초기화
  const rs = document.getElementById('rankSearch');
  if (rs) rs.value = '';

  // 가동율 기준/분모 초기화
  const utilModeEl = document.getElementById('utilMode');
  if (utilModeEl) utilModeEl.value = 'weekday';
  const utilBaseEl = document.getElementById('utilBase');
  if (utilBaseEl) utilBaseEl.value = 4;

  applyAndRender(false);
}

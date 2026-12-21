const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(
  path.join(__dirname, '../../front/js/workload.js'),
  'utf8'
);

const context = vm.createContext({
  console,
  Date,
  Map,
  Set,
  Math,
  Number,
  String,
  Array,
  Object,
  JSON,
  isFinite,
  parseInt,
  parseFloat,
  document: {
    addEventListener() {},
    getElementById() { return null; },
    querySelectorAll() { return []; }
  },
  localStorage: { getItem() { return null; } },
  window: { location: { replace() {} } },
  alert() {},
  axios: {},
  ChartDataLabels: {},
  Chart: class Chart {
    static register() {}
  }
});

vm.runInContext(source, context, { filename: 'workload.js' });

const metric = options => {
  context.__options = options;
  return vm.runInContext(
    'calculateKpiPersonDayMetrics(__options)',
    context
  );
};

const setAvailability = ({ engineers, trips = [], fixed = [] }) => {
  context.__engineers = engineers;
  context.__trips = trips;
  context.__fixed = fixed;
  vm.runInContext(`
    workloadEngineers = __engineers;
    workloadAvailability = {
      businessTrips: __trips,
      fixedExclusions: __fixed
    };
  `, context);
};

const engineer = {
  engineer_id: 1,
  group: 'PEE1',
  site: 'PT',
  main_equipment: 'SUPRA_N',
  multi_equipment: 'SUPRA_XP',
  hire_date: '2020-01-01',
  resigned_at: null
};

const log = (date, overrides = {}) => ({
  task_date: date,
  group: 'PEE1',
  site: 'PT',
  task_man: '홍길동',
  task_duration: '04:00:00',
  none_time: 0,
  move_time: 0,
  line: 'P1',
  ...overrides
});

const defaults = {
  toggles: {
    includeTask: true,
    includeNone: false,
    includeMove: true
  },
  group: '',
  site: '',
  baseHours: 4,
  manualFixedBySite: {}
};

test('평일 모드는 주말 작업시간을 분자와 분모에서 함께 제외한다', () => {
  setAvailability({ engineers: [engineer] });
  const result = metric({
    ...defaults,
    logs: [log('2026-12-18'), log('2026-12-19')],
    startDate: '2026-12-18',
    endDate: '2026-12-19',
    utilMode: 'weekday'
  });

  assert.equal(result.personDays, 1);
  assert.equal(result.totalHours, 4);
  assert.equal(result.hday, 4);
});

test('2026년 공휴일은 평일 모드에서 제외한다', () => {
  setAvailability({ engineers: [engineer] });
  const result = metric({
    ...defaults,
    logs: [log('2026-05-05')],
    startDate: '2026-05-05',
    endDate: '2026-05-05',
    utilMode: 'weekday'
  });

  assert.equal(result.workDays, 0);
  assert.equal(result.personDays, 0);
  assert.equal(result.totalHours, 0);
});

test('해외 사이트 작업은 국내 워크로드 분자에서 제외한다', () => {
  setAvailability({ engineers: [engineer] });
  const result = metric({
    ...defaults,
    logs: [log('2026-12-18'), log('2026-12-18', {
      group: 'OVERSEAS',
      site: 'IRELAND'
    })],
    startDate: '2026-12-18',
    endDate: '2026-12-18',
    utilMode: 'weekday'
  });

  assert.equal(result.totalHours, 4);
});

test('작업 로그를 요청한 8개 워크로드 분류로 배정한다', () => {
  context.__rows = [
    log('2026-12-18'),
    log('2026-12-18', { group: 'PEE1', site: 'HS' }),
    log('2026-12-18', { group: 'PEE1', site: 'CJ' }),
    log('2026-12-18', { group: 'PEE2', site: 'IC', equipment_type: 'INTEGER XP' }),
    log('2026-12-18', { group: 'PEE2', site: 'PT', equipment_type: 'PRECIA' }),
    log('2026-12-18', { group: 'PEE2', site: 'HS', equipment_type: 'INTEGER PLUS' }),
    log('2026-12-18', { group: 'PEE2', site: 'PT', equipment_type: 'INTEGER PLUS' }),
    log('2026-12-18', { group: 'PSKH', site: 'CJ', equipment_type: 'HDW' })
  ];

  const categories = vm.runInContext(
    '__rows.map(row => classifyWorkLog(row))',
    context
  );

  assert.deepEqual(Array.from(categories), [
    'SUPRA_PT',
    'SUPRA_HS',
    'CJ',
    'IC',
    'PRECIA',
    'INTEGER_HS',
    'INTEGER_PT',
    'PSKH'
  ]);
});

test('PRECIA 가용인원은 복수설비가 아니라 주설비로 분류한다', () => {
  context.__engineerRows = [
    { ...engineer, engineer_id: 1, group: 'PEE2', site: 'PT', main_equipment: 'PRECIA', multi_equipment: 'INTEGER' },
    { ...engineer, engineer_id: 2, group: 'PEE2', site: 'PT', main_equipment: 'INTEGER', multi_equipment: 'PRECIA' }
  ];

  const categories = vm.runInContext(
    '__engineerRows.map(row => classifyWorkloadEngineer(row))',
    context
  );

  assert.deepEqual(Array.from(categories), ['PRECIA', 'INTEGER_PT']);
});

test('사이트 분류 그래프는 전달받은 행으로 생성한다', () => {
  context.__canvas = {
    height: 190,
    getContext() {
      return {
        createLinearGradient() {
          return { addColorStop() {} };
        }
      };
    }
  };
  context.__siteRows = [
    { key: 'SUPRA PT', util: 80, hday: 3.2 },
    { key: 'PRECIA', util: 70, hday: 2.8 }
  ];

  assert.doesNotThrow(() => {
    vm.runInContext(
      'upsertSiteCombo(__canvas, __siteRows)',
      context
    );
  });
});

test('날짜가 비어 있으면 최근 30일을 기본 조회기간으로 설정한다', () => {
  const elements = {
    startDate: { value: '' },
    endDate: { value: '' },
    recent30: { checked: false },
    recent3m: { checked: true }
  };
  context.document.getElementById = id => elements[id] || null;

  vm.runInContext('ensureDefaultDateRange()', context);

  assert.match(elements.startDate.value, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(elements.endDate.value, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(elements.recent30.checked, true);
  assert.equal(elements.recent3m.checked, false);
});

test('출장일은 실제 가용 인일에서 차감한다', () => {
  setAvailability({
    engineers: [engineer],
    trips: [{
      engineer_id: 1,
      start_date: '2026-12-18',
      end_date: '2026-12-18'
    }]
  });
  const result = metric({
    ...defaults,
    logs: [],
    startDate: '2026-12-18',
    endDate: '2026-12-18',
    utilMode: 'weekday'
  });

  assert.equal(result.grossPersonDays, 1);
  assert.equal(result.tripPersonDays, 1);
  assert.equal(result.personDays, 0);
});

test('라인 보정 총시간은 원본 총시간보다 작아지지 않는다', () => {
  setAvailability({ engineers: [engineer] });
  const result = metric({
    ...defaults,
    logs: [
      log('2026-12-18', { task_duration: '01:00:00', line: 'P1' }),
      log('2026-12-18', { task_duration: '01:00:00', line: 'P2' })
    ],
    startDate: '2026-12-18',
    endDate: '2026-12-18',
    utilMode: 'weekday'
  });

  assert.ok(result.adjustedTotalHours >= result.totalHours);
  assert.ok(result.adjustedHday >= result.hday);
});

test('부분 주차 분모는 조회기간 경계까지만 계산한다', () => {
  setAvailability({ engineers: [engineer] });
  context.__logs = [log('2026-12-16')];
  context.__toggles = defaults.toggles;
  const rows = vm.runInContext(`
    computeWeeklyMetrics(
      __logs,
      __toggles,
      'weekday',
      4,
      '',
      '',
      '2026-12-16',
      '2026-12-18'
    )
  `, context);

  assert.equal(rows.length, 1);
  assert.equal(rows[0].personDays, 3);
});

test('작업이 없는 주도 0시간 워크로드로 표시한다', () => {
  setAvailability({ engineers: [engineer] });
  context.__logs = [];
  context.__toggles = defaults.toggles;
  const rows = vm.runInContext(`
    computeWeeklyMetrics(
      __logs,
      __toggles,
      'weekday',
      4,
      '',
      '',
      '2026-12-14',
      '2026-12-18'
    )
  `, context);

  assert.equal(rows.length, 1);
  assert.equal(rows[0].personDays, 5);
  assert.equal(rows[0].totalHours, 0);
  assert.equal(rows[0].util, 0);
});

Attempting to perform the InitializeDefaultDrives operation on the 'FileSystem' provider failed.
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  appendMissingOptions,
  collectTripLocations,
  countryLabel,
} = require('../../front/js/worklog-trip-options');

function fakeSelect(initialValues = []) {
  const select = {
    options: initialValues.map((value) => ({ value, textContent: value })),
    ownerDocument: {
      createElement: () => ({ value: '', textContent: '' }),
    },
    appendChild(option) {
      this.options.push(option);
    },
  };
  return select;
}

test('출장 현황의 국가와 SITE를 대소문자 중복 없이 수집한다', () => {
  const locations = collectTripLocations([
    { SITE: 'Belgium-Leuven', COUNTRY: 'BE' },
    { site: 'Ireland', country: 'IE' },
    { site: ' belgium-leuven ', country: 'be' },
    { SITE: '', COUNTRY: null },
  ]);

  assert.deepEqual(locations.sites, ['Belgium-Leuven', 'Ireland']);
  assert.deepEqual(locations.countries, ['BE', 'IE']);
});

test('기존 선택지는 유지하고 출장 현황의 새 선택지만 추가한다', () => {
  const select = fakeSelect(['SELECT', 'Ireland']);

  const added = appendMissingOptions(select, ['ireland', 'Belgium-Leuven']);

  assert.deepEqual(added, ['Belgium-Leuven']);
  assert.deepEqual(select.options.map((option) => option.value), [
    'SELECT',
    'Ireland',
    'Belgium-Leuven',
  ]);
});

test('ISO 2자리 국가 코드는 국기와 함께 표시한다', () => {
  assert.equal(countryLabel('be'), '🇧🇪 BE');
  assert.equal(countryLabel('Belgium'), 'Belgium');
});


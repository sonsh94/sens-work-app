Attempting to perform the InitializeDefaultDrives operation on the 'FileSystem' provider failed.
(function (root, factory) {
  const api = factory();

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.WorklogTripOptions = api;
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  function cleanValue(value) {
    return String(value ?? '').trim();
  }

  function valueKey(value) {
    return cleanValue(value).toLocaleUpperCase('en-US');
  }

  function uniqueSorted(values) {
    const unique = new Map();

    values.forEach((value) => {
      const cleaned = cleanValue(value);
      const key = valueKey(cleaned);
      if (key && !unique.has(key)) unique.set(key, cleaned);
    });

    return [...unique.values()].sort((a, b) => a.localeCompare(b, 'en'));
  }

  function collectTripLocations(rows) {
    const trips = Array.isArray(rows) ? rows : [];

    return {
      sites: uniqueSorted(trips.map((row) => row?.SITE ?? row?.site)),
      countries: uniqueSorted(trips.map((row) => row?.COUNTRY ?? row?.country)),
    };
  }

  function countryFlag(countryCode) {
    const code = cleanValue(countryCode).toUpperCase();
    if (!/^[A-Z]{2}$/.test(code)) return '';
    return [...code]
      .map((letter) => String.fromCodePoint(127397 + letter.charCodeAt(0)))
      .join('');
  }

  function countryLabel(countryCode) {
    const code = cleanValue(countryCode).toUpperCase();
    const flag = countryFlag(code);
    return flag ? `${flag} ${code}` : cleanValue(countryCode);
  }

  function appendMissingOptions(select, values, labelFor = (value) => value) {
    if (!select) return [];

    const existing = new Set(
      Array.from(select.options || []).map((option) => valueKey(option.value))
    );
    const added = [];

    uniqueSorted(values).forEach((value) => {
      const key = valueKey(value);
      if (!key || existing.has(key)) return;

      const option = select.ownerDocument.createElement('option');
      option.value = value;
      option.textContent = labelFor(value);
      select.appendChild(option);
      existing.add(key);
      added.push(value);
    });

    return added;
  }

  async function loadTripOptions({ axiosClient, apiUrl, token, siteSelect, countrySelect }) {
    if (!axiosClient || !apiUrl) return { sites: [], countries: [] };

    const response = await axiosClient.get(apiUrl, {
      headers: token ? { 'x-access-token': token } : {},
    });
    const locations = collectTripLocations(response?.data);

    appendMissingOptions(siteSelect, locations.sites);
    appendMissingOptions(countrySelect, locations.countries, countryLabel);

    return locations;
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', async () => {
      try {
        await loadTripOptions({
          axiosClient: window.axios,
          apiUrl: `${window.location.origin}/api/business`,
          token: window.localStorage.getItem('x-access-token'),
          siteSelect: document.getElementById('site'),
          countrySelect: document.getElementById('country'),
        });
      } catch (error) {
        console.warn('출장 현황의 국가/SITE 선택지를 불러오지 못했습니다.', error);
      }
    });
  }

  return {
    appendMissingOptions,
    collectTripLocations,
    countryLabel,
    loadTripOptions,
    uniqueSorted,
  };
});


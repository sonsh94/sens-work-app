/* A single preference shared by all S-WORKS pages on this origin. */
(function () {
  'use strict';
  var key = 'sworks-theme';
  var root = document.documentElement;
  function read() {
    try { return localStorage.getItem(key) === 'dark' ? 'dark' : 'light'; }
    catch (_) { return 'light'; }
  }
  function apply(theme) {
    root.setAttribute('data-theme', theme);
    root.style.colorScheme = theme;
    var button = document.getElementById('sworks-theme-toggle');
    if (button) {
      button.textContent = theme === 'dark' ? '☀ 라이트모드' : '☾ 다크모드';
      button.setAttribute('aria-label', theme === 'dark' ? '라이트모드로 전환' : '다크모드로 전환');
      button.setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false');
      button.title = button.getAttribute('aria-label');
    }
  }
  apply(read());
  function ready() {
    if (!document.body || document.getElementById('sworks-theme-toggle')) return;
    var button = document.createElement('button');
    button.type = 'button';
    button.id = 'sworks-theme-toggle';
    button.className = 'sworks-theme-toggle';
    button.addEventListener('click', function () {
      var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(key, next); } catch (_) {}
      apply(next);
    });
    var header = document.querySelector('.masthead .auth') ||
      document.querySelector('nav .sign-container.signed') ||
      document.querySelector('nav .sign-container') ||
      document.querySelector('nav .nav-container') ||
      document.querySelector('header .auth') ||
      document.querySelector('header');
    (header || document.body).appendChild(button);
    apply(read());
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready);
  else ready();
  window.addEventListener('storage', function (event) {
    if (event.key === key) apply(read());
  });
})();

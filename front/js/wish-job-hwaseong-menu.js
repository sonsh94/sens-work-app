(() => {
  'use strict';

  async function addWishJobMenu() {
    const token = localStorage.getItem('x-access-token');
    const grid = document.querySelector('#launcher .grid');
    if (!token || !grid) return;
    try {
      const response = await fetch('/api/myworks-hwaseong-dispatch/access', {
        headers: { 'x-access-token': token },
        cache: 'no-store',
      });
      if (response.status !== 204 || localStorage.getItem('x-access-token') !== token) return;
      if (document.getElementById('wish-job-hwaseong-menu')) return;
      const link = document.createElement('a');
      link.id = 'wish-job-hwaseong-menu';
      link.className = 'tile app';
      link.href = './myworks-hwaseong-dispatch.html';
      const label = document.createElement('span');
      label.textContent = 'Wish Job 화성';
      link.append(label);
      grid.append(link);
    } catch {
      // Keep the menu hidden when access cannot be confirmed.
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', addWishJobMenu, { once: true });
  } else {
    addWishJobMenu();
  }
})();

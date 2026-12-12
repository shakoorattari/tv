// Appended to the staging site's config.js only. It runs before every other script, so the staging
// site, which shares an origin with production, keeps its own saved data and shows it is a test copy.
window.STRAND_ENV = 'staging';
(() => {
  const mine = key => typeof key === 'string' && key.startsWith('strand.');
  for (const method of ['getItem', 'setItem', 'removeItem']) {
    const original = Storage.prototype[method];
    Storage.prototype[method] = function (key, ...rest) {
      return original.call(this, mine(key) ? 'staging:' + key : key, ...rest);
    };
  }
  document.documentElement.dataset.env = 'staging';
  document.addEventListener('DOMContentLoaded', () => {
    const tag = document.createElement('div');
    tag.textContent = 'STAGING · test build' + (window.STRAND_BUILD ? ' · ' + String(window.STRAND_BUILD).slice(0, 7) : '');
    tag.style.cssText = 'position:fixed;top:0;left:50%;transform:translateX(-50%);z-index:99999;background:#f59e0b;' +
      'color:#111;font:700 11px/1 system-ui,sans-serif;letter-spacing:.06em;padding:4px 10px;border-radius:0 0 8px 8px;' +
      'pointer-events:none';
    document.body.append(tag);
  });
})();

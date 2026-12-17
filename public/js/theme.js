// Runs before first paint so there is no light/dark flash. The theme is the device's own light or dark setting.
// The theme button changes it for the open tab only; the next visit follows the device again.
(function () {
  var chosen = null;
  try { chosen = sessionStorage.getItem('sd-theme'); localStorage.removeItem('sd-theme'); } catch (e) {}
  var dark = chosen ? chosen === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
})();

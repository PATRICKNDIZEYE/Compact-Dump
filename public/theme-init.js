// Applies the saved theme before first paint. A separate file (not inline) so the CSP can stay script-src 'self'.
(function () {
  try {
    var t = localStorage.getItem('fllare-admin.theme') || 'system';
    var dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', dark);
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  } catch (e) {}
})();

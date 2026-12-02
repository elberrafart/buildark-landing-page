/* BuildArk page-view beacon. No cookies; see /api/track. */
(function () {
  try {
    if (/bot|crawl|spider|headless|lighthouse/i.test(navigator.userAgent)) return;
    if (location.pathname.indexOf('/admin') === 0) return;
    var p = new URLSearchParams(location.search);
    var body = JSON.stringify({
      path: location.pathname,
      host: location.host,
      ref: document.referrer || '',
      utm_source: p.get('utm_source') || '',
      utm_medium: p.get('utm_medium') || '',
      utm_campaign: p.get('utm_campaign') || ''
    });
    var url = (location.host === 'buildark.dev' || location.host === 'www.buildark.dev' || /^localhost/.test(location.host))
      ? '/api/track' : 'https://buildark.dev/api/track';
    // text/plain keeps this a "simple" request: no CORS preflight from bookings.buildark.dev.
    if (navigator.sendBeacon) {
      navigator.sendBeacon(url, new Blob([body], { type: 'text/plain' }));
    } else {
      fetch(url, { method: 'POST', body: body, headers: { 'Content-Type': 'text/plain' }, keepalive: true });
    }
  } catch (e) { /* never break the page */ }
})();

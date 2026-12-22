// Visitor counting for ktpdata.com, through Cloudflare Web Analytics.
//
// What it does: counts page views, the site that linked here, and the visitor's
// country and browser type. No cookies, nothing stored in the browser, no profile
// of any one visitor.
//
// TOKEN is the public site token from the Cloudflare dashboard (Web Analytics).
// While it is empty this file does nothing and no outside code is loaded.
//
// Pages under /play (the browser games) do not include this file on purpose.
(function () {
  var TOKEN = "";
  if (!TOKEN) return;

  // A browser that asks not to be counted is not counted.
  if (navigator.globalPrivacyControl === true) return;
  if (navigator.doNotTrack === "1" || window.doNotTrack === "1") return;

  var beacon = document.createElement("script");
  beacon.defer = true;
  beacon.src = "https://static.cloudflareinsights.com/beacon.min.js";
  beacon.setAttribute("data-cf-beacon", JSON.stringify({ token: TOKEN }));
  document.head.appendChild(beacon);
})();

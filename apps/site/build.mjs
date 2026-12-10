// Builds the multi-page HoldMeNot site: src/pages/*.html + the shared layout -> public/<page>/index.html.
//   node apps/site/build.mjs
// Each page file starts with one JSON comment line: <!-- {"title":"…","desc":"…","path":"/faq/"} -->
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const pub = join(root, "public");
const ORIGIN = "https://holdmenot.com";

const I = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  how: '<circle cx="12" cy="12" r="9"/><path d="M10 8.5v7l5.5-3.5z"/>',
  features: '<rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/>',
  trust: '<path d="M12 21.5s8-3.8 8-10V5.2L12 2.5 4 5.2v6.3c0 6.2 8 10 8 10z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  pricing: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.3"/>',
  faq: '<circle cx="12" cy="12" r="9"/><path d="M9.2 9.2a2.9 2.9 0 0 1 5.6 1c0 1.9-2.8 2.6-2.8 2.6M12 17h.01"/>',
};
const ico = (k) => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[k]}</svg>`;

// Top nav (desktop) lists every page; the bottom tab bar (mobile) keeps to five, per iOS guidance.
const NAV = [
  { k: "home", href: "/", label: "Home" },
  { k: "how", href: "/how-it-works/", label: "How it works", short: "How" },
  { k: "features", href: "/features/", label: "Features" },
  { k: "trust", href: "/privacy/", label: "Privacy", desktopOnly: true },
  { k: "pricing", href: "/pricing/", label: "Pricing" },
  { k: "faq", href: "/faq/", label: "FAQ" },
];

const APPLE = '<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path fill="currentColor" d="M16.37 12.7c-.02-2.3 1.88-3.4 1.97-3.46-1.07-1.57-2.74-1.78-3.33-1.8-1.42-.15-2.77.83-3.49.83-.72 0-1.83-.81-3.01-.79-1.55.02-2.98.9-3.78 2.29-1.61 2.8-.41 6.94 1.16 9.21.77 1.11 1.68 2.36 2.88 2.31 1.16-.05 1.6-.75 3-.75s1.79.75 3.01.72c1.25-.02 2.04-1.13 2.8-2.25.88-1.29 1.24-2.54 1.26-2.6-.03-.01-2.42-.93-2.47-3.71zM14.08 5.94c.64-.78 1.07-1.85.95-2.92-.92.04-2.03.61-2.69 1.39-.59.68-1.11 1.78-.97 2.83 1.02.08 2.07-.52 2.71-1.3z"/></svg>';
const PLAY = '<svg viewBox="0 0 40 44" width="26" height="28" aria-hidden="true"><path fill="#34d399" d="M2 2v40l21-20z"/><path fill="#60a5fa" d="M2 42l21-20 6 6z"/><path fill="#fbbf24" d="M2 2l27 14-6 6z"/><path fill="#f87171" d="M29 16l9 5c2 1 2 1 0 2l-9 5-6-6z"/></svg>';
const STORES = `<div class="stores">
  <a class="store" href="https://apps.apple.com/us/app/id6838868291" rel="noopener" aria-label="Download HoldMeNot on the App Store">${APPLE}<span><small>Download on the</small><b>App Store</b></span></a>
  <a class="store" href="https://play.google.com/store/apps/details?id=com.holdmenot.app" rel="noopener" aria-label="Get HoldMeNot on Google Play">${PLAY}<span><small>Get it on</small><b>Google Play</b></span></a>
</div>`;
const CTA = `<section class="cta"><div class="wrap center reveal">
  <img src="/media/icon.svg" alt="" width="72" height="72" loading="lazy">
  <h2>Let <span class="grad">HoldMeNot</span> get it.</h2>
  <p>Your next hold queue is somebody else's problem.</p>
  ${STORES}
  <p class="fine">5 calls free, no card needed · Then $9.99/month · US only</p>
</div></section>`;

const layout = (m, body) => {
  const url = ORIGIN + m.path;
  const cur = (n) => (n.href === m.path ? ' aria-current="page"' : "");
  const top = NAV.map((n) => `<a href="${n.href}"${cur(n)}>${n.label}</a>`).join("");
  const tabs = NAV.filter((n) => !n.desktopOnly).map((n) => `<a href="${n.href}"${cur(n)}>${ico(n.k)}<span>${n.short ?? n.label}</span></a>`).join("");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${m.title}</title>
<meta name="description" content="${m.desc}">
<meta name="theme-color" content="#0b0f1a">
<meta name="color-scheme" content="dark">
<link rel="icon" href="/media/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/media/icon.svg">
<link rel="canonical" href="${url}">
<meta property="og:url" content="${url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="HoldMeNot">
<meta property="og:title" content="${m.og ?? m.title}">
<meta property="og:description" content="${m.desc}">
<meta property="og:image" content="${ORIGIN}/media/og.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="apple-itunes-app" content="app-id=6838868291">
${m.preload ?? ""}<link rel="stylesheet" href="/styles.css">
${m.head ?? ""}<script type="speculationrules">{"prerender":[{"where":{"and":[{"href_matches":"/*"},{"not":{"href_matches":"/media/*"}}]},"eagerness":"moderate"}],"prefetch":[{"urls":${JSON.stringify(NAV.map((n) => n.href).filter((h) => h !== m.path))},"eagerness":"eager"}]}</script>
<script src="/site.js" defer></script>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="nav" id="nav">
  <div class="wrap navin">
    <a href="/" class="brand" aria-label="HoldMeNot home"><img src="/media/icon.svg" alt="" width="32" height="32"><span>HoldMeNot</span></a>
    <nav class="topnav" aria-label="Main">${top}</nav>
    <a class="btn sm" href="/#get">Get the app</a>
  </div>
</header>
<main id="main">
${body.trim()}
${m.noCta ? "" : CTA}
</main>
<footer class="foot">
  <div class="wrap footin">
    <div class="brand"><img src="/media/icon.svg" alt="" width="26" height="26" loading="lazy"><span>HoldMeNot</span></div>
    <nav aria-label="Footer">
      <a href="/privacy/">Privacy</a>
      <a href="/privacy.html">Privacy Policy</a>
      <a href="/terms.html">Terms</a>
      <a href="mailto:holdmenot.support@gmail.com">Support</a>
      <a href="https://dhab8f4nxogwy.cloudfront.net">Web app</a>
    </nav>
    <p>© <span id="yr">2026</span> HoldMeNot. HoldMeNot is an AI assistant and always identifies itself as one. Apple and the App Store are trademarks of Apple Inc. Google Play is a trademark of Google LLC.</p>
  </div>
</footer>
<nav class="tabbar" aria-label="Sections">${tabs}</nav>
</body>
</html>
`;
};

const parts = { STORES, CTA_STORES: STORES };
let n = 0;
for (const f of readdirSync(join(root, "src/pages")).filter((f) => f.endsWith(".html"))) {
  const src = readFileSync(join(root, "src/pages", f), "utf8");
  const nl = src.indexOf("\n");
  const m = JSON.parse(src.slice(0, nl).replace(/^<!--\s*/, "").replace(/\s*-->\s*$/, ""));
  const body = src.slice(nl + 1).replace(/\{\{(\w+)\}\}/g, (_, k) => parts[k] ?? "");
  const out = m.file ? join(pub, m.file) : join(pub, m.path, "index.html");
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, layout(m, body));
  n++;
  console.log("built", out.replace(pub, "public"));
}
const urls = NAV.map((x) => x.href).concat(["/privacy.html", "/terms.html", "/delete-account.html"]);
writeFileSync(join(pub, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${ORIGIN}${u}</loc></url>`).join("\n")}\n</urlset>\n`);
console.log(`${n} pages + sitemap.xml`);

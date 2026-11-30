// Small progressive enhancements. Every page works fully without JavaScript.
(function () {
  var d = document, root = d.documentElement;
  root.classList.add("js");
  // Old one-page links (ringvo.me/#faq etc.) go to the new pages.
  var old = { "#how": "/how-it-works/", "#features": "/features/", "#uses": "/how-it-works/", "#trust": "/privacy/", "#pricing": "/pricing/", "#faq": "/faq/" };
  if (location.pathname === "/" && old[location.hash]) { location.replace(old[location.hash]); return; }
  var nav = d.getElementById("nav");
  var onScroll = function () { nav.classList.toggle("scrolled", window.scrollY > 6); };
  window.addEventListener("scroll", onScroll, { passive: true }); onScroll();

  var yr = d.getElementById("yr"); if (yr) yr.textContent = String(new Date().getFullYear());

  // Reveal on scroll, and count up the stat numbers once.
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var count = function (el) {
    var to = Number(el.dataset.count), pre = el.dataset.prefix || "", suf = el.dataset.suffix || "";
    if (reduce || !to) { el.textContent = pre + to + suf; return; }
    var t0 = performance.now();
    var step = function (t) { var k = Math.min(1, (t - t0) / 1100); el.textContent = pre + Math.round(to * (1 - Math.pow(1 - k, 3))) + suf; if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  };
  var els = d.querySelectorAll(".reveal");
  var show = function (e) { e.classList.add("in"); e.querySelectorAll("[data-count]").forEach(count); if (e.dataset && e.dataset.count) count(e); };
  if (reduce || !("IntersectionObserver" in window)) els.forEach(show);
  else {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { show(en.target); io.unobserve(en.target); } });
    }, { threshold: 0.1, rootMargin: "0px 0px -6% 0px" });
    els.forEach(function (e) { io.observe(e); });
  }

  // Big play button over the video; native controls take over once it starts.
  var v = d.getElementById("demo"), b = d.getElementById("play");
  if (v && b) {
    b.addEventListener("click", function () { b.hidden = true; v.play(); });
    v.addEventListener("play", function () { b.hidden = true; });
  }
})();

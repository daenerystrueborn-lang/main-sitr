/**
 * boot.js - the pre-paint decisions, in a file instead of an inline <script>.
 *
 * This runs as a classic (parser-blocking) script at the top of <head>, so it
 * still settles everything before the first paint - the same guarantee the
 * inline block gave. It is a separate file for one reason: the site ships a
 * Content-Security-Policy with no 'unsafe-inline' in script-src (see
 * vercel.json and SECURITY.md), and an inline <script> would need an exemption
 * that would also let an injected one run.
 *
 * Everything here is deliberately ES5 and dependency-free: it executes before
 * the module graph, before the stylesheets, and on devices that will never
 * download GSAP.
 */
  (function () {
    var d = document.documentElement
    d.classList.add('js')

    /* ── lite mode, decided before the first paint ──────────────────────
       Everything here has to be answered now, not from app.js: a class
       added after boot would paint the full design once, then drop it,
       and the drop is more jarring than never showing it.

       What "lite" turns off is in assets/css/redesign.css §15 and
       assets/js/fx.js: the backdrop blurs on the fixed chrome, the
       full-screen blended grain layer, the pointer-tracked cursor, the
       animated hero canvas, smooth-scroll interpolation, and all 160KB
       of GSAP + Lenis. Layout, colour, type and every route are
       identical - it is the same site without the GPU bill.

       The default is "am I on a phone or a weak machine", because that is
       who this site is for. Settings → This device overrides it either
       way, and the override wins. */
    function autoLite() {
      var mq = function (q) {
        try { return window.matchMedia(q).matches } catch (e) { return false }
      }
      var c = navigator.connection || {}
      return !!(
        mq('(max-width: 760px)') ||
        mq('(hover: none) and (pointer: coarse)') ||
        c.saveData === true ||
        /(^|-)2g$|(^|-)3g$/.test(c.effectiveType || '') ||
        (navigator.deviceMemory > 0 && navigator.deviceMemory <= 4) ||
        (navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= 4)
      )
    }

    var lite = autoLite()
    try {
      var saved = JSON.parse(localStorage.getItem('astral:prefs') || '{}')
      if (saved && typeof saved.perfLite === 'boolean') lite = saved.perfLite
    } catch (e) { /* private mode, or someone edited the value by hand */ }

    if (lite) d.classList.add('perf-lite')
    // Read by app.js for the switch state, so there is exactly one answer
    // to "are we in lite mode" on the page.
    window.__astralPerf = { lite: lite }

    /* GSAP + plugins, vendored (see NOTICE.md in assets/vendor — no CDN, so a
       blocked third-party request can't take the animations down). In lite
       mode none of it is fetched: those three files are most of this site's
       JavaScript, and a phone that never runs them should never pay for them.

       `async = false` is what keeps the insertion order — GSAP first, then
       the two plugins that register themselves onto it. A dynamically
       inserted script is otherwise async and could land in any order. */
    if (!lite) {
      var vendors = [
        'assets/vendor/gsap/gsap.min.js',
        'assets/vendor/gsap/ScrollTrigger.min.js',
        'assets/vendor/gsap/SplitText.min.js',
      ]
      for (var i = 0; i < vendors.length; i++) {
        var v = document.createElement('script')
        v.src = vendors[i]
        v.async = false
        document.head.appendChild(v)
      }

      /* Lenis is a dynamic import in fx.js (so lite mode never fetches it at
         all), which means the browser would not see the file until fx.js had
         already run and asked for it. This hint starts the download now, in
         parallel with the stylesheets, so the import resolves from cache. */
      var pre = document.createElement('link')
      pre.rel = 'modulepreload'
      pre.href = 'assets/vendor/lenis/lenis.mjs'
      document.head.appendChild(pre)
    }


    /* ── CSP: stylesheets that must not block the first paint ─────────────
       These are <link rel="preload" as="style"> in the markup, promoted to
       real stylesheets once the document is parsed. The promotion used to be
       an inline onload attribute; it lives here so script-src can stay free
       of 'unsafe-inline'. The download already started at parse time, so the
       stylesheet link resolves out of the preload cache rather than fetching
       a second time. */
    function promoteAsyncStyles() {
      var links = document.querySelectorAll('link[data-async-style]')
      for (var n = 0; n < links.length; n++) links[n].rel = 'stylesheet'
    }

    /* ── CSP: remote art that has to fail quietly ─────────────────────────
       Same reason as above: the group photos on the home page used to carry
       inline onload/onerror attributes. Art that loads hides the monogram
       behind it; art that fails takes the <img> with it, so the monogram is
       what is left - never a broken-image glyph, never a stray monogram under
       a picture that did load. */
    function wireArtProbes() {
      var imgs = document.querySelectorAll('img[data-art-probe]')
      for (var n = 0; n < imgs.length; n++) {
        (function (img) {
          function loaded() {
            if (img.parentNode) img.parentNode.dataset.art = ''
          }
          function failed() { img.remove() }
          // A cached or already-decoded image never fires 'load' after this
          // point, so ask it directly instead of waiting for an event.
          if (img.complete) return img.naturalWidth > 0 ? loaded() : failed()
          img.addEventListener('load', loaded, { once: true })
          img.addEventListener('error', failed, { once: true })
        })(imgs[n])
      }
    }

    function onReady(fn) {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', fn, { once: true })
      } else {
        fn()
      }
    }

    onReady(function () {
      promoteAsyncStyles()
      wireArtProbes()
    })
    setTimeout(function () {
      if (d.classList.contains('js-motion')) return
      d.classList.remove('js')
      d.dataset.motionFailed = '1'
    }, 3000)
  })()

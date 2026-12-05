  // ---- tutorial contents: highlight the section being read, keep it in view ----
  (function () {
    var page = document.getElementById('tutorial');
    var toc = page && page.querySelector('.toc');
    if (!toc) return;
    var links = Array.prototype.slice.call(toc.querySelectorAll('a[href^="#t-"]'));
    var heads = links.map(function (a) { return document.getElementById(a.getAttribute('href').slice(1)); });
    var pinned = null, pinnedY = null, ticking = false;

    function setActive(id) {
      links.forEach(function (a) {
        var on = a.getAttribute('href') === '#' + id;
        a.classList.toggle('active', on);
        if (on && toc.scrollHeight > toc.clientHeight) {
          if (a.offsetTop < toc.scrollTop) toc.scrollTop = a.offsetTop - 30;
          else if (a.offsetTop + a.offsetHeight > toc.scrollTop + toc.clientHeight) toc.scrollTop = a.offsetTop + a.offsetHeight - toc.clientHeight + 30;
        }
      });
    }
    function spy() {
      ticking = false;
      if (!page.classList.contains('active')) return;
      // right after a jump, keep the chosen section (short last sections cannot reach the top)
      if (pinned) {
        if (pinnedY === null) pinnedY = window.scrollY;
        if (Math.abs(window.scrollY - pinnedY) < 4) { setActive(pinned); return; }
        pinned = null;
      }
      var current = heads[0];
      heads.forEach(function (h) { if (h && h.getBoundingClientRect().top < 140) current = h; });
      var atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      if (atBottom) current = heads[heads.length - 1];
      setActive(current.id);
    }
    function schedule() { if (!ticking) { ticking = true; window.requestAnimationFrame(spy); } }
    function pinToHash() {
      var id = location.hash.slice(1);
      pinned = heads.some(function (h) { return h && h.id === id; }) ? id : null;
      pinnedY = null;
      setTimeout(spy, 0);
    }
    // clicking the link of the section already in the address bar does not fire hashchange: scroll anyway
    links.forEach(function (a) {
      a.addEventListener('click', function () {
        if (location.hash === a.getAttribute('href')) {
          var h = document.getElementById(a.getAttribute('href').slice(1));
          if (h) h.scrollIntoView();
          pinToHash();
        }
      });
    });
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    window.addEventListener('hashchange', pinToHash);
    pinToHash();
  })();

  // ---- statistics (stats.json is refreshed daily by .github/workflows/update-stats.yml) ----
  (function () {
    var fmt = function (n) { return Number(n || 0).toLocaleString('en-US'); };
    var esc = function (t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
    var pct = function (n, total) { return total ? (100 * n / total).toFixed(n / total < 0.1 ? 1 : 0) + '%' : ''; };
    function setStat(key, value) {
      document.querySelectorAll('[data-stat="' + key + '"]').forEach(function (el) { el.textContent = value; });
    }
    function fill(id, rows) { var tb = document.querySelector('#' + id + ' tbody'); if (tb && rows.length) tb.innerHTML = rows.join(''); }
    function barRows(items, total, label, withShare) {
      var max = Math.max.apply(null, items.map(function (x) { return x.count; }).concat([1]));
      return items.map(function (x) {
        return '<tr><td>' + esc(x[label]) + '</td><td class="num">' + fmt(x.count) + '</td>' +
          (withShare ? '<td class="num">' + pct(x.count, total) + '</td>' : '') +
          '<td class="bar"><i style="width:' + (100 * x.count / max).toFixed(1) + '%"></i></td></tr>';
      });
    }

    // Country names from the two-letter codes Cloudflare reports (older stats.json files have names).
    var regionNames = window.Intl && Intl.DisplayNames ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;
    function countryName(c) {
      if (c.name) return c.name;
      if (c.code === 'XX') return 'Unknown';
      if (c.code === 'T1') return 'Tor network';
      try { return (regionNames && regionNames.of(c.code)) || c.code; } catch (e) { return c.code; }
    }

    // World map: countries coloured by visitors (5 classes of a sequential blue on a log scale), countries too
    // small for the map as dots. images/world-map.json is made by scripts/make_world_map.py and loaded only when
    // the Statistics tab is opened.
    var BLUES = ['#b7d3f6', '#86b6ef', '#5598e7', '#2a78d6', '#184f95'];
    function niceBreaks(max) {
      // class limits 1 | … | max, at round numbers on a log scale
      var out = [], nice = [1, 2, 5];
      for (var i = 1; i < 5; i++) {
        var raw = Math.pow(Math.max(max, 2), i / 5), p = Math.pow(10, Math.floor(Math.log10(raw))), best = p;
        nice.forEach(function (n) { if (Math.abs(n * p - raw) < Math.abs(best - raw)) best = n * p; });
        if (best > 1 && (!out.length || best > out[out.length - 1])) out.push(best);
      }
      return out;                                     // a value v is in class k = number of limits <= v
    }
    function drawMap(v) {
      var box = document.getElementById('st-map');
      fetch('images/world-map.json').then(function (r) { return r.json(); }).then(function (geo) {
        var byCode = {}, max = 1, total = v.total || 0;
        v.countries.forEach(function (c) { if (c.code) { byCode[c.code] = c; max = Math.max(max, c.count); } });
        var br = niceBreaks(max);
        var cls = function (n) { var k = 0; br.forEach(function (b) { if (n >= b) k++; }); return Math.min(k, BLUES.length - 1); };
        var NS = 'http://www.w3.org/2000/svg';
        var svg = document.createElementNS(NS, 'svg');
        svg.setAttribute('viewBox', '0 0 ' + geo.w + ' ' + geo.h);
        svg.setAttribute('role', 'img');
        svg.setAttribute('aria-label', 'Map of visitors by country');
        // countries that cross the 180° meridian are drawn on both sides and clipped to the globe's outline
        var defs = document.createElementNS(NS, 'defs'), clip = document.createElementNS(NS, 'clipPath'), edge = document.createElementNS(NS, 'path');
        clip.setAttribute('id', 'geo-clip'); edge.setAttribute('d', geo.outline);
        clip.appendChild(edge); defs.appendChild(clip); svg.appendChild(defs);
        var land = document.createElementNS(NS, 'g'); land.setAttribute('clip-path', 'url(#geo-clip)'); svg.appendChild(land);
        var tip = document.createElement('div'); tip.className = 'geo-tip'; tip.hidden = true;
        function hover(el, code) {
          var c = byCode[code];
          el.addEventListener('mousemove', function (e) {
            var r = box.getBoundingClientRect();
            tip.innerHTML = '<b>' + esc(countryName(c)) + '</b>' + fmt(c.count) + ' visitors <span>(' + pct(c.count, total) +
              ')</span><br><span>' + fmt(c.requests) + ' requests</span>';
            tip.hidden = false;
            var x = e.clientX - r.left + 14, y = e.clientY - r.top + 14;
            if (x + tip.offsetWidth > r.width) x = e.clientX - r.left - tip.offsetWidth - 14;
            tip.style.left = x + 'px'; tip.style.top = y + 'px';
            el.classList.add('hot');
          });
          el.addEventListener('mouseleave', function () { tip.hidden = true; el.classList.remove('hot'); });
        }
        Object.keys(geo.shapes).forEach(function (code) {
          var p = document.createElementNS(NS, 'path');
          p.setAttribute('d', geo.shapes[code]);
          var c = byCode[code];
          if (c && c.count > 0) { p.style.fill = BLUES[cls(c.count)]; p.setAttribute('class', 'has'); hover(p, code); }
          land.appendChild(p);
        });
        // small countries with visitors: a dot with a white ring and a larger invisible hit area
        Object.keys(geo.dots).forEach(function (code) {
          var c = byCode[code];
          if (!c || c.count <= 0) return;
          var g = document.createElementNS(NS, 'g'); g.setAttribute('class', 'has');
          var d = document.createElementNS(NS, 'circle');
          d.setAttribute('cx', geo.dots[code][0]); d.setAttribute('cy', geo.dots[code][1]); d.setAttribute('r', 4.5);
          d.setAttribute('class', 'dot'); d.style.fill = BLUES[cls(c.count)];
          var h = document.createElementNS(NS, 'circle');
          h.setAttribute('cx', geo.dots[code][0]); h.setAttribute('cy', geo.dots[code][1]); h.setAttribute('r', 11);
          h.setAttribute('class', 'hit');
          g.appendChild(d); g.appendChild(h); svg.appendChild(g); hover(g, code);
        });
        var legend = document.createElement('div'); legend.className = 'geo-legend';
        var items = ['<span>Visitors</span>'], lo = 1;
        br.concat([Infinity]).forEach(function (b, i) {
          if (i >= BLUES.length || lo > max) return;
          var hi = Math.min(b - 1, max);
          items.push('<span><i style="background:' + BLUES[i] + '"></i>' + (hi > lo ? fmt(lo) + '&ndash;' + fmt(hi) : fmt(lo)) + '</span>');
          lo = b;
        });
        items.push('<span><i style="background:#e8e8e6"></i>none</span>');
        legend.innerHTML = items.join('');
        box.innerHTML = '';
        box.appendChild(svg); box.appendChild(legend); box.appendChild(tip);
      }).catch(function () { box.innerHTML = '<p class="muted">The map could not be loaded.</p>'; });
    }
    function whenShown(id, fn) {
      var done = false, el = document.getElementById(id);
      if (!el) return;                                  // another page
      function check() { if (!done && el.classList.contains('active')) { done = true; fn(); } }
      window.addEventListener('hashchange', function () { setTimeout(check, 0); });
      check();
    }

    // All visitor numbers (total, countries, months) come from stats.json, refreshed once a day.
    function showVisits(total) {
      setStat('visits', fmt(total));
      var fs = document.getElementById('footer-stats'); if (fs) fs.hidden = false;
    }

    fetch('stats.json', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }).then(function (s) {
      if (!s) return;
      var v = s.visits, d = s.downloads || {};
      // stats.json gives the downloads as shares by platform (percent) and the number of releases; the counts
      // are in the owner's statistics (/admin/stats). A file that still has counts is reduced to shares here.
      // releases without installer files (the source-code release of the RCV repository that Zenodo archives) are not downloads
      d.releases = (d.releases || []).filter(function (r) { return r.assets && r.assets.length; });
      setStat('updated', s.updated);
      if (d.total !== undefined && d.total !== null) setStat('downloads', fmt(d.total));
      setStat('releases', fmt(d.release_count !== undefined ? d.release_count : d.releases.length));
      if (v) {
        showVisits(v.total);
        if (v.requests !== null && v.requests !== undefined) setStat('requests', fmt(v.requests));
        if (v.country_count !== null && v.country_count !== undefined) setStat('countries', fmt(v.country_count));
        // the ten countries with the most visits (stats.json lists them in that order); the tile above counts all of them
        var known = v.countries.map(function (c) { return { name: countryName(c), count: c.count }; });
        fill('st-countries', barRows(known.slice(0, 10), v.total, 'name', true));
        if (v.since) setStat('since', ' since ' + new Date(v.since + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }));
        if (v.countries.length && v.countries[0].code) whenShown('statistics', function () { drawMap(v); });
        else if (document.getElementById('st-map')) document.getElementById('st-map').innerHTML = '<p class="muted">The map appears with the first Cloudflare numbers.</p>';
        var months = v.monthly.slice(-12).map(function (m) {
          var p = m.month.split('-');
          return { month: new Date(+p[0], +p[1] - 1, 1).toLocaleString('en-US', { month: 'short', year: 'numeric' }), count: m.count };
        });
        fill('st-monthly', barRows(months.reverse(), 0, 'month', false));
      }
      var src = d.shares || d.by_platform || {}, sum = 0;
      Object.keys(src).forEach(function (k) { sum += src[k]; });
      var platforms = Object.keys(src).map(function (k) { return { name: k, share: sum ? 100 * src[k] / sum : 0 }; })
        .sort(function (a, b) { return b.share - a.share; });
      var top = Math.max.apply(null, platforms.map(function (x) { return x.share; }).concat([1]));
      if (sum) fill('st-platforms', platforms.map(function (x) {
        return '<tr><td>' + esc(x.name) + '</td><td class="num">' + x.share.toFixed(x.share < 10 ? 1 : 0) + '%</td>' +
          '<td class="bar"><i style="width:' + (100 * x.share / top).toFixed(1) + '%"></i></td></tr>';
      }));
      fill('st-releases', d.releases.map(function (r) {
        return '<tr><td>' + esc(r.name) + '</td><td>' + esc(r.date) + '</td><td class="num">' + fmt(r.total) + '</td></tr>';
      }));
    }).catch(function () {});
  })();
  (function () {
    var form = document.getElementById('fb-form');
    if (!form) return;
    var msg = document.getElementById('fb-message'), count = document.getElementById('fb-count');
    var status = document.getElementById('fb-status'), button = document.getElementById('fb-submit');
    function say(text, cls) { status.textContent = text; status.className = cls || ''; }
    msg.addEventListener('input', function () { count.textContent = msg.value.length; });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var data = { message: msg.value.trim(), email: form.email.value.trim(), version: form.version.value.trim(),
                   website: form.website.value };
      if (data.message.length < 3) { say('Please write a comment or suggestion.', 'err'); msg.focus(); return; }
      if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
        say('The email address does not look right (it is optional; leave it empty).', 'err'); form.email.focus(); return;
      }
      button.disabled = true; say('Sending\u2026');
      fetch('/api/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
        .then(function (r) { return r.json().catch(function () { return { ok: false }; }); })
        .then(function (r) {
          if (r.ok) { form.reset(); count.textContent = '0'; say('Thank you! Your feedback has been sent.', 'ok'); }
          else say(r.error || 'Sending failed. Please try again later or send an email.', 'err');
        })
        .catch(function () { say('Sending failed (no connection). Please try again later.', 'err'); })
        .then(function () { button.disabled = false; });
    });
  })();

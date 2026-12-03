/* Kelani Flood Map: shared script for every page.
   Each page only has some of the elements below; the script fills in whichever ones it finds.
   All content comes from data/events.json and the GeoJSON files it names. */
(function () {
  'use strict';

  // ---------- Settings ----------
  // Event colours, assigned in date order (blue/orange first: easy to tell apart)
  var PALETTE = ['#0B5563', '#B07A3B', '#2D9A9C', '#8A6D00', '#7B3FA0', '#C2185B', '#3C7A3A', '#6D4C41', '#00897B', '#5E35B1', '#B0472A', '#1F3A93'];
  // Frequency colours, light (flooded once) to dark (flooded many times)
  var FREQ_COLORS = ['#C6DBEF', '#9ECAE1', '#6BAED6', '#3182BD', '#08519C'];
  // Study area: same rectangle as the Earth Engine scripts [south, west], [north, east]
  var STUDY_AREA = [[6.88, 79.84], [7.02, 80.16]];
  var GAUGES = [
    { name: 'Nagalagam Street gauge', lat: 6.9597, lng: 79.8768, note: 'Colombo. Minor flood at 5 ft, major flood at 7 ft.' },
    { name: 'Hanwella gauge (approximate position)', lat: 6.9015, lng: 80.0850, note: 'Minor flood at 8 m, major flood at 10 m.' }
  ];

  var state = { events: [], frequencyFile: null, selected: [], layers: {}, freqLayer: null, freqMax: 1, appUrl: '' };

  // ---------- Helpers ----------
  function $(sel) { return document.querySelector(sel); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function toDate(iso) { return new Date(iso + 'T00:00:00'); }
  function fmtDate(iso, withYear) {
    var opts = { day: 'numeric', month: 'short' };
    if (withYear) opts.year = 'numeric';
    return toDate(iso).toLocaleDateString('en-GB', opts);
  }
  function fmtRange(start, end) {
    if (!end || end === start) return fmtDate(start, true);
    return fmtDate(start, toDate(start).getFullYear() !== toDate(end).getFullYear()) + ' – ' + fmtDate(end, true);
  }
  function hasArea(ev) { return typeof ev.area_km2 === 'number' && isFinite(ev.area_km2); }
  function fmtArea(ev) { return hasArea(ev) ? ev.area_km2.toFixed(1) + ' km²' : 'not measured yet'; }
  function evPeriod(ev) { return ev.period || fmtRange(ev.start, ev.end); }
  function shortLabel(ev) { return toDate(ev.start).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }); }
  function isSelected(id) { return state.selected.indexOf(id) !== -1; }
  function findEvent(id) { return state.events.filter(function (e) { return e.id === id; })[0]; }
  function isMajor(ev) { return /major/i.test(ev.severity || '') && !/minor/i.test(ev.severity || ''); }
  function queryEvent() { var m = /[?&]event=([^&#]+)/.exec(location.search); return m ? decodeURIComponent(m[1]) : null; }

  // ---------- Navigation (all pages) ----------
  var navBtn = $('.nav-toggle');
  if (navBtn) {
    navBtn.addEventListener('click', function () {
      var open = $('#site-nav').classList.toggle('open');
      navBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }

  // ---------- Map page ----------
  // Two modes:
  //  - Earth Engine App mode: "gee_app_url" in events.json is set, and the app is shown in a frame.
  //  - GeoJSON mode: the site draws the exported flood files on its own Leaflet map.
  var map = null;

  function showAppMode(url, eventId) {
    $('#map-section').classList.add('app-mode');
    var src = url + (eventId ? '#event=' + encodeURIComponent(eventId) : '');
    $('.map-layout').innerHTML =
      '<div class="app-frame-wrap">' +
      '<iframe id="gee-app" src="' + esc(src) + '" title="Interactive flood map (Google Earth Engine App)" loading="lazy" allow="fullscreen"></iframe>' +
      '</div>' +
      '<p class="app-note">' +
      'Map not loading? <a href="' + esc(src) + '" target="_blank" rel="noopener">Open the flood map in a new tab</a>. ' +
      'It can take a few seconds to calculate each flood.</p>';
  }

  function startConnectivityTest() {
    var frame = $('#connectivity-test-app');
    if (!frame) return;
    var status = $('#connectivity-test-status');
    var link = $('#connectivity-test-open');
    if (!state.appUrl) {
      if (status) status.textContent = 'No Earth Engine App URL is configured in data/events.json.';
      return;
    }
    frame.src = state.appUrl;
    frame.hidden = false;
    if (link) {
      link.href = state.appUrl;
      link.hidden = false;
    }
    if (status) status.textContent = 'Choose event 3 (May 2010) in the app to check the current result.';
  }

  function initLeafletMap() {
    map = L.map('map', { scrollWheelZoom: false, zoomSnap: 0.5 });
    map.fitBounds(STUDY_AREA, { padding: [10, 10] });
    var streets = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);
    var satellite = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19,
      attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics'
    });
    L.control.layers({ 'Street map': streets, 'Satellite': satellite }, null, { position: 'topright' }).addTo(map);
    L.control.scale({ imperial: false }).addTo(map);
    // Zoom with the scroll wheel only after the user clicks the map, so the page still scrolls
    map.on('click', function () { map.scrollWheelZoom.enable(); });
    map.on('mouseout', function () { map.scrollWheelZoom.disable(); });
    L.rectangle(STUDY_AREA, { color: '#C08A3E', weight: 2, fill: false, dashArray: '6 6', interactive: false }).addTo(map);
    GAUGES.forEach(function (g) {
      L.circleMarker([g.lat, g.lng], { radius: 7, color: '#7A664A', weight: 2, fillColor: '#FFFFFF', fillOpacity: 1 })
        .addTo(map)
        .bindPopup('<strong>' + esc(g.name) + '</strong><br>' + esc(g.note));
    });
  }

  var cache = {};
  function loadJSON(url) {
    if (!cache[url]) {
      cache[url] = fetch(url).then(function (res) {
        if (!res.ok) throw new Error(res.status + ' ' + url);
        return res.json();
      });
      cache[url].catch(function () { delete cache[url]; });
    }
    return cache[url];
  }

  function eventLayer(ev) {
    if (state.layers[ev.id]) return Promise.resolve(state.layers[ev.id]);
    return loadJSON(ev.file).then(function (data) {
      var layer = L.geoJSON(data, {
        style: { color: ev.color, weight: 0.8, fillColor: ev.color, fillOpacity: 0.5 },
        onEachFeature: function (f, l) { l.bindTooltip(esc(ev.name), { sticky: true }); }
      });
      state.layers[ev.id] = layer;
      return layer;
    });
  }

  function freqStyle(count) {
    var steps = Math.min(state.freqMax, FREQ_COLORS.length);
    var i = state.freqMax <= 1 ? FREQ_COLORS.length - 1
      : Math.round((Math.min(count, state.freqMax) - 1) / (state.freqMax - 1) * (steps - 1)) + (FREQ_COLORS.length - steps);
    return FREQ_COLORS[Math.max(0, Math.min(FREQ_COLORS.length - 1, i))];
  }

  function frequencyLayer() {
    if (state.freqLayer) return Promise.resolve(state.freqLayer);
    return loadJSON(state.frequencyFile).then(function (data) {
      var max = 1;
      (data.features || []).forEach(function (f) {
        var c = Number(f.properties && f.properties.count) || 0;
        if (c > max) max = c;
      });
      state.freqMax = max;
      state.freqLayer = L.geoJSON(data, {
        style: function (f) {
          var c = Number(f.properties && f.properties.count) || 1;
          return { color: freqStyle(c), weight: 0.5, fillColor: freqStyle(c), fillOpacity: 0.75 };
        },
        onEachFeature: function (f, l) {
          var c = Number(f.properties && f.properties.count) || 1;
          l.bindTooltip('Flooded in ' + c + ' of ' + state.events.length + ' events', { sticky: true });
        }
      });
      return state.freqLayer;
    });
  }

  function setEvent(id, on) {
    var ev = findEvent(id);
    if (!ev || !map) return;
    if (on && !isSelected(id)) state.selected.push(id);
    if (!on) state.selected = state.selected.filter(function (x) { return x !== id; });
    if (!on) {
      if (state.layers[id]) map.removeLayer(state.layers[id]);
      refreshPanel();
      return;
    }
    refreshPanel();
    eventLayer(ev).then(function (layer) {
      ev.missing = false;
      if (isSelected(id)) layer.addTo(map);
      refreshPanel();
    }).catch(function () {
      ev.missing = true;
      refreshPanel();
    });
  }

  function refreshPanel() { renderList(); renderInfo(); renderLegend(); }

  function renderList() {
    $('#event-list').innerHTML = state.events.map(function (ev) {
      return '<li><label>' +
        '<input type="checkbox" data-id="' + esc(ev.id) + '"' + (isSelected(ev.id) ? ' checked' : '') + '>' +
        '<span class="swatch" style="background:' + ev.color + '"></span>' +
        '<span><span class="ev-name">' + esc(ev.name) + '</span><br>' +
        '<span class="ev-meta">' + esc(evPeriod(ev)) + ' · ' + esc(ev.severity) + '</span>' +
        (ev.missing ? '<br><span class="ev-missing">Flood map not added yet</span>' : '') +
        '</span></label></li>';
    }).join('');
  }

  function renderInfo() {
    var box = $('#event-info');
    var sel = state.selected.map(findEvent);
    if (!sel.length) {
      box.innerHTML = '<p class="hint">Tick an event above to see where the water went.</p>';
      return;
    }
    if (sel.length === 1) {
      var ev = sel[0];
      box.innerHTML = '<div class="info">' +
        '<h4>' + esc(ev.name) + '</h4>' +
        '<dl><dt>Dates</dt><dd>' + esc(evPeriod(ev)) + '</dd>' +
        '<dt>Severity</dt><dd>' + esc(ev.severity) + '</dd>' +
        '<dt>Flooded area</dt><dd>' + esc(fmtArea(ev)) + '</dd></dl>' +
        '<p>' + esc(ev.summary) + '</p>' +
        (ev.source ? '<p><a href="' + esc(ev.source) + '" target="_blank" rel="noopener">Source</a></p>' : '') +
        '</div>';
      return;
    }
    var rows = sel.slice().sort(function (a, b) { return a.start.localeCompare(b.start); }).map(function (e) {
      return '<tr><td><span class="swatch" style="display:inline-block;vertical-align:middle;margin-right:6px;background:' + e.color + '"></span>' +
        esc(shortLabel(e)) + '</td><td class="num">' + (hasArea(e) ? e.area_km2.toFixed(1) : '–') + '</td></tr>';
    }).join('');
    box.innerHTML = '<div class="info"><h4>Comparing ' + sel.length + ' events</h4>' +
      '<table><tr><th>Event</th><th class="num" style="text-align:right">Area (km²)</th></tr>' + rows + '</table></div>';
  }

  function renderLegend() {
    var html = '';
    var shown = state.selected.map(findEvent).filter(function (e) { return e && !e.missing; });
    var freqOn = $('#freq-toggle').checked && state.freqLayer && map && map.hasLayer(state.freqLayer);
    if (shown.length) {
      html += '<div class="ttl">Flooded area</div>' + shown.map(function (e) {
        return '<div class="item"><span class="swatch" style="background:' + e.color + '"></span>' + esc(e.name) + '</div>';
      }).join('');
    }
    if (freqOn) {
      html += '<div class="ttl" style="margin-top:6px">Times flooded</div>';
      for (var c = 1; c <= state.freqMax; c++) {
        if (state.freqMax > FREQ_COLORS.length && c > 1 && c < state.freqMax && c % 2 === 0) continue;
        html += '<div class="item"><span class="swatch" style="background:' + freqStyle(c) + '"></span>' + c + (c === 1 ? ' event' : ' events') + '</div>';
      }
    }
    html += '<div class="item"><span class="area-box"></span>Study area</div>' +
      '<div class="item"><span class="gauge-dot"></span>River gauge</div>';
    $('#legend').innerHTML = html;
  }

  function showStatus(html) {
    var el = $('#data-status');
    if (!el) return;
    el.innerHTML = html;
    el.hidden = false;
  }

  // ---------- Map page, image mode: preloaded flood maps with a slider ----------
  // Each event is a transparent PNG (blue = flooded) exported with gee/export_maps.js.
  // All images are loaded once and stacked on the map; the slider only changes
  // which one is visible, so switching is instant.
  var im = { overlays: [], index: 0, mode: 'event', ghost: false, timer: null, canvases: {}, folder: 'data/floods', loaded: 0, failed: [] };

  function mercY(lat) { var r = lat * Math.PI / 180; return Math.log(Math.tan(Math.PI / 4 + r / 2)); }

  // Reads the pixel under a map position from one of the PNGs (for clicks)
  function pixelAt(url, latlng) {
    return new Promise(function (resolve) {
      function read(c) {
        var s = STUDY_AREA[0][0], w = STUDY_AREA[0][1], n = STUDY_AREA[1][0], e = STUDY_AREA[1][1];
        var fx = (latlng.lng - w) / (e - w);
        var fy = (mercY(n) - mercY(latlng.lat)) / (mercY(n) - mercY(s));
        if (fx < 0 || fx >= 1 || fy < 0 || fy >= 1) return resolve(null);
        var d = c.getContext('2d').getImageData(Math.floor(fx * c.width), Math.floor(fy * c.height), 1, 1).data;
        resolve({ r: d[0], a: d[3] });
      }
      if (im.canvases[url]) return read(im.canvases[url]);
      var img = new Image();
      img.onload = function () {
        var c = document.createElement('canvas');
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        c.getContext('2d').drawImage(img, 0, 0);
        im.canvases[url] = c;
        read(c);
      };
      img.onerror = function () { resolve(null); };
      img.src = url;
    });
  }

  function showImageMode(cfg, wanted) {
    state.imageMode = true;
    im.folder = (cfg.maps_folder || 'data/floods').replace(/\/$/, '');
    var n = state.events.length;
    $('#map-section').classList.add('image-mode');
    $('.map-layout').innerHTML =
      '<div class="im-bar">' +
        '<div><div class="im-label" id="im-label"></div><div class="im-meta" id="im-meta"></div></div>' +
        '<div class="seg" role="group" aria-label="Map view">' +
          '<button type="button" data-mode="event" class="on" aria-pressed="true">Flood events</button>' +
          '<button type="button" data-mode="freq" aria-pressed="false">How often flooded</button>' +
        '</div>' +
      '</div>' +
      '<div class="map-wrap"><div id="map" role="region" aria-label="Flood map"></div>' +
        '<div id="legend" class="legend"></div>' +
        '<div id="im-loading" class="im-loading">Loading flood maps…</div></div>' +
      '<div class="im-controls" id="im-controls">' +
        '<button type="button" class="im-btn im-play" id="im-play" aria-label="Play through all floods">▶ Play</button>' +
        '<button type="button" class="im-btn" id="im-prev" aria-label="Earlier flood">◀</button>' +
        '<div class="im-slider-wrap"><input type="range" id="im-slider" min="0" max="' + (n - 1) + '" step="1" value="' + (n - 1) + '" aria-label="Flood event">' +
          '<div class="im-ticks" id="im-ticks"></div></div>' +
        '<button type="button" class="im-btn" id="im-next" aria-label="Later flood">▶</button>' +
      '</div>' +
      '<label class="toggle im-ghost"><input type="checkbox" id="im-ghost"><span>Also show earlier floods, faded, to see how the flooded area changes</span></label>' +
      '<p class="app-note">Flood layers are local PNGs (the basemap still uses online tiles). Masks are cleaned for display with a roughly 100 m closing radius and small isolated components removed. This does not add flood evidence; genuinely separate areas remain separate. May 2010 is unverified because its Earth Engine summary reports no clear observations.' +
        (state.appUrl ? ' <a href="' + esc(state.appUrl) + '" target="_blank" rel="noopener">Open the live Earth Engine App</a>.' : '') +
      '</p>';

    // Year labels under the slider
    $('#im-ticks').innerHTML = state.events.map(function (ev, i) {
      var left = n > 1 ? (i / (n - 1) * 100) : 50;
      return '<span style="left:' + left + '%">' + esc(shortLabel(ev)) + '</span>';
    }).join('');

    // Map with a quiet base map so the blue stands out
    map = L.map('map', { scrollWheelZoom: false, zoomSnap: 0.5, minZoom: 10, maxZoom: 17 });
    map.fitBounds(STUDY_AREA, { padding: [6, 6] });
    var light = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);
    var satellite = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19, attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics'
    });
    L.control.layers({ 'Light map': light, 'Satellite': satellite }, null, { position: 'topright' }).addTo(map);
    L.control.scale({ imperial: false }).addTo(map);
    map.on('click', function () { map.scrollWheelZoom.enable(); });
    map.on('mouseout', function () { map.scrollWheelZoom.disable(); });

    var bounds = L.latLngBounds(STUDY_AREA);
    var total = n + 2;
    function done(ok, name) {
      im.loaded++;
      if (!ok) im.failed.push(name);
      if (im.loaded >= total) {
        $('#im-loading').hidden = true;
        if (im.failed.length) {
          showStatus('These map images are missing from <code>' + esc(im.folder) + '</code>: ' +
            im.failed.map(function (f) { return '<code>' + esc(f) + '</code>'; }).join(', ') +
            '. Export them with <code>gee/export_maps.js</code> (see README.md).');
        }
      }
    }
    function overlay(file, z) {
      var o = L.imageOverlay(im.folder + '/' + file, bounds, { opacity: 0, interactive: false, className: 'flood-img', zIndex: z });
      o.on('load', function () { done(true, file); });
      o.on('error', function () { done(false, file); });
      o.addTo(map);
      return o;
    }

    im.freq = overlay('frequency.png', 1);
    im.overlays = state.events.map(function (ev, i) { return overlay(ev.id + '.png', 10 + i); });
    im.river = overlay('river.png', 100);
    im.river.setOpacity(1);
    L.rectangle(STUDY_AREA, { color: '#C08A3E', weight: 2, fill: false, dashArray: '6 6', interactive: false }).addTo(map);

    // Controls
    var slider = $('#im-slider');
    slider.addEventListener('input', function () { stopPlay(); setImageIndex(Number(slider.value)); });
    $('#im-prev').addEventListener('click', function () { stopPlay(); step(-1); });
    $('#im-next').addEventListener('click', function () { stopPlay(); step(1); });
    $('#im-play').addEventListener('click', function () { im.timer ? stopPlay() : startPlay(); });
    $('#im-ghost').addEventListener('change', function (e) { im.ghost = e.target.checked; updateImageView(); });
    Array.prototype.forEach.call(document.querySelectorAll('.seg button'), function (b) {
      b.addEventListener('click', function () { stopPlay(); setImageMode(b.getAttribute('data-mode')); });
    });

    // Click: how often did this spot flood?
    map.on('click', function (e) {
      if (!bounds.contains(e.latlng)) return;
      var ev = state.events[im.index];
      Promise.all([
        pixelAt(im.folder + '/frequency_values.png', e.latlng),
        pixelAt(im.folder + '/' + ev.id + '.png', e.latlng)
      ]).then(function (r) {
        var lines = [];
        if (r[0]) lines.push('Flooded in <b>' + r[0].r + ' of ' + n + '</b> mapped events');
        if (im.mode === 'event' && r[1]) lines.push(esc(ev.name) + ': <b>' + (r[1].a > 0 ? 'flooded' : 'not flooded') + '</b>');
        if (!lines.length) lines.push('No flood data for this spot yet.');
        L.popup().setLatLng(e.latlng).setContent(lines.join('<br>')).openOn(map);
      });
    });

    // Open on the event named in the link (from "Show on map"), or on the latest flood
    var start = n - 1;
    if (wanted) {
      var w = state.events.map(function (e) { return e.id; }).indexOf(wanted);
      if (w >= 0) start = w;
    }
    setImageIndex(start);
  }

  function startComparePage(cfg) {
    if (!window.L) {
      showStatus('The map library did not load, so the side-by-side comparisons cannot be displayed.');
      return;
    }
    var publishedFolder = (cfg.source_maps_folder || 'data/floods').replace(/\/$/, '');
    var localFolder = (cfg.maps_folder || 'data/floods-connected').replace(/\/$/, '');
    var bounds = L.latLngBounds(STUDY_AREA);
    var events = state.events.slice().reverse();
    $('#compare-count').textContent = 'Showing ' + events.length + ' mapped flood events.';
    $('#compare-grid').innerHTML = events.map(function (ev) {
      var eventId = esc(ev.id);
      var eventName = esc(ev.name);
      var period = esc(evPeriod(ev));
      var provisionalNote = ev.id === '2010-05'
        ? '<p class="compare-provisional">Provisional: the Earth Engine summary reports no clear observations.</p>'
        : '';
      return '<article class="compare-event" data-event-id="' + eventId + '">' +
        '<header class="compare-event-head">' +
          '<div><h2>' + eventName + '</h2><p>' + period + '</p></div>' +
          '<span class="badge' + (isMajor(ev) ? ' major' : '') + '">' + esc(ev.severity) + '</span>' +
        '</header>' +
        '<div class="compare-pair">' +
          '<section class="compare-panel"><h3>Published website · original mask</h3>' +
            '<div class="compare-map" id="compare-published-' + eventId + '" role="img" aria-label="Published website map for ' + eventName + '"></div></section>' +
          '<section class="compare-panel"><h3>Your local website · cleaned mask</h3>' +
            '<div class="compare-map" id="compare-local-' + eventId + '" role="img" aria-label="Locally cleaned map for ' + eventName + '"></div></section>' +
        '</div>' +
        '<div class="compare-links">' +
          '<a href="https://savithik.github.io/kelani-flood-map/map.html?event=' + encodeURIComponent(ev.id) + '" target="_blank" rel="noopener">Open published map →</a>' +
          '<a href="map.html?event=' + encodeURIComponent(ev.id) + '">Open local map →</a>' +
        '</div>' + provisionalNote +
      '</article>';
    }).join('');

    function comparisonMap(elementId, floodImage, eventName) {
      var comparison = L.map(elementId, {
        scrollWheelZoom: false,
        dragging: false,
        doubleClickZoom: false,
        touchZoom: false,
        boxZoom: false,
        keyboard: false,
        zoomControl: false,
        attributionControl: false
      });
      comparison.fitBounds(bounds, { padding: [6, 6] });
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(comparison);
      L.imageOverlay(floodImage, bounds, { opacity: 0.9, interactive: false })
        .on('error', function () { showStatus('Could not load the flood image for ' + esc(eventName) + ': ' + esc(floodImage)); })
        .addTo(comparison);
      L.imageOverlay(localFolder + '/river.png', bounds, { opacity: 1, interactive: false }).addTo(comparison);
    }

    function initializeEventMaps(card) {
      if (card.getAttribute('data-maps-ready') === 'true') return;
      card.setAttribute('data-maps-ready', 'true');
      var ev = findEvent(card.getAttribute('data-event-id'));
      if (!ev) return;
      var file = encodeURIComponent(ev.id) + '.png';
      comparisonMap('compare-published-' + ev.id, publishedFolder + '/' + file, ev.name);
      comparisonMap('compare-local-' + ev.id, localFolder + '/' + file, ev.name);
    }

    var cards = document.querySelectorAll('.compare-event');
    if ('IntersectionObserver' in window) {
      var observer = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          initializeEventMaps(entry.target);
          observer.unobserve(entry.target);
        });
      }, { rootMargin: '300px 0px' });
      Array.prototype.forEach.call(cards, function (card) { observer.observe(card); });
    } else {
      Array.prototype.forEach.call(cards, initializeEventMaps);
    }
  }

  function step(d) {
    var n = state.events.length;
    setImageIndex((im.index + d + n) % n);
  }
  function startPlay() {
    if (im.mode !== 'event') setImageMode('event');
    if (im.index === state.events.length - 1) setImageIndex(0);
    im.timer = setInterval(function () {
      if (im.index >= state.events.length - 1) { stopPlay(); return; }
      step(1);
    }, 1400);
    $('#im-play').textContent = '❚❚ Pause';
  }
  function stopPlay() {
    if (im.timer) clearInterval(im.timer);
    im.timer = null;
    var b = $('#im-play');
    if (b) b.textContent = '▶ Play';
  }
  function setImageIndex(i) {
    im.index = i;
    $('#im-slider').value = i;
    updateImageView();
  }
  function setImageMode(mode) {
    im.mode = mode;
    Array.prototype.forEach.call(document.querySelectorAll('.seg button'), function (b) {
      var on = b.getAttribute('data-mode') === mode;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    $('#im-controls').classList.toggle('disabled', mode !== 'event');
    updateImageView();
  }

  function updateImageView() {
    if (!state.imageMode || !im.overlays.length) return;
    var ev = state.events[im.index];
    var eventMode = im.mode === 'event';
    im.overlays.forEach(function (o, i) {
      var op = 0;
      if (eventMode && i === im.index) op = 0.9;
      else if (eventMode && im.ghost && i < im.index) op = 0.22;
      o.setOpacity(op);
    });
    im.freq.setOpacity(eventMode ? 0 : 0.85);

    if (eventMode) {
      $('#im-label').textContent = ev.name;
      $('#im-meta').innerHTML = '<span class="badge' + (isMajor(ev) ? ' major' : '') + '">' + esc(ev.severity) + '</span> ' +
        esc(evPeriod(ev)) + (hasArea(ev) ? ' · <b>' + ev.area_km2.toFixed(1) + ' km²</b> flooded' : '');
    } else {
      $('#im-label').textContent = 'How often each place flooded';
      $('#im-meta').textContent = 'Across all ' + state.events.length + ' mapped floods. Darker means flooded more often.';
    }
    renderImageLegend();
  }

  // Colours match the images made by gee/export_maps.js
  function renderImageLegend() {
    var html;
    if (im.mode === 'event') {
      html = '<div class="item"><span class="swatch" style="background:#0A6CFF"></span>Flooded in this event</div>' +
        (im.ghost ? '<div class="item"><span class="swatch" style="background:#0A6CFF;opacity:.3"></span>Flooded in earlier events</div>' : '');
    } else {
      html = '<div class="ttl">Times flooded</div>' +
        '<div class="item"><span class="swatch" style="background:#FFF3B0"></span>1 event</div>' +
        '<div class="item"><span class="swatch" style="background:#FDB863"></span>2 events</div>' +
        '<div class="item"><span class="swatch" style="background:#E66101"></span>3–4 events</div>' +
        '<div class="item"><span class="swatch" style="background:#8C2D04"></span>5 or more events</div>';
    }
    html += '<div class="item"><span class="swatch" style="background:#0E2433"></span>River and lakes</div>' +
      '<div class="item"><span class="area-box"></span>Study area</div>';
    $('#legend').innerHTML = html;
  }

  function startMapPage(cfg) {
    var wanted = queryEvent();
    if ((cfg.map_mode || 'images') === 'images') { showImageMode(cfg, wanted); return; }
    if (state.appUrl) { showAppMode(state.appUrl, wanted); return; }
    initLeafletMap();
    $('#event-list').addEventListener('change', function (e) {
      var id = e.target.getAttribute('data-id');
      if (id) setEvent(id, e.target.checked);
    });
    $('#clear-btn').addEventListener('click', function () {
      state.selected.slice().forEach(function (id) { setEvent(id, false); });
    });
    $('#all-btn').addEventListener('click', function () {
      state.events.forEach(function (ev) { setEvent(ev.id, true); });
    });
    $('#freq-toggle').addEventListener('change', function (e) {
      if (!e.target.checked) {
        if (state.freqLayer) map.removeLayer(state.freqLayer);
        renderLegend();
        return;
      }
      frequencyLayer().then(function (layer) {
        if ($('#freq-toggle').checked) { layer.addTo(map); layer.bringToBack(); }
        renderLegend();
      }).catch(function () {
        e.target.checked = false;
        showStatus('The flood frequency map has not been added yet. Export it from Earth Engine and save it as <code>' + esc(state.frequencyFile) + '</code>.');
      });
    });
    refreshPanel();
    var first = (wanted && findEvent(wanted)) || state.events[state.events.length - 1];
    if (first) setEvent(first.id, true);
  }

  // ---------- Home page ----------
  function renderStats() {
    var evs = state.events;
    if (!evs.length) return;
    var first = toDate(evs[0].start).getFullYear();
    var last = toDate(evs[evs.length - 1].start).getFullYear();
    var majors = evs.filter(isMajor).length;
    var measured = evs.filter(hasArea);
    var html = stat(evs.length, 'flood events mapped') + stat(first + '–' + last, 'years covered') + stat(majors, 'major floods');
    if (measured.length) {
      var top = measured.slice().sort(function (a, b) { return b.area_km2 - a.area_km2; })[0];
      html += stat(top.area_km2.toFixed(1) + ' km²', 'largest flood: ' + shortLabel(top));
    } else {
      html += stat('2', 'river gauges: Hanwella and Nagalagam Street');
    }
    $('#stats').innerHTML = html;
    function stat(n, l) { return '<div class="stat"><div class="num">' + esc(n) + '</div><div class="lbl">' + esc(l) + '</div></div>'; }
  }

  // ---------- Events page ----------
  function renderTimeline(filter) {
    var list = state.events.filter(function (ev) {
      if (filter === 'major') return isMajor(ev);
      if (filter === 'minor') return !isMajor(ev);
      return true;
    }).slice().reverse();  // newest first
    $('#timeline').innerHTML = list.map(function (ev) {
      return '<li class="t-item" style="--c:' + ev.color + '">' +
        '<div class="t-year">' + toDate(ev.start).getFullYear() + '</div>' +
        '<article class="card">' +
        '<div class="top"><h3>' + esc(ev.name) + '</h3>' +
        '<span class="badge' + (isMajor(ev) ? ' major' : '') + '">' + esc(ev.severity) + '</span></div>' +
        '<span class="date">' + esc(evPeriod(ev)) + (hasArea(ev) ? ' · ' + esc(fmtArea(ev)) + ' flooded' : '') + '</span>' +
        '<p>' + esc(ev.summary) + '</p>' +
        '<div class="actions"><a href="map.html?event=' + encodeURIComponent(ev.id) + '">Show on map →</a>' +
        (ev.source ? '<a href="' + esc(ev.source) + '" target="_blank" rel="noopener">Source ↗</a>' : '') +
        '</div></article></li>';
    }).join('') || '<li class="hint">No events match this filter.</li>';
  }

  function startEventsPage() {
    renderTimeline('all');
    var chips = document.querySelectorAll('.chip');
    Array.prototype.forEach.call(chips, function (chip) {
      chip.addEventListener('click', function () {
        Array.prototype.forEach.call(chips, function (c) { c.setAttribute('aria-pressed', c === chip ? 'true' : 'false'); });
        renderTimeline(chip.getAttribute('data-filter'));
      });
    });
  }

  // ---------- Results from the Earth Engine analysis (CSV files) ----------
  // Parses a CSV exported by Earth Engine into a list of objects
  function parseCSV(text) {
    var rows = [], row = [], field = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) {
        if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
        else if (ch === '"') q = false;
        else field += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') { row.push(field); field = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(field); field = '';
        if (row.length > 1 || row[0] !== '') rows.push(row);
        row = [];
      } else field += ch;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    var head = rows.shift() || [];
    return rows.map(function (r) {
      var o = {};
      head.forEach(function (h, j) {
        var v = r[j] === undefined ? '' : r[j];
        o[h.trim()] = (v !== '' && !isNaN(Number(v))) ? Number(v) : v;
      });
      return o;
    });
  }
  function loadCSV(url) {
    return fetch(url, { cache: 'no-store' }).then(function (res) {
      if (!res.ok) throw new Error(res.status + ' ' + url);
      return res.text();
    }).then(parseCSV).catch(function () { return null; });
  }
  function num(v, digits) {
    if (typeof v !== 'number' || !isFinite(v)) return '–';
    return v.toLocaleString('en-GB', { minimumFractionDigits: digits || 0, maximumFractionDigits: digits || 0 });
  }
  function roundPeople(v) {
    if (typeof v !== 'number' || !isFinite(v)) return '–';
    if (v < 100) return num(v);
    var p = v < 10000 ? 100 : 1000;
    return 'about ' + num(Math.round(v / p) * p);
  }
  function niceCeil(v) {
    if (v <= 0) return 1;
    var p = Math.pow(10, Math.floor(Math.log10(v)));
    var n = v / p;
    var step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
    return step * p;
  }

  // ---------- Trends page ----------
  var GREEN_MAJOR = '#0B5563', GREEN_MINOR = '#66C0B4', CLAY = '#B07A3B';
  var LOW_VIEW = 70;   // % of study area seen clearly; below this, mark the event

  function renderChart() {
    var box = $('#chart');
    var data = state.events.filter(hasArea);
    if (!data.length) {
      box.innerHTML = '<p class="empty">The chart appears once <code>flood_areas_km2.csv</code> from the Earth Engine analysis is in the <code>data</code> folder.</p>';
      return;
    }
    var W = 960, H = 400, m = { t: 34, r: 16, b: 76, l: 56 };
    var plotH = H - m.t - m.b, plotW = W - m.l - m.r;
    var top = niceCeil(Math.max.apply(null, data.map(function (d) { return d.area_km2; })));
    var bw = plotW / data.length;
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Bar chart of flooded area in square kilometres for each event">';
    for (var i = 0; i <= 4; i++) {
      var y = m.t + plotH * (1 - i / 4);
      var v = top * i / 4;
      svg += '<line class="grid" x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + y + '" y2="' + y + '"/>' +
        '<text class="axis" x="' + (m.l - 8) + '" y="' + (y + 4) + '" text-anchor="end">' + (v % 1 ? v.toFixed(1) : v) + '</text>';
    }
    svg += '<text class="axis" x="' + m.l + '" y="16">Flooded area (km²)</text>';
    data.forEach(function (d, j) {
      var h = plotH * d.area_km2 / top;
      var x = m.l + j * bw + bw * 0.18;
      var cx = m.l + j * bw + bw / 2;
      var y = m.t + plotH - h;
      var low = typeof d.clear_view_pct === 'number' && d.clear_view_pct < LOW_VIEW;
      svg += '<rect x="' + x + '" y="' + y + '" width="' + (bw * 0.64) + '" height="' + Math.max(h, 1) + '" rx="4" fill="' + (isMajor(d) ? GREEN_MAJOR : GREEN_MINOR) + '">' +
        '<title>' + esc(d.name) + ': ' + d.area_km2.toFixed(1) + ' km²</title></rect>' +
        '<text class="val" x="' + cx + '" y="' + (y - 7) + '" text-anchor="middle">' + d.area_km2.toFixed(1) + (low ? '*' : '') + '</text>' +
        '<text class="axis" x="' + cx + '" y="' + (H - m.b + 22) + '" text-anchor="middle">' + esc(shortLabel(d)) + '</text>';
    });
    svg += '</svg>';
    var anyLow = data.some(function (d) { return typeof d.clear_view_pct === 'number' && d.clear_view_pct < LOW_VIEW; });
    box.innerHTML = svg +
      '<div class="chart-key"><span><i style="background:' + GREEN_MAJOR + '"></i>Major flood</span>' +
      '<span><i style="background:' + GREEN_MINOR + '"></i>Minor flood</span>' +
      (anyLow ? '<span>* Clouds or gaps hid more than ' + (100 - LOW_VIEW) + '% of the study area, so the real flood was probably larger.</span>' : '') +
      '</div>';
  }

  function renderExposure() {
    var box = $('#exposure');
    var data = state.events.filter(hasArea);
    if (!data.length) { box.innerHTML = ''; return; }
    var hasExtra = data.some(function (d) { return typeof d.builtup_km2 === 'number'; });
    var rows = data.map(function (d) {
      return '<tr><td>' + esc(d.name) + '</td><td>' + esc(d.severity) + '</td>' +
        '<td class="num">' + num(d.area_km2, 1) + '</td>' +
        (hasExtra ? '<td class="num">' + num(d.builtup_km2, 1) + '</td>' +
          '<td class="num">' + num(d.cropland_km2, 1) + '</td>' +
          '<td class="num">' + roundPeople(d.people) + '</td>' +
          '<td class="num">' + num(d.clear_view_pct) + '%</td>' : '') +
        '</tr>';
    }).join('');
    box.innerHTML = '<h3 class="sub-h">Flood impact by event</h3>' +
      '<div class="table-wrap"><table class="data-table"><thead><tr><th>Event</th><th>Severity</th><th class="num">Flooded area (km²)</th>' +
      (hasExtra ? '<th class="num">Built-up land (km²)</th><th class="num">Farmland (km²)</th><th class="num">People on flooded land</th><th class="num">Clear satellite view</th>' : '') +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
      (hasExtra ? '<p class="note">People are estimated from WorldPop 2020 population data; land use from ESA WorldCover 2021. “Clear satellite view” is the share of the study area the satellite could see during the flood.</p>' : '');
  }

  // ---------- Analysis page ----------
  function renderAnalysis(summary, hotspots) {
    var box = $('#analysis-body');
    if (!summary && !hotspots) {
      box.innerHTML = '<p class="empty">This page fills in once <code>flood_frequency_summary.csv</code> and <code>flood_hotspots.csv</code> from the Earth Engine analysis are in the <code>data</code> folder.</p>';
      return;
    }
    var s = {};
    (summary || []).forEach(function (r) { s[r.metric] = r.value; });
    var freqN = s.frequent_threshold || 3;
    var html = '';

    if (summary) {
      html += '<div class="kpis">' +
        kpi(num(s.flooded_any_km2, 1) + ' km²', 'of land flooded at least once in ' + num(s.events_mapped) + ' events') +
        kpi(num(s.flooded_frequent_km2, 1) + ' km²', 'flooded in ' + freqN + ' or more events: the most flood-prone land') +
        kpi(num(s.frequent_builtup_km2, 1) + ' km²', 'of built-up land flooded ' + freqN + ' or more times') +
        kpi(roundPeople(s.people_frequent), 'people live on land flooded ' + freqN + ' or more times') +
        '</div>';
    }

    var findings = [];
    var measured = state.events.filter(hasArea);
    if (measured.length) {
      var biggest = measured.slice().sort(function (a, b) { return b.area_km2 - a.area_km2; })[0];
      findings.push('<b>' + esc(biggest.name) + '</b> flooded the most land: ' + num(biggest.area_km2, 1) + ' km²' +
        (typeof biggest.builtup_km2 === 'number' ? ', including ' + num(biggest.builtup_km2, 1) + ' km² of built-up land' : '') + '.');
      var majors = measured.filter(isMajor), minors = measured.filter(function (e) { return !isMajor(e); });
      if (majors.length && minors.length) {
        var avg = function (l) { return l.reduce(function (t, e) { return t + e.area_km2; }, 0) / l.length; };
        findings.push('Major floods covered on average ' + num(avg(majors), 1) + ' km², against ' + num(avg(minors), 1) + ' km² for minor floods.');
      }
    }
    if (summary && s.study_area_km2) {
      findings.push(num(s.flooded_any_km2 / s.study_area_km2 * 100) + '% of the study area flooded at least once, but only ' +
        num(s.flooded_frequent_km2 / s.study_area_km2 * 100, 1) + '% flooded ' + freqN + ' or more times: repeated flooding is concentrated in a few places.');
    }
    if (hotspots && hotspots.length) {
      var h = hotspots[0];
      findings.push('The most flood-prone area is <b>' + esc(h.name) + '</b>, where ' + num(h.flooded_frequent_pct) + '% of the land flooded ' + freqN + ' or more times.');
    }
    if (findings.length) html += '<h3 class="sub-h">What the data shows</h3><ul class="findings">' + findings.map(function (f) { return '<li>' + f + '</li>'; }).join('') + '</ul>';

    if (hotspots && hotspots.length) {
      var top = hotspots.slice(0, 10);
      var isGrid = top.some(function (r) { return typeof r.lat === 'number'; });
      html += '<h3 class="sub-h">Areas that flood most often</h3>' +
        '<p class="small-sub">' + (isGrid ? 'The study area is divided into 1 km squares. ' : '') +
        'Ranked by the share of land that flooded in ' + freqN + ' or more of the mapped events.</p>' +
        hotspotChart(top) +
        '<div class="table-wrap"><table class="data-table"><thead><tr><th>#</th><th>Area</th>' +
        '<th class="num">Flooded ' + freqN + '+ times</th><th class="num">Flooded at least once</th>' +
        '<th class="num">Average events per spot</th><th class="num">People on land flooded ' + freqN + '+ times</th></tr></thead><tbody>' +
        top.map(function (r, i) {
          var name = esc(r.name);
          if (typeof r.lat === 'number') {
            name = '<a href="https://www.google.com/maps?q=' + r.lat.toFixed(4) + ',' + r.lon.toFixed(4) + '" target="_blank" rel="noopener">' + name + '</a>';
          }
          return '<tr><td>' + (i + 1) + '</td><td>' + name + '</td>' +
            '<td class="num">' + num(r.flooded_frequent_pct) + '% (' + num(r.flooded_frequent_km2, 2) + ' km²)</td>' +
            '<td class="num">' + num(r.flooded_any_pct) + '%</td>' +
            '<td class="num">' + num(r.mean_events, 1) + '</td>' +
            '<td class="num">' + roundPeople(r.people_frequent) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }

    html += '<p class="note">“Most likely to flood” here means flooded most often in the events we mapped. It is a pattern from past floods, not an official flood risk map: new drainage works, filling of wetlands or a bigger storm can change where water goes.</p>';
    box.innerHTML = html;

    function kpi(n, l) { return '<div class="kpi"><div class="num">' + esc(n) + '</div><div class="lbl">' + esc(l) + '</div></div>'; }
  }

  function hotspotChart(rows) {
    var W = 960, rowH = 34, m = { t: 8, r: 70, b: 8, l: 380 };
    var H = m.t + m.b + rows.length * rowH;
    var max = niceCeil(Math.max.apply(null, rows.map(function (r) { return r.flooded_frequent_pct || 0; })) || 1);
    var plotW = W - m.l - m.r;
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Top areas by share of land flooded repeatedly">';
    rows.forEach(function (r, i) {
      var y = m.t + i * rowH;
      var w = plotW * (r.flooded_frequent_pct || 0) / max;
      var label = String(r.name || '');
      if (label.length > 48) label = label.slice(0, 47) + '…';
      svg += '<text class="axis" x="' + (m.l - 10) + '" y="' + (y + rowH / 2 + 4) + '" text-anchor="end">' + (i + 1) + '. ' + esc(label) + '</text>' +
        '<rect x="' + m.l + '" y="' + (y + 6) + '" width="' + Math.max(w, 1) + '" height="' + (rowH - 12) + '" rx="4" fill="' + CLAY + '"></rect>' +
        '<text class="val" x="' + (m.l + w + 8) + '" y="' + (y + rowH / 2 + 4) + '">' + num(r.flooded_frequent_pct) + '%</text>';
    });
    return '<div class="chart">' + svg + '</svg></div>';
  }

  // Loads the CSV results, merges per-event numbers into the events, and redraws
  function loadResults() {
    return Promise.all([
      loadCSV('data/flood_areas_km2.csv'),
      $('#analysis-body') ? loadCSV('data/flood_frequency_summary.csv') : null,
      $('#analysis-body') ? loadCSV('data/flood_hotspots.csv') : null
    ]).then(function (r) {
      var areas = r[0], summary = r[1], hotspots = r[2];
      if (areas) {
        areas.forEach(function (row) {
          var ev = findEvent(String(row.id));
          if (!ev) return;
          ['area_km2', 'builtup_km2', 'cropland_km2', 'people', 'clear_view_pct'].forEach(function (k) {
            if (typeof row[k] === 'number') ev[k] = row[k];
          });
        });
      }
      if (hotspots) hotspots.sort(function (a, b) { return (b.flooded_frequent_pct || 0) - (a.flooded_frequent_pct || 0); });
      return { summary: summary, hotspots: hotspots };
    });
  }

  // ---------- Start ----------
  var needsData = $('#stats') || $('#map') || $('#compare-grid') || $('#timeline') || $('#chart') || $('#analysis-body') || $('#connectivity-test-app');
  if (!needsData) return;

  loadJSON('data/events.json').then(function (cfg) {
    state.frequencyFile = cfg.frequency_file || 'data/floods/frequency.geojson';
    state.appUrl = (cfg.gee_app_url || '').trim();
    state.events = (cfg.events || []).slice()
      .sort(function (a, b) { return a.start.localeCompare(b.start); })
      .map(function (ev, i) { ev.color = ev.color || PALETTE[i % PALETTE.length]; return ev; });
    if ($('#connectivity-test-app')) {
      startConnectivityTest();
      return;
    }
    if ($('#compare-grid')) {
      startComparePage(cfg);
      return;
    }
    if ($('#map')) startMapPage(cfg);
    return loadResults().then(function (res) {
      if ($('#stats')) renderStats();
      if ($('#timeline')) startEventsPage();
      if ($('#chart')) renderChart();
      if ($('#exposure')) renderExposure();
      if ($('#analysis-body')) renderAnalysis(res.summary, res.hotspots);
      if (state.imageMode) updateImageView();
      else if (map && $('#event-list')) refreshPanel();
    });
  }).catch(function () {
    var msg = 'Could not load <code>data/events.json</code>. If you opened the page by double-clicking it, run the site through a local web server instead (see README.md).';
    if ($('#map') && window.L && !map && $('#event-list')) { initLeafletMap(); }
    if ($('#data-status')) { showStatus(msg); return; }
    var target = $('#timeline') || $('#chart') || $('#analysis-body') || $('#stats');
    if (target) target.innerHTML = '<p class="data-status">' + msg + '</p>';
  });
})();

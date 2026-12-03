// =====================================================================
// Kelani River Flood Map: Earth Engine App (version 2)
// =====================================================================
// What it does:
//   - A slider steps through the flood events, oldest to newest.
//   - Flooded land is drawn in solid blue on a light base map.
//   - Shows the flooded area (km²) of the selected event.
//   - "How often flooded" mode colours each place by how many events flooded it.
//   - Click anywhere on the map to see how many events flooded that spot.
//   - A button draws a chart of flooded area for all events.
//
// To publish: Apps (above the code) -> NEW APP (or edit your existing app,
// e.g. test5) -> source: current contents of editor -> PUBLISH.
//
// IMPORTANT: check the EVENTS dates below against the dates your team used.
// The same EVENTS list and flood method are in flood_analysis.js; keep them identical.
// =====================================================================

// ---------- 1. Study area and events ----------
var aoi = ee.Geometry.Rectangle([79.84, 6.88, 80.16, 7.02]);  // lower Kelani: Hanwella to the sea

// sensor: 'landsat' for floods before 2014 (no radar yet), 'radar' (Sentinel-1) from 2014 onwards
// before: a dry period with normal water levels; during: the days around the flood
var EVENTS = [
  {id: '2008-04', label: 'April 2008',            severity: 'Minor', sensor: 'landsat', before: ['2008-01-01', '2008-03-31'], during: ['2008-04-15', '2008-05-15']},
  {id: '2008-05', label: 'May–June 2008',         severity: 'Minor', sensor: 'landsat', before: ['2008-01-01', '2008-03-31'], during: ['2008-05-25', '2008-06-20']},
  {id: '2010-05', label: 'May 2010',              severity: 'Minor', sensor: 'landsat', before: ['2010-01-01', '2010-03-31'], during: ['2010-05-14', '2010-06-05']},
  {id: '2010-11', label: 'November 2010',         severity: 'Minor', sensor: 'landsat', before: ['2010-01-01', '2010-03-31'], during: ['2010-11-01', '2010-11-30']},
  {id: '2016-05', label: 'May 2016',              severity: 'Major', sensor: 'radar',   before: ['2016-02-01', '2016-03-31'], during: ['2016-05-15', '2016-05-31']},
  {id: '2017-05', label: 'May 2017',              severity: 'Major', sensor: 'radar',   before: ['2017-02-01', '2017-03-31'], during: ['2017-05-19', '2017-06-05']},
  {id: '2018-05', label: 'May–June 2018',         severity: 'Minor', sensor: 'radar',   before: ['2018-02-01', '2018-03-31'], during: ['2018-05-19', '2018-06-10']},
  {id: '2023-10', label: 'October–November 2023', severity: 'Minor', sensor: 'radar',   before: ['2023-02-01', '2023-03-31'], during: ['2023-10-01', '2023-11-30']},
  {id: '2024-05', label: 'May 2024',              severity: 'Minor', sensor: 'radar',   before: ['2024-02-01', '2024-03-31'], during: ['2024-05-15', '2024-06-10']},
  {id: '2025-11', label: 'November–December 2025', severity: 'Major', sensor: 'radar',  before: ['2025-02-01', '2025-03-31'], during: ['2025-11-26', '2025-12-10']},
  {id: '2026-08', label: 'August 2026',           severity: 'Minor', sensor: 'radar',   before: ['2026-02-01', '2026-03-31'], during: ['2026-08-01', '2026-08-31']},
  {id: '2026-10', label: 'October–November 2026', severity: 'Minor', sensor: 'radar',   before: ['2026-02-01', '2026-03-31'], during: ['2026-10-01', '2026-11-20']}
];

// ---------- 2. Flood detection settings ----------
var RADAR_THRESHOLD = -16;   // dB; radar pixels darker than this are water
var MNDWI_THRESHOLD = 0;     // Landsat water index above this is water
var MAX_SLOPE = 5;           // degrees; floods don't sit on steep slopes
var MIN_PIXELS = 8;          // remove specks smaller than 8 pixels (about 0.3 ha)
var MAX_CONNECTIVITY_DISTANCE = 50000; // metres; greater than the study area's diagonal
var PROJ = ee.Projection('EPSG:32644').atScale(20);  // work at 20 m everywhere

// ---------- 3. Flood detection (same as flood_analysis.js) ----------
var permanentWater = ee.Image('JRC/GSW1_4/GlobalSurfaceWater')
  .select('occurrence').gte(80).unmask(0).clip(aoi);
var flat = ee.Terrain.slope(ee.Image('USGS/SRTMGL1_003')).lt(MAX_SLOPE).clip(aoi);

function nonEmpty(col, band) {
  var empty = ee.ImageCollection([ee.Image.constant(0).rename(band).updateMask(ee.Image.constant(0))]);
  return ee.ImageCollection(ee.Algorithms.If(col.size().gt(0), col, empty));
}

function radarCol(start, end) {
  return ee.ImageCollection('COPERNICUS/S1_GRD')
    .filterBounds(aoi)
    .filterDate(start, end)
    .filter(ee.Filter.eq('instrumentMode', 'IW'))
    .filter(ee.Filter.listContains('transmitterReceiverPolarisation', 'VV'))
    .select('VV')
    .map(function (img) { return img.focal_median(50, 'circle', 'meters').rename('VV'); });
}

function landsatCol(start, end) {
  var l5 = ee.ImageCollection('LANDSAT/LT05/C02/T1_L2');
  var l7 = ee.ImageCollection('LANDSAT/LE07/C02/T1_L2');
  return l5.merge(l7).filterBounds(aoi).filterDate(start, end).map(function (img) {
    var qa = img.select('QA_PIXEL');
    var clear = qa.bitwiseAnd(1 << 1).eq(0)        // dilated cloud
      .and(qa.bitwiseAnd(1 << 3).eq(0))            // cloud
      .and(qa.bitwiseAnd(1 << 4).eq(0));           // cloud shadow
    var sr = img.select(['SR_B2', 'SR_B5']).multiply(0.0000275).add(-0.2);
    return sr.normalizedDifference(['SR_B2', 'SR_B5']).rename('mndwi').updateMask(clear);
  });
}

// Returns an image with two bands:
//   flood: 1 = flooded during the event, 0 = not flooded
//   seen:  1 = both the before and during composites have a clear observation
function floodImage(ev) {
  var waterBefore, waterDuring, seenBefore, seenDuring;
  if (ev.sensor === 'landsat') {
    var lb = nonEmpty(landsatCol(ev.before[0], ev.before[1]), 'mndwi').median();
    var ld = nonEmpty(landsatCol(ev.during[0], ev.during[1]), 'mndwi').max();   // wettest view
    seenBefore = lb.mask().unmask(0).gt(0);
    seenDuring = ld.mask().unmask(0).gt(0);
    waterBefore = lb.gt(MNDWI_THRESHOLD).unmask(0);
    waterDuring = ld.gt(MNDWI_THRESHOLD).unmask(0);
  } else {
    var rb = nonEmpty(radarCol(ev.before[0], ev.before[1]), 'VV').median();
    var rd = nonEmpty(radarCol(ev.during[0], ev.during[1]), 'VV').min();       // darkest = widest flood
    seenBefore = rb.mask().unmask(0).gt(0);
    seenDuring = rd.mask().unmask(0).gt(0);
    waterBefore = rb.lt(RADAR_THRESHOLD).unmask(0);
    waterDuring = rd.lt(RADAR_THRESHOLD).unmask(0);
  }
  var seen = seenBefore.and(seenDuring);
  var raw = waterDuring.and(waterBefore.not()).and(seen)
    .and(permanentWater.not()).and(flat)
    .reproject(PROJ).selfMask();
  var traversable = raw.unmask(0).or(permanentWater).reproject(PROJ);
  var cost = ee.Image.constant(1).reproject(PROJ).updateMask(traversable);
  var connected = cost.cumulativeCost(permanentWater.reproject(PROJ), MAX_CONNECTIVITY_DISTANCE, true).mask();
  var connectedFlood = raw.updateMask(connected);
  var big = connectedFlood.connectedPixelCount(25, true).gte(MIN_PIXELS);
  var flood = connectedFlood.updateMask(big).unmask(0).rename('flood').toByte();
  return flood.addBands(seen.rename('seen').toByte()).clip(aoi);
}

// ---------- 4. Cached results ----------
var floodCache = {};
function flood(i) {
  if (!floodCache[i]) floodCache[i] = floodImage(EVENTS[i]);
  return floodCache[i];
}
var frequency = null;
function frequencyImage() {
  if (!frequency) {
    frequency = ee.ImageCollection(EVENTS.map(function (e, i) { return flood(i).select('flood'); }))
      .sum().rename('events').toByte();
  }
  return frequency;
}
function areaKm2(i) {
  return flood(i).select('flood').multiply(ee.Image.pixelArea()).reduceRegion({
    reducer: ee.Reducer.sum(), geometry: aoi, scale: 20, maxPixels: 1e10, tileScale: 4
  }).getNumber('flood').divide(1e6);
}

// ---------- 5. Map style ----------
var FLOOD_BLUE = '0A6CFF';
var RIVER_NAVY = '0E2433';
var FREQ_PALETTE = ['FFF3B0', 'FDB863', 'E66101', '8C2D04'];  // yellow -> dark orange
var LIGHT_STYLE = [
  {stylers: [{saturation: -100}, {lightness: 25}]},
  {featureType: 'poi', stylers: [{visibility: 'off'}]},
  {featureType: 'water', elementType: 'geometry', stylers: [{color: '#c8ccd0'}]}
];
Map.setOptions('Light', {Light: LIGHT_STYLE}, ['Light', 'SATELLITE']);
Map.centerObject(aoi, 12);
Map.style().set('cursor', 'crosshair');

var outline = ee.Image().byte().paint(ee.FeatureCollection([ee.Feature(aoi)]), 1, 2)
  .visualize({palette: ['E9A23B']});

// ---------- 6. Panel ----------
var BIG = {fontSize: '22px', fontWeight: 'bold', margin: '2px 8px'};
var SMALL = {fontSize: '12px', margin: '2px 8px', color: '555555'};
var TEXT = {fontSize: '13px', margin: '4px 8px'};

var panel = ui.Panel({style: {width: '320px', padding: '8px'}});
panel.add(ui.Label('Kelani River floods', {fontSize: '20px', fontWeight: 'bold', margin: '4px 8px'}));
panel.add(ui.Label('Move the slider to step through the floods we mapped. Blue shows land that was under water.', TEXT));

var modeSelect = ui.Select({
  items: [{label: 'One flood event', value: 'event'}, {label: 'How often each place flooded', value: 'freq'}],
  value: 'event',
  onChange: function () { redraw(); },
  style: {stretch: 'horizontal', margin: '6px 8px'}
});
panel.add(modeSelect);

var eventTitle = ui.Label('', BIG);
var eventMeta = ui.Label('', SMALL);
var areaLabel = ui.Label('', {fontSize: '15px', fontWeight: 'bold', color: '#' + FLOOD_BLUE, margin: '6px 8px'});

var slider = ui.Slider({
  min: 1, max: EVENTS.length, step: 1, value: EVENTS.length,
  onChange: function () { redraw(); },
  style: {stretch: 'horizontal', margin: '4px 8px'}
});
var prevBtn = ui.Button({label: '◀ Earlier', onClick: function () { slider.setValue(Math.max(1, slider.getValue() - 1)); }});
var nextBtn = ui.Button({label: 'Later ▶', onClick: function () { slider.setValue(Math.min(EVENTS.length, slider.getValue() + 1)); }});
var eventBox = ui.Panel([
  eventTitle, eventMeta,
  ui.Label('Event number (oldest = 1):', SMALL),
  slider,
  ui.Panel([prevBtn, nextBtn], ui.Panel.Layout.flow('horizontal')),
  areaLabel
]);
panel.add(eventBox);

var freqNote = ui.Label('Darker colours flooded in more of the ' + EVENTS.length + ' events. These are the places most likely to flood again.', TEXT);
panel.add(freqNote);

// Legend
function legendRow(color, text) {
  return ui.Panel([
    ui.Label('', {backgroundColor: '#' + color, padding: '8px', margin: '3px 8px 3px 8px'}),
    ui.Label(text, {fontSize: '12px', margin: '3px 0'})
  ], ui.Panel.Layout.flow('horizontal'));
}
var eventLegend = ui.Panel([
  legendRow(FLOOD_BLUE, 'Flooded land (selected event)'),
  legendRow(RIVER_NAVY, 'River and lakes (always water)'),
  legendRow('E9A23B', 'Study area')
]);
var freqLegend = ui.Panel([
  legendRow(FREQ_PALETTE[0], 'Flooded in 1 event'),
  legendRow(FREQ_PALETTE[1], 'Flooded in 2 events'),
  legendRow(FREQ_PALETTE[2], 'Flooded in 3–4 events'),
  legendRow(FREQ_PALETTE[3], 'Flooded in 5 or more events'),
  legendRow(RIVER_NAVY, 'River and lakes (always water)')
]);
panel.add(ui.Label('Legend', {fontWeight: 'bold', fontSize: '13px', margin: '10px 8px 2px'}));
panel.add(eventLegend);
panel.add(freqLegend);

// Click a spot
var clickLabel = ui.Label('Click anywhere on the map to see how many events flooded that spot.', TEXT);
panel.add(clickLabel);

// Chart
var chartHolder = ui.Panel();
var chartBtn = ui.Button({
  label: 'Show flooded area chart (all events)',
  style: {stretch: 'horizontal', margin: '8px'},
  onClick: function () {
    chartBtn.setDisabled(true);
    chartHolder.clear();
    chartHolder.add(ui.Label('Calculating all events, this can take a minute...', SMALL));
    var fc = ee.FeatureCollection(EVENTS.map(function (e, i) {
      return ee.Feature(null, {label: e.label, area_km2: areaKm2(i)});
    }));
    var chart = ui.Chart.feature.byFeature(fc, 'label', 'area_km2')
      .setChartType('ColumnChart')
      .setOptions({
        title: 'Flooded area per event (km²)',
        legend: {position: 'none'},
        colors: ['#' + FLOOD_BLUE],
        vAxis: {title: 'km²'},
        hAxis: {slantedText: true, slantedTextAngle: 45}
      });
    chartHolder.clear();
    chartHolder.add(chart);
    chartBtn.setDisabled(false);
  }
});
panel.add(chartBtn);
panel.add(chartHolder);

panel.add(ui.Label('Radar can miss water between buildings and under trees, and Landsat (2008–2010) cannot see through cloud, so some flooding may be missed.', SMALL));

ui.root.insert(0, panel);

// ---------- 7. Drawing ----------
var marker = null;
var drawToken = 0;

function redraw() {
  var mode = modeSelect.getValue();
  var i = slider.getValue() - 1;
  var ev = EVENTS[i];
  var token = ++drawToken;

  eventBox.style().set('shown', mode === 'event');
  eventLegend.style().set('shown', mode === 'event');
  freqNote.style().set('shown', mode === 'freq');
  freqLegend.style().set('shown', mode === 'freq');

  Map.layers().reset();
  if (mode === 'event') {
    eventTitle.setValue(ev.label);
    eventMeta.setValue(ev.severity + ' flood · ' + (ev.sensor === 'radar' ? 'Sentinel-1 radar' : 'Landsat') +
      ' images from ' + ev.during[0] + ' to ' + ev.during[1]);
    areaLabel.setValue('Flooded area: calculating...');
    Map.addLayer(flood(i).select('flood').selfMask(), {palette: [FLOOD_BLUE]}, 'Flooded land: ' + ev.label);
    areaKm2(i).evaluate(function (v, err) {
      if (token !== drawToken) return;  // the user has moved on
      areaLabel.setValue(err ? 'Flooded area: could not calculate' :
        'Flooded area: ' + v.toFixed(1) + ' km²');
    });
  } else {
    Map.addLayer(frequencyImage().selfMask(),
      {min: 1, max: 5, palette: FREQ_PALETTE}, 'How often flooded');
  }
  Map.addLayer(permanentWater.selfMask(), {palette: [RIVER_NAVY]}, 'River and lakes');
  Map.addLayer(outline, {}, 'Study area');
  if (marker) Map.addLayer(marker, {color: 'FF0000'}, 'Clicked spot');
}

Map.onClick(function (c) {
  var pt = ee.Geometry.Point([c.lon, c.lat]);
  marker = ee.FeatureCollection([ee.Feature(pt)]);
  clickLabel.setValue('Checking this spot...');
  redraw();
  frequencyImage().reduceRegion({reducer: ee.Reducer.first(), geometry: pt, scale: 20})
    .evaluate(function (r, err) {
      if (err) { clickLabel.setValue('Could not check this spot.'); return; }
      var n = (r && r.events !== null && r.events !== undefined) ? r.events : 0;
      clickLabel.setValue('At ' + c.lat.toFixed(4) + ', ' + c.lon.toFixed(4) + ': flooded in ' +
        n + ' of ' + EVENTS.length + ' mapped events.');
    });
});

redraw();

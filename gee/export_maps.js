// =====================================================================
// Kelani River floods: export the flood maps as images for the website
// =====================================================================
// The website loads these images once, so moving the slider is instant.
// The EVENTS list and flood method below are copied from flood_app.js.
// If your team's app uses different dates or a different method, paste
// them in here too, so the website shows the same maps as the app.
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


// =====================================================================
// 4. Export settings
// =====================================================================
// HOW TO USE
//   1. Press Run. The Console lists one blue link per map image.
//   2. Click each link. The image opens in a new browser tab.
//   3. Save it (Cmd+S on Mac) into the website folder data/floods/,
//      with EXACTLY the file name shown in the link, e.g. 2016-05.png
//
// If a link opens an error such as "Computation timed out", the live
// calculation is too slow for that event. Then:
//   a) In the Assets tab, create a folder called kelani_floods (NEW -> Folder).
//   b) Set SAVE_TO_ASSETS = true, press Run, and RUN every task in the Tasks tab.
//   c) When the tasks finish, set SAVE_TO_ASSETS = false and SOURCE = 'assets',
//      press Run again, and use the new links (they are fast).

var SOURCE = 'live';          // 'live' = calculate now, 'assets' = use results saved earlier
var SAVE_TO_ASSETS = false;   // true = create tasks that save each flood map as an asset
var ASSET_FOLDER = 'projects/testproject01-514707/assets/kelani_floods';

var IMAGE_SIZE = 1800;        // width of each image in pixels (about 20 m per pixel)
var FLOOD_BLUE = '0A6CFF';
var RIVER_NAVY = '0E2433';
var FREQ_PALETTE = ['FFF3B0', 'FDB863', 'E66101', '8C2D04'];

function assetId(ev) { return ASSET_FOLDER + '/flood_' + ev.id.replace(/-/g, '_'); }

// Flood band (1 = flooded, 0 = not) for event i
function floodBand(i) {
  var ev = EVENTS[i];
  if (SOURCE === 'assets') return ee.Image(assetId(ev)).select('flood');
  return floodImage(ev).select('flood');
}

// =====================================================================
// 5. Save to assets (only if SAVE_TO_ASSETS is true)
// =====================================================================
if (SAVE_TO_ASSETS) {
  EVENTS.forEach(function (ev) {
    Export.image.toAsset({
      image: floodImage(ev).select('flood').toByte(),
      description: 'flood_asset_' + ev.id.replace(/-/g, '_'),
      assetId: assetId(ev),
      region: aoi,
      scale: 20,
      crs: 'EPSG:32644',
      maxPixels: 1e10
    });
  });
  print('Tasks created. Open the Tasks tab and click RUN on each one.',
        'When they finish, set SAVE_TO_ASSETS = false and SOURCE = \'assets\', then Run again.');
} else {

  // =====================================================================
  // 6. Download links
  // =====================================================================
  // Every image covers exactly the study area rectangle, in the web map projection,
  // so the website can lay it straight onto the map.
  var thumbParams = {region: aoi, dimensions: IMAGE_SIZE, crs: 'EPSG:3857', format: 'png'};

  function link(fileName, image, note) {
    image.getThumbURL(thumbParams, function (url, err) {
      if (err) { print('Could not make ' + fileName + ': ' + err); return; }
      print(ui.Label('Save as:  ' + fileName + (note ? '   (' + note + ')' : ''),
        {color: '1A5FB4', textDecoration: 'underline', fontSize: '14px'}, url));
    });
  }

  print('Click each link, then save the image into data/floods/ with the name shown.');

  // One image per flood event: blue where flooded, transparent elsewhere
  EVENTS.forEach(function (ev, i) {
    var img = floodBand(i).selfMask().visualize({palette: [FLOOD_BLUE]});
    link(ev.id + '.png', img, ev.label);
  });

  // River and lakes that are always water
  link('river.png', permanentWater.selfMask().visualize({palette: [RIVER_NAVY]}), 'river and lakes');

  // How often each place flooded: coloured version for display
  var frequency = ee.ImageCollection(EVENTS.map(function (e, i) { return floodBand(i); }))
    .sum().rename('events').toByte();
  link('frequency.png', frequency.selfMask().visualize({min: 1, max: 5, palette: FREQ_PALETTE}),
    'how often flooded, coloured');

  // How often each place flooded: grey values the website reads when someone clicks the map
  // (pixel brightness = number of events). It looks almost black; that is expected.
  link('frequency_values.png', frequency.unmask(0).clip(aoi).visualize({min: 0, max: 255}),
    'for clicks; looks almost black');

  // Preview on the map
  Map.centerObject(aoi, 12);
  Map.addLayer(frequency.selfMask(), {min: 1, max: 5, palette: FREQ_PALETTE}, 'How often flooded');
  Map.addLayer(permanentWater.selfMask(), {palette: [RIVER_NAVY]}, 'River and lakes');
}

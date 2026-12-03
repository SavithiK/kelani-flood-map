// =====================================================================
// Kelani River floods: analysis for the website (Code Editor script)
// =====================================================================
// Run this in the Code Editor (not as an app). It calculates:
//   - flooded area (km²), built-up land and people affected, per event
//   - how often each place flooded (flood frequency)
//   - which areas flood most often (hotspot ranking)
// Then open the Tasks tab and click RUN on each task. The CSV files go to
// the "kelani_website" folder in Google Drive; copy them into the website's
// data/ folder and the Trends and Analysis sections update automatically.
//
// The EVENTS list and flood method below are copied from flood_app.js.
// If you change one, change both, so the app and the numbers match.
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
// 4. Analysis settings
// =====================================================================
var FREQUENT = 3;   // a place is "frequently flooded" if it flooded in this many events or more

// Optional: Divisional Secretariat (DS) boundaries, to rank named areas.
// Download "Sri Lanka - Subnational Administrative Boundaries" from HDX (humdata.org),
// take the admin level 3 (DS division) shapefile, upload it to Earth Engine
// (Assets -> NEW -> Shape files), and paste its asset path here.
// Leave empty ('') to rank 1 km grid squares instead.
var DIVISIONS_ASSET = '';            // e.g. 'projects/testproject01-514707/assets/lka_ds_divisions'
var DIVISION_NAME_FIELD = 'ADM3_EN'; // the column with the division name; check it in the asset's table

// Land cover (ESA WorldCover 2021, 10 m) and population (WorldPop 2020, 100 m)
var landcover = ee.ImageCollection('ESA/WorldCover/v200').first().select('Map');
var builtUp = landcover.eq(50);
var cropland = landcover.eq(40);
var population = ee.ImageCollection('WorldPop/GP/100m/pop')
  .filter(ee.Filter.eq('country', 'LKA'))
  .filter(ee.Filter.eq('year', 2020))
  .first().select('population');
// people per square metre, so it can be summed over 20 m flood pixels
var peopleDensity = population.divide(ee.Image.pixelArea().reproject(population.projection()));

var pixelArea = ee.Image.pixelArea();
var studyAreaKm2 = aoi.area(1).divide(1e6);

// =====================================================================
// 5. Flooded area, built-up land and people affected, per event
// =====================================================================
var perEvent = ee.FeatureCollection(EVENTS.map(function (ev) {
  var img = floodImage(ev);
  var f = img.select('flood');
  var stats = ee.Image.cat([
    f.multiply(pixelArea).rename('flood_m2'),
    f.multiply(builtUp).multiply(pixelArea).rename('builtup_m2'),
    f.multiply(cropland).multiply(pixelArea).rename('crop_m2'),
    f.multiply(peopleDensity).multiply(pixelArea).rename('people'),
    img.select('seen').multiply(pixelArea).rename('seen_m2')
  ]).reduceRegion({reducer: ee.Reducer.sum(), geometry: aoi, scale: 20, maxPixels: 1e10, tileScale: 4});
  return ee.Feature(null, {
    id: ev.id,
    label: ev.label,
    severity: ev.severity,
    sensor: ev.sensor,
    area_km2: ee.Number(stats.get('flood_m2')).divide(1e6),
    builtup_km2: ee.Number(stats.get('builtup_m2')).divide(1e6),
    cropland_km2: ee.Number(stats.get('crop_m2')).divide(1e6),
    people: ee.Number(stats.get('people')).round(),
    clear_view_pct: ee.Number(stats.get('seen_m2')).divide(1e6).divide(studyAreaKm2).multiply(100)
  });
}));

print('Flooded area per event', perEvent);
print(ui.Chart.feature.byFeature(perEvent, 'label', ['area_km2', 'builtup_km2'])
  .setChartType('ColumnChart')
  .setOptions({title: 'Flooded area per event (km²)', vAxis: {title: 'km²'}}));

Export.table.toDrive({
  collection: perEvent,
  description: 'flood_areas_km2',
  folder: 'kelani_website',
  fileNamePrefix: 'flood_areas_km2',
  fileFormat: 'CSV',
  selectors: ['id', 'label', 'severity', 'sensor', 'area_km2', 'builtup_km2', 'cropland_km2', 'people', 'clear_view_pct']
});

// =====================================================================
// 6. Flood frequency: how often each place flooded
// =====================================================================
var frequency = ee.ImageCollection(EVENTS.map(function (ev) {
  return floodImage(ev).select('flood');
})).sum().rename('events');

var anyFlood = frequency.gte(1);
var frequent = frequency.gte(FREQUENT);
var half = frequency.gte(Math.ceil(EVENTS.length / 2));

var summaryStats = ee.Image.cat([
  anyFlood.multiply(pixelArea).rename('any_m2'),
  frequent.multiply(pixelArea).rename('frequent_m2'),
  half.multiply(pixelArea).rename('half_m2'),
  frequent.multiply(builtUp).multiply(pixelArea).rename('frequent_builtup_m2'),
  frequent.multiply(peopleDensity).multiply(pixelArea).rename('frequent_people'),
  anyFlood.multiply(peopleDensity).multiply(pixelArea).rename('any_people')
]).reduceRegion({reducer: ee.Reducer.sum(), geometry: aoi, scale: 20, maxPixels: 1e10, tileScale: 4});

function metric(key, label, value) {
  return ee.Feature(null, {metric: key, label: label, value: value});
}
var summary = ee.FeatureCollection([
  metric('events_mapped', 'Flood events mapped', EVENTS.length),
  metric('frequent_threshold', 'Events needed to count as frequently flooded', FREQUENT),
  metric('study_area_km2', 'Study area (km²)', studyAreaKm2),
  metric('flooded_any_km2', 'Land flooded at least once (km²)', ee.Number(summaryStats.get('any_m2')).divide(1e6)),
  metric('flooded_frequent_km2', 'Land flooded in ' + FREQUENT + ' or more events (km²)', ee.Number(summaryStats.get('frequent_m2')).divide(1e6)),
  metric('flooded_half_km2', 'Land flooded in at least half of the events (km²)', ee.Number(summaryStats.get('half_m2')).divide(1e6)),
  metric('frequent_builtup_km2', 'Built-up land flooded in ' + FREQUENT + ' or more events (km²)', ee.Number(summaryStats.get('frequent_builtup_m2')).divide(1e6)),
  metric('people_any', 'People living on land flooded at least once', ee.Number(summaryStats.get('any_people')).round()),
  metric('people_frequent', 'People living on land flooded in ' + FREQUENT + ' or more events', ee.Number(summaryStats.get('frequent_people')).round())
]);
print('Flood frequency summary', summary);

Export.table.toDrive({
  collection: summary,
  description: 'flood_frequency_summary',
  folder: 'kelani_website',
  fileNamePrefix: 'flood_frequency_summary',
  fileFormat: 'CSV',
  selectors: ['metric', 'label', 'value']
});

// =====================================================================
// 7. Hotspots: which areas flood most often
// =====================================================================
var zones;
if (DIVISIONS_ASSET) {
  zones = ee.FeatureCollection(DIVISIONS_ASSET).filterBounds(aoi).map(function (f) {
    return ee.Feature(f.geometry().intersection(aoi, 1), {name: f.get(DIVISION_NAME_FIELD)});
  });
} else {
  zones = ee.FeatureCollection(aoi.coveringGrid(ee.Projection('EPSG:32644'), 1000)).map(function (f) {
    var c = f.geometry().centroid(1).coordinates();
    var name = ee.String('Grid square at ')
      .cat(ee.Number(c.get(1)).format('%.3f')).cat('° N, ')
      .cat(ee.Number(c.get(0)).format('%.3f')).cat('° E');
    return ee.Feature(f.geometry().intersection(aoi, 1), {
      name: name, lat: c.get(1), lon: c.get(0)
    });
  });
}

var zoneImage = ee.Image.cat([
  pixelArea.rename('area_m2'),
  anyFlood.multiply(pixelArea).rename('any_m2'),
  frequent.multiply(pixelArea).rename('frequent_m2'),
  frequency.multiply(pixelArea).rename('event_m2'),
  frequent.multiply(peopleDensity).multiply(pixelArea).rename('frequent_people')
]).updateMask(permanentWater.not());   // only land, not the river itself

var hotspots = zoneImage.reduceRegions({
  collection: zones, reducer: ee.Reducer.sum(), scale: 20, tileScale: 4
}).map(function (f) {
  var area = ee.Number(f.get('area_m2'));
  return f.set({
    land_km2: area.divide(1e6),
    flooded_any_km2: ee.Number(f.get('any_m2')).divide(1e6),
    flooded_any_pct: ee.Number(f.get('any_m2')).divide(area).multiply(100),
    flooded_frequent_km2: ee.Number(f.get('frequent_m2')).divide(1e6),
    flooded_frequent_pct: ee.Number(f.get('frequent_m2')).divide(area).multiply(100),
    // average number of events that flooded each square metre of land in the zone
    mean_events: ee.Number(f.get('event_m2')).divide(area),
    people_frequent: ee.Number(f.get('frequent_people')).round()
  });
}).filter(ee.Filter.gt('land_km2', 0.2))       // skip slivers at the edge
  .sort('flooded_frequent_pct', false);

print('Top 15 hotspots (sorted by share of land flooded ' + FREQUENT + '+ times)', hotspots.limit(15));

var hotspotColumns = ['name', 'land_km2', 'flooded_any_km2', 'flooded_any_pct',
  'flooded_frequent_km2', 'flooded_frequent_pct', 'mean_events', 'people_frequent'];
if (!DIVISIONS_ASSET) hotspotColumns = hotspotColumns.concat(['lat', 'lon']);

Export.table.toDrive({
  collection: hotspots,
  description: 'flood_hotspots',
  folder: 'kelani_website',
  fileNamePrefix: 'flood_hotspots',
  fileFormat: 'CSV',
  selectors: hotspotColumns
});

// Optional: the frequency map as a GeoTIFF, for the report or QGIS
Export.image.toDrive({
  image: frequency.toByte(),
  description: 'flood_frequency_map',
  folder: 'kelani_website',
  fileNamePrefix: 'flood_frequency_map',
  region: aoi,
  scale: 20,
  maxPixels: 1e10
});

// =====================================================================
// 8. Map preview
// =====================================================================
Map.centerObject(aoi, 12);
Map.addLayer(frequency.selfMask(), {min: 1, max: 5, palette: ['FFF3B0', 'FDB863', 'E66101', '8C2D04']}, 'How often flooded');
Map.addLayer(permanentWater.selfMask(), {palette: ['0E2433']}, 'River and lakes');
Map.addLayer(zones.style({color: '555555', fillColor: '00000000', width: 1}), {}, 'Zones', false);

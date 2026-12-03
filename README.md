# Kelani Flood Map website

An interactive website showing Kelani River floods mapped from satellite images in Google Earth Engine.

## What's in the folder

The site has nine pages that share one stylesheet and one script.

| Path | What it is |
| --- | --- |
| `index.html` | Home: introduction, illustrated study-area map, key numbers, links to the other pages |
| `map.html` | The slider flood map |
| `compare.html` | Side-by-side comparison of the published and cleaned maps for every flood event |
| `connectivity-test.html` | A live Earth Engine App page for checking the current flood result |
| `events.html` | Timeline of flood events, with a Major/Minor filter |
| `trends.html` | Flooded area per event, flood impact table, river gauge levels |
| `analysis.html` | Which areas are most likely to flood |
| `method.html` | How the flood maps were made, data sources and limitations |
| `about.html` | The team |
| `css/style.css` | Colours, fonts and layout |
| `img/` | Contour-map artwork for the page banners and footer (WebP images) |
| `js/app.js` | Interactivity, charts and tables. You normally don't need to edit it |
| `data/events.json` | The list of flood events, the map settings and the link to your Earth Engine App |
| `data/*.csv` | Results from the analysis script (you add these) |
| `data/floods/` | Original flood map images exported from Earth Engine |
| `data/floods-connected/` | Cleaned offline map images shown by the slider |
| `gee/export_maps.js` | Earth Engine script that makes the flood map images for the slider map |
| `gee/flood_app.js` | Earth Engine App: slider through events, flooded land in blue |
| `gee/flood_analysis.js` | Earth Engine analysis: km² per event, people and buildings affected, flood-prone areas |
| `tools/clean_flood_maps.py` | Builds cleaned offline images from the Earth Engine exports |

## 1. Make the flood map images (the fast slider map)

The map page shows one image per flood, which is preloaded so the slider is instant.

1. Open `gee/export_maps.js` in the Earth Engine Code Editor. Check that its `EVENTS` dates match your app's, then press **Run**.
2. The Console lists one blue link per image. Click each link; the image opens in a new tab.
3. Save it (Cmd+S) into the website's `data/floods/` folder with the exact name shown in the link, for example `2016-05.png`.
4. Repeat for every link: one image per event, plus `river.png`, `frequency.png` and `frequency_values.png`.
5. Install the cleanup script's dependencies with `python -m pip install -r tools\requirements.txt`, then run `python tools\clean_flood_maps.py` from the website folder. This creates the offline display images in `data/floods-connected/`; the original exports in `data/floods/` are not changed.

The cleanup uses a 5-pixel (about 100 m) morphological closing radius and removes very small isolated components (less than 1% of an event mask, with a 64-pixel minimum). It is a display cleanup of the existing raster detections, not new satellite evidence or a hydrological model; truly separate flood areas remain separate. The flood PNGs are local, but the OpenStreetMap basemap still needs internet. The May 2010 offline raster is unverified: the current Earth Engine summary reports no clear observations, so its area and impact figures are left blank rather than presented as zero.

If a link shows "Computation timed out" or an error, follow the steps at the top of section 4 in `export_maps.js`. They save the results as Earth Engine assets first, which makes the links fast.

If you change the flood-detection logic, make the same change in all three Earth Engine scripts (`flood_app.js`, `flood_analysis.js` and `export_maps.js`). Then rerun the map export and the analysis, replace the original PNG maps in `data/floods/`, rerun the cleanup script, and replace the CSV results here so the displayed areas match the maps.

To show the live Earth Engine App instead of the images, set `"map_mode": "app"` in `data/events.json`.

The Map page also links to `connectivity-test.html`, which embeds the configured Earth Engine App without replacing the static image map. In that page, select event 3 (May 2010) to inspect the live result. The current App displays only the final flood layer and area; it does not expose raw candidates or rejected disconnected pixels, so a zero area does not identify whether detection or connectivity filtering removed the candidates.

## 1b. Update the Earth Engine App (optional, for the "live app" link)

1. Open `gee/flood_app.js` in the Earth Engine Code Editor.
2. Check the `EVENTS` list. The `during` dates should match the dates your team used for each flood.
3. Press **Run** and try the slider.
4. Publish it. Click **Apps**, then either edit your existing app (`test5`) or make a new one. Set the source to the current contents of the editor and click **PUBLISH**.
5. If the app's link changed, paste the new link into `"gee_app_url"` in `data/events.json`.

## 2. Run the analysis (the numbers)

1. Open `gee/flood_analysis.js` in the Code Editor. Its `EVENTS` list must match the app's.
2. Optional: to rank named Divisional Secretariat (DS) divisions instead of 1 km grid squares:
   1. Download the Sri Lanka admin boundaries (level 3) from HDX (humdata.org).
   2. Upload the shapefile as an Earth Engine asset.
   3. Put its path in `DIVISIONS_ASSET`.
3. Press **Run**. The Console shows the results and a chart.
4. Open the **Tasks** tab and click **RUN** on each task:
   - `flood_areas_km2`
   - `flood_frequency_summary`
   - `flood_hotspots`
   - `flood_frequency_map` (optional GeoTIFF, for your report)
5. When the tasks finish, download the three CSV files from the `kelani_website` folder in Google Drive and put them in this site's `data/` folder, keeping the names:
   - `data/flood_areas_km2.csv`
   - `data/flood_frequency_summary.csv`
   - `data/flood_hotspots.csv`

The Trends and Analysis pages, and the key numbers on the Home page, fill in automatically from these files. No editing is needed.

## 3. Edit the text

- Event names, periods, summaries and source links: `data/events.json`
- Team names, mentor and university: `about.html`
- `[Team name]` and `[Year]`: the footer of every page

## 4. View it on your computer

Use VS Code **Live Server**: open the folder, then click **Go Live** in the bottom bar. Or, in Terminal, run `python3 -m http.server 8000` in this folder and open http://localhost:8000.

## 5. Put it online (GitHub Pages, free)

1. Upload everything in this folder to a GitHub repository.
2. Go to **Settings → Pages**, set the source to the `main` branch and the `/ (root)` folder, and save.
3. The site is then live at `https://<your-username>.github.io/<repo-name>/`.

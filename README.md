# Kelani Flood Map website

An interactive website showing Kelani River floods mapped from satellite images in Google Earth Engine.

## What's in the folder

The site has seven pages that share one stylesheet and one script.

| Path | What it is |
| --- | --- |
| `index.html` | Home: introduction, illustrated study-area map, key numbers, links to the other pages |
| `map.html` | The slider flood map |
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
| `data/floods/` | The flood map images for the slider map (you add these) |
| `gee/export_maps.js` | Earth Engine script that makes the flood map images for the slider map |
| `gee/flood_app.js` | Earth Engine App: slider through events, flooded land in blue |
| `gee/flood_analysis.js` | Earth Engine analysis: km² per event, people and buildings affected, flood-prone areas |

## 1. Make the flood map images (the fast slider map)

The map page shows one image per flood, which is preloaded so the slider is instant.

1. Open `gee/export_maps.js` in the Earth Engine Code Editor. Check that its `EVENTS` dates match your app's, then press **Run**.
2. The Console lists one blue link per image. Click each link; the image opens in a new tab.
3. Save it (Cmd+S) into the website's `data/floods/` folder with the exact name shown in the link, for example `2016-05.png`.
4. Repeat for every link: one image per event, plus `river.png`, `frequency.png` and `frequency_values.png`.

If a link shows "Computation timed out" or an error, follow the steps at the top of section 4 in `export_maps.js`. They save the results as Earth Engine assets first, which makes the links fast.

To show the live Earth Engine App instead of the images, set `"map_mode": "app"` in `data/events.json`.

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

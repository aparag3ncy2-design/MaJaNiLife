# Mahima & Jay · Udaipur wedding guide

A mobile guide to Mahima and Jay’s wedding at Ramee Royal Resort & Spa, Udaipur, on 15–17 February 2027. The Events and Meals sections link to a touch-controlled Three.js map of the resort at 24.4941136° N, 73.654232° E. The map supports live location, search, pins and routes. The layout adapts to phones, landscape views, tablets and desktops. The app uses React, TypeScript and Vite.

## Preview

Use Node 24.16 or newer with SQLite serialization support. Run `npm ci` to install the locked dependencies, then `npm run dev` for development. Run `npm run build` and `npm run preview` to test the compiled site.

The production files in `dist/` are designed for the root of an HTTPS origin. The app, manifest, service worker and event feed use root-relative URLs. A localhost preview works on this computer. Opening the files directly or using an ordinary HTTP address over Wi-Fi will not provide reliable access to [browser location](https://developer.mozilla.org/en-US/docs/Web/API/Geolocation/watchPosition).

## Guest guide

1. **Home** shows the resort, invitation dates and a small day or night preview. Tap the preview to open the interactive map in Explore. The [invitation QR](docs/invitation-qr.svg) opens `/#invite` for guest sign-in.
2. **Events** includes a separate Meals view and announcements for signed-in guests. Tap an event photo or title for details. Exact start times enable reminders. Planners can update times, venues, menus, colours and wardrobe links from the team dashboard. See [editing the itinerary](EVENTS.md).
3. **Explore** switches between **Venues** and **Room Number** on one 3D map. Open **Find my room** on Home to go straight to your pin. Tap the download icon on the production build to save the public map on this device. Private details and orders require connectivity. Until confirmed by the resort, requests for washrooms, medical help, hospitality and buggy stops route to reception.
4. **MJ Mart** opens directly to the public menu. Tap the plus to add a product, then **View cart**. Choose **Sign in to order** and enter your mobile number and password. Each guest chooses a password on their first visit, including guests sharing a room. MJ Mart delivers to the assigned room and shows the registered name to staff. A new session shows only orders placed during that sign-in.
5. **My Stay** shows the assigned room, checkout, orders, requests and duty contacts. Assigned guests see their name and their roommates’ names. The room directory is staff-only. For transfers, Wi-Fi and earlier activity, request access under **My transfers** and show the device to hospitality. Medical help requests go to the medical team. Where a direct number is missing, guests can request a transfer via reception.

[Sign-in and staff roles](docs/sign-in.md) covers local guest credentials, [importing the Excel guest list and assigning rooms](docs/sign-in.md#set-up-new-and-existing-guests), guest privacy and team permissions. [Room delivery and hosting](docs/room-service.md) describes placing and processing orders. The local demo uses fictional records in SQLite. The production handler uses an encrypted SQLite database in private Vercel Blob storage.

## Typography

The site serves BlairMdITC TT Medium in uppercase for titles, itinerary covers, venue names and the compass. Body copy, controls, navigation and all of MJ Mart use native SF on Apple devices. Where SF is unavailable, including Android, the browser loads [Inter](https://rsms.me/inter/) from this site. The Latin variable WOFF2 comes from `@fontsource-variable/inter` 5.3.2 and ships with its [SIL Open Font License](public/inter-license.txt). System glyphs handle missing characters and the plus sign, which this Blair release draws like a 1.

Vercel supplies the WOFF2 as base64 in `BLAIR_MEDIUM_WOFF2_BASE64` for production and preview. Vite builds a public, versioned font file, preloads it once and includes it in the offline map. Production builds on Vercel fail if Blair is missing. To replace the asset, use a web-licensed Blair Medium WOFF2, update the build variable and redeploy. Keep the source file and encoded value out of Git.

For local development and browser tests, supply the same environment variable to the build or place `blair-medium.woff2` or `blair-medium.ttf` in `src/fonts/`. A local checkout without a file can use a system font, but the guest and offline font checks require a downloadable font.

On a Mac running the local dev server, [compare both fonts side by side](http://127.0.0.1:5174/previews/fonts.html) or [preview Inter across the guide](http://127.0.0.1:5174/?font=android#mart). The `?font=android` preview only works on a loopback address in development.

## Test a walk from another city

Run `npm run dev -- --host 127.0.0.1 --port 5174 --strictPort` and open the [Udaipur GPS simulator](http://127.0.0.1:5174/?walk=udaipur) on the same computer. It is available only on a development loopback address. The [guest map](http://127.0.0.1:5174/#map) uses normal device permissions. Production builds exclude the simulator even when the query is present.

The simulator sends coordinate samples through the guest GPS filter, boundary checks and map projection. It starts at reception and walks to the pool at 1.4 m/s. Choose a route, pause, drag the slider, replay, change playback speed or collapse the controls. Each new route or signal starts a fresh acquisition. The test panel displays location errors so you can switch signals without dismissing a dialog.

- **Clear** sends exact model coordinates with a simulated ±4 m reading. A zero offset checks the software conversion only.
- **Drift** adds repeatable noise. The gold ring shows the intended position. The offsets compare the incoming reading and the filter's target to that position, before animation. Pause to see a stationary guest with noisy readings.
- **Weak** sends ±95 m, above the 60 m limit. The marker stays hidden and the low-accuracy message appears after 20 seconds. **Mumbai** checks rejection of a location outside the resort. Select **Clear** to restart.
- **Check a coordinate** accepts latitude and longitude. It starts with the supplied resort pin. The nearest stop is a modelled walking point, which can differ from a building label or a surveyed entrance.

Run `node tests/udaipur.mjs` with the development server running to test these scenarios in WebKit. To validate physical accuracy, compare the phone position at several known outdoor entrances on site, record repeated readings and their reported accuracy, and check which side of the path the marker lands on. A simulated walk cannot measure phone reception or survey the map.

## On a phone

- On your first visit, tap **Allow both** on Home to request wedding notifications and location. You can uncheck either option or tap **Not now**. Your phone may ask you to confirm each permission separately. Sign in with your mobile number and password to finish setting up notifications.
- On iPhone, open the guide in Safari and choose **Share → Add to Home Screen**. Open the guide from its icon to enable notifications. You can manage alerts later in **My Stay → Wedding alerts**.
- With location permission already granted, the map fetches your position when you open it and stops tracking when you leave. If you skipped location during setup, you can start it manually. **Stop location** disables automatic tracking.
- The resort opens in 3D. Drag to pan. Pinch to zoom, twist to rotate and slide two fingers vertically to tilt. Double-tap a free part of the map to zoom in. The initial view looks across the pool toward the courtyard. Tap the compass to return to a north-up overview. For keyboard use, press + or − to zoom, the left or right arrow to rotate and T to change tilt.
- Tap the arrow at the bottom right of the map (**Locate me**), then **Use my location**. The white arrow shows your travel direction or the phone’s compass heading. A white dot marks your position when the direction is unknown. The GPS badge shows accuracy in metres. Drag away to explore and tap the arrow to resume following. Tap the marker or accuracy badge to stop location.
- In **Venues**, tap a marker or use the magnifying glass below the download button on the right to search for a place or event. Additional labels appear as you zoom in. Bookmark a place in the list or its details, then open **Search the resort** and choose **Saved** to find it again. Only **View route** draws a suggested outdoor walk. It starts at your current position. If GPS is unavailable, choose a starting point under **From**. The crosshair fits the route on the map. Walking times assume roughly 70 metres per minute. A dashed link marks any gap between your position and the mapped path. **End route** clears the lines.
- In **Room Number**, enter your room number or a friend’s and tap **Find**. The red pin marks the room on the 3D map. Check the floor or cottage row, then tap **View route** for directions to the entrance or terrace. Follow room signs from there.
- Room searches use the public [plan index](src/roomLocations.ts) and reveal no guest details. The plan covers 36 rooms in Block A, 56 in Block B including two suites, and 26 cottages including one suite. Signed-in guests see their assigned room automatically and can tap **My room** after a search to return to it. Searching leaves room assignments and deliveries unchanged.
- The map switches between day and night automatically at estimated sunrise and sunset in Udaipur. Your camera stays in place. Map motion is enabled and respects the phone’s reduced motion setting. The map has no ambient sound.
- Tap the play icon at the bottom left of the map to open **Resort tour**. It includes two films, the official photo gallery and reception contact details. YouTube loads only when you select a film.
- Open **Events** (`/#events`) for celebrations, breaks and checkout or **Meals** (`/#meals`) for dining. Tap a card for the full name and venue, then tap the venue to see the general area on the map. Close the place to return to the same point in the schedule. Check exact gathering points with the hosts.
- Use the date controls to jump to a day. Tap **Outfit ideas** or **What to wear** in the event details for an optional suggestion. Swipe, tap another photo or use the middle button to browse looks. The back arrow returns to the previous screen. Food photos illustrate the occasion.
- The shared schedule refreshes each minute. Guests save places and reminders in their browsers. Confirmed start times support reminders and calendar downloads. See [EVENTS.md](EVENTS.md) for schedule updates and alerts.

## Graphics and GPS

While the map is open and tracking is enabled, the browser supplies new positions via `watchPosition`. The marker glides between measured positions and filters small fluctuations. It uses GPS course when moving or estimates direction from successive positions. Walking direction expires on a reported stop or after 3.2 seconds without movement. The marker then uses a compass heading if available, or the first visible leg of a requested live route. Positions stay in memory on this phone and are cleared when tracking ends. Accuracy and update frequency depend on the phone and surroundings. GPS cannot identify floors.

A direct map link preloads the matching day or night opening frame. Other tabs defer the 3D renderer until Explore opens. Guests can search and select a place while the scenery loads. On supported phones a worker renders the Three.js scene while the main thread handles touch, GPS and labels. Apple WebKit and browsers without canvas transfer render the same scene on the main thread. See [mobile measurements and reproduction steps](docs/performance.md).

On HTTPS or localhost with a compatible hardware adapter, [WebGPURenderer](https://threejs.org/docs/pages/WebGPURenderer.html) renders the scene with sky and water materials written in [Three Shading Language](https://threejs.org/docs/pages/TSL.html). Unsupported adapters fall back to WebGL 2. If both renderers fail, guests can choose **Retry 3D map** or browse the directory. Check the canvas’s `data-renderer` attribute to identify the active renderer.

[Map registration](src/flight/registration.ts) converts fractional ground pixels to metres east and south of the model origin. The cottage walk sits on a raised terrace above the pool. The [3D overlay](src/flight/overlay.ts) uses estimated ground heights for the live marker and the walking route so they follow the terrace as the camera tilts. These heights describe the model. The phone supplies the guest’s horizontal position.

The buildings, paths, landscaping and lighting are reconstructions based on the supplied aerial and [property photos](https://priyankaarjun.com/projects/ramee-royal-resort/). Guests should confirm paths and entrances with reception.

## Before guest use

Check sign-in and the staff setup with [the launch checklist](docs/sign-in.md). Confirm approved guest records, duty numbers, menu items and hours, venue assignments, wardrobe links, and the final timetable. Use separate browser profiles for staff and guests. Run the following checks with Playwright after building. Each flow uses its own temporary local database or static server.

```sh
node tests/guest-guide.mjs
ENGINE=safari node tests/guest-guide.mjs
PREVIEW=1 node tests/staff-dashboard.mjs
node tests/room-service.mjs
node tests/offline-map.mjs
RENDERER=webkit node tests/offline-map.mjs
```

### On-site checks

The current build is a working preview. No venue operator has approved the site or confirmed the paths.

1. Walk the main gate, parking, reception, banquet block, lawns, cottages, pool and guest wings with a GPS-enabled phone. Check the marker and route at the top and bottom of the terrace steps. Confirm room assignments, event entrances, accessible walks and any private or closed paths. The placements of the spa, smaller gardens and indoor facilities are estimates. Do not use these paths for emergency routing.
2. Compare the main buildings and paths with the [reference images](SOURCES.md#visual-references) and on-site measurements. See [DESIGN.md](DESIGN.md) for details of the 3D model. Esri World Imagery serves as a reference only. The guest map does not load a satellite layer.
3. Adjust ground anchors, the coverage polygon and outdoor graph in [src/geo.ts](src/geo.ts). Ground coordinates are in the north-up working grid. Use `grid(latitude, longitude)` to convert measured locations. Each landmark has one pair of ground coordinates shared by all renderers. Each [place](src/places.ts) specifies a landmark and the nearest outdoor stop.
4. Review the links to the resort gallery and films, confirm the guest desk number and fill in the remaining [schedule details](public/events.json) with the hosts. See [SOURCES.md](SOURCES.md) for property and visual references. Rebuild after source edits.
5. Test location and alert permissions on physical iPhones and Android phones at the HTTPS address. Device notifications depend on permission and browser support. The guide needs to remain active for timers. Calendar imports provide a separate reminder if the site closes.

## Checks

Run `node tests/wedding.mjs` and `node tests/outfits.mjs` with the production preview running on port 4173 to check the itinerary at five sizes and the outfit picker on two phone sizes in WebKit.

Run `node tests/courtyard-phone.mjs` on the compiled preview to pan, twist and pinch to the adjoining cottage pools in daylight and at night. Set `RENDERER=webgl` to check the Chromium fallback. For fixed views of all buildings use `node tests/architecture.mjs` with the development server on port 5174. Set `NIGHT=1` to inspect the lighting. The inspection page exists only inside the test browser.

Run `npm test` for GPS registration, perspective projection, label placement, gesture handling, route framing, event validation and calendar generation. With the website running, `node tests/interactions.mjs`, `node tests/phone-checks.mjs` and `node tests/mobile-preview.mjs` exercise the interface in Playwright. They default to Chrome on localhost port 5173. Set `PREVIEW_URL` for another origin, `CHROMIUM` for a browser executable and `WEBKIT` for an optional WebKit runner. Test coordinates and clocks are simulated. Screenshots go to the Mac's temporary folder.

Run `node tests/map-3d.mjs` on the compiled preview for automatic lighting changes, projected GPS, venue details, navigation and phone sizes. Set `WEBKIT` to a WebKit runner to exercise WebGPU on compatible hardware, or `RENDERER=webgl` to use Chromium. This script emulates reduced motion by default. Set `MOTION=on` to test animated transitions.

Run `node tests/live-marker.mjs` in WebKit to check the marker frame by frame during a simulated walk, including camera rotation, reduced motion and stopping.

After building, run `DELAY=80 ROUNDS=5 node tests/startup.mjs dist` for five fresh WebKit visits per theme. The local server adds 80 ms to each response. The test reports median times for the opening image download, controls and 3D readiness. It also checks which assets were requested. Use `RENDERER=webgl` for Chromium or `NO_WORKER=1` to test the main-thread fallback. Actual phone and network speeds vary.

After changing the model, run `PREVIEW_URL=http://127.0.0.1:5173/ node tests/map-previews.mjs` against the Vite development server. This uses WebKit and cwebp to refresh the day and night opening frames, home previews and directory thumbnails together. Rebuild after refreshing. `node tests/capture-map.mjs` records [the map preview](previews/map.webp) using a simulated phone position and a clock that advances from day to night. It illustrates the interactions and does not measure handset frame rates.

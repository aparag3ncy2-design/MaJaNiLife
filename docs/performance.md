# Mobile map performance

## What changed

The main thread handles touch, labels, GPS and controls. On supported browsers a module worker owns the Three.js scene and renders onto the map’s transferred canvas. It decodes the landscape in parallel with the renderer download. The app sends one camera update at a time and keeps the latest pending pose, so a slow frame cannot create a long queue of stale turns. The worker stops when the scene is replaced. If canvas transfer or worker startup fails, the app retries on a fresh canvas in the document. If WebGPU and WebGL 2 both fail, guests can retry the 3D map or browse the directory.

Apple WebKit uses the main-thread 3D renderer from the start. During quick switches from a loading map to MJ Mart, WebKit sometimes crashed while painting SVG strokes alongside the worker's canvas path operations. Keeping those operations on one thread also covers the local GPS simulator. The separate soil worker still prepares the base texture in parallel.

The site root and installed app open Home, including when using a saved offline copy. The document preloads one responsive day or night preview. Direct map links prioritize the matching full-screen poster. Home can prepare the renderer modules after three seconds of idle time on an eligible connection. Only Explore creates the 3D scene. Data Saver, slow connections and hidden tabs skip the optional download.

The map starts with 34,032 bytes of small landscape images in place of 985,790 bytes of blocking images. The first render starts the three full-size downloads in parallel. On a failed upgrade the first level stays usable. The large images remain in the offline bundle.

Opening `/#service`, `/#admin`, `/#events` or `/#meals` directly skips the opening photo, 3D scripts and textures. A successful startup downloads one renderer.

## Home and Explore comparison

Three paired local runs used fresh 390 × 844 Chromium contexts, software WebGL, reduced motion, gzip, 100 ms response delay and a shared 1.6 Mbps bandwidth cap. Each visit opened the map 600 ms after the daytime Home preview was ready. The times below are medians. The 3D measurement ends when the renderer reports its first ready frame. Full resolution textures can still be in flight.

| Milestone | Previous build | Updated guide |
| --- | ---: | ---: |
| Home preview ready from navigation | 1.58 s | 1.16 s |
| Explore to first 3D frame | 7.89 s | 3.29 s |

Three separate Lighthouse 13.6 mobile runs on the local Home build with an 80 ms server delay scored 98 each. Median largest contentful paint was 2.35 s. Real devices, the production host and hotel connectivity may differ.

## Results on 17 December 2026

The guest's screenshots showed a hosted mobile performance score of 45, LCP of 4.7 seconds, total blocking time of 2,760 ms and a 10.2 second Speed Index. The following measurements use local production builds. The hosted site and physical phones can produce different results.

Three fresh profiles per build in Lighthouse 13.6.0, mobile defaults, headless Chromium 153, software WebGL, night scene, local gzip server and 80 ms delay per response. Each row reports the median.

| Build | Performance | First contentful paint | LCP | Total blocking time | Speed Index | Layout shift |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Previous local build | 60* | 0.92 s | 3.16 s | Timed out* | 4.83 s | 0.00026 |
| New local build with room service | 98 | 0.92 s | 2.29 s | 0 ms | 1.30 s | 0.00026 |

*All three baseline runs exceeded the Lighthouse loading time limit on the software renderer, so the baseline is incomplete and its blocking time is unreliable. All three new runs finished without warnings. Individual LCP values were 2.35, 2.29 and 2.29 seconds. Blocking times were 6, 0 and 0 ms. Only the performance category was remeasured.*

A separate WebKit run at 390 × 844 with WebGPU, reduced motion, 80 ms delay and three fresh sessions per scene measured controls in 231 ms by day and 233 ms at night. The 3D ready signal arrived in 1.93 s by day and 2.22 s at night. This signal measures renderer initialization. Actual GPU completion can be slower, especially on software WebGL, where the ready signal varied from 1.62 to 10.85 seconds. The opening image and controls are available before this signal. The automated checks exercised the worker, the main-thread fallback, camera motion, location tracking, a day/night switch, and recovery without GPU access.

## Hosting

The reported 6.21 s document latency warning did not recur in three public requests to the existing deployment. All three returned HTTP 200 with Vercel cache hits in Mumbai. Time to first byte was 181, 261 and 165 ms. The cause of the earlier delay remains unknown.

The proposed Vercel headers allow short browser reuse of the public HTML, longer reuse for artwork, and immutable caching for content-hashed assets. They exclude the API, service worker and event feed. Check the headers and repeat the mobile audit on the public origin after deployment.

## Running the checks

Build with `npm run build`. Set `WEBKIT` and `CHROMIUM` if the browser executables are in custom locations. For the closest match use the Chromium headless shell for `CHROMIUM`. The startup check uses a signed-out fixture for the service endpoint to isolate network requests. The service tests cover the real application API.

```sh
CHECK_SHEETS=1 EXPECT_THREAD=main DELAY=80 ROUNDS=3 node tests/startup.mjs dist
RENDERER=webgl EXPECT_THREAD=worker DELAY=80 ROUNDS=3 node tests/startup.mjs dist
NO_WORKER=1 EXPECT_THREAD=main ROUNDS=1 node tests/startup.mjs dist
```

The optional Lighthouse harness keeps its dependencies outside the app. Run it in a quiet environment with Node 24 and Chrome installed. It saves three JSON reports in the temporary directory.

```sh
export LH_PREFIX="$(mktemp -d)"
npm install --prefix "$LH_PREFIX" --ignore-scripts --no-audit --no-fund lighthouse@13.6.0
DELAY=80 ROUNDS=3 node tests/lighthouse.mjs dist "$LH_PREFIX/map"
```

# Route toward cooler water

"Where marine life would move" draws one route for the selected sea and year.
Each step goes to the coolest neighboring sea, and the route stops when no
neighbor is cooler. It shows a direction of travel toward cooler surface
water. It is illustrative: not measured ocean currents, not a species-range
model and not a transport simulation.

## Route rule

`coolestNeighborRoute` in `src/data/coolingRoute.ts` applies the rule:

1. Look **only at seas touching the current sea**, using the neighbor pairs
   recorded in `src/data/temperatureRoutes.json`.
2. Keep the neighbors that are **strictly cooler** in the selected year. Equal
   temperatures do not count.
3. Go to the **coolest** of them. A tie goes to the lower region id, so the
   result is deterministic.
4. Repeat from the new sea against its own neighbors, until none is cooler.

The rule never searches globally, never jumps to a sea that does not touch the
current one, and never passes through a warmer sea to reach a colder one. Each
step is strictly cooler, so a route visits at most 102 seas. The values are the
same annual values shown on the map: NOAA history, estimated history for seas
without NOAA coverage, and experimental forecasts for 2026–2030.

The details panel summarises the route:

- **Several steps:** the number of steps, how much cooler the end is than the
  start, the final sea, and each stop with its temperature.
- **One step:** "Cooler water is just one step away, in …", with the difference.
- **No cooler neighbor:** "Already the coolest sea among its neighbors."
- **No neighbors on the map** (Caspian Sea, Sea of Marmara): no route.

Below the summary, "What this could mean for marine life" gives published
context: [Burrows et al. 2014](https://doi.org/10.1038/nature12976) and
[García Molinos et al. 2016](https://doi.org/10.1038/nclimate2769). As waters
warm, species ranges tend to shift toward cooler water, and coastlines can block
these shifts. Range expansions are projected to outnumber contractions, so local
richness rises in many places, while high local extinction rates are projected
in some regions, such as the Indo-Pacific, especially under RCP8.5. Biodiversity
is redistributed more than lost, but invasions make communities more alike. The
site measures temperature only. It predicts no species, and the start or end of a
route is not presented as a loss or gain of species.

The default sea is the Gulf of California. Its 2025 route runs through the North
Pacific, Bering and Chukchi seas to the Arctic Ocean. In some earlier years,
such as 2001 and 2020, it ends in the Sea of Okhotsk instead, so the slider
changes the route visibly.

## Drawn path

The route is drawn with connectors from the versioned geometry in
`src/data/temperatureRoutes.json`. Each connector runs between two water
positions in touching seas, stays inside their polygons and avoids the displayed
Natural Earth 10m land. `routeLegs` chains one connector per step, choosing the
combination with the lowest total proximity score where each step starts at the
position where the previous one ended. Every route that occurs in 1982–2030
chains continuously. If one did not, each step would fall back to its shortest
connector. Paths are split at the 180° meridian.

The map frames the whole route when a sea is selected. Moving the year slider
keeps the camera still unless the new route leaves the view.

The route draws itself once, step by step (0.4–0.7 seconds per step), and then
stays fixed. Stops fade in with their number, name and temperature;
labels move up or down to avoid overlapping close stops. Selecting another sea
or year replays the drawing. With reduced motion the route appears complete
and still. The overlay is SVG in both the WebGL map and the fallback map.

## Geometry limits

There are 149 routable neighbor pairs out of 171 candidates. The 22 missing
pairs stay recorded; some are real land barriers, others narrow straits the
conservative geometry cannot resolve. A missing connector does not prove two
seas are disconnected, and no land shortcut is inserted. Static IHO polygons,
2° NOAA reconstructions and estimated temperatures limit interpretation further.

## Reproduce and verify

```bash
python -m pip install -e './python[forecast]'
PYTHONPATH=python python -m ocean_pipeline.temperature_routes
PYTHONPATH=python python -m ocean_pipeline.temperature_routes --check
PYTHONPATH=python python -m unittest discover -s python/tests -p test_temperature_routes.py -v
npm run check
```

Geometry generation is offline and deterministic, with SHA-256 hashes for input
polygons, displayed land and generator code. Web tests check, for every year,
that each step is strictly cooler and goes to the coolest touching neighbor,
that every route ends where no neighbor is cooler, and that all 100 distinct
routes chain into continuous drawn paths.

# Climate-velocity flow and thermal zones

"Where marine life would move" draws faint particles behind the route. They show
the direction marine life would need to move to stay at the same surface
temperature, and how fast that temperature is moving. This is climate velocity
(Loarie et al. 2009; Burrows et al. 2011, 2014). It is illustrative: not ocean
currents, and not a prediction for any species.

## Data

`src/data/sstGrid.json` holds NOAA ERSSTv6 annual means for every 2° cell,
1982–2025. A cell has a value for a year only when all twelve months are valid,
with months weighted by their number of days: the same rule as the regional
means on the map. A test recomputes every published NOAA regional mean from the
grid and finds the same cells and the same value (within 0.011 °C). Values are
stored in hundredths of a degree; 11,074 cells have at least one complete year.

```bash
python -m pip install -e './python[temperature]'
PYTHONPATH=python python -m ocean_pipeline.sst_grid --cache-dir .cache/ersst
PYTHONPATH=python python -m unittest python/tests/test_sst_grid.py -v
```

`data/geography/sst-grid.manifest.json` records the SHA-256 of all 528 monthly
inputs, the code and the output. Where `netCDF4` cannot be loaded, the files are
read with `h5py` (ERSSTv6 is HDF5).

## Method

All of this runs in the browser, in `src/data/climateVelocity.ts`.

1. **Trend window.** 25 years ending at the selected year; at least 20 at the
   start of the record. So the flow starts in 2001 (1982–2001). Forecast years
   2026–2030 have no per-cell grid and reuse the 2001–2025 flow; the page says so.
2. **Trend.** Least-squares slope of each cell's annual means, in °C per year.
   A cell needs 80% of the window's years.
3. **Gradient.** From each cell's mean temperature over the window, with
   centred differences east–west and north–south (one-sided beside land), in °C
   per km. Longitude distances shrink with the cosine of latitude.
4. **Smoothing.** Trend and mean temperature are each averaged over the cell and
   its water neighbours (3×3) before the gradient and the ratio are taken.
5. **Velocity.** Trend ÷ gradient, in km per year. Where the gradient is almost
   flat the ratio explodes, so the speed is capped at 100 km per year (about 1% of
   cells in 2025).
6. **Direction.** The way that keeps the same temperature: down the gradient,
   toward cooler water, where the sea warms; up the gradient, toward warmer
   water, where it cools. Particles in cooling cells are pale blue; the legend
   explains why.

In 2025 (window 2001–2025) the median speed is 5.4 km per year, and 9% of cells
cool.

## Drawing

- **Particles.** About one per 320 px² of map, on a canvas between the map and
  the route. On screen, speed grows with the square root of km per year. Trails
  fade over a few frames and are cleared when the camera moves.
- **Pausing.** The animation stops while the map is off screen
  (`IntersectionObserver`) or the tab is hidden.
- **Reduced motion.** With reduced motion, and on the map without WebGL, still
  lines with a small arrowhead replace the particles.
- **Default view.** By default the flow is dimmed under the route. "Show flow
  only" shows it at full strength over seas dimmed to slate, without the route.

## Areas losing and receiving thermal conditions

Climate trajectories, as in Burrows et al. 2014. Four seeds per cell follow the
velocity for the length of the trend window, in half-year steps, and stop at a
coast or ice edge.

- **Losing thermal conditions:** the cell's own trajectories leave, and none
  from elsewhere enter it. Its temperatures move away and are not replaced.
- **Receiving thermal conditions:** at least four more trajectories end in the
  cell than leave it. Temperatures from elsewhere arrive and build up.

In 2025 each kind covers about 5% of the sea. Both occur mostly beside coasts
and ice edges. Where the flow leaves a boundary, nothing can enter; where it runs
into one, trajectories stop and accumulate. Losing areas are not concentrated in
the tropics with this 2° grid and a 25-year window.

These zones describe surface temperature only. They are labelled as areas losing
or receiving thermal conditions, never as places that lose or gain species.

## Limits

- **Resolution.** 2° cells smooth coasts, straits and fronts; near land a cell
  mixes water and coast.
- **Surface only.** Trends over 20–25 years include natural variability (for
  example El Niño and the Pacific Decadal Oscillation), not only warming.
- **Uncertain direction.** Where the gradient is weak the direction is uncertain
  and the speed is capped.
- **Not distributions.** Species do not follow surface temperature alone: depth,
  food, habitat, dispersal and currents matter.

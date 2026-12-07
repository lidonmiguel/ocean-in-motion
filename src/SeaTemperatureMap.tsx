import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre resolves its worker next to its own module, which bundling moves:
// emit the worker (with its shared chunk) and point MapLibre at it.
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { MapLibreOverlay } from '@deck.gl/maplibre';
import { GeoJsonLayer, PathLayer, SolidPolygonLayer } from '@deck.gl/layers';
import {
  loadMapGeometry,
  loadSstGrid,
  loadTemperatureNetwork,
  type MapGeometry
} from './data/mapAssets';
import {
  thermalZones,
  velocityField,
  velocityWindow,
  type SstGrid
} from './data/climateVelocity';
import { emptyPolygonMesh, meshRings, type PolygonMesh } from './data/polygonMesh';
import { FlowCanvas, StaticFlow, ThermalZones } from './FlowLayer';
import { useReducedMotion } from './flowStyle';
import {
  formatTemperature,
  recordsByYear,
  temperatureColor,
  temperatureScalePosition,
  type SeaFeature
} from './data/seaTemperatures';
import { routeLegs, wrapLongitude } from './data/coolingRoute';
import type { CoolingNetwork, Position } from './data/routeNetwork';
import { RouteOverlay, type RouteStop } from './RouteOverlay';

const emptyAreas: MapGeometry['seaAreas'] = {
  type: 'FeatureCollection',
  features: []
};
// Map surfaces: slate water behind the data, neutral grey land, seams in the
// background colour so neighboring seas stay distinct, a light outline for
// estimated regions and a dark-then-white ring for the selection.
const COLORS = {
  background: '#10202b',
  land: [52, 53, 55, 255] as [number, number, number, number],
  seam: [16, 32, 43, 255] as [number, number, number, number],
  estimated: [175, 185, 192, 230] as [number, number, number, number],
  ringDark: [16, 32, 43, 255] as [number, number, number, number],
  ringLight: [255, 255, 255, 255] as [number, number, number, number]
};
/**
 * With the flow shown alone, seas keep only a dim slate lightness, so the
 * particles carry the view without the temperature colours competing.
 */
const dimmedColor = (celsius: number): [number, number, number, number] => {
  const t = temperatureScalePosition(celsius);
  return [
    Math.round(24 + 26 * t),
    Math.round(38 + 28 * t),
    Math.round(48 + 28 * t),
    255
  ];
};
const rgb = (color: readonly number[]) => `rgb(${color.slice(0, 3).join(',')})`;
const isEstimated = (record: import('./data/seaTemperatures').TemperatureRecord) =>
  record.method === 'estimated' || record.forecastBasis === 'estimated-history';

const svgPosition = (lon: number, lat: number): [number, number] => [
  ((lon + 180) / 360) * 1200,
  ((90 - lat) / 180) * 600
];

function boundsForRoute(legs: Position[][]): maplibregl.LngLatBoundsLike {
  const points = legs.flat().map(([lon, lat]) => [wrapLongitude(lon), lat]);
  const lons = points.map((point) => point[0]);
  const south = Math.max(-82, Math.min(...points.map((point) => point[1])));
  const north = Math.min(82, Math.max(...points.map((point) => point[1])));
  // A route across the 180° seam keeps the whole width in view.
  const crosses = legs.some((leg) =>
    leg.some((point, i) => i > 0 && Math.abs(wrapLongitude(point[0]) - wrapLongitude(leg[i - 1][0])) > 180)
  );
  return crosses
    ? [
        [-179.5, south],
        [179.5, north]
      ]
    : [
        [Math.min(...lons), south],
        [Math.max(...lons), north]
      ];
}

/** On screen, every step of a route should be at least this long. */
const MIN_LEG_PX = 60;
const MAX_ROUTE_ZOOM = 6;

/** Straight-line length of the shortest leg, in Web Mercator units (world = 1). */
function shortestLeg(legs: Position[][]): number {
  return Math.min(
    ...legs.map((leg) => {
      const a = maplibregl.MercatorCoordinate.fromLngLat(leg[0] as [number, number]);
      const b = maplibregl.MercatorCoordinate.fromLngLat(leg.at(-1) as [number, number]);
      const dx = Math.abs(a.x - b.x);
      return Math.hypot(Math.min(dx, 1 - dx), a.y - b.y);
    })
  );
}

/** Zoom at which a Mercator length spans the given pixels (512 px world at zoom 0). */
const zoomForLength = (length: number, pixels: number) =>
  length > 0 ? Math.log2(pixels / (length * 512)) : MAX_ROUTE_ZOOM;

const TRANSPARENT: [number, number, number, number] = [0, 0, 0, 0];

/** A triangulated mesh in the binary form deck.gl draws without work. */
function meshData(mesh: PolygonMesh) {
  return {
    length: mesh.polygonStarts.length - 1,
    startIndices: mesh.polygonStarts,
    attributes: {
      getPolygon: { value: mesh.positions, size: 2 },
      indices: mesh.indices
    }
  };
}

function ringPath(ring: number[][]): string {
  return (
    ring
      .map(([lon, lat], index) => {
        const [x, y] = svgPosition(lon, lat);
        return `${index ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join('') + 'Z'
  );
}

function geometryPath(geometry: SeaFeature['geometry']): string {
  const polygons =
    geometry.type === 'Polygon'
      ? [geometry.coordinates as number[][][]]
      : (geometry.coordinates as number[][][][]);
  return polygons.flatMap((polygon) => polygon.map(ringPath)).join('');
}

function boundsForArea(area: SeaFeature): maplibregl.LngLatBoundsLike {
  const polygons =
    area.geometry.type === 'Polygon'
      ? [area.geometry.coordinates as number[][][]]
      : (area.geometry.coordinates as number[][][][]);
  const points = polygons.flatMap((polygon) => polygon.flat());
  const south = Math.max(-82, Math.min(...points.map((point) => point[1])));
  const north = Math.min(82, Math.max(...points.map((point) => point[1])));

  // These areas cross the 180° meridian or span every longitude. Keep the
  // world in view and focus on their latitude instead of cutting them in half.
  if (
    points.some((point) => point[0] <= -179) &&
    points.some((point) => point[0] >= 179)
  ) {
    return [
      [-179.5, south],
      [179.5, north]
    ];
  }
  return [
    [Math.min(...points.map((point) => point[0])), south],
    [Math.max(...points.map((point) => point[0])), north]
  ];
}


export function SeaTemperatureMap({
  year,
  selectedAreaId,
  onSelectArea,
  worldViewKey,
  values,
  forecastMode = false,
  route = [],
  showRoute = false,
  flow = 'off',
  showZones = false
}: {
  year: number;
  selectedAreaId: string | null;
  onSelectArea: (id: string) => void;
  worldViewKey: number;
  values?: Map<string, import('./data/seaTemperatures').TemperatureRecord>;
  forecastMode?: boolean;
  /** The selected sea's route toward cooler water, start first. */
  route?: RouteStop[];
  showRoute?: boolean;
  /** Climate-velocity particles: dimmed under the route, or shown alone. */
  flow?: 'off' | 'dim' | 'full';
  /** Areas losing and receiving thermal conditions, from the same field. */
  showZones?: boolean;
}) {
  const [geometry, setGeometry] = useState<MapGeometry>();
  const [network, setNetwork] = useState<CoolingNetwork>();
  const [geometryError, setGeometryError] = useState(false);
  const [routeError, setRouteError] = useState(false);
  const [grid, setGrid] = useState<SstGrid>();
  const [flowError, setFlowError] = useState(false);
  const reducedMotion = useReducedMotion();
  const [retry, setRetry] = useState(0);
  const seaAreas = geometry?.seaAreas ?? emptyAreas;
  const seaMesh = geometry?.seaMesh ?? emptyPolygonMesh;
  const land = geometry?.land ?? emptyPolygonMesh;
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const overlay = useRef<MapLibreOverlay | null>(null);
  const [ready, setReady] = useState(false);
  // The live map, kept in state so the route overlay can project during render.
  const [liveMap, setLiveMap] = useState<maplibregl.Map | null>(null);
  const [fallback, setFallback] = useState(false);
  const [hover, setHover] = useState<{
    x: number;
    y: number;
    id: string;
    name: string;
  } | null>(null);
  // The first view frames the selection and its route once the route is known.
  const fitted = useRef<{
    area: string | null;
    withRoute: boolean;
    legs: Position[][];
  } | null>(null);
  const [viewTick, setViewTick] = useState(0);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const records = values ?? recordsByYear.get(year)!;
  const routeKey = route.map((stop) => stop.id).join('>');
  const legs = useMemo(
    () =>
      showRoute && network && routeKey.includes('>')
        ? routeLegs(routeKey.split('>'), network)
        : [],
    [showRoute, network, routeKey]
  );

  const flowWindow = grid ? velocityWindow(year, grid.startYear, grid.endYear) : null;
  const field = useMemo(
    () =>
      grid && flowWindow
        ? velocityField(grid, flowWindow)
        : null,
    // The field depends only on the window's years.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [grid, flowWindow?.start, flowWindow?.end]
  );
  // Trajectories take a few hundred milliseconds: keep the slider responsive.
  const zoneField = useDeferredValue(flow !== 'off' && showZones ? field : null);
  const zones = useMemo(() => (zoneField ? thermalZones(zoneField) : null), [zoneField]);
  const drawRoute = flow !== 'full';

  const coast = useMemo(
    () =>
      fallback
        ? meshRings(land).map(ringPath).join('')
        : '',
    [fallback, land]
  );

  useEffect(() => {
    let active = true;
    loadMapGeometry()
      .then((value) => {
        if (active) {
          setGeometry(value);
          setGeometryError(false);
        }
      })
      .catch(() => {
        if (active) setGeometryError(true);
      });
    return () => {
      active = false;
    };
  }, [retry]);

  useEffect(() => {
    if (!showRoute || (!ready && !fallback)) return;
    let active = true;
    loadTemperatureNetwork()
      .then((value) => {
        if (active) {
          setNetwork(value);
          setRouteError(false);
        }
      })
      .catch(() => {
        if (active) setRouteError(true);
      });
    return () => {
      active = false;
    };
  }, [showRoute, ready, fallback, retry]);

  useEffect(() => {
    if (flow === 'off' || (!ready && !fallback)) return;
    let active = true;
    loadSstGrid()
      .then((value) => {
        if (active) {
          setGrid(value);
          setFlowError(false);
        }
      })
      .catch(() => {
        if (active) setFlowError(true);
      });
    return () => {
      active = false;
    };
  }, [flow, ready, fallback, retry]);

  useEffect(() => {
    if (!container.current || fallback || !geometry) return;
    let instance: maplibregl.Map;
    try {
      maplibregl.setWorkerUrl(maplibreWorkerUrl);
      instance = new maplibregl.Map({
        container: container.current,
        style: {
          version: 8,
          sources: {},
          layers: [
            {
              id: 'ocean',
              type: 'background',
              paint: { 'background-color': COLORS.background }
            }
          ]
        },
        center: [0, 0],
        zoom: 0,
        minZoom: -0.5,
        maxZoom: 9,
        renderWorldCopies: false,
        attributionControl: false
      });
    } catch {
      const frame = requestAnimationFrame(() => setFallback(true));
      return () => cancelAnimationFrame(frame);
    }
    const deckOverlay = new MapLibreOverlay({ interleaved: false, layers: [] });
    instance.addControl(deckOverlay);
    instance.addControl(
      new maplibregl.NavigationControl({ showCompass: false }),
      'top-right'
    );
    map.current = instance;
    overlay.current = deckOverlay;
    // Re-project the route overlay as the camera moves, at most once a frame.
    let pending = 0;
    const syncView = () => {
      if (pending) return;
      pending = requestAnimationFrame(() => {
        pending = 0;
        const box = instance.getContainer();
        setSize({ width: box.clientWidth, height: box.clientHeight });
        setViewTick((tick) => tick + 1);
      });
    };
    instance.on('move', syncView);
    instance.on('resize', syncView);
    const frame = requestAnimationFrame(() => {
      setLiveMap(instance);
      setReady(true);
      syncView();
    });
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(pending);
      instance.remove();
      setLiveMap(null);
      map.current = null;
      overlay.current = null;
    };
  }, [fallback, geometry]);

  // The first view is the selection's; the world view comes on request.
  useEffect(() => {
    if (!ready || !map.current || worldViewKey === 0) return;
    map.current.fitBounds(
      [
        [-179.5, -82],
        [179.5, 82]
      ],
      { padding: 16, duration: 500 }
    );
  }, [ready, worldViewKey]);

  // Frame the selection, or its whole route when one is drawn. A route arriving
  // late refits once; a new route for another year refits only if it leaves the view.
  useEffect(() => {
    if (!ready || !map.current) return;
    // Wait for the route on first load, so the camera moves only once.
    if (!fitted.current && showRoute && !network && !routeError) return;
    const instance = map.current;
    const withRoute = showRoute && legs.length > 0;
    const last = fitted.current;
    if (last && last.area === selectedAreaId) {
      if (!withRoute || (last.withRoute && last.legs === legs)) return;
      if (last.withRoute) {
        const box = instance.getContainer();
        const inView = legs.flat().every(([lon, lat]) => {
          const { x, y } = instance.project([wrapLongitude(lon), lat]);
          return x >= 0 && y >= 0 && x <= box.clientWidth && y <= box.clientHeight;
        });
        if (inView) {
          fitted.current = { area: selectedAreaId, withRoute, legs };
          return;
        }
      }
    }
    const area = seaAreas.features.find(
      (item) => item.properties.id === selectedAreaId
    );
    if (!area) return;
    fitted.current = { area: selectedAreaId, withRoute, legs };
    // The first view appears in place; later moves glide so the change is clear.
    const duration = last ? 550 : 0;
    if (!withRoute) {
      instance.fitBounds(boundsForArea(area), { padding: 55, maxZoom: 3.8, duration });
      return;
    }
    const camera = instance.cameraForBounds(boundsForRoute(legs), {
      padding: 70,
      maxZoom: 3.8
    });
    if (!camera) return;
    // Zoom in further if the shortest step would be too short to see its arrow.
    const zoom = Math.min(
      MAX_ROUTE_ZOOM,
      Math.max(camera.zoom ?? 0, zoomForLength(shortestLeg(legs), MIN_LEG_PX))
    );
    instance.easeTo({ ...camera, zoom, duration });
  }, [ready, selectedAreaId, seaAreas, showRoute, legs, network, routeError]);

  useEffect(() => {
    if (!ready && !fallback) return;
    // Seas and land arrive triangulated, so deck.gl only uploads them.
    const seaOf = (polygon: number) =>
      seaAreas.features[seaMesh.polygonFeatures[polygon]];
    const hoverSea = (polygon: number) => {
      const sea = polygon >= 0 ? seaOf(polygon) : undefined;
      return sea && records.has(sea.properties.id) ? sea : undefined;
    };
    const seaLayer = new SolidPolygonLayer({
      id: 'sea-temperature',
      data: meshData(seaMesh),
      _normalize: false,
      filled: true,
      extruded: false,
      pickable: true,
      getFillColor: (_: unknown, { index }: { index: number }) => {
        const record = records.get(seaOf(index).properties.id);
        if (!record) return TRANSPARENT;
        return flow === 'full'
          ? dimmedColor(record.celsius)
          : temperatureColor(record.celsius);
      },
      updateTriggers: { getFillColor: [records, flow] },
      onHover: (info) => {
        const sea = hoverSea(info.index);
        setHover(
          sea
            ? { x: info.x, y: info.y, id: sea.properties.id, name: sea.properties.name }
            : null
        );
      },
      onClick: (info) => {
        const sea = hoverSea(info.index);
        if (sea) onSelectArea(sea.properties.id);
      }
    });
    const seamStyle = (ring: number) =>
      records.get(seaAreas.features[seaMesh.ringFeatures[ring]].properties.id);
    const seamLayer = new PathLayer({
      id: 'sea-seams',
      data: {
        length: seaMesh.ringStarts.length - 1,
        startIndices: seaMesh.ringStarts,
        attributes: { getPath: { value: seaMesh.positions, size: 2 } }
      },
      _pathType: 'open',
      pickable: false,
      getColor: (_: unknown, { index }: { index: number }) => {
        const record = seamStyle(index);
        if (!record) return TRANSPARENT;
        return isEstimated(record) ? COLORS.estimated : COLORS.seam;
      },
      getWidth: (_: unknown, { index }: { index: number }) => {
        const record = seamStyle(index);
        return record && isEstimated(record) ? 1.5 : 0.6;
      },
      widthUnits: 'pixels',
      updateTriggers: { getColor: [records], getWidth: [records] }
    });
    const landLayer = new SolidPolygonLayer({
      id: 'land-cover',
      data: meshData(land),
      _normalize: false,
      filled: true,
      extruded: false,
      getFillColor: COLORS.land,
      parameters: { depthTest: false },
      pickable: true,
      onHover: () => setHover(null)
    });
    const selectedFeatures = seaAreas.features.filter(
      (item) => item.properties.id === selectedAreaId
    );
    const selectionLayers = [
      ['selected-ring-dark', COLORS.ringDark, 5],
      ['selected-ring-light', COLORS.ringLight, 2]
    ].map(
      ([id, color, width]) =>
        new GeoJsonLayer({
          id: id as string,
          data: selectedFeatures,
          filled: false,
          stroked: true,
          getLineColor: color as [number, number, number, number],
          getLineWidth: width as number,
          lineWidthUnits: 'pixels',
          parameters: { depthTest: false },
          pickable: false
        })
    );
    if (ready)
      overlay.current?.setProps({
        layers: [seaLayer, seamLayer, landLayer, ...selectionLayers]
      });
  }, [ready, fallback, records, selectedAreaId, onSelectArea, seaAreas, seaMesh, land, flow]);

  const projectLive = (point: Position): [number, number] => {
    const { x, y } = liveMap!.project(point);
    return [x, y];
  };

  return (
    <div className="map-wrap">
      {!geometry && (
        <div
          className="map-load-note"
          role={geometryError ? 'alert' : 'status'}
        >
          {geometryError ? 'Map data could not be loaded.' : 'Loading map…'}
          {geometryError && (
            <button
              type="button"
              onClick={() => setRetry((value) => value + 1)}
            >
              Retry map
            </button>
          )}
        </div>
      )}
      {flowError && flow !== 'off' && (
        <div className="map-load-note" role="alert">
          The flow could not be drawn. The temperature map remains available.
          <button type="button" onClick={() => setRetry((value) => value + 1)}>
            Retry flow
          </button>
        </div>
      )}
      {routeError && showRoute && (
        <div className="map-load-note" role="alert">
          The route could not be drawn. The temperature map remains available.
          <button type="button" onClick={() => setRetry((value) => value + 1)}>
            Retry route
          </button>
        </div>
      )}
      <div
        ref={container}
        className="map-canvas"
        // Own this layout inline: MapLibre's lazy CSS sets position: relative,
        // which otherwise collapses this empty container to zero height.
        style={{
          position: 'absolute',
          inset: 0,
          display: fallback ? 'none' : undefined
        }}
        role="img"
        aria-label={`${forecastMode ? 'Experimental temperature forecast' : 'Mean temperature'} · annual surface values for ${year}, by sea and ocean. Select a region to see its history.`}
      />
      {ready && !fallback && field && flow !== 'off' && liveMap && size.width > 0 && (
        <>
          {(zones || reducedMotion) && (
            <svg
              className="flow-layer"
              width={size.width}
              height={size.height}
              viewBox={`0 0 ${size.width} ${size.height}`}
            >
              {zones && zoneField && (
                <ThermalZones field={zoneField} zones={zones} project={projectLive} />
              )}
              {reducedMotion && (
                <StaticFlow
                  field={field}
                  project={projectLive}
                  dimmed={flow === 'dim'}
                  spacing={liveMap.getZoom() > 3 ? 2 : 4}
                />
              )}
            </svg>
          )}
          {!reducedMotion && (
            <FlowCanvas
              field={field}
              project={projectLive}
              unproject={(x, y) => {
                const { lng, lat } = liveMap.unproject([x, y]);
                return [lng, lat];
              }}
              degreesPerPixel={360 / (512 * 2 ** liveMap.getZoom())}
              width={size.width}
              height={size.height}
              viewKey={viewTick}
              dimmed={flow === 'dim'}
            />
          )}
        </>
      )}
      {ready && !fallback && drawRoute && legs.length > 0 && liveMap && size.width > 0 && (
        <svg
          className="route-layer"
          width={size.width}
          height={size.height}
          viewBox={`0 0 ${size.width} ${size.height}`}
        >
          <RouteOverlay
            key={routeKey}
            legs={legs}
            stops={route}
            project={projectLive}
            width={size.width}
            height={size.height}
          />
        </svg>
      )}
      {fallback && (
        <div className="fallback-map">
          <svg
            viewBox="0 0 1200 600"
            role="img"
            aria-label={`Map of surface temperatures by region in ${year}`}
          >
            <rect width="1200" height="600" fill={COLORS.background} />
            {seaAreas.features
              .filter((item) => records.has(item.properties.id))
              .map((item) => (
                <path
                  key={item.properties.id}
                  d={geometryPath(item.geometry)}
                  fill={rgb(
                    flow === 'full'
                      ? dimmedColor(records.get(item.properties.id)!.celsius)
                      : temperatureColor(records.get(item.properties.id)!.celsius)
                  )}
                  fillRule="evenodd"
                  stroke={rgb(
                    isEstimated(records.get(item.properties.id)!)
                      ? COLORS.estimated
                      : COLORS.seam
                  )}
                  strokeWidth={
                    isEstimated(records.get(item.properties.id)!) ? 1.2 : 0.5
                  }
                  onClick={() => onSelectArea(item.properties.id)}
                >
                  <title>{`${item.properties.name}: ${formatTemperature(records.get(item.properties.id)!)}`}</title>
                </path>
              ))}
            <path d={coast} fill={rgb(COLORS.land)} fillRule="evenodd" />
            {seaAreas.features
              .filter((item) => item.properties.id === selectedAreaId)
              .flatMap((item) =>
                [
                  [COLORS.ringDark, 4],
                  [COLORS.ringLight, 1.6]
                ].map(([color, width], index) => (
                  <path
                    key={`${item.properties.id}-ring-${index}`}
                    d={geometryPath(item.geometry)}
                    fill="none"
                    stroke={rgb(color as number[])}
                    strokeWidth={width as number}
                    pointerEvents="none"
                  />
                ))
              )}
            {field && flow !== 'off' && (
              <>
                {zones && zoneField && (
                  <ThermalZones
                    field={zoneField}
                    zones={zones}
                    project={([lon, lat]) => svgPosition(lon, lat)}
                  />
                )}
                <StaticFlow
                  field={field}
                  project={([lon, lat]) => svgPosition(lon, lat)}
                  dimmed={flow === 'dim'}
                />
              </>
            )}
            {drawRoute && legs.length > 0 && (
              <RouteOverlay
                key={routeKey}
                legs={legs}
                stops={route}
                project={([lon, lat]) => svgPosition(lon, lat)}
                width={1200}
                height={600}
              />
            )}
          </svg>
          <div className="fallback-note">
            Simplified view without WebGL2. Click a region or find it by name.
          </div>
        </div>
      )}
      {hover && records.get(hover.id) && (
        <div
          className="map-tooltip"
          style={{ left: hover.x + 14, top: hover.y + 14 }}
        >
          <strong>{hover.name}</strong>
          <span>
            {formatTemperature(records.get(hover.id)!)} · {year}
          </span>
          <span>
            {forecastMode
              ? records.get(hover.id)!.forecastBasis === 'estimated-history'
                ? 'Forecast based on estimated history; no local validation'
                : 'Experimental forecast; not future NOAA data'
              : records.get(hover.id)!.method === 'estimated'
                ? 'Estimate from nearby regions; no local NOAA cells'
                : `Mean of ${records.get(hover.id)!.cells} NOAA cells at 2° resolution`}
          </span>
        </div>
      )}
    </div>
  );
}

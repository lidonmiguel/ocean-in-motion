import { useEffect, useId, useMemo, useRef } from 'react';
import { FLOW_COLORS } from './flowStyle';
import {
  MAX_SPEED_KM_YEAR,
  cellBounds,
  sampleVelocity,
  streamlines,
  type ThermalZones as Zones,
  type VelocityField
} from './data/climateVelocity';
import type { Position } from './data/routeNetwork';

type Project = (point: Position) => [number, number];

type Particle = { lon: number; lat: number; age: number; life: number };

/**
 * Animated particles along the climate-velocity field, with fading trails.
 * Faster shifts move faster on screen (square root of km/year). The animation
 * stops while the map is off screen or the tab is hidden.
 */
export function FlowCanvas({
  field,
  project,
  unproject,
  degreesPerPixel,
  width,
  height,
  viewKey,
  dimmed
}: {
  field: VelocityField;
  project: Project;
  unproject: (x: number, y: number) => Position;
  /** Longitude degrees per screen pixel at the current zoom. */
  degreesPerPixel: number;
  width: number;
  height: number;
  /** Changes whenever the camera moves, to drop trails drawn for the old view. */
  viewKey: number;
  dimmed: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef({ field, project, unproject, degreesPerPixel, width, height });
  useEffect(() => {
    live.current = { field, project, unproject, degreesPerPixel, width, height };
  });

  // A camera move leaves old trails in the wrong place: clear them.
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    context?.clearRect(0, 0, width, height);
  }, [viewKey, width, height, field]);

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext('2d');
    if (!element || !context) return;
    const particles: Particle[] = [];
    const spawn = (particle: Particle) => {
      const { field: current, unproject: toMap, width: w, height: h } = live.current;
      for (let attempt = 0; attempt < 6; attempt++) {
        const [lon, lat] = toMap(Math.random() * w, Math.random() * h);
        if (Number.isFinite(lon) && sampleVelocity(current, lon, lat)) {
          particle.lon = lon;
          particle.lat = lat;
          break;
        }
      }
      particle.age = 0;
      particle.life = 50 + Math.floor(Math.random() * 60);
    };
    let frame = 0;
    let visible = true;
    const tick = () => {
      frame = 0;
      if (!visible || document.hidden) return;
      const { field: current, project: toScreen, degreesPerPixel: scale, width: w, height: h } =
        live.current;
      const target = Math.min(3200, Math.round((w * h) / 320));
      while (particles.length < target) {
        const particle = { lon: 0, lat: 0, age: 0, life: 0 };
        spawn(particle);
        particle.age = Math.floor(Math.random() * particle.life);
        particles.push(particle);
      }
      particles.length = Math.min(particles.length, target);
      // Fade what is already drawn, so each particle leaves a short trail.
      context.globalCompositeOperation = 'destination-in';
      context.fillStyle = 'rgba(0, 0, 0, 0.9)';
      context.fillRect(0, 0, w, h);
      context.globalCompositeOperation = 'source-over';
      context.lineWidth = 1.2;
      context.lineCap = 'round';
      for (const cooling of [false, true]) {
        context.beginPath();
        context.strokeStyle = cooling ? FLOW_COLORS.cooling : FLOW_COLORS.warming;
        for (const particle of particles) {
          if (particle.age === -1) continue;
          const sample = sampleVelocity(current, particle.lon, particle.lat);
          if (!sample) {
            particle.age = -1;
            continue;
          }
          if (sample.cooling !== cooling) continue;
          const speed = Math.hypot(sample.u, sample.v);
          const pixels =
            speed < 0.01
              ? 0
              : 0.3 + 1.7 * Math.sqrt(Math.min(speed, MAX_SPEED_KM_YEAR) / MAX_SPEED_KM_YEAR);
          const cos = Math.max(0.05, Math.cos((particle.lat * Math.PI) / 180));
          const lon = particle.lon + (pixels * scale * sample.u) / (speed || 1);
          const lat = particle.lat + (pixels * scale * cos * sample.v) / (speed || 1);
          const [x0, y0] = toScreen([particle.lon, particle.lat]);
          const [x1, y1] = toScreen([lon, lat]);
          if (Math.abs(x1 - x0) < 20) {
            context.moveTo(x0, y0);
            context.lineTo(x1, y1);
          }
          particle.lon = lon;
          particle.lat = lat;
          particle.age++;
        }
        context.stroke();
      }
      for (const particle of particles)
        if (particle.age === -1 || particle.age > particle.life) spawn(particle);
      frame = requestAnimationFrame(tick);
    };
    const start = () => {
      if (!frame && visible && !document.hidden) frame = requestAnimationFrame(tick);
    };
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? undefined
        : new IntersectionObserver(([entry]) => {
            visible = entry.isIntersecting;
            start();
          });
    observer?.observe(element);
    document.addEventListener('visibilitychange', start);
    start();
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      document.removeEventListener('visibilitychange', start);
    };
  }, []);

  return (
    <canvas
      ref={canvas}
      className={`flow-canvas${dimmed ? ' flow-dimmed' : ''}`}
      width={width}
      height={height}
      aria-hidden="true"
    />
  );
}

/** Lines with a small head at their downstream end, as one path per colour. */
function linePaths(lines: ReturnType<typeof streamlines>, project: Project) {
  const paths = { warming: '', cooling: '' };
  for (const line of lines) {
    const points = line.points.map(project);
    let d = '';
    for (let i = 0; i < points.length; i++) {
      const [x, y] = points[i];
      // Break the line where it jumps across the 180° seam.
      const jump = i > 0 && Math.abs(x - points[i - 1][0]) > 40;
      d += `${i === 0 || jump ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    }
    const [x1, y1] = points.at(-1)!;
    const [x0, y0] = points.at(-2)!;
    const angle = Math.atan2(y1 - y0, x1 - x0);
    if (Math.hypot(x1 - x0, y1 - y0) < 40)
      for (const side of [-1, 1]) {
        const a = angle + Math.PI - side * 0.5;
        d += `M${x1.toFixed(1)},${y1.toFixed(1)}L${(x1 + 4 * Math.cos(a)).toFixed(1)},${(y1 + 4 * Math.sin(a)).toFixed(1)}`;
      }
    paths[line.cooling ? 'cooling' : 'warming'] += d;
  }
  return paths;
}

/**
 * The field as still lines: for reduced motion and for the map without WebGL.
 */
export function StaticFlow({
  field,
  project,
  dimmed,
  spacing = 4
}: {
  field: VelocityField;
  project: Project;
  dimmed: boolean;
  spacing?: number;
}) {
  const lines = useMemo(() => streamlines(field, spacing), [field, spacing]);
  const paths = linePaths(lines, project);
  return (
    <g className={`static-flow${dimmed ? ' flow-dimmed' : ''}`} aria-hidden="true">
      <path d={paths.warming} className="static-flow-warming" />
      <path d={paths.cooling} className="static-flow-cooling" />
    </g>
  );
}

/** Pattern swatches shared by the map and the legend. */
export function ZonePatterns({ prefix }: { prefix: string }) {
  return (
    <defs>
      <pattern
        id={`${prefix}-losing`}
        width="7"
        height="7"
        patternUnits="userSpaceOnUse"
        patternTransform="rotate(45)"
      >
        <rect width="7" height="7" className="zone-backing" />
        <line x1="0" y1="0" x2="0" y2="7" className="zone-hatch" />
      </pattern>
      <pattern id={`${prefix}-receiving`} width="6" height="6" patternUnits="userSpaceOnUse">
        <rect width="6" height="6" className="zone-backing" />
        <circle cx="3" cy="3" r="1.4" className="zone-dot" />
      </pattern>
    </defs>
  );
}

/**
 * Areas losing (hatched) and receiving (dotted) thermal conditions, from the
 * field's climate trajectories. One path per kind, so it stays cheap to redraw.
 */
export function ThermalZones({
  field,
  zones,
  project
}: {
  field: VelocityField;
  zones: Zones;
  project: Project;
}) {
  const prefix = useId().replace(/:/g, '');
  const paths = { losing: '', receiving: '' };
  zones.forEach((zone, cell) => {
    if (!zone) return;
    const [[west, south], [east, north]] = cellBounds(field, cell);
    const [x0, y0] = project([west, north]);
    const [x1, y1] = project([east, south]);
    if (x1 < x0) return;
    paths[zone < 0 ? 'losing' : 'receiving'] +=
      `M${x0.toFixed(1)},${y0.toFixed(1)}H${x1.toFixed(1)}V${y1.toFixed(1)}H${x0.toFixed(1)}Z`;
  });
  return (
    <g className="thermal-zones" aria-hidden="true">
      <ZonePatterns prefix={prefix} />
      <path d={paths.losing} fill={`url(#${prefix}-losing)`} className="zone-losing" />
      <path d={paths.receiving} fill={`url(#${prefix}-receiving)`} className="zone-receiving" />
    </g>
  );
}

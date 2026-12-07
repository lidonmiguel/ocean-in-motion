import { useId } from 'react';
import { splitAtSeam, wrapLongitude } from './data/coolingRoute';
import type { Position } from './data/routeNetwork';
import { temperatureColor } from './data/seaTemperatures';

export type RouteStop = { id: string; name: string; celsius: number };

const LABEL_CHAR_WIDTH = 7.4;
const LABEL_HEIGHT = 24;

type Box = { x: number; y: number; w: number; h: number };
const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Place each label beside its stop, on the right when it fits, stepping up or
 * down past labels and dots already placed so close stops stay readable.
 */
function placeLabels(
  points: [number, number][],
  widths: number[],
  width: number,
  height: number
): Box[] {
  const dots = points.map(([x, y]) => ({ x: x - 8, y: y - 8, w: 16, h: 16 }));
  const placed: Box[] = [];
  const step = LABEL_HEIGHT + 4;
  const clampY = (y: number) => Math.max(4, Math.min(height - LABEL_HEIGHT - 4, y));
  points.forEach(([x, y], index) => {
    const w = widths[index];
    const sides = x + 14 + w > width ? [x - 14 - w] : [x + 14, x - 14 - w];
    const candidates = [0, 1, -1, 2, -2, 3, -3].flatMap((shift) =>
      sides.map((left) => ({
        x: Math.max(4, Math.min(width - w - 4, left)),
        y: clampY(y - LABEL_HEIGHT / 2 + shift * step),
        w,
        h: LABEL_HEIGHT
      }))
    );
    const free = (box: Box) =>
      !placed.some((other) => overlaps(box, other)) &&
      !dots.some((dot, other) => other !== index && overlaps(box, dot));
    placed.push(candidates.find(free) ?? candidates[0]);
  });
  return placed;
}

/**
 * The selected sea's route toward cooler water, drawn once and then held.
 * Remount it (React key) to replay the drawing; reduced motion shows it whole.
 */
export function RouteOverlay({
  legs,
  stops,
  project,
  width,
  height
}: {
  legs: Position[][];
  stops: RouteStop[];
  project: (point: Position) => [number, number];
  width: number;
  height: number;
}) {
  const base = useId().replace(/:/g, '');
  if (!legs.length || stops.length !== legs.length + 1) return null;

  const legDuration = Math.min(700, Math.max(400, 1500 / legs.length));
  const toD = (path: Position[]) =>
    splitAtSeam(path)
      .map(
        (piece) =>
          'M' +
          piece
            .map((point) => project(point).map((v) => v.toFixed(1)).join(','))
            .join('L')
      )
      .join('');
  const legPaths = legs.map(toD);
  const anchor = (point: Position) =>
    project([wrapLongitude(point[0]), point[1]]);
  const stopPoints = [legs[0][0], ...legs.map((leg) => leg.at(-1)!)].map(anchor);
  const labels = stops.map(
    (stop, index) =>
      `${index + 1}. ${stop.name}, ${stop.celsius.toFixed(1).replace('-', '−')} °C`
  );
  const boxes = placeLabels(
    stopPoints,
    labels.map((label) => label.length * LABEL_CHAR_WIDTH + 14),
    width,
    height
  );

  return (
    <g className="route-overlay" aria-hidden="true">
      <defs>
        <marker
          id={`${base}-arrow`}
          viewBox="0 0 10 10"
          refX="5"
          refY="5"
          markerWidth="4"
          markerHeight="4"
          orient="auto-start-reverse"
        >
          <path d="M0,0L10,5L0,10z" className="route-arrow" />
        </marker>
        {legPaths.map((d, index) => (
          <mask key={index} id={`${base}-reveal-${index}`} maskUnits="userSpaceOnUse">
            <path
              d={d}
              pathLength={1}
              className="route-reveal"
              style={{
                animationDuration: `${legDuration}ms`,
                animationDelay: `${index * legDuration}ms`
              }}
            />
          </mask>
        ))}
      </defs>
      {legPaths.map((d, index) => (
        <g key={index} mask={`url(#${base}-reveal-${index})`}>
          <path d={d} className="route-casing" />
          <path d={d} className="route-line" markerEnd={`url(#${base}-arrow)`} />
        </g>
      ))}
      {stops.map((stop, index) => {
        const [x, y] = stopPoints[index];
        const label = labels[index];
        const { x: labelX, y: labelY, w: labelWidth } = boxes[index];
        return (
          <g
            key={stop.id}
            className="route-stop"
            style={{ animationDelay: `${index * legDuration}ms` }}
          >
            <circle
              cx={x}
              cy={y}
              r={6}
              fill={`rgb(${temperatureColor(stop.celsius).slice(0, 3).join(',')})`}
            />
            <rect
              x={labelX}
              y={labelY}
              width={labelWidth}
              height={LABEL_HEIGHT}
              rx={4}
              className="route-label-box"
            />
            <text x={labelX + 7} y={labelY + 17} className="route-label">
              {label}
            </text>
          </g>
        );
      })}
    </g>
  );
}

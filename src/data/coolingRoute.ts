import neighborPairs from 'virtual:sea-neighbors';
import type { CoolingNetwork, Position } from './routeNetwork';

type Values = ReadonlyMap<string, { celsius: number }>;

/** Seas that touch, by water, in both directions. */
export const neighbors = new Map<string, string[]>();
for (const [a, b] of neighborPairs) {
  neighbors.set(a, [...(neighbors.get(a) ?? []), b]);
  neighbors.set(b, [...(neighbors.get(b) ?? []), a]);
}

/**
 * From the start sea, step to the coolest touching sea while it is strictly
 * cooler than the current one. Every step is cooler, so the route ends.
 * Ties between equally cool neighbors resolve by id, so a route is stable.
 */
export function coolestNeighborRoute(start: string, values: Values): string[] {
  if (!Number.isFinite(values.get(start)?.celsius)) return [];
  const route = [start];
  for (;;) {
    const current = route.at(-1)!;
    const here = values.get(current)!.celsius;
    const next = (neighbors.get(current) ?? [])
      .filter((id) => Number.isFinite(values.get(id)?.celsius))
      .sort(
        (a, b) =>
          values.get(a)!.celsius - values.get(b)!.celsius || a.localeCompare(b)
      )[0];
    if (!next || values.get(next)!.celsius >= here) return route;
    route.push(next);
  }
}

export type RouteSummary =
  | { kind: 'isolated' }
  | { kind: 'coolest' }
  | { kind: 'one'; end: string; coolerBy: number }
  | { kind: 'many'; steps: number; end: string; coolerBy: number };

export function summariseRoute(route: string[], values: Values): RouteSummary {
  const start = route[0];
  if (route.length < 2)
    return (neighbors.get(start)?.length ?? 0) === 0
      ? { kind: 'isolated' }
      : { kind: 'coolest' };
  const end = route.at(-1)!;
  const coolerBy = values.get(start)!.celsius - values.get(end)!.celsius;
  return route.length === 2
    ? { kind: 'one', end, coolerBy }
    : { kind: 'many', steps: route.length - 1, end, coolerBy };
}

const areaOf = (nodeId: string) => nodeId.slice(0, nodeId.lastIndexOf(':'));

/** Legs shorter than this read as a dot on the map, so they are avoided. */
export const MIN_LEG_KM = 200;
const SHORT_LEG_PENALTY = 10_000;

/** Great-circle length of a path, in kilometres. */
export function pathKm(path: Position[]): number {
  const rad = Math.PI / 180;
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    const [lon1, lat1] = path[i - 1];
    const [lon2, lat2] = path[i];
    const a =
      Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
      Math.cos(lat1 * rad) *
        Math.cos(lat2 * rad) *
        Math.sin(((lon2 - lon1) * rad) / 2) ** 2;
    total += 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)));
  }
  return total;
}

/**
 * Water paths for each step of a route. Picks one link per step so that each
 * leg starts where the previous one arrived, minimising total proximity
 * (a small dynamic programme over each sea's water points). Legs shorter than
 * MIN_LEG_KM are used only when no continuous alternative exists.
 */
export function routeLegs(route: string[], network: CoolingNetwork): Position[][] {
  if (route.length < 2) return [];
  const byPair = new Map<string, CoolingNetwork['links']>();
  for (const link of network.links) {
    const key = `${areaOf(link.from)}>${areaOf(link.to)}`;
    byPair.set(key, [...(byPair.get(key) ?? []), link]);
  }
  type State = { cost: number; legs: Position[][] };
  let states = new Map<string | null, State>([[null, { cost: 0, legs: [] }]]);
  for (let i = 0; i < route.length - 1; i++) {
    const options = byPair.get(`${route[i]}>${route[i + 1]}`) ?? [];
    const next = new Map<string | null, State>();
    for (const link of options)
      for (const [node, state] of states) {
        if (node !== null && node !== link.from) continue;
        const cost =
          state.cost +
          link.proximityKm +
          (pathKm(link.path) < MIN_LEG_KM ? SHORT_LEG_PENALTY : 0);
        if ((next.get(link.to)?.cost ?? Infinity) > cost)
          next.set(link.to, { cost, legs: [...state.legs, link.path] });
      }
    if (!next.size) {
      // No continuous chain: fall back to the shortest link for each step.
      return route.slice(1).flatMap((to, index) => {
        const link = (byPair.get(`${route[index]}>${to}`) ?? []).sort(
          (a, b) => a.proximityKm - b.proximityKm
        )[0];
        return link ? [link.path] : [];
      });
    }
    states = next;
  }
  return [...states.values()].sort((a, b) => a.cost - b.cost)[0].legs;
}

/** Normalise a longitude to [-180, 180). */
export const wrapLongitude = (lon: number) => ((((lon + 180) % 360) + 360) % 360) - 180;

/** Split a path into pieces that do not jump across the 180° seam. */
export function splitAtSeam(path: Position[]): Position[][] {
  const pieces: Position[][] = [];
  let piece: Position[] = [];
  let previous: number | undefined;
  for (const [lon, lat] of path) {
    const wrapped = wrapLongitude(lon);
    if (previous !== undefined && Math.abs(wrapped - previous) > 180) {
      pieces.push(piece);
      piece = [];
    }
    piece.push([wrapped, lat]);
    previous = wrapped;
  }
  pieces.push(piece);
  return pieces.filter((p) => p.length > 1);
}

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  coolestNeighborRoute,
  MIN_LEG_KM,
  neighbors,
  pathKm,
  routeLegs,
  splitAtSeam,
  summariseRoute,
  wrapLongitude
} from './coolingRoute';
import { prepareTemperatureNetwork, type CoolingNetwork } from './routeNetwork';
import { timelineByYear } from './temperatureForecasts';

const network = prepareTemperatureNetwork(
  JSON.parse(readFileSync('src/data/temperatureRoutes.json', 'utf8')) as CoolingNetwork
);
const at = (year: number) => timelineByYear.get(year)!;

describe('route toward the coolest neighboring sea', () => {
  it.each([...timelineByYear.keys()])('only steps to strictly cooler touching seas in %i', (year) => {
    const values = at(year);
    for (const start of values.keys()) {
      const route = coolestNeighborRoute(start, values);
      expect(route[0]).toBe(start);
      expect(new Set(route).size).toBe(route.length);
      for (let i = 1; i < route.length; i++) {
        const here = values.get(route[i - 1])!.celsius;
        expect(neighbors.get(route[i - 1])).toContain(route[i]);
        expect(values.get(route[i])!.celsius).toBeLessThan(here);
        // It always takes the coolest neighbor, not just any cooler one.
        const coolest = Math.min(
          ...neighbors.get(route[i - 1])!.map((id) => values.get(id)?.celsius ?? Infinity)
        );
        expect(values.get(route[i])!.celsius).toBe(coolest);
      }
      const last = route.at(-1)!;
      for (const id of neighbors.get(last) ?? [])
        expect(values.get(id)!.celsius).toBeGreaterThanOrEqual(values.get(last)!.celsius);
    }
  });

  it('changes with the year for the default sea, the Gulf of California', () => {
    expect(coolestNeighborRoute('iho-gulf-of-california', at(2025))).toEqual([
      'iho-gulf-of-california',
      'pacific-north',
      'bering',
      'iho-chukchi-sea',
      'arctic'
    ]);
    expect(coolestNeighborRoute('iho-gulf-of-california', at(2020))).toEqual([
      'iho-gulf-of-california',
      'pacific-north',
      'iho-sea-of-okhotsk'
    ]);
  });

  it('summarises long, one-step, coolest and isolated cases', () => {
    const values = at(2025);
    const summary = (id: string) => summariseRoute(coolestNeighborRoute(id, values), values);
    expect(summary('caribbean')).toEqual({
      kind: 'many',
      steps: 3,
      end: 'arctic',
      coolerBy: expect.closeTo(30.02, 2)
    });
    expect(summary('med-west')).toEqual({
      kind: 'one',
      end: 'iho-ligurian-sea',
      coolerBy: expect.closeTo(2.64, 2)
    });
    expect(summary('arctic')).toEqual({ kind: 'coolest' });
    expect(summary('caspian')).toEqual({ kind: 'isolated' });
    expect(summary('iho-sea-of-marmara')).toEqual({ kind: 'isolated' });
    expect(coolestNeighborRoute('not-a-sea', values)).toEqual([]);
  });

  it('draws every route that occurs as continuous water legs', () => {
    const seen = new Set<string>();
    for (const values of timelineByYear.values())
      for (const start of values.keys()) {
        const route = coolestNeighborRoute(start, values);
        const key = route.join('>');
        if (route.length < 2 || seen.has(key)) continue;
        seen.add(key);
        const legs = routeLegs(route, network);
        expect(legs, key).toHaveLength(route.length - 1);
        for (let i = 1; i < legs.length; i++) {
          const [lonA, latA] = legs[i - 1].at(-1)!;
          const [lonB, latB] = legs[i][0];
          expect(wrapLongitude(lonB - lonA + 0)).toBeCloseTo(0, 4);
          expect(latB).toBeCloseTo(latA, 4);
        }
      }
    expect(seen.size).toBe(100);
  });

  it('avoids legs too short to see when a longer continuous one exists', () => {
    const [leg] = routeLegs(['med-west', 'iho-ligurian-sea'], network);
    expect(pathKm(leg)).toBeGreaterThanOrEqual(MIN_LEG_KM);
    // The shortest connector, a 25 km hop at Corsica, is no longer chosen.
    expect(leg[0]).not.toEqual([8.99824, 42.88495]);
  });

  it('splits paths at the 180° seam instead of drawing across the map', () => {
    expect(splitAtSeam([[170, 0], [179, 1], [181, 2], [190, 3]])).toEqual([
      [[170, 0], [179, 1]],
      [[-179, 2], [-170, 3]]
    ]);
    expect(wrapLongitude(-339.34442)).toBeCloseTo(20.65558, 5);
  });
});

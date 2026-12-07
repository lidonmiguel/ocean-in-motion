"""Offline checks for the per-cell NOAA grid behind the climate-velocity flow."""
import base64
import calendar
import hashlib
import json
import unittest
from pathlib import Path

import numpy as np
from shapely import contains_xy
from shapely.geometry import shape

from ocean_pipeline.sst_grid import MISSING, SCALE, annual_grid, encode

ROOT = Path(__file__).resolve().parents[2]
GRID_PATH = ROOT / 'src/data/sstGrid.json'


def decode(grid):
    rows, columns = grid['rows'], grid['columns']
    years = grid['endYear'] - grid['startYear'] + 1
    stored = np.unpackbits(np.frombuffer(base64.b64decode(grid['cells']), np.uint8),
                           bitorder='little')[: rows * columns].astype(bool)
    values = np.frombuffer(base64.b64decode(grid['values']), '<i2').reshape(-1, years)
    full = np.full((years, rows * columns), np.nan)
    full[:, stored] = np.where(values == MISSING, np.nan, values * SCALE).T
    return full.reshape(years, rows, columns)


class SstGridTests(unittest.TestCase):
    def test_a_cell_needs_all_twelve_months_with_days_as_weights(self):
        months = [(month, np.array([[10.0, 20.0]])) for month in range(1, 13)]
        months[1] = (2, np.array([[22.0, np.nan]]))
        mean = annual_grid({2024: months})[2024]
        self.assertAlmostEqual(mean[0, 0], (10 * (366 - 29) + 22 * 29) / 366)
        self.assertTrue(np.isnan(mean[0, 1]))
        with self.assertRaises(ValueError):
            annual_grid({2025: months[:11]})

    def test_encoding_round_trips_and_skips_cells_never_complete(self):
        lat, lon = np.array([-2.0, 0.0]), np.array([0.0, 2.0, 4.0])
        grids = {2000: np.array([[1.234, np.nan, np.nan], [-1.8, 30.0, np.nan]]),
                 2001: np.array([[1.3, 5.0, np.nan], [np.nan, 30.5, np.nan]])}
        decoded = decode(encode([2000, 2001], grids, lat, lon))
        self.assertTrue(np.isnan(decoded[:, 0, 2]).all())
        np.testing.assert_allclose(decoded[0], np.round(grids[2000], 2), equal_nan=True)
        np.testing.assert_allclose(decoded[1], np.round(grids[2001], 2), equal_nan=True)

    def test_manifest_traces_every_month_to_the_published_grid(self):
        manifest = json.loads((ROOT / 'data/geography/sst-grid.manifest.json').read_text())
        self.assertEqual(manifest['snapshotSha256'], hashlib.sha256(GRID_PATH.read_bytes()).hexdigest())
        self.assertEqual(len(manifest['inputs']), 12 * (manifest['endYear'] - manifest['startYear'] + 1))

    def test_grid_reproduces_every_published_noaa_regional_mean(self):
        """The same cells, weights and completeness rule as seaTemperatures.json."""
        grid = json.loads(GRID_PATH.read_text())
        cells = decode(grid)
        lat = grid['lat0'] + 2 * np.arange(grid['rows'])
        lon = grid['lon0'] + 2 * np.arange(grid['columns'])
        lon_grid, lat_grid = np.meshgrid(((lon + 180) % 360) - 180, lat)
        weights = np.cos(np.deg2rad(lat_grid))
        areas = json.loads((ROOT / 'src/data/seaAreas.geojson').read_text())
        masks = {item['properties']['id']: contains_xy(shape(item['geometry']), lon_grid, lat_grid)
                 for item in areas['features']}
        snapshot = json.loads((ROOT / 'src/data/seaTemperatures.json').read_text())
        checked = 0
        for record in snapshot['records']:
            if record.get('method') == 'estimated' or record['areaId'] not in masks:
                continue
            year = cells[record['year'] - grid['startYear']]
            valid = masks[record['areaId']] & np.isfinite(year)
            self.assertEqual(int(valid.sum()), record['cells'], record)
            mean = np.sum(year[valid] * weights[valid]) / np.sum(weights[valid])
            self.assertAlmostEqual(mean, record['celsius'], delta=0.011, msg=record)
            checked += 1
        self.assertGreater(checked, 3000)


if __name__ == '__main__':
    unittest.main()

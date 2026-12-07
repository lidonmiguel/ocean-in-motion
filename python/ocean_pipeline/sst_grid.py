"""Export NOAA ERSSTv6 annual means per 2° cell for the climate-velocity flow.

Run from the repository root after installing the temperature extra:
    python -m ocean_pipeline.sst_grid --start 1982 --end 2025 --cache-dir .cache/ersst

The same rule as the regional snapshot applies to every cell: an annual mean is
published only when all twelve months are valid, with months weighted by their
number of days. Cells that are never complete (land, permanent sea ice) are not
stored. The web app derives warming trends, spatial gradients and climate
velocity from these values; nothing here is smoothed or interpolated.
"""

from __future__ import annotations

import argparse
import base64
import calendar
import hashlib
import io
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

import numpy as np

from ocean_pipeline.temperature import BASE_URL, fetch_month

SCALE = 0.01
MISSING = -32768


def read_sst(payload: bytes) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Monthly SST (NaN where missing), latitudes and longitudes of one file."""
    try:
        from netCDF4 import Dataset
    except Exception:  # netCDF4 unavailable or blocked: ERSSTv6 is HDF5.
        import h5py
        with h5py.File(io.BytesIO(payload), 'r') as dataset:
            variable = dataset['sst']
            sea = variable[0, 0, :, :].astype('float64')
            fill = variable.attrs.get('_FillValue')
            if fill is not None:
                sea[sea == float(np.ravel(fill)[0])] = np.nan
            sea = sea * float(np.ravel(variable.attrs.get('scale_factor', [1]))[0]) \
                + float(np.ravel(variable.attrs.get('add_offset', [0]))[0])
            return sea, dataset['lat'][:].copy(), dataset['lon'][:].copy()
    with Dataset('monthly', memory=payload) as dataset:
        sea = np.ma.filled(dataset.variables['sst'][0, 0, :, :], np.nan).astype('float64')
        return sea, np.asarray(dataset.variables['lat'][:]), np.asarray(dataset.variables['lon'][:])


def annual_grid(monthly: dict[int, list[tuple[int, np.ndarray]]]) -> dict[int, np.ndarray]:
    """Day-weighted annual means; NaN unless the cell is valid in all twelve months."""
    result = {}
    for year, months in monthly.items():
        if sorted(month for month, _ in months) != list(range(1, 13)):
            raise ValueError(f'Incomplete year {year}')
        total = np.zeros_like(months[0][1])
        days = np.zeros_like(months[0][1])
        for month, sea in months:
            good = np.isfinite(sea) & (sea > -5) & (sea < 45)
            length = calendar.monthrange(year, month)[1]
            total[good] += sea[good] * length
            days[good] += length
        full = 366 if calendar.isleap(year) else 365
        result[year] = np.where(days == full, total / np.maximum(days, 1), np.nan)
    return result


def encode(years: list[int], grids: dict[int, np.ndarray], lat: np.ndarray, lon: np.ndarray) -> dict:
    stack = np.stack([grids[year] for year in years])  # year, lat, lon
    stored = np.isfinite(stack).any(axis=0)
    quantised = np.where(np.isfinite(stack), np.round(stack / SCALE), MISSING).astype('<i2')
    # Cell-major: each stored cell's years are consecutive, which compresses well.
    values = quantised[:, stored].T.copy()
    return {
        'schemaVersion': 1,
        'source': 'NOAA ERSSTv6',
        'gridDegrees': 2,
        'lat0': float(lat[0]), 'lon0': float(lon[0]),
        'rows': int(lat.size), 'columns': int(lon.size),
        'startYear': years[0], 'endYear': years[-1],
        'scale': SCALE, 'missing': MISSING,
        'encoding': 'cells: bitmask of stored cells, row-major from the southernmost '
                    'row and lon0 eastward, least significant bit first; values: '
                    'little-endian int16 in hundredths of a degree, one run of years per stored cell',
        'cells': base64.b64encode(np.packbits(stored.ravel(), bitorder='little').tobytes()).decode(),
        'values': base64.b64encode(values.tobytes()).decode(),
    }


def build(start: int, end: int, output: Path, manifest_path: Path, cache_dir: Path | None) -> None:
    years = list(range(start, end + 1))
    monthly: dict[int, list[tuple[int, np.ndarray]]] = {year: [] for year in years}
    inputs = []
    lat = lon = None
    with ThreadPoolExecutor(max_workers=16) as pool:
        fetched = pool.map(lambda key: fetch_month(*key, cache_dir),
                           [(year, month) for year in years for month in range(1, 13)])
        # HDF5 reads stay on the main thread.
        for year, month, payload in fetched:
            sea, file_lat, file_lon = read_sst(payload)
            if lat is None:
                lat, lon = file_lat, file_lon
            elif not np.array_equal(lat, file_lat) or not np.array_equal(lon, file_lon):
                raise ValueError(f'NOAA grid changed in {year}-{month:02d}')
            monthly[year].append((month, sea))
            inputs.append({'year': year, 'month': month, 'sha256': hashlib.sha256(payload).hexdigest()})
    assert lat is not None and lon is not None
    grid = encode(years, annual_grid(monthly), lat, lon)
    grid['accessed'] = date.today().isoformat()
    output.write_text(json.dumps(grid, separators=(',', ':')), encoding='utf-8')
    manifest = {
        'source': 'NOAA ERSSTv6', 'accessed': grid['accessed'],
        'sourceUrlPattern': f'{BASE_URL}/ersst.v6.YYYYMM.nc',
        'startYear': start, 'endYear': end,
        'method': 'Per 2° cell: all twelve months valid, day-weighted months; no smoothing',
        'snapshotSha256': hashlib.sha256(output.read_bytes()).hexdigest(),
        'codeSha256': hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
        'inputs': sorted(inputs, key=lambda item: (item['year'], item['month'])),
    }
    manifest_path.write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
    print(f'Published {len(years)} years of per-cell annual means in {output}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--start', type=int, default=1982)
    parser.add_argument('--end', type=int, default=2025)
    parser.add_argument('--output', type=Path, default=Path('src/data/sstGrid.json'))
    parser.add_argument('--manifest', type=Path, default=Path('data/geography/sst-grid.manifest.json'))
    parser.add_argument('--cache-dir', type=Path, help='Reuse reviewed monthly inputs')
    args = parser.parse_args()
    build(args.start, args.end, args.output, args.manifest, args.cache_dir)

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RegionCombobox } from './RegionCombobox';
import type { TemperatureRecord } from './data/seaTemperatures';

const regions = [
  { id: 'baltic', name: 'Baltic Sea' },
  { id: 'black', name: 'Black Sea' },
  { id: 'iho-the-coastal', name: 'The Coastal Waters of Southeast Alaska and British Columbia' },
  { id: 'med-east', name: 'Mediterranean Sea - Eastern Basin' },
  { id: 'med-west', name: 'Mediterranean Sea - Western Basin' }
];
const values = new Map<string, TemperatureRecord>(
  regions.map((region, index) => [
    region.id,
    { year: 2025, areaId: region.id, celsius: 10 + index, cells: 4 }
  ])
);

function Harness({ onSelect = vi.fn() }: { onSelect?: (id: string) => void }) {
  const [selected, setSelected] = useState('med-west');
  return (
    <RegionCombobox
      label="Sea or ocean"
      regions={regions}
      values={values}
      selectedId={selected}
      onSelect={(id) => {
        setSelected(id);
        onSelect(id);
      }}
    />
  );
}

afterEach(cleanup);

describe('region field', () => {
  it('shows the full selected name and opens every region on click', () => {
    render(<Harness />);
    const input = screen.getByRole('combobox', { name: 'Sea or ocean' });
    expect((input as HTMLInputElement).value).toBe('Mediterranean Sea - Western Basin');
    expect(input.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(input);
    expect(input.getAttribute('aria-expanded')).toBe('true');
    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(regions.length);
    expect(options[2].textContent).toContain(
      'The Coastal Waters of Southeast Alaska and British Columbia'
    );
    // Temperature sits to the right of every name.
    expect(options[0].querySelector('.region-combobox-value')?.textContent).toBe('10.00 °C');
    // The selected region is marked and is the active option.
    const selected = screen.getByRole('option', { selected: true });
    expect(selected.textContent).toContain('Mediterranean Sea - Western Basin');
    expect(input.getAttribute('aria-activedescendant')).toBe(selected.id);
  });

  it('filters while typing and chooses with the keyboard', () => {
    const onSelect = vi.fn();
    render(<Harness onSelect={onSelect} />);
    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: 'medit' } });
    expect(screen.getAllByRole('option').map((o) => o.id.split('-option-')[1])).toEqual([
      'med-east',
      'med-west'
    ]);
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledWith('med-west');
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect((input as HTMLInputElement).value).toBe('Mediterranean Sea - Western Basin');
  });

  it('opens with arrow keys, jumps with Home and End, and Escape keeps the selection', () => {
    const onSelect = vi.fn();
    render(<Harness onSelect={onSelect} />);
    const input = screen.getByRole('combobox');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(input.getAttribute('aria-expanded')).toBe('true');
    fireEvent.keyDown(input, { key: 'Home' });
    expect(input.getAttribute('aria-activedescendant')).toMatch(/option-baltic$/);
    fireEvent.keyDown(input, { key: 'End' });
    expect(input.getAttribute('aria-activedescendant')).toMatch(/option-med-west$/);
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(input.getAttribute('aria-activedescendant')).toMatch(/option-med-east$/);
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect(onSelect).not.toHaveBeenCalled();
    expect((input as HTMLInputElement).value).toBe('Mediterranean Sea - Western Basin');
  });

  it('chooses with the pointer and reports when nothing matches', () => {
    const onSelect = vi.fn();
    render(<Harness onSelect={onSelect} />);
    const input = screen.getByRole('combobox');
    fireEvent.click(input);
    fireEvent.click(screen.getByText('Black Sea'));
    expect(onSelect).toHaveBeenCalledWith('black');

    fireEvent.change(input, { target: { value: 'zzz' } });
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getAllByText('No regions match that name.').length).toBeGreaterThan(0);
  });
});

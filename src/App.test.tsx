import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import App from './App';

describe('ocean temperature explorer', () => {
  it('opens directly on the complete ocean timeline with no species navigation', () => {
    const html = renderToStaticMarkup(<App />);
    expect(html).toContain('Sea-surface temperature of 102 seas and oceans, 1982–2030');
    expect(html).toContain('102 regions');
    expect(html).toContain('Temperature controls');
    expect(html).toContain('Where marine life would move');
    expect(html).toContain('Download history and forecasts');
    expect(html).not.toContain('Back to species');
    expect(html).not.toContain('Species selection');
    expect(html).not.toContain('OBIS');
    expect(html).not.toContain('2050');
  });
});

import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';

const mode = vi.hoisted(() => ({ active: true }));
vi.mock('../demoMode', () => ({ isDemoActive: () => mode.active, demoPersona: () => 'teacher', exitDemo: vi.fn(), switchDemoPersona: vi.fn() }));
import DemoBanner from '../DemoBanner';

afterEach(() => { cleanup(); document.documentElement.style.removeProperty('--demo-bar-h'); });

describe('DemoBanner publishes its height for sticky layout parts (batch 18)', () => {
  it('sets --demo-bar-h while shown and removes it on unmount', () => {
    mode.active = true;
    const { unmount } = render(<DemoBanner />);
    expect(document.documentElement.style.getPropertyValue('--demo-bar-h')).toMatch(/^\d+px$/);
    unmount();
    expect(document.documentElement.style.getPropertyValue('--demo-bar-h')).toBe('');
  });
  it('outside demo mode renders nothing and sets nothing', () => {
    mode.active = false;
    const { container } = render(<DemoBanner />);
    expect(container.innerHTML).toBe('');
    expect(document.documentElement.style.getPropertyValue('--demo-bar-h')).toBe('');
  });
});

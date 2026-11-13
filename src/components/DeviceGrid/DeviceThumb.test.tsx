import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import { DeviceThumb } from './DeviceThumb';
import type { Device } from '../../types';

const device: Device = {
  serial: 'test-device-1',
  status: 'online',
  model: 'Test Phone',
  battery: 80,
  screen_width: 1080,
  screen_height: 1920,
  server_host: '127.0.0.1',
  server_port: 5037,
};

function renderThumb(overrides: Partial<Device> = {}, selected = false) {
  const onOpen = vi.fn();
  const onToggleSelect = vi.fn();
  const result = render(
    <DeviceThumb
      device={{ ...device, ...overrides }}
      selected={selected}
      showLabel
      onOpen={onOpen}
      onToggleSelect={onToggleSelect}
    />,
  );
  return { ...result, onOpen, onToggleSelect };
}

describe('DeviceThumb', () => {
  it('opens the focused view when clicked', () => {
    const { getByRole, onOpen } = renderThumb();

    fireEvent.click(getByRole('button', { name: /Test Phone/ }));

    expect(onOpen).toHaveBeenCalledWith('test-device-1');
  });

  it('does not open offline devices', () => {
    const { getByRole, onOpen } = renderThumb({ status: 'offline' });

    fireEvent.click(getByRole('button', { name: /Test Phone/ }));

    expect(onOpen).not.toHaveBeenCalled();
  });

  it('toggles selection without opening the focused view', () => {
    const { getByRole, onOpen, onToggleSelect } = renderThumb();

    fireEvent.click(getByRole('button', { name: 'Add to selection' }));

    expect(onToggleSelect).toHaveBeenCalledWith('test-device-1');
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('marks selected thumbnails', () => {
    const { getByRole } = renderThumb({}, true);

    expect(getByRole('button', { name: /Test Phone/ }).getAttribute('aria-pressed'))
      .toBe('true');
    expect(getByRole('button', { name: 'Remove from selection' })).toBeTruthy();
  });

  it('shows the model and battery when labels are enabled', () => {
    const { getByText } = renderThumb();

    expect(getByText('Test Phone · 80%')).toBeTruthy();
  });
});

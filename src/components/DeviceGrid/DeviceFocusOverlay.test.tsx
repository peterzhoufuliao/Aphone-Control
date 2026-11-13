import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { DeviceFocusOverlay } from './DeviceFocusOverlay';
import { useStore } from '../../store';
import type { Device } from '../../types';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn().mockResolvedValue([]),
}));

const { invoke } = await import('@tauri-apps/api/core');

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

const secondDevice: Device = {
  ...device,
  serial: 'test-device-2',
  model: 'Second Phone',
};

describe('DeviceFocusOverlay', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useStore.setState({
      devices: [device, secondDevice],
      selectedSerials: new Set(),
      disabledSerials: new Set(),
      groupInputBusy: false,
      streamFrames: {},
      streamStatus: {},
    });
  });

  it('shows device name, serial, battery and resolution', () => {
    const { getByText } = render(
      <DeviceFocusOverlay device={device} onClose={() => {}} />,
    );

    expect(getByText('Test Phone')).toBeTruthy();
    expect(getByText('test-device-1')).toBeTruthy();
    expect(getByText('80%')).toBeTruthy();
    expect(getByText('1080×1920')).toBeTruthy();
  });

  it('closes on Escape', () => {
    const onClose = vi.fn();
    render(<DeviceFocusOverlay device={device} onClose={onClose} />);

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(onClose).toHaveBeenCalled();
  });

  it('sends keyevents to only the focused device by default', async () => {
    const { getByTitle } = render(
      <DeviceFocusOverlay device={device} onClose={() => {}} />,
    );

    fireEvent.click(getByTitle('Home'));

    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('keyevent_devices', {
        serials: [{
          serial: 'test-device-1',
          width: 1080,
          height: 1920,
          server_host: '127.0.0.1',
          server_port: 5037,
        }],
        keycode: 3,
      });
    });
  });

  it('sends keyevents to all selected devices in group mode', async () => {
    useStore.setState({
      devices: [device, secondDevice],
      selectedSerials: new Set(['test-device-1', 'test-device-2']),
    });

    const { getByTitle, getByText } = render(
      <DeviceFocusOverlay device={device} onClose={() => {}} />,
    );

    expect(getByText('All 2')).toBeTruthy();
    fireEvent.click(getByTitle('Home'));

    await waitFor(() => {
      const call = (invoke as any).mock.calls.find(
        ([cmd]: [string, unknown]) => cmd === 'keyevent_devices',
      );
      expect(call?.[1].serials.map((d: { serial: string }) => d.serial).sort())
        .toEqual(['test-device-1', 'test-device-2']);
    });
  });

  it('disables the device and closes', () => {
    const onClose = vi.fn();
    const { getByTitle } = render(
      <DeviceFocusOverlay device={device} onClose={onClose} />,
    );

    fireEvent.click(getByTitle('Disable this device'));

    expect(useStore.getState().disabledSerials.has('test-device-1')).toBe(true);
    expect(onClose).toHaveBeenCalled();
  });
});

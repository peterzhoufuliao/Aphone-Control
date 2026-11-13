import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useStream } from './useStream';
import { useStore } from '../store';
import type { Device } from '../types';

// ─── Fake WebSocket ──────────────────────────────────────────────────────────

const OPEN = 1;
const CLOSED = 3;

interface FakeWs {
  url: string;
  readyState: number;
  binaryType: string;
  onopen: ((ev?: unknown) => void) | null;
  onclose: ((ev?: unknown) => void) | null;
  onerror: ((ev?: unknown) => void) | null;
  onmessage: ((ev: { data: ArrayBuffer | string }) => void) | null;
  sent: string[];
  close: () => void;
  send: (data: string) => void;
  /** Test-only helper: simulate server opening the connection. */
  _open: () => void;
  /** Test-only helper: simulate a drop from the server. */
  _serverClose: () => void;
}

let instances: FakeWs[] = [];

class FakeEncodedVideoChunk {
  type: string;
  timestamp: number;
  data: Uint8Array;
  constructor(init: { type: string; timestamp: number; data: Uint8Array }) {
    this.type = init.type;
    this.timestamp = init.timestamp;
    this.data = init.data;
  }
}

let decoderInstances: FakeVideoDecoder[] = [];

class FakeVideoDecoder {
  state: 'unconfigured' | 'configured' | 'closed' = 'unconfigured';
  decodeQueueSize = 0;
  configuredWith: VideoDecoderConfig[] = [];
  decoded: FakeEncodedVideoChunk[] = [];

  constructor(_init: unknown) {
    decoderInstances.push(this);
  }

  static async isConfigSupported(config: VideoDecoderConfig) {
    return { supported: config.hardwareAcceleration !== 'prefer-hardware', config };
  }

  configure(config: VideoDecoderConfig) {
    this.configuredWith.push(config);
    this.state = 'configured';
  }

  decode(chunk: FakeEncodedVideoChunk) {
    this.decoded.push(chunk);
  }

  close() {
    this.state = 'closed';
  }
}

function makeV4Frame(
  serial: string,
  packetType: number,
  seq: bigint,
  pts: bigint,
  width: number,
  height: number,
  nalData: Uint8Array,
): ArrayBuffer {
  const serialBytes = new TextEncoder().encode(serial);
  const buf = new ArrayBuffer(1 + 2 + serialBytes.length + 1 + 8 + 8 + 4 + 4 + nalData.length);
  const view = new DataView(buf);
  let off = 0;
  view.setUint8(off, 4); off += 1;
  view.setUint16(off, serialBytes.length, false); off += 2;
  new Uint8Array(buf, off, serialBytes.length).set(serialBytes); off += serialBytes.length;
  view.setUint8(off, packetType); off += 1;
  view.setBigUint64(off, seq, false); off += 8;
  view.setBigUint64(off, pts, false); off += 8;
  view.setUint32(off, width, false); off += 4;
  view.setUint32(off, height, false); off += 4;
  new Uint8Array(buf, off, nalData.length).set(nalData);
  return buf;
}

// Real SPS/PPS from a scrcpy 5 H.264 stream (High profile, level 1.0).
const CONFIG_NAL = Uint8Array.from([
  0x00, 0x00, 0x00, 0x01,
  0x67, 0x64, 0x00, 0x0a, 0xac, 0xb4, 0x0a, 0x82, 0xdf, 0x7c, 0xa4, 0x14,
  0x18, 0x18, 0x1b, 0x42, 0x84, 0xd4, 0x00,
  0x00, 0x00, 0x01,
  0x68, 0xee, 0x06, 0xf2, 0xc0,
]);
const KEY_NAL = Uint8Array.from([0x00, 0x00, 0x00, 0x01, 0x65, 0x88, 0x84]);

function installFakeWebSocket() {
  instances = [];
  (globalThis as any).WebSocket = class implements Partial<FakeWs> {
    static OPEN = OPEN;
    static CLOSED = CLOSED;
    url: string;
    readyState = 0;
    binaryType = 'blob';
    onopen: FakeWs['onopen'] = null;
    onclose: FakeWs['onclose'] = null;
    onerror: FakeWs['onerror'] = null;
    onmessage: FakeWs['onmessage'] = null;
    sent: string[] = [];
    constructor(url: string) {
      this.url = url;
      // Register on the *instance* object so the test can access the real reference.
      (this as unknown as FakeWs)._open = () => {
        this.readyState = OPEN;
        this.onopen?.();
      };
      (this as unknown as FakeWs)._serverClose = () => {
        this.readyState = CLOSED;
        this.onclose?.();
      };
      instances.push(this as unknown as FakeWs);
    }
    send(data: string) { this.sent.push(data); }
    close() {
      this.readyState = CLOSED;
      this.onclose?.();
    }
  };
  // Also expose the constant on the constructor the way browsers do.
  (globalThis as any).WebSocket.OPEN = OPEN;
  (globalThis as any).WebSocket.CLOSED = CLOSED;
}

function device(serial: string, status: 'online' | 'offline' = 'online'): Device {
  return {
    serial,
    status,
    model: 'Test',
    battery: 100,
    screen_width: 1080,
    screen_height: 1920,
    server_host: '127.0.0.1',
    server_port: 5037,
  };
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('useStream', () => {
  beforeEach(() => {
    installFakeWebSocket();
    decoderInstances = [];
    (globalThis as any).VideoDecoder = FakeVideoDecoder;
    (globalThis as any).EncodedVideoChunk = FakeEncodedVideoChunk;
    useStore.setState({
      devices: [],
      disabledSerials: new Set(),
      selectedSerials: new Set(),
      streamFrames: {},
      fps: 10,
    });
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (globalThis as any).VideoDecoder;
    delete (globalThis as any).EncodedVideoChunk;
  });

  it('opens one WebSocket per desired device', () => {
    useStore.setState({ devices: [device('a'), device('b')] });
    renderHook(() => useStream());
    expect(instances.length).toBe(2);
    expect(instances[0].url).toBe('ws://127.0.0.1:32199');
    expect(instances[0].binaryType).toBe('arraybuffer');
  });

  it('subscribes to online non-disabled devices on open', () => {
    useStore.setState({
      devices: [device('a'), device('b', 'offline'), device('c')],
      disabledSerials: new Set(['c']),
    });
    renderHook(() => useStream());
    act(() => { instances[0]._open(); });
    expect(instances[0].sent).toEqual([
      JSON.stringify({ type: 'subscribe', serial: 'a' }),
    ]);
  });

  it('does not re-open WebSocket when fps changes', () => {
    useStore.setState({ devices: [device('a')] });
    const { rerender } = renderHook(() => useStream());
    act(() => { instances[0]._open(); });
    expect(instances.length).toBe(1);

    act(() => { useStore.setState({ fps: 25 }); });
    rerender();
    expect(instances.length).toBe(1);
  });

  it('opens and closes sockets as devices change', () => {
    useStore.setState({ devices: [device('a')] });
    renderHook(() => useStream());
    act(() => { instances[0]._open(); });
    expect(instances[0].sent).toEqual([
      JSON.stringify({ type: 'subscribe', serial: 'a' }),
    ]);

    // Add device b
    act(() => { useStore.setState({ devices: [device('a'), device('b')] }); });
    expect(instances.length).toBe(2);
    act(() => { instances[1]._open(); });
    expect(instances[1].sent).toContain(JSON.stringify({ type: 'subscribe', serial: 'b' }));

    // Remove device a
    act(() => { useStore.setState({ devices: [device('b')] }); });
    expect(instances[0].readyState).toBe(CLOSED);
  });

  it('closes the device socket when a device is disabled', () => {
    useStore.setState({ devices: [device('a'), device('b')] });
    renderHook(() => useStream());
    act(() => { instances[0]._open(); });

    act(() => { useStore.setState({ disabledSerials: new Set(['a']) }); });
    expect(instances[0].readyState).toBe(CLOSED);
  });

  it('reconnects after the server drops the connection', () => {
    useStore.setState({ devices: [device('a')] });
    renderHook(() => useStream());
    act(() => { instances[0]._open(); });
    expect(instances.length).toBe(1);

    // Drop the connection
    act(() => { instances[0]._serverClose(); });
    // Reconnect is scheduled via setTimeout — advance timers
    act(() => { vi.advanceTimersByTime(200); });
    expect(instances.length).toBe(2);

    // New socket should re-subscribe on open
    act(() => { instances[1]._open(); });
    expect(instances[1].sent).toEqual([
      JSON.stringify({ type: 'subscribe', serial: 'a' }),
    ]);
  });

  it('backs off exponentially on repeated failures', () => {
    useStore.setState({ devices: [device('a')] });
    renderHook(() => useStream());
    // 1st close → ~200ms
    act(() => { instances[0]._serverClose(); });
    act(() => { vi.advanceTimersByTime(199); });
    expect(instances.length).toBe(1);
    act(() => { vi.advanceTimersByTime(10); });
    expect(instances.length).toBe(2);

    // 2nd close → ~400ms
    act(() => { instances[1]._serverClose(); });
    act(() => { vi.advanceTimersByTime(399); });
    expect(instances.length).toBe(2);
    act(() => { vi.advanceTimersByTime(10); });
    expect(instances.length).toBe(3);
  });

  it('selects a supported decoder config and decodes a keyframe buffered during setup', async () => {
    useStore.setState({ devices: [device('a')] });
    renderHook(() => useStream());
    act(() => { instances[0]._open(); });

    const config = makeV4Frame('a', 0, 0n, 0n, 332, 720, CONFIG_NAL);
    const key = makeV4Frame('a', 1, 1n, 1000n, 332, 720, KEY_NAL);

    await act(async () => {
      instances[0].onmessage?.({ data: config });
      instances[0].onmessage?.({ data: key });
      for (let i = 0; i < 5; i++) await Promise.resolve();
    });

    expect(decoderInstances.length).toBe(1);
    const decoder = decoderInstances[0];
    expect(decoder.configuredWith.length).toBe(1);
    expect(decoder.configuredWith[0].hardwareAcceleration).toBe('no-preference');
    expect(decoder.decoded.length).toBe(1);
    expect(decoder.decoded[0].type).toBe('key');
    expect(decoder.decoded[0].timestamp).toBe(1000);
  });

  it('does not reconnect after unmount', () => {
    useStore.setState({ devices: [device('a')] });
    const { unmount } = renderHook(() => useStream());
    unmount();
    act(() => { vi.advanceTimersByTime(10_000); });
    // Initial socket is counted; no second one should spawn
    expect(instances.length).toBe(1);
  });
});

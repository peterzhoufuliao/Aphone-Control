import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from '../../store';
import { useAdbCommands, toResolution } from '../../hooks/useAdbCommands';
import { getImageLayout } from '../../utils/imageLayout';
import { registerCanvas } from '../../utils/canvasRegistry';
import type { CommandResult, Device } from '../../types';
import styles from './DeviceFocusOverlay.module.css';

interface Props {
  device: Device;
  onClose: () => void;
}

const KEYS = [
  { label: '⌂', title: 'Home', code: 3 },
  { label: '◁', title: 'Back', code: 4 },
  { label: '□', title: 'Recents', code: 187 },
  { label: '⏻', title: 'Power', code: 26 },
];

function logFailures(action: string, results: CommandResult[]) {
  const failed = results.filter((r) => !r.success);
  if (failed.length > 0) console.error(`${action} failed:`, failed);
}

export function DeviceFocusOverlay({ device, onClose }: Props) {
  const frame = useStore((s) => s.streamFrames[device.serial]);
  const status = useStore((s) => s.streamStatus[device.serial]);
  const selected = useStore((s) => s.selectedSerials.has(device.serial));
  const selectedCount = useStore((s) => {
    let count = 0;
    for (const item of s.devices) {
      if (item.status === 'online' && s.selectedSerials.has(item.serial)) count += 1;
    }
    return count;
  });
  const groupInputBusy = useStore((s) => s.groupInputBusy);
  const setGroupInputBusy = useStore((s) => s.setGroupInputBusy);
  const toggleSelect = useStore((s) => s.toggleSelect);
  const toggleDisableDevice = useStore((s) => s.toggleDisableDevice);
  const cmds = useAdbCommands();

  const screenRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const swipeStart = useRef<{ clientX: number; clientY: number } | null>(null);
  const copyTimer = useRef<number | null>(null);
  const [tapMarker, setTapMarker] = useState<{ x: number; y: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const [groupMode, setGroupMode] = useState(() => selected && selectedCount > 1);

  const isOnline = device.status === 'online';
  const streamState = status?.status;
  const streamUnavailable = streamState === 'disconnected' || streamState === 'stopped';
  const hasStream = !!frame && !streamUnavailable;
  const frameWidth = frame && frame.width > 0 ? frame.width : 9;
  const frameHeight = frame && frame.height > 0 ? frame.height : 20;
  const aspect = frameWidth / frameHeight;
  const applyToGroup = groupMode && selected;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    return registerCanvas(device.serial, canvas);
  }, [device.serial]);

  useEffect(() => {
    return () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const mapPoint = useCallback((clientX: number, clientY: number) => {
    const el = screenRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const containerX = clientX - rect.left;
    const containerY = clientY - rect.top;

    let x = containerX;
    let y = containerY;
    let sourceWidth = rect.width;
    let sourceHeight = rect.height;

    const canvas = canvasRef.current;
    if (canvas && canvas.width > 0 && canvas.height > 0) {
      const layout = getImageLayout(rect.width, rect.height, canvas.width, canvas.height);
      x = Math.max(0, Math.min(containerX - layout.offsetX, layout.displayWidth));
      y = Math.max(0, Math.min(containerY - layout.offsetY, layout.displayHeight));
      sourceWidth = layout.displayWidth;
      sourceHeight = layout.displayHeight;
    }

    return {
      x,
      y,
      sourceWidth: Math.round(sourceWidth),
      sourceHeight: Math.round(sourceHeight),
      markerX: Math.max(0, Math.min(containerX, rect.width)),
      markerY: Math.max(0, Math.min(containerY, rect.height)),
    };
  }, []);

  const showTapMarker = useCallback((x: number, y: number) => {
    setTapMarker({ x, y });
    window.setTimeout(() => setTapMarker(null), 650);
  }, []);

  const handleMouseDown = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (!isOnline || groupInputBusy || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    swipeStart.current = { clientX: e.clientX, clientY: e.clientY };
  }, [isOnline, groupInputBusy]);

  const handleMouseUp = useCallback(async (e: React.MouseEvent<HTMLDivElement>) => {
    if (!swipeStart.current || !isOnline || groupInputBusy || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const start = swipeStart.current;
    swipeStart.current = null;
    const dx = e.clientX - start.clientX;
    const dy = e.clientY - start.clientY;

    try {
      setGroupInputBusy(true);
      if (Math.sqrt(dx * dx + dy * dy) > 10) {
        const from = mapPoint(start.clientX, start.clientY);
        const to = mapPoint(e.clientX, e.clientY);
        if (!from || !to) return;
        const results = applyToGroup
          ? await cmds.swipeDevices(
              from.x, from.y, to.x, to.y, 300,
              from.sourceWidth, from.sourceHeight, device.serial,
            )
          : await cmds.swipeDevice(
              device,
              from.x, from.y, to.x, to.y, 300,
              from.sourceWidth, from.sourceHeight,
            );
        logFailures('Swipe', results);
      } else {
        const point = mapPoint(start.clientX, start.clientY);
        if (!point) return;
        showTapMarker(point.markerX, point.markerY);
        const results = applyToGroup
          ? await cmds.tapDevices(
              point.x, point.y, point.sourceWidth, point.sourceHeight, device.serial,
            )
          : await cmds.tapDevice(
              device, point.x, point.y, point.sourceWidth, point.sourceHeight,
            );
        logFailures('Tap', results);
      }
    } catch (err) {
      console.error('Input error:', err);
    } finally {
      setGroupInputBusy(false);
    }
  }, [
    applyToGroup,
    cmds,
    device,
    groupInputBusy,
    isOnline,
    mapPoint,
    setGroupInputBusy,
    showTapMarker,
  ]);

  const handleKey = useCallback(async (keycode: number) => {
    if (!isOnline || groupInputBusy) return;
    setGroupInputBusy(true);
    try {
      const results = applyToGroup
        ? await cmds.keyevent(keycode)
        : await cmds.keyeventSerials([toResolution(device)], keycode);
      logFailures('Keyevent', results);
    } catch (err) {
      console.error('Keyevent error:', err);
    } finally {
      setGroupInputBusy(false);
    }
  }, [applyToGroup, cmds, device, groupInputBusy, isOnline, setGroupInputBusy]);

  const handleWake = useCallback(async () => {
    if (!isOnline || groupInputBusy) return;
    setGroupInputBusy(true);
    try {
      const state = useStore.getState();
      const results = applyToGroup
        ? await cmds.wakeUpDevices(
            state.devices
              .filter(
                (d) => d.status === 'online' && state.selectedSerials.has(d.serial),
              )
              .map(toResolution),
          )
        : await cmds.wakeUpDevice(device);
      logFailures('Wake', results);
    } catch (err) {
      console.error('Wake error:', err);
    } finally {
      setGroupInputBusy(false);
    }
  }, [applyToGroup, cmds, device, groupInputBusy, isOnline, setGroupInputBusy]);

  const handleToggleGroup = useCallback(() => {
    if (!groupMode && !selected) toggleSelect(device.serial);
    setGroupMode((value) => !value);
  }, [device.serial, groupMode, selected, toggleSelect]);

  const handleToggleSelected = useCallback(() => {
    if (groupMode && selected) setGroupMode(false);
    toggleSelect(device.serial);
  }, [device.serial, groupMode, selected, toggleSelect]);

  const handleCopySerial = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(device.serial);
      setCopied(true);
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 1500);
    } catch (err) {
      console.error('Failed to copy serial:', err);
    }
  }, [device.serial]);

  const handleDisable = useCallback(() => {
    toggleDisableDevice(device.serial);
    onClose();
  }, [device.serial, onClose, toggleDisableDevice]);

  const statusText = status?.error
    ? status.error
    : streamState === 'receiving'
      ? 'Receiving'
      : streamState === 'connected'
        ? 'Connected'
        : streamState === 'reconnecting'
          ? 'Reconnecting'
          : streamState === 'disconnected'
            ? 'Stream disconnected'
            : streamState === 'stopped'
              ? 'Stream stopped'
              : isOnline
                ? 'Starting'
                : device.status;

  return (
    <div className={styles.backdrop} onMouseDown={onClose}>
      <div className={styles.panel} onMouseDown={(e) => e.stopPropagation()}>
        <div className={styles.header}>
          <div className={styles.identity}>
            <span className={styles.name}>{device.model || device.serial}</span>
            <button
              type="button"
              className={styles.serial}
              onClick={handleCopySerial}
              title={copied ? 'Copied!' : 'Click to copy serial'}
            >
              {copied ? '✓ Copied' : device.serial}
            </button>
          </div>
          <div className={styles.headerActions}>
            <button
              type="button"
              className={`${styles.action} ${groupMode ? styles.actionActive : ''}`}
              onClick={handleToggleGroup}
              disabled={selectedCount === 0 && !selected}
              title={
                groupMode
                  ? 'Control all selected devices (click for this device only)'
                  : 'Control only this device (click to control all selected)'
              }
            >
              {groupMode ? `All ${selectedCount}` : '1:1'}
            </button>
            <button
              type="button"
              className={`${styles.action} ${selected ? styles.actionActive : ''}`}
              onClick={handleToggleSelected}
              title={selected ? 'Remove from group selection' : 'Add to group selection'}
            >
              {selected ? 'Selected' : 'Select'}
            </button>
            <button
              type="button"
              className={styles.action}
              onClick={() => cmds.launchScrcpy(device.serial, device.server_host, device.server_port)}
              title="Open in scrcpy"
            >
              ▶
            </button>
            <button
              type="button"
              className={`${styles.action} ${styles.danger}`}
              onClick={handleDisable}
              title="Disable this device"
            >
              ⊘
            </button>
            <button type="button" className={styles.close} onClick={onClose} title="Close (Esc)">
              ✕
            </button>
          </div>
        </div>

        <div className={styles.meta}>
          <span className={`${styles.statusDot} ${styles[`dot_${device.status}`] ?? ''}`} />
          <span>{statusText}</span>
          {device.battery >= 0 && <span>{device.battery}%</span>}
          {device.screen_width > 0 && device.screen_height > 0 && (
            <span>{device.screen_width}×{device.screen_height}</span>
          )}
          {applyToGroup && <span className={styles.groupHint}>Group input</span>}
        </div>

        <div
          ref={screenRef}
          className={styles.screen}
          style={{
            width: `min(88vw, 720px, calc(62vh * ${aspect}))`,
            aspectRatio: `${frameWidth} / ${frameHeight}`,
          }}
          onMouseDown={handleMouseDown}
          onMouseUp={handleMouseUp}
          onMouseLeave={() => { swipeStart.current = null; }}
          onDragStart={(e) => e.preventDefault()}
        >
          <canvas
            ref={canvasRef}
            className={styles.canvas}
            style={{ visibility: hasStream ? 'visible' : 'hidden' }}
          />
          {tapMarker && (
            <div
              className={styles.tapMarker}
              style={{ left: tapMarker.x, top: tapMarker.y }}
            />
          )}
          {!hasStream && (
            <div className={styles.status}>
              <div>{statusText}</div>
            </div>
          )}
        </div>

        <div className={styles.footer}>
          <div className={styles.keyBtns}>
            {KEYS.map((key) => (
              <button
                key={key.code}
                type="button"
                className={styles.keyBtn}
                onClick={() => handleKey(key.code)}
                disabled={!isOnline || groupInputBusy}
                title={key.title}
              >
                {key.label}
              </button>
            ))}
            <button
              type="button"
              className={styles.keyBtn}
              onClick={handleWake}
              disabled={!isOnline || groupInputBusy}
              title="Wake and unlock"
            >
              Wake
            </button>
          </div>
          <span className={styles.hint}>
            {applyToGroup ? 'Input applies to all selected devices' : 'Click or drag on the screen'}
          </span>
        </div>
      </div>
    </div>
  );
}

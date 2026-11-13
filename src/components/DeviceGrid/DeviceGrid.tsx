import { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { useStore } from '../../store';
import { useAdbCommands } from '../../hooks/useAdbCommands';
import { DeviceThumb } from './DeviceThumb';
import { DeviceFocusOverlay } from './DeviceFocusOverlay';
import styles from './DeviceGrid.module.css';
import type { Device } from '../../types';

const SCREEN_ASPECT = 9 / 20;
const THUMB_GAP = 4;
const THUMB_PADDING = 8;
const THUMB_FIT_SAFETY = 2;
const MIN_THUMB_WIDTH = 14;
// Upper bound on a single thumbnail. Without this, a page with only a few
// devices stretches one thumbnail to almost the full window height.
const MAX_THUMB_WIDTH = 120;
const PREFETCH_PAGE_RADIUS = 1;
const PREFETCH_MAX_PAGE_SIZE = 50;
const STREAM_START_BATCH_SIZE = 8;
const STREAM_START_BATCH_GAP_MS = 30;
const BACKGROUND_STREAM_DELAY_MS = 800;
const WAKE_BATCH_SIZE = 24;
const WAKE_BATCH_GAP_MS = 300;

const THUMB_STREAM_OPTIONS = { max_size: 220, max_fps: 2, bit_rate: 220_000 };

interface StreamOptions {
  max_size: number;
  max_fps: number;
  bit_rate: number;
}

function deviceStreamKey(d: { serial: string; server_host: string; server_port: number }) {
  return `${d.server_host}:${d.server_port}:${d.serial}`;
}

function optionsKey(options: StreamOptions) {
  return `${options.max_size}:${options.max_fps}:${options.bit_rate}`;
}

function useThumbLayout(
  containerRef: React.RefObject<HTMLDivElement | null>,
  count: number,
) {
  const [layout, setLayout] = useState({ width: 32, height: 71, columns: 1 });

  const calcLayout = useCallback(() => {
    if (count === 0 || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const availW = rect.width - THUMB_PADDING * 2 - THUMB_FIT_SAFETY;
    const availH = rect.height - THUMB_PADDING * 2 - THUMB_FIT_SAFETY;
    if (availW <= 0 || availH <= 0) return;

    let best = { width: 0, height: 0, columns: 1 };
    for (let columns = 1; columns <= count; columns++) {
      const rows = Math.ceil(count / columns);
      const cellW = (availW - THUMB_GAP * (columns - 1)) / columns;
      const cellH = (availH - THUMB_GAP * (rows - 1)) / rows;
      if (cellW <= 0 || cellH <= 0) continue;
      const width = Math.min(cellW, cellH * SCREEN_ASPECT, MAX_THUMB_WIDTH);
      if (width >= best.width) {
        best = { width, height: width / SCREEN_ASPECT, columns };
      }
    }

    if (best.width < MIN_THUMB_WIDTH) {
      const width = MIN_THUMB_WIDTH;
      best = {
        width,
        height: width / SCREEN_ASPECT,
        columns: Math.max(1, Math.floor((availW + THUMB_GAP) / (width + THUMB_GAP))),
      };
    }

    setLayout({
      width: Math.floor(best.width),
      height: Math.floor(best.height),
      columns: best.columns,
    });
  }, [count, containerRef]);

  useEffect(() => {
    calcLayout();
    const observer = new ResizeObserver(calcLayout);
    if (containerRef.current) observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [calcLayout, containerRef]);

  return layout;
}

export function DeviceGrid() {
  const devices = useStore((s) => s.devices);
  const disabledSerials = useStore((s) => s.disabledSerials);
  const selectedSerials = useStore((s) => s.selectedSerials);
  const toggleSelect = useStore((s) => s.toggleSelect);
  const page = useStore((s) => s.page);
  const pageSize = useStore((s) => s.pageSize);
  const setPage = useStore((s) => s.setPage);
  const fps = useStore((s) => s.fps);
  const overviewMode = useStore((s) => s.overviewMode);
  const setOverviewMode = useStore((s) => s.setOverviewMode);
  const setPageSize = useStore((s) => s.setPageSize);
  const focusedSerial = useStore((s) => s.focusedSerial);
  const setFocusedSerial = useStore((s) => s.setFocusedSerial);
  const cmds = useAdbCommands();

  const enabledDevices = devices.filter((d) => !disabledSerials.has(d.serial));
  const totalPages = Math.max(1, Math.ceil(enabledDevices.length / pageSize));
  const pageDevices = overviewMode
    ? enabledDevices
    : enabledDevices.slice(page * pageSize, (page + 1) * pageSize);

  const gridRef = useRef<HTMLDivElement>(null);
  const { width, height, columns } = useThumbLayout(gridRef, pageDevices.length);

  const focusOptions = useMemo<StreamOptions>(() => ({
    max_size: 720,
    max_fps: Math.max(5, Math.min(fps, 30)),
    bit_rate: 4_000_000,
  }), [fps]);

  const warmedStreamsRef = useRef<Map<string, string>>(new Map());

  const handleOpen = useCallback((serial: string) => {
    setFocusedSerial(serial);
  }, [setFocusedSerial]);

  const handleToggleSelect = useCallback((serial: string) => {
    toggleSelect(serial);
  }, [toggleSelect]);

  const handleCloseFocus = useCallback(() => setFocusedSerial(null), [setFocusedSerial]);

  useEffect(() => {
    gridRef.current?.scrollTo({ top: 0 });
  }, [page, overviewMode]);

  const focusedDevice = focusedSerial
    ? devices.find((d) => d.serial === focusedSerial)
    : undefined;

  useEffect(() => {
    if (!focusedSerial) return;
    const device = devices.find((d) => d.serial === focusedSerial);
    if (!device || device.status !== 'online' || disabledSerials.has(focusedSerial)) {
      setFocusedSerial(null);
    }
  }, [focusedSerial, devices, disabledSerials, setFocusedSerial]);

  useEffect(() => {
    return () => {
      for (const [key, serial] of warmedStreamsRef.current) {
        const [serverHost, serverPort] = key.split(':');
        cmds.stopStream(serial, serverHost, Number(serverPort)).catch(() => {});
      }
      warmedStreamsRef.current.clear();
    };
  }, [cmds]);

  useEffect(() => {
    const pageOnline = pageDevices.filter((d) => d.status === 'online');
    const pageKeys = new Set(pageOnline.map(deviceStreamKey));

    const prefetchDevices = !overviewMode && pageSize <= PREFETCH_MAX_PAGE_SIZE
      ? enabledDevices
          .slice(
            Math.max(0, (page - PREFETCH_PAGE_RADIUS) * pageSize),
            Math.min(enabledDevices.length, (page + PREFETCH_PAGE_RADIUS + 1) * pageSize),
          )
          .filter((d) => d.status === 'online' && !pageKeys.has(deviceStreamKey(d)))
      : [];

    const targetDevices: Device[] = [...pageOnline, ...prefetchDevices];
    if (focusedSerial) {
      const focused = enabledDevices.find(
        (d) => d.serial === focusedSerial && d.status === 'online',
      );
      if (focused && !targetDevices.some((d) => d.serial === focused.serial)) {
        targetDevices.push(focused);
      }
    }

    const targetKeys = new Set(targetDevices.map(deviceStreamKey));
    const warmed = warmedStreamsRef.current;
    let cancelled = false;
    const startTimers: number[] = [];
    const wakeTimers: number[] = [];

    // Stop streams only when the device is no longer eligible. Pagination and
    // focus changes should only restart/reuse streams, never tear down the app.
    for (const [key, serial] of Array.from(warmed)) {
      if (!targetKeys.has(key)) {
        const [serverHost, serverPort] = key.split(':');
        cmds.stopStream(serial, serverHost, Number(serverPort)).catch(() => {});
        warmed.delete(key);
      }
    }

    const optionsFor = (d: Device) =>
      d.serial === focusedSerial ? focusOptions : THUMB_STREAM_OPTIONS;
    const signatureFor = (d: Device) => optionsKey(optionsFor(d));
    const needsStart = (d: Device) => warmed.get(deviceStreamKey(d)) !== signatureFor(d);

    const startDevice = (d: Device) => {
      const key = deviceStreamKey(d);
      const signature = signatureFor(d);
      if (warmed.get(key) === signature) return;
      warmed.set(key, signature);
      cmds.startStream(d.serial, d.server_host, d.server_port, optionsFor(d)).catch(() => {
        if (warmed.get(key) === signature) warmed.delete(key);
      });
    };

    const pageNew = targetDevices.filter(
      (d) => (pageKeys.has(deviceStreamKey(d)) || d.serial === focusedSerial) && needsStart(d),
    );
    const backgroundNew = targetDevices.filter(
      (d) => !pageKeys.has(deviceStreamKey(d)) && d.serial !== focusedSerial && needsStart(d),
    );

    const scheduleStarts = (list: Device[], initialDelay: number) => {
      list.forEach((device, index) => {
        const batch = Math.floor(index / STREAM_START_BATCH_SIZE);
        const timer = window.setTimeout(() => {
          if (!cancelled) startDevice(device);
        }, initialDelay + batch * STREAM_START_BATCH_GAP_MS);
        startTimers.push(timer);
      });
    };

    scheduleStarts(pageNew, 0);
    scheduleStarts(backgroundNew, BACKGROUND_STREAM_DELAY_MS);

    // Wake in small batches so a large page does not stampede the ADB server.
    for (let index = 0; index < pageNew.length; index += WAKE_BATCH_SIZE) {
      const batch = pageNew.slice(index, index + WAKE_BATCH_SIZE);
      const timer = window.setTimeout(() => {
        if (cancelled) return;
        cmds.wakeUpDevices(
          batch.map((d) => ({
            serial: d.serial,
            width: d.screen_width,
            height: d.screen_height,
            server_host: d.server_host,
            server_port: d.server_port,
          })),
        ).catch(() => {});
      }, 1500 + Math.floor(index / WAKE_BATCH_SIZE) * WAKE_BATCH_GAP_MS);
      wakeTimers.push(timer);
    }

    return () => {
      cancelled = true;
      for (const timer of startTimers) window.clearTimeout(timer);
      for (const timer of wakeTimers) window.clearTimeout(timer);
    };
  }, [
    page,
    overviewMode,
    focusedSerial,
    focusOptions,
    pageSize,
    enabledDevices.map((d) => `${deviceStreamKey(d)}:${d.status}`).join(','),
    pageDevices.map(deviceStreamKey).join(','),
    cmds,
  ]);

  if (devices.length === 0) {
    return (
      <div className={styles.empty}>
        <div className={styles.emptyIcon}>📱</div>
        <div className={styles.emptyText}>No devices connected</div>
        <div className={styles.emptyHint}>Add an ADB server in the sidebar to get started</div>
      </div>
    );
  }

  const gridStyle = {
    '--thumb-width': `${width}px`,
    '--thumb-height': `${height}px`,
    '--thumb-columns': columns,
  } as React.CSSProperties;

  return (
    <div className={styles.wrapper}>
      <div ref={gridRef} className={styles.gridThumbs} style={gridStyle}>
        {pageDevices.map((device) => (
          <DeviceThumb
            key={device.serial}
            device={device}
            selected={selectedSerials.has(device.serial)}
            showLabel={width >= 44}
            onOpen={handleOpen}
            onToggleSelect={handleToggleSelect}
          />
        ))}
      </div>
      {devices.length > 0 && (
        <div className={styles.pagination}>
          {!overviewMode && (
            <div className={styles.pageSizeWrap}>
              <span className={styles.pageSizeLabel}>Per page</span>
              <input
                type="number"
                className={styles.pageSizeInput}
                value={pageSize}
                min={1}
                max={999}
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10);
                  if (v > 0) setPageSize(v);
                }}
                onKeyDown={(e) => e.stopPropagation()}
              />
            </div>
          )}
          {!overviewMode && totalPages > 1 && (
            <>
              <button
                className={styles.pageBtn}
                disabled={page === 0}
                onClick={() => setPage(page - 1)}
              >
                ◀
              </button>
              <span className={styles.pageInfo}>
                {page + 1} / {totalPages}
              </span>
              <button
                className={styles.pageBtn}
                disabled={page >= totalPages - 1}
                onClick={() => setPage(page + 1)}
              >
                ▶
              </button>
            </>
          )}
          <button
            className={`${styles.overviewBtn} ${overviewMode ? styles.overviewActive : ''}`}
            onClick={() => setOverviewMode(!overviewMode)}
            title={overviewMode ? 'Exit overview' : 'Overview all devices'}
          >
            {overviewMode ? '⊟' : '⊞'}
          </button>
        </div>
      )}
      {focusedDevice && (
        <DeviceFocusOverlay device={focusedDevice} onClose={handleCloseFocus} />
      )}
    </div>
  );
}

import React, { useCallback, useEffect, useRef } from 'react';
import { useStore } from '../../store';
import { registerCanvas } from '../../utils/canvasRegistry';
import type { Device } from '../../types';
import styles from './DeviceThumb.module.css';

interface Props {
  device: Device;
  selected: boolean;
  showLabel: boolean;
  onOpen: (serial: string) => void;
  onToggleSelect: (serial: string) => void;
}

function DeviceThumbInner({
  device,
  selected,
  showLabel,
  onOpen,
  onToggleSelect,
}: Props) {
  const frame = useStore((s) => s.streamFrames[device.serial]);
  const status = useStore((s) => s.streamStatus[device.serial]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const isOnline = device.status === 'online';
  const streamState = status?.status;
  const streamUnavailable = streamState === 'disconnected' || streamState === 'stopped';
  const hasStream = !!frame && !streamUnavailable;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    return registerCanvas(device.serial, canvas);
  }, [device.serial]);

  const handleOpen = useCallback(() => {
    if (isOnline) onOpen(device.serial);
  }, [device.serial, isOnline, onOpen]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleOpen();
      }
    },
    [handleOpen],
  );

  const handleToggleSelect = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      onToggleSelect(device.serial);
    },
    [device.serial, onToggleSelect],
  );

  const label = showLabel
    ? device.battery >= 0
      ? `${device.model || device.serial} · ${device.battery}%`
      : device.model || device.serial
    : '';

  return (
    <div className={styles.wrap}>
      <div
        role="button"
        tabIndex={isOnline ? 0 : -1}
        aria-disabled={!isOnline}
        aria-pressed={selected}
        aria-label={`${device.model || device.serial} (${device.serial})`}
        className={`${styles.thumb} ${selected ? styles.selected : ''} ${
          isOnline ? '' : styles.offline
        }`}
        onClick={handleOpen}
        onKeyDown={handleKeyDown}
        title={`${device.model || device.serial} (${device.serial})`}
      >
        <canvas
          ref={canvasRef}
          className={styles.canvas}
          style={{ visibility: hasStream ? 'visible' : 'hidden' }}
        />
        {!hasStream && (
          <span className={styles.placeholder}>
            {isOnline ? (streamState === 'receiving' ? '…' : '•••') : device.status}
          </span>
        )}
        {label && <span className={styles.label}>{label}</span>}
        <span className={`${styles.dot} ${styles[`dot_${device.status}`] ?? ''}`} />
      </div>
      <button
        type="button"
        className={`${styles.check} ${selected ? styles.checkOn : ''}`}
        onClick={handleToggleSelect}
        aria-label={selected ? 'Remove from selection' : 'Add to selection'}
        title={selected ? 'Remove from selection' : 'Add to selection'}
      >
        {selected ? '✓' : '+'}
      </button>
    </div>
  );
}

export const DeviceThumb = React.memo(DeviceThumbInner);

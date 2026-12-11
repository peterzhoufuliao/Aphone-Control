export interface AdbServer {
  id: string;
  host: string;
  port: number;
  enabled: boolean;
}

export type DeviceStatus = 'online' | 'offline' | 'unauthorized' | 'connecting';

export interface Device {
  serial: string;
  status: DeviceStatus;
  model: string;
  battery: number;
  screen_width: number;
  screen_height: number;
  server_host: string;
  server_port: number;
}

export interface CommandResult {
  serial: string;
  success: boolean;
  message: string;
}

export interface DeviceResolution {
  serial: string;
  width: number;
  height: number;
  server_host: string;
  server_port: number;
}

export interface AppConfig {
  servers: AdbServer[];
}

// ── Script MVP ──────────────────────────────────────────────────────────────

export type ScriptActionType = 'wake' | 'sleep' | 'tap' | 'swipe' | 'text' | 'keyevent';

export type ScriptCoordSpace = 'percent' | 'px';

export interface ScriptCoord {
  space: ScriptCoordSpace;
  x: number;
  y: number;
  sourceWidth?: number;
  sourceHeight?: number;
}

export interface ScriptStep {
  id: string;
  name: string;
  action: ScriptActionType;
  ms?: number;
  coord?: ScriptCoord;
  coord2?: ScriptCoord; // for swipe end
  durationMs?: number; // swipe
  text?: string;
  key?: 'home' | 'back' | 'recents' | 'power';
}

export interface ScriptDefinition {
  schemaVersion: 1;
  id: string;
  name: string;
  description?: string;
  target: {
    mode: 'selected_devices' | 'explicit_serials';
    serials?: string[];
  };
  options?: {
    onError?: 'stop' | 'continue';
    stepTimeoutMs?: number;
  };
  steps: ScriptStep[];
}

export type ScriptRunStatus = 'running' | 'success' | 'failed' | 'cancelled';
export type ScriptStepStatus = 'pending' | 'running' | 'success' | 'failed' | 'skipped' | 'cancelled';

export interface ScriptStepResult {
  stepId: string;
  name: string;
  status: ScriptStepStatus;
  message?: string;
  startedAt?: number;
  finishedAt?: number;
  deviceResults?: CommandResult[];
}

export interface ScriptRunSnapshot {
  runId: string;
  scriptId: string;
  scriptName: string;
  status: ScriptRunStatus;
  startedAt: number;
  finishedAt?: number;
  message?: string;
  steps: ScriptStepResult[];
}

import { invoke } from '@tauri-apps/api/core';
import { useStore } from '../store';
import type { ScriptDefinition, ScriptRunSnapshot } from '../types';
import { toResolution } from './useAdbCommands';

export function useScripts() {
  const setScripts = useStore((s) => s.setScripts);
  const setActiveRun = useStore((s) => s.setActiveRun);

  return {
    async refreshScripts() {
      const list = await invoke<ScriptDefinition[]>('list_scripts_cmd');
      setScripts(list);
      return list;
    },

    async saveScript(script: ScriptDefinition) {
      const saved = await invoke<ScriptDefinition>('save_script_cmd', { script });
      await this.refreshScripts();
      return saved;
    },

    async deleteScript(id: string) {
      await invoke<void>('delete_script_cmd', { id });
      await this.refreshScripts();
    },

    async importScriptFromText(content: string) {
      const saved = await invoke<ScriptDefinition>('import_script_cmd', { content });
      await this.refreshScripts();
      return saved;
    },

    async runScript(script: ScriptDefinition) {
      // Resolve targets from current selected online devices (frontend source of truth for selection)
      const s = useStore.getState();
      const devices = s.devices.filter((d) => s.selectedSerials.has(d.serial) && d.status === 'online');
      const targets = devices.map((d) => {
        const r = toResolution(d);
        return {
          serial: r.serial,
          width: r.width || d.screen_width || 1080,
          height: r.height || d.screen_height || 1920,
          server_host: r.server_host,
          server_port: r.server_port,
        };
      });
      if (targets.length === 0) {
        throw new Error('No selected online devices');
      }
      // Optimistic run snapshot
      const run: ScriptRunSnapshot = {
        runId: 'pending',
        scriptId: script.id,
        scriptName: script.name,
        status: 'running',
        startedAt: Date.now(),
        steps: script.steps.map((st) => ({ stepId: st.id, name: st.name, status: 'pending' })),
      };
      setActiveRun(run);
      const runId = await invoke<string>('run_script_with_targets', { script, targets });
      setActiveRun({ ...run, runId });
      return runId;
    },

    async cancelRun(runId: string) {
      await invoke<void>('cancel_script_cmd', { runId });
    },
  };
}

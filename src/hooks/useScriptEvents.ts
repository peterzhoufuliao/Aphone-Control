import { useEffect } from 'react';
import { listen } from '@tauri-apps/api/event';
import { useStore } from '../store';
import type { ScriptRunSnapshot } from '../types';

export function useScriptEvents() {
  const setActiveRun = useStore((s) => s.setActiveRun);
  const setGroupInputBusy = useStore((s) => s.setGroupInputBusy);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    listen<ScriptRunSnapshot>('script-run-updated', (e) => {
      setActiveRun(e.payload);
      if (e.payload.status !== 'running') {
        setGroupInputBusy(false);
      }
    }).then((fn) => { unlisten = fn; });
    return () => { if (unlisten) unlisten(); };
  }, [setActiveRun, setGroupInputBusy]);
}

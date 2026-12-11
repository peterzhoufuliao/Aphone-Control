import { describe, it, expect } from 'vitest';
import type { ScriptDefinition } from '../types';

// A lightweight frontend-side schema sanity check mirroring backend constraints (MVP)
function validateScriptClient(script: ScriptDefinition): string[] {
  const errs: string[] = [];
  if (script.schemaVersion !== 1) errs.push('schemaVersion must be 1');
  if (!script.name?.trim()) errs.push('name required');
  if (!script.steps?.length) errs.push('steps required');
  const ids = new Set<string>();
  for (const s of script.steps || []) {
    if (!s.id) errs.push('step id required');
    if (ids.has(s.id)) errs.push(`duplicate id ${s.id}`);
    ids.add(s.id);
    if (!s.action) errs.push(`step ${s.id} missing action`);
    if (s.action === 'sleep' && (s.ms == null || s.ms < 0)) errs.push(`sleep ${s.id} needs ms`);
    if (s.action === 'tap' && !s.coord) errs.push(`tap ${s.id} needs coord`);
    if (s.action === 'swipe' && (!s.coord || !s.coord2)) errs.push(`swipe ${s.id} needs coords`);
    if (s.action === 'text' && !s.text) errs.push(`text ${s.id} needs text`);
    if (s.action === 'keyevent' && !s.key) errs.push(`keyevent ${s.id} needs key`);
  }
  return errs;
}

describe('script schema (MVP)', () => {
  it('accepts a valid script', () => {
    const script: ScriptDefinition = {
      schemaVersion: 1,
      id: 's1',
      name: 'demo',
      target: { mode: 'selected_devices' },
      options: { onError: 'stop', stepTimeoutMs: 30000 },
      steps: [
        { id: 'a', name: 'wake', action: 'wake' },
        { id: 'b', name: 'sleep', action: 'sleep', ms: 100 },
        { id: 'c', name: 'tap', action: 'tap', coord: { space: 'percent', x: 50, y: 50 } },
      ],
    };
    expect(validateScriptClient(script)).toEqual([]);
  });

  it('rejects invalid script', () => {
    const bad = {
      schemaVersion: 1,
      id: '',
      name: '',
      target: { mode: 'selected_devices' },
      steps: [
        { id: 'a', name: 'x', action: 'tap' },
        { id: 'a', name: 'y', action: 'sleep' },
      ],
    } as unknown as ScriptDefinition;
    const errs = validateScriptClient(bad);
    expect(errs.length).toBeGreaterThan(0);
    expect(errs.join('|')).toContain('duplicate');
  });
});

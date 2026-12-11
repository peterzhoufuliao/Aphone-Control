import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../../store';
import { useScripts } from '../../hooks/useScripts';
import type { ScriptDefinition, ScriptStep } from '../../types';
import styles from './ScriptPanel.module.css';

const SAMPLE: ScriptDefinition = {
  schemaVersion: 1,
  id: '',
  name: '示例：唤醒并返回',
  description: 'MVP 示例脚本',
  target: { mode: 'selected_devices' },
  options: { onError: 'stop', stepTimeoutMs: 30000 },
  steps: [
    { id: 's1', name: '唤醒', action: 'wake' },
    { id: 's2', name: '等待 500ms', action: 'sleep', ms: 500 },
    { id: 's3', name: '返回', action: 'keyevent', key: 'back' },
  ],
};

function statusLabel(s: string) {
  switch (s) {
    case 'running': return '运行中';
    case 'success': return '成功';
    case 'failed': return '失败';
    case 'cancelled': return '已取消';
    case 'skipped': return '跳过';
    case 'pending': return '待执行';
    default: return s;
  }
}

function normalizeScript(raw: any): ScriptDefinition {
  // Minimal normalization for editor convenience
  const steps: ScriptStep[] = Array.isArray(raw?.steps) ? raw.steps.map((s: any, i: number) => ({
    id: String(s?.id || `s${i + 1}`),
    name: String(s?.name || s?.action || `Step ${i + 1}`),
    action: s?.action,
    ms: s?.ms,
    coord: s?.coord,
    coord2: s?.coord2,
    durationMs: s?.durationMs,
    text: s?.text,
    key: s?.key,
  })) : [];
  return {
    schemaVersion: 1,
    id: String(raw?.id || ''),
    name: String(raw?.name || '未命名脚本'),
    description: raw?.description ? String(raw.description) : undefined,
    target: raw?.target?.mode === 'explicit_serials'
      ? { mode: 'explicit_serials', serials: Array.isArray(raw?.target?.serials) ? raw.target.serials.map(String) : [] }
      : { mode: 'selected_devices' },
    options: {
      onError: raw?.options?.onError === 'continue' ? 'continue' : 'stop',
      stepTimeoutMs: Number(raw?.options?.stepTimeoutMs || 30000),
    },
    steps,
  };
}

export function ScriptPanel() {
  const scripts = useStore((s) => s.scripts);
  const activeRun = useStore((s) => s.activeRun);
  const selectedCount = useStore((s) => s.selectedSerials.size);
  const api = useScripts();

  const [selectedId, setSelectedId] = useState<string>('');
  const [editorText, setEditorText] = useState<string>(JSON.stringify(SAMPLE, null, 2));
  const [error, setError] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const selectedScript = useMemo(() => scripts.find((s) => s.id === selectedId) || null, [scripts, selectedId]);

  useEffect(() => {
    api.refreshScripts().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!selectedId && scripts.length > 0) setSelectedId(scripts[0].id);
  }, [scripts, selectedId]);

  useEffect(() => {
    if (selectedScript) {
      setEditorText(JSON.stringify(selectedScript, null, 2));
      setError('');
    }
  }, [selectedScript?.id]);

  function parseEditor(): ScriptDefinition | null {
    try {
      const raw = JSON.parse(editorText);
      const script = normalizeScript(raw);
      setError('');
      return script;
    } catch (e: any) {
      setError(`JSON 解析失败: ${e?.message || String(e)}`);
      return null;
    }
  }

  async function handleSave() {
    const script = parseEditor();
    if (!script) return;
    setBusy(true);
    try {
      const saved = await api.saveScript(script);
      setSelectedId(saved.id);
      setEditorText(JSON.stringify(saved, null, 2));
    } catch (e: any) {
      setError(String(e?.message || e));
    } finally {
      setBusy(false);
    }
  }

  async function handleNew() {
    const tmpl = { ...SAMPLE, id: '', name: `新脚本 ${scripts.length + 1}` };
    setSelectedId('');
    setEditorText(JSON.stringify(tmpl, null, 2));
    setError('');
  }

  async function handleDelete() {
    if (!selectedScript) return;
    if (!confirm(`删除脚本 "${selectedScript.name}"?`)) return;
    setBusy(true);
    try {
      await api.deleteScript(selectedScript.id);
      setSelectedId('');
      setEditorText(JSON.stringify({ ...SAMPLE, id: '', name: '新脚本' }, null, 2));
    } catch (e: any) {
      setError(String(e?.message || e));
    } finally {
      setBusy(false);
    }
  }

  async function handleRun() {
    const script = parseEditor();
    if (!script) return;
    if (selectedCount === 0) { setError('请先在左侧选择在线设备'); return; }
    setBusy(true);
    try {
      // Save before run so script has stable id and is persisted
      const saved = await api.saveScript(script);
      setSelectedId(saved.id);
      await api.runScript(saved);
      setError('');
    } catch (e: any) {
      setError(String(e?.message || e));
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel() {
    if (!activeRun || activeRun.status !== 'running' || !activeRun.runId || activeRun.runId === 'pending') return;
    try {
      await api.cancelRun(activeRun.runId);
    } catch (e: any) {
      setError(String(e?.message || e));
    }
  }

  async function handleImportFile(file: File) {
    const text = await file.text();
    setBusy(true);
    try {
      const saved = await api.importScriptFromText(text);
      setSelectedId(saved.id);
      setEditorText(JSON.stringify(saved, null, 2));
      setError('');
    } catch (e: any) {
      setError(`导入失败: ${String(e?.message || e)}`);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  function handleExport() {
    const script = parseEditor();
    if (!script) return;
    const blob = new Blob([JSON.stringify(script, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(script.name || 'script').replace(/[\\/:*?"<>|]/g, '_')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const canCancel = activeRun?.status === 'running' && activeRun.runId && activeRun.runId !== 'pending';

  return (
    <div className={styles.panel}>
      <div className={styles.header}>
        <div className={styles.title}>脚本 (MVP)</div>
        <div className={styles.headerActions}>
          <button className={styles.btn} onClick={handleNew} disabled={busy}>新建</button>
          <button className={styles.btn} onClick={() => fileRef.current?.click()} disabled={busy}>导入JSON</button>
          <button className={styles.btn} onClick={handleExport} disabled={busy}>导出</button>
          <input ref={fileRef} type="file" accept=".json,application/json" style={{ display: 'none' }}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleImportFile(f); }} />
        </div>
      </div>

      <div className={styles.body}>
        <div className={styles.left}>
          <div className={styles.sectionTitle}>脚本列表</div>
          <div className={styles.list}>
            {scripts.length === 0 && <div className={styles.empty}>暂无脚本，可新建或导入</div>}
            {scripts.map((s) => (
              <button
                key={s.id}
                className={`${styles.listItem} ${s.id === selectedId ? styles.listItemActive : ''}`}
                onClick={() => setSelectedId(s.id)}
                title={s.description || s.name}
              >
                <div className={styles.listName}>{s.name}</div>
                <div className={styles.listMeta}>{s.steps?.length || 0} 步</div>
              </button>
            ))}
          </div>
        </div>

        <div className={styles.right}>
          <div className={styles.sectionTitleRow}>
            <div className={styles.sectionTitle}>脚本编辑（JSON）</div>
            <div className={styles.editorActions}>
              <button className={styles.btn} onClick={handleSave} disabled={busy}>保存</button>
              <button className={`${styles.btn} ${styles.danger}`} onClick={handleDelete} disabled={busy || !selectedScript}>删除</button>
              <button className={`${styles.btn} ${styles.primary}`} onClick={handleRun} disabled={busy}>执行(选中设备)</button>
              <button className={styles.btn} onClick={handleCancel} disabled={!canCancel}>取消</button>
            </div>
          </div>
          <textarea
            className={styles.editor}
            value={editorText}
            onChange={(e) => setEditorText(e.target.value)}
            spellCheck={false}
          />
          {error && <div className={styles.error}>{error}</div>}

          <div className={styles.sectionTitleRow}>
            <div className={styles.sectionTitle}>执行步骤</div>
            <div className={styles.runMeta}>
              {activeRun ? (
                <>
                  <span className={styles.runName}>{activeRun.scriptName}</span>
                  <span className={`${styles.badge} ${styles[`st_${activeRun.status}`] || ''}`}>{statusLabel(activeRun.status)}</span>
                </>
              ) : <span className={styles.muted}>暂无运行记录</span>}
            </div>
          </div>

          <div className={styles.steps}>
            {!activeRun && <div className={styles.empty}>执行脚本后，这里会显示每一步的状态</div>}
            {activeRun?.steps?.map((step, idx) => (
              <div key={step.stepId} className={styles.stepRow}>
                <div className={`${styles.stepIcon} ${styles[`st_${step.status}`] || ''}`}>
                  {step.status === 'success' ? '✓' : step.status === 'failed' ? '!' : step.status === 'running' ? '▶' : step.status === 'skipped' ? '↷' : step.status === 'cancelled' ? '×' : '•'}
                </div>
                <div className={styles.stepMain}>
                  <div className={styles.stepTitle}>
                    <span>{idx + 1}. {step.name}</span>
                    <span className={`${styles.stepStatus} ${styles[`st_${step.status}`] || ''}`}>{statusLabel(step.status)}</span>
                  </div>
                  {step.message && <div className={styles.stepMsg}>{step.message}</div>}
                  {step.deviceResults && step.deviceResults.length > 0 && (
                    <details className={styles.details}>
                      <summary>设备结果 ({step.deviceResults.filter(r=>r.success).length}/{step.deviceResults.length} 成功)</summary>
                      <div className={styles.deviceResults}>
                        {step.deviceResults.map((r, i) => (
                          <div key={`${r.serial}-${i}`} className={styles.deviceResultRow}>
                            <span className={r.success ? styles.ok : styles.fail}>{r.serial}</span>
                            <span className={styles.deviceMsg}>{r.message || (r.success ? 'ok' : 'failed')}</span>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </div>
              </div>
            ))}
            {activeRun?.message && <div className={styles.runMsg}>结果：{activeRun.message}</div>}
          </div>
        </div>
      </div>
    </div>
  );
}



const registry = new Map<string, Set<HTMLCanvasElement>>();

export function registerCanvas(serial: string, canvas: HTMLCanvasElement): () => void {
  let canvases = registry.get(serial);
  if (!canvases) {
    canvases = new Set();
    registry.set(serial, canvases);
  }
  canvases.add(canvas);

  return () => {
    const current = registry.get(serial);
    if (!current) return;
    current.delete(canvas);
    if (current.size === 0) registry.delete(serial);
  };
}

export function unregisterCanvas(serial: string): void {
  registry.delete(serial);
}

export function getCanvases(serial: string): HTMLCanvasElement[] {
  const canvases = registry.get(serial);
  return canvases ? Array.from(canvases) : [];
}

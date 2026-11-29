/** Spine step of a CFI (the `N` in `/6/N`), ignoring ID assertions; null if it has none. */
export function spineStepOf(cfiOrBase: string): number | null {
  const match = /^(?:epubcfi\()?\/6\/(\d+)/.exec(cfiOrBase);
  return match ? Number(match[1]) : null;
}

import { EpubCFI } from 'epubjs';
import { spineStepOf } from './cfiSection';

/** Document order of two CFIs: spine position, then place within the chapter. */
export function compareCfi(a: string, b: string): number {
  const stepA = spineStepOf(a);
  const stepB = spineStepOf(b);
  // A CFI without a spine step has no place in the book; it sorts last.
  if (stepA === null || stepB === null) return Number(stepA === null) - Number(stepB === null);
  if (stepA !== stepB) return stepA - stepB;
  try {
    return new EpubCFI().compare(a, b);
  } catch {
    return a.localeCompare(b);
  }
}

import type { TocEntry } from './ReaderAdapter';

export interface NavItemLike {
  label: string;
  href: string;
  subitems?: NavItemLike[] | undefined;
}

export function flattenToc(items: readonly NavItemLike[], depth = 0): TocEntry[] {
  return items.flatMap((item) => [
    { label: item.label.trim(), href: item.href, depth },
    ...flattenToc(item.subitems ?? [], depth + 1),
  ]);
}

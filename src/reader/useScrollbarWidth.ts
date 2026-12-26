import { useLayoutEffect } from 'react';

export function scrollbarWidth(): number {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;top:-99px;width:50px;height:50px;overflow-y:scroll';
  document.body.appendChild(probe);
  const width = probe.offsetWidth - probe.clientWidth;
  probe.remove();
  return width;
}

/**
 * Publishes the width of a scroll bar as `--scrollbar-width`, so the notes column can leave room
 * for the book's. It is 0 where scroll bars float, and changes with the browser's zoom.
 */
export function useScrollbarWidth(): void {
  useLayoutEffect(() => {
    const publish = () =>
      document.documentElement.style.setProperty('--scrollbar-width', `${scrollbarWidth()}px`);
    publish();
    window.addEventListener('resize', publish);
    return () => window.removeEventListener('resize', publish);
  }, []);
}

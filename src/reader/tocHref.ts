/**
 * TOC hrefs are relative to the nav/NCX document, but spine hrefs are relative to the package file.
 * Returns the canonical spine href (fragment kept) that `href` points at, or the original href if
 * no spine item matches. `findSectionHref` maps a candidate to the spine's own href, if any.
 */
export function resolveTocHref(
  href: string,
  navPath: string | undefined,
  findSectionHref: (candidate: string) => string | undefined,
): string {
  const hashAt = href.indexOf('#');
  const file = hashAt === -1 ? href : href.slice(0, hashAt);
  const fragment = hashAt === -1 ? '' : href.slice(hashAt);
  if (!file) return href;

  const candidates: string[] = [];
  try {
    const resolved = new URL(file, `http://epub.invalid/${navPath ?? ''}`).pathname.slice(1);
    candidates.push(resolved, decodeURIComponent(resolved));
  } catch {
    // malformed href or escape: fall back to the raw value below
  }
  candidates.push(file); // some EPUBs write package-relative hrefs regardless of nav location

  for (const candidate of candidates) {
    const section = findSectionHref(candidate);
    if (section !== undefined) return `${section}${fragment}`;
  }
  return href;
}

/** Width and height from a JPEG's frame header, or null if the bytes are not a whole JPEG. */
export function jpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  const end = bytes.length;
  const byte = (at: number) => bytes[at] ?? 0;
  if (byte(0) !== 0xff || byte(1) !== 0xd8 || byte(end - 2) !== 0xff || byte(end - 1) !== 0xd9) {
    return null;
  }
  let at = 2;
  while (at + 4 <= end && byte(at) === 0xff) {
    const marker = byte(at + 1);
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    const length = (byte(at + 2) << 8) | byte(at + 3);
    // 0xda starts the picture data: a frame header must have come before it.
    if (marker === 0xda || length < 2 || at + 2 + length > end) return null;
    // SOF0 to SOF15, which share their range with three other markers.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (length < 7) return null;
      const height = (byte(at + 5) << 8) | byte(at + 6);
      const width = (byte(at + 7) << 8) | byte(at + 8);
      return width > 0 && height > 0 ? { width, height } : null;
    }
    at += 2 + length;
  }
  return null;
}

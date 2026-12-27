/**
 * An error whose message is written for the reader. What they cannot act on, but whoever looks into
 * it needs, goes into `details`, or is taken from the `cause`.
 */
export class ReadableError extends Error {
  constructor(
    message: string,
    readonly details?: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'ReadableError';
  }
}

/** Text of unknown origin as one short line. */
export function oneLine(text: string, max: number): string {
  const line = text.replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ').trim();
  return line.length > max ? `${line.slice(0, max)}…` : line;
}

export const nameAndMessage = (cause: unknown) =>
  oneLine(cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause), 200);

/**
 * What to show for a failure: a message, and under it a line of details if there are any
 * (`ErrorMessage` sets them apart). `fallback` is the message for an error not meant for readers.
 */
export function describeError(cause: unknown, fallback: string): string {
  const readable = cause instanceof ReadableError;
  const origin = readable ? cause.cause : cause;
  const details =
    (readable && cause.details) || (origin === undefined ? '' : nameAndMessage(origin));
  const message = readable ? cause.message : fallback;
  return details ? `${message}\n${details}` : message;
}

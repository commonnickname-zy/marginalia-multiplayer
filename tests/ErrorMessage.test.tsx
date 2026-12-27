import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/api/client';
import { ErrorMessage } from '../src/components/ErrorMessage';
import { describeError, ReadableError } from '../src/errors';
import { ReaderError } from '../src/reader/ReaderAdapter';

describe('describeError', () => {
  it('keeps a message meant for readers, and adds details only where there are any', () => {
    expect(describeError(new ApiError(409, 'conflict', 'It changed.'), 'Oops.')).toBe(
      'It changed.',
    );
    expect(describeError(new ApiError(500, 'internal', 'Broken.', 'HTTP 500'), 'Oops.')).toBe(
      'Broken.\nHTTP 500',
    );
    const cause = new Error('File not found:\n  content.opf');
    expect(describeError(new ReaderError('corrupt', 'Not an EPUB.', { cause }), 'Oops.')).toBe(
      'Not an EPUB.\nError: File not found: content.opf',
    );
  });

  it('puts any other error under the message for the occasion', () => {
    const full = new DOMException('The disk is full.', 'QuotaExceededError');
    expect(describeError(full, 'Could not store it.')).toBe(
      'Could not store it.\nQuotaExceededError: The disk is full.',
    );
    expect(describeError('a mere string', 'Oops.')).toBe('Oops.\na mere string');
    expect(describeError(new Error('x'.repeat(500)), 'Oops.').length).toBeLessThan(220);
  });
});

describe('ErrorMessage', () => {
  it('has nothing to copy without details', () => {
    render(<ErrorMessage text={describeError(new ReadableError('Too many.'), '')} />);
    expect(screen.getByRole('alert')).toHaveTextContent(/^Too many\.$/);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('copies the message with its details', async () => {
    const user = userEvent.setup();
    render(<ErrorMessage text={'It broke.\nHTTP 502 · GET /api/me'} />);
    await user.click(screen.getByRole('button', { name: 'Copy error details' }));
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
    expect(await navigator.clipboard.readText()).toBe('It broke.\nHTTP 502 · GET /api/me');
  });

  it('selects the details when the browser does not let it copy', async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    render(<ErrorMessage text={'It broke.\nHTTP 502 · GET /api/me'} />);
    await act(() => user.click(screen.getByRole('button', { name: 'Copy error details' })));
    expect(window.getSelection()?.toString()).toBe('HTTP 502 · GET /api/me');
    expect(screen.queryByRole('button', { name: 'Copied' })).toBeNull();
  });
});

import { render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { FERMAT_QUOTES, Fermat } from '../src/components/Fermat';

afterEach(() => vi.restoreAllMocks());

it('says one of the quotes, and keeps to it until the page is opened again', () => {
  const random = vi.spyOn(Math, 'random');
  const said = [0, 0.5, 0.999].map((value) => {
    random.mockReturnValue(value);
    const view = render(<Fermat />);
    const quote = screen.getByRole('blockquote').textContent;
    random.mockReturnValue(0.4);
    view.rerender(<Fermat />);
    expect(screen.getByRole('blockquote')).toHaveTextContent(quote!);
    view.unmount();
    return quote;
  });
  expect(said).toEqual(FERMAT_QUOTES.map((quote) => `“${quote}”`));
});

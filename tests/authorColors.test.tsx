import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { AUTHOR_COLORS, defaultColor } from '../src/annotations/authorColors';
import { ApiError } from '../src/api/client';
import { Root } from '../src/app/Root';
import { recallMember } from '../src/app/rememberedMember';
import { AuthorColorsProvider, AuthorName } from '../src/components/AuthorName';
import { contrast, parseHex } from '../src/theme/color';
import { FakeReader, MemoryNoteRepository, fakeApi, memoryLibrary, readerMe } from './fakeReader';

const colorOf = (element: HTMLElement) =>
  element.closest<HTMLElement>('.author-name')!.style.getPropertyValue('--author');

describe('writers’ colours', () => {
  it('are the same every time for someone who has not chosen, and use the whole choice', () => {
    expect(defaultColor('ada')).toBe(defaultColor('ada'));
    const used = new Set(Array.from({ length: 200 }, (_, i) => defaultColor(`member-${i}`)));
    expect([...used].sort()).toEqual(AUTHOR_COLORS.map(({ color }) => color).sort());
  });

  const show = (
    color: string | null,
    areas: Parameters<typeof AuthorColorsProvider>[0]['areas'],
  ) => {
    cleanup();
    render(
      <AuthorColorsProvider ownId="me" ownColor="#2e6b3e" areas={areas}>
        <AuthorName author={{ authorKey: 'ada', pseudonym: 'Ada', color }} />
        <AuthorName author={{ authorKey: 'me', pseudonym: 'Me', color: '#ff0000' }} />
      </AuthorColorsProvider>,
    );
    return colorOf(screen.getByText('Ada'));
  };

  it('are as chosen where that can be read, and otherwise only lighter or darker', () => {
    expect(show('#7a3e2b', null)).toBe('#7a3e2b');
    const night = parseHex('#101820');
    const lighter = show('#7a3e2b', [night]);
    expect(lighter).not.toBe('#7a3e2b');
    expect(contrast(parseHex(lighter), night)).toBeGreaterThanOrEqual(4.5);
  });

  it('fall back to the usual colour when there is none, or not a colour', () => {
    expect(show(null, null)).toBe(defaultColor('ada'));
    expect(show('red;}', null)).toBe(defaultColor('ada'));
  });

  it('follow the member’s own latest choice, whatever the notes said when they were read', () => {
    show(null, null);
    expect(colorOf(screen.getByText('Me'))).toBe('#2e6b3e');
  });
});

describe('choosing a colour', () => {
  beforeEach(() => localStorage.clear());

  async function openPicker(api = fakeApi()) {
    const user = userEvent.setup();
    render(
      <Root
        api={api}
        createReader={() => new FakeReader()}
        noteRepository={new MemoryNoteRepository()}
        library={memoryLibrary()}
      />,
    );
    await user.click(await screen.findByRole('button', { name: 'Reader One' }));
    expect(screen.getByRole('dialog', { name: 'Your color' })).toBeInTheDocument();
    return { user, api };
  }
  const own = () => colorOf(screen.getByText('Reader One'));

  it('starts from the colour in use, and saves a named one at once', async () => {
    const { user, api } = await openPicker();
    const current = AUTHOR_COLORS.find(({ color }) => color === defaultColor(readerMe.member.id))!;
    expect(screen.getByRole('radio', { name: current.name })).toBeChecked();
    expect(own()).toBe(current.color);

    const other = AUTHOR_COLORS.find((choice) => choice !== current)!;
    await user.click(screen.getByRole('radio', { name: other.name }));
    expect(api.setColor).toHaveBeenCalledExactlyOnceWith(other.color);
    await waitFor(() => expect(recallMember()?.member.color).toBe(other.color));
    expect(own()).toBe(other.color);
    expect(screen.getByRole('radio', { name: other.name })).toBeChecked();
  });

  it('shows any other colour while it is being picked, and saves only the last', async () => {
    const { user, api } = await openPicker();
    const input = screen.getByLabelText('Any other color');
    fireEvent.input(input, { target: { value: '#112233' } });
    expect(own()).toBe('#112233');
    fireEvent.input(input, { target: { value: '#332211' } });
    expect(own()).toBe('#332211');
    expect(api.setColor).not.toHaveBeenCalled();

    // Closed without choosing: back to what it was.
    await user.keyboard('{Escape}');
    expect(own()).toBe(defaultColor(readerMe.member.id));

    await user.click(screen.getByRole('button', { name: 'Reader One' }));
    const again = screen.getByLabelText('Any other color');
    fireEvent.input(again, { target: { value: '#332211' } });
    act(() => void again.dispatchEvent(new Event('change', { bubbles: true })));
    expect(api.setColor).toHaveBeenCalledExactlyOnceWith('#332211');
    await waitFor(() => expect(recallMember()?.member.color).toBe('#332211'));
    await user.keyboard('{Escape}');
    expect(own()).toBe('#332211');
  });

  it('goes back and says so when it cannot be saved', async () => {
    const api = fakeApi();
    api.setColor.mockRejectedValue(new ApiError(0, 'network', 'Could not reach the server.'));
    const { user } = await openPicker(api);
    const other = AUTHOR_COLORS.find(({ color }) => color !== defaultColor(readerMe.member.id))!;
    await user.click(screen.getByRole('radio', { name: other.name }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach the server.');
    expect(own()).toBe(defaultColor(readerMe.member.id));
  });
});

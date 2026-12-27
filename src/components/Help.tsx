import type { ReactNode } from 'react';

interface Topic {
  title: string;
  entries: Array<[what: string, how: ReactNode]>;
}

const keys = (combination: string) => <kbd>{combination}</kbd>;

/** Only what cannot be seen from the controls themselves. Keep each to a sentence or two. */
const TOPICS: Topic[] = [
  {
    title: 'Notes',
    entries: [
      ['Add a note', 'Select text in the book, then press “Add note” beside it.'],
      ['Add a picture', 'Paste it while writing a note or a reply.'],
      ['Reply', 'Click a note to open its discussion.'],
      [
        'Go from note to note',
        <>
          Use the arrows above and below the notes, or {keys('Alt+Shift+P')} and{' '}
          {keys('Alt+Shift+N')}.
        </>,
      ],
      ['See what is new', 'Notes update when you return to this window, or press “Refresh notes”.'],
    ],
  },
  {
    title: 'Reading',
    entries: [
      [
        'Move through the book',
        'The strip beside the chapters is the whole book: the box is where you are, the lines are chapters, the small dashes are pictures and the colored marks are notes. Click or drag in it.',
      ],
      ['Search', <>{keys('Alt+Shift+F')} searches the book and its notes.</>],
      [
        'Make room for notes',
        'Drag the line between the text and the notes. Double-click it to reset.',
      ],
    ],
  },
  {
    title: 'Shelf',
    entries: [
      ['Open a book', 'Double-click it.'],
      [
        '“Not on this device”',
        'This browser has no copy of the book. Select it, then choose exactly the same file from your computer.',
      ],
    ],
  },
  {
    title: 'You',
    entries: [
      ['Change your color', 'Click your name at the top.'],
      ['Use another browser', 'There is no password: ask an owner for a sign-in link.'],
    ],
  },
];

/** Contents of the Help window. */
export function Help() {
  return (
    <>
      {TOPICS.map(({ title, entries }) => (
        <section key={title}>
          <h3 className="section-label">{title}</h3>
          <dl className="help">
            {entries.map(([what, how]) => (
              <div key={what}>
                <dt>{what}</dt>
                <dd>{how}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </>
  );
}

import { useState } from 'react';

/** Made up, after his note that a margin was too small for his proof. It took from 1637 to 1995. */
export const FERMAT_QUOTES = [
  'At last, a margin large enough to contain it.',
  'I have a truly marvelous opinion of this app, which this margin is just wide enough to contain.',
  'Had I had these margins, you would have been spared 358 years of trouble.',
] as const;

const pick = () => FERMAT_QUOTES[Math.floor(Math.random() * FERMAT_QUOTES.length)];

/** Pierre de Fermat approves of the margins, in other words each time a page with him opens. */
export function Fermat() {
  const [quote] = useState(pick);
  return (
    <figure className="fermat">
      <div className="fermat__portrait" role="img" aria-label="Portrait of Pierre de Fermat" />
      <div>
        <blockquote className="fermat__quote">“{quote}”</blockquote>
        <figcaption className="muted">Pierre de Fermat (probably)</figcaption>
      </div>
    </figure>
  );
}

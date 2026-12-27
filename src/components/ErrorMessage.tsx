import { useEffect, useRef, useState } from 'react';
import { IconButton } from './IconButton';
import { copyIcon, saveIcon } from './icons';

/** Shows a text from `describeError`: the message, then its details, ready to be passed on. */
export function ErrorMessage({ text }: { text: string }) {
  const [message, details] = text.split('\n');
  return (
    <div role="alert" className="alert">
      {message}
      {details && <Details key={text} text={text} details={details} />}
    </div>
  );
}

function Details({ text, details }: { text: string; details: string }) {
  const [copied, setCopied] = useState(false);
  const detailsRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      // The browser refused: leave the details selected, to be copied by hand.
      if (detailsRef.current) window.getSelection()?.selectAllChildren(detailsRef.current);
    }
  };

  return (
    <div className="alert__details">
      <span ref={detailsRef}>{details}</span>
      <IconButton
        icon={copied ? saveIcon : copyIcon}
        label={copied ? 'Copied' : 'Copy error details'}
        onClick={() => void copy()}
      />
    </div>
  );
}

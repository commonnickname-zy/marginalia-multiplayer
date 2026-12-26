import { useEffect, useState } from 'react';
import { imagePath } from '../../shared/api';
import type { NoteImage } from '../domain/types';

/** A picture's address, on the server or, while this component is there, on this device. */
function useImageUrl({ id, blob }: NoteImage): string | undefined {
  const [local, setLocal] = useState<string>();
  useEffect(() => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    setLocal(url);
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  return blob ? local : imagePath(id);
}

/** As wide as its place allows. A click opens it in a tab of its own, at full size. */
export function NotePicture({ image, alt }: { image: NoteImage; alt: string }) {
  const url = useImageUrl(image);
  return (
    <a className="note-picture" href={url} target="_blank" rel="noopener" title="Open full size">
      <img src={url} alt={alt} width={image.width} height={image.height} />
    </a>
  );
}

/** In a draft: small, with a way to take it out again. */
export function PictureThumbnail({ image, alt }: { image: NoteImage; alt: string }) {
  return <img className="picture-thumb" src={useImageUrl(image)} alt={alt} />;
}

import { useEffect, useState } from 'react';
import { api } from '../../services/api';

export default function PoReceiptPhoto({ reference, alt, style, openFull = false }) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    let active = true;
    if (reference) {
      api.getPoReceiptPhotoUrl(reference).then(url => {
        if (active) setResult({ reference, url });
      }).catch(() => {
        if (active) setResult({ reference, failed: true });
      });
    }
    return () => { active = false; };
  }, [reference]);

  if (!reference || result?.reference !== reference) return null;
  if (result.failed) return <span role="status">Foto bukti belum bisa dibuka.</span>;
  const photo = <img src={result.url} alt={alt} style={style} />;
  return openFull ? <a href={result.url} target="_blank" rel="noreferrer">{photo}</a> : photo;
}

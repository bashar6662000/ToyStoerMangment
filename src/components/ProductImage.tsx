import { useEffect, useState } from 'react';
import { Package } from 'lucide-react';
import { GENERATED_ASSETS } from '../lib/formatters';

export function ProductImage({
  src,
  alt,
  className = 'h-12 w-12 rounded-lg',
}: {
  src?: string;
  alt: string;
  className?: string;
}) {
  const effectiveSrc = src && src.trim() ? src : GENERATED_ASSETS.defaultProduct;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [effectiveSrc]);

  if (failed) {
    return (
      <div
        className={`${className} flex items-center justify-center bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 border border-slate-200 dark:border-slate-700 shrink-0`}
        aria-label={alt}
      >
        <Package className="h-1/2 w-1/2 max-h-8 max-w-8" />
      </div>
    );
  }

  return (
    <img
      src={effectiveSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${className} object-cover border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 shrink-0`}
    />
  );
}

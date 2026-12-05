'use client';

import React, { useEffect, useState } from 'react';
import { Leaf } from 'lucide-react';
import { localPhotoStorage } from '@/src/lib/photo-storage';

interface FoodImageProps {
  src?: string | null;
  photoId?: string | null;
  alt: string;
  className?: string;
  fallbackLabel?: string;
}

export function FoodImage({
  src,
  photoId,
  alt,
  className = '',
  fallbackLabel,
}: FoodImageProps) {
  const [loadedPhoto, setLoadedPhoto] = useState<{
    id: string;
    url: string;
  } | null>(null);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  useEffect(() => {
    if (src || !photoId) return;
    let active = true;
    void localPhotoStorage.getPhoto(photoId).then((dataUrl) => {
      if (active) {
        setLoadedPhoto({ id: photoId, url: dataUrl || '' });
      }
    });
    return () => {
      active = false;
    };
  }, [src, photoId]);

  const resolvedUrl =
    src || (photoId && loadedPhoto?.id === photoId ? loadedPhoto.url : '');
  const failed = Boolean(resolvedUrl && failedUrl === resolvedUrl);

  if (failed || !resolvedUrl) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex flex-col items-center justify-center bg-light-secondary-container/65 dark:bg-dark-secondary-container/65 text-light-on-secondary-container dark:text-dark-on-secondary-container select-none ${className}`}
      >
        <Leaf className="w-6 h-6 opacity-80" aria-hidden="true" />
        {fallbackLabel ? (
          <span className="mt-1 text-[11px] font-medium opacity-80 px-2 text-center truncate max-w-full">
            {fallbackLabel}
          </span>
        ) : null}
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={resolvedUrl}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailedUrl(resolvedUrl)}
      className={className}
    />
  );
}

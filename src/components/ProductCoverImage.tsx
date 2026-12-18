"use client";

import { useEffect, useState } from "react";
import { uploadsUrl } from "@/lib/api";
import { loadImageBackdrop } from "@/lib/imageBackdrop";

export const PRODUCT_PLACEHOLDER_SRC = "/product-placeholder.jpg";

type ProductCoverImageProps = {
  imageUrl?: string | null;
  alt?: string;
  /** Container width / height. */
  aspect: number;
};

/**
 * Shows the whole photo. The container must be `relative overflow-hidden bg-white`.
 * Photos with their own background get a blurred copy behind them instead of white bars.
 */
export function ProductCoverImage({ imageUrl, alt = "", aspect }: ProductCoverImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [backdrop, setBackdrop] = useState<{ src: string; url: string | null } | null>(null);

  const photoSrc = uploadsUrl(imageUrl);
  const hasPhoto = photoSrc !== "" && failedSrc !== photoSrc;

  useEffect(() => {
    if (!hasPhoto) return;
    let active = true;
    loadImageBackdrop(photoSrc, aspect).then((url) => {
      if (active) setBackdrop({ src: photoSrc, url });
    });
    return () => {
      active = false;
    };
  }, [photoSrc, hasPhoto, aspect]);

  const backdropUrl = hasPhoto && backdrop?.src === photoSrc ? backdrop.url : null;

  return (
    <>
      {backdropUrl && (
        <img
          src={backdropUrl}
          alt=""
          aria-hidden
          className="absolute inset-0 w-full h-full object-cover scale-125 blur-xl"
        />
      )}
      <img
        src={hasPhoto ? photoSrc : PRODUCT_PLACEHOLDER_SRC}
        alt={alt}
        className={`relative w-full h-full object-contain ${
          backdropUrl ? "" : "p-3 group-hover:scale-105 transition-transform duration-300"
        }`}
        onError={() => {
          if (hasPhoto) setFailedSrc(photoSrc);
        }}
      />
    </>
  );
}

import React, { useEffect, useMemo, useState } from 'react';
import { Images, X } from 'lucide-react';
import {
  DEFAULT_SITE_SETTINGS,
  GalleryImageItem,
  loadSettingsSynced,
  sanitizeExternalUrl,
} from '../../lib/catalogSync';
import { DEFAULT_GALLERY_FALLBACK_SLIDES } from '../../lib/defaultShowcaseMedia';

function buildLoopRow(items: GalleryImageItem[], minCount = 8): GalleryImageItem[] {
  if (items.length === 0) return [];
  const repeated: GalleryImageItem[] = [];
  while (repeated.length < minCount) {
    for (const item of items) {
      repeated.push(item);
    }
  }
  return repeated;
}

export default function SlidingPhotoShowcase() {
  const [galleryImages, setGalleryImages] = useState<GalleryImageItem[]>([]);
  const [brokenUrls, setBrokenUrls] = useState<Record<string, boolean>>({});
  const [lightboxItem, setLightboxItem] = useState<GalleryImageItem | null>(null);

  useEffect(() => {
    let active = true;
    const sync = () => {
      loadSettingsSynced().then((settings) => {
        if (!active) return;
        const raw = Array.isArray(settings?.galleryImages)
          ? settings.galleryImages
          : DEFAULT_SITE_SETTINGS.galleryImages;
        const clean = raw.filter(
          (img: any) => img && typeof img.url === 'string' && sanitizeExternalUrl(img.url)
        );
        setGalleryImages(clean);
      });
    };
    sync();
    window.addEventListener('uop-settings-updated', sync);
    return () => {
      active = false;
      window.removeEventListener('uop-settings-updated', sync);
    };
  }, []);

  const displayImages = useMemo(() => {
    if (galleryImages.length > 0) return galleryImages;
    return DEFAULT_GALLERY_FALLBACK_SLIDES;
  }, [galleryImages]);

  const rows = useMemo(() => {
    if (displayImages.length === 0) return [];
    const rowCount = displayImages.length >= 9 ? 3 : 2;
    const buckets: GalleryImageItem[][] = Array.from({ length: rowCount }, () => []);
    displayImages.forEach((img, idx) => {
      buckets[idx % rowCount].push(img);
    });
    return buckets.map((bucket, rowIdx) => {
      const source =
        bucket.length > 0
          ? bucket
          : [...displayImages].slice(rowIdx % displayImages.length).concat(
              displayImages.slice(0, rowIdx % displayImages.length)
            );
      const baseLoop = buildLoopRow(source, 8);
      return {
        rowIdx,
        direction: rowIdx % 2 === 0 ? 'left' : 'right',
        durationSec: 40 + rowIdx * 8,
        items: [...baseLoop, ...baseLoop],
      };
    });
  }, [displayImages]);

  if (rows.length === 0) {
    return null;
  }

  return (
    <section
      aria-label="Campus & Moments Auto-Sliding Gallery"
      className="relative bg-[#05060b] text-white border-t border-slate-800/90 py-14 sm:py-16 overflow-hidden"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mb-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-rose-400 mb-1.5 flex items-center gap-1.5">
              <Images className="w-3.5 h-3.5" />
              <span>Campus &amp; Moments</span>
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              আমাদের শিক্ষাঙ্গনের বিশেষ মুহূর্ত
            </h2>
          </div>
          <p className="text-xs sm:text-sm text-slate-400 tabular-nums">
            {galleryImages.length > 0
              ? `${galleryImages.length} টি সংরক্ষিত মুহূর্ত · ক্লিক করে পূর্ণ ছবি দেখুন`
              : 'স্টুডিও হাইলাইটস · ক্লিক করে পূর্ণ ছবি দেখুন'}
          </p>
        </div>
      </div>

      {/* Continuous Opposing Multi-Row Marquee (Natural Aspect Ratio, Zero Head Cropping) */}
      <div className="relative space-y-4">
        <div
          aria-hidden="true"
          className="hidden sm:block pointer-events-none absolute inset-y-0 left-0 w-16 md:w-28 z-10 bg-gradient-to-r from-[#05060b] to-transparent"
        />
        <div
          aria-hidden="true"
          className="hidden sm:block pointer-events-none absolute inset-y-0 right-0 w-16 md:w-28 z-10 bg-gradient-to-l from-[#05060b] to-transparent"
        />

        {rows.map((row) => (
          <div key={row.rowIdx} className="uop-marquee-row w-full overflow-hidden">
            <div
              className={
                row.direction === 'left'
                  ? 'uop-marquee-track-left gap-4 px-2 items-center'
                  : 'uop-marquee-track-right gap-4 px-2 items-center'
              }
              style={
                {
                  '--marquee-duration': `${row.durationSec}s`,
                } as React.CSSProperties
              }
            >
              {row.items.map((item, idx) => {
                const safeSrc = sanitizeExternalUrl(item.url);
                const isBroken = brokenUrls[item.id];
                return (
                  <button
                    key={`${row.rowIdx}-${item.id}-${idx}`}
                    type="button"
                    onClick={() => setLightboxItem(item)}
                    className="group relative h-48 sm:h-56 md:h-64 w-auto min-w-[180px] max-w-[460px] rounded-2xl overflow-hidden border border-white/10 bg-[#0d1018] shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                  >
                    {!isBroken && safeSrc ? (
                      <img
                        src={safeSrc}
                        alt={item.caption || 'Unknown Of Physics Showcase'}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setBrokenUrls((prev) => ({ ...prev, [item.id]: true }))
                        }
                        className="h-full w-full object-cover object-top block group-hover:scale-[1.03] transition-transform duration-500"
                      />
                    ) : (
                      <div className="w-64 h-full bg-gradient-to-br from-slate-900 via-[#141724] to-slate-950 flex flex-col items-center justify-center p-5 text-center">
                        <Images className="w-7 h-7 text-rose-400/80 mb-2" />
                        <span className="text-xs font-bold text-slate-200">
                          {item.caption || 'Unknown Of Physics'}
                        </span>
                      </div>
                    )}
                    {item.caption && (
                      <>
                        <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/85 via-black/35 to-transparent pointer-events-none" />
                        <span className="absolute bottom-2.5 left-3.5 right-3.5 text-left text-xs font-semibold text-white truncate">
                          {item.caption}
                        </span>
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Lightbox Modal */}
      {lightboxItem && (
        <div
          className="fixed inset-0 z-[180] flex items-center justify-center p-4 bg-slate-950/90 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxItem(null)}
        >
          <div
            className="relative max-w-4xl w-full bg-slate-900 rounded-3xl overflow-hidden border border-slate-800 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLightboxItem(null)}
              aria-label="Close photo preview"
              className="absolute top-3 right-3 z-10 w-10 h-10 rounded-xl bg-black/75 text-white hover:bg-black flex items-center justify-center transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="bg-black max-h-[82vh] flex items-center justify-center">
              <img
                src={sanitizeExternalUrl(lightboxItem.url)}
                alt={lightboxItem.caption || 'Gallery preview'}
                referrerPolicy="no-referrer"
                className="max-h-[82vh] w-auto max-w-full object-contain"
              />
            </div>
            {lightboxItem.caption && (
              <div className="px-6 py-4 border-t border-slate-800">
                <p className="text-sm font-bold text-white">
                  {lightboxItem.caption}
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

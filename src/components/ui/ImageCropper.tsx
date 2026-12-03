import React, { useState, useCallback, useEffect } from 'react';
import Cropper from 'react-easy-crop';
import type { Point, Area } from 'react-easy-crop';
import { X, Crop, Loader2 } from 'lucide-react';

interface ImageCropperProps {
  image: string;
  onCropComplete: (croppedImage: string) => void;
  onCancel: () => void;
  onUseOriginal?: () => void;
  aspect?: number;
  allowFreeAspect?: boolean;
}

const ASPECT_PRESETS = [
  { id: 'original', label: 'Original Ratio', value: null as number | null },
  { id: '16:9', label: '16:9 Banner', value: 16 / 9 },
  { id: '4:3', label: '4:3 Card', value: 4 / 3 },
  { id: '1:1', label: '1:1 Square', value: 1 },
  { id: '3:4', label: '3:4 Portrait', value: 3 / 4 },
];

export default function ImageCropper({
  image,
  onCropComplete,
  onCancel,
  onUseOriginal,
  aspect = 1,
  allowFreeAspect = true,
}: ImageCropperProps) {
  const [crop, setCrop] = useState<Point>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [naturalAspect, setNaturalAspect] = useState<number>(aspect || 16 / 9);
  const [selectedPreset, setSelectedPreset] = useState<string>(
    allowFreeAspect ? 'original' : 'custom'
  );
  const [customAspect, setCustomAspect] = useState<number>(aspect || 1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        const nat = img.naturalWidth / img.naturalHeight;
        setNaturalAspect(nat);
      }
    };
    img.src = image;
  }, [image]);

  const activeAspect =
    selectedPreset === 'original'
      ? naturalAspect
      : selectedPreset === 'custom'
      ? customAspect
      : ASPECT_PRESETS.find((p) => p.id === selectedPreset)?.value || naturalAspect;

  const onCropChange = (nextCrop: Point) => setCrop(nextCrop);
  const onZoomChange = (nextZoom: number) => setZoom(nextZoom);

  const handleCropComplete = useCallback((_area: Area, pixels: Area) => {
    setCroppedAreaPixels(pixels);
  }, []);

  const createCroppedImage = async () => {
    if (!croppedAreaPixels) return;
    setLoading(true);

    try {
      const canvas = document.createElement('canvas');
      const img = new Image();
      img.src = image;

      await new Promise((resolve) => {
        img.onload = resolve;
      });

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        setLoading(false);
        return;
      }

      canvas.width = Math.max(1, Math.round(croppedAreaPixels.width));
      canvas.height = Math.max(1, Math.round(croppedAreaPixels.height));

      ctx.drawImage(
        img,
        croppedAreaPixels.x,
        croppedAreaPixels.y,
        croppedAreaPixels.width,
        croppedAreaPixels.height,
        0,
        0,
        canvas.width,
        canvas.height
      );

      const base64Image = canvas.toDataURL('image/jpeg', 0.92);
      onCropComplete(base64Image);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-900/90 backdrop-blur-md">
      <div className="relative w-full max-w-2xl bg-white dark:bg-slate-900 rounded-3xl overflow-hidden border border-slate-200 dark:border-slate-800 shadow-2xl">
        <div className="p-5 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center">
          <div>
            <h3 className="font-black text-slate-900 dark:text-white uppercase italic tracking-tight">
              Crop &amp; Adjust Photo
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              যেকোনো সাইজ বা রেশিও বেছে নিন অথবা Use Original চাপুন
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full text-slate-500"
          >
            <X size={20} />
          </button>
        </div>

        <div className="relative h-[340px] sm:h-[390px] bg-slate-950">
          <Cropper
            image={image}
            crop={crop}
            zoom={zoom}
            aspect={activeAspect}
            onCropChange={onCropChange}
            onCropComplete={handleCropComplete}
            onZoomChange={onZoomChange}
          />
        </div>

        <div className="p-6 sm:p-7 space-y-5">
          {allowFreeAspect && (
            <div className="flex flex-wrap items-center gap-2">
              {ASPECT_PRESETS.map((preset) => {
                const active = selectedPreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setSelectedPreset(preset.id);
                      if (preset.value) setCustomAspect(preset.value);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors ${
                      active
                        ? 'bg-rose-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex items-center gap-4">
            <span className="text-[10px] font-black uppercase text-slate-400">Zoom</span>
            <input
              type="range"
              min={1}
              max={3}
              step={0.05}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="flex-1 accent-rose-600"
            />
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={onCancel}
              className="px-5 py-3.5 font-bold text-slate-500 dark:text-slate-400 uppercase text-xs tracking-widest"
            >
              Cancel
            </button>
            {onUseOriginal && (
              <button
                type="button"
                onClick={onUseOriginal}
                className="flex-1 py-3.5 px-4 rounded-2xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-black uppercase text-xs tracking-widest hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                Use Original (Full Size)
              </button>
            )}
            <button
              type="button"
              onClick={createCroppedImage}
              disabled={loading}
              className="flex-1 bg-slate-900 dark:bg-rose-600 hover:bg-rose-600 text-white py-3.5 px-6 rounded-2xl font-black uppercase text-xs tracking-widest flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              {loading ? <Loader2 className="animate-spin w-4 h-4" /> : <Crop className="w-4 h-4" />}
              Apply Crop
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

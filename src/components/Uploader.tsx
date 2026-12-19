import { ImageSquare, UploadSimple } from '@phosphor-icons/react';
import { motion } from 'motion/react';
import { useId, useState } from 'react';

/** Drop zone + file picker. Passes every chosen file on; the app trims to its limit and says so. */
export default function Uploader({ onFiles, max = 1, compact = false, id: fixedId, label = 'Add photo' }: { onFiles: (files: File[]) => void; max?: number; compact?: boolean; id?: string; label?: string }) {
  const [over, setOver] = useState(false);
  const autoId = useId();
  const id = fixedId ?? autoId;

  const take = (list: FileList | null) => {
    if (list?.length) onFiles([...list]);
  };

  return (
    <motion.label
      htmlFor={id}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files); }}
      whileHover={{ y: -3 }}
      whileTap={{ scale: 0.99 }}
      animate={over ? { scale: 1.02 } : { scale: 1 }}
      className={`group relative flex flex-col items-center justify-center overflow-hidden rounded-[28px] border-2 border-dashed text-center transition-colors duration-200 ${
        compact ? 'h-full gap-2 p-2 sm:p-4' : 'gap-4 px-6 py-14 sm:py-16'
      } ${over ? 'border-primary bg-rose-50' : 'border-secondary/60 bg-white/80 hover:border-primary hover:bg-white'}`}
    >
      <div className={`pointer-events-none absolute inset-0 bg-[radial-gradient(60%_60%_at_50%_0%,rgb(251_113_133/0.16),transparent)] transition-opacity duration-300 ${over ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`} />
      <span className={`relative grid place-items-center rounded-2xl bg-brand text-white shadow-[0_12px_24px_-10px_rgb(225_29_72/0.7)] animate-float ${compact ? 'h-11 w-11' : 'h-16 w-16'}`}>
        {compact ? <ImageSquare weight="bold" className="h-5 w-5" aria-hidden /> : <UploadSimple weight="bold" className="h-7 w-7" aria-hidden />}
      </span>
      <span className="relative">
        <span className={`block font-display text-ink ${compact ? 'text-base' : 'text-xl sm:text-2xl'}`}>
          {over ? 'Drop it here' : compact ? label : max > 1 ? 'Drop up to 3 photos' : 'Drop a photo or tap to upload'}
        </span>
        {!compact && <span className="mt-1.5 block text-sm text-muted">JPEG, PNG or WebP · up to 15 MB</span>}
      </span>
      {!compact && (
        <span className="relative hidden min-h-11 items-center rounded-full bg-ink sm:inline-flex px-6 text-sm font-bold text-white shadow-lg transition-transform duration-200 group-hover:scale-[1.03]">
          Choose {max > 1 ? 'photos' : 'a photo'}
        </span>
      )}
      {/* No HEIC in accept: iPhones then hand over a JPEG copy instead of a file we must refuse. */}
      <input
        id={id} type="file" className="sr-only" accept="image/jpeg,image/png,image/webp" multiple={max > 1}
        onChange={(e) => { take(e.target.files); e.target.value = ''; }}
      />
    </motion.label>
  );
}

import React from 'react';
import { X } from 'lucide-react';
import type { RestaurantIdentity } from '../types/restaurant';

interface AmbienteGalleryModalProps {
  open: boolean;
  identity: RestaurantIdentity;
  onClose: () => void;
}

export const AmbienteGalleryModal: React.FC<AmbienteGalleryModalProps> = ({
  open,
  identity,
  onClose,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-3xl bg-[#FAF6F0] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#3B2314]/15 pb-3">
          <div>
            <h3 className="font-display text-3xl font-bold text-[#3B2314]">
              Ambientes Reales de CASONA LOJAN@
            </h3>
            <p className="text-xs text-[#3B2314]/70">
              Fotografías reales del local en Loja de donde proviene nuestra atmósfera y paleta cromática.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-[#3B2314]/10 p-2 text-[#3B2314] hover:bg-[#3B2314]/20"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          {identity.galleryPhotos.map((item) => (
            <div
              key={item.file}
              className="overflow-hidden rounded-2xl border border-[#3B2314]/15 bg-white shadow-xs"
            >
              <img
                src={item.file}
                alt={item.label}
                className="h-52 w-full object-cover"
              />
              <div className="p-3 text-xs font-semibold text-[#3B2314]">
                {item.label}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

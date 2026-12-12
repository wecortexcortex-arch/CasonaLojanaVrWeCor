import React, { useState } from 'react';
import { X, Plus, Minus, AlertTriangle } from 'lucide-react';
import { mediaUrl } from '../lib/api';
import type { BrandPalette, Dish } from '../types/restaurant';

interface ModalDetallePlatoProps {
  dish: Dish | null;
  palette: BrandPalette;
  onClose: () => void;
  onAddToCart: (dish: Dish, quantity: number, notes: string) => void;
}

export const ModalDetallePlato: React.FC<ModalDetallePlatoProps> = ({
  dish,
  palette,
  onClose,
  onAddToCart,
}) => {
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState('');

  if (!dish) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-t-3xl p-6 shadow-2xl sm:rounded-3xl"
        style={{ backgroundColor: palette.cream, color: palette.espresso }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <span
              className="inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold"
              style={{
                backgroundColor: `${palette.colonialGreen}20`,
                color: palette.colonialGreen,
              }}
            >
              {dish.available ? 'Disponible ahora' : 'Agotado por hoy'}
            </span>
            <h3 className="mt-1.5 font-display text-3xl font-bold">
              {dish.name}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-black/10 p-2 hover:bg-black/20"
            aria-label="Cerrar detalle"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {dish.video ? (
          <video
            src={mediaUrl(dish.video)}
            controls
            playsInline
            className="mt-4 h-48 w-full rounded-2xl object-cover"
          />
        ) : dish.photo ? (
          <img
            src={mediaUrl(dish.photo)}
            alt={dish.name}
            referrerPolicy="no-referrer"
            className="mt-4 h-48 w-full rounded-2xl object-cover"
          />
        ) : null}

        <p className="mt-3 text-sm leading-relaxed opacity-85">
          {dish.description}
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          {dish.tags.map((tag) => (
            <span
              key={tag}
              className="rounded-lg bg-white px-2.5 py-1 text-xs font-medium"
            >
              {tag}
            </span>
          ))}
        </div>

        {dish.allergens.length > 0 && (
          <div
            className="mt-4 flex items-start gap-2 rounded-xl border p-3 text-xs"
            style={{
              borderColor: `${palette.toastedGold}66`,
              backgroundColor: `${palette.toastedGold}1F`,
            }}
          >
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0"
              style={{ color: palette.terracotta }}
            />
            <div>
              <strong>Alérgenos:</strong> {dish.allergens.join(', ')}.
            </div>
          </div>
        )}

        <div className="mt-4">
          <label className="block text-xs font-semibold">
            Indicaciones para cocina (opcional)
          </label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Ej. Sin cebolla, poco picante, café con leche..."
            className="mt-1 w-full rounded-xl border border-black/15 bg-white px-3 py-2 text-sm focus:outline-none"
          />
        </div>

        <div className="mt-5 flex items-center justify-between gap-4 border-t border-black/10 pt-4">
          <div className="flex items-center gap-2 rounded-xl border border-black/15 bg-white px-2 py-1">
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              className="p-1"
            >
              <Minus className="h-4 w-4" />
            </button>
            <span className="w-6 text-center text-sm font-bold">{quantity}</span>
            <button
              type="button"
              onClick={() => setQuantity((q) => q + 1)}
              className="p-1"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            disabled={!dish.available}
            onClick={() => {
              onAddToCart(dish, quantity, notes);
              setQuantity(1);
              setNotes('');
              onClose();
            }}
            className="flex-1 rounded-xl px-4 py-3 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-40"
            style={{
              backgroundColor: palette.colonialGreen,
              color: palette.cream,
            }}
          >
            {dish.available
              ? `Agregar al pedido · $${(dish.price * quantity).toFixed(2)}`
              : 'No disponible ahora'}
          </button>
        </div>
      </div>
    </div>
  );
};

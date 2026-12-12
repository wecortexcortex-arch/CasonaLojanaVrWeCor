import React from 'react';
import { Award, Flame, Plus } from 'lucide-react';
import { mediaUrl } from '../lib/api';
import type { BrandPalette, DailyPromo, Dish } from '../types/restaurant';

interface DestacadosHoyProps {
  promo: DailyPromo;
  dishes: Dish[];
  palette: BrandPalette;
  featuredTitle: string;
  orderButtonLabel: string;
  onSelectDish: (dish: Dish) => void;
  onQuickAdd: (dish: Dish) => void;
}

export const DestacadosHoy: React.FC<DestacadosHoyProps> = ({
  promo,
  dishes,
  palette,
  featuredTitle,
  orderButtonLabel,
  onSelectDish,
  onQuickAdd,
}) => {
  const featured = dishes.filter((d) => d.featured && d.available).slice(0, 3);

  return (
    <section className="space-y-4">
      {promo.active && (
        <div
          data-testid="daily-promo-banner"
          className="flex flex-col justify-between gap-4 overflow-hidden rounded-2xl p-4 shadow-sm sm:flex-row sm:items-center"
          style={{
            backgroundColor: palette.terracotta,
            color: palette.cream,
          }}
        >
          <div className="flex-1 space-y-1">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-white/20 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider">
              <Flame className="h-3 w-3" style={{ color: palette.toastedGold }} />
              {promo.badge}
            </span>
            <h2 className="font-display text-2xl font-bold leading-tight">
              {promo.title}
            </h2>
            <p className="text-xs opacity-95 sm:text-sm">{promo.description}</p>
          </div>
          {promo.imageUrl && (
            <div className="shrink-0 overflow-hidden rounded-xl shadow-md ring-2 ring-white/25 sm:w-56 md:w-64">
              <img
                data-testid="daily-promo-image"
                src={mediaUrl(promo.imageUrl)}
                alt={promo.title}
                referrerPolicy="no-referrer"
                className="h-36 w-full object-cover sm:h-32"
              />
            </div>
          )}
        </div>
      )}

      {featured.length > 0 && (
        <div>
          <div className="mb-3 flex items-center justify-between">
            <h2
              className="flex items-center gap-2 font-display text-2xl font-bold"
              style={{ color: palette.espresso }}
            >
              <Award className="h-5 w-5" style={{ color: palette.colonialGreen }} />
              {featuredTitle}
            </h2>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            {featured.map((dish) => (
              <div
                key={dish.id}
                onClick={() => onSelectDish(dish)}
                className="group flex cursor-pointer flex-col justify-between rounded-2xl border border-black/10 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
              >
                <div>
                  {dish.photo && (
                    <img
                      src={mediaUrl(dish.photo)}
                      alt={dish.name}
                      referrerPolicy="no-referrer"
                      className="mb-3 h-32 w-full rounded-xl object-cover"
                    />
                  )}
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className="rounded-md px-2 py-0.5 text-[11px] font-semibold"
                      style={{
                        backgroundColor: `${palette.colonialGreen}18`,
                        color: palette.colonialGreen,
                      }}
                    >
                      {dish.tags[0] || 'Recomendado'}
                    </span>
                    <span
                      className="text-base font-bold"
                      style={{ color: palette.terracotta }}
                    >
                      ${dish.price.toFixed(2)}
                    </span>
                  </div>
                  <h3
                    className="mt-2 font-display text-xl font-bold"
                    style={{ color: palette.espresso }}
                  >
                    {dish.name}
                  </h3>
                  <p className="mt-1 line-clamp-2 text-xs leading-relaxed opacity-75">
                    {dish.description}
                  </p>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-black/10 pt-3">
                  <span className="text-[11px] font-medium opacity-60">
                    Ver detalle
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onQuickAdd(dish);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition"
                    style={{
                      backgroundColor: palette.colonialGreen,
                      color: palette.cream,
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {orderButtonLabel}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};

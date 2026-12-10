import React from 'react';
import { Coffee, MapPin, Clock, Sparkles, Home, UtensilsCrossed } from 'lucide-react';
import type { DeliveryMode, RestaurantIdentity } from '../types/restaurant';

interface HeaderRestauranteProps {
  identity: RestaurantIdentity;
  deliveryMode: DeliveryMode;
  tableNumber: string;
  onChangeDeliveryMode: (mode: DeliveryMode) => void;
  onChangeTable: (table: string) => void;
  onOpenAmbiente: () => void;
}

export const HeaderRestaurante: React.FC<HeaderRestauranteProps> = ({
  identity,
  deliveryMode,
  tableNumber,
  onChangeDeliveryMode,
  onChangeTable,
  onOpenAmbiente,
}) => {
  const { palette, siteConfig } = identity;
  const bg = siteConfig.heroBackground;

  return (
    <header
      className="relative overflow-hidden rounded-2xl shadow-lg"
      style={{ backgroundColor: palette.espresso, color: palette.cream }}
    >
      <div className="absolute inset-0 opacity-30">
        {bg.type === 'video' ? (
          <video
            src={bg.url}
            autoPlay
            loop
            muted
            playsInline
            className="h-full w-full object-cover"
          />
        ) : (
          <img
            src={bg.url}
            alt={siteConfig.heroTitle}
            className="h-full w-full object-cover"
          />
        )}
        <div
          className="absolute inset-0"
          style={{
            background: `linear-gradient(to top, ${palette.espresso} 10%, ${palette.espresso}CC 60%, transparent 100%)`,
          }}
        />
      </div>

      <div className="relative z-10 p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium tracking-wide"
            style={{
              backgroundColor: `${palette.colonialGreen}E6`,
              borderColor: `${palette.toastedGold}66`,
              color: palette.cream,
            }}
          >
            <Coffee className="h-3.5 w-3.5" style={{ color: palette.toastedGold }} />
            <span>DESDE {identity.sinceYear} · {identity.city.toUpperCase()}</span>
          </div>

          {/* Delivery Mode Toggle: Domicilio vs En el Local */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl bg-black/30 p-1 backdrop-blur-xs">
              <button
                type="button"
                onClick={() => onChangeDeliveryMode('DOMICILIO')}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition"
                style={
                  deliveryMode === 'DOMICILIO'
                    ? { backgroundColor: palette.terracotta, color: palette.cream }
                    : { color: `${palette.cream}BF` }
                }
              >
                <Home className="h-3.5 w-3.5" />
                A Domicilio
              </button>
              <button
                type="button"
                onClick={() => onChangeDeliveryMode('MESA')}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition"
                style={
                  deliveryMode === 'MESA'
                    ? { backgroundColor: palette.colonialGreen, color: palette.cream }
                    : { color: `${palette.cream}BF` }
                }
              >
                <UtensilsCrossed className="h-3.5 w-3.5" />
                En el Local
              </button>
            </div>

            {deliveryMode === 'MESA' && (
              <select
                aria-label="Seleccionar mesa"
                value={tableNumber}
                onChange={(e) => onChangeTable(e.target.value)}
                className="rounded-lg border bg-black/35 px-2.5 py-1 text-xs font-semibold focus:outline-none"
                style={{
                  borderColor: `${palette.toastedGold}80`,
                  color: palette.cream,
                }}
              >
                <option value="Mesa 1">Mesa 1 · Patio</option>
                <option value="Mesa 2">Mesa 2 · Corredor</option>
                <option value="Mesa 3">Mesa 3 · Patio</option>
                <option value="Mesa 4">Mesa 4 · Salón</option>
                <option value="Mesa 5">Mesa 5 · Salón</option>
                <option value="Mesa 6">Mesa 6 · Galería</option>
              </select>
            )}
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="font-display text-4xl font-bold tracking-wide sm:text-5xl">
              {siteConfig.heroTitle}
            </h1>
            <p className="mt-1 text-sm font-medium" style={{ color: palette.toastedGold }}>
              {siteConfig.tagline}
            </p>
            <p className="mt-2 max-w-xl text-xs leading-relaxed opacity-90 sm:text-sm">
              {siteConfig.essence}
            </p>
          </div>

          <button
            type="button"
            onClick={onOpenAmbiente}
            className="inline-flex shrink-0 items-center gap-2 self-start rounded-xl border bg-white/10 px-3.5 py-2 text-xs font-semibold backdrop-blur-sm transition hover:bg-white/20 sm:self-end"
            style={{ borderColor: `${palette.toastedGold}99`, color: palette.cream }}
          >
            <Sparkles className="h-4 w-4" style={{ color: palette.toastedGold }} />
            Conoce el local
          </button>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-4 border-t border-white/15 pt-3.5 text-xs opacity-85">
          <span className="inline-flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5" style={{ color: palette.toastedGold }} />
            {siteConfig.address}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5" style={{ color: palette.toastedGold }} />
            Desayunos {identity.hours.breakfast} · Cafetería {identity.hours.cafeteria}
          </span>
        </div>
      </div>
    </header>
  );
};

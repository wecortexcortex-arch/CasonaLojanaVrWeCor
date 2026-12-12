import React, { useMemo, useState } from 'react';
import { Search, Plus, AlertCircle, CheckCircle2 } from 'lucide-react';
import { mediaUrl } from '../lib/api';
import type { BrandPalette, Dish, MenuCategory } from '../types/restaurant';

interface MenuPorCategoriasProps {
  categories: MenuCategory[];
  dishes: Dish[];
  palette: BrandPalette;
  menuTitle: string;
  orderButtonLabel: string;
  onSelectDish: (dish: Dish) => void;
  onQuickAdd: (dish: Dish) => void;
}

export const MenuPorCategorias: React.FC<MenuPorCategoriasProps> = ({
  categories,
  dishes,
  palette,
  menuTitle,
  orderButtonLabel,
  onSelectDish,
  onQuickAdd,
}) => {
  const [activeCategory, setActiveCategory] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [hideSoldOut, setHideSoldOut] = useState(false);

  const sortedCategories = useMemo(
    () => [...categories].sort((a, b) => a.order - b.order),
    [categories],
  );

  const filteredDishes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return dishes.filter((d) => {
      if (activeCategory !== 'ALL' && d.category_id !== activeCategory) return false;
      if (hideSoldOut && !d.available) return false;
      if (!q) return true;
      return (
        d.name.toLowerCase().includes(q) ||
        d.description.toLowerCase().includes(q) ||
        d.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [dishes, activeCategory, hideSoldOut, search]);

  const groupedByCategory = useMemo(() => {
    const groups: { category: MenuCategory; items: Dish[] }[] = [];
    for (const cat of sortedCategories) {
      const items = filteredDishes.filter((d) => d.category_id === cat.id);
      if (items.length > 0) {
        groups.push({ category: cat, items });
      }
    }
    return groups;
  }, [sortedCategories, filteredDishes]);

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <h2
          className="font-display text-3xl font-bold"
          style={{ color: palette.espresso }}
        >
          {menuTitle}
        </h2>
      </div>

      <div
        className="sticky top-2 z-20 rounded-2xl border border-black/10 p-3 shadow-sm backdrop-blur-md"
        style={{ backgroundColor: `${palette.cream}F2` }}
      >
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 opacity-50" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar repe, cecina, tamal, café, horchata..."
              className="w-full rounded-xl border border-black/15 bg-white py-2 pl-9 pr-3 text-sm focus:outline-none"
              style={{ color: palette.espresso }}
            />
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-black/10 bg-white px-3 py-2 text-xs font-medium">
            <input
              type="checkbox"
              checked={hideSoldOut}
              onChange={(e) => setHideSoldOut(e.target.checked)}
              style={{ accentColor: palette.colonialGreen }}
            />
            Ocultar agotados
          </label>
        </div>

        <div className="mt-2.5 flex gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setActiveCategory('ALL')}
            className="shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition"
            style={
              activeCategory === 'ALL'
                ? { backgroundColor: palette.espresso, color: palette.cream }
                : { backgroundColor: '#FFFFFF', color: palette.espresso }
            }
          >
            Todo ({dishes.length})
          </button>
          {sortedCategories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveCategory(cat.id)}
              className="shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition"
              style={
                activeCategory === cat.id
                  ? { backgroundColor: palette.colonialGreen, color: palette.cream }
                  : { backgroundColor: '#FFFFFF', color: palette.espresso }
              }
            >
              {cat.name}
            </button>
          ))}
        </div>
      </div>

      {groupedByCategory.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-black/20 bg-white p-8 text-center">
          <p className="text-sm font-medium opacity-75">
            No encontramos platos que coincidan con "{search}".
          </p>
        </div>
      ) : (
        <div className="space-y-7">
          {groupedByCategory.map(({ category, items }) => (
            <div key={category.id} className="space-y-3">
              <div className="border-b border-black/15 pb-2">
                <h3
                  className="font-display text-2xl font-bold"
                  style={{ color: palette.espresso }}
                >
                  {category.name}
                </h3>
                {category.subtitle && (
                  <p className="text-xs opacity-70">{category.subtitle}</p>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {items.map((dish) => (
                  <article
                    key={dish.id}
                    onClick={() => onSelectDish(dish)}
                    className={`flex cursor-pointer justify-between gap-3 rounded-2xl border p-4 transition ${
                      dish.available
                        ? 'border-black/10 bg-white hover:shadow-sm'
                        : 'border-black/10 bg-white/60 opacity-70'
                    }`}
                  >
                    <div className="flex flex-1 gap-3">
                      {dish.photo && (
                        <img
                          data-testid="menu-dish-photo"
                          src={mediaUrl(dish.photo)}
                          alt={dish.name}
                          referrerPolicy="no-referrer"
                          className="h-20 w-20 shrink-0 rounded-xl object-cover"
                        />
                      )}
                      <div className="flex flex-1 flex-col justify-between">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h4
                              className="font-semibold"
                              style={{ color: palette.espresso }}
                            >
                              {dish.name}
                            </h4>
                            {!dish.available ? (
                              <span
                                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase"
                                style={{
                                  backgroundColor: `${palette.terracotta}22`,
                                  color: palette.terracotta,
                                }}
                              >
                                <AlertCircle className="h-3 w-3" />
                                Agotado hoy
                              </span>
                            ) : (
                              <span
                                className="inline-flex items-center gap-1 text-[10px] font-medium"
                                style={{ color: palette.colonialGreen }}
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                Disponible
                              </span>
                            )}
                          </div>
                          <p className="mt-1 line-clamp-2 text-xs leading-relaxed opacity-75">
                            {dish.description}
                          </p>
                        </div>

                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                          {dish.tags.slice(0, 2).map((tag) => (
                            <span
                              key={tag}
                              className="rounded px-2 py-0.5 text-[10px] font-medium"
                              style={{
                                backgroundColor: palette.cream,
                                color: palette.espresso,
                              }}
                            >
                              {tag}
                            </span>
                          ))}
                          {dish.allergens.length > 0 && (
                            <span
                              className="text-[10px]"
                              style={{ color: palette.terracotta }}
                            >
                              Alérgenos: {dish.allergens.join(', ')}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-col items-end justify-between">
                      <span
                        className="text-base font-bold"
                        style={{ color: palette.espresso }}
                      >
                        ${dish.price.toFixed(2)}
                      </span>
                      <button
                        type="button"
                        disabled={!dish.available}
                        onClick={(e) => {
                          e.stopPropagation();
                          onQuickAdd(dish);
                        }}
                        className="inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40"
                        style={{
                          backgroundColor: dish.available
                            ? palette.colonialGreen
                            : '#9CA3AF',
                          color: palette.cream,
                        }}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        {orderButtonLabel}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};

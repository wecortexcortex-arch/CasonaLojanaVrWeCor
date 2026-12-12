import type { Dish, MenuCategory, TenantState } from '../../src/types/restaurant.ts';

function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[¿?¡!.,;"()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface TimeRange {
  startMinutes: number;
  endMinutes: number;
}

/**
 * Parses natural time strings like:
 * - "07:30 – 10:30"
 * - "hasta las 10 y 30 am"
 * - "hasta las 10h30"
 * - "a las 8:30 de la mañana"
 * - "después de las 6 de la tarde"
 */
export function parseTimeTokenToMinutes(text: string): number | null {
  const norm = normalize(text);

  // Pattern 1: "10:30", "10h30", "10.30"
  const compactMatch = norm.match(
    /\b(\d{1,2})[:h.](\d{2})\s*(am|pm|de la manana|de la tarde|de la noche)?\b/,
  );
  // Pattern 2: "10 y 30 am", "10 30 am", "10 y media", "9 am"
  const spokenMatch = norm.match(
    /\b(\d{1,2})(?:\s*(?:y\s*)?(\d{2}|media|cuarto))?\s*(am|pm|de la manana|de la tarde|de la noche|hrs|h)?\b/,
  );

  const match = compactMatch || spokenMatch;
  if (!match) return null;

  // Ensure it is genuinely a time context if there's no colon/h/am/pm
  if (!compactMatch && !match[2] && !match[3]) {
    if (!/\b(hora|horas|hasta las|desde las|a las|antes de las|despues de las)\b/.test(norm)) {
      return null;
    }
  }

  let hour = parseInt(match[1], 10);
  if (Number.isNaN(hour) || hour > 23) return null;

  let minute = 0;
  if (match[2]) {
    if (match[2] === 'media') minute = 30;
    else if (match[2] === 'cuarto') minute = 15;
    else minute = parseInt(match[2], 10);
  }
  if (Number.isNaN(minute) || minute > 59) return null;

  const period = match[3] || '';
  if ((period.includes('pm') || period.includes('tarde') || period.includes('noche')) && hour < 12) {
    hour += 12;
  } else if ((period.includes('am') || period.includes('manana')) && hour === 12) {
    hour = 0;
  }

  return hour * 60 + minute;
}

export function parseHoursRange(rangeStr: string): TimeRange | null {
  const parts = rangeStr.split(/[-–—]|\ba\b/i);
  if (parts.length < 2) return null;
  const start = parseTimeTokenToMinutes(parts[0]);
  const end = parseTimeTokenToMinutes(parts[1]);
  if (start === null || end === null) return null;
  return { startMinutes: start, endMinutes: end };
}

export interface KnowledgeScheduleAnswer {
  matched: boolean;
  reply: string;
  matchedDishes: Dish[];
}

/**
 * Resolves time-based queries dynamically against live TenantState hours, categories, and dish tags.
 * Handles e.g. "qué platos tienes hasta las 10 y 30 am", "desayunos hasta las 10h30", "qué atienden a las 7 pm".
 */
export function resolveScheduleDishQuery(
  tenant: TenantState,
  rawQuery: string,
): KnowledgeScheduleAnswer {
  const norm = normalize(rawQuery);
  const mentionsTimeCue =
    /\b(hasta las|desde las|a las|antes de las|despues de las|manana|tarde|noche|am|pm|horario|horarios|10h30|10 30|10 y 30|temprano)\b/.test(
      norm,
    ) || /\d{1,2}[:h.]\d{2}/.test(norm);

  if (!mentionsTimeCue) {
    return { matched: false, reply: '', matchedDishes: [] };
  }

  const queryMinutes = parseTimeTokenToMinutes(rawQuery);
  const breakfastRange = parseHoursRange(tenant.identity.hours.breakfast);
  const cafeteriaRange = parseHoursRange(tenant.identity.hours.cafeteria);
  const kitchenRange = parseHoursRange(tenant.identity.hours.kitchen);

  const asksBreakfastWindow =
    norm.includes('desayun') ||
    norm.includes('manana') ||
    norm.includes('temprano') ||
    (queryMinutes !== null &&
      breakfastRange !== null &&
      queryMinutes >= Math.max(0, breakfastRange.startMinutes - 60) &&
      queryMinutes <= breakfastRange.endMinutes + 45);

  if (asksBreakfastWindow) {
    const breakfastCats = tenant.categories.filter(
      (c) =>
        normalize(c.name).includes('desayun') ||
        normalize(c.subtitle || '').includes('desayun') ||
        normalize(c.subtitle || '').includes('10h30') ||
        (breakfastRange && normalize(c.subtitle || '').includes(normalize(tenant.identity.hours.breakfast))),
    );
    const catIds = new Set(breakfastCats.map((c) => c.id));

    const matchingDishes = tenant.dishes.filter((d) => {
      if (!d.available) return false;
      if (catIds.has(d.category_id)) return true;
      const blob = normalize(`${d.name} ${d.description} ${d.tags.join(' ')}`);
      return blob.includes('10h30') || blob.includes('10:30') || blob.includes('desayun');
    });

    if (matchingDishes.length > 0) {
      const list = matchingDishes
        .map((d) => {
          const tagsStr = d.tags.length > 0 ? ` [${d.tags.join(', ')}]` : '';
          return `• **${d.name}** ($${d.price.toFixed(2)})${tagsStr}: ${d.description}`;
        })
        .join('\n');

      return {
        matched: true,
        matchedDishes: matchingDishes,
        reply: `Nuestro horario de desayunos es **${tenant.identity.hours.breakfast}**. Hasta esa hora tenemos **${matchingDishes.length} platos disponibles**:\n${list}\n\n¿Cuál te preparo? Puedes pedir diciendo por ejemplo: *"Dame 1 ${matchingDishes[0].name}"*.`,
      };
    }
  }

  // General time query (e.g. afternoon / evening / cafeteria / kitchen window)
  if (
    queryMinutes !== null &&
    /\b(plato|platos|tienes|tienen|hay|atienden|abierto|sirves|sirven|venden|ofrecen|comer)\b/.test(
      norm,
    )
  ) {
    const inKitchen =
      kitchenRange !== null &&
      queryMinutes >= kitchenRange.startMinutes &&
      queryMinutes <= kitchenRange.endMinutes;
    const inCafeteria =
      cafeteriaRange !== null &&
      queryMinutes >= cafeteriaRange.startMinutes &&
      queryMinutes <= cafeteriaRange.endMinutes;
    const inBreakfast =
      breakfastRange !== null &&
      queryMinutes >= breakfastRange.startMinutes &&
      queryMinutes <= breakfastRange.endMinutes;

    if (!inKitchen && !inCafeteria && !inBreakfast) {
      return {
        matched: true,
        matchedDishes: [],
        reply: `A esa hora nuestra cocina ya está cerrada. Nuestros horarios en **${tenant.identity.siteConfig.heroTitle}** son:\n• Desayunos: ${tenant.identity.hours.breakfast}\n• Cafetería: ${tenant.identity.hours.cafeteria}\n• Cocina completa: ${tenant.identity.hours.kitchen}`,
      };
    }

    const availableDishes = tenant.dishes.filter((d) => {
      if (!d.available) return false;
      if (!inBreakfast && d.tags.some((t) => /10h30|desayuno/i.test(t))) {
        return false;
      }
      return true;
    });

    const sample = availableDishes.slice(0, 8);
    return {
      matched: true,
      matchedDishes: sample,
      reply: `A esa hora atendemos con normalidad (**Cafetería:** ${tenant.identity.hours.cafeteria} · **Cocina:** ${tenant.identity.hours.kitchen}). Tenemos **${availableDishes.length} opciones disponibles**, entre ellas:\n${sample
        .map((d) => `• **${d.name}** ($${d.price.toFixed(2)})`)
        .join('\n')}\n\nDime el plato que prefieras o pregúntame por una categoría específica.`,
    };
  }

  return { matched: false, reply: '', matchedDishes: [] };
}

/**
 * Generates a full live context snapshot of the entire website so ANY LLM (internal or external MCP brain)
 * knows 100% of the business, menu, schedules, colors, backgrounds, payment QR, reviews, and queue.
 */
export function buildFullTenantContextText(tenant: TenantState): string {
  const { identity, categories, dishes, promo, orders, feedbacks } = tenant;
  const avgRating =
    feedbacks.length > 0
      ? (feedbacks.reduce((s, f) => s + f.rating, 0) / feedbacks.length).toFixed(1)
      : '5.0';

  const catMap = new Map<string, MenuCategory>();
  categories.forEach((c) => catMap.set(c.id, c));

  const withPhotoCount = dishes.filter((d) => Boolean(d.photo)).length;
  const grouped = [...categories]
    .sort((a, b) => a.order - b.order)
    .map((c) => {
      const catDishes = dishes.filter((d) => d.category_id === c.id);
      const lines = catDishes.map(
        (d) =>
          `  - [${d.id}] ${d.name} ($${d.price.toFixed(2)}) | ${d.available ? 'DISPONIBLE' : 'AGOTADO'} | foto: ${d.photo || 'sin foto'} | tags: ${d.tags.join(', ') || 'ninguno'} | alérgenos: ${d.allergens.join(', ') || 'ninguno'} | ${d.description}`,
      );
      return `Categoría [${c.id}] "${c.name}" (${c.subtitle || ''}):\n${lines.join('\n')}`;
    })
    .join('\n\n');

  return [
    `NEGOCIO: ${identity.siteConfig.heroTitle} (${identity.city}, desde ${identity.sinceYear})`,
    `TIPO DE NEGOCIO: ${identity.businessProfile.businessType}`,
    `ESLOGAN: ${identity.siteConfig.tagline}`,
    `ESENCIA: ${identity.siteConfig.essence}`,
    `DIRECCIÓN: ${identity.siteConfig.address}`,
    `MISIÓN: ${identity.businessProfile.mission}`,
    `VISIÓN: ${identity.businessProfile.vision}`,
    `VALORES: ${identity.businessProfile.values.join(' | ')}`,
    `HORARIOS: Desayunos ${identity.hours.breakfast} | Cafetería ${identity.hours.cafeteria} | Cocina ${identity.hours.kitchen}`,
    `PROMO ACTUAL: ${promo.active ? `${promo.title} — ${promo.description}${promo.imageUrl ? ` [imagen: ${promo.imageUrl}]` : ''}` : 'Sin promoción activa'}`,
    `PAGO QR / CUENTA: ${identity.paymentQrConfig.enabled ? `${identity.paymentQrConfig.bankName} (${identity.paymentQrConfig.accountType} ${identity.paymentQrConfig.accountNumber} · ${identity.paymentQrConfig.accountHolder})` : 'Deshabilitado'}`,
    `FOTOS DE PLATOS: ${withPhotoCount}/${dishes.length} platos con foto`,
    `CALIFICACIÓN CLIENTES: ${avgRating}/5 (${feedbacks.length} opiniones) · Pedidos totales hoy: ${orders.length}`,
    `PALETA DE COLORES: espresso=${identity.palette.espresso}, colonialGreen=${identity.palette.colonialGreen}, terracotta=${identity.palette.terracotta}, cream=${identity.palette.cream}, toastedGold=${identity.palette.toastedGold}`,
    `FONDO PORTADA: (${identity.siteConfig.heroBackground.type}) ${identity.siteConfig.heroBackground.url}`,
    `\nCARTA COMPLETA:\n${grouped}`,
  ].join('\n');
}

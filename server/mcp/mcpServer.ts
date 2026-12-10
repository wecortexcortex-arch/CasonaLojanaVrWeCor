import { z } from 'zod';
import {
  ALLOWED_MEDIA_FILES,
  DEFAULT_RESTAURANT_ID,
  INITIAL_CATEGORIES,
  INITIAL_DISHES,
  INITIAL_IDENTITY,
  INITIAL_PROMO,
  cloneIdentity,
  createInitialTenantState,
} from '../data/casonaData.ts';
import type {
  CustomerFeedback,
  Dish,
  McpToolExecutionLog,
  MenuCategory,
  Order,
  Role,
  TenantState,
} from '../../src/types/restaurant.ts';

const tenants = new Map<string, TenantState>();
tenants.set(DEFAULT_RESTAURANT_ID, createInitialTenantState());

export function getTenant(restaurantId: string = DEFAULT_RESTAURANT_ID): TenantState {
  let tenant = tenants.get(restaurantId);
  if (!tenant) {
    tenant = createInitialTenantState();
    tenants.set(restaurantId, tenant);
  }
  return tenant;
}

export const McpSchemas = {
  // Dishes CRUD
  pausar_o_activar_plato: z.object({
    dishId: z.string().min(1),
    available: z.boolean(),
    actor: z.string().default('Dueño'),
  }),
  actualizar_precio: z.object({
    dishId: z.string().min(1),
    newPrice: z.number().positive().max(500),
    actor: z.string().default('Dueño'),
  }),
  agregar_plato: z.object({
    name: z.string().min(2).max(80),
    description: z.string().min(3).max(260),
    price: z.number().positive().max(500),
    categoryId: z.string().min(1),
    photo: z.string().optional(),
    video: z.string().optional(),
    featured: z.boolean().default(false),
    allergens: z.array(z.string()).default([]),
    tags: z.array(z.string()).default(['Nuevo']),
    actor: z.string().default('Dueño'),
  }),
  modificar_plato: z.object({
    dishId: z.string().min(1),
    name: z.string().min(2).max(80).optional(),
    description: z.string().min(3).max(260).optional(),
    price: z.number().positive().max(500).optional(),
    categoryId: z.string().optional(),
    available: z.boolean().optional(),
    featured: z.boolean().optional(),
    photo: z.string().optional(),
    video: z.string().optional(),
    allergens: z.array(z.string()).optional(),
    tags: z.array(z.string()).optional(),
    actor: z.string().default('Dueño'),
  }),
  eliminar_plato: z.object({
    dishId: z.string().min(1),
    actor: z.string().default('Dueño'),
  }),

  // Categories CRUD & Bulk Operations
  agregar_categoria: z.object({
    name: z.string().min(2).max(60),
    subtitle: z.string().max(120).optional(),
    actor: z.string().default('Dueño'),
  }),
  modificar_categoria: z.object({
    categoryId: z.string().min(1),
    name: z.string().min(2).max(60).optional(),
    subtitle: z.string().max(120).optional(),
    order: z.number().int().min(1).optional(),
    actor: z.string().default('Dueño'),
  }),
  eliminar_categoria: z.object({
    categoryId: z.string().min(1),
    actor: z.string().default('Dueño'),
  }),
  operacion_masiva_categoria: z.object({
    categoryId: z.string().min(1),
    action: z.enum(['PAUSAR', 'ACTIVAR', 'AJUSTAR_PRECIO_PORCENTAJE']),
    percentDelta: z.number().min(-80).max(200).optional(),
    actor: z.string().default('Dueño'),
  }),

  // Frontend Appearance, Texts, Colors & Backgrounds CRUD
  actualizar_texto_pagina: z.object({
    heroTitle: z.string().min(1).max(80).optional(),
    tagline: z.string().min(1).max(120).optional(),
    essence: z.string().min(1).max(240).optional(),
    address: z.string().min(1).max(160).optional(),
    featuredTitle: z.string().min(1).max(80).optional(),
    menuTitle: z.string().min(1).max(80).optional(),
    orderButtonLabel: z.string().min(1).max(30).optional(),
    breakfastHours: z.string().max(40).optional(),
    cafeteriaHours: z.string().max(40).optional(),
    actor: z.string().default('Dueño'),
  }),
  actualizar_color_pagina: z.object({
    espresso: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
    colonialGreen: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
    terracotta: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
    cream: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
    toastedGold: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
    actor: z.string().default('Dueño'),
  }),
  actualizar_fondo_pagina: z.object({
    target: z.enum(['hero', 'page']).default('hero'),
    mediaType: z.enum(['image', 'video']).default('image'),
    url: z.string(),
    actor: z.string().default('Dueño'),
  }),
  actualizar_promocion_dia: z.object({
    title: z.string().min(2).max(90),
    description: z.string().min(4).max(240),
    badge: z.string().min(2).max(32).default('Hoy en la Casona'),
    active: z.boolean().default(true),
    actor: z.string().default('Dueño'),
  }),
  extraer_carta_desde_fotos: z.object({
    sourcePhoto: z.string().optional(),
    actor: z.string().default('Dueño'),
  }),
  deshacer_ultimo_cambio: z.object({
    steps: z.number().int().min(1).max(10).default(1),
    actor: z.string().default('Dueño'),
  }),
  restaurar_estado_inicial: z.object({
    actor: z.string().default('Dueño'),
  }),

  // Customer (COMENSAL) tools
  consultar_menu_y_alergenos: z.object({
    query: z.string().default(''),
    onlyAvailable: z.boolean().default(true),
  }),
  registrar_pedido_atomico: z.object({
    deliveryMode: z.enum(['DOMICILIO', 'MESA']).default('DOMICILIO'),
    tableNumber: z.string().max(30).optional(),
    deliveryAddress: z.string().max(180).optional(),
    deliveryReference: z.string().max(160).optional(),
    customerName: z.string().min(1).max(60),
    customerPhone: z.string().max(30).optional(),
    channel: z.enum(['QR Web', 'Telegram Bot', 'WhatsApp']).default('QR Web'),
    items: z
      .array(
        z.object({
          dishId: z.string().min(1),
          quantity: z.number().int().min(1).max(30),
          notes: z.string().max(120).optional(),
        }),
      )
      .min(1),
  }),
  registrar_feedback: z.object({
    customerName: z.string().min(1).max(60),
    customerContact: z.string().max(60).optional(),
    type: z.enum(['CALIFICACION', 'QUEJA', 'SUGERENCIA']),
    serviceArea: z.enum([
      'Comida y Bebidas',
      'Atención al Cliente',
      'Entrega a Domicilio',
      'Ambiente',
    ]),
    rating: z.number().int().min(1).max(5),
    comment: z.string().min(3).max(400),
  }),
};

export type McpToolName = keyof typeof McpSchemas;

const ADMIN_TOOLS = new Set<McpToolName>([
  'pausar_o_activar_plato',
  'actualizar_precio',
  'agregar_plato',
  'modificar_plato',
  'eliminar_plato',
  'agregar_categoria',
  'modificar_categoria',
  'eliminar_categoria',
  'operacion_masiva_categoria',
  'actualizar_texto_pagina',
  'actualizar_color_pagina',
  'actualizar_fondo_pagina',
  'actualizar_promocion_dia',
  'extraer_carta_desde_fotos',
  'deshacer_ultimo_cambio',
  'restaurar_estado_inicial',
]);

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[¿?¡!.,;:()"]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const STOPWORDS = new Set([
  'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'de', 'del', 'al', 'a',
  'en', 'con', 'sin', 'por', 'para', 'y', 'o', 'que', 'cual', 'cuales', 'como',
  'dame', 'deme', 'muestrame', 'dime', 'todos', 'todas', 'platos', 'plato', 'menu',
  'carta', 'tienen', 'hay', 'esta', 'estan', 'hoy', 'quiero', 'ver', 'favor',
  'categoria', 'seccion', 'precio', 'cuesta', 'vale', 'sobre', 'acerca', 'mas',
]);

function extractKeywords(text: string): string[] {
  return normalizeText(text)
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w));
}

function singularize(word: string): string {
  if (word.endsWith('es') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('s') && word.length > 3) return word.slice(0, -1);
  return word;
}

function findCategoryByQuery(categories: MenuCategory[], query: string): MenuCategory | undefined {
  const normQuery = normalizeText(query);
  if (!normQuery) return undefined;

  // 1. Exact or substring match
  const exact = categories.find((c) => normalizeText(c.name) === normQuery);
  if (exact) return exact;

  const contained = categories.find(
    (c) => normQuery.includes(normalizeText(c.name)) || normalizeText(c.name).includes(normQuery),
  );
  if (contained) return contained;

  // 2. Token overlap (handling singular/plural: desayuno vs desayunos, bebida vs bebidas)
  const queryTokens = extractKeywords(query).map(singularize);
  if (queryTokens.length === 0) return undefined;

  let best: { cat: MenuCategory; score: number } | null = null;
  for (const cat of categories) {
    const catWords = normalizeText(`${cat.name} ${cat.subtitle || ''}`)
      .split(/\s+/)
      .map(singularize);
    let score = 0;
    for (const qt of queryTokens) {
      if (catWords.some((cw) => cw === qt || cw.includes(qt) || qt.includes(cw))) {
        score += 1;
      }
    }
    if (score > 0 && (!best || score > best.score)) {
      best = { cat, score };
    }
  }
  return best?.cat;
}

function findAllDishesByQuery(dishes: Dish[], query: string): Dish[] {
  const normQuery = normalizeText(query);
  if (!normQuery) return [];
  const exact = dishes.filter((d) => normalizeText(d.name) === normQuery);
  if (exact.length > 0) return exact;

  const tokens = extractKeywords(query).map(singularize);
  if (tokens.length === 0) return [];

  const scored: { dish: Dish; score: number }[] = [];
  for (const dish of dishes) {
    const target = normalizeText(`${dish.name} ${dish.description} ${dish.tags.join(' ')}`);
    const targetWords = target.split(/\s+/).map(singularize);
    let score = 0;
    for (const tok of tokens) {
      if (targetWords.some((tw) => tw === tok || (tok.length >= 4 && tw.includes(tok)))) {
        score += normalizeText(dish.name).includes(tok) ? 2 : 1;
      }
    }
    if (score > 0) {
      scored.push({ dish, score });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.dish);
}

function findDishByFuzzyName(dishes: Dish[], query: string): Dish | undefined {
  const normQuery = normalizeText(query);
  if (!normQuery) return undefined;
  const exact = dishes.find((d) => normalizeText(d.name) === normQuery);
  if (exact) return exact;
  const includes = dishes.find((d) => normalizeText(d.name).includes(normQuery));
  if (includes) return includes;

  const tokens = extractKeywords(query).map(singularize);
  let best: { dish: Dish; score: number } | null = null;
  for (const dish of dishes) {
    const target = normalizeText(dish.name);
    const words = target.split(/\s+/).map(singularize);
    let score = 0;
    for (const tok of tokens) {
      if (words.some((w) => w === tok || (tok.length >= 4 && w.includes(tok)))) {
        score += 1;
      }
    }
    if (score > 0 && (!best || score > best.score)) {
      best = { dish, score };
    }
  }
  return best?.dish;
}

function saveSnapshot(tenant: TenantState, action: string, actor: string) {
  tenant.snapshots.unshift({
    id: `snap-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    restaurant_id: tenant.identity.restaurant_id,
    action,
    actor,
    timestamp: new Date().toISOString(),
    dishesSnapshot: tenant.dishes.map((d) => ({ ...d })),
    categoriesSnapshot: tenant.categories.map((c) => ({ ...c })),
    promoSnapshot: { ...tenant.promo },
    identitySnapshot: cloneIdentity(tenant.identity),
  });
  if (tenant.snapshots.length > 150) {
    tenant.snapshots.length = 150;
  }
}

function logTool(
  tenant: TenantState,
  role: Role,
  toolName: string,
  input: Record<string, unknown>,
  success: boolean,
  message: string,
) {
  const entry: McpToolExecutionLog = {
    id: `mcp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    role,
    toolName,
    input,
    success,
    message,
  };
  tenant.mcpLogs.unshift(entry);
  if (tenant.mcpLogs.length > 60) {
    tenant.mcpLogs.length = 60;
  }
}

export function getPageMemory(restaurantId: string = DEFAULT_RESTAURANT_ID) {
  const tenant = getTenant(restaurantId);
  return {
    restaurantId,
    siteConfig: tenant.identity.siteConfig,
    palette: tenant.identity.palette,
    hours: tenant.identity.hours,
    categories: tenant.categories.map((c) => ({
      id: c.id,
      name: c.name,
      order: c.order,
      dishesCount: tenant.dishes.filter((d) => d.category_id === c.id).length,
    })),
    dishesCount: tenant.dishes.length,
    availableDishesCount: tenant.dishes.filter((d) => d.available).length,
    promo: tenant.promo,
    ordersCount: tenant.orders.length,
    feedbacksCount: tenant.feedbacks.length,
  };
}

export function executeMcpTool(
  restaurantId: string,
  role: Role,
  toolName: McpToolName,
  rawInput: Record<string, unknown>,
): { success: boolean; message: string; data?: unknown; mutated: boolean } {
  const tenant = getTenant(restaurantId);

  if (ADMIN_TOOLS.has(toolName) && role !== 'ADMIN') {
    const msg = 'Acción permitida solo para el dueño del restaurante.';
    logTool(tenant, role, toolName, rawInput, false, msg);
    return { success: false, message: msg, mutated: false };
  }

  const schema = McpSchemas[toolName];
  const parsed = schema.safeParse(rawInput);
  if (!parsed.success) {
    const msg = `Datos inválidos: ${parsed.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ')}`;
    logTool(tenant, role, toolName, rawInput, false, msg);
    return { success: false, message: msg, mutated: false };
  }

  switch (toolName) {
    case 'pausar_o_activar_plato': {
      const data = parsed.data as z.infer<typeof McpSchemas.pausar_o_activar_plato>;
      const dish = tenant.dishes.find((d) => d.id === data.dishId);
      if (!dish) return { success: false, message: 'Plato no encontrado.', mutated: false };
      saveSnapshot(tenant, `${data.available ? 'Activar' : 'Pausar'} "${dish.name}"`, data.actor);
      dish.available = data.available;
      const msg = data.available
        ? `"${dish.name}" volvió a estar disponible.`
        : `"${dish.name}" marcado como agotado.`;
      logTool(tenant, role, toolName, rawInput, true, msg);
      return { success: true, message: msg, data: dish, mutated: true };
    }

    case 'actualizar_precio': {
      const data = parsed.data as z.infer<typeof McpSchemas.actualizar_precio>;
      const dish = tenant.dishes.find((d) => d.id === data.dishId);
      if (!dish) return { success: false, message: 'Plato no encontrado.', mutated: false };
      const prev = dish.price;
      saveSnapshot(
        tenant,
        `Precio "${dish.name}": $${prev.toFixed(2)} → $${data.newPrice.toFixed(2)}`,
        data.actor,
      );
      dish.price = Number(data.newPrice.toFixed(2));
      const msg = `Precio de "${dish.name}" actualizado a $${dish.price.toFixed(2)}.`;
      logTool(tenant, role, toolName, rawInput, true, msg);
      return { success: true, message: msg, data: dish, mutated: true };
    }

    case 'agregar_plato': {
      const data = parsed.data as z.infer<typeof McpSchemas.agregar_plato>;
      const category = tenant.categories.find((c) => c.id === data.categoryId) ?? tenant.categories[0];
      saveSnapshot(tenant, `Agregar plato "${data.name}"`, data.actor);
      const newDish: Dish = {
        id: `dish-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        restaurant_id: tenant.identity.restaurant_id,
        category_id: category.id,
        name: data.name,
        description: data.description,
        price: Number(data.price.toFixed(2)),
        available: true,
        featured: data.featured,
        allergens: data.allergens,
        tags: data.tags,
        photo: data.photo,
        video: data.video,
      };
      tenant.dishes.unshift(newDish);
      const msg = `Plato "${newDish.name}" ($${newDish.price.toFixed(2)}) publicado en ${category.name}.`;
      logTool(tenant, role, toolName, rawInput, true, msg);
      return { success: true, message: msg, data: newDish, mutated: true };
    }

    case 'modificar_plato': {
      const data = parsed.data as z.infer<typeof McpSchemas.modificar_plato>;
      const dish = tenant.dishes.find((d) => d.id === data.dishId);
      if (!dish) return { success: false, message: 'Plato no encontrado.', mutated: false };
      saveSnapshot(tenant, `Modificar plato "${dish.name}"`, data.actor);
      if (data.name !== undefined) dish.name = data.name;
      if (data.description !== undefined) dish.description = data.description;
      if (data.price !== undefined) dish.price = Number(data.price.toFixed(2));
      if (data.categoryId !== undefined) dish.category_id = data.categoryId;
      if (data.available !== undefined) dish.available = data.available;
      if (data.featured !== undefined) dish.featured = data.featured;
      if (data.photo !== undefined) dish.photo = data.photo || undefined;
      if (data.video !== undefined) dish.video = data.video || undefined;
      if (data.allergens !== undefined) dish.allergens = data.allergens;
      if (data.tags !== undefined) dish.tags = data.tags;
      const msg = `Plato "${dish.name}" actualizado ($${dish.price.toFixed(2)}).`;
      logTool(tenant, role, toolName, rawInput, true, msg);
      return { success: true, message: msg, data: dish, mutated: true };
    }

    case 'eliminar_plato': {
      const data = parsed.data as z.infer<typeof McpSchemas.eliminar_plato>;
      const idx = tenant.dishes.findIndex((d) => d.id === data.dishId);
      if (idx === -1) return { success: false, message: 'Plato no encontrado.', mutated: false };
      const removed = tenant.dishes[idx];
      saveSnapshot(tenant, `Eliminar plato "${removed.name}"`, data.actor);
      tenant.dishes.splice(idx, 1);
      const msg = `Plato "${removed.name}" eliminado de la carta.`;
      logTool(tenant, role, toolName, rawInput, true, msg);
      return { success: true, message: msg, mutated: true };
    }

    case 'agregar_categoria': {
      const data = parsed.data as z.infer<typeof McpSchemas.agregar_categoria>;
      saveSnapshot(tenant, `Agregar categoría "${data.name}"`, data.actor);
      const maxOrder = tenant.categories.reduce((m, c) => Math.max(m, c.order), 0);
      const newCat: MenuCategory = {
        id: `cat-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        restaurant_id: tenant.identity.restaurant_id,
        name: data.name,
        subtitle: data.subtitle,
        order: maxOrder + 1,
      };
      tenant.categories.push(newCat);
      const msg = `Categoría "${newCat.name}" creada.`;
      logTool(tenant, role, toolName, rawInput, true, msg);
      return { success: true, message: msg, data: newCat, mutated: true };
    }

    case 'modificar_categoria': {
      const data = parsed.data as z.infer<typeof McpSchemas.modificar_categoria>;
      const cat = tenant.categories.find((c) => c.id === data.categoryId);
      if (!cat) return { success: false, message: 'Categoría no encontrada.', mutated: false };
      saveSnapshot(tenant, `Modificar categoría "${cat.name}"`, data.actor);
      if (data.name !== undefined) cat.name = data.name;
      if (data.subtitle !== undefined) cat.subtitle = data.subtitle;
      if (data.order !== undefined) cat.order = data.order;
      const msg = `Categoría "${cat.name}" actualizada.`;
      logTool(tenant, role, toolName, rawInput, true, msg);
      return { success: true, message: msg, data: cat, mutated: true };
    }

    case 'eliminar_categoria': {
      const data = parsed.data as z.infer<typeof McpSchemas.eliminar_categoria>;
      if (tenant.categories.length <= 1) {
        return { success: false, message: 'Debe quedar al menos una categoría activa.', mutated: false };
      }
      const idx = tenant.categories.findIndex((c) => c.id === data.categoryId);
      if (idx === -1) return { success: false, message: 'Categoría no encontrada.', mutated: false };
      const removed = tenant.categories[idx];
      saveSnapshot(tenant, `Eliminar categoría "${removed.name}"`, data.actor);
      tenant.categories.splice(idx, 1);
      const fallbackCat = tenant.categories[0];
      for (const dish of tenant.dishes) {
        if (dish.category_id === removed.id) {
          dish.category_id = fallbackCat.id;
        }
      }
      const msg = `Categoría "${removed.name}" eliminada (sus platos pasaron a "${fallbackCat.name}").`;
      logTool(tenant, role, toolName, rawInput, true, msg);
      return { success: true, message: msg, mutated: true };
    }

    case 'operacion_masiva_categoria': {
      const data = parsed.data as z.infer<typeof McpSchemas.operacion_masiva_categoria>;
      const cat = tenant.categories.find((c) => c.id === data.categoryId);
      if (!cat) return { success: false, message: 'Categoría no encontrada.', mutated: false };
      const targets = tenant.dishes.filter((d) => d.category_id === cat.id);
      if (targets.length === 0) {
        return { success: false, message: `La categoría "${cat.name}" no tiene platos.`, mutated: false };
      }
      saveSnapshot(tenant, `Operación masiva en "${cat.name}"`, data.actor);
      if (data.action === 'PAUSAR') {
        targets.forEach((d) => (d.available = false));
        const msg = `${targets.length} platos de "${cat.name}" marcados como agotados.`;
        logTool(tenant, role, toolName, rawInput, true, msg);
        return { success: true, message: msg, mutated: true };
      }
      if (data.action === 'ACTIVAR') {
        targets.forEach((d) => (d.available = true));
        const msg = `${targets.length} platos de "${cat.name}" activados.`;
        logTool(tenant, role, toolName, rawInput, true, msg);
        return { success: true, message: msg, mutated: true };
      }
      const pct = data.percentDelta ?? 0;
      targets.forEach((d) => {
        d.price = Math.max(0.25, Number((d.price * (1 + pct / 100)).toFixed(2)));
      });
      const msg = `Precios de ${targets.length} platos en "${cat.name}" ajustados (${pct >= 0 ? '+' : ''}${pct}%).`;
      logTool(tenant, role, toolName, rawInput, true, msg);
      return { success: true, message: msg, mutated: true };
    }

    case 'actualizar_texto_pagina': {
      const data = parsed.data as z.infer<typeof McpSchemas.actualizar_texto_pagina>;
      saveSnapshot(tenant, 'Actualizar textos de la página', data.actor);
      const cfg = tenant.identity.siteConfig;
      if (data.heroTitle !== undefined) {
        cfg.heroTitle = data.heroTitle;
        tenant.identity.name = data.heroTitle;
      }
      if (data.tagline !== undefined) {
        cfg.tagline = data.tagline;
        tenant.identity.tagline = data.tagline;
      }
      if (data.essence !== undefined) {
        cfg.essence = data.essence;
        tenant.identity.essence = data.essence;
      }
      if (data.address !== undefined) {
        cfg.address = data.address;
        tenant.identity.address = data.address;
      }
      if (data.featuredTitle !== undefined) cfg.featuredTitle = data.featuredTitle;
      if (data.menuTitle !== undefined) cfg.menuTitle = data.menuTitle;
      if (data.orderButtonLabel !== undefined) cfg.orderButtonLabel = data.orderButtonLabel;
      if (data.breakfastHours !== undefined) tenant.identity.hours.breakfast = data.breakfastHours;
      if (data.cafeteriaHours !== undefined) tenant.identity.hours.cafeteria = data.cafeteriaHours;

      const msg = 'Textos de la página web actualizados.';
      logTool(tenant, role, toolName, rawInput, true, msg);
      return { success: true, message: msg, data: tenant.identity, mutated: true };
    }

    case 'actualizar_color_pagina': {
      const data = parsed.data as z.infer<typeof McpSchemas.actualizar_color_pagina>;
      saveSnapshot(tenant, 'Actualizar colores de la página', data.actor);
      const pal = tenant.identity.palette;
      if (data.espresso) pal.espresso = data.espresso;
      if (data.colonialGreen) pal.colonialGreen = data.colonialGreen;
      if (data.terracotta) pal.terracotta = data.terracotta;
      if (data.cream) pal.cream = data.cream;
      if (data.toastedGold) pal.toastedGold = data.toastedGold;
      const msg = 'Colores de la página actualizados en tiempo real.';
      logTool(tenant, role, toolName, rawInput, true, msg);
      return { success: true, message: msg, data: pal, mutated: true };
    }

    case 'actualizar_fondo_pagina': {
      const data = parsed.data as z.infer<typeof McpSchemas.actualizar_fondo_pagina>;
      saveSnapshot(tenant, `Cambiar fondo (${data.target})`, data.actor);
      if (data.target === 'hero') {
        tenant.identity.siteConfig.heroBackground = {
          type: data.mediaType,
          url: data.url,
        };
      } else {
        tenant.identity.siteConfig.pageBackgroundImage = data.url;
      }
      const msg = `Fondo de ${data.target === 'hero' ? 'portada' : 'página'} actualizado (${data.mediaType}).`;
      logTool(tenant, role, toolName, rawInput, true, msg);
      return { success: true, message: msg, data: tenant.identity.siteConfig, mutated: true };
    }

    case 'actualizar_promocion_dia': {
      const data = parsed.data as z.infer<typeof McpSchemas.actualizar_promocion_dia>;
      saveSnapshot(tenant, `Promoción: "${data.title}"`, data.actor);
      tenant.promo = {
        id: `promo-${Date.now()}`,
        restaurant_id: tenant.identity.restaurant_id,
        title: data.title,
        description: data.description,
        badge: data.badge,
        active: data.active,
        updatedAt: new Date().toISOString(),
      };
      const msg = data.active
        ? `Promoción actualizada: "${data.title}".`
        : 'Promoción del día ocultada.';
      logTool(tenant, role, toolName, rawInput, true, msg);
      return { success: true, message: msg, data: tenant.promo, mutated: true };
    }

    case 'extraer_carta_desde_fotos': {
      const data = parsed.data as z.infer<typeof McpSchemas.extraer_carta_desde_fotos>;
      saveSnapshot(tenant, 'Extraer carta completa desde fotos físicas', data.actor);
      const existingIds = new Set(tenant.dishes.map((d) => d.id));
      let restored = 0;
      for (const cat of INITIAL_CATEGORIES) {
        if (!tenant.categories.some((c) => c.id === cat.id)) {
          tenant.categories.push({ ...cat });
        }
      }
      for (const dish of INITIAL_DISHES) {
        if (!existingIds.has(dish.id)) {
          tenant.dishes.push({ ...dish });
          restored++;
        }
      }
      const msg =
        restored > 0
          ? `Extracción completada${data.sourcePhoto ? ` desde ${data.sourcePhoto}` : ''}: ${restored} platos recuperados y sincronizados.`
          : `Carta verificada${data.sourcePhoto ? ` (${data.sourcePhoto})` : ''}: todos los ${INITIAL_DISHES.length} platos originales están activos.`;
      logTool(tenant, role, toolName, rawInput, true, msg);
      return { success: true, message: msg, mutated: restored > 0 };
    }

    case 'deshacer_ultimo_cambio': {
      const data = parsed.data as z.infer<typeof McpSchemas.deshacer_ultimo_cambio>;
      if (tenant.snapshots.length === 0) {
        return { success: false, message: 'No hay cambios previos para deshacer.', mutated: false };
      }
      const count = Math.min(data.steps, tenant.snapshots.length);
      let last = tenant.snapshots[0];
      for (let i = 0; i < count; i++) {
        last = tenant.snapshots.shift()!;
      }
      tenant.dishes = last.dishesSnapshot.map((d) => ({ ...d }));
      tenant.categories = last.categoriesSnapshot.map((c) => ({ ...c }));
      tenant.promo = { ...last.promoSnapshot };
      tenant.identity = cloneIdentity(last.identitySnapshot);
      const msg = `Revertido (${count} paso${count > 1 ? 's' : ''}): "${last.action}".`;
      logTool(tenant, role, toolName, rawInput, true, msg);
      return { success: true, message: msg, mutated: true };
    }

    case 'restaurar_estado_inicial': {
      const data = parsed.data as z.infer<typeof McpSchemas.restaurar_estado_inicial>;
      saveSnapshot(tenant, 'Respaldo previo a restauración total', data.actor);
      tenant.identity = cloneIdentity(INITIAL_IDENTITY);
      tenant.categories = INITIAL_CATEGORIES.map((c) => ({ ...c }));
      tenant.dishes = INITIAL_DISHES.map((d) => ({ ...d }));
      tenant.promo = { ...INITIAL_PROMO };
      const msg = 'Página y carta restauradas al diseño y menú original de CASONA LOJAN@.';
      logTool(tenant, role, toolName, rawInput, true, msg);
      return { success: true, message: msg, mutated: true };
    }

    case 'consultar_menu_y_alergenos': {
      const data = parsed.data as z.infer<typeof McpSchemas.consultar_menu_y_alergenos>;
      const matches = findAllDishesByQuery(
        data.onlyAvailable ? tenant.dishes.filter((d) => d.available) : tenant.dishes,
        data.query,
      );
      return {
        success: true,
        message: `${matches.length} opciones encontradas.`,
        data: matches,
        mutated: false,
      };
    }

    case 'registrar_pedido_atomico': {
      const data = parsed.data as z.infer<typeof McpSchemas.registrar_pedido_atomico>;
      if (data.deliveryMode === 'DOMICILIO' && !data.deliveryAddress?.trim()) {
        return {
          success: false,
          message: 'Por favor ingresa tu dirección para enviar el pedido a domicilio.',
          mutated: false,
        };
      }
      const resolvedItems: Order['items'] = [];
      for (const item of data.items) {
        const dish = tenant.dishes.find((d) => d.id === item.dishId);
        if (!dish) {
          return { success: false, message: 'Uno de los platos ya no está en la carta.', mutated: false };
        }
        if (!dish.available) {
          return {
            success: false,
            message: `"${dish.name}" se acaba de agotar. Quítalo del carrito para continuar.`,
            mutated: false,
          };
        }
        resolvedItems.push({
          dishId: dish.id,
          name: dish.name,
          price: dish.price,
          quantity: item.quantity,
          notes: item.notes,
        });
      }
      const total = Number(
        resolvedItems.reduce((sum, i) => sum + i.price * i.quantity, 0).toFixed(2),
      );
      const order: Order = {
        id: `PED-${Math.floor(1000 + Math.random() * 9000)}`,
        restaurant_id: tenant.identity.restaurant_id,
        deliveryMode: data.deliveryMode,
        tableNumber: data.deliveryMode === 'MESA' ? data.tableNumber || 'Mesa por asignar' : undefined,
        deliveryAddress: data.deliveryMode === 'DOMICILIO' ? data.deliveryAddress : undefined,
        deliveryReference: data.deliveryMode === 'DOMICILIO' ? data.deliveryReference : undefined,
        customerName: data.customerName,
        customerPhone: data.customerPhone,
        channel: data.channel,
        items: resolvedItems,
        total,
        status: 'RECIBIDO',
        createdAt: new Date().toISOString(),
      };
      tenant.orders.unshift(order);
      const targetText =
        order.deliveryMode === 'DOMICILIO'
          ? `envío a domicilio (${order.deliveryAddress})`
          : `${order.tableNumber}`;
      const msg = `Pedido ${order.id} confirmado (${targetText}) por $${order.total.toFixed(2)}.`;
      logTool(tenant, role, toolName, rawInput, true, msg);
      return { success: true, message: msg, data: order, mutated: true };
    }

    case 'registrar_feedback': {
      const data = parsed.data as z.infer<typeof McpSchemas.registrar_feedback>;
      const fb: CustomerFeedback = {
        id: `fb-${Date.now()}`,
        restaurant_id: tenant.identity.restaurant_id,
        customerName: data.customerName,
        customerContact: data.customerContact,
        type: data.type,
        serviceArea: data.serviceArea,
        rating: data.rating,
        comment: data.comment,
        status: 'NUEVO',
        createdAt: new Date().toISOString(),
      };
      tenant.feedbacks.unshift(fb);
      const msg =
        fb.type === 'QUEJA'
          ? 'Tu queja fue enviada directamente al dueño del local. Gracias por ayudarnos a mejorar.'
          : '¡Gracias por tu calificación! La recibimos en Casona Lojan@.';
      return { success: true, message: msg, data: fb, mutated: true };
    }
  }
}

const COLOR_MAP: Record<string, string> = {
  verde: '#1F5E4B',
  esmeralda: '#065F46',
  azul: '#1E40AF',
  marino: '#1E3A5F',
  vino: '#6B1D2F',
  rojo: '#9B2226',
  terracota: '#B85A3A',
  cafe: '#3B2314',
  marron: '#3B2314',
  negro: '#1C1917',
  dorado: '#D49A42',
  crema: '#FAF6F0',
  blanco: '#FFFFFF',
  beige: '#F5EFE6',
  morado: '#4C1D95',
  naranja: '#C2410C',
};

function formatCategoryDishesReply(cat: MenuCategory, dishes: Dish[]): string {
  const catDishes = dishes.filter((d) => d.category_id === cat.id);
  if (catDishes.length === 0) {
    return `La categoría "${cat.name}" actualmente no tiene platos publicados.`;
  }
  const available = catDishes.filter((d) => d.available);
  const soldOut = catDishes.filter((d) => !d.available);

  const lines = available.map(
    (d) => `• ${d.name} ($${d.price.toFixed(2)}): ${d.description}`,
  );
  if (soldOut.length > 0) {
    lines.push(
      `Agotados hoy en esta sección: ${soldOut.map((d) => d.name).join(', ')}.`,
    );
  }
  return `En "${cat.name}" tenemos ${catDishes.length} opciones (${available.length} disponibles):\n${lines.join('\n')}`;
}

function handleComensalChat(tenant: TenantState, message: string): { reply: string; mutated: boolean } {
  const norm = normalizeText(message);

  // 1. Categorías generales / toda la carta
  if (
    (norm.includes('categorias') || norm.includes('secciones') || norm.includes('toda la carta') || norm.includes('todo el menu')) &&
    !norm.includes('de ')
  ) {
    const sorted = [...tenant.categories].sort((a, b) => a.order - b.order);
    const list = sorted.map((c) => {
      const count = tenant.dishes.filter((d) => d.category_id === c.id && d.available).length;
      return `• ${c.name} (${count} disponibles)`;
    });
    return {
      reply: `Nuestra carta actual en ${tenant.identity.siteConfig.heroTitle} tiene ${sorted.length} categorías y ${tenant.dishes.filter((d) => d.available).length} platos disponibles:\n${list.join('\n')}\nPregúntame por cualquier categoría para ver todos sus platos.`,
      mutated: false,
    };
  }

  // 2. Preguntas de categoría o listados ("dame todos los platos de desayuno y energia", "qué hay en postres", "qué bebidas tienen")
  const asksForList =
    norm.includes('todos') ||
    norm.includes('todas') ||
    norm.includes('dame') ||
    norm.includes('muestrame') ||
    norm.includes('lista') ||
    norm.includes('que hay') ||
    norm.includes('que tienen') ||
    norm.includes('platos de') ||
    norm.includes('categoria');

  const matchedCategory = findCategoryByQuery(tenant.categories, message);
  if (matchedCategory && (asksForList || extractKeywords(message).length <= 3)) {
    return {
      reply: formatCategoryDishesReply(matchedCategory, tenant.dishes),
      mutated: false,
    };
  }

  // 3. Filtro por precio ("menos de $3", "hasta $2.50", "barato")
  const maxPriceMatch = message.match(/(?:menos de|menor a|hasta|maximo|bajo)\s*\$?\s*(\d+(?:[.,]\d{1,2})?)/i);
  if (maxPriceMatch) {
    const maxP = parseFloat(maxPriceMatch[1].replace(',', '.'));
    const affordable = tenant.dishes.filter((d) => d.available && d.price <= maxP);
    if (affordable.length === 0) {
      return { reply: `Por ahora no tenemos platos disponibles de $${maxP.toFixed(2)} o menos.`, mutated: false };
    }
    return {
      reply: `Opciones disponibles de $${maxP.toFixed(2)} o menos (${affordable.length}):\n${affordable
        .slice(0, 12)
        .map((d) => `• ${d.name} ($${d.price.toFixed(2)})`)
        .join('\n')}`,
      mutated: false,
    };
  }

  // 4. Alérgenos y dieta
  if (norm.includes('mani') || norm.includes('alerg') || norm.includes('gluten') || norm.includes('vegetarian') || norm.includes('lact')) {
    if (norm.includes('mani')) {
      return {
        reply:
          'Nuestros platos principales no llevan maní. La Ensalada Emporio contiene nueces y el Cappuccino Amaretto notas de almendra.',
        mutated: false,
      };
    }
    if (norm.includes('gluten')) {
      const gf = tenant.dishes.filter((d) => d.available && !d.allergens.includes('Gluten'));
      return {
        reply: `Tenemos ${gf.length} opciones sin gluten disponibles, por ejemplo:\n${gf
          .slice(0, 8)
          .map((d) => `• ${d.name} ($${d.price.toFixed(2)})`)
          .join('\n')}`,
        mutated: false,
      };
    }
    if (norm.includes('vegetarian')) {
      const veg = tenant.dishes.filter(
        (d) => d.available && d.tags.some((t) => normalizeText(t).includes('vegetarian')),
      );
      return {
        reply:
          veg.length > 0
            ? `Opciones vegetarianas disponibles:\n${veg.map((d) => `• ${d.name} ($${d.price.toFixed(2)})`).join('\n')}`
            : 'Contamos con Humita Lojana, Empapizza de queso, Ensalada Emporio y Arveja con guineo.',
        mutated: false,
      };
    }
  }

  // 5. Domicilio, horarios, ubicación y promoción actual
  if (norm.includes('domicilio') || norm.includes('envio') || norm.includes('delivery')) {
    return {
      reply:
        '¡Sí realizamos envíos a domicilio en Loja! Agrega tus platos al carrito, selecciona "A Domicilio" e ingresa tu dirección y teléfono.',
      mutated: false,
    };
  }
  if (norm.includes('horario') || norm.includes('abren') || norm.includes('cierran')) {
    return {
      reply: `Nuestros horarios en ${tenant.identity.siteConfig.heroTitle}: Desayunos ${tenant.identity.hours.breakfast} · Cafetería ${tenant.identity.hours.cafeteria} · Cocina ${tenant.identity.hours.kitchen}.`,
      mutated: false,
    };
  }
  if (norm.includes('direccion') || norm.includes('ubicacion') || norm.includes('donde quedan')) {
    return {
      reply: `Estamos en ${tenant.identity.siteConfig.address} (${tenant.identity.city}).`,
      mutated: false,
    };
  }
  if (norm.includes('promo') || norm.includes('oferta')) {
    return {
      reply: tenant.promo.active
        ? `Promoción vigente: ${tenant.promo.title} — ${tenant.promo.description}`
        : 'Hoy no tenemos una promoción activa en portada, pero revisa nuestros Recomendados de la Casa.',
      mutated: false,
    };
  }
  if (norm.includes('recomiend') || norm.includes('destacad') || norm.includes('mejor')) {
    const featured = tenant.dishes.filter((d) => d.featured && d.available).slice(0, 3);
    return {
      reply: `Hoy te recomendamos:\n${featured
        .map((d) => `• ${d.name} ($${d.price.toFixed(2)}): ${d.description}`)
        .join('\n')}`,
      mutated: false,
    };
  }

  // 6. Búsqueda multi-plato por palabra clave ("qué tienen con cecina", "cafés", "sopas", etc.)
  const multiMatches = findAllDishesByQuery(tenant.dishes, message);
  if (multiMatches.length > 1 && (asksForList || extractKeywords(message).length <= 2)) {
    return {
      reply: `Encontré ${multiMatches.length} opciones relacionadas:\n${multiMatches
        .slice(0, 10)
        .map((d) => `• ${d.name} ($${d.price.toFixed(2)}) — ${d.available ? 'Disponible' : 'Agotado hoy'}`)
        .join('\n')}`,
      mutated: false,
    };
  }
  if (multiMatches.length >= 1) {
    const top = multiMatches[0];
    return {
      reply: top.available
        ? `${top.name} está disponible a $${top.price.toFixed(2)}. ${top.description}${
            top.allergens.length ? ` (Alérgenos: ${top.allergens.join(', ')})` : ''
          }`
        : `En este momento ${top.name} está agotado por hoy. ¿Deseas ver otra opción similar?`,
      mutated: false,
    };
  }

  return {
    reply: `Puedo mostrarte todos los platos de cualquier categoría (${tenant.categories
      .map((c) => c.name)
      .join(', ')}), responder dudas sobre alérgenos, precios o envíos a domicilio.`,
    mutated: false,
  };
}

function executeSingleAdminClause(
  restaurantId: string,
  clause: string,
  attachmentUrl?: string,
  attachmentType?: 'image' | 'video',
): { reply: string; mutated: boolean } {
  const tenant = getTenant(restaurantId);
  const norm = normalizeText(clause);

  // A. Introspection queries (AI knows 100% of live page state)
  if (norm.includes('que platos estan agotados') || norm.includes('cuales estan agotados') || norm === 'agotados') {
    const paused = tenant.dishes.filter((d) => !d.available);
    return {
      reply:
        paused.length > 0
          ? `Platos agotados actualmente (${paused.length}): ${paused.map((d) => d.name).join(', ')}.`
          : 'Todos los platos de la carta están activos y disponibles.',
      mutated: false,
    };
  }

  if (norm.includes('cuantos platos') || norm.includes('resumen del menu') || norm.includes('resumen actual')) {
    const active = tenant.dishes.filter((d) => d.available).length;
    return {
      reply: `Resumen en vivo: ${tenant.categories.length} categorías, ${tenant.dishes.length} platos (${active} disponibles), ${tenant.orders.length} pedidos y ${tenant.feedbacks.length} calificaciones/quejas.`,
      mutated: false,
    };
  }

  if (norm.includes('que colores') || norm.includes('paleta actual')) {
    const p = tenant.identity.palette;
    return {
      reply: `Colores activos: Cabecera/Texto ${p.espresso}, Botones ${p.colonialGreen}, Promos ${p.terracotta}, Fondo ${p.cream}, Dorado ${p.toastedGold}.`,
      mutated: false,
    };
  }

  if (norm.includes('pedidos pendientes') || norm.includes('cuantos pedidos')) {
    const pending = tenant.orders.filter((o) => o.status !== 'ENTREGADO');
    return {
      reply:
        pending.length > 0
          ? `Tienes ${pending.length} pedidos en curso: ${pending.map((o) => `${o.id} (${o.deliveryMode}, $${o.total.toFixed(2)})`).join('; ')}.`
          : 'No hay pedidos pendientes en este momento.',
      mutated: false,
    };
  }

  if (norm.includes('quejas sin revisar') || norm.includes('calificaciones')) {
    const open = tenant.feedbacks.filter((f) => f.type === 'QUEJA' && f.status === 'NUEVO');
    return {
      reply: `Total reseñas: ${tenant.feedbacks.length}. Quejas sin revisar: ${open.length}.`,
      mutated: false,
    };
  }

  // B. Rollback & Restore
  if (norm.includes('restaura estado inicial') || norm.includes('restaurar carta inicial')) {
    const res = executeMcpTool(restaurantId, 'ADMIN', 'restaurar_estado_inicial', {
      actor: 'Canal IA Dueño',
    });
    return { reply: res.message, mutated: res.mutated };
  }

  if (norm.includes('deshacer') || norm.includes('revertir')) {
    const stepsMatch = clause.match(/(\d+)/);
    const steps = stepsMatch ? Math.min(10, Math.max(1, parseInt(stepsMatch[1], 10))) : 1;
    const res = executeMcpTool(restaurantId, 'ADMIN', 'deshacer_ultimo_cambio', {
      steps,
      actor: 'Canal IA Dueño',
    });
    return { reply: res.message, mutated: res.mutated };
  }

  // C. Extraer carta desde fotos
  if (norm.includes('extrae') || norm.includes('importa') || norm.includes('carta fisica')) {
    const res = executeMcpTool(restaurantId, 'ADMIN', 'extraer_carta_desde_fotos', {
      sourcePhoto: attachmentUrl,
      actor: 'Canal IA Dueño',
    });
    return { reply: res.message, mutated: res.mutated };
  }

  // D. Order / Feedback quick actions via chat
  if (norm.includes('marca') && norm.includes('pedido') && (norm.includes('listo') || norm.includes('entregado') || norm.includes('preparacion'))) {
    const latest = tenant.orders[0];
    if (!latest) return { reply: 'No hay pedidos registrados.', mutated: false };
    latest.status = norm.includes('entregado')
      ? 'ENTREGADO'
      : norm.includes('listo')
        ? 'LISTO'
        : 'EN_PREPARACION';
    return { reply: `Pedido ${latest.id} actualizado a ${latest.status}.`, mutated: true };
  }

  if (norm.includes('marca') && norm.includes('quejas') && norm.includes('revisad')) {
    tenant.feedbacks.forEach((f) => (f.status = 'REVISADO'));
    return { reply: 'Todas las calificaciones y quejas marcadas como revisadas.', mutated: true };
  }

  // E. Cambiar colores o temas (BEFORE background media so "color fondo" is not mistaken for background image)
  if (norm.includes('tema nocturno') || norm.includes('tema oscuro')) {
    const res = executeMcpTool(restaurantId, 'ADMIN', 'actualizar_color_pagina', {
      espresso: '#18181B',
      colonialGreen: '#0F766E',
      terracotta: '#D97706',
      cream: '#F4F4F5',
      toastedGold: '#FBBF24',
      actor: 'Canal IA Dueño',
    });
    return { reply: res.message, mutated: res.mutated };
  }
  if (norm.includes('restaura colores') || norm.includes('colores originales')) {
    const res = executeMcpTool(restaurantId, 'ADMIN', 'actualizar_color_pagina', {
      ...INITIAL_IDENTITY.palette,
      actor: 'Canal IA Dueño',
    });
    return { reply: res.message, mutated: res.mutated };
  }
  if (norm.includes('color') || norm.includes('paleta')) {
    const hexMatch = clause.match(/#[0-9A-Fa-f]{6}/);
    let colorHex = hexMatch?.[0];
    if (!colorHex) {
      for (const [name, hex] of Object.entries(COLOR_MAP)) {
        if (norm.includes(name)) {
          colorHex = hex;
          break;
        }
      }
    }
    if (!colorHex) {
      return { reply: 'Indica un color (ej. verde, vino, azul, #6B1D2F).', mutated: false };
    }
    const input: Record<string, unknown> = { actor: 'Canal IA Dueño' };
    if (norm.includes('fondo') || norm.includes('crema')) input.cream = colorHex;
    else if (norm.includes('dorado')) input.toastedGold = colorHex;
    else if (norm.includes('promo') || norm.includes('terracota') || norm.includes('secundario')) input.terracotta = colorHex;
    else if (norm.includes('texto') || norm.includes('titulo') || norm.includes('cabecera')) input.espresso = colorHex;
    else input.colonialGreen = colorHex;
    const res = executeMcpTool(restaurantId, 'ADMIN', 'actualizar_color_pagina', input);
    return { reply: res.message, mutated: res.mutated };
  }

  // F. Cambiar fondo (imagen o video)
  if (norm.includes('fondo') || norm.includes('background') || norm.includes('portada')) {
    if (norm.includes('quita el fondo de pagina') || norm.includes('sin fondo de pagina')) {
      const res = executeMcpTool(restaurantId, 'ADMIN', 'actualizar_fondo_pagina', {
        target: 'page',
        mediaType: 'image',
        url: '',
        actor: 'Canal IA Dueño',
      });
      return { reply: res.message, mutated: res.mutated };
    }
    const urlMatch = clause.match(/https?:\/\/\S+|\/media\/\S+/i);
    const resolvedUrl =
      attachmentUrl ||
      urlMatch?.[0] ||
      (norm.includes('patio')
        ? '/media/AmbienteCentral3.png'
        : norm.includes('fachada') || norm.includes('entrada')
          ? '/media/Entrada%20al%20negocio.png'
          : norm.includes('salon') || norm.includes('guitarra')
            ? '/media/Ambiente5.png'
            : norm.includes('galeria') || norm.includes('arte')
              ? '/media/Ambiente1.png'
              : norm.includes('video')
                ? 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4'
                : '/media/AmbienteCentralCamaraALejada.png');
    const isVideo =
      attachmentType === 'video' ||
      norm.includes('video') ||
      /\.(mp4|webm|mov)(\?|$)/i.test(resolvedUrl);

    const res = executeMcpTool(restaurantId, 'ADMIN', 'actualizar_fondo_pagina', {
      target: norm.includes('pagina') && !norm.includes('portada') ? 'page' : 'hero',
      mediaType: isVideo ? 'video' : 'image',
      url: resolvedUrl,
      actor: 'Canal IA Dueño',
    });
    return { reply: res.message, mutated: res.mutated };
  }

  // G. Cambiar textos y horarios de la página
  if (
    norm.includes('titulo') ||
    norm.includes('eslogan') ||
    norm.includes('slogan') ||
    norm.includes('direccion') ||
    norm.includes('horario') ||
    norm.includes('esencia') ||
    norm.includes('boton')
  ) {
    const valueMatch = clause.match(/:\s*(.+)$/) || clause.match(/\ba\s+(.+)$/i);
    const newText = valueMatch?.[1]?.replace(/^["]+|["]+$/g, '').trim();
    if (!newText) {
      return { reply: 'Indica el nuevo texto después de ":" o "a".', mutated: false };
    }
    const input: Record<string, unknown> = { actor: 'Canal IA Dueño' };
    if (norm.includes('destacad')) input.featuredTitle = newText;
    else if (norm.includes('menu') && norm.includes('titulo')) input.menuTitle = newText;
    else if (norm.includes('titulo') || norm.includes('nombre')) input.heroTitle = newText;
    else if (norm.includes('eslogan') || norm.includes('slogan')) input.tagline = newText;
    else if (norm.includes('direccion')) input.address = newText;
    else if (norm.includes('esencia')) input.essence = newText;
    else if (norm.includes('boton')) input.orderButtonLabel = newText;
    else if (norm.includes('desayuno')) input.breakfastHours = newText;
    else if (norm.includes('cafeteria')) input.cafeteriaHours = newText;
    else input.tagline = newText;

    const res = executeMcpTool(restaurantId, 'ADMIN', 'actualizar_texto_pagina', input);
    return { reply: res.message, mutated: res.mutated };
  }

  // H. Bulk category ops & Category CRUD (only when NOT adding/modifying/moving a dish)
  const isDishCommand =
    /\bplato\b/.test(norm) ||
    /\bmueve\b/.test(norm) ||
    (/\b(agrega|anade)\b/.test(norm) && !/^(agrega|crea|nueva)\s+(una\s+)?categoria\b/.test(norm));

  if (/\bcategoria\b/.test(norm) && !isDishCommand) {
    if (norm.includes('pausa toda') || norm.includes('agota toda')) {
      const cat = findCategoryByQuery(tenant.categories, clause);
      if (!cat) return { reply: 'No encontré esa categoría.', mutated: false };
      const res = executeMcpTool(restaurantId, 'ADMIN', 'operacion_masiva_categoria', {
        categoryId: cat.id,
        action: 'PAUSAR',
        actor: 'Canal IA Dueño',
      });
      return { reply: res.message, mutated: res.mutated };
    }
    if (norm.includes('activa toda')) {
      const cat = findCategoryByQuery(tenant.categories, clause);
      if (!cat) return { reply: 'No encontré esa categoría.', mutated: false };
      const res = executeMcpTool(restaurantId, 'ADMIN', 'operacion_masiva_categoria', {
        categoryId: cat.id,
        action: 'ACTIVAR',
        actor: 'Canal IA Dueño',
      });
      return { reply: res.message, mutated: res.mutated };
    }
    const pctMatch = clause.match(/(-?\d+(?:\.\d+)?)\s*%/);
    if (pctMatch && (norm.includes('descuento') || norm.includes('sube') || norm.includes('baja') || norm.includes('ajusta'))) {
      const cat = findCategoryByQuery(tenant.categories, clause);
      if (!cat) return { reply: 'No encontré esa categoría.', mutated: false };
      let delta = parseFloat(pctMatch[1]);
      if (norm.includes('descuento') || norm.includes('baja')) delta = -Math.abs(delta);
      const res = executeMcpTool(restaurantId, 'ADMIN', 'operacion_masiva_categoria', {
        categoryId: cat.id,
        action: 'AJUSTAR_PRECIO_PORCENTAJE',
        percentDelta: delta,
        actor: 'Canal IA Dueño',
      });
      return { reply: res.message, mutated: res.mutated };
    }
    if (norm.includes('elimina') || norm.includes('borra')) {
      const cat = findCategoryByQuery(tenant.categories, clause);
      if (!cat) return { reply: 'No encontré esa categoría para eliminar.', mutated: false };
      const res = executeMcpTool(restaurantId, 'ADMIN', 'eliminar_categoria', {
        categoryId: cat.id,
        actor: 'Canal IA Dueño',
      });
      return { reply: res.message, mutated: res.mutated };
    }
    if (norm.includes('renombra') || norm.includes('cambia') || norm.includes('modifica')) {
      const parts = clause.split(/\s+a\s+|\s*:\s*/i);
      if (parts.length >= 2) {
        const cat = findCategoryByQuery(tenant.categories, parts[0]);
        const newName = parts.slice(1).join(' ').trim();
        if (cat && newName) {
          const res = executeMcpTool(restaurantId, 'ADMIN', 'modificar_categoria', {
            categoryId: cat.id,
            name: newName,
            actor: 'Canal IA Dueño',
          });
          return { reply: res.message, mutated: res.mutated };
        }
      }
    }
    const catName = clause
      .replace(/^(agrega|crea|nueva|anade|añade)\s*(una\s+)?categor[ií]a\s*[:\-]?\s*/i, '')
      .trim();
    if (catName.length >= 2) {
      const res = executeMcpTool(restaurantId, 'ADMIN', 'agregar_categoria', {
        name: catName,
        actor: 'Canal IA Dueño',
      });
      return { reply: res.message, mutated: res.mutated };
    }
  }

  // I. Promoción del día
  if (norm.includes('desactiva la promo') || norm.includes('oculta la promo')) {
    const res = executeMcpTool(restaurantId, 'ADMIN', 'actualizar_promocion_dia', {
      title: tenant.promo.title,
      description: tenant.promo.description,
      badge: tenant.promo.badge,
      active: false,
      actor: 'Canal IA Dueño',
    });
    return { reply: res.message, mutated: res.mutated };
  }
  if (norm.includes('promo') || norm.includes('promocion') || norm.includes('oferta')) {
    const clean = clause
      .replace(/^(pon|crea|actualiza|cambia|nueva)?\s*(la\s+)?(promo(cion|ción)?(\s+del\s+d[ií]a)?\s*[:\-]?\s*)/i, '')
      .trim();
    const [titlePart, descPart] = clean.split('|').map((s) => s.trim());
    const res = executeMcpTool(restaurantId, 'ADMIN', 'actualizar_promocion_dia', {
      title: (titlePart || 'Promoción especial de hoy').slice(0, 85),
      description: descPart || clean || 'Disponible hoy tanto en el local como a domicilio.',
      badge: 'Hoy en la Casona',
      active: true,
      actor: 'Canal IA Dueño',
    });
    return { reply: res.message, mutated: res.mutated };
  }

  // J. Featured dish toggle
  if (norm.includes('destaca') || norm.includes('quita de destacados')) {
    const dish = findDishByFuzzyName(tenant.dishes, clause.replace(/(destaca|quita de destacados|el|la|plato|a)/gi, ' '));
    if (dish) {
      const res = executeMcpTool(restaurantId, 'ADMIN', 'modificar_plato', {
        dishId: dish.id,
        featured: !norm.includes('quita'),
        actor: 'Canal IA Dueño',
      });
      return { reply: res.message, mutated: res.mutated };
    }
  }

  // K. Modify dish description / photo / video / move category / rename
  if (norm.includes('descripcion de') || norm.includes('renombra el plato') || norm.includes('mueve el plato') || norm.includes('foto a') || norm.includes('video a')) {
    if (norm.includes('descripcion de')) {
      const [left, right] = clause.split(/:\s*|\s+a\s+/i);
      const dish = findDishByFuzzyName(tenant.dishes, left.replace(/cambia|modifica|la|descripcion|de/gi, ' '));
      if (dish && right) {
        const res = executeMcpTool(restaurantId, 'ADMIN', 'modificar_plato', {
          dishId: dish.id,
          description: right.trim(),
          actor: 'Canal IA Dueño',
        });
        return { reply: res.message, mutated: res.mutated };
      }
    }
    if (norm.includes('renombra el plato')) {
      const [left, right] = clause.split(/\s+a\s+/i);
      const dish = findDishByFuzzyName(tenant.dishes, left.replace(/renombra el plato/gi, ' '));
      if (dish && right) {
        const res = executeMcpTool(restaurantId, 'ADMIN', 'modificar_plato', {
          dishId: dish.id,
          name: right.trim(),
          actor: 'Canal IA Dueño',
        });
        return { reply: res.message, mutated: res.mutated };
      }
    }
    if (norm.includes('mueve el plato')) {
      const [left, right] = clause.split(/\s+a\s+/i);
      const dish = findDishByFuzzyName(tenant.dishes, left.replace(/mueve el plato/gi, ' '));
      const cat = findCategoryByQuery(tenant.categories, right || '');
      if (dish && cat) {
        const res = executeMcpTool(restaurantId, 'ADMIN', 'modificar_plato', {
          dishId: dish.id,
          categoryId: cat.id,
          actor: 'Canal IA Dueño',
        });
        return { reply: res.message, mutated: res.mutated };
      }
    }
  }

  // L. Eliminar plato
  if (norm.includes('elimina') || norm.includes('borra') || norm.includes('quita')) {
    const query = clause.replace(/(elimina|borra|quita|el|la|plato|de la carta)/gi, ' ').trim();
    const dish = findDishByFuzzyName(tenant.dishes, query);
    if (dish) {
      const res = executeMcpTool(restaurantId, 'ADMIN', 'eliminar_plato', {
        dishId: dish.id,
        actor: 'Canal IA Dueño',
      });
      return { reply: res.message, mutated: res.mutated };
    }
  }

  // M. Agregar plato (soporta categoría explícita, descripción, foto o video)
  if (/\b(agrega|anade)\b/.test(norm) || norm.includes('nuevo plato')) {
    const dollarPriceMatch = clause.match(/\$\s*(\d+(?:[.,]\d{1,2})?)/);
    const barePriceMatch = clause.match(/(?:^|\s)(\d+(?:[.,]\d{1,2})?)(?:\s|$)/);
    const priceMatch = dollarPriceMatch || barePriceMatch;
    const price = priceMatch ? parseFloat(priceMatch[1].replace(',', '.')) : 4.5;

    let categoryId = tenant.categories[1]?.id || tenant.categories[0].id;
    const catMatch = clause.match(/\ben\s+categor[ií]a\s+([^,|.;]+)/i);
    if (catMatch) {
      const cat = findCategoryByQuery(tenant.categories, catMatch[1]);
      if (cat) categoryId = cat.id;
    } else {
      const fallbackCat = findCategoryByQuery(tenant.categories, clause);
      if (fallbackCat && norm.includes(' en ')) categoryId = fallbackCat.id;
    }

    const descMatch = clause.match(/\bdesc(?:ripci[oó]n)?\s*:\s*([^|]+)/i);
    const urlMatch = clause.match(/https?:\/\/\S+|\/media\/\S+/i);
    const mediaUrl = attachmentUrl || urlMatch?.[0];
    const isVideo = attachmentType === 'video' || (mediaUrl ? /\.(mp4|webm|mov)(\?|$)/i.test(mediaUrl) : false);

    const cleanedName = clause
      .replace(/^(agrega|anade|añade|pon|crea)\s*(un\s+)?(plato\s+nuevo|plato)?\s*[:\-]?\s*/i, '')
      .replace(/\ben\s+categor[ií]a\s+[^,|.;]+/gi, '')
      .replace(/\bdesc(?:ripci[oó]n)?\s*:\s*[^|]+/gi, '')
      .replace(/https?:\/\/\S+|\/media\/\S+/gi, '')
      .replace(/\$\s*\d+(?:[.,]\d{1,2})?/g, '')
      .replace(/(?<![A-Za-zÀ-ÿ])(a|en|por|precio|con foto|con video|destacado)(?![A-Za-zÀ-ÿ])/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const name = cleanedName.length >= 2 ? cleanedName : 'Especial de la Casa';
    const res = executeMcpTool(restaurantId, 'ADMIN', 'agregar_plato', {
      name,
      description: descMatch?.[1]?.trim() || 'Agregado desde el canal del dueño.',
      price,
      categoryId,
      photo: !isVideo ? mediaUrl : undefined,
      video: isVideo ? mediaUrl : undefined,
      featured: norm.includes('destacado'),
      allergens: [],
      tags: ['Nuevo'],
      actor: 'Canal IA Dueño',
    });
    return { reply: res.message, mutated: res.mutated };
  }

  // N. Actualizar precio (% o monto exacto)
  const pctDishMatch = clause.match(/(-?\d+(?:\.\d+)?)\s*%/);
  if (pctDishMatch && (norm.includes('sube') || norm.includes('baja') || norm.includes('descuento'))) {
    const dish = findDishByFuzzyName(tenant.dishes, clause);
    if (dish) {
      let pct = parseFloat(pctDishMatch[1]);
      if (norm.includes('baja') || norm.includes('descuento')) pct = -Math.abs(pct);
      const newPrice = Math.max(0.25, Number((dish.price * (1 + pct / 100)).toFixed(2)));
      const res = executeMcpTool(restaurantId, 'ADMIN', 'actualizar_precio', {
        dishId: dish.id,
        newPrice,
        actor: 'Canal IA Dueño',
      });
      return { reply: res.message, mutated: res.mutated };
    }
  }

  const priceMatch = clause.match(/(?:a|en|por)\s*\$?\s*(\d+(?:[.,]\d{1,2})?)|\$(\d+(?:[.,]\d{1,2})?)/i);
  if (
    priceMatch &&
    (norm.includes('baja') ||
      norm.includes('sube') ||
      norm.includes('precio') ||
      norm.includes('cambia') ||
      norm.includes('pon'))
  ) {
    const rawNum = priceMatch[1] || priceMatch[2];
    const newPrice = parseFloat(rawNum.replace(',', '.'));
    const dishQuery = clause
      .replace(/(baja|sube|cambia|actualiza|pon|el precio de|la|el|los|las)/gi, ' ')
      .replace(/(?:a|en|por)?\s*\$?\s*\d+(?:[.,]\d{1,2})?/gi, ' ')
      .trim();
    const dish = findDishByFuzzyName(tenant.dishes, dishQuery);
    if (dish) {
      const res = executeMcpTool(restaurantId, 'ADMIN', 'actualizar_precio', {
        dishId: dish.id,
        newPrice,
        actor: 'Canal IA Dueño',
      });
      return { reply: res.message, mutated: res.mutated };
    }
  }

  // O. Pausar o activar plato
  const shouldPause =
    norm.includes('acabo') ||
    norm.includes('agoto') ||
    norm.includes('pausa') ||
    norm.includes('no hay') ||
    norm.includes('desactiva');
  const shouldActivate =
    norm.includes('activa') ||
    norm.includes('volvio') ||
    norm.includes('hay de nuevo') ||
    norm.includes('habilita');

  if (shouldPause || shouldActivate) {
    const dishQuery = clause
      .replace(
        /(se\s+acabo|se\s+agot[oó]|pausa|desactiva|no\s+hay|activa|habilita|volvi[oó]|por\s+hoy|el|la|los|las)/gi,
        ' ',
      )
      .trim();
    const dish = findDishByFuzzyName(tenant.dishes, dishQuery);
    if (dish) {
      const res = executeMcpTool(restaurantId, 'ADMIN', 'pausar_o_activar_plato', {
        dishId: dish.id,
        available: shouldActivate,
        actor: 'Canal IA Dueño',
      });
      return { reply: res.message, mutated: res.mutated };
    }
  }

  return {
    reply:
      'Puedo modificar toda la web: platos (agregar/editar/eliminar/pausar/precios), categorías, textos, colores, imagen o video de fondo, promociones, consultar platos agotados o deshacer cambios.',
    mutated: false,
  };
}

export function processChatWebhook(
  restaurantId: string,
  role: Role,
  message: string,
  attachmentUrl?: string,
  attachmentType?: 'image' | 'video',
): { reply: string; mutated: boolean } {
  const tenant = getTenant(restaurantId);

  if (role === 'COMENSAL') {
    return handleComensalChat(tenant, message);
  }

  // Support compound owner instructions separated by ";" or ", <verb>" or " y <verb>"
  const clauses = message
    .split(/\s*;\s*|\s*,\s+(?=(?:agrega|crea|pon|cambia|modifica|elimina|borra|pausa|activa|sube|baja|destaca|quita|aplica|extrae|deshaz|marca|renombra|mueve)\b)/i)
    .map((c) => c.trim())
    .filter(Boolean);

  if (clauses.length <= 1) {
    return executeSingleAdminClause(restaurantId, message, attachmentUrl, attachmentType);
  }

  const replies: string[] = [];
  let anyMutated = false;
  for (const clause of clauses) {
    const r = executeSingleAdminClause(restaurantId, clause, attachmentUrl, attachmentType);
    replies.push(r.reply);
    if (r.mutated) anyMutated = true;
  }
  return { reply: replies.join(' | '), mutated: anyMutated };
}

export function isValidRepoMedia(filename: string): boolean {
  return ALLOWED_MEDIA_FILES.has(filename);
}

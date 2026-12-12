import fs from 'node:fs';
import path from 'node:path';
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
  inferPhotoForDish,
} from '../data/casonaData.ts';
import {
  enqueuePostgresSave,
  initPostgresStore,
} from '../db/postgresStore.ts';
import {
  processCustomerSalesChat,
  type BrainChatResult,
} from '../ai/customerSalesBrain.ts';
import {
  fuzzyTokenMatches,
  hasFuzzyTerm,
  normalizeWithShorthand,
  singularizeEs,
} from '../ai/fuzzySpanish.ts';
import { buildFullTenantContextText } from '../ai/knowledgeIndex.ts';
import { evaluateSystemHealth } from '../monitoring/healthMonitor.ts';
import type {
  CustomerFeedback,
  Dish,
  McpToolExecutionLog,
  MenuCategory,
  Order,
  Role,
  TenantState,
} from '../../src/types/restaurant.ts';

const STATE_FILE_PATH =
  process.env.CASONA_STATE_FILE || path.resolve(process.cwd(), '.data', 'casona-state.json');

const tenants = new Map<string, TenantState>();

function loadTenantsFromDisk() {
  if (process.env.CASONA_DISABLE_DISK_PERSIST === 'true') return;
  try {
    if (!fs.existsSync(STATE_FILE_PATH)) return;
    const raw = fs.readFileSync(STATE_FILE_PATH, 'utf-8');
    if (!raw.trim()) return;
    const parsed = JSON.parse(raw) as Record<string, TenantState>;
    for (const [rid, state] of Object.entries(parsed)) {
      if (state && state.identity && Array.isArray(state.dishes) && Array.isArray(state.orders)) {
        tenants.set(rid, state);
      }
    }
  } catch {
    // Non-fatal: fallback cleanly to fresh seed
  }
}

export async function initMcpPersistence(): Promise<void> {
  const pgLoaded = await initPostgresStore();
  if (!pgLoaded) return;
  if (Object.keys(pgLoaded).length > 0) {
    for (const [rid, state] of Object.entries(pgLoaded)) {
      if (state && state.identity && Array.isArray(state.dishes) && Array.isArray(state.orders)) {
        tenants.set(rid, state);
      }
    }
  } else {
    for (const [rid, state] of tenants.entries()) {
      enqueuePostgresSave(rid, {
        ...state,
        snapshots: state.snapshots.slice(0, 40),
        mcpLogs: state.mcpLogs.slice(0, 40),
      });
    }
  }
}

export function persistTenantState(restaurantId?: string) {
  if (restaurantId && tenants.has(restaurantId)) {
    const t = tenants.get(restaurantId)!;
    enqueuePostgresSave(restaurantId, {
      ...t,
      snapshots: t.snapshots.slice(0, 40),
      mcpLogs: t.mcpLogs.slice(0, 40),
    });
  } else {
    for (const [rid, state] of tenants.entries()) {
      enqueuePostgresSave(rid, {
        ...state,
        snapshots: state.snapshots.slice(0, 40),
        mcpLogs: state.mcpLogs.slice(0, 40),
      });
    }
  }

  if (process.env.CASONA_DISABLE_DISK_PERSIST === 'true') return;
  try {
    if (restaurantId && !tenants.has(restaurantId)) return;
    const dir = path.dirname(STATE_FILE_PATH);
    fs.mkdirSync(dir, { recursive: true });
    const serializedObj: Record<string, TenantState> = {};
    for (const [rid, state] of tenants.entries()) {
      serializedObj[rid] = {
        ...state,
        snapshots: state.snapshots.slice(0, 40),
        mcpLogs: state.mcpLogs.slice(0, 40),
      };
    }
    const tmpPath = `${STATE_FILE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(serializedObj), 'utf-8');
    fs.renameSync(tmpPath, STATE_FILE_PATH);
  } catch {
    // Ignore ephemeral read-only fs issues
  }
}

loadTenantsFromDisk();
if (!tenants.has(DEFAULT_RESTAURANT_ID)) {
  tenants.set(DEFAULT_RESTAURANT_ID, createInitialTenantState());
}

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
    newPrice: z.number().min(0.25, 'El precio mínimo permitido es $0.25').max(500),
    actor: z.string().default('Dueño'),
  }),
  agregar_plato: z.object({
    name: z.string().min(2).max(80),
    description: z.string().min(3).max(260),
    price: z.number().min(0.25, 'El precio mínimo permitido es $0.25').max(500),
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
    price: z.number().min(0.25, 'El precio mínimo permitido es $0.25').max(500).optional(),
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
    percentDelta: z.number().min(-50, 'Descuento máximo masivo permitido: -50%').max(200).optional(),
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
    imageUrl: z.string().max(400).optional(),
    active: z.boolean().default(true),
    actor: z.string().default('Dueño'),
  }),
  actualizar_perfil_negocio: z.object({
    businessType: z.string().min(3).max(280).optional(),
    mission: z.string().min(5).max(400).optional(),
    vision: z.string().min(5).max(400).optional(),
    values: z.array(z.string().min(2)).optional(),
    servicePromise: z.string().min(4).max(280).optional(),
    breakfastHours: z.string().max(40).optional(),
    cafeteriaHours: z.string().max(40).optional(),
    kitchenHours: z.string().max(40).optional(),
    actor: z.string().default('Dueño'),
  }),
  actualizar_qr_pago: z.object({
    enabled: z.boolean().optional(),
    bankName: z.string().min(2).max(80).optional(),
    accountType: z.string().min(2).max(60).optional(),
    accountNumber: z.string().min(5, 'El número de cuenta debe tener al menos 5 caracteres').max(40).optional(),
    accountHolder: z.string().min(2).max(100).optional(),
    identification: z.string().min(4).max(40).optional(),
    qrPayload: z.string().min(4).max(260).optional(),
    instructions: z.string().min(4).max(240).optional(),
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
    clearOrders: z.boolean().optional(),
  }),
  asignar_fotos_menu: z.object({
    onlyMissing: z.boolean().default(false),
    dishPhotos: z.record(z.string(), z.string()).optional(),
    actor: z.string().default('Dueño'),
  }),
  reemplazar_menu_completo: z.object({
    preset: z
      .enum(['DOMINGO_LOJANO', 'EJECUTIVO', 'TARDE_CAFE', 'FERIADO'])
      .optional(),
    menuTitle: z.string().min(2).max(80).optional(),
    promoTitle: z.string().min(2).max(90).optional(),
    promoDescription: z.string().min(4).max(240).optional(),
    promoImageUrl: z.string().max(400).optional(),
    includePhotos: z.boolean().default(true),
    categories: z
      .array(
        z.object({
          id: z.string().min(1),
          name: z.string().min(2).max(60),
          subtitle: z.string().max(120).optional(),
        }),
      )
      .optional(),
    dishes: z
      .array(
        z.object({
          name: z.string().min(2).max(80),
          description: z.string().min(3).max(240),
          price: z.number().min(0.25, 'El precio mínimo permitido es $0.25').max(500),
          categoryId: z.string().min(1),
          photo: z.string().optional(),
          featured: z.boolean().default(false),
          allergens: z.array(z.string()).default([]),
          tags: z.array(z.string()).default([]),
        }),
      )
      .optional(),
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
    customerName: z.string().min(2, 'Ingresa tu nombre completo').max(60),
    customerPhone: z.string().min(7, 'Ingresa un número de celular válido').max(30),
    paymentMethod: z.enum(['QR_CUENTA', 'CONTRA_ENTREGA_O_CAJA']).optional(),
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
  'actualizar_perfil_negocio',
  'actualizar_qr_pago',
  'extraer_carta_desde_fotos',
  'deshacer_ultimo_cambio',
  'restaurar_estado_inicial',
  'asignar_fotos_menu',
  'reemplazar_menu_completo',
]);

export function isAdminTool(toolName: string): boolean {
  return ADMIN_TOOLS.has(toolName as McpToolName);
}

function normalizeText(value: string): string {
  return normalizeWithShorthand(value);
}

const STOPWORDS = new Set([
  'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'de', 'del', 'al', 'a',
  'en', 'con', 'sin', 'por', 'para', 'y', 'o', 'que', 'cual', 'cuales', 'como',
  'dame', 'deme', 'muestrame', 'dime', 'todos', 'todas', 'platos', 'plato', 'menu',
  'carta', 'tienen', 'hay', 'esta', 'estan', 'hoy', 'quiero', 'ver', 'favor',
  'categoria', 'seccion', 'precio', 'cuesta', 'vale', 'sobre', 'acerca', 'mas',
  'dolares', 'dolar', 'poner', 'ponle', 'subele', 'bajale', 'cambia', 'actualiza',
]);

function extractKeywords(text: string): string[] {
  return normalizeText(text)
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w));
}

function singularize(word: string): string {
  return singularizeEs(word);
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

  // 2. Fuzzy + phonetic token overlap (handles "dezaynos", "vevidas", "almuerzo", etc.)
  const queryTokens = extractKeywords(query).map(singularize);
  if (queryTokens.length === 0) return undefined;

  let best: { cat: MenuCategory; score: number } | null = null;
  for (const cat of categories) {
    const nameWords = normalizeText(cat.name).split(/\s+/).map(singularize);
    const subWords = normalizeText(cat.subtitle || '').split(/\s+/).map(singularize);
    let score = 0;
    for (const qt of queryTokens) {
      if (nameWords.some((cw) => fuzzyTokenMatches(qt, cw))) {
        score += 3;
      } else if (subWords.some((sw) => fuzzyTokenMatches(qt, sw))) {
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
    const nameWords = normalizeText(dish.name).split(/\s+/).map(singularize);
    const targetWords = normalizeText(`${dish.name} ${dish.description} ${dish.tags.join(' ')}`)
      .split(/\s+/)
      .map(singularize);
    let score = 0;
    for (const tok of tokens) {
      if (nameWords.some((nw) => fuzzyTokenMatches(tok, nw))) {
        score += 3;
      } else if (targetWords.some((tw) => fuzzyTokenMatches(tok, tw))) {
        score += 1;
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

  const tokens = extractKeywords(query).map(singularize).filter((t) => !/^\d+$/.test(t));
  let best: { dish: Dish; score: number } | null = null;
  for (const dish of dishes) {
    const target = normalizeText(dish.name);
    const words = target.split(/\s+/).map(singularize).filter((w) => w.length >= 2);
    let score = 0;
    for (const tok of tokens) {
      if (words.some((w) => w === tok)) {
        score += 4;
      } else if (words.some((w) => fuzzyTokenMatches(tok, w))) {
        score += 2;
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

  const res = runValidatedMcpTool(tenant, restaurantId, role, toolName, rawInput, parsed.data);
  if (res.mutated) {
    persistTenantState(restaurantId);
  }
  return res;
}

function runValidatedMcpTool(
  tenant: TenantState,
  restaurantId: string,
  role: Role,
  toolName: McpToolName,
  rawInput: Record<string, unknown>,
  parsedData: unknown,
): { success: boolean; message: string; data?: unknown; mutated: boolean } {
  const parsed = { data: parsedData };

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
      const nextImage =
        data.imageUrl !== undefined
          ? data.imageUrl.trim() || undefined
          : tenant.promo.imageUrl;
      tenant.promo = {
        id: `promo-${Date.now()}`,
        restaurant_id: tenant.identity.restaurant_id,
        title: data.title,
        description: data.description,
        badge: data.badge,
        imageUrl: nextImage,
        active: data.active,
        updatedAt: new Date().toISOString(),
      };
      const msg = data.active
        ? `Promoción actualizada${nextImage ? ' con imagen' : ''}: "${data.title}".`
        : 'Promoción del día ocultada.';
      logTool(tenant, role, toolName, rawInput, true, msg);
      return { success: true, message: msg, data: tenant.promo, mutated: true };
    }

    case 'actualizar_perfil_negocio': {
      const data = parsed.data as z.infer<typeof McpSchemas.actualizar_perfil_negocio>;
      saveSnapshot(tenant, 'Actualizar perfil, misión, visión, valores u horarios', data.actor);
      const bp = tenant.identity.businessProfile;
      if (data.businessType !== undefined) bp.businessType = data.businessType;
      if (data.mission !== undefined) bp.mission = data.mission;
      if (data.vision !== undefined) bp.vision = data.vision;
      if (data.values !== undefined) bp.values = [...data.values];
      if (data.servicePromise !== undefined) bp.servicePromise = data.servicePromise;
      if (data.breakfastHours !== undefined) tenant.identity.hours.breakfast = data.breakfastHours;
      if (data.cafeteriaHours !== undefined) tenant.identity.hours.cafeteria = data.cafeteriaHours;
      if (data.kitchenHours !== undefined) tenant.identity.hours.kitchen = data.kitchenHours;
      const msg = 'Perfil del negocio, valores y horarios actualizados en tiempo real.';
      logTool(tenant, role, toolName, rawInput, true, msg);
      return { success: true, message: msg, data: tenant.identity, mutated: true };
    }

    case 'actualizar_qr_pago': {
      const data = parsed.data as z.infer<typeof McpSchemas.actualizar_qr_pago>;
      saveSnapshot(tenant, 'Actualizar cuenta QR de pagos', data.actor);
      const qr = tenant.identity.paymentQrConfig;
      if (data.enabled !== undefined) qr.enabled = data.enabled;
      if (data.bankName !== undefined) qr.bankName = data.bankName;
      if (data.accountType !== undefined) qr.accountType = data.accountType;
      if (data.accountNumber !== undefined) qr.accountNumber = data.accountNumber;
      if (data.accountHolder !== undefined) qr.accountHolder = data.accountHolder;
      if (data.identification !== undefined) qr.identification = data.identification;
      if (data.qrPayload !== undefined) qr.qrPayload = data.qrPayload;
      if (data.instructions !== undefined) qr.instructions = data.instructions;
      const msg = `Cuenta QR de pagos actualizada (${qr.bankName} · ${qr.accountNumber}).`;
      logTool(tenant, role, toolName, rawInput, true, msg);
      return { success: true, message: msg, data: qr, mutated: true };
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
      if (data.clearOrders) {
        tenant.orders = [];
        tenant.aiSuggestions = [];
      }
      const msg = 'Página y carta restauradas al diseño y menú original de CASONA LOJAN@.';
      logTool(tenant, role, toolName, rawInput, true, msg);
      return { success: true, message: msg, mutated: true };
    }

    case 'asignar_fotos_menu': {
      const data = parsed.data as z.infer<typeof McpSchemas.asignar_fotos_menu>;
      saveSnapshot(tenant, 'Asignar fotos a los platos del menú', data.actor);
      let updatedCount = 0;
      for (const dish of tenant.dishes) {
        if (data.onlyMissing && dish.photo) continue;
        const override = data.dishPhotos?.[dish.id];
        dish.photo = override || inferPhotoForDish(dish.name, dish.category_id, dish.tags);
        updatedCount++;
      }
      const msg = `Fotos actualizadas en ${updatedCount} plato${updatedCount === 1 ? '' : 's'} del menú (${tenant.dishes.length}/${tenant.dishes.length} platos con foto en vivo).`;
      logTool(tenant, role, toolName, rawInput, true, msg);
      return {
        success: true,
        message: msg,
        data: { updatedCount, totalDishes: tenant.dishes.length },
        mutated: updatedCount > 0,
      };
    }

    case 'reemplazar_menu_completo': {
      const data = parsed.data as z.infer<typeof McpSchemas.reemplazar_menu_completo>;
      saveSnapshot(tenant, `Cambio total del menú (${data.preset || 'Personalizado'})`, data.actor);
      const rid = tenant.identity.restaurant_id;

      const PRESET_MENUS: Record<
        string,
        {
          menuTitle: string;
          promoTitle: string;
          promoDescription: string;
          promoImageUrl?: string;
          categories: { id: string; name: string; subtitle: string }[];
          dishes: {
            categoryId: string;
            name: string;
            description: string;
            price: number;
            photo?: string;
            featured?: boolean;
            tags?: string[];
            allergens?: string[];
          }[];
        }
      > = {
        DOMINGO_LOJANO: {
          menuTitle: 'Menú Especial de Domingo',
          promoTitle: 'Domingo Tradicional en Familia',
          promoDescription: 'Seco de Chivo + Repe Lojano + Jarra de Horchata para compartir en el patio o a domicilio.',
          promoImageUrl: '/media/promo_combo_casona_1797034224390.jpg',
          categories: [
            { id: 'cat-dom-entradas', name: 'Sopas & Entradas de Domingo', subtitle: 'Calentitas desde temprano' },
            { id: 'cat-dom-fuertes', name: 'Platos Fuertes Tradicionales', subtitle: 'Recetas de la abuela en leña y cocción lenta' },
            { id: 'cat-dom-bebidas', name: 'Cafés, Horchatas & Jugos', subtitle: 'De fincas lojanas' },
            { id: 'cat-dom-postres', name: 'Dulces de Domingo', subtitle: 'Artesanales del día' },
          ],
          dishes: [
            { categoryId: 'cat-dom-entradas', name: 'Repe Lojano Dominical', description: 'Crema de guineo verde con quesillo fresco, culantro, aguacate y arroz.', price: 2.75, featured: true, tags: ['Domingo', 'Clásico'], allergens: ['Lácteos'], photo: '/media/dish_repe_sopa_1797034224076.jpg' },
            { categoryId: 'cat-dom-entradas', name: 'Caldo de Gallina Criolla', description: 'Caldo tradicional con presa de gallina criolla, papa, yuca y hierbita.', price: 4.50, tags: ['Domingo'], allergens: [], photo: '/media/dish_repe_sopa_1797034224076.jpg' },
            { categoryId: 'cat-dom-entradas', name: 'Tamal Lojano de Chancho', description: 'Maíz molido con relleno tradicional envuelto en hoja de achira.', price: 1.75, tags: ['Tradición'], allergens: [], photo: '/media/dish_tamal_humita_1797034223461.jpg' },
            { categoryId: 'cat-dom-fuertes', name: 'Seco de Chivo Lojano', description: 'Cocción lenta en chicha de jora y naranjilla con arroz amarillo, maduro y aguacate.', price: 8.90, featured: true, tags: ['Plato Estrella'], allergens: [], photo: '/media/dish_cecina_lojana_1797034224070.jpg' },
            { categoryId: 'cat-dom-fuertes', name: 'Cecina Lojana Completa', description: 'Lomo de cerdo fileteado a la brasa con mote pillo, yuca, curtido y ají de pepa.', price: 8.50, featured: true, tags: ['Insignia'], allergens: ['Huevo', 'Lácteos'], photo: '/media/dish_cecina_lojana_1797034224070.jpg' },
            { categoryId: 'cat-dom-fuertes', name: 'Fritada Lojana Familiar', description: 'Costilla dorada en paila con mote, tostado, maduro y ensalada criolla.', price: 9.25, tags: ['Para compartir'], allergens: [], photo: '/media/dish_cecina_lojana_1797034224070.jpg' },
            { categoryId: 'cat-dom-bebidas', name: 'Jarra de Horchata Lojana', description: 'Infusión fresca de 14 hierbas medicinales con linaza y limón (1 litro).', price: 3.50, tags: ['Para compartir'], allergens: [], photo: '/media/dish_cafe_especialidad_1797034225309.jpg' },
            { categoryId: 'cat-dom-bebidas', name: 'Café Pasado de Altura', description: 'Café de especialidad cultivado en Vilcabamba y Quilanga.', price: 1.75, tags: ['Ruta del Café'], allergens: [], photo: '/media/dish_cafe_especialidad_1797034225309.jpg' },
            { categoryId: 'cat-dom-postres', name: 'Higos con Queso', description: 'Higos confitados en miel de panela acompañados de quesillo tierno.', price: 3.25, tags: ['Postre típico'], allergens: ['Lácteos'], photo: '/media/dish_cafe_especialidad_1797034225309.jpg' },
          ],
        },
        EJECUTIVO: {
          menuTitle: 'Menú Ejecutivo del Día',
          promoTitle: 'Almuerzo Completo $4.75',
          promoDescription: 'Incluye sopa del día, plato fuerte a elección, jugo natural y mini café pasado.',
          promoImageUrl: '/media/promo_combo_casona_1797034224390.jpg',
          categories: [
            { id: 'cat-ej-almuerzos', name: 'Almuerzos Ejecutivos', subtitle: 'Servicio ágil de 12h00 a 15h30' },
            { id: 'cat-ej-saludable', name: 'Bowls & Ensaladas', subtitle: 'Opciones ligeras del día' },
            { id: 'cat-ej-bebidas', name: 'Café & Refrescos', subtitle: 'Para acompañar tu jornada' },
          ],
          dishes: [
            { categoryId: 'cat-ej-almuerzos', name: 'Menú Ejecutivo Tradicional', description: 'Arveja con guineo + Lomo de cerdo asado, arroz, menestra de frejol y jugo.', price: 4.75, featured: true, tags: ['Almuerzo completo'], allergens: [], photo: '/media/dish_cecina_lojana_1797034224070.jpg' },
            { categoryId: 'cat-ej-almuerzos', name: 'Menú Ejecutivo Pollo a la Plancha', description: 'Crema de zapallo + Pechuga a las finas hierbas, puré rústico y ensalada.', price: 4.75, featured: true, tags: ['Ligero'], allergens: ['Lácteos'], photo: '/media/dish_repe_sopa_1797034224076.jpg' },
            { categoryId: 'cat-ej-saludable', name: 'Ensalada Andina con Quinua y Pollo', description: 'Mix de lechugas, quinua, pollo grillado, aguacate, queso fresco y vinagreta.', price: 5.50, featured: true, tags: ['Saludable'], allergens: ['Lácteos'], photo: '/media/dish_repe_sopa_1797034224076.jpg' },
            { categoryId: 'cat-ej-bebidas', name: 'Americano / Café de Origen', description: 'Extracción limpia para continuar la tarde.', price: 1.80, tags: ['Café'], allergens: [], photo: '/media/dish_cafe_especialidad_1797034225309.jpg' },
            { categoryId: 'cat-ej-bebidas', name: 'Limonada con Hierbaluisa', description: 'Recién preparada con hierbas del huerto.', price: 1.75, tags: ['Refrescante'], allergens: [], photo: '/media/dish_cafe_especialidad_1797034225309.jpg' },
          ],
        },
        TARDE_CAFE: {
          menuTitle: 'Menú Tarde de Café & Repostería',
          promoTitle: 'Tarde Cafetera 2×1 en Filtrados',
          promoDescription: 'De 15h00 a 18h30 disfruta métodos filtrados V60 y Chemex acompañados de pastelería artesanal.',
          promoImageUrl: '/media/promo_combo_casona_1797034224390.jpg',
          categories: [
            { id: 'cat-tc-metodos', name: 'Métodos & Espresso de Especialidad', subtitle: 'Cosecha lojana de altura' },
            { id: 'cat-tc-salado', name: 'Bocados Salados de la Tarde', subtitle: 'Calientes recién salidos del horno' },
            { id: 'cat-tc-dulce', name: 'Repostería & Postres', subtitle: 'Maridaje perfecto con tu café' },
          ],
          dishes: [
            { categoryId: 'cat-tc-metodos', name: 'V60 Origen Quilanga', description: 'Notas florales, panela y frutos rojos. Extracción manual en mesa.', price: 3.50, featured: true, tags: ['Especialidad'], allergens: [], photo: '/media/dish_cafe_especialidad_1797034225309.jpg' },
            { categoryId: 'cat-tc-metodos', name: 'Latte Vainilla Artesanal', description: 'Doble shot de espresso lojano con leche texturizada.', price: 3.00, tags: ['Caliente'], allergens: ['Lácteos'], photo: '/media/dish_cafe_especialidad_1797034225309.jpg' },
            { categoryId: 'cat-tc-salado', name: 'Empapizza Full Queso y Albahaca', description: 'Empanada gigante crujiente rellena de quesillo lojano.', price: 2.25, featured: true, tags: ['Favorito'], allergens: ['Gluten', 'Lácteos'], photo: '/media/dish_tamal_humita_1797034223461.jpg' },
            { categoryId: 'cat-tc-dulce', name: 'Tiramisú de Café Lojano', description: 'Bizcotela bañada en espresso de la casa y crema mascarpone.', price: 3.75, featured: true, tags: ['Postre'], allergens: ['Gluten', 'Lácteos', 'Huevo'], photo: '/media/dish_cafe_especialidad_1797034225309.jpg' },
            { categoryId: 'cat-tc-dulce', name: 'Cheesecake de Maracuyá', description: 'Base de galleta artesanal con coulis de maracuyá fresco.', price: 3.50, tags: ['Fresco'], allergens: ['Gluten', 'Lácteos'], photo: '/media/dish_cafe_especialidad_1797034225309.jpg' },
          ],
        },
      };

      const selectedPreset =
        PRESET_MENUS[data.preset === 'FERIADO' ? 'DOMINGO_LOJANO' : data.preset || 'DOMINGO_LOJANO'];

      const cats = data.categories?.length ? data.categories : selectedPreset.categories;
      const dishList = data.dishes?.length ? data.dishes : selectedPreset.dishes;
      const withPhotos = data.includePhotos !== false;

      tenant.categories = cats.map((c, idx) => ({
        id: c.id,
        restaurant_id: rid,
        name: c.name,
        subtitle: c.subtitle,
        order: idx + 1,
      }));

      tenant.dishes = dishList.map((d, idx) => {
        const explicitPhoto = (d as { photo?: string }).photo;
        const photo = explicitPhoto || (withPhotos ? inferPhotoForDish(d.name, d.categoryId, d.tags || []) : undefined);
        return {
          id: `dish-day-${Date.now()}-${idx}`,
          restaurant_id: rid,
          category_id: d.categoryId,
          name: d.name,
          description: d.description,
          price: Number(d.price.toFixed(2)),
          available: true,
          featured: Boolean(d.featured),
          allergens: d.allergens || [],
          tags: d.tags || ['Menú del día'],
          photo,
        };
      });

      tenant.identity.siteConfig.menuTitle = data.menuTitle || selectedPreset.menuTitle;
      tenant.promo = {
        id: `promo-${Date.now()}`,
        restaurant_id: rid,
        title: data.promoTitle || selectedPreset.promoTitle,
        description: data.promoDescription || selectedPreset.promoDescription,
        badge: 'Carta Renovada Hoy',
        imageUrl: data.promoImageUrl ?? selectedPreset.promoImageUrl ?? tenant.promo.imageUrl,
        active: true,
        updatedAt: new Date().toISOString(),
      };

      const photosCount = tenant.dishes.filter((d) => Boolean(d.photo)).length;
      const msg = `Todo el menú del cliente fue reemplazado (${tenant.categories.length} categorías, ${tenant.dishes.length} platos nuevos, ${photosCount}/${tenant.dishes.length} con foto bajo "${tenant.identity.siteConfig.menuTitle}").`;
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
      if (/[<>]/.test(data.customerName)) {
        return {
          success: false,
          message: 'El nombre contiene caracteres no permitidos.',
          mutated: false,
        };
      }
      const cleanName = data.customerName.trim();
      if (cleanName.length < 2 || !/[a-záéíóúñ]/i.test(cleanName)) {
        return {
          success: false,
          message: 'Ingresa un nombre válido del cliente (mínimo 2 letras).',
          mutated: false,
        };
      }

      const phoneDigits = data.customerPhone.replace(/\D/g, '');
      const isDummyPhone =
        phoneDigits.length < 7 ||
        phoneDigits.length > 15 ||
        /^(\d)\1+$/.test(phoneDigits) ||
        phoneDigits === '1234567' ||
        phoneDigits === '0123456' ||
        phoneDigits === '7654321' ||
        phoneDigits === '12345678';
      if (isDummyPhone) {
        return {
          success: false,
          message: 'El número de celular es obligatorio y debe ser un teléfono real válido.',
          mutated: false,
        };
      }

      const cleanAddress = data.deliveryAddress?.replace(/[<>]/g, '').trim();
      const cleanReference = data.deliveryReference?.replace(/[<>]/g, '').trim();
      if (data.deliveryMode === 'DOMICILIO' && (!cleanAddress || cleanAddress.length < 5)) {
        return {
          success: false,
          message: 'Por favor ingresa una dirección válida en Loja para el envío a domicilio.',
          mutated: false,
        };
      }
      if (data.deliveryMode === 'MESA' && !data.tableNumber?.trim()) {
        return {
          success: false,
          message: 'Por favor indica el número de mesa para atenderte en el local.',
          mutated: false,
        };
      }

      const totalUnits = data.items.reduce((s, i) => s + i.quantity, 0);
      if (totalUnits > 50) {
        return {
          success: false,
          message: 'Para pedidos mayores a 50 unidades contáctanos directamente por teléfono para confirmar stock.',
          mutated: false,
        };
      }

      // Duplicate-order idempotency guard (prevents accidental double-click / double ticket within 8s)
      const sig = [...data.items]
        .map((i) => `${i.dishId}:${i.quantity}`)
        .sort()
        .join('|');
      const nowMs = Date.now();
      const recentDuplicate = tenant.orders.find((o) => {
        if (o.status === 'CANCELADO') return false;
        const ageMs = nowMs - new Date(o.createdAt).getTime();
        if (ageMs < 0 || ageMs > 8000) return false;
        const oDigits = o.customerPhone.replace(/\D/g, '');
        const oSig = [...o.items]
          .map((i) => `${i.dishId}:${i.quantity}`)
          .sort()
          .join('|');
        return oDigits === phoneDigits && o.deliveryMode === data.deliveryMode && oSig === sig;
      });
      if (recentDuplicate) {
        return {
          success: false,
          message: `Tu pedido ${recentDuplicate.id} ya fue registrado hace unos segundos. Evitamos duplicarlo en cocina.`,
          mutated: false,
        };
      }

      const resolvedItems: Order['items'] = [];
      let totalCents = 0;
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
        const unitCents = Math.round(dish.price * 100);
        totalCents += unitCents * item.quantity;
        resolvedItems.push({
          dishId: dish.id,
          name: dish.name,
          price: Number((unitCents / 100).toFixed(2)),
          quantity: item.quantity,
          notes: item.notes?.replace(/[<>]/g, '').trim(),
        });
      }

      const total = Number((totalCents / 100).toFixed(2));
      if (total <= 0 || total > 1500) {
        return {
          success: false,
          message: 'El monto del pedido excede el límite automático de seguridad ($1,500). Confírmalo directo en caja.',
          mutated: false,
        };
      }

      const existingIds = new Set(tenant.orders.map((o) => o.id));
      let generatedId = `PED-${String(tenant.orders.length + 1001)}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
      while (existingIds.has(generatedId)) {
        generatedId = `PED-${Date.now().toString().slice(-4)}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      }
      const order: Order = {
        id: generatedId,
        restaurant_id: tenant.identity.restaurant_id,
        deliveryMode: data.deliveryMode,
        tableNumber: data.deliveryMode === 'MESA' ? data.tableNumber : undefined,
        deliveryAddress: data.deliveryMode === 'DOMICILIO' ? cleanAddress : undefined,
        deliveryReference:
          data.deliveryMode === 'DOMICILIO' && cleanReference ? cleanReference : undefined,
        customerName: cleanName,
        customerPhone: data.customerPhone.trim(),
        paymentMethod: data.paymentMethod || 'CONTRA_ENTREGA_O_CAJA',
        channel: data.channel,
        items: resolvedItems,
        total,
        status: 'RECIBIDO',
        createdAt: new Date().toISOString(),
      };
      tenant.orders.unshift(order);

      // Proactive AI monitoring: alert owner if high demand on any item
      for (const ordered of resolvedItems) {
        const totalOrderedUnits = tenant.orders
          .filter((o) => o.status !== 'FINALIZADO' && o.status !== 'CANCELADO')
          .flatMap((o) => o.items)
          .filter((i) => i.dishId === ordered.dishId)
          .reduce((sum, i) => sum + i.quantity, 0);
        if (totalOrderedUnits >= 2) {
          const alreadySuggested = tenant.aiSuggestions.some(
            (s) => !s.resolved && s.toolInput?.dishId === ordered.dishId,
          );
          if (!alreadySuggested) {
            tenant.aiSuggestions.unshift({
              id: `ai-sug-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              severity: 'URGENTE',
              title: `Alta demanda en "${ordered.name}" (${totalOrderedUnits} uds en cola)`,
              message: `Se están pidiendo varias unidades de "${ordered.name}". Si ya se está agotando en cocina, ocúltalo para evitar sobreventa.`,
              actionLabel: `Ocultar "${ordered.name}"`,
              toolName: 'pausar_o_activar_plato',
              toolInput: { dishId: ordered.dishId, available: false, actor: 'Alerta IA Automática' },
              resolved: false,
              createdAt: new Date().toISOString(),
            });
          }
        }
      }

      const targetText =
        order.deliveryMode === 'DOMICILIO'
          ? `envío a domicilio (${order.deliveryAddress})`
          : `${order.tableNumber}`;
      const msg = `Pedido ${order.id} aceptado (${targetText}) por $${order.total.toFixed(2)}.`;
      logTool(tenant, role, toolName, rawInput, true, msg);
      return {
        success: true,
        message: msg,
        data: order,
        mutated: true,
        ...(tenant.identity.paymentQrConfig.enabled
          ? {
              paymentQr: {
                orderId: order.id,
                amount: order.total,
                config: tenant.identity.paymentQrConfig,
              },
            }
          : {}),
      } as { success: boolean; message: string; data?: unknown; mutated: boolean; paymentQr?: unknown };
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
      if (fb.type === 'QUEJA' || fb.rating <= 2) {
        tenant.aiSuggestions.unshift({
          id: `ai-sug-fb-${Date.now()}`,
          severity: 'URGENTE',
          title: `Alerta de satisfacción: ${fb.type} de ${fb.customerName}`,
          message: `Área "${fb.serviceArea}" (${fb.rating}/5): "${fb.comment}". Te sugiero revisarlo cuanto antes o contactar al cliente.`,
          resolved: false,
          createdAt: new Date().toISOString(),
        });
      }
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

function executeSingleAdminClause(
  restaurantId: string,
  clause: string,
  attachmentUrl?: string,
  attachmentType?: 'image' | 'video',
): { reply: string; mutated: boolean } {
  const tenant = getTenant(restaurantId);
  const norm = normalizeText(clause);

  // Business identity introspection for Owner Brain
  if (
    hasFuzzyTerm(norm, ['mision', 'vision']) ||
    norm.includes('valores del negocio') ||
    norm.includes('valores de la empresa')
  ) {
    const bp = tenant.identity.businessProfile;
    return {
      reply: `Identidad de ${tenant.identity.siteConfig.heroTitle}:\n• Negocio: ${bp.businessType}\n• Misión: ${bp.mission}\n• Visión: ${bp.vision}\n• Valores: ${bp.values.join(' · ')}`,
      mutated: false,
    };
  }

  // A. Introspection queries (AI knows 100% of live page state, even with typos/slang)
  if (
    (norm.includes('agotad') && (norm.includes('que') || norm.includes('cual') || norm === 'agotados' || norm.includes('lista'))) ||
    norm === 'agotado'
  ) {
    const paused = tenant.dishes.filter((d) => !d.available);
    return {
      reply:
        paused.length > 0
          ? `Platos agotados actualmente (${paused.length}): ${paused.map((d) => d.name).join(', ')}.`
          : 'Todos los platos de la carta están activos y disponibles.',
      mutated: false,
    };
  }

  if (
    norm.includes('cuantos platos') ||
    norm.includes('resumen del menu') ||
    norm.includes('resumen actual') ||
    hasFuzzyTerm(norm, ['resumen menu', 'resumen carta', 'estado carta'])
  ) {
    const active = tenant.dishes.filter((d) => d.available).length;
    return {
      reply: `Resumen en vivo: ${tenant.categories.length} categorías, ${tenant.dishes.length} platos (${active} disponibles), ${tenant.orders.length} pedidos y ${tenant.feedbacks.length} calificaciones/quejas.`,
      mutated: false,
    };
  }

  if (norm.includes('que colores') || norm.includes('paleta actual') || norm.includes('que color tiene')) {
    const p = tenant.identity.palette;
    return {
      reply: `Colores activos: Cabecera/Texto ${p.espresso}, Botones ${p.colonialGreen}, Promos ${p.terracotta}, Fondo ${p.cream}, Dorado ${p.toastedGold}.`,
      mutated: false,
    };
  }

  if (norm.includes('pedidos pendientes') || norm.includes('cuantos pedidos') || norm.includes('cola de pedidos')) {
    const pending = tenant.orders.filter((o) => o.status !== 'FINALIZADO' && o.status !== 'CANCELADO');
    return {
      reply:
        pending.length > 0
          ? `Tienes ${pending.length} pedidos en cola: ${pending.map((o) => `${o.id} (${o.deliveryMode}, $${o.total.toFixed(2)})`).join('; ')}.`
          : 'No hay pedidos pendientes en la cola en este momento.',
      mutated: false,
    };
  }

  if (norm.includes('quejas sin revisar') || hasFuzzyTerm(norm, ['calificaciones', 'quejas'])) {
    const open = tenant.feedbacks.filter((f) => f.type === 'QUEJA' && f.status === 'NUEVO');
    if (!norm.includes('marca')) {
      return {
        reply: `Total reseñas: ${tenant.feedbacks.length}. Quejas sin revisar: ${open.length}.`,
        mutated: false,
      };
    }
  }

  // B. Rollback, Restore, Add Photos to All Menu Dishes & Full Day Menu Replacement ("Otro día")
  const mentionsEveryDishPhoto =
    hasFuzzyTerm(norm, ['foto', 'fotos', 'imagen', 'imagenes']) &&
    (hasFuzzyTerm(norm, ['cada', 'todos', 'todas', 'menu', 'carta', 'platos']) ||
      norm.includes('cada uno de los platos') ||
      norm.includes('cada plato'));

  if (
    mentionsEveryDishPhoto &&
    !hasFuzzyTerm(norm, ['promo', 'promocion', 'oferta', 'portada', 'fondo', 'extrae', 'extraer', 'importa']) &&
    !hasFuzzyTerm(norm, ['otro', 'ejecutivo', 'domingo', 'tarde', 'feriado', 'reemplaza', 'renueva']) &&
    !norm.includes('todo el menu') &&
    !norm.includes('toda la carta')
  ) {
    const res = executeMcpTool(restaurantId, 'ADMIN', 'asignar_fotos_menu', {
      onlyMissing: false,
      actor: 'Canal IA Dueño',
    });
    return { reply: res.message, mutated: res.mutated };
  }

  if (
    norm.includes('otro dia') ||
    (hasFuzzyTerm(norm, ['otro']) && hasFuzzyTerm(norm, ['dia'])) ||
    norm.includes('cambia todo el menu') ||
    norm.includes('cambia toda la carta') ||
    norm.includes('reemplaza todo el menu') ||
    norm.includes('renueva todo el menu') ||
    norm.includes('renueva toda la carta') ||
    norm.includes('nuevo menu del dia') ||
    (hasFuzzyTerm(norm, ['cambia', 'renueva', 'reemplaza']) &&
      hasFuzzyTerm(norm, ['todo', 'toda', 'completo']) &&
      hasFuzzyTerm(norm, ['menu', 'carta']))
  ) {
    const preset =
      hasFuzzyTerm(norm, ['ejecutivo', 'almuerzo'])
        ? 'EJECUTIVO'
        : hasFuzzyTerm(norm, ['tarde', 'cafe', 'reposteria'])
          ? 'TARDE_CAFE'
          : hasFuzzyTerm(norm, ['feriado'])
            ? 'FERIADO'
            : 'DOMINGO_LOJANO';
    const res = executeMcpTool(restaurantId, 'ADMIN', 'reemplazar_menu_completo', {
      preset,
      includePhotos: true,
      promoImageUrl: attachmentUrl,
      actor: 'Canal IA Dueño',
    });
    return { reply: res.message, mutated: res.mutated };
  }

  if (
    norm.includes('restaura estado inicial') ||
    norm.includes('restaurar carta inicial') ||
    (hasFuzzyTerm(norm, ['restaura', 'reinicia', 'resetear']) && hasFuzzyTerm(norm, ['inicial', 'original', 'fabrica']))
  ) {
    const res = executeMcpTool(restaurantId, 'ADMIN', 'restaurar_estado_inicial', {
      actor: 'Canal IA Dueño',
    });
    return { reply: res.message, mutated: res.mutated };
  }

  if (hasFuzzyTerm(norm, ['deshacer', 'revertir', 'deshaz', 'rebertir']) || norm.includes('vuelve atras')) {
    const stepsMatch = clause.match(/(\d+)/);
    const steps = stepsMatch ? Math.min(10, Math.max(1, parseInt(stepsMatch[1], 10))) : 1;
    const res = executeMcpTool(restaurantId, 'ADMIN', 'deshacer_ultimo_cambio', {
      steps,
      actor: 'Canal IA Dueño',
    });
    return { reply: res.message, mutated: res.mutated };
  }

  // C. Extraer carta desde fotos
  if (hasFuzzyTerm(norm, ['extrae', 'extraer', 'importa', 'carta fisica'])) {
    const res = executeMcpTool(restaurantId, 'ADMIN', 'extraer_carta_desde_fotos', {
      sourcePhoto: attachmentUrl,
      actor: 'Canal IA Dueño',
    });
    return { reply: res.message, mutated: res.mutated };
  }

  // D. Order / Feedback quick actions via chat
  if (
    hasFuzzyTerm(norm, ['marca', 'pon', 'cambia', 'pasa']) &&
    hasFuzzyTerm(norm, ['pedido', 'orden']) &&
    hasFuzzyTerm(norm, ['listo', 'finalizado', 'entregado', 'preparacion', 'anulado', 'cancelado'])
  ) {
    const latest =
      tenant.orders.find((o) => o.status !== 'FINALIZADO' && o.status !== 'CANCELADO') ||
      tenant.orders[0];
    if (!latest) return { reply: 'No hay pedidos registrados.', mutated: false };
    if (latest.status === 'FINALIZADO' || latest.status === 'CANCELADO') {
      return {
        reply: `El pedido ${latest.id} ya estaba cerrado como ${latest.status}.`,
        mutated: false,
      };
    }
    if (hasFuzzyTerm(norm, ['anulado', 'cancelado', 'cancela', 'anula'])) {
      latest.status = 'CANCELADO';
    } else if (hasFuzzyTerm(norm, ['finalizado', 'entregado'])) {
      latest.status = 'FINALIZADO';
      latest.finalizedAt = new Date().toISOString();
    } else {
      latest.status = hasFuzzyTerm(norm, ['listo']) ? 'LISTO' : 'EN_PREPARACION';
    }
    persistTenantState(restaurantId);
    return { reply: `Pedido ${latest.id} actualizado a ${latest.status}.`, mutated: true };
  }

  if (hasFuzzyTerm(norm, ['marca', 'pon']) && hasFuzzyTerm(norm, ['quejas', 'resenas']) && hasFuzzyTerm(norm, ['revisado', 'revisadas'])) {
    tenant.feedbacks.forEach((f) => (f.status = 'REVISADO'));
    persistTenantState(restaurantId);
    return { reply: 'Todas las calificaciones y quejas marcadas como revisadas.', mutated: true };
  }

  // E. Cambiar colores o temas (BEFORE background media so "color fondo" is not mistaken for background image)
  if (norm.includes('tema nocturno') || norm.includes('tema oscuro') || norm.includes('modo oscuro')) {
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
  if (hasFuzzyTerm(norm, ['color', 'paleta', 'tema'])) {
    const hexMatch = clause.match(/#[0-9A-Fa-f]{6}/);
    let colorHex = hexMatch?.[0];
    if (!colorHex) {
      for (const [name, hex] of Object.entries(COLOR_MAP)) {
        if (norm.includes(name) || hasFuzzyTerm(norm, [name])) {
          colorHex = hex;
          break;
        }
      }
    }
    if (!colorHex) {
      return { reply: 'Indica un color (ej. verde, vino, azul, #6B1D2F).', mutated: false };
    }
    const input: Record<string, unknown> = { actor: 'Canal IA Dueño' };
    if (hasFuzzyTerm(norm, ['fondo', 'crema'])) input.cream = colorHex;
    else if (hasFuzzyTerm(norm, ['dorado'])) input.toastedGold = colorHex;
    else if (hasFuzzyTerm(norm, ['promo', 'terracota', 'secundario'])) input.terracotta = colorHex;
    else if (hasFuzzyTerm(norm, ['texto', 'titulo', 'cabecera'])) input.espresso = colorHex;
    else input.colonialGreen = colorHex;
    const res = executeMcpTool(restaurantId, 'ADMIN', 'actualizar_color_pagina', input);
    return { reply: res.message, mutated: res.mutated };
  }

  // F. Cambiar fondo (imagen o video)
  if (hasFuzzyTerm(norm, ['fondo', 'background', 'portada']) && !norm.includes('quita el plato')) {
    if (norm.includes('quita el fondo') || norm.includes('sin fondo de pagina')) {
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
      (hasFuzzyTerm(norm, ['patio'])
        ? '/media/AmbienteCentral3.png'
        : hasFuzzyTerm(norm, ['fachada', 'entrada'])
          ? '/media/Entrada%20al%20negocio.png'
          : hasFuzzyTerm(norm, ['salon', 'guitarra'])
            ? '/media/Ambiente5.png'
            : hasFuzzyTerm(norm, ['galeria', 'arte'])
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

  // G. Cambiar textos y horarios de la página (use exact stem for "boton" so "bolon" never collides)
  const hasExplicitTextField =
    hasFuzzyTerm(norm, ['titulo', 'eslogan', 'slogan', 'direccion', 'horario', 'esencia']) ||
    /\bboton\b/.test(norm);
  if (
    hasExplicitTextField &&
    !hasFuzzyTerm(norm, ['agoto', 'acabo', 'pausa', 'activa', 'habilita'])
  ) {
    const valueMatch =
      clause.match(/:\s*(.+)$/) ||
      clause.match(/\ba\s+(.+)$/i) ||
      clause.match(/(?:eslogan|slogan|titulo|direccion|horario|esencia|boton)\s+["']?(.+?)["']?$/i);
    const newText = valueMatch?.[1]?.replace(/^["']+|["']+$/g, '').trim();
    if (!newText) {
      return { reply: 'Indica el nuevo texto después de ":" o "a".', mutated: false };
    }
    const input: Record<string, unknown> = { actor: 'Canal IA Dueño' };
    if (norm.includes('destacad')) input.featuredTitle = newText;
    else if (norm.includes('menu') && hasFuzzyTerm(norm, ['titulo'])) input.menuTitle = newText;
    else if (hasFuzzyTerm(norm, ['titulo', 'nombre'])) input.heroTitle = newText;
    else if (hasFuzzyTerm(norm, ['eslogan', 'slogan'])) input.tagline = newText;
    else if (hasFuzzyTerm(norm, ['direccion'])) input.address = newText;
    else if (hasFuzzyTerm(norm, ['esencia'])) input.essence = newText;
    else if (/\bboton\b/.test(norm)) input.orderButtonLabel = newText;
    else if (hasFuzzyTerm(norm, ['desayuno'])) input.breakfastHours = newText;
    else if (hasFuzzyTerm(norm, ['cafeteria'])) input.cafeteriaHours = newText;
    else input.tagline = newText;

    const res = executeMcpTool(restaurantId, 'ADMIN', 'actualizar_texto_pagina', input);
    return { reply: res.message, mutated: res.mutated };
  }

  // H. Bulk category ops & Category CRUD (also catches "% descuento/sube/baja" on category without saying "categoria")
  const hasCategoryWord = hasFuzzyTerm(norm, ['categoria', 'seccion']);
  const isDishCommand =
    /\bplato\b/.test(norm) ||
    hasFuzzyTerm(norm, ['mueve']) ||
    (hasFuzzyTerm(norm, ['agrega', 'anade']) && !hasCategoryWord);

  const pctBulkMatch = clause.match(/(-?\d+(?:[.,]\d+)?)\s*%/);
  const matchedCatForBulk = findCategoryByQuery(tenant.categories, clause);
  const queryKeywordsForBulk = extractKeywords(clause).map(singularize);
  const catNameTokens = matchedCatForBulk
    ? normalizeText(matchedCatForBulk.name).split(/\s+/).map(singularize).filter((w) => w.length >= 3)
    : [];
  const directlyTargetsCategoryName =
    matchedCatForBulk !== undefined &&
    queryKeywordsForBulk.some((qt) => catNameTokens.some((cw) => fuzzyTokenMatches(qt, cw))) &&
    queryKeywordsForBulk.length <= 3;

  if (
    pctBulkMatch &&
    matchedCatForBulk &&
    hasFuzzyTerm(norm, ['descuento', 'sube', 'baja', 'ajusta', 'rebaja', 'aumenta', 'subele', 'bajale']) &&
    (hasCategoryWord || directlyTargetsCategoryName || !findDishByFuzzyName(tenant.dishes, clause))
  ) {
    let delta = parseFloat(pctBulkMatch[1].replace(',', '.'));
    if (hasFuzzyTerm(norm, ['descuento', 'baja', 'rebaja', 'bajale'])) delta = -Math.abs(delta);
    const res = executeMcpTool(restaurantId, 'ADMIN', 'operacion_masiva_categoria', {
      categoryId: matchedCatForBulk.id,
      action: 'AJUSTAR_PRECIO_PORCENTAJE',
      percentDelta: delta,
      actor: 'Canal IA Dueño',
    });
    return { reply: res.message, mutated: res.mutated };
  }

  if (
    matchedCatForBulk &&
    !isDishCommand &&
    ((hasFuzzyTerm(norm, ['pausa', 'agota', 'desactiva', 'oculta']) &&
      hasFuzzyTerm(norm, ['toda', 'todos', 'todo', 'categoria', 'seccion'])) ||
      (hasFuzzyTerm(norm, ['activa', 'habilita', 'abre']) &&
        hasFuzzyTerm(norm, ['toda', 'todos', 'todo', 'categoria', 'seccion'])))
  ) {
    const isActivating = hasFuzzyTerm(norm, ['activa', 'habilita', 'abre']);
    const res = executeMcpTool(restaurantId, 'ADMIN', 'operacion_masiva_categoria', {
      categoryId: matchedCatForBulk.id,
      action: isActivating ? 'ACTIVAR' : 'PAUSAR',
      actor: 'Canal IA Dueño',
    });
    return { reply: res.message, mutated: res.mutated };
  }

  if (hasCategoryWord && !isDishCommand) {
    if (hasFuzzyTerm(norm, ['pausa', 'agota'])) {
      const cat = findCategoryByQuery(tenant.categories, clause);
      if (!cat) return { reply: 'No encontré esa categoría.', mutated: false };
      const res = executeMcpTool(restaurantId, 'ADMIN', 'operacion_masiva_categoria', {
        categoryId: cat.id,
        action: 'PAUSAR',
        actor: 'Canal IA Dueño',
      });
      return { reply: res.message, mutated: res.mutated };
    }
    if (hasFuzzyTerm(norm, ['activa', 'habilita'])) {
      const cat = findCategoryByQuery(tenant.categories, clause);
      if (!cat) return { reply: 'No encontré esa categoría.', mutated: false };
      const res = executeMcpTool(restaurantId, 'ADMIN', 'operacion_masiva_categoria', {
        categoryId: cat.id,
        action: 'ACTIVAR',
        actor: 'Canal IA Dueño',
      });
      return { reply: res.message, mutated: res.mutated };
    }
    if (hasFuzzyTerm(norm, ['elimina', 'borra'])) {
      const cat = findCategoryByQuery(tenant.categories, clause);
      if (!cat) return { reply: 'No encontré esa categoría para eliminar.', mutated: false };
      const res = executeMcpTool(restaurantId, 'ADMIN', 'eliminar_categoria', {
        categoryId: cat.id,
        actor: 'Canal IA Dueño',
      });
      return { reply: res.message, mutated: res.mutated };
    }
    if (hasFuzzyTerm(norm, ['renombra', 'cambia', 'modifica'])) {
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
      .replace(/^(agrega|crea|nueva|anade|añade|pon)\s*(una\s+)?(?:categor[ií]a|kategor[ií]a|secci[oó]n)\s*[:\-]?\s*/i, '')
      .trim();
    if (catName.length >= 2) {
      const res = executeMcpTool(restaurantId, 'ADMIN', 'agregar_categoria', {
        name: catName,
        actor: 'Canal IA Dueño',
      });
      return { reply: res.message, mutated: res.mutated };
    }
  }

  // I. Promoción del día (con soporte completo para imagen adjunta o URL)
  if (
    (hasFuzzyTerm(norm, ['desactiva', 'oculta', 'quita']) && hasFuzzyTerm(norm, ['promo', 'promocion', 'oferta']) && !norm.includes('foto') && !norm.includes('imagen'))
  ) {
    const res = executeMcpTool(restaurantId, 'ADMIN', 'actualizar_promocion_dia', {
      title: tenant.promo.title,
      description: tenant.promo.description,
      badge: tenant.promo.badge,
      active: false,
      actor: 'Canal IA Dueño',
    });
    return { reply: res.message, mutated: res.mutated };
  }
  if (hasFuzzyTerm(norm, ['promo', 'promocion', 'oferta'])) {
    if (norm.includes('quita la foto') || norm.includes('sin imagen') || norm.includes('sin foto')) {
      const res = executeMcpTool(restaurantId, 'ADMIN', 'actualizar_promocion_dia', {
        title: tenant.promo.title,
        description: tenant.promo.description,
        badge: tenant.promo.badge,
        imageUrl: '',
        active: true,
        actor: 'Canal IA Dueño',
      });
      return { reply: res.message, mutated: res.mutated };
    }
    const inlineUrlMatch = clause.match(/https?:\/\/\S+|\/media\/\S+/i);
    const resolvedPromoImage =
      attachmentUrl ||
      inlineUrlMatch?.[0] ||
      (hasFuzzyTerm(norm, ['foto', 'imagen']) ? '/media/promo_combo_casona_1797034224390.jpg' : undefined);

    const clean = clause
      .replace(/https?:\/\/\S+|\/media\/\S+/gi, '')
      .replace(/^(?:agrega|pon|crea|actualiza|cambia|publica|nueva|mete)?\s*(?:la\s+|una\s+|un\s+)?(?:promo(?:cion|ción|sion)?(?:\s+del\s+d[ií]a)?|oferta)\s*(?:con\s+(?:imagen|foto|banner)(?:\s+adjunta)?)?\s*[:\-]?\s*/i, '')
      .replace(/^\s*(?:con\s+(?:imagen|foto)\s*[:\-]?\s*)/i, '')
      .trim();
    const [titlePart, descPart] = clean.split('|').map((s) => s.trim());
    const res = executeMcpTool(restaurantId, 'ADMIN', 'actualizar_promocion_dia', {
      title: (titlePart || tenant.promo.title || 'Promoción especial de hoy').slice(0, 85),
      description: descPart || (titlePart ? 'Promoción especial disponible hoy en el local y a domicilio.' : tenant.promo.description),
      badge: 'Hoy en la Casona',
      imageUrl: resolvedPromoImage,
      active: true,
      actor: 'Canal IA Dueño',
    });
    return { reply: res.message, mutated: res.mutated };
  }

  // J. Featured dish toggle
  if (hasFuzzyTerm(norm, ['destaca', 'destacado', 'destacados']) && !hasFuzzyTerm(norm, ['agrega', 'nuevo'])) {
    const dish = findDishByFuzzyName(
      tenant.dishes,
      clause.replace(/(destaca|destaka|quita|saca|de destacados|del|de|el|la|plato|a)/gi, ' '),
    );
    if (dish) {
      const removing = hasFuzzyTerm(norm, ['quita', 'saca', 'no']);
      const res = executeMcpTool(restaurantId, 'ADMIN', 'modificar_plato', {
        dishId: dish.id,
        featured: !removing,
        actor: 'Canal IA Dueño',
      });
      return { reply: res.message, mutated: res.mutated };
    }
  }

  // K. Modify dish description / photo / video / move category / rename
  const isNewDishAdd =
    norm.includes('nuevo plato') ||
    norm.includes('plato nuevo') ||
    /\$\s*-?\d+/.test(clause) ||
    (hasFuzzyTerm(norm, ['agrega', 'anade', 'mete']) && !hasFuzzyTerm(norm, ['foto', 'imagen', 'video']));

  if (
    norm.includes('descripcion de') ||
    norm.includes('renombra el plato') ||
    norm.includes('mueve el plato') ||
    (hasFuzzyTerm(norm, ['foto', 'imagen', 'video']) && !isNewDishAdd) ||
    (hasFuzzyTerm(norm, ['renombra', 'mueve', 'descripcion']) && findDishByFuzzyName(tenant.dishes, clause))
  ) {
    if (hasFuzzyTerm(norm, ['foto', 'imagen', 'video']) && !isNewDishAdd) {
      const urlMatch = clause.match(/https?:\/\/\S+|\/media\/\S+/i);
      const dish = findDishByFuzzyName(
        tenant.dishes,
        clause.replace(/https?:\/\/\S+|\/media\/\S+/gi, '').replace(/(agrega|pon|ponle|cambia|actualiza|foto|imagen|video|a|al|del|de|el|la|plato)/gi, ' '),
      );
      if (dish) {
        const media = attachmentUrl || urlMatch?.[0] || inferPhotoForDish(dish.name, dish.category_id, dish.tags);
        const isVid = attachmentType === 'video' || norm.includes('video') || /\.(mp4|webm|mov)(\?|$)/i.test(media);
        const res = executeMcpTool(restaurantId, 'ADMIN', 'modificar_plato', {
          dishId: dish.id,
          ...(isVid ? { video: media } : { photo: media }),
          actor: 'Canal IA Dueño',
        });
        return { reply: res.message, mutated: res.mutated };
      }
    }
    if (hasFuzzyTerm(norm, ['descripcion'])) {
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
    if (hasFuzzyTerm(norm, ['renombra'])) {
      const [left, right] = clause.split(/\s+a\s+|\s*:\s*/i);
      const dish = findDishByFuzzyName(tenant.dishes, left.replace(/renombra|el|plato/gi, ' '));
      if (dish && right) {
        const res = executeMcpTool(restaurantId, 'ADMIN', 'modificar_plato', {
          dishId: dish.id,
          name: right.trim(),
          actor: 'Canal IA Dueño',
        });
        return { reply: res.message, mutated: res.mutated };
      }
    }
    if (hasFuzzyTerm(norm, ['mueve'])) {
      const [left, right] = clause.split(/\s+a\s+|\s+para\s+/i);
      const dish = findDishByFuzzyName(tenant.dishes, left.replace(/mueve|el|plato/gi, ' '));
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

  // L. Eliminar plato (guard against ADD commands and require explicit delete stem so "Mora"/"Bola" never trigger "borra")
  const isAddingDish =
    hasFuzzyTerm(norm, ['agrega', 'anade', 'mete']) || norm.includes('nuevo plato') || norm.includes('plato nuevo');
  if (
    !isAddingDish &&
    /\b(elimina|eliminar|borra|borrar|quita|quitar|kita|kitar|saca|remueve|remover)\b/.test(norm) &&
    !norm.includes('destacad')
  ) {
    const query = clause.replace(/(elimina|eliminar|borra|borrar|quita|quitar|kita|kitar|saca|el|la|plato|de la carta)/gi, ' ').trim();
    const dish = findDishByFuzzyName(tenant.dishes, query);
    if (dish) {
      const res = executeMcpTool(restaurantId, 'ADMIN', 'eliminar_plato', {
        dishId: dish.id,
        actor: 'Canal IA Dueño',
      });
      return { reply: res.message, mutated: res.mutated };
    }
  }

  // M. Agregar plato (soporta categoría explícita, descripción, foto o video y frases desordenadas)
  if (isAddingDish) {
    const dollarPriceMatch = clause.match(/\$\s*(-?\d+(?:[.,]\d{1,2})?)/);
    const barePriceMatch = clause.match(/(?:^|\s|vale\s+|cuesta\s+|a\s+)(-?\d+(?:[.,]\d{1,2})?)(?:\s*(?:dolares|dolar|usd))?(?:\s|$)/i);
    const priceMatch = dollarPriceMatch || barePriceMatch;
    const price = priceMatch ? parseFloat(priceMatch[1].replace(',', '.')) : 4.5;

    let categoryId = tenant.categories[1]?.id || tenant.categories[0].id;
    const catMatch = clause.match(/\ben\s+(?:categor[ií]a|kategor[ií]a|secci[oó]n)?\s*([^,|.;]+)/i);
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
      .replace(/^(agrega|anade|añade|pon|crea|mete|quiero\s+poner)\s*(un\s+)?(plato\s+nuevo|plato)?\s*[:\-]?\s*/i, '')
      .replace(/\ben\s+(?:categor[ií]a|kategor[ií]a|secci[oó]n)\s+[^,|.;]+/gi, '')
      .replace(/\bdesc(?:ripci[oó]n)?\s*:\s*[^|]+/gi, '')
      .replace(/https?:\/\/\S+|\/media\/\S+/gi, '')
      .replace(/\$\s*-?\d+(?:[.,]\d{1,2})?/g, '')
      .replace(/\b(vale|cuesta|precio|dolares|dolar|usd)\b/gi, ' ')
      .replace(/(?:^|\s)-?\d+(?:[.,]\d{1,2})?(?:\s|$)/g, ' ')
      .replace(/(?<![A-Za-zÀ-ÿ])(a|en|por|con foto|con video|destacado)(?![A-Za-zÀ-ÿ])/gi, ' ')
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
      featured: hasFuzzyTerm(norm, ['destacado', 'destaca']),
      allergens: [],
      tags: ['Nuevo'],
      actor: 'Canal IA Dueño',
    });
    return { reply: res.message, mutated: res.mutated };
  }

  // N. Actualizar precio (% o monto exacto, incluso frases desordenadas/typos: "ponle a 2 dolares la sesina", "kambia presio humta a 2,50")
  const pctDishMatch = clause.match(/(-?\d+(?:[.,]\d+)?)\s*%/);
  if (pctDishMatch && hasFuzzyTerm(norm, ['sube', 'baja', 'descuento', 'subele', 'bajale', 'aumenta', 'rebaja'])) {
    const dish = findDishByFuzzyName(tenant.dishes, clause);
    if (dish) {
      let pct = parseFloat(pctDishMatch[1].replace(',', '.'));
      if (hasFuzzyTerm(norm, ['baja', 'descuento', 'bajale', 'rebaja'])) pct = -Math.abs(pct);
      const newPrice = Math.max(0.25, Number((dish.price * (1 + pct / 100)).toFixed(2)));
      const res = executeMcpTool(restaurantId, 'ADMIN', 'actualizar_precio', {
        dishId: dish.id,
        newPrice,
        actor: 'Canal IA Dueño',
      });
      return { reply: res.message, mutated: res.mutated };
    }
  }

  const priceMatch =
    clause.match(/\$\s*(-?\d+(?:[.,]\d{1,2})?)/i) ||
    clause.match(/(?:a|en|por|vale|cuesta|precio)\s*(-?\d+(?:[.,]\d{1,2})?)/i) ||
    clause.match(/\b(\d+(?:[.,]\d{1,2})?)\s*(?:dolares|dolar|usd)\b/i) ||
    clause.match(/\b(\d+(?:[.,]\d{1,2})?)\b/);

  const hasPriceVerb = hasFuzzyTerm(norm, [
    'baja', 'bajale', 'sube', 'subele', 'precio', 'cambia', 'actualiza', 'pon', 'ponle', 'cuesta', 'vale', 'deja',
  ]);
  if (priceMatch && hasPriceVerb) {
    const rawNum = priceMatch[1];
    const newPrice = parseFloat(rawNum.replace(',', '.'));
    const dishQuery = clause
      .replace(/(baja|bajale|sube|subele|cambia|kambia|kmbia|actualiza|pon|ponle|deja|el|la|los|las|precio|presio|de|del|cuesta|vale|dolares|dolar|usd)/gi, ' ')
      .replace(/(?:a|en|por)?\s*\$?\s*-?\d+(?:[.,]\d{1,2})?/gi, ' ')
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

  // O. Pausar o activar plato (incluye errores humanos: "se akbo el tmal", "ya no ay humta", "bolvio el tmal")
  const shouldPause =
    hasFuzzyTerm(norm, ['acabo', 'agoto', 'termino', 'pausa', 'desactiva', 'oculta']) ||
    norm.includes('no hay') ||
    norm.includes('no queda') ||
    norm.includes('sin stock');
  const shouldActivate =
    hasFuzzyTerm(norm, ['activa', 'volvio', 'habilita', 'disponible', 'regreso']) ||
    norm.includes('hay de nuevo') ||
    norm.includes('ya hay');

  if (shouldPause || shouldActivate) {
    const dishQuery = clause
      .replace(
        /(se\s+acabo|se\s+akbo|se\s+agoto|se\s+termino|ya\s+no\s+hay|ya\s+no\s+ay|no\s+hay|no\s+ay|no\s+queda|pausa|pausaa+|desactiva|desaktiva|oculta|activa|habilita|volvio|bolvio|ya\s+hay|por\s+hoy|x\s+oi|el|la|los|las|plato)/gi,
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
  sessionId = 'default-web',
): BrainChatResult {
  const tenant = getTenant(restaurantId);

  // Isolated Brain 1: Customer Sales & Concierge Session
  if (role === 'COMENSAL') {
    return processCustomerSalesChat(tenant, message, sessionId, (rid, orderInput) =>
      executeMcpTool(rid, 'COMENSAL', 'registrar_pedido_atomico', orderInput),
    );
  }

  // Isolated Brain 2: Owner Business Management Session
  // Support compound owner instructions separated by ";", " y tambien ", " ademas ", or ", <verb>"
  const clauses = message
    .split(
      /\s*;\s*|\s+(?:y\s+adem[aá]s|y\s+tambi[eé]n|adem[aá]s|y\s+luego)\s+|\s*,\s+(?=(?:agrega|crea|pon|ponle|cambia|kambia|kmbia|modifica|elimina|borra|pausa|agota|activa|sube|baja|bajale|subele|destaca|quita|kita|aplica|extrae|deshaz|deshacer|desaser|marca|renombra|mueve|se\s+acabo|se\s+akbo|ya\s+no)\b)/i,
    )
    .map((c) => c.trim())
    .filter(Boolean);

  if (clauses.length <= 1) {
    const res = executeSingleAdminClause(restaurantId, message, attachmentUrl, attachmentType);
    return { ...res, brain: 'ADMIN_DUENO' };
  }

  const replies: string[] = [];
  let anyMutated = false;
  for (const clause of clauses) {
    const r = executeSingleAdminClause(restaurantId, clause, attachmentUrl, attachmentType);
    replies.push(r.reply);
    if (r.mutated) anyMutated = true;
  }
  return { reply: replies.join(' | '), mutated: anyMutated, brain: 'ADMIN_DUENO' };
}

export function isValidRepoMedia(filename: string): boolean {
  return ALLOWED_MEDIA_FILES.has(filename);
}

const MCP_TOOL_CATALOG: {
  name: McpToolName;
  role: 'ADMIN' | 'COMENSAL';
  description: string;
  inputSchema: Record<string, unknown>;
}[] = [
  {
    name: 'agregar_plato',
    role: 'ADMIN',
    description: 'Agrega un plato nuevo con precio, categoría, foto/video, etiquetas y alérgenos a la carta en vivo.',
    inputSchema: {
      type: 'object',
      required: ['name', 'description', 'price', 'categoryId'],
      properties: {
        name: { type: 'string' },
        description: { type: 'string' },
        price: { type: 'number' },
        categoryId: { type: 'string' },
        photo: { type: 'string' },
        video: { type: 'string' },
        featured: { type: 'boolean' },
        allergens: { type: 'array', items: { type: 'string' } },
        tags: { type: 'array', items: { type: 'string' } },
      },
    },
  },
  {
    name: 'modificar_plato',
    role: 'ADMIN',
    description: 'Edita nombre, descripción, precio, categoría, foto, video, disponibilidad o destacado de un plato por dishId.',
    inputSchema: {
      type: 'object',
      required: ['dishId'],
      properties: {
        dishId: { type: 'string' },
        name: { type: 'string' },
        description: { type: 'string' },
        price: { type: 'number' },
        categoryId: { type: 'string' },
        available: { type: 'boolean' },
        featured: { type: 'boolean' },
        photo: { type: 'string' },
        video: { type: 'string' },
        allergens: { type: 'array', items: { type: 'string' } },
        tags: { type: 'array', items: { type: 'string' } },
      },
    },
  },
  {
    name: 'eliminar_plato',
    role: 'ADMIN',
    description: 'Elimina permanentemente un plato de la carta mediante su dishId (con snapshot para deshacer).',
    inputSchema: { type: 'object', required: ['dishId'], properties: { dishId: { type: 'string' } } },
  },
  {
    name: 'pausar_o_activar_plato',
    role: 'ADMIN',
    description: 'Marca un plato como disponible (true) o agotado (false).',
    inputSchema: {
      type: 'object',
      required: ['dishId', 'available'],
      properties: { dishId: { type: 'string' }, available: { type: 'boolean' } },
    },
  },
  {
    name: 'actualizar_precio',
    role: 'ADMIN',
    description: 'Actualiza el precio exacto de un plato.',
    inputSchema: {
      type: 'object',
      required: ['dishId', 'newPrice'],
      properties: { dishId: { type: 'string' }, newPrice: { type: 'number' } },
    },
  },
  {
    name: 'agregar_categoria',
    role: 'ADMIN',
    description: 'Crea una nueva sección/categoría en el menú.',
    inputSchema: {
      type: 'object',
      required: ['name'],
      properties: { name: { type: 'string' }, subtitle: { type: 'string' } },
    },
  },
  {
    name: 'modificar_categoria',
    role: 'ADMIN',
    description: 'Edita el nombre, subtítulo u orden de una categoría existente.',
    inputSchema: {
      type: 'object',
      required: ['categoryId'],
      properties: { categoryId: { type: 'string' }, name: { type: 'string' }, subtitle: { type: 'string' }, order: { type: 'number' } },
    },
  },
  {
    name: 'eliminar_categoria',
    role: 'ADMIN',
    description: 'Elimina una categoría moviendo sus platos a la primera categoría activa.',
    inputSchema: { type: 'object', required: ['categoryId'], properties: { categoryId: { type: 'string' } } },
  },
  {
    name: 'operacion_masiva_categoria',
    role: 'ADMIN',
    description: 'Pausa, activa o ajusta precios en porcentaje de toda una categoría a la vez.',
    inputSchema: {
      type: 'object',
      required: ['categoryId', 'action'],
      properties: {
        categoryId: { type: 'string' },
        action: { type: 'string', enum: ['PAUSAR', 'ACTIVAR', 'AJUSTAR_PRECIO_PORCENTAJE'] },
        percentDelta: { type: 'number' },
      },
    },
  },
  {
    name: 'actualizar_texto_pagina',
    role: 'ADMIN',
    description: 'Modifica textos visibles de portada, eslogan, esencia, dirección, títulos de secciones, botón de pedido u horarios.',
    inputSchema: {
      type: 'object',
      properties: {
        heroTitle: { type: 'string' },
        tagline: { type: 'string' },
        essence: { type: 'string' },
        address: { type: 'string' },
        featuredTitle: { type: 'string' },
        menuTitle: { type: 'string' },
        orderButtonLabel: { type: 'string' },
        breakfastHours: { type: 'string' },
        cafeteriaHours: { type: 'string' },
      },
    },
  },
  {
    name: 'actualizar_color_pagina',
    role: 'ADMIN',
    description: 'Cambia la paleta hexadecimal completa del sitio (espresso, colonialGreen, terracotta, cream, toastedGold).',
    inputSchema: {
      type: 'object',
      properties: {
        espresso: { type: 'string' },
        colonialGreen: { type: 'string' },
        terracotta: { type: 'string' },
        cream: { type: 'string' },
        toastedGold: { type: 'string' },
      },
    },
  },
  {
    name: 'actualizar_fondo_pagina',
    role: 'ADMIN',
    description: 'Cambia imagen o video de fondo de la portada (hero) o del fondo general de página (page).',
    inputSchema: {
      type: 'object',
      required: ['url'],
      properties: {
        target: { type: 'string', enum: ['hero', 'page'] },
        mediaType: { type: 'string', enum: ['image', 'video'] },
        url: { type: 'string' },
      },
    },
  },
  {
    name: 'actualizar_promocion_dia',
    role: 'ADMIN',
    description: 'Publica, edita u oculta el banner de promoción del día con imagen opcional (imageUrl).',
    inputSchema: {
      type: 'object',
      required: ['title', 'description'],
      properties: {
        title: { type: 'string' },
        description: { type: 'string' },
        badge: { type: 'string' },
        imageUrl: { type: 'string' },
        active: { type: 'boolean' },
      },
    },
  },
  {
    name: 'actualizar_perfil_negocio',
    role: 'ADMIN',
    description: 'Edita tipo de negocio, misión, visión, valores, promesa de servicio y horarios (breakfastHours, cafeteriaHours, kitchenHours).',
    inputSchema: {
      type: 'object',
      properties: {
        businessType: { type: 'string' },
        mission: { type: 'string' },
        vision: { type: 'string' },
        values: { type: 'array', items: { type: 'string' } },
        servicePromise: { type: 'string' },
        breakfastHours: { type: 'string' },
        cafeteriaHours: { type: 'string' },
        kitchenHours: { type: 'string' },
      },
    },
  },
  {
    name: 'actualizar_qr_pago',
    role: 'ADMIN',
    description: 'Configura la cuenta bancaria y payload QR que se propone a los clientes al cerrar pedidos.',
    inputSchema: {
      type: 'object',
      properties: {
        enabled: { type: 'boolean' },
        bankName: { type: 'string' },
        accountType: { type: 'string' },
        accountNumber: { type: 'string' },
        accountHolder: { type: 'string' },
        identification: { type: 'string' },
        qrPayload: { type: 'string' },
        instructions: { type: 'string' },
      },
    },
  },
  {
    name: 'asignar_fotos_menu',
    role: 'ADMIN',
    description: 'Asigna fotografías reales a cada plato del menú activo (permite mapa dishPhotos por dishId o asignación automática por categoría).',
    inputSchema: {
      type: 'object',
      properties: {
        onlyMissing: { type: 'boolean' },
        dishPhotos: { type: 'object', additionalProperties: { type: 'string' } },
      },
    },
  },
  {
    name: 'reemplazar_menu_completo',
    role: 'ADMIN',
    description: 'Cambia toda la carta por un menú del día personalizado (con fotos por plato e imagen de promo) o preset (DOMINGO_LOJANO, EJECUTIVO, TARDE_CAFE, FERIADO).',
    inputSchema: {
      type: 'object',
      properties: {
        preset: { type: 'string', enum: ['DOMINGO_LOJANO', 'EJECUTIVO', 'TARDE_CAFE', 'FERIADO'] },
        menuTitle: { type: 'string' },
        promoTitle: { type: 'string' },
        promoDescription: { type: 'string' },
        promoImageUrl: { type: 'string' },
        includePhotos: { type: 'boolean' },
        categories: { type: 'array' },
        dishes: { type: 'array' },
      },
    },
  },
  {
    name: 'extraer_carta_desde_fotos',
    role: 'ADMIN',
    description: 'Sincroniza platos desde las cartas físicas fotografiadas.',
    inputSchema: { type: 'object', properties: { sourcePhoto: { type: 'string' } } },
  },
  {
    name: 'deshacer_ultimo_cambio',
    role: 'ADMIN',
    description: 'Revierte 1 o más cambios previos sobre la página/carta.',
    inputSchema: { type: 'object', properties: { steps: { type: 'number' } } },
  },
  {
    name: 'restaurar_estado_inicial',
    role: 'ADMIN',
    description: 'Restaura identidad, colores y carta original de CASONA LOJAN@.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'consultar_menu_y_alergenos',
    role: 'COMENSAL',
    description: 'Busca platos por texto o disponibilidad.',
    inputSchema: { type: 'object', properties: { query: { type: 'string' }, onlyAvailable: { type: 'boolean' } } },
  },
  {
    name: 'registrar_pedido_atomico',
    role: 'COMENSAL',
    description: 'Registra un pedido (DOMICILIO o MESA) validando nombre, celular y dirección/mesa obligatorios.',
    inputSchema: {
      type: 'object',
      required: ['deliveryMode', 'customerName', 'customerPhone', 'items'],
      properties: {
        deliveryMode: { type: 'string', enum: ['DOMICILIO', 'MESA'] },
        tableNumber: { type: 'string' },
        deliveryAddress: { type: 'string' },
        deliveryReference: { type: 'string' },
        customerName: { type: 'string' },
        customerPhone: { type: 'string' },
        items: { type: 'array' },
      },
    },
  },
  {
    name: 'registrar_feedback',
    role: 'COMENSAL',
    description: 'Registra calificación, queja o sugerencia del cliente.',
    inputSchema: {
      type: 'object',
      required: ['customerName', 'type', 'serviceArea', 'rating', 'comment'],
      properties: {
        customerName: { type: 'string' },
        type: { type: 'string', enum: ['CALIFICACION', 'QUEJA', 'SUGERENCIA'] },
        serviceArea: { type: 'string' },
        rating: { type: 'number' },
        comment: { type: 'string' },
      },
    },
  },
];

export function getMcpManifest(restaurantId: string = DEFAULT_RESTAURANT_ID) {
  const tenant = getTenant(restaurantId);
  const health = evaluateSystemHealth(restaurantId, tenant);
  return {
    protocolVersion: '2025-03-26',
    serverInfo: {
      name: 'casona-lojana-page-mcp',
      version: '2.0.0',
      restaurantId,
      description:
        'Servidor MCP autodescriptivo de CASONA LOJAN@. Expone el 100% del estado de la página web, menú, identidad, diseño y pagos QR para que cualquier cerebro IA externo pueda gestionarla.',
    },
    capabilities: {
      resources: { subscribe: true, listChanged: true },
      tools: { listChanged: true },
    },
    resources: [
      {
        uri: 'casona://page/full-state',
        name: 'Estado completo de la página web (JSON)',
        description: 'Identidad, perfil del negocio, horarios, paleta, fondos, categorías, platos, QR de pago, pedidos y opiniones.',
        mimeType: 'application/json',
      },
      {
        uri: 'casona://page/context-prompt',
        name: 'Memoria viva legible para LLM (Markdown/Texto)',
        description: 'Resumen estructurado y actualizado en tiempo real de toda la página web para inyectar en cualquier cerebro IA.',
        mimeType: 'text/plain',
      },
      {
        uri: 'casona://menu/catalog',
        name: 'Catálogo de categorías y platos con IDs exactos',
        mimeType: 'application/json',
      },
      {
        uri: 'casona://business/identity',
        name: 'Identidad, Misión, Visión, Valores, Horarios, Paleta y Fondos',
        mimeType: 'application/json',
      },
      {
        uri: 'casona://payment/qr',
        name: 'Configuración de Cuenta Bancaria y QR de Pagos',
        mimeType: 'application/json',
      },
      {
        uri: 'casona://orders/queue',
        name: 'Cola de pedidos en vivo (Domicilio y Mesa)',
        mimeType: 'application/json',
      },
      {
        uri: 'casona://health/watchdog',
        name: 'Monitor determinístico sin IA de servicios e incidentes',
        mimeType: 'application/json',
      },
    ],
    tools: MCP_TOOL_CATALOG,
    liveSummary: {
      heroTitle: tenant.identity.siteConfig.heroTitle,
      categories: tenant.categories.map((c) => ({ id: c.id, name: c.name })),
      dishesCount: tenant.dishes.length,
      ordersInQueue: tenant.orders.filter((o) => o.status !== 'FINALIZADO').length,
      overallHealth: health.overallStatus,
    },
  };
}

export function readMcpResource(restaurantId: string, uri: string) {
  const tenant = getTenant(restaurantId);
  const health = evaluateSystemHealth(restaurantId, tenant);
  const normalizedUri =
    uri === 'casona://page/context-summary'
      ? 'casona://page/context-prompt'
      : uri === 'casona://page/menu-catalog'
        ? 'casona://menu/catalog'
        : uri === 'casona://page/payment-qr'
          ? 'casona://payment/qr'
          : uri;
  switch (normalizedUri) {
    case 'casona://page/full-state':
      return { uri: normalizedUri, mimeType: 'application/json', data: tenant };
    case 'casona://page/context-prompt':
      return { uri: normalizedUri, mimeType: 'text/plain', text: buildFullTenantContextText(tenant) };
    case 'casona://menu/catalog':
      return {
        uri: normalizedUri,
        mimeType: 'application/json',
        data: { categories: tenant.categories, dishes: tenant.dishes, promo: tenant.promo },
      };
    case 'casona://business/identity':
      return { uri: normalizedUri, mimeType: 'application/json', data: tenant.identity };
    case 'casona://payment/qr':
      return { uri: normalizedUri, mimeType: 'application/json', data: tenant.identity.paymentQrConfig };
    case 'casona://orders/queue':
      return { uri: normalizedUri, mimeType: 'application/json', data: tenant.orders };
    case 'casona://health/watchdog':
      return { uri: normalizedUri, mimeType: 'application/json', data: health };
    default:
      return null;
  }
}

export function handleMcpJsonRpc(
  restaurantId: string,
  rpcBody: { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> },
  options: { allowAdmin?: boolean } = { allowAdmin: true },
): { response: Record<string, unknown>; mutated: boolean; reason?: string } {
  const id = rpcBody.id ?? null;
  const method = rpcBody.method || '';
  const params = rpcBody.params || {};

  if (method === 'initialize') {
    const manifest = getMcpManifest(restaurantId);
    return {
      mutated: false,
      response: {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: manifest.protocolVersion,
          capabilities: manifest.capabilities,
          serverInfo: manifest.serverInfo,
          instructions: readMcpResource(restaurantId, 'casona://page/context-prompt')?.text,
        },
      },
    };
  }

  if (method === 'resources/list') {
    const manifest = getMcpManifest(restaurantId);
    return {
      mutated: false,
      response: { jsonrpc: '2.0', id, result: { resources: manifest.resources } },
    };
  }

  if (method === 'resources/read') {
    const uri = String(params.uri || 'casona://page/full-state');
    if (
      !options.allowAdmin &&
      (uri === 'casona://page/full-state' || uri === 'casona://orders/queue')
    ) {
      return {
        mutated: false,
        response: {
          jsonrpc: '2.0',
          id,
          error: { code: -32001, message: 'No autorizado para leer pedidos privados sin token de dueño.' },
        },
      };
    }
    const res = readMcpResource(restaurantId, uri);
    if (!res) {
      return {
        mutated: false,
        response: { jsonrpc: '2.0', id, error: { code: -32602, message: `Recurso no encontrado: ${uri}` } },
      };
    }
    return {
      mutated: false,
      response: {
        jsonrpc: '2.0',
        id,
        result: {
          contents: [
            {
              uri: res.uri,
              mimeType: res.mimeType,
              text: res.text ?? JSON.stringify(res.data, null, 2),
            },
          ],
        },
      },
    };
  }

  if (method === 'tools/list') {
    const manifest = getMcpManifest(restaurantId);
    return {
      mutated: false,
      response: { jsonrpc: '2.0', id, result: { tools: manifest.tools } },
    };
  }

  if (method === 'tools/call') {
    const toolName = String(params.name || '') as McpToolName;
    const args = (params.arguments as Record<string, unknown>) || {};
    const requestedRole = (params.role as Role) || 'ADMIN';
    if (!toolName || !(toolName in McpSchemas)) {
      return {
        mutated: false,
        response: { jsonrpc: '2.0', id, error: { code: -32602, message: `Herramienta desconocida: ${toolName}` } },
      };
    }
    if (!options.allowAdmin && (requestedRole === 'ADMIN' || ADMIN_TOOLS.has(toolName))) {
      return {
        mutated: false,
        response: {
          jsonrpc: '2.0',
          id,
          error: { code: -32001, message: 'No autorizado: se requiere token del dueño para ejecutar herramientas ADMIN.' },
        },
      };
    }
    const effectiveRole: Role = options.allowAdmin ? requestedRole : 'COMENSAL';
    const exec = executeMcpTool(restaurantId, effectiveRole, toolName, args);
    return {
      mutated: exec.mutated,
      reason: exec.message,
      response: {
        jsonrpc: '2.0',
        id,
        result: {
          isError: !exec.success,
          content: [{ type: 'text', text: JSON.stringify(exec) }],
        },
      },
    };
  }

  if (method.startsWith('notifications/')) {
    return {
      mutated: false,
      response: { jsonrpc: '2.0', id, result: {} },
    };
  }

  if (method === 'ping') {
    return {
      mutated: false,
      response: { jsonrpc: '2.0', id, result: {} },
    };
  }

  if (method === 'prompts/list') {
    return {
      mutated: false,
      response: { jsonrpc: '2.0', id, result: { prompts: [] } },
    };
  }

  return {
    mutated: false,
    response: { jsonrpc: '2.0', id, error: { code: -32601, message: `Método MCP no soportado: ${method}` } },
  };
}


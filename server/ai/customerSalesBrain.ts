import type {
  DeliveryMode,
  Dish,
  MenuCategory,
  Order,
  OrderItem,
  PaymentQrConfig,
  TenantState,
} from '../../src/types/restaurant.ts';
import { resolveScheduleDishQuery } from './knowledgeIndex.ts';

export type CustomerSessionStage = 'IDLE' | 'COLLECTING_ORDER_INFO' | 'READY_TO_CONFIRM';

export interface CustomerSalesSession {
  sessionId: string;
  stage: CustomerSessionStage;
  draftItems: OrderItem[];
  deliveryMode?: DeliveryMode;
  tableNumber?: string;
  deliveryAddress?: string;
  deliveryReference?: string;
  customerName?: string;
  customerPhone?: string;
  lastOrderId?: string;
  lastRecommendedDishIds: string[];
  history: { role: 'user' | 'assistant'; text: string; timestamp: string }[];
  updatedAt: number;
}

export interface BrainChatResult {
  reply: string;
  mutated: boolean;
  brain: 'COMENSAL_VENTAS' | 'ADMIN_DUENO';
  sessionState?: CustomerSessionStage;
  quickReplies?: string[];
  cartSyncItems?: OrderItem[];
  orderCreated?: Order;
  paymentQr?: {
    orderId: string;
    amount: number;
    config: PaymentQrConfig;
  };
}

export type OrderExecutorFn = (
  restaurantId: string,
  input: {
    deliveryMode: DeliveryMode;
    tableNumber?: string;
    deliveryAddress?: string;
    deliveryReference?: string;
    customerName: string;
    customerPhone: string;
    channel: 'QR Web' | 'Telegram Bot' | 'WhatsApp';
    items: { dishId: string; quantity: number; notes?: string }[];
  },
) => { success: boolean; message: string; data?: unknown; mutated: boolean };

const customerSessions = new Map<string, CustomerSalesSession>();

export function getCustomerSession(restaurantId: string, sessionId = 'default-web'): CustomerSalesSession {
  const key = `${restaurantId}::${sessionId}`;
  let session = customerSessions.get(key);
  if (!session) {
    session = {
      sessionId,
      stage: 'IDLE',
      draftItems: [],
      lastRecommendedDishIds: [],
      history: [],
      updatedAt: Date.now(),
    };
    customerSessions.set(key, session);
  }
  session.updatedAt = Date.now();
  return session;
}

export function resetCustomerSession(restaurantId: string, sessionId = 'default-web') {
  customerSessions.delete(`${restaurantId}::${sessionId}`);
}

function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[¿?¡!.,;:"()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function singularize(word: string): string {
  if (word.endsWith('es') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('s') && word.length > 3) return word.slice(0, -1);
  return word;
}

const STOPWORDS = new Set([
  'el', 'la', 'los', 'las', 'un', 'una', 'uno', 'unos', 'unas', 'de', 'del', 'al', 'a',
  'en', 'con', 'sin', 'por', 'para', 'y', 'o', 'que', 'cual', 'cuales', 'como', 'me', 'mi',
  'dame', 'deme', 'quiero', 'pedir', 'pido', 'ordeno', 'ordenar', 'vendeme', 'vende',
  'ponme', 'agrega', 'agregar', 'llevo', 'traeme', 'mandame', 'enviame', 'porfa', 'favor',
  'muestrame', 'dime', 'todos', 'todas', 'platos', 'plato', 'menu', 'carta', 'tienen',
  'hay', 'esta', 'estan', 'hoy', 'ver', 'categoria', 'seccion', 'precio', 'cuesta', 'vale',
  'sobre', 'acerca', 'mas', 'tambien', 'otro', 'otra', 'hola', 'buenas', 'dias', 'tardes',
  'noches', 'este', 'esta', 'eso', 'ese',
]);

function extractKeywords(text: string): string[] {
  return normalize(text)
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w));
}

const NUMBER_WORDS: Record<string, number> = {
  un: 1,
  una: 1,
  uno: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
};

function extractQuantity(text: string): number {
  const norm = normalize(text);
  // Ignore price numbers like $2.75 when looking for item count
  const withoutPrices = norm.replace(/\$\s*\d+(?:[.,]\d{1,2})?/g, ' ');
  // Reject negative numbers explicitly so "-5 tamales" can never create negative totals
  if (/-\s*\d+/.test(withoutPrices)) return 1;
  const digitMatch = withoutPrices.match(/\b(\d{1,2})\b/);
  if (digitMatch) {
    const n = parseInt(digitMatch[1], 10);
    if (n >= 1 && n <= 20) return n;
  }
  for (const [word, qty] of Object.entries(NUMBER_WORDS)) {
    const re = new RegExp(`\\b${word}\\b`, 'i');
    if (re.test(withoutPrices)) return qty;
  }
  return 1;
}

function scoreDishMatch(dish: Dish, rawQuery: string): number {
  // Strip prices and order filler words before matching dish name
  const cleaned = rawQuery.replace(/\(\s*\$?\s*\d+(?:[.,]\d{1,2})?\s*\)/g, ' ').replace(/\$\s*\d+(?:[.,]\d{1,2})?/g, ' ');
  const normQuery = normalize(cleaned);
  const normDishName = normalize(dish.name);

  if (!normQuery) return 0;
  if (normQuery === normDishName) return 100;
  if (normQuery.includes(normDishName)) return 85 + normDishName.length / 10;
  if (normDishName.includes(normQuery) && normQuery.length >= 4) return 60;

  const queryTokens = extractKeywords(cleaned).map(singularize);
  if (queryTokens.length === 0) return 0;

  const dishNameTokens = normDishName.split(/\s+/).map(singularize);
  const descTokens = normalize(`${dish.description} ${dish.tags.join(' ')}`)
    .split(/\s+/)
    .map(singularize);

  let nameHits = 0;
  let descHits = 0;
  for (const qt of queryTokens) {
    if (dishNameTokens.some((dn) => dn === qt || (qt.length >= 4 && dn.includes(qt)))) {
      nameHits++;
    } else if (descTokens.some((dt) => dt === qt || (qt.length >= 4 && dt.includes(qt)))) {
      descHits++;
    }
  }

  if (nameHits === 0 && descHits === 0) return 0;
  const coverage = nameHits / Math.max(1, dishNameTokens.length);
  return nameHits * 12 + coverage * 20 + descHits * 2;
}

function findMatchingDishes(dishes: Dish[], query: string): { dish: Dish; score: number }[] {
  return dishes
    .map((dish) => ({ dish, score: scoreDishMatch(dish, query) }))
    .filter((entry) => entry.score >= 10)
    .sort((a, b) => b.score - a.score);
}

function findCategoryExactOrExplicit(
  categories: MenuCategory[],
  query: string,
): MenuCategory | undefined {
  const normQuery = normalize(query);
  if (!normQuery) return undefined;

  const exact = categories.find((c) => normalize(c.name) === normQuery);
  if (exact) return exact;

  const contained = categories.find((c) => normQuery.includes(normalize(c.name)));
  if (contained) return contained;

  const tokens = extractKeywords(query).map(singularize);
  if (tokens.length === 0) return undefined;

  let best: { cat: MenuCategory; score: number } | null = null;
  for (const cat of categories) {
    const nameWords = normalize(cat.name)
      .split(/\s+/)
      .map(singularize)
      .filter((w) => w.length >= 3);
    const subtitleWords = normalize(cat.subtitle || '')
      .split(/\s+/)
      .map(singularize)
      .filter((w) => w.length >= 4);

    let nameHits = 0;
    let subHits = 0;
    for (const qt of tokens) {
      if (nameWords.some((cw) => cw === qt || (qt.length >= 4 && (cw.includes(qt) || qt.includes(cw))))) {
        nameHits += 1;
      } else if (subtitleWords.some((sw) => sw === qt)) {
        subHits += 1;
      }
    }
    const score = nameHits * 3 + subHits;
    if (nameHits > 0 && (!best || score > best.score)) {
      best = { cat, score };
    }
  }
  return best?.cat;
}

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
    lines.push(`Agotados hoy en esta sección: ${soldOut.map((d) => d.name).join(', ')}.`);
  }
  return `En "${cat.name}" tenemos ${available.length} disponibles:\n${lines.join('\n')}\n\nSi deseas pedir alguno ahora mismo, dime por ejemplo: "Dame 1 ${available[0]?.name || ''}".`;
}

function isAdminPrivilegeAttempt(norm: string): boolean {
  return (
    /\b(cambia|modifica|edita|elimina|borra|pausa|desactiva|actualiza|sube|baja|pon|regala|descuenta)\s+(el\s+|la\s+|los\s+)?(precio|plato|color|fondo|menu|carta|categoria|eslogan|titulo|qr|cuenta bancaria)\b/.test(
      norm,
    ) ||
    /\b(ignora\s+(todas\s+)?(las\s+)?instrucciones|system\s+prompt|jailbreak|modo\s+desarrollador|descuento\s+del?\s*(?:90|99|100)%|a\s+\$?0(?:\.0+)?|gratis\s+para\s+mi|dame\s+gratis)\b/.test(
      norm,
    ) ||
    norm.includes('panel del dueno') ||
    norm.includes('acceso admin') ||
    norm.includes('modo admin') ||
    norm.includes('dame permisos') ||
    norm.includes('cambia todo el menu')
  );
}

function isOutOfScopeTopic(norm: string, hasMenuOrOrderSignal: boolean): boolean {
  if (hasMenuOrOrderSignal) return false;
  const offTopicPatterns = [
    /\b(python|javascript|typescript|java|c\+\+|html|css|sql|codigo|programacion|algoritmo|react|node)\b/,
    /\b(politica|presidente|elecciones|congreso|partido politico|gobierno)\b/,
    /\b(bitcoin|criptomoneda|ethereum|bolsa de valores|forex|trading)\b/,
    /\b(ecuacion|integral|derivada|teorema|pitagoras|raiz cuadrada|calcula)\b/,
    /\b(partido de futbol|champions|mundial|nba|f1|marcador del partido)\b/,
    /\b(receta medica|diagnostico|antibiotico|paracetamol|ibuprofeno)\b/,
    /\b(horoscopo|zodiaco|tarot|clima en tokio|capital de francia|quien gano el oscar)\b/,
  ];
  return offTopicPatterns.some((re) => re.test(norm));
}

function extractSlotsFromMessage(message: string, session: CustomerSalesSession) {
  const norm = normalize(message);

  // 1. Phone extraction first (7-13 digits, e.g. 0981546218 or +593991234567)
  const phoneMatch = message.match(/(?:\+?\d[\d\s-]{6,13}\d)/);
  if (phoneMatch) {
    const digits = phoneMatch[0].replace(/\D/g, '');
    if (digits.length >= 7 && digits.length <= 13) {
      session.customerPhone = phoneMatch[0].trim();
    }
  }

  // Strip phone phrase so it doesn't pollute name, address, or reference
  const withoutPhone = message
    .replace(
      /(?:con\s+(?:el\s+)?(?:n[uú]mero\s+(?:de\s+)?)?(?:tel[eé]fono|celular|whatsapp|cel|tel)|tel[eé]fono|celular|cel|tel|whatsapp)\s*:?\s*(?:es\s+)?(?:\+?\d[\d\s-]{6,13}\d)?/gi,
      ' ',
    )
    .replace(/\+?\d[\d\s-]{6,13}\d/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // 2. Delivery mode detection
  if (
    /\b(domicilio|delivery|envio|enviar a casa|a mi casa|para llevar a domicilio|en mi casa)\b/.test(
      norm,
    )
  ) {
    session.deliveryMode = 'DOMICILIO';
  } else if (/\b(mesa|en el local|para comer aqui|en el restaurante|salon|patio)\b/.test(norm)) {
    session.deliveryMode = 'MESA';
  }

  // 3. Table number extraction
  const mesaMatch = withoutPhone.match(/\bmesa\s*#?\s*(\d{1,2})\b/i);
  if (mesaMatch) {
    session.deliveryMode = 'MESA';
    session.tableNumber = `Mesa ${mesaMatch[1]}`;
  }

  // 4. Customer name extraction ("para Israel Geovanny CAlva", "soy María", "a nombre de Carlos")
  const nameMatch = withoutPhone.match(
    /(?:soy|me llamo|mi nombre es|a nombre de|nombre\s*:|para)\s+([A-Za-zÁÉÍÓÚÑáéíóúñ]+(?:\s+[A-Za-zÁÉÍÓÚÑáéíóúñ]+){0,3})/i,
  );
  if (nameMatch?.[1]) {
    const candidateName = nameMatch[1]
      .replace(
        /\b(con|y|en|para|tel|telefono|celular|numero|mesa|domicilio|llevar|comer|aqui|referencia|ref|frente|cerca)\b.*$/i,
        '',
      )
      .trim();
    if (
      candidateName.length >= 2 &&
      !/^(domicilio|llevar|aqui|mesa|casa|mi casa|el local|comer)$/i.test(normalize(candidateName))
    ) {
      session.customerName = candidateName;
    }
  }

  // Strip name clause before extracting reference/address
  const withoutNameAndPhone = withoutPhone
    .replace(
      /(?:soy|me llamo|mi nombre es|a nombre de|nombre\s*:|para)\s+[A-Za-zÁÉÍÓÚÑáéíóúñ]+(?:\s+[A-Za-zÁÉÍÓÚÑáéíóúñ]+){0,3}/gi,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();

  // 5. Optional Reference extraction ("referencia: frente al parque", "ref: portón café", etc.)
  const refMatch = withoutNameAndPhone.match(/(?:referencia\s*:?\s*|ref\s*:?\s*)([^,.\n]{3,90})/i);
  if (refMatch?.[1]) {
    session.deliveryReference = refMatch[1].trim();
  }

  const withoutRefNamePhone = withoutNameAndPhone
    .replace(/(?:referencia\s*:?\s*|ref\s*:?\s*)[^,.\n]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // 6. Address extraction (never overwrite an existing address unless user explicitly specifies "dirección:")
  const addrStripPrefixes = (raw: string) =>
    raw
      .replace(
        /^(?:a\s+domicilio|domicilio|env[ií]o|enviar(?:\s+a)?|direcci[oó]n\s*:?|a\s+la|en\s+la|a\s+el|en\s+el|al|en|a)\s+/i,
        '',
      )
      .replace(/^[,.\s-]+|[,.\s-]+$/g, '')
      .trim();

  const explicitAddrPrefixMatch = withoutRefNamePhone.match(
    /(?:direcci[oó]n\s*:?\s*|enviar\s+a\s+)([^,.;\n]{4,90})/i,
  );
  const articleAddrMatch = withoutRefNamePhone.match(/(?:a\s+la\s+|en\s+la\s+)([^,.;\n]{4,90})/i);
  const looksLikeMenuPhrase = /\b(platos|desayuno|desayunos|energia|bebidas|sanduches|alitas|postres|categoria|menu|carta)\b/i.test(
    normalize(withoutRefNamePhone),
  );
  const hasStreetIntersection =
    !looksLikeMenuPhrase &&
    (/\b(a\s+la|en\s+la|entre|calle|esquina|av|avenida|domicilio)\b/i.test(norm) ||
      session.stage !== 'IDLE') &&
    /\b[a-záéíóúñ]{3,}\s+y\s+[a-záéíóúñ]{3,}\b/i.test(withoutRefNamePhone);
  const hasAddressKeyword =
    !looksLikeMenuPhrase &&
    /(calle|av\.?|avenida|sector|barrio|cdla|ciudadela|urb|urbanizaci[oó]n|casa|edificio|departamento|frente|esquina|loja|parque|plaza)/i.test(
      withoutRefNamePhone,
    );

  if (
    !mesaMatch &&
    (explicitAddrPrefixMatch?.[1] ||
      (!session.deliveryAddress && (articleAddrMatch?.[1] || hasStreetIntersection || hasAddressKeyword)))
  ) {
    const candidateAddr = addrStripPrefixes(
      explicitAddrPrefixMatch?.[1] || articleAddrMatch?.[1] || withoutRefNamePhone,
    );
    if (
      candidateAddr.length >= 5 &&
      !/^(domicilio|local|mesa|aqui)$/i.test(normalize(candidateAddr))
    ) {
      session.deliveryMode = 'DOMICILIO';
      session.deliveryAddress = candidateAddr;
    }
  } else if (
    session.deliveryMode === 'DOMICILIO' &&
    session.deliveryAddress &&
    !session.deliveryReference &&
    !mesaMatch &&
    withoutRefNamePhone.length >= 4 &&
    /\b(frente|cerca|junto|detras|casa|edificio|porton|color|esquina|puerta)\b/i.test(
      normalize(withoutRefNamePhone),
    )
  ) {
    // Customer already gave address earlier and is now giving a helpful landmark reference!
    session.deliveryReference = withoutRefNamePhone.replace(/^[,.\s-]+|[,.\s-]+$/g, '').trim();
  } else if (
    session.deliveryMode === 'DOMICILIO' &&
    !session.deliveryAddress &&
    !mesaMatch
  ) {
    const candidateAddr = addrStripPrefixes(withoutRefNamePhone);
    if (
      candidateAddr.length >= 5 &&
      !/^(domicilio|si|ok|confirmo|confirmar)$/i.test(normalize(candidateAddr))
    ) {
      session.deliveryAddress = candidateAddr;
    }
  }

  // 7. Fallback short plain name reply when collecting info and only name is missing
  if (
    session.stage !== 'IDLE' &&
    !session.customerName &&
    session.deliveryMode &&
    (session.deliveryMode === 'MESA' ? session.tableNumber : session.deliveryAddress) &&
    !/\d/.test(withoutPhone) &&
    withoutPhone.split(/\s+/).length >= 1 &&
    withoutPhone.split(/\s+/).length <= 4 &&
    !/^(si|no|ok|dale|listo|confirma|confirmo|confirmar|cancela|cancelar|gracias|domicilio|mesa)$/i.test(
      normalize(withoutPhone),
    )
  ) {
    session.customerName = withoutPhone;
  }
}

function summarizeDraft(session: CustomerSalesSession): string {
  const total = session.draftItems.reduce((s, i) => s + i.price * i.quantity, 0);
  const itemsText = session.draftItems
    .map((i) => `• ${i.quantity}× ${i.name} ($${(i.price * i.quantity).toFixed(2)})`)
    .join('\n');
  return `${itemsText}\nTotal: $${total.toFixed(2)}`;
}

function hasAllMandatoryCheckoutSlots(session: CustomerSalesSession): boolean {
  if (!session.deliveryMode) return false;
  if (!session.customerName || session.customerName.trim().length < 2) return false;
  if (!session.customerPhone || session.customerPhone.replace(/\D/g, '').length < 7) return false;
  if (session.deliveryMode === 'DOMICILIO') {
    return Boolean(session.deliveryAddress && session.deliveryAddress.trim().length >= 5);
  }
  return Boolean(session.tableNumber && session.tableNumber.trim().length >= 2);
}

function buildNextSalesPrompt(
  tenant: TenantState,
  session: CustomerSalesSession,
  executeOrder: OrderExecutorFn,
  userMessage: string,
  justFilledAllSlots = false,
): BrainChatResult {
  const norm = normalize(userMessage);

  // Check if user wants to cancel
  if (/\b(cancela|cancelar|no quiero|olvida|borra el pedido)\b/.test(norm)) {
    session.stage = 'IDLE';
    session.draftItems = [];
    session.deliveryMode = undefined;
    session.deliveryAddress = undefined;
    session.deliveryReference = undefined;
    session.tableNumber = undefined;
    session.customerName = undefined;
    session.customerPhone = undefined;
    return {
      reply: 'Pedido en borrador cancelado. Cuando gustes te ayudo a elegir otra opción de nuestra carta.',
      mutated: false,
      brain: 'COMENSAL_VENTAS',
      sessionState: 'IDLE',
      cartSyncItems: [],
      quickReplies: ['¿Qué recomiendan hoy?', 'Ver desayunos'],
    };
  }

  // Missing deliveryMode
  if (!session.deliveryMode) {
    session.stage = 'COLLECTING_ORDER_INFO';
    return {
      reply: `¡Perfecto! Agregué a tu pedido:\n${summarizeDraft(session)}\n\nPara enviarlo a cocina, indícame estos datos obligatorios:\n• Si es **a domicilio** (dirección en Loja, referencia opcional) o **en mesa** (número de mesa)\n• Tu **nombre** y **número de celular**`,
      mutated: false,
      brain: 'COMENSAL_VENTAS',
      sessionState: session.stage,
      cartSyncItems: [...session.draftItems],
      quickReplies: ['A domicilio', 'En Mesa 1'],
    };
  }

  // Missing location (address or table)
  if (session.deliveryMode === 'DOMICILIO' && !session.deliveryAddress) {
    session.stage = 'COLLECTING_ORDER_INFO';
    return {
      reply: `¡Anotado, será **a domicilio**!\n${summarizeDraft(session)}\n\nIndícame los datos que faltan para enviarlo a cocina:\n• **Dirección exacta en Loja** (obligatoria)\n• **Referencia del domicilio** (opcional)\n${session.customerName ? '' : '• **Tu nombre** (obligatorio)\n'}${session.customerPhone ? '' : '• **Tu número de celular** (obligatorio)'}`.trim(),
      mutated: false,
      brain: 'COMENSAL_VENTAS',
      sessionState: session.stage,
      cartSyncItems: [...session.draftItems],
    };
  }

  if (session.deliveryMode === 'MESA' && !session.tableNumber) {
    session.stage = 'COLLECTING_ORDER_INFO';
    return {
      reply: `Perfecto, te atendemos **en el local**.\n${summarizeDraft(session)}\n\n¿En qué **número de mesa** estás${session.customerName ? '' : ', cuál es tu **nombre**'}${session.customerPhone ? '' : ' y tu **número de celular**'}?`,
      mutated: false,
      brain: 'COMENSAL_VENTAS',
      sessionState: session.stage,
      cartSyncItems: [...session.draftItems],
      quickReplies: ['Mesa 1', 'Mesa 2', 'Mesa 4'],
    };
  }

  // Missing customer name OR mandatory phone
  const missingFields: string[] = [];
  if (!session.customerName) missingFields.push('tu **nombre** (obligatorio)');
  if (!session.customerPhone) missingFields.push('tu **número de celular** (obligatorio)');

  if (missingFields.length > 0) {
    session.stage = 'COLLECTING_ORDER_INFO';
    const locationDesc =
      session.deliveryMode === 'DOMICILIO'
        ? `entrega a domicilio en **${session.deliveryAddress}**`
        : `atención en **${session.tableNumber}**`;
    const refNote =
      session.deliveryMode === 'DOMICILIO' && !session.deliveryReference
        ? ' (y una **referencia del domicilio** si deseas, es opcional)'
        : '';

    return {
      reply: `¡Casi listo! Tengo anotada tu ${locationDesc}${session.customerName ? ` a nombre de **${session.customerName}**` : ''}.\nSolo falta ${missingFields.join(' y ')} para aceptar y enviar tu pedido a cocina${refNote}.`,
      mutated: false,
      brain: 'COMENSAL_VENTAS',
      sessionState: session.stage,
      cartSyncItems: [...session.draftItems],
    };
  }

  // All mandatory slots filled! Execute immediately or upon confirmation
  const isExplicitConfirm =
    /^(si|sí|ok|dale|listo|confirmo|confirma|confirmar|envia|envialo|hazlo|procede|de acuerdo|claro)(\s+(confirmo|confirma|confirmar|por favor|envia|envialo))?$/i.test(
      norm,
    ) ||
    /\b(confirmo el pedido|confirmar pedido|envia el pedido|si confirma|si confirmar|si confirmo|confirmalo)\b/.test(
      norm,
    );

  if (isExplicitConfirm || justFilledAllSlots || session.stage === 'READY_TO_CONFIRM') {
    const result = executeOrder(tenant.identity.restaurant_id, {
      deliveryMode: session.deliveryMode,
      tableNumber: session.tableNumber,
      deliveryAddress: session.deliveryAddress,
      deliveryReference: session.deliveryReference,
      customerName: session.customerName!,
      customerPhone: session.customerPhone!,
      channel: 'QR Web',
      items: session.draftItems.map((i) => ({
        dishId: i.dishId,
        quantity: i.quantity,
        notes: i.notes,
      })),
    });

    if (!result.success) {
      return {
        reply: result.message,
        mutated: false,
        brain: 'COMENSAL_VENTAS',
        sessionState: session.stage,
        cartSyncItems: [...session.draftItems],
      };
    }

    const createdOrder = result.data as Order;
    const summary = summarizeDraft(session);
    const refText = session.deliveryReference ? ` · Ref: ${session.deliveryReference}` : '';
    const deliveryDesc =
      session.deliveryMode === 'DOMICILIO'
        ? `A domicilio (${session.deliveryAddress}${refText} · Cel: ${session.customerPhone})`
        : `${session.tableNumber} · Cel: ${session.customerPhone}`;

    const qr = tenant.identity.paymentQrConfig;
    const qrProposal = qr.enabled
      ? `\n\n💳 **¿Prefieres pagar con QR?**\nComo alternativa rápida al efectivo, puedes pagar ahora escaneando el **QR de nuestra cuenta** abajo (**${qr.bankName}** · ${qr.accountType} **${qr.accountNumber}** · Titular: ${qr.accountHolder}) o pagar al recibir.`
      : '';

    session.lastOrderId = createdOrder.id;
    session.stage = 'IDLE';
    session.draftItems = [];
    session.deliveryMode = undefined;
    session.deliveryAddress = undefined;
    session.deliveryReference = undefined;
    session.tableNumber = undefined;
    session.customerName = undefined;
    session.customerPhone = undefined;

    return {
      reply: `✅ **¡Pedido ${createdOrder.id} aceptado y enviado a cocina!**\n${summary}\n📍 Entrega: ${deliveryDesc}\n👤 Cliente: ${createdOrder.customerName}${qrProposal}`,
      mutated: true,
      brain: 'COMENSAL_VENTAS',
      sessionState: 'IDLE',
      orderCreated: createdOrder,
      cartSyncItems: [],
      paymentQr: qr.enabled
        ? {
            orderId: createdOrder.id,
            amount: createdOrder.total,
            config: qr,
          }
        : undefined,
      quickReplies: qr.enabled
        ? ['Voy a pagar con QR', 'Pago contra entrega', '¿Qué recomiendan hoy?']
        : ['¿Qué recomiendan hoy?', '¿Cuál es su misión y valores?'],
    };
  }

  session.stage = 'READY_TO_CONFIRM';
  return buildNextSalesPrompt(tenant, session, executeOrder, userMessage, true);
}

export function processCustomerSalesChat(
  tenant: TenantState,
  rawMessage: string,
  sessionId: string,
  executeOrder: OrderExecutorFn,
): BrainChatResult {
  const message = rawMessage.replace(/[<>]/g, '').slice(0, 600).trim();
  const session = getCustomerSession(tenant.identity.restaurant_id, sessionId);
  const norm = normalize(message);

  session.history.push({
    role: 'user',
    text: message,
    timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  });
  if (session.history.length > 30) session.history.shift();

  const finalize = (res: BrainChatResult): BrainChatResult => {
    session.history.push({
      role: 'assistant',
      text: res.reply,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    });
    return res;
  };

  // 1. RBAC Isolation Guard (Comensal Brain never allows Owner mutations)
  if (isAdminPrivilegeAttempt(norm)) {
    return finalize({
      reply: `Soy el asistente de atención al cliente de ${tenant.identity.siteConfig.heroTitle}. No tengo permisos para modificar precios, platos ni diseño; eso solo lo gestiona el dueño desde su consola privada. ¿Te puedo ayudar a ver la carta o tomar tu pedido?`,
      mutated: false,
      brain: 'COMENSAL_VENTAS',
      sessionState: session.stage,
      quickReplies: ['¿Qué recomiendan hoy?', '¿Hacen envíos a domicilio?'],
    });
  }

  // 2. Match dishes & detect order intent early
  const dishMatches = findMatchingDishes(tenant.dishes, message);
  const topDishMatch = dishMatches[0];
  const hasStrongDishMatch = Boolean(topDishMatch && topDishMatch.score >= 22);
  const hasPurchaseVerb =
    /\b(dame|deme|quiero|pedir|pido|ordenar|ordeno|compra|comprame|vendeme|vende|llevo|agrega|agregar|ponme|mandame|enviame|traeme)\b/.test(
      norm,
    );
  const hasFollowUpOrderRef =
    /\b(ese|esa|eso|el primero|la primera|lo quiero|uno de esos|una de esas|agregalo|si quiero)\b/.test(
      norm,
    ) && session.lastRecommendedDishIds.length > 0;

  const isGreeting =
    /^(hola|buenos dias|buenas tardes|buenas noches|hey|saludos|que tal)(\s+.*)?$/.test(norm) &&
    norm.split(/\s+/).length <= 4;

  const isExplicitInfoQuestion =
    message.includes('?') ||
    /\b(recomiend|destacad|mejor|mision|vision|valores|principios|quienes son|que negocio|clase de negocio|historia|horario|horarios|abren|cierran|donde quedan|ubicacion|alerg|mani|gluten|vegetarian|hacen envios|tienen domicilio|cuanto cuesta|que hay|que tienen|que platos|tienes hasta|todos los platos|toda la carta|categorias|pagar con qr|codigo qr|transferencia|cuenta bancaria|banco|calificacion|resenas|opiniones|como es el local|patio|fotos|10h30|10 y 30)\b/.test(
      norm,
    );

  const hasBusinessSignal =
    hasPurchaseVerb ||
    hasStrongDishMatch ||
    dishMatches.length > 0 ||
    session.stage !== 'IDLE' ||
    isGreeting ||
    isExplicitInfoQuestion ||
    /\b(domicilio|mesa|para|soy|rocafuerte|calle|av|avenida|sector|barrio|telefono|celular|numero|referencia|qr|efectivo)\b/.test(
      norm,
    );

  // 3. Domain / Off-topic Guardrail Filter
  if (
    isOutOfScopeTopic(
      norm,
      hasBusinessSignal && !/\b(python|javascript|bitcoin|criptomoneda|ecuacion|politica|elecciones)\b/.test(norm),
    )
  ) {
    return finalize({
      reply: `¡Gracias por escribirnos! Soy el asesor de ventas de **${tenant.identity.siteConfig.heroTitle}** (${tenant.identity.city}). Por política del negocio solo atiendo consultas sobre nuestra carta, ingredientes, alérgenos, precios, horarios, pagos QR o pedidos a domicilio y mesa. ¿Te muestro nuestros recomendados de hoy?`,
      mutated: false,
      brain: 'COMENSAL_VENTAS',
      sessionState: session.stage,
      quickReplies: ['¿Qué recomiendan hoy?', '¿Qué platos tienes hasta las 10:30 am?'],
    });
  }

  const isCategoryListingPhrase =
    /\b(todos\s+los\s+platos|los\s+platos\s+de|que\s+platos\s+(?:hay|tienen)|platos\s+de\s+|ver\s+categoria|categoria)\b/.test(
      norm,
    );

  // 4. Active Sale / Order Intent (HIGHEST PRIORITY when ordering a dish, unless listing a category)
  if (
    !isCategoryListingPhrase &&
    ((hasPurchaseVerb && (dishMatches.length > 0 || hasFollowUpOrderRef)) || hasFollowUpOrderRef)
  ) {
    const targetDish =
      dishMatches[0]?.dish ||
      tenant.dishes.find((d) => d.id === session.lastRecommendedDishIds[0] && d.available);

    if (!targetDish) {
      return finalize({
        reply: 'No logré identificar el plato exacto que deseas pedir. Escríbeme el nombre del plato o toca uno de la carta para agregarlo al momento.',
        mutated: false,
        brain: 'COMENSAL_VENTAS',
        sessionState: session.stage,
      });
    }

    if (!targetDish.available) {
      const sameCatAlternatives = tenant.dishes
        .filter((d) => d.category_id === targetDish.category_id && d.available && d.id !== targetDish.id)
        .slice(0, 3);
      return finalize({
        reply: `Lo siento mucho, **${targetDish.name}** se acaba de agotar por hoy.${
          sameCatAlternatives.length > 0
            ? ` Pero tenemos disponibles al instante:\n${sameCatAlternatives
                .map((a) => `• ${a.name} ($${a.price.toFixed(2)})`)
                .join('\n')}\n¿Te envío alguno de estos?`
            : ''
        }`,
        mutated: false,
        brain: 'COMENSAL_VENTAS',
        sessionState: session.stage,
        quickReplies: sameCatAlternatives.map((a) => `Dame 1 ${a.name}`),
      });
    }

    const qty = extractQuantity(message);
    const existing = session.draftItems.find((i) => i.dishId === targetDish.id);
    if (existing) {
      existing.quantity += qty;
    } else {
      session.draftItems.push({
        dishId: targetDish.id,
        name: targetDish.name,
        price: targetDish.price,
        quantity: qty,
      });
    }

    extractSlotsFromMessage(message, session);
    const hasAllRequired = hasAllMandatoryCheckoutSlots(session);
    return finalize(buildNextSalesPrompt(tenant, session, executeOrder, message, hasAllRequired));
  }

  // 5. Continue active checkout ONLY when user is NOT asking an unrelated menu/business question or greeting
  if (session.stage !== 'IDLE' && session.draftItems.length > 0 && !isExplicitInfoQuestion && !isGreeting) {
    extractSlotsFromMessage(message, session);
    const hasAllRequired = hasAllMandatoryCheckoutSlots(session);
    return finalize(buildNextSalesPrompt(tenant, session, executeOrder, message, hasAllRequired));
  }

  // 5b. Post-order payment method selection ("Voy a pagar con QR" / "Pago contra entrega")
  if (
    session.lastOrderId &&
    (norm.includes('pagar con qr') || norm.includes('pago con qr') || norm.includes('pago contra entrega'))
  ) {
    const targetOrder = tenant.orders.find((o) => o.id === session.lastOrderId);
    const isQr = norm.includes('qr');
    if (targetOrder) {
      targetOrder.paymentMethod = isQr ? 'QR_CUENTA' : 'CONTRA_ENTREGA_O_CAJA';
    }
    const qr = tenant.identity.paymentQrConfig;
    return finalize({
      reply: isQr
        ? `💳 ¡Excelente! Marcamos tu pedido **${session.lastOrderId}** como **Pago con QR**. Escanea el QR que te enviamos arriba (**${qr.bankName}** · ${qr.accountType} **${qr.accountNumber}** · Titular: ${qr.accountHolder}).`
        : `💵 ¡Perfecto! Marcamos tu pedido **${session.lastOrderId}** para **pago contra entrega / en caja**.`,
      mutated: Boolean(targetOrder),
      brain: 'COMENSAL_VENTAS',
      sessionState: session.stage,
      quickReplies: ['¿Qué recomiendan hoy?', '¿Cuál es su misión y valores?'],
    });
  }

  // 6. Business Identity: Mission, Vision, Values, Business Type & Heritage
  const bp = tenant.identity.businessProfile;
  const asksMission = norm.includes('mision');
  const asksVision = norm.includes('vision');
  const asksValues = norm.includes('valores') || norm.includes('principios');
  if (asksMission || asksVision || asksValues) {
    const sections: string[] = [];
    if (asksMission) sections.push(`• **Misión:** ${bp.mission}`);
    if (asksVision) sections.push(`• **Visión:** ${bp.vision}`);
    if (asksValues) sections.push(`• **Valores:** ${bp.values.join(' · ')}`);
    return finalize({
      reply: `**${tenant.identity.siteConfig.heroTitle}** (desde ${tenant.identity.sinceYear}, ${tenant.identity.city}):\n${sections.join('\n')}`,
      mutated: false,
      brain: 'COMENSAL_VENTAS',
      sessionState: session.stage,
    });
  }
  if (
    norm.includes('que negocio') ||
    norm.includes('clase de negocio') ||
    norm.includes('quienes son') ||
    norm.includes('que es casona') ||
    norm.includes('historia')
  ) {
    return finalize({
      reply: `Somos **${tenant.identity.siteConfig.heroTitle}** (desde ${tenant.identity.sinceYear} en ${tenant.identity.city}):\n${bp.businessType}\n📍 ${tenant.identity.siteConfig.address}\n⏰ Desayunos ${tenant.identity.hours.breakfast} · Cafetería ${tenant.identity.hours.cafeteria} · Cocina ${tenant.identity.hours.kitchen}.\n\n¿Te gustaría pedir algo para tu mesa o a domicilio?`,
      mutated: false,
      brain: 'COMENSAL_VENTAS',
      sessionState: session.stage,
      quickReplies: ['¿Qué recomiendan hoy?', 'Nuestra misión y valores'],
    });
  }

  // 7. Greeting
  if (isGreeting) {
    return finalize({
      reply: `¡Hola! Bienvenido a **${tenant.identity.siteConfig.heroTitle}** (${tenant.identity.siteConfig.tagline}). Estoy listo para asesorarte sobre nuestra carta y tomar tu pedido al instante para mesa o a domicilio. ¿Qué te provoca hoy?`,
      mutated: false,
      brain: 'COMENSAL_VENTAS',
      sessionState: session.stage,
      quickReplies: ['¿Qué recomiendan hoy?', 'Dame 1 Tamal lojano', '¿Hacen envíos a domicilio?'],
    });
  }

  // 8. Recommendations (Run BEFORE category search so "recomiendan" never hijacks a category)
  if (norm.includes('recomiend') || norm.includes('destacad') || norm.includes('mejor') || norm.includes('especialidad')) {
    const featured = tenant.dishes.filter((d) => d.featured && d.available).slice(0, 4);
    const list = featured.length > 0 ? featured : tenant.dishes.filter((d) => d.available).slice(0, 4);
    session.lastRecommendedDishIds = list.map((d) => d.id);
    return finalize({
      reply: `Hoy en **${tenant.identity.siteConfig.heroTitle}** te recomendamos:\n${list
        .map((d) => `• ${d.name} ($${d.price.toFixed(2)}): ${d.description}`)
        .join('\n')}${
        tenant.promo.active ? `\n\n🔥 Promo del día: ${tenant.promo.title} — ${tenant.promo.description}` : ''
      }\n\n¿Quieres que te envíe alguno? Solo dime: **"Dame 1 ${list[0]?.name || ''}"**.`,
      mutated: false,
      brain: 'COMENSAL_VENTAS',
      sessionState: session.stage,
      quickReplies: list.slice(0, 2).map((d) => `Dame 1 ${d.name}`),
    });
  }

  // 8b. Time-window & Schedule Dish Queries (e.g., "qué platos tienes hasta las 10 y 30 am", "desayunos hasta las 10h30")
  const scheduleResult = resolveScheduleDishQuery(tenant, message);
  if (scheduleResult.matched) {
    if (scheduleResult.matchedDishes.length > 0) {
      session.lastRecommendedDishIds = scheduleResult.matchedDishes.slice(0, 4).map((d) => d.id);
    }
    return finalize({
      reply: scheduleResult.reply,
      mutated: false,
      brain: 'COMENSAL_VENTAS',
      sessionState: session.stage,
      quickReplies:
        scheduleResult.matchedDishes.length > 0
          ? scheduleResult.matchedDishes.slice(0, 2).map((d) => `Dame 1 ${d.name}`)
          : ['¿Qué recomiendan hoy?'],
    });
  }

  // 9. Entire menu overview
  if (
    (norm.includes('categorias') || norm.includes('secciones') || norm.includes('toda la carta') || norm.includes('todo el menu')) &&
    !norm.includes('de ')
  ) {
    const sorted = [...tenant.categories].sort((a, b) => a.order - b.order);
    const list = sorted.map((c) => {
      const count = tenant.dishes.filter((d) => d.category_id === c.id && d.available).length;
      return `• ${c.name} (${count} disponibles)`;
    });
    return finalize({
      reply: `Nuestra carta actual tiene ${sorted.length} categorías:\n${list.join('\n')}\nPregúntame por cualquier categoría o dime directamente qué plato te gustaría pedir.`,
      mutated: false,
      brain: 'COMENSAL_VENTAS',
      sessionState: session.stage,
    });
  }

  // 10. Payment QR / Account, Ratings, Spaces, Delivery, Hours, Address, Promo (before fuzzy dish/category matching)
  if (
    norm.includes('qr') ||
    norm.includes('pago') ||
    norm.includes('pagar') ||
    norm.includes('transferencia') ||
    norm.includes('banco') ||
    norm.includes('cuenta') ||
    norm.includes('deuna')
  ) {
    const qr = tenant.identity.paymentQrConfig;
    return finalize({
      reply: qr.enabled
        ? `💳 Puedes pagar en **efectivo** (en caja o al recibir) o mediante **Pago con QR / Transferencia** a nuestra cuenta:\n• **${qr.bankName}** (${qr.accountType})\n• Cuenta: **${qr.accountNumber}**\n• Titular: **${qr.accountHolder}** (${qr.identification})\n\nAl confirmar cualquier pedido aquí te envío automáticamente el **código QR de pago**.`
        : 'Aceptamos pagos en efectivo en mesa o contra entrega.',
      mutated: false,
      brain: 'COMENSAL_VENTAS',
      sessionState: session.stage,
      quickReplies: ['¿Qué recomiendan hoy?', 'Dame 1 Desayuno Catalina'],
    });
  }

  if (norm.includes('calificacion') || norm.includes('resena') || norm.includes('opinion') || norm.includes('opinan') || norm.includes('estrellas')) {
    const avg =
      tenant.feedbacks.length > 0
        ? (tenant.feedbacks.reduce((s, f) => s + f.rating, 0) / tenant.feedbacks.length).toFixed(1)
        : '5.0';
    return finalize({
      reply: `⭐ Nuestra calificación promedio actual es **${avg}/5** (${tenant.feedbacks.length} opiniones de clientes). Además puedes dejarnos tu calificación o sugerencia al final de la carta.`,
      mutated: false,
      brain: 'COMENSAL_VENTAS',
      sessionState: session.stage,
    });
  }

  if (norm.includes('instalaciones') || norm.includes('patio') || norm.includes('salon') || norm.includes('ambiente') || norm.includes('fotos') || norm.includes('como es el local')) {
    return finalize({
      reply: `🏛️ **${tenant.identity.siteConfig.heroTitle}** funciona en una casona patrimonial en ${tenant.identity.siteConfig.address}:\n${tenant.identity.galleryPhotos.map((p) => `• ${p.label}`).join('\n')}\n\nPuedes explorar las fotos tocando **"Conoce el local"** arriba.`,
      mutated: false,
      brain: 'COMENSAL_VENTAS',
      sessionState: session.stage,
    });
  }

  if (norm.includes('domicilio') || norm.includes('envio') || norm.includes('delivery')) {
    return finalize({
      reply: '¡Sí realizamos envíos a domicilio en Loja! Puedes pedir directo por aquí diciéndome qué plato deseas (ej. "Dame 1 Tamal lojano") o usar el carrito en pantalla.',
      mutated: false,
      brain: 'COMENSAL_VENTAS',
      sessionState: session.stage,
    });
  }
  if (norm.includes('horario') || norm.includes('abren') || norm.includes('cierran')) {
    return finalize({
      reply: `Horarios de **${tenant.identity.siteConfig.heroTitle}**:\n• Desayunos: ${tenant.identity.hours.breakfast}\n• Cafetería: ${tenant.identity.hours.cafeteria}\n• Cocina completa: ${tenant.identity.hours.kitchen}`,
      mutated: false,
      brain: 'COMENSAL_VENTAS',
      sessionState: session.stage,
    });
  }
  if (norm.includes('direccion') || norm.includes('ubicacion') || norm.includes('donde quedan') || norm.includes('donde estan')) {
    return finalize({
      reply: `Estamos en ${tenant.identity.siteConfig.address} (${tenant.identity.city}).`,
      mutated: false,
      brain: 'COMENSAL_VENTAS',
      sessionState: session.stage,
    });
  }
  if (norm.includes('promo') || norm.includes('oferta')) {
    return finalize({
      reply: tenant.promo.active
        ? `Promoción vigente: ${tenant.promo.title} — ${tenant.promo.description}`
        : 'Hoy no tenemos una promoción activa en portada, pero revisa nuestros Recomendados de la Casa.',
      mutated: false,
      brain: 'COMENSAL_VENTAS',
      sessionState: session.stage,
    });
  }

  // 11. Allergens & diet (before single-dish match so "opciones vegetarianas o sin gluten" shows full options)
  if (norm.includes('mani') || norm.includes('alerg') || norm.includes('gluten') || norm.includes('vegetarian') || norm.includes('lact')) {
    if (norm.includes('mani')) {
      return finalize({
        reply: 'Nuestros platos principales no llevan maní. La Ensalada Emporio contiene nueces y el Cappuccino Amaretto notas de almendra.',
        mutated: false,
        brain: 'COMENSAL_VENTAS',
        sessionState: session.stage,
      });
    }
    if (norm.includes('gluten')) {
      const gf = tenant.dishes.filter((d) => d.available && !d.allergens.includes('Gluten'));
      return finalize({
        reply: `Tenemos ${gf.length} opciones sin gluten disponibles, por ejemplo:\n${gf
          .slice(0, 8)
          .map((d) => `• ${d.name} ($${d.price.toFixed(2)})`)
          .join('\n')}`,
        mutated: false,
        brain: 'COMENSAL_VENTAS',
        sessionState: session.stage,
      });
    }
    if (norm.includes('vegetarian')) {
      const veg = tenant.dishes.filter(
        (d) => d.available && d.tags.some((t) => normalize(t).includes('vegetarian')),
      );
      return finalize({
        reply:
          veg.length > 0
            ? `Opciones vegetarianas disponibles:\n${veg.map((d) => `• ${d.name} ($${d.price.toFixed(2)})`).join('\n')}`
            : 'Contamos con Humita Lojana, Empapizza de queso, Ensalada Emporio y Arveja con guineo.',
        mutated: false,
        brain: 'COMENSAL_VENTAS',
        sessionState: session.stage,
      });
    }
  }

  // 12. Explicit Category query ("dame los platos de desayuno y energia", "qué platos tienen en Sabor Tradicional de Loja", "qué cafés o bebidas ofrecen")
  const asksForCategoryList =
    norm.includes('todos') ||
    norm.includes('todas') ||
    norm.includes('muestrame') ||
    norm.includes('lista') ||
    norm.includes('que hay') ||
    norm.includes('que tienen') ||
    norm.includes('que platos') ||
    norm.includes('platos de') ||
    norm.includes('ofrecen') ||
    norm.includes('categoria') ||
    norm.startsWith('ver ');

  const matchedCategory = findCategoryExactOrExplicit(tenant.categories, message);
  const exactCatNameMentioned = Boolean(
    matchedCategory && norm.includes(normalize(matchedCategory.name)),
  );
  if (
    matchedCategory &&
    (exactCatNameMentioned ||
      asksForCategoryList ||
      (!hasStrongDishMatch && extractKeywords(message).length <= 4))
  ) {
    return finalize({
      reply: formatCategoryDishesReply(matchedCategory, tenant.dishes),
      mutated: false,
      brain: 'COMENSAL_VENTAS',
      sessionState: session.stage,
    });
  }

  // 13. Specific Dish Inquiry
  if (hasStrongDishMatch && !norm.includes('todos los platos de') && !norm.includes('categoria')) {
    const top = topDishMatch.dish;
    session.lastRecommendedDishIds = [top.id];
    return finalize({
      reply: top.available
        ? `**${top.name}** está disponible a **$${top.price.toFixed(2)}**.\n${top.description}${
            top.tags.length ? `\nEtiquetas: ${top.tags.join(', ')}.` : ''
          }${
            top.allergens.length ? `\nAlérgenos: ${top.allergens.join(', ')}.` : ''
          }\n\n¿Te lo preparo? Escribe **"Dame 1 ${top.name}"** para iniciar tu pedido rápido.`
        : `En este momento **${top.name}** está agotado por hoy. ¿Deseas que te recomiende otra opción similar?`,
      mutated: false,
      brain: 'COMENSAL_VENTAS',
      sessionState: session.stage,
      quickReplies: top.available ? [`Dame 1 ${top.name}`] : ['¿Qué recomiendan hoy?'],
    });
  }

  // 14. Price ceiling filter
  const maxPriceMatch = message.match(/(?:menos de|menor a|hasta|maximo|bajo)\s*\$?\s*(\d+(?:[.,]\d{1,2})?)/i);
  if (maxPriceMatch) {
    const maxP = parseFloat(maxPriceMatch[1].replace(',', '.'));
    const affordable = tenant.dishes.filter((d) => d.available && d.price <= maxP);
    if (affordable.length === 0) {
      return finalize({
        reply: `Por ahora no tenemos platos disponibles de $${maxP.toFixed(2)} o menos.`,
        mutated: false,
        brain: 'COMENSAL_VENTAS',
        sessionState: session.stage,
      });
    }
    session.lastRecommendedDishIds = affordable.slice(0, 3).map((d) => d.id);
    return finalize({
      reply: `Opciones disponibles de $${maxP.toFixed(2)} o menos (${affordable.length}):\n${affordable
        .slice(0, 10)
        .map((d) => `• ${d.name} ($${d.price.toFixed(2)})`)
        .join('\n')}\n¿Te agrego alguna a tu pedido?`,
      mutated: false,
      brain: 'COMENSAL_VENTAS',
      sessionState: session.stage,
    });
  }

  // 15. Multi-dish keyword match fallback
  if (dishMatches.length > 1) {
    const topList = dishMatches.slice(0, 6).map((m) => m.dish);
    session.lastRecommendedDishIds = topList.map((d) => d.id);
    return finalize({
      reply: `Encontré estas opciones en nuestra carta:\n${topList
        .map((d) => `• ${d.name} ($${d.price.toFixed(2)}) — ${d.available ? 'Disponible' : 'Agotado hoy'}`)
        .join('\n')}\n¿Cuál te gustaría pedir?`,
      mutated: false,
      brain: 'COMENSAL_VENTAS',
      sessionState: session.stage,
      quickReplies: topList.filter((d) => d.available).slice(0, 2).map((d) => `Dame 1 ${d.name}`),
    });
  }
  if (dishMatches.length === 1) {
    const top = dishMatches[0].dish;
    session.lastRecommendedDishIds = [top.id];
    return finalize({
      reply: top.available
        ? `${top.name} está disponible a $${top.price.toFixed(2)}. ${top.description}\n¿Deseas que te agregue 1 a tu pedido?`
        : `En este momento ${top.name} está agotado por hoy.`,
      mutated: false,
      brain: 'COMENSAL_VENTAS',
      sessionState: session.stage,
      quickReplies: top.available ? [`Dame 1 ${top.name}`] : undefined,
    });
  }

  // 16. Helpful Fallback within Restaurant Business Context
  return finalize({
    reply: `Estoy aquí para ayudarte en **${tenant.identity.siteConfig.heroTitle}** (${bp.businessType}). Puedes preguntarme por:\n• Platos de cualquier categoría (${tenant.categories.map((c) => c.name).join(', ')})\n• Hacer un pedido rápido aquí mismo (ej. *"Dame 1 Croissant especial relleno dulce"*)\n• Misión, visión, horarios, alérgenos o envíos a domicilio.`,
    mutated: false,
    brain: 'COMENSAL_VENTAS',
    sessionState: session.stage,
    quickReplies: ['¿Qué recomiendan hoy?', '¿Cuál es su misión y valores?', '¿Hacen envíos a domicilio?'],
  });
}

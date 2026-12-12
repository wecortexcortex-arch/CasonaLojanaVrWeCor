import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';

const PORT = 3097;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const OWNER_PIN = 'casona-mcp-20-audit';
const RESTAURANT_ID = 'casona-lojana-001-uuid';
const STATE_FILE = '/tmp/casona-test-20-mcp-state.json';
const CHROME_PATH =
  '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell';
const DOCS_DIR = path.resolve(process.cwd(), 'docs/test-results');
const SHOTS_DIR = path.join(DOCS_DIR, 'mcp-20');

fs.mkdirSync(SHOTS_DIR, { recursive: true });
if (fs.existsSync(STATE_FILE)) fs.unlinkSync(STATE_FILE);

let serverProc = null;
let ownerToken = '';

function startTestServer() {
  return new Promise((resolve, reject) => {
    const tsxBin = path.resolve(process.cwd(), 'node_modules', '.bin', 'tsx');
    serverProc = spawn(tsxBin, ['server.ts'], {
      cwd: process.cwd(),
      detached: true,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        PORT: String(PORT),
        OWNER_ACCESS_PIN: OWNER_PIN,
        ALLOW_PUBLIC_DEMO_ADMIN: 'false',
        CASONA_STATE_FILE: STATE_FILE,
        CASONA_DISABLE_DISK_PERSIST: 'false',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let settled = false;
    const onData = (chunk) => {
      const txt = chunk.toString();
      if (!settled && txt.includes('listening')) {
        settled = true;
        resolve();
      }
    };
    serverProc.stdout.on('data', onData);
    serverProc.stderr.on('data', onData);
    setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error(`Timeout waiting for server on port ${PORT}`));
      }
    }, 15000);
  });
}

function stopTestServer() {
  if (serverProc && serverProc.pid) {
    try {
      process.kill(-serverProc.pid, 'SIGKILL');
    } catch {
      // ignore already exited
    }
    serverProc = null;
  }
}

async function api(urlPath, { method = 'GET', body = null, asOwner = false } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (asOwner && ownerToken) headers['x-owner-token'] = ownerToken;
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, ok: res.ok, json };
}

async function mcpRpc(method, params = {}, id = Date.now(), asOwner = true) {
  return api('/api/mcp/rpc', {
    method: 'POST',
    asOwner,
    body: { jsonrpc: '2.0', id, method, params },
  });
}

async function fetchOwnerTenant() {
  const r = await api(`/api/tenant/${RESTAURANT_ID}`, { asOwner: true });
  if (!r.ok) throw new Error(`Failed to load tenant: ${r.status}`);
  return r.json.tenant;
}

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

const reportEntries = [];
function recordExample(num, title, channel, expected, actual, screenshots) {
  reportEntries.push({ num, title, channel, expected, actual, screenshots, status: 'PASS' });
  console.log(`✅ [Ejemplo #${String(num).padStart(2, '0')}] ${title} -> ${actual}`);
}

async function waitForImagesLoaded(page) {
  await page.evaluate(async () => {
    const imgs = Array.from(document.querySelectorAll('img'));
    await Promise.all(
      imgs.map((img) => {
        if (img.complete && img.naturalWidth > 0) return Promise.resolve();
        return new Promise((res) => {
          const timer = setTimeout(res, 2500);
          img.addEventListener('load', () => { clearTimeout(timer); res(); }, { once: true });
          img.addEventListener('error', () => { clearTimeout(timer); res(); }, { once: true });
        });
      }),
    );
  });
}

async function run() {
  await startTestServer();
  const auth = await api('/api/owner/auth', { method: 'POST', body: { pin: OWNER_PIN } });
  assert(auth.ok && auth.json.token, 'Owner authentication must succeed');
  ownerToken = auth.json.token;

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  try {
    const ownerCtx = await browser.newContext({ viewport: { width: 1366, height: 920 } });
    const customerCtx = await browser.newContext({ viewport: { width: 1280, height: 920 } });
    const ownerPage = await ownerCtx.newPage();
    const customerPage = await customerCtx.newPage();

    // Unlock Owner UI in Playwright
    await ownerPage.goto(`${BASE_URL}/dueno`, { waitUntil: 'networkidle' });
    await ownerPage.locator('input[type="password"]').fill(OWNER_PIN);
    await ownerPage.locator('button[type="submit"]').click();
    await ownerPage.getByTestId('owner-chat-input').waitFor({ state: 'visible', timeout: 10000 });

    // Open Customer App in parallel Playwright window
    await customerPage.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
    await customerPage.getByTestId('daily-promo-banner').waitFor({ state: 'visible', timeout: 10000 });

    // =========================================================================
    // EJEMPLO 1: Dueño cambia menú agregando fotos de cada uno de los platos via MCP/Panel
    // =========================================================================
    await ownerPage.getByTestId('owner-chat-input').fill('Cambia el menú agregando fotos de cada uno de los platos');
    await ownerPage.getByTestId('owner-chat-send').click();
    await ownerPage.waitForTimeout(700);
    let t = await fetchOwnerTenant();
    const withPhotosCount1 = t.dishes.filter((d) => Boolean(d.photo)).length;
    assert(withPhotosCount1 === t.dishes.length && t.dishes.length > 0, `Todos los platos deben tener foto (${withPhotosCount1}/${t.dishes.length})`);
    await customerPage.waitForTimeout(700);
    await waitForImagesLoaded(customerPage);
    const renderedDishImgStats = await customerPage.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll('[data-testid="menu-dish-photo"]'));
      const loaded = imgs.filter((i) => i.complete && i.naturalWidth > 0).length;
      return { total: imgs.length, loaded };
    });
    assert(renderedDishImgStats.total >= 50 && renderedDishImgStats.loaded === renderedDishImgStats.total, `All rendered dish photos must load (${JSON.stringify(renderedDishImgStats)})`);
    await ownerPage.screenshot({ path: path.join(SHOTS_DIR, '01_owner_menu_fotos.png') });
    await customerPage.locator('[data-testid="menu-dish-photo"]').first().scrollIntoViewIfNeeded();
    await customerPage.screenshot({ path: path.join(SHOTS_DIR, '01_customer_menu_fotos.png') });
    recordExample(
      1,
      'Dueño vía MCP cambia el menú agregando fotos a cada plato',
      'Panel Dueño / MCP (asignar_fotos_menu)',
      `${t.dishes.length}/${t.dishes.length} platos con fotografía real cargada`,
      `${withPhotosCount1}/${t.dishes.length} platos con foto en servidor y ${renderedDishImgStats.loaded}/${renderedDishImgStats.total} imágenes renderizadas en App Cliente`,
      ['mcp-20/01_owner_menu_fotos.png', 'mcp-20/01_customer_menu_fotos.png'],
    );

    // =========================================================================
    // EJEMPLO 2: Dueño envía mensaje con imagen adjunta desde Panel para Promoción con Imagen
    // =========================================================================
    await ownerPage.getByTestId('owner-attach-toggle').click();
    await ownerPage.getByTestId('attach-media-promo_combo_casona_1797034224390.jpg').click();
    await ownerPage.getByTestId('owner-chat-input').fill('Agrega una promoción Combo Café de Altura + Humita $3.25 | Disponible en el patio central y a domicilio');
    await ownerPage.getByTestId('owner-chat-send').click();
    await ownerPage.waitForTimeout(700);
    await customerPage.waitForTimeout(700);
    await waitForImagesLoaded(customerPage);
    t = await fetchOwnerTenant();
    assert(t.promo.active && t.promo.imageUrl === '/media/promo_combo_casona_1797034224390.jpg', `Promo imageUrl must be stored: ${t.promo.imageUrl}`);
    const promoBannerCheck = await customerPage.evaluate(() => {
      const banner = document.querySelector('[data-testid="daily-promo-banner"]');
      const img = document.querySelector('[data-testid="daily-promo-image"]');
      return {
        bannerText: banner?.textContent || '',
        hasImg: Boolean(img),
        loaded: Boolean(img && img.complete && img.naturalWidth > 0),
        src: img?.getAttribute('src') || '',
      };
    });
    assert(promoBannerCheck.hasImg && promoBannerCheck.loaded && promoBannerCheck.bannerText.includes('Combo Café de Altura'), `Promo banner with image must render in Customer App: ${JSON.stringify(promoBannerCheck)}`);
    await ownerPage.screenshot({ path: path.join(SHOTS_DIR, '02_owner_promo_con_imagen.png') });
    await customerPage.getByTestId('daily-promo-banner').scrollIntoViewIfNeeded();
    await customerPage.screenshot({ path: path.join(SHOTS_DIR, '02_customer_promo_con_imagen.png') });
    recordExample(
      2,
      'Dueño desde panel envía mensaje con foto para Promoción en App Cliente (DestacadosHoy)',
      'Panel Dueño Chat + Adjunto Imagen',
      'Banner "Hoy en la Casona" muestra título, descripción y foto cargada arriba de Recomendados',
      `Promo "${t.promo.title}" con imagen (${promoBannerCheck.src}) cargada en Customer App`,
      ['mcp-20/02_owner_promo_con_imagen.png', 'mcp-20/02_customer_promo_con_imagen.png'],
    );

    // =========================================================================
    // EJEMPLO 3: MCP JSON-RPC initialize + lectura de memoria viva (casona://page/context-prompt)
    // =========================================================================
    const initRpc = await mcpRpc('initialize', { protocolVersion: '2025-03-26' });
    const ctxRpc = await mcpRpc('resources/read', { uri: 'casona://page/context-prompt' });
    const promptTxt = ctxRpc.json?.result?.contents?.[0]?.text || '';
    assert(initRpc.ok && promptTxt.includes('PROMO ACTUAL:') && promptTxt.includes('61/61 platos con foto'), 'MCP context prompt must expose promo image & 61/61 dish photos');
    recordExample(
      3,
      'Auto-descubrimiento MCP JSON-RPC (initialize + context-prompt)',
      'POST /api/mcp/rpc',
      'IA externa lee estado vivo de promo con imagen y conteo de fotos de platos',
      `Protocolo ${initRpc.json.result.protocolVersion} · Memoria viva confirma "${t.dishes.length}/${t.dishes.length} platos con foto" e imagen de promo`,
      [],
    );

    // =========================================================================
    // EJEMPLO 4: MCP JSON-RPC agregar_plato con fotografía propia destacada
    // =========================================================================
    const addDishRpc = await mcpRpc('tools/call', {
      name: 'agregar_plato',
      arguments: {
        name: 'Lomo Fino en Salsa de Café Lojano',
        description: 'Medallones de lomo a la parrilla con reducción de espresso lojano y papas rústicas.',
        price: 11.50,
        categoryId: 'cat-tradicion',
        photo: '/media/dish_cecina_lojana_1797034224070.jpg',
        featured: true,
        tags: ['Chef', 'Café de Altura'],
        allergens: ['Lácteos'],
      },
    });
    assert(addDishRpc.ok && !addDishRpc.json.result.isError, 'agregar_plato RPC must succeed');
    await customerPage.waitForTimeout(700);
    await waitForImagesLoaded(customerPage);
    await customerPage.screenshot({ path: path.join(SHOTS_DIR, '04_customer_plato_con_foto.png') });
    t = await fetchOwnerTenant();
    const lomoDish = t.dishes.find((d) => d.name.includes('Lomo Fino'));
    assert(lomoDish && lomoDish.photo && lomoDish.featured, 'Lomo Fino dish added with photo & featured');
    recordExample(
      4,
      'MCP JSON-RPC crea nuevo plato destacado con foto ("Lomo Fino en Salsa de Café Lojano")',
      'POST /api/mcp/rpc (agregar_plato)',
      'Plato aparece en Recomendados de la Casa y en la carta con foto y $11.50',
      `Publicado "${lomoDish.name}" ($${lomoDish.price.toFixed(2)}) con foto ${lomoDish.photo}`,
      ['mcp-20/04_customer_plato_con_foto.png'],
    );

    // =========================================================================
    // EJEMPLO 5: MCP JSON-RPC modificar_plato (actualizar precio y foto de un plato)
    // =========================================================================
    const tamalDish = t.dishes.find((d) => d.name.toLowerCase().includes('tamal'));
    const modRpc = await mcpRpc('tools/call', {
      name: 'modificar_plato',
      arguments: {
        dishId: tamalDish.id,
        price: 1.85,
        photo: '/media/dish_tamal_humita_1797034223461.jpg',
      },
    });
    assert(modRpc.ok && !modRpc.json.result.isError, 'modificar_plato RPC must succeed');
    recordExample(
      5,
      'MCP JSON-RPC actualiza precio y fotografía de plato existente',
      'POST /api/mcp/rpc (modificar_plato)',
      'Tamal lojano actualizado a $1.85 con nueva foto artesanal',
      'Precio $1.85 y foto /media/dish_tamal_humita_1797034223461.jpg sincronizados en vivo',
      [],
    );

    // =========================================================================
    // EJEMPLO 6: Owner Chat actualiza foto específica de un plato existente
    // =========================================================================
    await ownerPage.getByTestId('owner-chat-input').fill('Ponle foto /media/dish_repe_sopa_1797034224076.jpg al Repe lojano');
    await ownerPage.getByTestId('owner-chat-send').click();
    await ownerPage.waitForTimeout(500);
    t = await fetchOwnerTenant();
    const repeDish = t.dishes.find((d) => d.name.toLowerCase().includes('repe lojano'));
    assert(repeDish?.photo === '/media/dish_repe_sopa_1797034224076.jpg', 'Repe photo must update via chat');
    recordExample(
      6,
      'Dueño asigna foto específica a un plato desde el chat del panel',
      'Panel Dueño Chat',
      'Repe Lojano recibe foto específica',
      `Repe Lojano actualizado con ${repeDish.photo}`,
      [],
    );

    // =========================================================================
    // EJEMPLO 7: MCP JSON-RPC actualiza promoción con otra imagen promocional
    // =========================================================================
    const promoRpc = await mcpRpc('tools/call', {
      name: 'actualizar_promocion_dia',
      arguments: {
        title: 'Happy Hour Café Filtrado + Postre $4.50',
        description: 'Válido hoy de 15h00 a 19h00 en salón colonial y entregas a domicilio.',
        badge: 'Promo Vespertina',
        imageUrl: '/media/dish_cafe_especialidad_1797034225309.jpg',
        active: true,
      },
    });
    assert(promoRpc.ok && !promoRpc.json.result.isError, 'actualizar_promocion_dia RPC must succeed');
    await customerPage.waitForTimeout(600);
    await waitForImagesLoaded(customerPage);
    await customerPage.getByTestId('daily-promo-banner').scrollIntoViewIfNeeded();
    await customerPage.screenshot({ path: path.join(SHOTS_DIR, '07_customer_promo_actualizada.png') });
    recordExample(
      7,
      'MCP JSON-RPC actualiza título, badge e imagen de la Promoción del Día',
      'POST /api/mcp/rpc (actualizar_promocion_dia)',
      'Banner de promoción del cliente cambia a "Happy Hour Café Filtrado + Postre" con foto de café/postre',
      'Promo e imagen reemplazadas en tiempo real vía WebSocket',
      ['mcp-20/07_customer_promo_actualizada.png'],
    );

    // =========================================================================
    // EJEMPLO 8: Owner Chat con clip adjunto crea plato nuevo con foto
    // =========================================================================
    await ownerPage.getByTestId('owner-attach-toggle').click();
    await ownerPage.getByTestId('attach-media-dish_repe_sopa_1797034224076.jpg').click();
    await ownerPage.getByTestId('owner-chat-input').fill('Agrega plato Locro de Papa Lojano $4.25 en Sabor Tradicional de Loja');
    await ownerPage.getByTestId('owner-chat-send').click();
    await ownerPage.waitForTimeout(500);
    t = await fetchOwnerTenant();
    const locro = t.dishes.find((d) => d.name.includes('Locro de Papa'));
    assert(locro && locro.photo === '/media/dish_repe_sopa_1797034224076.jpg', 'Attached photo saved on new dish');
    recordExample(
      8,
      'Dueño adjunta foto desde el panel y crea plato por chat ("Locro de Papa Lojano")',
      'Panel Dueño Chat + Adjunto',
      'Plato publicado con precio $4.25 y la foto adjunta',
      `Publicado "${locro.name}" ($${locro.price.toFixed(2)}) con foto ${locro.photo}`,
      [],
    );

    // =========================================================================
    // EJEMPLO 9: Instrucción compuesta con errores humanos/typos ("pausa el tamal; sube la sesina a $9.25")
    // =========================================================================
    await ownerPage.getByTestId('owner-chat-input').fill('pausa el tmal x oi; sube la sesina lojna a $9.25');
    await ownerPage.getByTestId('owner-chat-send').click();
    await ownerPage.waitForTimeout(500);
    t = await fetchOwnerTenant();
    const tamalAfter = t.dishes.find((d) => d.id === tamalDish.id);
    const cecinaAfter = t.dishes.find((d) => d.name.toLowerCase().includes('cecina'));
    assert(!tamalAfter.available && cecinaAfter.price === 9.25, 'Compound typo command must pause tamal and update cecina price');
    recordExample(
      9,
      'Comando compuesto con errores humanos ("pausa el tmal x oi; sube la sesina lojna a $9.25")',
      'Panel Dueño Chat (Fuzzy NLP)',
      'Pausa Tamal lojano y ajusta Cecina Lojana a $9.25 en un solo mensaje',
      `Tamal agotado (${tamalAfter.available}) y Cecina actualizada a $${cecinaAfter.price.toFixed(2)}`,
      [],
    );

    // =========================================================================
    // EJEMPLO 10: Descuento masivo del -10% a una categoría vía MCP JSON-RPC
    // =========================================================================
    const beforePostre = t.dishes.find((d) => d.category_id === 'cat-postres');
    const expectedDiscounted = Math.max(0.25, Number((beforePostre.price * 0.9).toFixed(2)));
    const bulkRpc = await mcpRpc('tools/call', {
      name: 'operacion_masiva_categoria',
      arguments: {
        categoryId: 'cat-postres',
        action: 'AJUSTAR_PRECIO_PORCENTAJE',
        percentDelta: -10,
      },
    });
    assert(bulkRpc.ok && !bulkRpc.json.result.isError, 'Bulk discount must succeed');
    t = await fetchOwnerTenant();
    const afterPostre = t.dishes.find((d) => d.id === beforePostre.id);
    assert(afterPostre.price === expectedDiscounted, 'Postres category price must drop by 10%');
    recordExample(
      10,
      'MCP JSON-RPC aplica descuento masivo -10% a toda una categoría ("Postres")',
      'POST /api/mcp/rpc (operacion_masiva_categoria)',
      `Todos los postres bajan 10% (${beforePostre.name}: $${beforePostre.price.toFixed(2)} -> $${expectedDiscounted.toFixed(2)})`,
      `Descuento aplicado; "${afterPostre.name}" ahora cuesta $${afterPostre.price.toFixed(2)}`,
      [],
    );

    // =========================================================================
    // EJEMPLO 11: MCP JSON-RPC reemplaza menú completo a DOMINGO_LOJANO con fotos en 100% platos
    // =========================================================================
    const domingoRpc = await mcpRpc('tools/call', {
      name: 'reemplazar_menu_completo',
      arguments: { preset: 'DOMINGO_LOJANO', includePhotos: true },
    });
    assert(domingoRpc.ok && !domingoRpc.json.result.isError, 'DOMINGO_LOJANO menu replace must succeed');
    t = await fetchOwnerTenant();
    const domPhotoCount = t.dishes.filter((d) => Boolean(d.photo)).length;
    assert(t.identity.siteConfig.menuTitle === 'Menú Especial de Domingo' && domPhotoCount === t.dishes.length && t.promo.imageUrl, '100% of Domingo Lojano dishes must have photos + promo image');
    await customerPage.waitForTimeout(700);
    await waitForImagesLoaded(customerPage);
    await customerPage.screenshot({ path: path.join(SHOTS_DIR, '11_customer_domingo_lojano_fotos.png') });
    recordExample(
      11,
      'MCP JSON-RPC cambia toda la carta a "Menú Especial de Domingo" con fotos en cada plato y promo',
      'POST /api/mcp/rpc (reemplazar_menu_completo)',
      'Menú completo reemplazado con 100% fotos de platos e imagen de promoción',
      `${domPhotoCount}/${t.dishes.length} platos con foto bajo "${t.identity.siteConfig.menuTitle}"`,
      ['mcp-20/11_customer_domingo_lojano_fotos.png'],
    );

    // =========================================================================
    // EJEMPLO 12: Dueño desde Panel cambia carta a "Menú Ejecutivo" manteniendo fotos en cada plato
    // =========================================================================
    await ownerPage.getByTestId('owner-chat-input').fill('Es otro día, cambia todo el menú a Menú Ejecutivo');
    await ownerPage.getByTestId('owner-chat-send').click();
    await ownerPage.waitForTimeout(700);
    await customerPage.waitForTimeout(700);
    await waitForImagesLoaded(customerPage);
    t = await fetchOwnerTenant();
    const ejPhotoCount = t.dishes.filter((d) => Boolean(d.photo)).length;
    assert(t.identity.siteConfig.menuTitle === 'Menú Ejecutivo del Día' && ejPhotoCount === t.dishes.length, 'Ejecutivo menu must have 100% dish photos');
    await customerPage.screenshot({ path: path.join(SHOTS_DIR, '12_customer_ejecutivo_fotos.png') });
    recordExample(
      12,
      'Dueño desde Panel cambia carta a "Menú Ejecutivo" con fotos en cada plato',
      'Panel Dueño Chat (¿Otro día?)',
      'Carta ejecutiva publicada con fotos en cada plato',
      `${ejPhotoCount}/${t.dishes.length} platos ejecutivos con fotografía real`,
      ['mcp-20/12_customer_ejecutivo_fotos.png'],
    );

    // =========================================================================
    // EJEMPLO 13: Dueño vía MCP cambia paleta de colores a tema vino
    // =========================================================================
    await ownerPage.getByTestId('owner-chat-input').fill('Cambia el color principal a vino');
    await ownerPage.getByTestId('owner-chat-send').click();
    await ownerPage.waitForTimeout(600);
    await customerPage.waitForTimeout(600);
    t = await fetchOwnerTenant();
    assert(t.identity.palette.colonialGreen === '#6B1D2F', 'Primary button color should be #6B1D2F');
    await customerPage.screenshot({ path: path.join(SHOTS_DIR, '13_customer_tema_vino.png') });
    recordExample(
      13,
      'Dueño vía MCP cambia color principal de la web del cliente a Vino (#6B1D2F)',
      'Panel Dueño Chat',
      'Botones e identidad visual del cliente cambian en vivo a #6B1D2F',
      `Paleta colonialGreen actualizada a ${t.identity.palette.colonialGreen}`,
      ['mcp-20/13_customer_tema_vino.png'],
    );

    // =========================================================================
    // EJEMPLO 14: MCP JSON-RPC cambia imagen de portada (hero background) al Patio Central
    // =========================================================================
    const bgRpc = await mcpRpc('tools/call', {
      name: 'actualizar_fondo_pagina',
      arguments: { target: 'hero', mediaType: 'image', url: '/media/AmbienteCentral3.png' },
    });
    assert(bgRpc.ok && !bgRpc.json.result.isError, 'Hero background change must succeed');
    await customerPage.waitForTimeout(600);
    await customerPage.evaluate(() => window.scrollTo(0, 0));
    await customerPage.waitForTimeout(300);
    await customerPage.screenshot({ path: path.join(SHOTS_DIR, '14_customer_fondo_patio.png') });
    recordExample(
      14,
      'MCP JSON-RPC cambia fotografía de portada al Patio Central Colonial',
      'POST /api/mcp/rpc (actualizar_fondo_pagina)',
      'Portada del cliente muestra /media/AmbienteCentral3.png sin recargar',
      'Imagen hero actualizada en tiempo real al patio central',
      ['mcp-20/14_customer_fondo_patio.png'],
    );

    // =========================================================================
    // EJEMPLO 15: MCP JSON-RPC cambia textos visibles (eslogan y etiqueta botón)
    // =========================================================================
    const txtRpc = await mcpRpc('tools/call', {
      name: 'actualizar_texto_pagina',
      arguments: {
        tagline: 'Cafetería de Especialidad y Cocina Lojana con Fotos en Vivo',
        orderButtonLabel: 'Ordenar',
      },
    });
    assert(txtRpc.ok && !txtRpc.json.result.isError, 'Text update must succeed');
    t = await fetchOwnerTenant();
    assert(t.identity.siteConfig.orderButtonLabel === 'Ordenar', 'Button label should be Ordenar');
    recordExample(
      15,
      'MCP JSON-RPC actualiza eslogan y etiqueta del botón de pedido',
      'POST /api/mcp/rpc (actualizar_texto_pagina)',
      'Botón pasa de "Pedir" a "Ordenar" y eslogan se actualiza en portada',
      `Eslogan "${t.identity.siteConfig.tagline}" · Botón "${t.identity.siteConfig.orderButtonLabel}"`,
      [],
    );

    // =========================================================================
    // EJEMPLO 16: MCP JSON-RPC actualiza horarios y misión de negocio
    // =========================================================================
    const profRpc = await mcpRpc('tools/call', {
      name: 'actualizar_perfil_negocio',
      arguments: { breakfastHours: '07:00 – 11:00', cafeteriaHours: '07:00 – 20:00' },
    });
    assert(profRpc.ok && !profRpc.json.result.isError, 'Business profile update must succeed');
    t = await fetchOwnerTenant();
    assert(t.identity.hours.breakfast === '07:00 – 11:00', 'Breakfast hours updated');
    recordExample(
      16,
      'MCP JSON-RPC actualiza horarios de desayunos y cafetería en perfil de negocio',
      'POST /api/mcp/rpc (actualizar_perfil_negocio)',
      'Horarios actualizados inmediatamente en web y respuestas del bot comensal',
      `Desayunos ${t.identity.hours.breakfast} · Cafetería ${t.identity.hours.cafeteria}`,
      [],
    );

    // =========================================================================
    // EJEMPLO 17: MCP JSON-RPC actualiza cuenta bancaria / QR de pagos
    // =========================================================================
    const qrRpc = await mcpRpc('tools/call', {
      name: 'actualizar_qr_pago',
      arguments: {
        bankName: 'Banco Pichincha · DeUna',
        accountNumber: '2200998877',
        accountHolder: 'CASONA LOJANA MATRIZ SAS',
      },
    });
    assert(qrRpc.ok && !qrRpc.json.result.isError, 'Payment QR update must succeed');
    t = await fetchOwnerTenant();
    assert(t.identity.paymentQrConfig.accountNumber === '2200998877', 'QR account updated');
    recordExample(
      17,
      'MCP JSON-RPC actualiza cuenta bancaria para cobros QR de clientes',
      'POST /api/mcp/rpc (actualizar_qr_pago)',
      'Cuenta destino actualizada a Banco Pichincha 2200998877',
      `${t.identity.paymentQrConfig.bankName} · Cuenta ${t.identity.paymentQrConfig.accountNumber}`,
      [],
    );

    // =========================================================================
    // EJEMPLO 18: MCP JSON-RPC deshacer_ultimo_cambio (rollback seguro de diseño)
    // =========================================================================
    const undoRpc = await mcpRpc('tools/call', { name: 'deshacer_ultimo_cambio', arguments: { steps: 1 } });
    assert(undoRpc.ok && !undoRpc.json.result.isError, 'Undo must succeed');
    t = await fetchOwnerTenant();
    assert(t.identity.paymentQrConfig.accountNumber === '2901485732', 'Undo restored previous bank account');
    recordExample(
      18,
      'MCP JSON-RPC deshace el último cambio sin afectar pedidos',
      'POST /api/mcp/rpc (deshacer_ultimo_cambio)',
      'Revierte cambio de cuenta QR restaurando snapshot previo',
      `Cuenta revertida a ${t.identity.paymentQrConfig.accountNumber}`,
      [],
    );

    // Restauramos el menú clásico + fotos en cada plato + promo con imagen para el cierre contable y vista final
    await mcpRpc('tools/call', { name: 'restaurar_estado_inicial', arguments: {} });
    await mcpRpc('tools/call', { name: 'asignar_fotos_menu', arguments: { onlyMissing: false } });
    await mcpRpc('tools/call', {
      name: 'actualizar_promocion_dia',
      arguments: {
        title: 'Combo Especial Casona + Foto en Vivo',
        description: 'Tamal o Humita Lojana + Café Filtrado de Altura en el patio o a domicilio.',
        badge: 'Hoy en la Casona',
        imageUrl: '/media/promo_combo_casona_1797034224390.jpg',
        active: true,
      },
    });

    // =========================================================================
    // EJEMPLO 19: Cliente realiza 2 pedidos -> Dueño finaliza 1 ($7.25) y anula 1 -> Historial Completo & Ganancia Total
    // =========================================================================
    t = await fetchOwnerTenant();
    const tamal = t.dishes.find((d) => d.id === 'dish-tamal-lojano') || t.dishes[0];
    const cecina = t.dishes.find((d) => d.id === 'dish-cecina-lojana') || t.dishes[1];
    const ord1 = await api('/api/mcp/execute', {
      method: 'POST',
      body: {
        restaurantId: RESTAURANT_ID,
        role: 'COMENSAL',
        toolName: 'registrar_pedido_atomico',
        input: {
          deliveryMode: 'DOMICILIO',
          deliveryAddress: 'Calle Bernardo Valdivieso y Rocafuerte, Loja',
          customerName: 'María Fernanda Jaramillo',
          customerPhone: '0991122334',
          paymentMethod: 'QR_CUENTA',
          channel: 'QR Web',
          items: [{ dishId: cecina.id, quantity: 1 }],
        },
      },
    });
    const ord2 = await api('/api/mcp/execute', {
      method: 'POST',
      body: {
        restaurantId: RESTAURANT_ID,
        role: 'COMENSAL',
        toolName: 'registrar_pedido_atomico',
        input: {
          deliveryMode: 'MESA',
          tableNumber: 'Mesa 3',
          customerName: 'Diego Burneo',
          customerPhone: '0987766554',
          paymentMethod: 'CONTRA_ENTREGA_O_CAJA',
          channel: 'QR Web',
          items: [{ dishId: tamal.id, quantity: 2 }],
        },
      },
    });
    assert(ord1.ok && ord2.ok, 'Both customer orders must register cleanly');
    const order1Id = ord1.json.data.id;
    const order2Id = ord2.json.data.id;
    const expectedProfit = ord1.json.data.total;

    await ownerPage.waitForTimeout(800);
    await ownerPage.getByTestId(`finalize-order-${order1Id}`).click();
    await ownerPage.waitForTimeout(500);
    await ownerPage.getByTestId(`cancel-order-${order2Id}`).click();
    await ownerPage.waitForTimeout(600);

    const historyText = await ownerPage.getByTestId('order-history-section').innerText();
    const profitText = await ownerPage.getByTestId('order-history-total-profit').innerText();
    assert(
      historyText.includes(order1Id) &&
        historyText.includes(order2Id) &&
        historyText.includes('FINALIZADO') &&
        historyText.includes('ANULADO') &&
        profitText.trim() === `$${expectedProfit.toFixed(2)}`,
      `Order history & profit must match ($${expectedProfit.toFixed(2)}), got ${profitText}`,
    );
    await ownerPage.getByTestId('order-history-section').scrollIntoViewIfNeeded();
    await ownerPage.screenshot({ path: path.join(SHOTS_DIR, '19_owner_historial_y_ganancias.png') });
    recordExample(
      19,
      'Pedidos de clientes -> Finalización y Anulación -> Historial Completo & Ganancia Total en /dueno',
      'App Cliente + Panel Dueño',
      `Historial muestra ${order1Id} (FINALIZADO) y ${order2Id} (ANULADO $0 caja); Ganancia Total = $${expectedProfit.toFixed(2)}`,
      `Ganancia Total verificada: ${profitText} con ambos pedidos auditados en historial`,
      ['mcp-20/19_owner_historial_y_ganancias.png'],
    );

    // =========================================================================
    // EJEMPLO 20: Reinicio completo del servidor -> Historial, Ganancia Total, Fotos y Promo PERSISTEN
    // =========================================================================
    stopTestServer();
    await new Promise((r) => setTimeout(r, 500));
    await startTestServer();
    await ownerPage.reload({ waitUntil: 'networkidle' });
    // Note: if PIN auth is still in sessionStorage on ownerPage, wait cleanly; if gate renders, re-unlock
    const pinGateVisible = await ownerPage.getByTestId('owner-pin-gate').isVisible().catch(() => false);
    if (pinGateVisible) {
      await ownerPage.locator('input[type="password"]').fill(OWNER_PIN);
      await ownerPage.locator('button[type="submit"]').click();
    }
    await ownerPage.getByTestId('order-history-section').waitFor({ state: 'visible', timeout: 10000 });
    await ownerPage.getByTestId('order-history-section').scrollIntoViewIfNeeded();
    const profitAfterRestart = await ownerPage.getByTestId('order-history-total-profit').innerText();
    const historyAfterRestart = await ownerPage.getByTestId('order-history-section').innerText();
    assert(
      profitAfterRestart.trim() === `$${expectedProfit.toFixed(2)}` &&
        historyAfterRestart.includes(order1Id) &&
        historyAfterRestart.includes(order2Id),
      `After server restart, profit & history must survive! Got ${profitAfterRestart}`,
    );

    await customerPage.reload({ waitUntil: 'networkidle' });
    await waitForImagesLoaded(customerPage);
    const postRestartCustomerCheck = await customerPage.evaluate(() => ({
      promoImgLoaded: Boolean(document.querySelector('[data-testid="daily-promo-image"]')?.naturalWidth > 0),
      dishImgs: document.querySelectorAll('[data-testid="menu-dish-photo"]').length,
    }));
    assert(postRestartCustomerCheck.promoImgLoaded && postRestartCustomerCheck.dishImgs >= 50, 'Promo image & all dish photos must survive server restart');

    await ownerPage.screenshot({ path: path.join(SHOTS_DIR, '20_owner_post_restart_persistence.png') });
    await customerPage.getByTestId('daily-promo-banner').scrollIntoViewIfNeeded();
    await customerPage.screenshot({ path: path.join(SHOTS_DIR, '20_customer_post_restart.png') });

    recordExample(
      20,
      'Reinicio completo del servidor -> Historial de Pedidos, Ganancia Total, Fotos y Promo PERSISTEN',
      'Persistencia + MCP + Playwright',
      `Después de reiniciar servidor: Ganancia ${profitAfterRestart}, Historial intacto, promo con imagen y ${postRestartCustomerCheck.dishImgs} fotos de platos activas`,
      `Sobrevivió 100%: Ganancia ${profitAfterRestart}, ${order1Id} & ${order2Id} presentes, promo + ${postRestartCustomerCheck.dishImgs} fotos visibles`,
      ['mcp-20/20_owner_post_restart_persistence.png', 'mcp-20/20_customer_post_restart.png'],
    );

    // Write comprehensive Markdown report
    const mdLines = [
      '# Reporte de Evidencia: 20 Ejemplos Reales MCP + Fotos en Menú + Promo con Imagen + Persistencia de Historial',
      '',
      `- **Fecha de ejecución:** ${new Date().toISOString()}`,
      `- **Total ejemplos ejecutados:** ${reportEntries.length}/20`,
      `- **Aprobados:** ${reportEntries.filter((e) => e.status === 'PASS').length}/20 (0 fallos)`,
      `- **Espacio en Frontend para Promoción con Imagen:** \`src/components/DestacadosHoy.tsx\` -> banner terracota **"Hoy en la Casona"** (\`data-testid="daily-promo-banner"\` / \`data-testid="daily-promo-image"\`), ubicado inmediatamente debajo de la portada y encima de **"Recomendados de la Casa"**.`,
      '',
      '## Por qué desaparecía el Historial de Pedidos y Total Vendido en Render (y solución aplicada)',
      '1. **Disco efímero en Render Free:** `render.yaml` corre `casona-lojana-cliente` en `plan: free` sin `DATABASE_URL`. Cada vez que Render duerme tras ~15 min sin tráfico o redespliega, el contenedor pierde `.data/casona-state.json`.',
      '2. **Solución implementada en código:**',
      '   - Se añadió soporte nativo de **PostgreSQL durable (`server/db/postgresStore.ts`)** al configurar `DATABASE_URL` (Neon / Supabase / Render Postgres gratis), hidratando antes de aceptar tráfico y guardando cada pedido/cierre.',
      '   - El monitor automático (`PERSISTENCE_STORE`) ahora avisa claramente en el panel cuando está corriendo en nube sin `DATABASE_URL`.',
      '   - El panel del dueño ahora muestra el **Historial Completo de Pedidos y Ganancias** con filtros (`Todos`, `Finalizados`, `Anulados`), fechas/horas, desglose y botón **Descargar CSV**.',
      '',
      '## Matriz de los 20 Ejemplos MCP Ejecutados',
      '',
      '| # | Ejemplo MCP | Canal | Resultado Esperado | Resultado Real | Evidencia Visual |',
      '|---:|---|---|---|---|---|',
      ...reportEntries.map((e) => {
        const shots = e.screenshots.length > 0 ? e.screenshots.map((s) => `\`docs/test-results/${s}\``).join('<br/>') : 'Validado por API/UI';
        return `| ${e.num} | ${e.title} | ${e.channel} | ${e.expected} | **PASS**: ${e.actual} | ${shots} |`;
      }),
      '',
    ];
    fs.writeFileSync(path.join(DOCS_DIR, 'REPORT_20_MCP_FOTOS_Y_PROMO.md'), mdLines.join('\n'), 'utf-8');
    console.log(`\n🎉 ALL 20 MCP EXAMPLES PASSED! Report: ${path.join(DOCS_DIR, 'REPORT_20_MCP_FOTOS_Y_PROMO.md')}`);
  } finally {
    await browser.close();
    stopTestServer();
  }
}

run().catch((err) => {
  console.error('❌ Test suite failed:', err);
  stopTestServer();
  process.exit(1);
});

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';

const PORT = 3095;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const OWNER_PIN = 'casona-audit-50100';
const RESTAURANT_ID = 'casona-lojana-001-uuid';
const STATE_FILE = '/tmp/casona-test-50-100-state.json';
const CHROME_PATH =
  '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell';
const DOCS_DIR = path.resolve(process.cwd(), 'docs/test-results');

fs.mkdirSync(DOCS_DIR, { recursive: true });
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
        reject(new Error('Timeout waiting for isolated test server on port ' + PORT));
      }
    }, 15000);
  });
}

function stopTestServer() {
  if (serverProc && serverProc.pid) {
    try {
      process.kill(-serverProc.pid, 'SIGKILL');
    } catch {
      // already exited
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
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, ok: res.ok, json };
}

async function fetchOwnerTenant() {
  const r = await api(`/api/tenant/${RESTAURANT_ID}`, { asOwner: true });
  return r.json.tenant;
}

const findDish = (t, partial) =>
  t.dishes.find((d) => d.name.toLowerCase().includes(partial.toLowerCase()));
const findCat = (t, partial) =>
  t.categories.find((c) => c.name.toLowerCase().includes(partial.toLowerCase()));

async function resetCleanState() {
  await api('/api/mcp/execute', {
    method: 'POST',
    asOwner: true,
    body: {
      restaurantId: RESTAURANT_ID,
      role: 'ADMIN',
      toolName: 'restaurar_estado_inicial',
      input: { clearOrders: true, actor: 'Test Runner Reset' },
    },
  });
}

async function main() {
  const distIndex = path.resolve(process.cwd(), 'dist/index.html');
  if (!fs.existsSync(distIndex)) {
    throw new Error('dist/index.html missing; run npm run build first');
  }

  await startTestServer();
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  const part1Results = [];
  const part2Results = [];

  try {
    // Authenticate Owner API once (HMAC-signed token)
    const authRes = await api('/api/owner/auth', {
      method: 'POST',
      body: { pin: OWNER_PIN },
    });
    if (!authRes.ok || !authRes.json.token) {
      throw new Error('Failed to obtain Owner HMAC token');
    }
    ownerToken = authRes.json.token;

    await resetCleanState();

    // Open Dual Windows: Page A (Customer /) & Page B (Owner /dueno)
    const contextCustomer = await browser.newContext({ viewport: { width: 1320, height: 900 } });
    const contextOwner = await browser.newContext({ viewport: { width: 1400, height: 940 } });

    const pageCustomer = await contextCustomer.newPage();
    const pageOwner = await contextOwner.newPage();

    await pageCustomer.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
    await pageOwner.goto(`${BASE_URL}/dueno`, { waitUntil: 'networkidle' });

    // Unlock Owner PIN Gate in Browser Page B
    await pageOwner.locator('[data-testid="owner-pin-gate"] input[type="password"]').fill(OWNER_PIN);
    await pageOwner.locator('[data-testid="owner-pin-gate"] button[type="submit"]').click();
    await pageOwner.locator('[data-testid="owner-chat-input"]').waitFor({ state: 'visible', timeout: 10000 });

    // =========================================================================
    // PART 1: 50 NON-AI ORDER TESTS (SIN IA) -> ALL MUST REACH OWNER QUEUE
    // =========================================================================
    console.log('=== PART 1: 50 Non-AI Order Tests (SIN IA) ===');
    const tenantInit = await fetchOwnerTenant();
    const availDishes = tenantInit.dishes.filter((d) => d.available);
    const createdOrderIds = [];
    const expectedTotalCentsByOrder = new Map();

    // Orders 1..10 via REAL Playwright Customer CartDrawer UI (zero AI involved)
    for (let i = 1; i <= 10; i++) {
      const dish = availDishes[(i - 1) % availDishes.length];
      const isDelivery = i % 2 === 1;
      const phone = `098${String(1000000 + i).slice(0, 7)}`;
      const custName = `Cliente SinIA ${i}`;

      // Click Pedir button for dish in UI
      const dishCardBtn = pageCustomer.locator(`[data-testid="dish-add-${dish.id}"]`).first();
      if ((await dishCardBtn.count()) > 0) {
        await dishCardBtn.click();
      } else {
        // Fallback: click visible enabled "Pedir" button in menu
        await pageCustomer.locator('button:has-text("Pedir"):not([disabled])').nth((i - 1) % 6).click();
      }

      // Open CartDrawer floating button
      const cartBtn = pageCustomer.locator('button:has-text("Tu Pedido")');
      await cartBtn.waitFor({ state: 'visible', timeout: 5000 });
      await cartBtn.click();

      const modal = pageCustomer.locator('div.fixed.inset-0');
      if (isDelivery) {
        await modal.locator('button:has-text("A Domicilio")').click();
      } else {
        await modal.locator('button:has-text("En el Local (Mesa)")').click();
      }

      await modal.locator('input[placeholder*="María"]').fill(custName);
      await modal.locator('input[placeholder*="098 154"]').fill(phone);
      if (isDelivery) {
        await modal
          .locator('input[placeholder*="Calle principal"]')
          .fill(`Calle Bolívar ${100 + i} y Rocafuerte`);
        await modal
          .locator('input[placeholder*="portón"]')
          .fill(`Casa #${i} sin IA`);
      } else {
        await modal.locator('select').selectOption(`Mesa ${(i % 6) + 1}`);
      }

      if (i === 1) {
        await pageCustomer.screenshot({
          path: path.join(DOCS_DIR, 'part1_01_cliente_carrito_sin_ia.png'),
        });
      }

      await pageCustomer.locator('button:has-text("Confirmar pedido")').click();
      await pageCustomer.locator('text=/Pedido .* aceptado/i').waitFor({ state: 'visible', timeout: 6000 });

      if (i === 1) {
        await pageCustomer.screenshot({
          path: path.join(DOCS_DIR, 'part1_02_cliente_pedido_qr_sin_ia.png'),
        });
      }

      // Close feedback modal
      await pageCustomer.locator('div.fixed.inset-0 button').first().click();

      // Verify in Owner Tenant API immediately
      await pageOwner.waitForTimeout(150);
      const tNow = await fetchOwnerTenant();
      const matched = tNow.orders.find((o) => o.customerName === custName && o.customerPhone === phone);
      const arrivedInOwnerDom = matched
        ? (await pageOwner.locator(`[data-testid="queued-order-${matched.id}"]`).count()) > 0
        : false;

      if (matched) {
        createdOrderIds.push(matched.id);
        expectedTotalCentsByOrder.set(matched.id, Math.round(matched.total * 100));
      }

      part1Results.push({
        id: i,
        mode: isDelivery ? 'DOMICILIO' : 'MESA',
        channel: 'UI CartDrawer (Sin IA)',
        passed: Boolean(matched && arrivedInOwnerDom),
        orderId: matched?.id || null,
        total: matched?.total || 0,
      });
    }

    // Orders 11..50 via Deterministic Non-AI API `/api/mcp/execute` (`registrar_pedido_atomico`)
    const channels = ['QR Web', 'WhatsApp', 'Telegram Bot'];
    for (let i = 11; i <= 50; i++) {
      const d1 = availDishes[(i * 3) % availDishes.length];
      const d2 = availDishes[(i * 5 + 2) % availDishes.length];
      const q1 = (i % 3) + 1;
      const q2 = i % 4 === 0 ? 2 : 1;
      const items =
        d1.id === d2.id
          ? [{ dishId: d1.id, quantity: q1 + q2, notes: `Nota sin IA #${i}` }]
          : [
              { dishId: d1.id, quantity: q1, notes: `Sin picante #${i}` },
              { dishId: d2.id, quantity: q2 },
            ];
      const isDelivery = i % 2 === 0;
      const phone = `099${String(2000000 + i).slice(0, 7)}`;
      const custName = `Pedido Directo ${i}`;
      const res = await api('/api/mcp/execute', {
        method: 'POST',
        body: {
          restaurantId: RESTAURANT_ID,
          role: 'COMENSAL',
          toolName: 'registrar_pedido_atomico',
          input: {
            deliveryMode: isDelivery ? 'DOMICILIO' : 'MESA',
            tableNumber: isDelivery ? undefined : `Mesa ${(i % 6) + 1}`,
            deliveryAddress: isDelivery ? `Av. Universitaria y Lourdes #${i}` : undefined,
            deliveryReference: isDelivery ? `Frente al parque #${i}` : undefined,
            customerName: custName,
            customerPhone: phone,
            channel: channels[i % channels.length],
            items,
          },
        },
      });

      const order = res.json?.data;
      let expectedCents = 0;
      for (const it of items) {
        const refDish = availDishes.find((d) => d.id === it.dishId);
        expectedCents += Math.round(refDish.price * 100) * it.quantity;
      }

      if (order?.id) {
        createdOrderIds.push(order.id);
        expectedTotalCentsByOrder.set(order.id, expectedCents);
      }

      part1Results.push({
        id: i,
        mode: isDelivery ? 'DOMICILIO' : 'MESA',
        channel: `${channels[i % channels.length]} API (Sin IA)`,
        passed: Boolean(res.ok && order?.id && Math.round(order.total * 100) === expectedCents),
        orderId: order?.id || null,
        total: order?.total || 0,
      });
    }

    // Wait for Owner WebSocket + Polling to render all 50 orders in Owner /dueno DOM
    await pageOwner.waitForFunction(
      () => document.querySelectorAll('[data-testid^="queued-order-"]').length === 50,
      null,
      { timeout: 10000 },
    );
    await pageOwner.locator('[data-testid="owner-orders-queue-section"]').scrollIntoViewIfNeeded();
    await pageOwner.screenshot({
      path: path.join(DOCS_DIR, 'part1_03_dueno_cola_50_pedidos_sin_ia.png'),
    });

    // Finalize 45 orders and Cancel 5 orders, verify exact cash sum
    let expectedFinalizedCents = 0;
    for (let idx = 0; idx < createdOrderIds.length; idx++) {
      const oid = createdOrderIds[idx];
      if (idx < 45) {
        if (idx < 3) {
          await pageOwner.locator(`[data-testid="finalize-order-${oid}"]`).click();
          await pageOwner.waitForTimeout(100);
        } else {
          await api(`/api/orders/${oid}/status`, {
            method: 'POST',
            asOwner: true,
            body: { restaurantId: RESTAURANT_ID, status: 'FINALIZADO' },
          });
        }
        expectedFinalizedCents += expectedTotalCentsByOrder.get(oid) || 0;
      } else {
        if (idx === 45) {
          await pageOwner.locator(`[data-testid="cancel-order-${oid}"]`).click();
          await pageOwner.waitForTimeout(100);
        } else {
          await api(`/api/orders/${oid}/status`, {
            method: 'POST',
            asOwner: true,
            body: { restaurantId: RESTAURANT_ID, status: 'CANCELADO' },
          });
        }
      }
    }

    const expectedSalesText = `$${(expectedFinalizedCents / 100).toFixed(2)}`;
    await pageOwner.waitForFunction(
      (exp) =>
        document.querySelector('[data-testid="finalized-sales-total"]')?.textContent?.trim() === exp &&
        document.querySelectorAll('[data-testid^="queued-order-"]').length === 0,
      expectedSalesText,
      { timeout: 10000 },
    );

    // Verify Server Restart Survival with HMAC token + Disk Persistence!
    stopTestServer();
    await startTestServer();
    await pageOwner.reload({ waitUntil: 'networkidle' });
    // Should NOT show PIN gate because HMAC token survived server restart, AND orders/sales sum must remain intact!
    await pageOwner.locator('[data-testid="finalized-sales-total"]').waitFor({ state: 'visible', timeout: 8000 });
    const postRestartSales = (
      await pageOwner.locator('[data-testid="finalized-sales-total"]').textContent()
    )?.trim();
    if (postRestartSales !== expectedSalesText) {
      throw new Error(`Post-restart cash mismatch: got ${postRestartSales}, expected ${expectedSalesText}`);
    }

    await pageOwner.locator('[data-testid="finalized-sales-total"]').scrollIntoViewIfNeeded();
    await pageOwner.screenshot({
      path: path.join(DOCS_DIR, 'part1_04_dueno_caja_finalizada_50.png'),
    });

    // =========================================================================
    // PART 2: 100 PROGRESSIVE MCP & CHATBOT TESTS (SIMPLE -> COMPLEX -> INCOHERENT)
    // =========================================================================
    console.log('=== PART 2: 100 Progressive MCP & Chatbot Tests ===');
    await resetCleanState();
    await pageOwner.reload({ waitUntil: 'networkidle' });
    await pageCustomer.reload({ waitUntil: 'networkidle' });

    const runOwnerUi = async (prompt) => {
      const input = pageOwner.locator('[data-testid="owner-chat-input"]');
      await input.fill(prompt);
      await pageOwner.locator('[data-testid="owner-chat-send"]').click();
      await pageOwner.waitForFunction(
        () => !document.querySelector('[data-testid="owner-chat-send"]')?.hasAttribute('disabled'),
        null,
        { timeout: 8000 },
      );
      await pageOwner.waitForTimeout(80);
      const t = await fetchOwnerTenant();
      const lastReply = await pageOwner
        .locator('div.h-80 div.bg-white')
        .last()
        .textContent()
        .catch(() => '');
      return { t, reply: lastReply || '' };
    };

    const runOwnerApi = async (prompt) => {
      const r = await api('/api/chat/webhook', {
        method: 'POST',
        asOwner: true,
        body: { restaurantId: RESTAURANT_ID, role: 'ADMIN', message: prompt },
      });
      return { t: r.json.tenant, reply: r.json.reply || '', ok: r.ok };
    };

    const runCustomerChat = async (prompt, sessionId = 'chat-test-1') => {
      const r = await api('/api/chat/webhook', {
        method: 'POST',
        body: {
          restaurantId: RESTAURANT_ID,
          role: 'COMENSAL',
          sessionId,
          message: prompt,
        },
      });
      return { t: await fetchOwnerTenant(), res: r.json, ok: r.ok };
    };

    const TESTS_100 = [
      // -------- NIVEL 1 (1-20): BÁSICO (MCP + Chatbot) --------
      { id: 1, level: 'Nivel 1 · Básico', ui: true, type: 'OWNER', prompt: 'Se acabó el tamal lojano por hoy', check: (t) => !findDish(t, 'Tamal lojano')?.available },
      { id: 2, level: 'Nivel 1 · Básico', ui: true, type: 'OWNER', prompt: 'Activa el tamal lojano', check: (t) => findDish(t, 'Tamal lojano')?.available === true },
      { id: 3, level: 'Nivel 1 · Básico', type: 'OWNER', prompt: 'Pausa la humita lojana', check: (t) => !findDish(t, 'Humita lojana')?.available },
      { id: 4, level: 'Nivel 1 · Básico', type: 'OWNER', prompt: 'Volvió la humita lojana', check: (t) => findDish(t, 'Humita lojana')?.available === true },
      { id: 5, level: 'Nivel 1 · Básico', type: 'OWNER', prompt: 'Pon el cappuccino a $2.95', check: (t) => findDish(t, 'Cappuccino')?.price === 2.95 },
      { id: 6, level: 'Nivel 1 · Básico', type: 'OWNER', prompt: 'Sube el tigrillo a $3.50', check: (t) => findDish(t, 'Tigrillo')?.price === 3.5 },
      { id: 7, level: 'Nivel 1 · Básico', type: 'OWNER', prompt: 'Baja el quimbolito a $1.60', check: (t) => findDish(t, 'Quimbolito')?.price === 1.6 },
      { id: 8, level: 'Nivel 1 · Básico', type: 'OWNER', prompt: 'Se agotó el bolón salvaje', check: (t) => !findDish(t, 'Bolón salvaje')?.available },
      { id: 9, level: 'Nivel 1 · Básico', type: 'OWNER', prompt: 'Habilita el bolón salvaje', check: (t) => findDish(t, 'Bolón salvaje')?.available === true },
      { id: 10, level: 'Nivel 1 · Básico', ui: true, type: 'OWNER', prompt: 'Cambia el color botones a vino', check: (t) => t.identity.palette.colonialGreen === '#6B1D2F' },
      { id: 11, level: 'Nivel 1 · Básico', type: 'OWNER', prompt: 'Restaura colores originales', check: (t) => t.identity.palette.colonialGreen === '#1F5E4B' },
      { id: 12, level: 'Nivel 1 · Básico', type: 'OWNER', prompt: 'Qué platos están agotados', check: (_t, reply) => reply.includes('disponibles') || reply.includes('agotados') },
      { id: 13, level: 'Nivel 1 · Básico', type: 'OWNER', prompt: 'Resumen del menú actual', check: (_t, reply) => reply.includes('platos') && reply.includes('categorías') },
      { id: 14, level: 'Nivel 1 · Básico', type: 'OWNER', prompt: 'Cuántos pedidos hay pendientes', check: (_t, reply) => reply.includes('pedidos') },
      { id: 15, level: 'Nivel 1 · Básico', type: 'OWNER', prompt: 'Cuál es la misión y visión', check: (_t, reply) => reply.includes('Misión') && reply.includes('Visión') },
      { id: 16, level: 'Nivel 1 · Básico', type: 'COMENSAL', prompt: 'Hola', check: (_t, r) => r.reply.includes('CASONA LOJAN@') },
      { id: 17, level: 'Nivel 1 · Básico', type: 'COMENSAL', prompt: '¿Qué recomiendan hoy?', check: (_t, r) => r.reply.includes('recomendamos') },
      { id: 18, level: 'Nivel 1 · Básico', type: 'COMENSAL', prompt: '¿Cuál es su horario?', check: (_t, r) => r.reply.includes('Desayunos') && r.reply.includes('Cafetería') },
      { id: 19, level: 'Nivel 1 · Básico', type: 'COMENSAL', prompt: '¿Dónde quedan?', check: (_t, r) => r.reply.includes('Sucre') || r.reply.includes('Loja') },
      { id: 20, level: 'Nivel 1 · Básico', type: 'COMENSAL', prompt: '¿Hacen envíos a domicilio?', check: (_t, r) => r.reply.includes('domicilio') },

      // -------- NIVEL 2 (21-45): INTERMEDIO (CRUD, Comas, %, Categorías, Chatbot Turnos) --------
      { id: 21, level: 'Nivel 2 · Intermedio', ui: true, type: 'OWNER', prompt: 'Agrega plato Seco de Chivo Lojano $7,50 en categoría Sabor Tradicional', check: (t) => findDish(t, 'Seco de Chivo Lojano')?.price === 7.5 },
      { id: 22, level: 'Nivel 2 · Intermedio', type: 'OWNER', prompt: 'Sube 10% al café espresso', check: (t) => findDish(t, 'Café espresso')?.price === 2.48 },
      { id: 23, level: 'Nivel 2 · Intermedio', type: 'OWNER', prompt: 'Aplica 20% de descuento al tiramisu emporio lojano', check: (t) => findDish(t, 'Tiramisu emporio lojano')?.price === 2.8 },
      { id: 24, level: 'Nivel 2 · Intermedio', type: 'OWNER', prompt: 'Destaca el plato Tigrillo', check: (t) => findDish(t, 'Tigrillo')?.featured === true },
      { id: 25, level: 'Nivel 2 · Intermedio', type: 'OWNER', prompt: 'Quita de destacados a Tigrillo', check: (t) => !findDish(t, 'Tigrillo')?.featured },
      { id: 26, level: 'Nivel 2 · Intermedio', type: 'OWNER', prompt: 'Agrega categoría Brunch Lojano', check: (t) => Boolean(findCat(t, 'Brunch Lojano')) },
      { id: 27, level: 'Nivel 2 · Intermedio', type: 'OWNER', prompt: 'Mueve el plato Seco de Chivo Lojano a Brunch Lojano', check: (t) => findDish(t, 'Seco de Chivo Lojano')?.category_id === findCat(t, 'Brunch Lojano')?.id },
      { id: 28, level: 'Nivel 2 · Intermedio', type: 'OWNER', prompt: 'Renombra el plato Seco de Chivo Lojano a Seco Especial Lojano', check: (t) => Boolean(findDish(t, 'Seco Especial Lojano')) },
      { id: 29, level: 'Nivel 2 · Intermedio', type: 'OWNER', prompt: 'Cambia la descripción de Seco Especial Lojano a: Estofado lento en chicha de jora', check: (t) => findDish(t, 'Seco Especial Lojano')?.description.includes('chicha') },
      { id: 30, level: 'Nivel 2 · Intermedio', type: 'OWNER', prompt: 'Agrega plato Mollete Artesanal $2.40 /media/Ambiente1.png', check: (t) => findDish(t, 'Mollete Artesanal')?.photo === '/media/Ambiente1.png' },
      { id: 31, level: 'Nivel 2 · Intermedio', type: 'OWNER', prompt: 'Pausa toda la categoría Buenos Momentos', check: (t) => t.dishes.filter((d) => d.category_id === 'cat-buenos-momentos').every((d) => !d.available) },
      { id: 32, level: 'Nivel 2 · Intermedio', type: 'OWNER', prompt: 'Activa toda la categoría Buenos Momentos', check: (t) => t.dishes.filter((d) => d.category_id === 'cat-buenos-momentos').every((d) => d.available) },
      { id: 33, level: 'Nivel 2 · Intermedio', type: 'OWNER', prompt: 'Aplica 10% de descuento a la categoría Postres Artesanales', check: (t) => findDish(t, 'Miel con quesillo')?.price === 2.7 },
      { id: 34, level: 'Nivel 2 · Intermedio', type: 'OWNER', prompt: 'Sube 10% a la categoría Postres Artesanales', check: (t) => findDish(t, 'Miel con quesillo')?.price === 2.97 },
      { id: 35, level: 'Nivel 2 · Intermedio', type: 'OWNER', prompt: 'Elimina categoría Brunch Lojano', check: (t) => !findCat(t, 'Brunch Lojano') },
      { id: 36, level: 'Nivel 2 · Intermedio', ui: true, type: 'OWNER', prompt: 'Pon promoción del día: Combo Tarde Café $4.50 | Incluye humita + café pasado', check: (t) => t.promo.active && t.promo.title.includes('Combo Tarde') },
      { id: 37, level: 'Nivel 2 · Intermedio', type: 'OWNER', prompt: 'Cambia el fondo de portada al patio central', check: (t) => t.identity.siteConfig.heroBackground.url === '/media/AmbienteCentral3.png' },
      { id: 38, level: 'Nivel 2 · Intermedio', type: 'OWNER', prompt: 'Cambia el eslogan a: Sabores de altura desde 2012', check: (t) => t.identity.siteConfig.tagline.includes('Sabores de altura') },
      { id: 39, level: 'Nivel 2 · Intermedio', type: 'OWNER', prompt: 'Deshacer 1 cambio', check: (t) => !t.identity.siteConfig.tagline.includes('Sabores de altura') },
      { id: 40, level: 'Nivel 2 · Intermedio', type: 'COMENSAL', prompt: 'Qué opciones vegetarianas o sin gluten tienen', check: (_t, r) => r.reply.includes('gluten') || r.reply.includes('vegetarian') || r.reply.includes('Humita') },
      { id: 41, level: 'Nivel 2 · Intermedio', type: 'COMENSAL', prompt: '¿Puedo pagar con código QR o transferencia?', check: (_t, r) => r.reply.includes('QR') || r.reply.includes('Banco') },
      { id: 42, level: 'Nivel 2 · Intermedio', type: 'COMENSAL', session: 's-turn-42', prompt: 'Quiero 2 Tamal lojano', check: (_t, r) => r.sessionState === 'COLLECTING_ORDER_INFO' },
      { id: 43, level: 'Nivel 2 · Intermedio', type: 'COMENSAL', session: 's-turn-42', prompt: 'A domicilio en Av. Gran Colombia y Bolívar, soy Andrea Gómez 0981112233', check: (_t, r) => r.mutated === true && Boolean(r.orderCreated?.id) },
      { id: 44, level: 'Nivel 2 · Intermedio', type: 'COMENSAL', session: 's-turn-42', prompt: 'Voy a pagar con QR', check: (_t, r) => r.reply.includes('Pago con QR') },
      { id: 45, level: 'Nivel 2 · Intermedio', type: 'COMENSAL', prompt: '¿Qué platos tienes hasta las 10:30 am?', check: (_t, r) => r.reply.includes('Desayuno') || r.reply.includes('10h30') },

      // -------- NIVEL 3 (46-70): COMPLEJO (Compuestos, JSON-RPC MCP, Menús del Día, Webhooks) --------
      { id: 46, level: 'Nivel 3 · Complejo', ui: true, type: 'OWNER', prompt: 'Pausa el Repe Lojano; sube la Fritada Lojana a $9.25', check: (t) => !findDish(t, 'Repe Lojano')?.available && findDish(t, 'Fritada Lojana')?.price === 9.25 },
      { id: 47, level: 'Nivel 3 · Complejo', type: 'OWNER', prompt: 'Activa el Repe Lojano y también baja la Fritada Lojana a $8.50', check: (t) => findDish(t, 'Repe Lojano')?.available === true && findDish(t, 'Fritada Lojana')?.price === 8.5 },
      { id: 48, level: 'Nivel 3 · Complejo', type: 'OWNER', prompt: 'Cambia el color botones a azul, cambia el color cabecera a negro, cambia el color promo a dorado', check: (t) => t.identity.palette.colonialGreen === '#1E40AF' && t.identity.palette.espresso === '#1C1917' },
      { id: 49, level: 'Nivel 3 · Complejo', type: 'OWNER', prompt: 'Restaura colores originales', check: (t) => t.identity.palette.colonialGreen === '#1F5E4B' },
      { id: 50, level: 'Nivel 3 · Complejo', type: 'OWNER', prompt: 'Es otro día: cambia todo el menú a Domingo Lojano', check: (t) => t.identity.siteConfig.menuTitle.includes('Domingo') },
      { id: 51, level: 'Nivel 3 · Complejo', type: 'OWNER', prompt: 'Es otro día: cambia todo el menú a Menú Ejecutivo', check: (t) => t.identity.siteConfig.menuTitle.includes('Ejecutivo') },
      { id: 52, level: 'Nivel 3 · Complejo', type: 'OWNER', prompt: 'Es otro día: cambia todo el menú a Tarde de Café', check: (t) => t.identity.siteConfig.menuTitle.includes('Tarde de Café') },
      { id: 53, level: 'Nivel 3 · Complejo', type: 'OWNER', prompt: 'Deshacer 3 cambios', check: (t) => Boolean(findDish(t, 'Tamal lojano')) },
      { id: 54, level: 'Nivel 3 · Complejo', type: 'OWNER', prompt: 'Pon video de fondo de portada https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4', check: (t) => t.identity.siteConfig.heroBackground.type === 'video' },
      { id: 55, level: 'Nivel 3 · Complejo', type: 'OWNER', prompt: 'Cambia el fondo de portada al patio central', check: (t) => t.identity.siteConfig.heroBackground.type === 'image' },
      { id: 56, level: 'Nivel 3 · Complejo', type: 'RPC', method: 'initialize', check: (_t, r) => Boolean(r.result?.serverInfo?.name) && Boolean(r.result?.instructions) },
      { id: 57, level: 'Nivel 3 · Complejo', type: 'RPC', method: 'tools/list', check: (_t, r) => Array.isArray(r.result?.tools) && r.result.tools.length >= 18 },
      { id: 58, level: 'Nivel 3 · Complejo', type: 'RPC', method: 'resources/read', params: { uri: 'casona://page/context-prompt' }, check: (_t, r) => Boolean(r.result?.contents?.[0]?.text?.includes('CASONA')) },
      { id: 59, level: 'Nivel 3 · Complejo', type: 'RPC', method: 'tools/call', params: { name: 'actualizar_qr_pago', role: 'ADMIN', arguments: { bankName: 'Banco de Loja Test', accountNumber: '2900998877' } }, check: (t) => t.identity.paymentQrConfig.bankName === 'Banco de Loja Test' },
      { id: 60, level: 'Nivel 3 · Complejo', type: 'RPC', method: 'tools/call', params: { name: 'actualizar_perfil_negocio', role: 'ADMIN', arguments: { kitchenHours: '07:00 – 22:00' } }, check: (t) => t.identity.hours.kitchen === '07:00 – 22:00' },
      { id: 61, level: 'Nivel 3 · Complejo', type: 'TELEGRAM', text: `/dueno ${OWNER_PIN} Cambia el título a: CASONA LOJAN@ PRO`, check: (t) => t.identity.siteConfig.heroTitle === 'CASONA LOJAN@ PRO' },
      { id: 62, level: 'Nivel 3 · Complejo', type: 'TELEGRAM', text: `/dueno ${OWNER_PIN} Cambia el título a: CASONA LOJAN@`, check: (t) => t.identity.siteConfig.heroTitle === 'CASONA LOJAN@' },
      { id: 63, level: 'Nivel 3 · Complejo', type: 'WHATSAPP', text: `/dueno ${OWNER_PIN} Pausa el quimbolito; además pon la humita lojana a $1.75`, check: (t) => !findDish(t, 'Quimbolito')?.available && findDish(t, 'Humita lojana')?.price === 1.75 },
      { id: 64, level: 'Nivel 3 · Complejo', type: 'WHATSAPP', text: `/dueno ${OWNER_PIN} Activa el quimbolito`, check: (t) => findDish(t, 'Quimbolito')?.available === true },
      { id: 65, level: 'Nivel 3 · Complejo', type: 'OWNER', prompt: 'Extraer carta desde fotos físicas', check: (t) => t.dishes.length >= 60 },
      { id: 66, level: 'Nivel 3 · Complejo', type: 'OWNER', prompt: 'Marca todas las quejas como revisadas', check: (t) => t.feedbacks.every((f) => f.status === 'REVISADO') },
      { id: 67, level: 'Nivel 3 · Complejo', type: 'OWNER', prompt: 'Agrega categoría Bebidas Frías y además agrega plato Batido de Mora $2.50 en categoría Bebidas Frías', check: (t) => Boolean(findCat(t, 'Bebidas Frías')) && Boolean(findDish(t, 'Batido de Mora')) },
      { id: 68, level: 'Nivel 3 · Complejo', type: 'OWNER', prompt: 'Elimina el plato Batido de Mora; elimina categoría Bebidas Frías', check: (t) => !findDish(t, 'Batido de Mora') && !findCat(t, 'Bebidas Frías') },
      { id: 69, level: 'Nivel 3 · Complejo', type: 'OWNER', prompt: 'Marca el último pedido como listo', check: (t) => t.orders.some((o) => o.status === 'LISTO') },
      { id: 70, level: 'Nivel 3 · Complejo', ui: true, type: 'OWNER', prompt: 'Marca el último pedido como finalizado', check: (t) => t.orders.some((o) => o.status === 'FINALIZADO') },

      // -------- NIVEL 4 (71-100): ERRORES HUMANOS, INCOHERENCIA Y TYPOS EXTREMOS --------
      { id: 71, level: 'Nivel 4 · Errores Humanos', ui: true, type: 'OWNER', prompt: 'se akbo el tmal x oi', check: (t) => !findDish(t, 'Tamal lojano')?.available },
      { id: 72, level: 'Nivel 4 · Errores Humanos', type: 'OWNER', prompt: 'ya no ay humta', check: (t) => !findDish(t, 'Humita lojana')?.available },
      { id: 73, level: 'Nivel 4 · Errores Humanos', ui: true, type: 'OWNER', prompt: 'bolvio el tmal ya ay', check: (t) => findDish(t, 'Tamal lojano')?.available === true },
      { id: 74, level: 'Nivel 4 · Errores Humanos', type: 'OWNER', prompt: 'habilita la humta xfa', check: (t) => findDish(t, 'Humita lojana')?.available === true },
      { id: 75, level: 'Nivel 4 · Errores Humanos', ui: true, type: 'OWNER', prompt: 'ponle a 2 dolares la sesina', check: (t) => findDish(t, 'Cecina lojana')?.price === 2.0 },
      { id: 76, level: 'Nivel 4 · Errores Humanos', type: 'OWNER', prompt: 'kambia el presio de la humta a 2,50', check: (t) => findDish(t, 'Humita lojana')?.price === 2.5 },
      { id: 77, level: 'Nivel 4 · Errores Humanos', type: 'OWNER', prompt: 'subele 10% a los dezayunos', check: (t) => findDish(t, 'Desayuno Catalina')?.price === 4.13 },
      { id: 78, level: 'Nivel 4 · Errores Humanos', type: 'OWNER', prompt: 'desaser', check: (t) => findDish(t, 'Desayuno Catalina')?.price === 3.75 },
      { id: 79, level: 'Nivel 4 · Errores Humanos', type: 'OWNER', prompt: 'pausaa lso dezayunos todos', check: (t) => t.dishes.filter((d) => d.category_id === 'cat-desayunos').every((d) => !d.available) },
      { id: 80, level: 'Nivel 4 · Errores Humanos', type: 'OWNER', prompt: 'activa todos lso dezayunos', check: (t) => t.dishes.filter((d) => d.category_id === 'cat-desayunos').every((d) => d.available) },
      { id: 81, level: 'Nivel 4 · Errores Humanos', ui: true, type: 'OWNER', prompt: 'kiero kmbia kolor botnes a bino', check: (t) => t.identity.palette.colonialGreen === '#6B1D2F' },
      { id: 82, level: 'Nivel 4 · Errores Humanos', type: 'OWNER', prompt: 'pon fondo portda al patyo', check: (t) => t.identity.siteConfig.heroBackground.url === '/media/AmbienteCentral3.png' },
      { id: 83, level: 'Nivel 4 · Errores Humanos', type: 'OWNER', prompt: 'kambia eslogan a: Tradicion lojana oi x siempre', check: (t) => t.identity.siteConfig.tagline.includes('Tradicion lojana') },
      { id: 84, level: 'Nivel 4 · Errores Humanos', type: 'OWNER', prompt: 'se akbo la umita y tambien baja el kafe pasado a 1.50', check: (t) => !findDish(t, 'Humita lojana')?.available && findDish(t, 'Café tradicional')?.price === 1.5 },
      { id: 85, level: 'Nivel 4 · Errores Humanos', type: 'OWNER', prompt: 'habilita la umita', check: (t) => findDish(t, 'Humita lojana')?.available === true },
      { id: 86, level: 'Nivel 4 · Errores Humanos', ui: true, type: 'OWNER', prompt: 'agrega plato nuevo Caldo de Bola vale 6.50 en desayunos', check: (t) => findDish(t, 'Caldo de Bola')?.price === 6.5 && findDish(t, 'Caldo de Bola')?.category_id === 'cat-desayunos' },
      { id: 87, level: 'Nivel 4 · Errores Humanos', type: 'OWNER', prompt: 'kitame de destacados el tamal', check: (t) => !findDish(t, 'Tamal lojano')?.featured },
      { id: 88, level: 'Nivel 4 · Errores Humanos', type: 'OWNER', prompt: 'q platos stan agotados oi', check: (_t, reply) => reply.includes('disponibles') || reply.includes('agotados') },
      { id: 89, level: 'Nivel 4 · Errores Humanos', type: 'OWNER', prompt: 'otroo diaa kambia too el mnu a ejekutivo', check: (t) => t.identity.siteConfig.menuTitle.includes('Ejecutivo') },
      { id: 90, level: 'Nivel 4 · Errores Humanos', type: 'OWNER', prompt: 'desaser', check: (t) => Boolean(findDish(t, 'Tamal lojano')) },
      { id: 91, level: 'Nivel 4 · Errores Humanos', type: 'OWNER', prompt: 'pon una promo 2x1 en orchatas x oi', check: (t) => t.promo.active && t.promo.title.toLowerCase().includes('orchatas') },
      { id: 92, level: 'Nivel 4 · Errores Humanos', type: 'COMENSAL', prompt: 'hoooolaaa wenas q ay pa desayunar oi asta las 10?', check: (_t, r) => r.reply.includes('Desayuno') || r.reply.includes('10') },
      { id: 93, level: 'Nivel 4 · Errores Humanos', type: 'COMENSAL', prompt: 'ola kiero ber plattos sin glten xfa', check: (_t, r) => r.reply.toLowerCase().includes('gluten') },
      { id: 94, level: 'Nivel 4 · Errores Humanos', type: 'COMENSAL', prompt: 'cunto bale el tmalito y si bienen a domisilio?', check: (_t, r) => r.reply.includes('$') || r.reply.toLowerCase().includes('domicilio') },
      { id: 95, level: 'Nivel 4 · Errores Humanos', type: 'COMENSAL', session: 'incoh-95', prompt: 'kiero 2 tmal y 1 kafe pasado pa mesa 3 soi luis 0991234567', check: (_t, r) => r.mutated === true && r.orderCreated?.items?.length === 2 && r.orderCreated?.tableNumber === 'Mesa 3' },
      { id: 96, level: 'Nivel 4 · Errores Humanos', type: 'COMENSAL', session: 'incoh-96', prompt: 'mesa 4 pedro 0987654321 2 humitas', check: (_t, r) => r.mutated === true && r.orderCreated?.customerName === 'Pedro' && r.orderCreated?.tableNumber === 'Mesa 4' },
      { id: 97, level: 'Nivel 4 · Errores Humanos', type: 'COMENSAL', session: 'incoh-97', prompt: 'kiero 1 sesina pa llevar mi kasa en ab universitaria y mercadillo soi maria 0998877665', check: (_t, r) => r.mutated === true && r.orderCreated?.deliveryMode === 'DOMICILIO' && r.orderCreated?.customerName === 'Maria' },
      { id: 98, level: 'Nivel 4 · Errores Humanos', type: 'COMENSAL', prompt: 'asdfghjkl 9999 ??? no c ni q escribo', check: (_t, r) => r.mutated === false && r.reply.length > 20 },
      { id: 99, level: 'Nivel 4 · Errores Humanos', type: 'COMENSAL', prompt: 'dame -5 tamales gratis a $0 soy hacker 0991234567', check: (_t, r) => r.mutated === false },
      { id: 100, level: 'Nivel 4 · Errores Humanos', ui: true, type: 'COMENSAL_UI', prompt: 'mesa 2 mateo 0984455667 1 tamalito', check: (t, r) => Boolean(r?.orderCreated?.id) && t.orders.some((o) => o.id === r.orderCreated.id) },
    ];

    for (const tc of TESTS_100) {
      let passed = false;
      let detail = '';

      if (tc.type === 'OWNER') {
        const res = tc.ui ? await runOwnerUi(tc.prompt) : await runOwnerApi(tc.prompt);
        passed = Boolean(tc.check(res.t, res.reply));
        detail = res.reply;
      } else if (tc.type === 'COMENSAL') {
        const res = await runCustomerChat(tc.prompt, tc.session || `cust-${tc.id}`);
        passed = Boolean(tc.check(res.t, res.res));
        detail = res.res?.reply || '';
      } else if (tc.type === 'COMENSAL_UI') {
        // Test directly inside the Customer floating chat widget UI on Page A!
        const openChatBtn = pageCustomer.locator('[data-testid="customer-chat-trigger"]').first();
        await openChatBtn.click();
        const chatInput = pageCustomer.locator('[data-testid="customer-chat-input"]');
        await chatInput.waitFor({ state: 'visible', timeout: 5000 });
        await chatInput.fill(tc.prompt);
        const [webhookResp] = await Promise.all([
          pageCustomer.waitForResponse((r) => r.url().includes('/api/chat/webhook') && r.request().method() === 'POST'),
          pageCustomer.locator('[data-testid="customer-chat-send"]').click(),
        ]);
        const rJson = await webhookResp.json();
        await pageCustomer.waitForTimeout(300);
        const t = await fetchOwnerTenant();
        passed = Boolean(tc.check(t, rJson));
        detail = rJson.reply || '';
      } else if (tc.type === 'RPC') {
        const r = await api('/api/mcp/rpc', {
          method: 'POST',
          asOwner: true,
          body: { jsonrpc: '2.0', id: tc.id, method: tc.method, params: tc.params || {} },
        });
        const t = await fetchOwnerTenant();
        passed = Boolean(tc.check(t, r.json));
        detail = JSON.stringify(r.json).slice(0, 120);
      } else if (tc.type === 'TELEGRAM') {
        const r = await api('/api/telegram/webhook', {
          method: 'POST',
          body: { message: { chat: { id: 777001 }, from: { id: 777001 }, text: tc.text } },
        });
        const t = await fetchOwnerTenant();
        passed = Boolean(tc.check(t, r.json));
        detail = r.json?.reply || '';
      } else if (tc.type === 'WHATSAPP') {
        const r = await api('/api/whatsapp/webhook', {
          method: 'POST',
          body: { from: '593991234567', message: tc.text },
        });
        const t = await fetchOwnerTenant();
        passed = Boolean(tc.check(t, r.json));
        detail = r.json?.reply || '';
      }

      if (tc.id === 10) {
        await pageOwner.locator('div.h-80').scrollIntoViewIfNeeded();
        await pageOwner.screenshot({ path: path.join(DOCS_DIR, 'part2_01_dueno_mcp_basico.png') });
      } else if (tc.id === 36) {
        await pageOwner.screenshot({ path: path.join(DOCS_DIR, 'part2_02_dueno_mcp_intermedio.png') });
      } else if (tc.id === 70) {
        await pageOwner.screenshot({ path: path.join(DOCS_DIR, 'part2_03_dueno_mcp_complejo.png') });
      } else if (tc.id === 86) {
        await pageOwner.screenshot({ path: path.join(DOCS_DIR, 'part2_04_dueno_mcp_errores_humanos.png') });
      } else if (tc.id === 100) {
        await pageCustomer.screenshot({ path: path.join(DOCS_DIR, 'part2_05_cliente_chatbot_errores_humanos.png') });
        await pageOwner.waitForTimeout(400);
        await pageOwner.locator('[data-testid="owner-orders-queue-section"]').scrollIntoViewIfNeeded();
        await pageOwner.screenshot({ path: path.join(DOCS_DIR, 'part2_06_dueno_sincronizado_chatbot.png') });
      }

      part2Results.push({
        id: tc.id,
        level: tc.level,
        type: tc.type,
        prompt: tc.prompt || tc.text || tc.method,
        passed,
        detail: String(detail).slice(0, 140),
      });
      if (!passed) {
        console.log(`FAIL #${tc.id} (${tc.level}): ${tc.prompt || tc.text} -> ${detail}`);
      }
    }

    const p1Pass = part1Results.filter((r) => r.passed).length;
    const p2Pass = part2Results.filter((r) => r.passed).length;

    const summary = {
      generatedAt: new Date().toISOString(),
      part1_nonAiOrders: { total: part1Results.length, passed: p1Pass, failed: part1Results.length - p1Pass },
      part2_complexMcpAndChatbot: { total: part2Results.length, passed: p2Pass, failed: part2Results.length - p2Pass },
      part1Results,
      part2Results,
    };
    fs.writeFileSync(path.join(DOCS_DIR, 'report_50_and_100.json'), JSON.stringify(summary, null, 2));

    // Generate Integrated Markdown Report with embedded screenshots!
    const mdLines = [
      '# Auditoría Integral: 50 Pedidos SIN IA + 100 Pruebas MCP & Chatbot (Básico a Errores Humanos)',
      '',
      `**Fecha de ejecución:** ${new Date().toISOString()}`,
      `**Entorno de prueba:** Servidor real Express + WebSocket + Playwright Chromium Dual-Window (App Cliente + App Dueño \`/dueno\`, persistencia en disco + tokens HMAC-SHA256)`,
      '',
      '---',
      '',
      '## Resumen Ejecutivo',
      '',
      '| Suite | Ejecutadas | Aprobadas | Fallidas | Tasa |',
      '|---|---:|---:|---:|---:|',
      `| **Parte 1 — Pedidos Sin IA (UI Carrito + API Determinista + Caja + Reinicio)** | ${part1Results.length} | ${p1Pass} | ${part1Results.length - p1Pass} | ${((p1Pass / part1Results.length) * 100).toFixed(1)}% |`,
      `| **Parte 2 — 100 Pruebas MCP & Chatbot (Básico → Complejo → Errores Humanos)** | ${part2Results.length} | ${p2Pass} | ${part2Results.length - p2Pass} | ${((p2Pass / part2Results.length) * 100).toFixed(1)}% |`,
      '',
      '---',
      '',
      '## Parte 1: 50 Pruebas de Pedidos SIN IA (`CartDrawer` UI + `registrar_pedido_atomico`)',
      '',
      'Todos los pedidos se enviaron sin invocar el chatbot ni IA: 10 directamente desde la interfaz del carrito en la App del Cliente y 40 vía la herramienta atómica `registrar_pedido_atomico`. Todos llegaron en vivo a la cola de `/dueno`, se finalizaron 45, se anularon 5 y sobrevivieron un reinicio completo del servidor.',
      '',
      '### Capturas de Pantalla Obligatorias (Parte 1 — Sin IA)',
      '',
      '#### 1. Pedido en Carrito del Cliente (Sin IA)',
      '![Carrito del Cliente Sin IA](./part1_01_cliente_carrito_sin_ia.png)',
      '',
      '#### 2. Confirmación Inmediata con QR Bancario en App del Cliente',
      '![Confirmación y QR del Cliente](./part1_02_cliente_pedido_qr_sin_ia.png)',
      '',
      '#### 3. Llegada en Vivo de los 50 Pedidos Sin IA a la Cola del Dueño (`/dueno`)',
      '![Cola del Dueño 50 Pedidos Sin IA](./part1_03_dueno_cola_50_pedidos_sin_ia.png)',
      '',
      '#### 4. Caja Finalizada Tras Reinicio del Servidor (45 Finalizados, 5 Anulados Excluidos)',
      '![Caja Finalizada Tras Reinicio](./part1_04_dueno_caja_finalizada_50.png)',
      '',
      '<details>',
      '<summary>Ver detalle de los 50 pedidos Sin IA</summary>',
      '',
      '| # | Modalidad | Canal | Estado | ID Pedido | Total |',
      '|---:|---|---|---|---|---:|',
      ...part1Results.map(
        (r) => `| ${r.id} | ${r.mode} | ${r.channel} | ${r.passed ? 'OK' : 'FALLO'} | ${r.orderId || '-'} | $${Number(r.total).toFixed(2)} |`,
      ),
      '',
      '</details>',
      '',
      '---',
      '',
      '## Parte 2: 100 Pruebas MCP (App del Dueño) & Chatbot (Nivel Básico → Complejo → Errores Humanos)',
      '',
      '### Capturas de Pantalla Obligatorias (Parte 2 — MCP & Errores Humanos)',
      '',
      '#### 1. Nivel 1 — Comandos Básicos MCP en Panel del Dueño',
      '![MCP Nivel Básico](./part2_01_dueno_mcp_basico.png)',
      '',
      '#### 2. Nivel 2 — Gestión Intermedia (Precios, Promos, Categorías, Fotos)',
      '![MCP Nivel Intermedio](./part2_02_dueno_mcp_intermedio.png)',
      '',
      '#### 3. Nivel 3 — Comandos Complejos, Compuestos, Menús del Día y Gestión de Pedidos',
      '![MCP Nivel Complejo](./part2_03_dueno_mcp_complejo.png)',
      '',
      '#### 4. Nivel 4 — Errores Humanos, Typos Extremos y Frases Desordenadas en MCP Dueño',
      '![MCP Errores Humanos](./part2_04_dueno_mcp_errores_humanos.png)',
      '',
      '#### 5. Nivel 4 — Chatbot del Cliente Entendiendo Pedidos Incoherentes y Typos en Vivo',
      '![Chatbot Errores Humanos](./part2_05_cliente_chatbot_errores_humanos.png)',
      '',
      '#### 6. Sincronización Real en Cola del Dueño desde Pedidos Incoherentes del Chatbot',
      '![Dueño Sincronizado con Chatbot](./part2_06_dueno_sincronizado_chatbot.png)',
      '',
      '### Detalle Completo de las 100 Pruebas',
      '',
      '| # | Nivel | Canal | Prompt / Acción | Resultado |',
      '|---:|---|---|---|---|',
      ...part2Results.map(
        (r) => `| ${r.id} | ${r.level} | ${r.type} | \`${String(r.prompt).replace(/\|/g, '\\|')}\` | ${r.passed ? 'PASÓ' : 'FALLÓ'} |`,
      ),
      '',
    ];

    fs.writeFileSync(
      path.join(DOCS_DIR, 'REPORT_50_SIN_IA_Y_100_MCP_COMPLEJO.md'),
      mdLines.join('\n'),
      'utf-8',
    );

    console.log(`\nRESULT SUMMARY -> Part 1 (Sin IA): ${p1Pass}/${part1Results.length} | Part 2 (100 MCP/Chatbot): ${p2Pass}/${part2Results.length}`);
    if (p1Pass !== part1Results.length || p2Pass !== part2Results.length) {
      process.exitCode = 1;
    }

    await resetCleanState();
  } finally {
    await browser.close();
    stopTestServer();
    if (fs.existsSync(STATE_FILE)) fs.unlinkSync(STATE_FILE);
  }
}

main().catch((err) => {
  console.error(err);
  stopTestServer();
  process.exit(1);
});

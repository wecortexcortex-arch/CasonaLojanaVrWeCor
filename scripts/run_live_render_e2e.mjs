import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const CUSTOMER_URL = (process.env.CUSTOMER_URL || 'https://casona-lojana-cliente.onrender.com').replace(/\/+$/, '');
const OWNER_URL = (process.env.OWNER_URL || 'https://casona-lojana-dueno.onrender.com').replace(/\/+$/, '');
const API_BASE = (process.env.API_BASE || CUSTOMER_URL).replace(/\/+$/, '');
const OWNER_PIN = (process.env.OWNER_PIN || '').trim();
const RESTAURANT_ID = process.env.RESTAURANT_ID || 'casona-lojana-001-uuid';
const DOCS_DIR = path.resolve(process.cwd(), 'docs/test-results');
const CHROME_PATH =
  process.env.CHROME_PATH ||
  '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell';

fs.mkdirSync(DOCS_DIR, { recursive: true });

async function api(urlPath, { method = 'GET', body = null, ownerToken = '' } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (ownerToken) headers['x-owner-token'] = ownerToken;
  const res = await fetch(`${API_BASE}${urlPath}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(25000),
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

async function main() {
  console.log(`Live Render E2E Check:\n  Customer UI: ${CUSTOMER_URL}\n  Owner UI:    ${OWNER_URL}\n  API Backend: ${API_BASE}`);

  // 1. Check auth status
  const authStatus = await api('/api/owner/auth-status');
  if (!authStatus.ok) {
    throw new Error(`No se pudo consultar /api/owner/auth-status en ${API_BASE} (HTTP ${authStatus.status})`);
  }

  let ownerToken = '';
  if (authStatus.json.pinRequired) {
    if (!OWNER_PIN) {
      throw new Error(
        `El servidor ${API_BASE} exige OWNER_ACCESS_PIN (pinRequired: true). Ejecuta con:\n` +
          `OWNER_PIN="tu_pin_de_render" npm run test:render-e2e`,
      );
    }
    const authRes = await api('/api/owner/auth', { method: 'POST', body: { pin: OWNER_PIN } });
    if (!authRes.ok || !authRes.json.token) {
      throw new Error(`OWNER_PIN inválido en ${API_BASE}: ${authRes.json?.error || authRes.status}`);
    }
    ownerToken = authRes.json.token;
  }

  const browser = await chromium.launch({
    ...(fs.existsSync(CHROME_PATH) ? { executablePath: CHROME_PATH } : {}),
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  let createdOrderId = null;

  try {
    const ctxCustomer = await browser.newContext({ viewport: { width: 1320, height: 900 } });
    const ctxOwner = await browser.newContext({ viewport: { width: 1400, height: 940 } });
    const pageCustomer = await ctxCustomer.newPage();
    const pageOwner = await ctxOwner.newPage();

    // 2. Open both live URLs in real Chromium
    await pageCustomer.goto(`${CUSTOMER_URL}/`, { waitUntil: 'networkidle', timeout: 60000 });
    const targetOwnerUrl = OWNER_URL.includes('?')
      ? OWNER_URL
      : `${OWNER_URL}${OWNER_URL.endsWith('/dueno') ? '' : ''}`;
    await pageOwner.goto(targetOwnerUrl, { waitUntil: 'networkidle', timeout: 60000 });

    if (authStatus.json.pinRequired) {
      const pinGate = pageOwner.locator('[data-testid="owner-pin-gate"]');
      await pinGate.waitFor({ state: 'visible', timeout: 15000 });
      await pinGate.locator('input[type="password"]').fill(OWNER_PIN);
      await pinGate.locator('button[type="submit"]').click();
    }
    await pageOwner.locator('[data-testid="owner-chat-input"]').waitFor({ state: 'visible', timeout: 20000 });

    // 3. Playwright Customer UI -> Place real non-AI CartDrawer order
    const testCustName = `Prueba Live ${Date.now().toString().slice(-4)}`;
    await pageCustomer.locator('button:has-text("Pedir"):not([disabled])').first().click();
    await pageCustomer.locator('button:has-text("Tu Pedido")').click();

    const modal = pageCustomer.locator('div.fixed.inset-0');
    await modal.locator('button:has-text("En el Local (Mesa)")').click();
    await modal.locator('input[placeholder*="María"]').fill(testCustName);
    await modal.locator('input[placeholder*="098 154"]').fill('0981122334');
    await modal.locator('select').selectOption('Mesa 1');
    await modal.locator('button:has-text("Confirmar pedido")').click();
    await modal.locator('text=/Pedido .* aceptado/i').waitFor({ state: 'visible', timeout: 15000 });

    await pageCustomer.screenshot({ path: path.join(DOCS_DIR, 'render_live_01_cliente_pedido.png') });

    // 4. Verify arrival in live Owner Panel DOM
    const tAfterOrder = await api(`/api/tenant/${RESTAURANT_ID}`, { ownerToken });
    const createdOrder = tAfterOrder.json.tenant?.orders?.find((o) => o.customerName === testCustName);
    if (!createdOrder) {
      throw new Error(`El pedido "${testCustName}" no apareció en el backend de ${API_BASE}.`);
    }
    createdOrderId = createdOrder.id;

    await pageOwner.locator(`[data-testid="queued-order-${createdOrderId}"]`).waitFor({
      state: 'visible',
      timeout: 15000,
    });
    await pageOwner.screenshot({ path: path.join(DOCS_DIR, 'render_live_02_dueno_cola_en_vivo.png') });
    console.log(`OK: Pedido ${createdOrderId} llegó en vivo desde ${CUSTOMER_URL} a ${OWNER_URL}`);

    // 5. MCP Owner Command -> Live Customer UI update -> Clean rollback
    const tagTest = `Test MCP Vivo ${Date.now().toString().slice(-4)}`;
    await pageOwner.locator('[data-testid="owner-chat-input"]').fill(`Cambia el eslogan a: ${tagTest}`);
    await pageOwner.locator('[data-testid="owner-chat-send"]').click();
    await pageCustomer.locator(`text=${tagTest}`).waitFor({ state: 'visible', timeout: 15000 });
    await pageCustomer.screenshot({ path: path.join(DOCS_DIR, 'render_live_03_cliente_sync_mcp.png') });
    console.log(`OK: Cambio MCP "${tagTest}" reflejado en vivo en ${CUSTOMER_URL}`);

    // 6. Clean up: undo slogan change & cancel synthetic test order so live cash totals stay clean
    await api('/api/mcp/execute', {
      method: 'POST',
      ownerToken,
      body: { restaurantId: RESTAURANT_ID, role: 'ADMIN', toolName: 'deshacer_ultimo_cambio', input: { steps: 1 } },
    });
    if (createdOrderId) {
      await api(`/api/orders/${createdOrderId}/status`, {
        method: 'POST',
        ownerToken,
        body: { restaurantId: RESTAURANT_ID, status: 'CANCELADO' },
      });
    }
    console.log('Limpieza completada (eslogan restaurado y pedido de prueba anulado).');
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('ERROR E2E LIVE:', err.message);
  process.exit(1);
});

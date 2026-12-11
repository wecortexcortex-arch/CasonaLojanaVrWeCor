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
    signal: AbortSignal.timeout(30000),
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
  console.log(
    `Live Render E2E Check:\n  Customer UI: ${CUSTOMER_URL}\n  Owner UI:    ${OWNER_URL}\n  API Backend: ${API_BASE}`,
  );

  // 1. Check auth status & obtain HMAC owner token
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

  const createdOrderIds = [];
  let mcpMutationsDone = 0;

  try {
    const ctxCustomer = await browser.newContext({ viewport: { width: 1320, height: 900 } });
    const ctxOwner = await browser.newContext({ viewport: { width: 1400, height: 940 } });
    const pageCustomer = await ctxCustomer.newPage();
    const pageOwner = await ctxOwner.newPage();

    // 2. Open both live Render apps in real Chromium
    await pageCustomer.goto(`${CUSTOMER_URL}/`, { waitUntil: 'networkidle', timeout: 60000 });
    await pageOwner.goto(OWNER_URL, { waitUntil: 'networkidle', timeout: 60000 });

    if (authStatus.json.pinRequired) {
      const pinGate = pageOwner.locator('[data-testid="owner-pin-gate"]');
      await pinGate.waitFor({ state: 'visible', timeout: 15000 });
      await pinGate.locator('input[type="password"]').fill(OWNER_PIN);
      await pinGate.locator('button[type="submit"]').click();
    }
    await pageOwner.locator('[data-testid="owner-chat-input"]').waitFor({ state: 'visible', timeout: 20000 });

    const results = [];

    // 3. Playwright Customer UI -> Non-AI Order #1 (En el Local / Mesa)
    const custMesa = `Live Mesa ${Date.now().toString().slice(-4)}`;
    await pageCustomer.locator('button:has-text("Pedir"):not([disabled])').first().click();
    await pageCustomer.locator('button:has-text("Tu Pedido")').click();

    let modal = pageCustomer.locator('div.fixed.inset-0');
    await modal.locator('button:has-text("En el Local (Mesa)")').click();
    await modal.locator('input[placeholder*="María"]').fill(custMesa);
    await modal.locator('input[placeholder*="098 154"]').fill('0981122334');
    await modal.locator('select').selectOption('Mesa 1');
    await modal.locator('button:has-text("Confirmar pedido")').click();
    await modal.locator('text=/Pedido .* aceptado/i').waitFor({ state: 'visible', timeout: 15000 });
    await pageCustomer.screenshot({ path: path.join(DOCS_DIR, 'render_live_01_cliente_pedido.png') });
    await modal.locator('button').first().click();

    // 4. Playwright Customer UI -> Non-AI Order #2 (A Domicilio)
    const custDom = `Live Domicilio ${Date.now().toString().slice(-4)}`;
    await pageCustomer.locator('button:has-text("Pedir"):not([disabled])').nth(1).click();
    await pageCustomer.locator('button:has-text("Tu Pedido")').click();
    modal = pageCustomer.locator('div.fixed.inset-0');
    await modal.locator('button:has-text("A Domicilio")').click();
    await modal.locator('input[placeholder*="María"]').fill(custDom);
    await modal.locator('input[placeholder*="098 154"]').fill('0992233445');
    await modal.locator('input[placeholder*="Calle principal"]').fill('Bolívar 205 y Rocafuerte');
    await modal.locator('input[placeholder*="portón"]').fill('Portón madera');
    await modal.locator('button:has-text("Confirmar pedido")').click();
    await modal.locator('text=/Pedido .* aceptado/i').waitFor({ state: 'visible', timeout: 15000 });
    await modal.locator('button').first().click();

    // 5. Playwright Customer Chatbot -> Order with human typos ("mesa 3 sofia 0987654321 1 tamalito")
    const custBot = `Sofia`;
    await pageCustomer.locator('[data-testid="customer-chat-trigger"]').click();
    const botInput = pageCustomer.locator('[data-testid="customer-chat-input"]');
    await botInput.waitFor({ state: 'visible', timeout: 8000 });
    await botInput.fill('mesa 3 sofia 0987654321 1 tamalito');
    await Promise.all([
      pageCustomer.waitForResponse((r) => r.url().includes('/api/chat/webhook') && r.request().method() === 'POST'),
      pageCustomer.locator('[data-testid="customer-chat-send"]').click(),
    ]);
    await pageCustomer.waitForTimeout(400);
    await pageCustomer.screenshot({ path: path.join(DOCS_DIR, 'render_live_02_cliente_chatbot.png') });

    // 6. Verify ALL 3 Customer orders arrived live in Owner Panel on casona-lojana-dueno.onrender.com!
    const tAfterOrders = await api(`/api/tenant/${RESTAURANT_ID}`, { ownerToken });
    const ordersList = tAfterOrders.json.tenant?.orders || [];
    for (const label of [custMesa, custDom, custBot]) {
      const found = ordersList.find((o) => o.customerName === label && o.status === 'RECIBIDO');
      if (!found) throw new Error(`El pedido "${label}" no apareció en ${API_BASE}`);
      createdOrderIds.push(found.id);
      await pageOwner.locator(`[data-testid="queued-order-${found.id}"]`).waitFor({ state: 'visible', timeout: 15000 });
    }
    await pageOwner.locator('[data-testid="owner-orders-queue-section"]').scrollIntoViewIfNeeded();
    await pageOwner.screenshot({ path: path.join(DOCS_DIR, 'render_live_03_dueno_cola_en_vivo.png') });
    results.push({ test: 'Playwright Customer (Mesa + Domicilio + Chatbot typos) -> Owner Cola Live', passed: true });

    // 7. MCP Owner JSON-RPC 2.0 protocol checks against live Render
    const rpcInit = await api('/api/mcp/rpc', {
      method: 'POST',
      ownerToken,
      body: { jsonrpc: '2.0', id: 1, method: 'initialize' },
    });
    const rpcTools = await api('/api/mcp/rpc', {
      method: 'POST',
      ownerToken,
      body: { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    });
    const rpcPrompt = await api('/api/mcp/rpc', {
      method: 'POST',
      ownerToken,
      body: { jsonrpc: '2.0', id: 3, method: 'resources/read', params: { uri: 'casona://page/context-prompt' } },
    });
    if (!rpcInit.json.result?.serverInfo?.name || (rpcTools.json.result?.tools?.length || 0) < 18 || !rpcPrompt.json.result?.contents?.[0]?.text) {
      throw new Error('MCP JSON-RPC 2.0 falló en Render en vivo');
    }
    results.push({ test: `MCP JSON-RPC 2.0 (initialize + ${rpcTools.json.result.tools.length} tools + context-prompt)`, passed: true });

    // 8. MCP Owner UI Chat (with human typo + live sync back to Customer Playwright browser)
    const tagTest = `Live MCP ${Date.now().toString().slice(-4)}`;
    await pageOwner.locator('[data-testid="owner-chat-input"]').scrollIntoViewIfNeeded();
    await pageOwner.locator('[data-testid="owner-chat-input"]').fill('kiero kmbia kolor botnes a bino');
    await pageOwner.locator('[data-testid="owner-chat-send"]').click();
    await pageOwner.waitForTimeout(800);
    mcpMutationsDone++;

    await pageOwner.locator('[data-testid="owner-chat-input"]').fill(`Cambia el eslogan a: ${tagTest}`);
    await pageOwner.locator('[data-testid="owner-chat-send"]').click();
    mcpMutationsDone++;

    await pageOwner.screenshot({ path: path.join(DOCS_DIR, 'render_live_05_dueno_mcp_chat.png') });

    // Close chatbot overlay to show synced page cleanly
    await pageCustomer.locator('[data-testid="customer-chat-header"] button').last().click().catch(() => {});
    await pageCustomer.locator(`text=${tagTest}`).waitFor({ state: 'visible', timeout: 15000 });
    await pageCustomer.screenshot({ path: path.join(DOCS_DIR, 'render_live_04_cliente_sync_mcp.png') });
    results.push({ test: 'MCP Chat Dueño (typos color + eslogan) -> Sync en vivo en Cliente', passed: true });

    console.log(JSON.stringify({ ok: true, customerUrl: CUSTOMER_URL, ownerUrl: OWNER_URL, createdOrderIds, results }, null, 2));
  } finally {
    // 9. Clean up synthetic mutations & test orders so production stays clean
    if (mcpMutationsDone > 0 && ownerToken) {
      await api('/api/mcp/execute', {
        method: 'POST',
        ownerToken,
        body: { restaurantId: RESTAURANT_ID, role: 'ADMIN', toolName: 'deshacer_ultimo_cambio', input: { steps: mcpMutationsDone } },
      }).catch(() => {});
    }
    for (const oid of createdOrderIds) {
      await api(`/api/orders/${oid}/status`, {
        method: 'POST',
        ownerToken,
        body: { restaurantId: RESTAURANT_ID, status: 'CANCELADO' },
      }).catch(() => {});
    }
    await browser.close();
  }
}

main().catch((err) => {
  console.error('ERROR E2E LIVE:', err.message);
  process.exit(1);
});

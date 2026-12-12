import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { DEFAULT_RESTAURANT_ID, PHYSICAL_MENU_SOURCES } from './server/data/casonaData.ts';
import {
  executeMcpTool,
  getMcpManifest,
  getPageMemory,
  getTenant,
  handleMcpJsonRpc,
  initMcpPersistence,
  isAdminTool,
  isValidRepoMedia,
  persistTenantState,
  processChatWebhook,
  readMcpResource,
  type McpToolName,
} from './server/mcp/mcpServer.ts';
import { getPersistenceDiagnostics } from './server/db/postgresStore.ts';
import {
  evaluateSystemHealth,
  reportServiceOutage,
  resolveIncidentById,
  restoreServiceHealth,
  setWebSocketClientCount,
} from './server/monitoring/healthMonitor.ts';
import type { MonitoredServiceId, Order, Role, TenantState } from './src/types/restaurant.ts';

const isProd = process.env.NODE_ENV === 'production';
const PORT = isProd ? Number(process.env.PORT) || 3000 : 3000;

const ownerSessionTokens = new Set<string>();
const wsIsAdminClient = new WeakMap<WebSocket, boolean>();
const OWNER_TOKEN_MAX_AGE_MS = 1000 * 60 * 60 * 24 * 30; // 30 days

function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getConfiguredOwnerPin(): string {
  return (process.env.OWNER_ACCESS_PIN || process.env.OWNER_ADMIN_KEY || '').trim();
}

function issueSignedOwnerToken(secret: string): string {
  const ts = Date.now().toString(36);
  const nonce = crypto.randomBytes(12).toString('hex');
  const payload = `v1.${ts}.${nonce}`;
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function verifySignedOwnerToken(token: string, secret: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') return false;
  const [, tsB36, nonce, providedSig] = parts;
  if (!tsB36 || !nonce || !providedSig) return false;
  const issuedAt = parseInt(tsB36, 36);
  if (!Number.isFinite(issuedAt) || Date.now() - issuedAt > OWNER_TOKEN_MAX_AGE_MS) {
    return false;
  }
  const payload = `v1.${tsB36}.${nonce}`;
  const expectedSig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return timingSafeEqualStr(providedSig, expectedSig);
}

function isTokenValidForOwner(token: string | undefined): boolean {
  const configuredPin = getConfiguredOwnerPin();
  if (!configuredPin) return true;
  if (!token) return false;
  if (ownerSessionTokens.has(token)) return true;
  if (verifySignedOwnerToken(token, configuredPin)) return true;
  return timingSafeEqualStr(token, configuredPin);
}

function extractRequestToken(req: express.Request): string | undefined {
  const headerToken = req.headers['x-owner-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) return headerToken.trim();
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  if (typeof req.query.token === 'string' && req.query.token.trim()) {
    return req.query.token.trim();
  }
  return undefined;
}

function isOwnerAuthorized(req: express.Request): boolean {
  return isTokenValidForOwner(extractRequestToken(req));
}

function sanitizeTenantForPublic(tenant: TenantState): TenantState {
  if (!getConfiguredOwnerPin()) return tenant;
  return {
    ...tenant,
    orders: [],
    aiSuggestions: [],
    snapshots: [],
    mcpLogs: [],
  };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function normalizeDigits(value: string): string {
  return value.replace(/\D/g, '');
}

function resolveChannelRoleAndMessage(
  rawText: string,
  senderIdentifier: string,
  whitelistEnvVar: string | undefined,
): { role: Role; cleanMessage: string } {
  const trimmed = rawText.trim();
  const configuredOwnerPin = getConfiguredOwnerPin();
  const pin = (process.env.ADMIN_WEBHOOK_PIN || configuredOwnerPin).trim();
  const allowDemoAdmin = process.env.ALLOW_PUBLIC_DEMO_ADMIN !== 'false' && !configuredOwnerPin;
  const whitelist = (whitelistEnvVar || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const normalizedSender = normalizeDigits(senderIdentifier) || senderIdentifier.trim();
  const inWhitelist =
    whitelist.length > 0 &&
    whitelist.some((entry) => {
      const entryDigits = normalizeDigits(entry);
      if (entryDigits && normalizedSender) {
        return normalizedSender.endsWith(entryDigits) || entryDigits.endsWith(normalizedSender);
      }
      return entry === senderIdentifier.trim();
    });

  // Explicit /dueno [PIN] command prefix lets owner switch cleanly from any test phone/chat
  const ownerPrefixMatch = trimmed.match(/^\/?(?:dueno|admin)(?:\s+(\S+))?(?:\s+([\s\S]+))?$/i);
  if (ownerPrefixMatch) {
    const maybePin = ownerPrefixMatch[1] || '';
    const rest = ownerPrefixMatch[2] || '';
    if (pin) {
      if (maybePin && timingSafeEqualStr(maybePin, pin) && rest.trim()) {
        return { role: 'ADMIN', cleanMessage: rest.trim() };
      }
      // Explicitly reject unauthorized /dueno prefix into COMENSAL (which blocks admin intents)
      return { role: 'COMENSAL', cleanMessage: trimmed };
    } else if (inWhitelist || allowDemoAdmin) {
      const combined = [maybePin, rest].filter(Boolean).join(' ').trim();
      if (combined) return { role: 'ADMIN', cleanMessage: combined };
    }
  }

  // Explicit /cliente prefix forces COMENSAL perspective for testing customer flow from same phone
  const clientPrefixMatch = trimmed.match(/^\/?(?:cliente|comensal)\s+([\s\S]+)$/i);
  if (clientPrefixMatch) {
    return { role: 'COMENSAL', cleanMessage: clientPrefixMatch[1].trim() };
  }

  if (inWhitelist) {
    return { role: 'ADMIN', cleanMessage: trimmed };
  }
  if (whitelist.length === 0 && allowDemoAdmin && !pin) {
    return { role: 'ADMIN', cleanMessage: trimmed };
  }

  return { role: 'COMENSAL', cleanMessage: trimmed };
}

async function startServer() {
  await initMcpPersistence();
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.use(['/api', '/mcp'], (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, Accept, Mcp-Session-Id, x-owner-token',
    );
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  function broadcastTenantUpdate(restaurantId: string, reason: string) {
    const tenant = getTenant(restaurantId);
    const pageMemory = getPageMemory(restaurantId);
    const systemHealth = evaluateSystemHealth(restaurantId, tenant);
    const adminPayload = JSON.stringify({
      type: 'TENANT_UPDATED',
      restaurantId,
      reason,
      ownerAuthorized: true,
      tenant,
      pageMemory,
      systemHealth,
    });
    const publicPayload = JSON.stringify({
      type: 'TENANT_UPDATED',
      restaurantId,
      reason,
      ownerAuthorized: false,
      tenant: sanitizeTenantForPublic(tenant),
      pageMemory,
      systemHealth,
    });
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(wsIsAdminClient.get(client) ? adminPayload : publicPayload);
      }
    }
  }

  function broadcastSystemHealth(restaurantId: string) {
    const tenant = getTenant(restaurantId);
    const payload = JSON.stringify({
      type: 'SYSTEM_HEALTH_UPDATED',
      restaurantId,
      systemHealth: evaluateSystemHealth(restaurantId, tenant),
    });
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }
  }

  wss.on('connection', (ws, req) => {
    const urlObj = new URL(req.url || '/ws', 'http://localhost');
    const token = urlObj.searchParams.get('token') || undefined;
    const isAdmin = isTokenValidForOwner(token);
    wsIsAdminClient.set(ws, isAdmin);
    setWebSocketClientCount(DEFAULT_RESTAURANT_ID, wss.clients.size);
    const tenant = getTenant(DEFAULT_RESTAURANT_ID);
    ws.send(
      JSON.stringify({
        type: 'TENANT_SNAPSHOT',
        restaurantId: DEFAULT_RESTAURANT_ID,
        ownerAuthorized: isAdmin,
        tenant: isAdmin ? tenant : sanitizeTenantForPublic(tenant),
        pageMemory: getPageMemory(DEFAULT_RESTAURANT_ID),
        systemHealth: evaluateSystemHealth(DEFAULT_RESTAURANT_ID, tenant),
      }),
    );
    ws.on('close', () => {
      setWebSocketClientCount(DEFAULT_RESTAURANT_ID, wss.clients.size);
    });
  });

  app.get('/media/:filename', (req, res) => {
    const filename = decodeURIComponent(req.params.filename);
    if (!isValidRepoMedia(filename)) {
      res.status(404).json({ error: 'Media asset not found' });
      return;
    }
    const candidates = [
      path.resolve(process.cwd(), filename),
      path.resolve(process.cwd(), 'src', 'assets', 'images', filename),
    ];
    const resolved = candidates.find((candidate) => fs.existsSync(candidate));
    if (!resolved) {
      res.status(404).json({ error: 'Media file missing on disk' });
      return;
    }
    res.sendFile(resolved);
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      restaurantId: DEFAULT_RESTAURANT_ID,
      persistence: getPersistenceDiagnostics(),
    });
  });

  app.get('/api/owner/auth-status', (req, res) => {
    const pinRequired = Boolean(getConfiguredOwnerPin());
    res.json({
      pinRequired,
      authenticated: isOwnerAuthorized(req),
    });
  });

  app.post('/api/owner/auth', (req, res) => {
    const configuredPin = getConfiguredOwnerPin();
    if (!configuredPin) {
      const token = crypto.randomBytes(24).toString('hex');
      ownerSessionTokens.add(token);
      res.json({ ok: true, token, pinRequired: false });
      return;
    }
    const { pin = '' } = req.body as { pin?: string };
    if (typeof pin !== 'string' || !pin || !timingSafeEqualStr(pin, configuredPin)) {
      res.status(401).json({ ok: false, error: 'PIN de dueño incorrecto.' });
      return;
    }
    const token = issueSignedOwnerToken(configuredPin);
    ownerSessionTokens.add(token);
    res.json({ ok: true, token, pinRequired: true });
  });

  // Non-AI Deterministic Health Watchdog endpoints
  app.get('/api/system/health', (req, res) => {
    const restaurantId =
      (typeof req.query.restaurantId === 'string' && req.query.restaurantId) ||
      DEFAULT_RESTAURANT_ID;
    const report = evaluateSystemHealth(restaurantId, getTenant(restaurantId));
    res.json(report);
  });

  app.post('/api/system/incidents/simulate', (req, res) => {
    if (!isOwnerAuthorized(req)) {
      res.status(401).json({ error: 'No autorizado: se requiere acceso del dueño.' });
      return;
    }
    const {
      restaurantId = DEFAULT_RESTAURANT_ID,
      serviceId = 'CHAT_COMENSAL',
      reasonCode = 'MISSING_TOKEN',
      reasonMessage = 'Servicio de Chat Online de Clientes caído: falta de token de autenticación (API key ausente o expirada).',
      suggestedAction = 'Verifica o renueva el token de acceso en configuración del servidor y restaura el servicio.',
      severity = 'CRITICO',
    } = req.body as {
      restaurantId?: string;
      serviceId?: MonitoredServiceId;
      reasonCode?: string;
      reasonMessage?: string;
      suggestedAction?: string;
      severity?: 'CRITICO' | 'ADVERTENCIA';
    };
    reportServiceOutage(restaurantId, serviceId, reasonCode, reasonMessage, suggestedAction, severity);
    broadcastSystemHealth(restaurantId);
    res.json(evaluateSystemHealth(restaurantId, getTenant(restaurantId)));
  });

  app.post('/api/system/incidents/restore', (req, res) => {
    if (!isOwnerAuthorized(req)) {
      res.status(401).json({ error: 'No autorizado: se requiere acceso del dueño.' });
      return;
    }
    const { restaurantId = DEFAULT_RESTAURANT_ID, serviceId = 'CHAT_COMENSAL' } = req.body as {
      restaurantId?: string;
      serviceId?: MonitoredServiceId;
    };
    restoreServiceHealth(restaurantId, serviceId);
    broadcastSystemHealth(restaurantId);
    res.json(evaluateSystemHealth(restaurantId, getTenant(restaurantId)));
  });

  app.post('/api/system/incidents/:incidentId/resolve', (req, res) => {
    if (!isOwnerAuthorized(req)) {
      res.status(401).json({ error: 'No autorizado: se requiere acceso del dueño.' });
      return;
    }
    const { restaurantId = DEFAULT_RESTAURANT_ID } = req.body as { restaurantId?: string };
    resolveIncidentById(restaurantId, req.params.incidentId);
    broadcastSystemHealth(restaurantId);
    res.json(evaluateSystemHealth(restaurantId, getTenant(restaurantId)));
  });

  app.get('/api/chat/health', (_req, res) => {
    const report = evaluateSystemHealth(DEFAULT_RESTAURANT_ID, getTenant(DEFAULT_RESTAURANT_ID));
    const comensalSvc = report.services.find((s) => s.serviceId === 'CHAT_COMENSAL');
    const adminSvc = report.services.find((s) => s.serviceId === 'CHAT_ADMIN_MCP');
    const comensalOnline = comensalSvc?.status !== 'DOWN';
    const adminOnline = adminSvc?.status !== 'DOWN';
    res.json({
      ok: comensalOnline && adminOnline,
      status: comensalOnline ? 'ONLINE' : 'OFFLINE',
      reasonCode: !comensalOnline ? comensalSvc?.reasonCode : 'OK',
      reasonMessage: !comensalOnline ? comensalSvc?.reasonMessage : 'Servicio en línea',
      brains: {
        comensal: comensalOnline ? 'ONLINE' : 'OFFLINE',
        admin: adminOnline ? 'ONLINE' : 'OFFLINE',
      },
      restaurantId: DEFAULT_RESTAURANT_ID,
      timestamp: report.checkedAt,
    });
  });

  app.get('/api/tenant/:restaurantId', (req, res) => {
    const restaurantId = req.params.restaurantId || DEFAULT_RESTAURANT_ID;
    const tenant = getTenant(restaurantId);
    const authorized = isOwnerAuthorized(req);
    res.json({
      ownerAuthorized: authorized,
      pinRequired: Boolean(getConfiguredOwnerPin()),
      tenant: authorized ? tenant : sanitizeTenantForPublic(tenant),
      pageMemory: getPageMemory(restaurantId),
      systemHealth: evaluateSystemHealth(restaurantId, tenant),
      physicalMenuSources: PHYSICAL_MENU_SOURCES,
    });
  });

  // Universal MCP Self-Discovery & JSON-RPC 2.0 endpoints for ANY external AI brain
  app.get('/api/mcp/manifest', (req, res) => {
    const restaurantId =
      (typeof req.query.restaurantId === 'string' && req.query.restaurantId) ||
      DEFAULT_RESTAURANT_ID;
    res.json(getMcpManifest(restaurantId));
  });

  app.get('/api/mcp/resources', (req, res) => {
    const restaurantId =
      (typeof req.query.restaurantId === 'string' && req.query.restaurantId) ||
      DEFAULT_RESTAURANT_ID;
    const uri =
      (typeof req.query.uri === 'string' && req.query.uri) || 'casona://page/full-state';
    if (
      !isOwnerAuthorized(req) &&
      (uri === 'casona://page/full-state' || uri === 'casona://orders/queue')
    ) {
      res.status(401).json({ error: 'No autorizado para leer pedidos privados sin token de dueño.' });
      return;
    }
    const resource = readMcpResource(restaurantId, uri);
    if (!resource) {
      res.status(404).json({ error: `Recurso MCP no encontrado: ${uri}` });
      return;
    }
    res.json(resource);
  });

  app.post('/api/mcp/rpc', (req, res) => {
    const restaurantId =
      (typeof req.query.restaurantId === 'string' && req.query.restaurantId) ||
      DEFAULT_RESTAURANT_ID;
    const outcome = handleMcpJsonRpc(restaurantId, req.body || {}, {
      allowAdmin: isOwnerAuthorized(req),
    });
    if (outcome.mutated) {
      broadcastTenantUpdate(restaurantId, outcome.reason || 'Actualización vía MCP JSON-RPC');
    }
    res.json(outcome.response);
  });

  // Standard MCP Streamable HTTP + SSE endpoint for Claude, ChatGPT MCP Connectors, Cursor & MCP Inspector
  app.get('/mcp', (req, res) => {
    const restaurantId =
      (typeof req.query.restaurantId === 'string' && req.query.restaurantId) ||
      DEFAULT_RESTAURANT_ID;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`event: endpoint\ndata: /api/mcp/rpc?restaurantId=${encodeURIComponent(restaurantId)}\n\n`);
    const heartbeat = setInterval(() => {
      res.write(`: keepalive ${Date.now()}\n\n`);
    }, 25000);
    req.on('close', () => {
      clearInterval(heartbeat);
    });
  });

  app.post('/mcp', (req, res) => {
    const restaurantId =
      (typeof req.query.restaurantId === 'string' && req.query.restaurantId) ||
      DEFAULT_RESTAURANT_ID;
    const body = req.body || {};
    const outcome = handleMcpJsonRpc(restaurantId, body, {
      allowAdmin: isOwnerAuthorized(req),
    });
    if (outcome.mutated) {
      broadcastTenantUpdate(restaurantId, outcome.reason || 'Actualización vía MCP Streamable HTTP');
    }
    if (body.id === undefined && typeof body.method === 'string' && body.method.startsWith('notifications/')) {
      res.status(202).end();
      return;
    }
    res.json(outcome.response);
  });

  // Dynamic OpenAPI 3.1 Schema for ChatGPT Custom GPT Actions
  app.get('/api/openapi.json', (req, res) => {
    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const manifest = getMcpManifest(DEFAULT_RESTAURANT_ID);
    res.json({
      openapi: '3.1.0',
      info: {
        title: 'CASONA LOJAN@ — MCP Page & Restaurant Live Control API',
        version: '2.0.0',
        description:
          'Permite a ChatGPT leer la carta viva, memoria del negocio y ejecutar herramientas MCP para modificar la web del cliente en tiempo real.',
      },
      servers: [{ url: baseUrl }],
      paths: {
        '/api/mcp/manifest': {
          get: {
            operationId: 'getMcpManifest',
            summary: 'Lista recursos y herramientas MCP disponibles.',
            responses: { '200': { description: 'Manifest MCP completo' } },
          },
        },
        '/api/mcp/resources': {
          get: {
            operationId: 'readMcpResource',
            summary: 'Lee un recurso vivo de la página (ej. casona://page/context-prompt, casona://page/full-state).',
            parameters: [
              {
                name: 'uri',
                in: 'query',
                required: false,
                schema: { type: 'string', default: 'casona://page/context-prompt' },
              },
            ],
            responses: { '200': { description: 'Contenido del recurso' } },
          },
        },
        '/api/mcp/execute': {
          post: {
            operationId: 'executeMcpTool',
            summary: 'Ejecuta una herramienta MCP (ADMIN o COMENSAL) sobre la web en tiempo real.',
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['toolName'],
                    properties: {
                      role: { type: 'string', enum: ['ADMIN', 'COMENSAL'], default: 'ADMIN' },
                      toolName: {
                        type: 'string',
                        enum: manifest.tools.map((t) => t.name),
                      },
                      input: { type: 'object', additionalProperties: true },
                    },
                  },
                },
              },
            },
            responses: { '200': { description: 'Resultado de ejecución y estado sincronizado' } },
          },
        },
        '/api/chat/webhook': {
          post: {
            operationId: 'sendChatCommand',
            summary: 'Envía una instrucción en lenguaje natural como ADMIN (Dueño) o COMENSAL (Cliente).',
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['message'],
                    properties: {
                      role: { type: 'string', enum: ['ADMIN', 'COMENSAL'], default: 'ADMIN' },
                      message: { type: 'string' },
                      sessionId: { type: 'string', default: 'chatgpt-action' },
                    },
                  },
                },
              },
            },
            responses: { '200': { description: 'Respuesta del agente y estado actualizado' } },
          },
        },
      },
    });
  });

  app.post('/api/mcp/execute', (req, res) => {
    const {
      restaurantId = DEFAULT_RESTAURANT_ID,
      role = 'COMENSAL',
      toolName,
      input = {},
    } = req.body as {
      restaurantId?: string;
      role?: Role;
      toolName?: McpToolName;
      input?: Record<string, unknown>;
    };

    if (!toolName) {
      res.status(400).json({ success: false, message: 'Acción no especificada.' });
      return;
    }

    const authorized = isOwnerAuthorized(req);
    if ((role === 'ADMIN' || isAdminTool(toolName)) && !authorized) {
      res.status(401).json({
        success: false,
        message: 'No autorizado: acción exclusiva del dueño del local.',
      });
      return;
    }

    const result = executeMcpTool(restaurantId, role, toolName, input);
    if (result.mutated) {
      broadcastTenantUpdate(restaurantId, result.message);
    }
    const tenant = getTenant(restaurantId);
    res.status(result.success ? 200 : 400).json({
      ...result,
      tenant: authorized ? tenant : sanitizeTenantForPublic(tenant),
      pageMemory: getPageMemory(restaurantId),
    });
  });

  app.post('/api/chat/webhook', (req, res) => {
    const {
      restaurantId = DEFAULT_RESTAURANT_ID,
      role = 'COMENSAL',
      message = '',
      attachmentUrl,
      attachmentType,
      sessionId = 'default-web',
    } = req.body as {
      restaurantId?: string;
      role?: Role;
      message?: string;
      attachmentUrl?: string;
      attachmentType?: 'image' | 'video';
      sessionId?: string;
    };

    if (!message.trim()) {
      res.status(400).json({ error: 'Mensaje vacío' });
      return;
    }

    const authorized = isOwnerAuthorized(req);
    if (role === 'ADMIN' && !authorized) {
      res.status(401).json({ error: 'No autorizado: el canal del dueño requiere autenticación.' });
      return;
    }

    // Deterministic Watchdog Guard: block if service is down (e.g., missing token)
    const healthReport = evaluateSystemHealth(restaurantId, getTenant(restaurantId));
    if (role === 'COMENSAL') {
      const comensalSvc = healthReport.services.find((s) => s.serviceId === 'CHAT_COMENSAL');
      if (comensalSvc?.status === 'DOWN') {
        res.status(503).json({
          error: 'Chat Offline',
          reasonCode: comensalSvc.reasonCode,
          reasonMessage: comensalSvc.reasonMessage,
        });
        return;
      }
    } else {
      const adminSvc = healthReport.services.find((s) => s.serviceId === 'CHAT_ADMIN_MCP');
      if (adminSvc?.status === 'DOWN') {
        res.status(503).json({
          error: 'Canal MCP Offline',
          reasonCode: adminSvc.reasonCode,
          reasonMessage: adminSvc.reasonMessage,
        });
        return;
      }
    }

    const chatResult = processChatWebhook(
      restaurantId,
      role,
      message,
      attachmentUrl,
      attachmentType,
      sessionId,
    );
    if (chatResult.mutated) {
      broadcastTenantUpdate(restaurantId, chatResult.reply);
    }
    const tenant = getTenant(restaurantId);
    res.json({
      ...chatResult,
      tenant: authorized ? tenant : sanitizeTenantForPublic(tenant),
      pageMemory: getPageMemory(restaurantId),
    });
  });

  app.post('/api/orders/:orderId/status', (req, res) => {
    if (!isOwnerAuthorized(req)) {
      res.status(401).json({ error: 'No autorizado: solo el dueño puede cambiar estados de pedidos.' });
      return;
    }
    const { restaurantId = DEFAULT_RESTAURANT_ID, status } = req.body as {
      restaurantId?: string;
      status: Order['status'];
    };
    const validStatuses: Order['status'][] = [
      'RECIBIDO',
      'EN_PREPARACION',
      'LISTO',
      'FINALIZADO',
      'CANCELADO',
    ];
    if (!validStatuses.includes(status)) {
      res.status(400).json({ error: 'Estado de pedido inválido' });
      return;
    }
    const tenant = getTenant(restaurantId);
    const order = tenant.orders.find((o) => o.id === req.params.orderId);
    if (!order) {
      res.status(404).json({ error: 'Pedido no encontrado' });
      return;
    }
    if (order.status === 'FINALIZADO' || order.status === 'CANCELADO') {
      res.status(409).json({
        error: `El pedido ${order.id} ya fue cerrado como ${order.status} y no puede alterarse para proteger la caja.`,
      });
      return;
    }
    order.status = status;
    if (status === 'FINALIZADO' && !order.finalizedAt) {
      order.finalizedAt = new Date().toISOString();
    }
    persistTenantState(restaurantId);
    broadcastTenantUpdate(restaurantId, `Pedido ${order.id} → ${status}`);
    res.json({ ok: true, order, tenant });
  });

  app.post('/api/suggestions/:suggestionId/resolve', (req, res) => {
    if (!isOwnerAuthorized(req)) {
      res.status(401).json({ error: 'No autorizado' });
      return;
    }
    const { restaurantId = DEFAULT_RESTAURANT_ID } = req.body as {
      restaurantId?: string;
    };
    const tenant = getTenant(restaurantId);
    const sug = tenant.aiSuggestions.find((s) => s.id === req.params.suggestionId);
    if (!sug) {
      res.status(404).json({ error: 'Sugerencia no encontrada' });
      return;
    }
    sug.resolved = true;
    persistTenantState(restaurantId);
    broadcastTenantUpdate(restaurantId, `Alerta IA atendida: ${sug.title}`);
    res.json({ ok: true, suggestion: sug, tenant });
  });

  app.post('/api/suggestions/simulate', (req, res) => {
    if (!isOwnerAuthorized(req)) {
      res.status(401).json({ error: 'No autorizado' });
      return;
    }
    const { restaurantId = DEFAULT_RESTAURANT_ID, dishName } = req.body as {
      restaurantId?: string;
      dishName?: string;
    };
    const tenant = getTenant(restaurantId);
    const targetName = (dishName || 'Tamal lojano').toLowerCase();
    const dish =
      tenant.dishes.find((d) => d.available && d.name.toLowerCase().includes(targetName)) ||
      tenant.dishes.find((d) => d.available) ||
      tenant.dishes[0];

    if (!dish) {
      res.status(400).json({ error: 'No hay platos disponibles para monitorear.' });
      return;
    }

    const suggestion = {
      id: `ai-sug-${Date.now()}`,
      severity: 'URGENTE' as const,
      title: `Posible agotamiento: ${dish.name}`,
      message: `La IA detectó alta salida en cocina y te avisa por la app y WhatsApp: parece que se acabó "${dish.name}". ¿Deseas ocultarlo en la carta del cliente ahora?`,
      actionLabel: `Ocultar "${dish.name}" ahora`,
      toolName: 'pausar_o_activar_plato',
      toolInput: { dishId: dish.id, available: false, actor: 'Alerta IA WhatsApp' },
      resolved: false,
      createdAt: new Date().toISOString(),
    };

    tenant.aiSuggestions.unshift(suggestion);
    persistTenantState(restaurantId);
    broadcastTenantUpdate(restaurantId, suggestion.title);
    res.json({ ok: true, suggestion, tenant });
  });

  app.post('/api/feedback/:feedbackId/status', (req, res) => {
    if (!isOwnerAuthorized(req)) {
      res.status(401).json({ error: 'No autorizado' });
      return;
    }
    const { restaurantId = DEFAULT_RESTAURANT_ID, status } = req.body as {
      restaurantId?: string;
      status: 'NUEVO' | 'REVISADO';
    };
    const tenant = getTenant(restaurantId);
    const fb = tenant.feedbacks.find((f) => f.id === req.params.feedbackId);
    if (!fb) {
      res.status(404).json({ error: 'Comentario no encontrado' });
      return;
    }
    fb.status = status;
    persistTenantState(restaurantId);
    broadcastTenantUpdate(restaurantId, `Feedback ${fb.id} marcado como ${status}`);
    res.json({ ok: true, feedback: fb, tenant });
  });

  // Native Telegram Bot Webhook (connect via setWebhook -> https://<cloud-url>/api/telegram/webhook)
  app.post('/api/telegram/webhook', async (req, res) => {
    const restaurantId =
      (typeof req.query.restaurantId === 'string' && req.query.restaurantId) ||
      DEFAULT_RESTAURANT_ID;
    const update = req.body as {
      message?: {
        chat?: { id?: number | string };
        from?: { id?: number | string; username?: string; first_name?: string };
        text?: string;
        caption?: string;
      };
      edited_message?: {
        chat?: { id?: number | string };
        from?: { id?: number | string };
        text?: string;
        caption?: string;
      };
    };

    const msgObj = update?.message || update?.edited_message;
    const chatId = msgObj?.chat?.id ? String(msgObj.chat.id) : '';
    const fromId = msgObj?.from?.id ? String(msgObj.from.id) : chatId;
    const rawText = (msgObj?.text || msgObj?.caption || '').trim();

    if (!chatId || !rawText) {
      res.status(200).json({ ok: true, ignored: true });
      return;
    }

    if (rawText === '/start' || rawText === '/id') {
      const helpReply =
        `CASONA LOJAN@ conectado.\n` +
        `Tu Chat ID de Telegram es: ${chatId}\n` +
        `• Envía comandos de dueño (ej. "Se acabó el tamal lojano por hoy" o "/dueno Cambia el color principal a vino").\n` +
        `• Para probar como cliente escribe: "/cliente quiero ver los desayunos".`;
      if (process.env.TELEGRAM_BOT_TOKEN) {
        fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chatId, text: helpReply }),
        }).catch(() => {});
      }
      res.json({ ok: true, chatId, reply: helpReply });
      return;
    }

    const { role, cleanMessage } = resolveChannelRoleAndMessage(
      rawText,
      fromId,
      process.env.ADMIN_TELEGRAM_IDS,
    );

    const chatResult = processChatWebhook(
      restaurantId,
      role,
      cleanMessage,
      undefined,
      undefined,
      `telegram-${chatId}`,
    );

    if (chatResult.mutated) {
      broadcastTenantUpdate(restaurantId, chatResult.reply);
    }

    if (process.env.TELEGRAM_BOT_TOKEN) {
      try {
        await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chatId, text: chatResult.reply }),
        });
      } catch {
        // Non-fatal if Telegram API is unreachable in local tests
      }
    }

    res.json({ ok: true, role, chatId, ...chatResult });
  });

  // Native WhatsApp Webhook (supports Meta Cloud API verification + Twilio / Meta incoming messages)
  app.get('/api/whatsapp/webhook', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    const expectedToken = process.env.WHATSAPP_VERIFY_TOKEN || 'casona-verify-token';
    if (mode === 'subscribe' && token === expectedToken && typeof challenge === 'string') {
      res.status(200).send(challenge);
      return;
    }
    res.status(403).send('Verification failed');
  });

  app.post('/api/whatsapp/webhook', async (req, res) => {
    const restaurantId =
      (typeof req.query.restaurantId === 'string' && req.query.restaurantId) ||
      DEFAULT_RESTAURANT_ID;
    const body = req.body as Record<string, unknown>;

    // Detect Twilio WhatsApp vs Meta Cloud API payload
    const isTwilio = typeof body.Body === 'string' && typeof body.From === 'string';
    let senderPhone = '';
    let rawText = '';

    if (isTwilio) {
      senderPhone = String(body.From || '');
      rawText = String(body.Body || '').trim();
    } else {
      const entry = (body.entry as Array<Record<string, unknown>> | undefined)?.[0];
      const changes = (entry?.changes as Array<Record<string, unknown>> | undefined)?.[0];
      const value = changes?.value as Record<string, unknown> | undefined;
      const messages = value?.messages as Array<Record<string, unknown>> | undefined;
      const firstMsg = messages?.[0];
      senderPhone = String(firstMsg?.from || body.from || 'whatsapp-user');
      rawText = String(
        (firstMsg?.text as Record<string, unknown> | undefined)?.body || body.message || '',
      ).trim();
    }

    if (!rawText) {
      res.status(200).json({ ok: true, ignored: true });
      return;
    }

    const { role, cleanMessage } = resolveChannelRoleAndMessage(
      rawText,
      senderPhone,
      process.env.ADMIN_PHONE_WHITELIST,
    );

    const chatResult = processChatWebhook(
      restaurantId,
      role,
      cleanMessage,
      undefined,
      undefined,
      `whatsapp-${normalizeDigits(senderPhone) || senderPhone}`,
    );

    if (chatResult.mutated) {
      broadcastTenantUpdate(restaurantId, chatResult.reply);
    }

    // Optional Meta Cloud API outbound reply
    if (
      !isTwilio &&
      process.env.WHATSAPP_ACCESS_TOKEN &&
      process.env.WHATSAPP_PHONE_NUMBER_ID &&
      senderPhone
    ) {
      try {
        await fetch(
          `https://graph.facebook.com/v21.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              messaging_product: 'whatsapp',
              to: senderPhone,
              type: 'text',
              text: { body: chatResult.reply },
            }),
          },
        );
      } catch {
        // Non-fatal if WhatsApp Graph API is unreachable
      }
    }

    if (isTwilio) {
      res.type('text/xml').send(
        `<?xml version="1.0" encoding="UTF-8"?><Response><Message>${escapeXml(chatResult.reply)}</Message></Response>`,
      );
      return;
    }

    res.json({ ok: true, role, senderPhone, ...chatResult });
  });

  if (isProd) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`CASONA LOJAN@ server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import { DEFAULT_RESTAURANT_ID, PHYSICAL_MENU_SOURCES } from './server/data/casonaData.ts';
import {
  executeMcpTool,
  getMcpManifest,
  getPageMemory,
  getTenant,
  handleMcpJsonRpc,
  isValidRepoMedia,
  processChatWebhook,
  readMcpResource,
  type McpToolName,
} from './server/mcp/mcpServer.ts';
import {
  evaluateSystemHealth,
  reportServiceOutage,
  resolveIncidentById,
  restoreServiceHealth,
  setWebSocketClientCount,
} from './server/monitoring/healthMonitor.ts';
import type { MonitoredServiceId, Order, Role } from './src/types/restaurant.ts';

const PORT = 3000;
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  function broadcastTenantUpdate(restaurantId: string, reason: string) {
    const tenant = getTenant(restaurantId);
    const payload = JSON.stringify({
      type: 'TENANT_UPDATED',
      restaurantId,
      reason,
      tenant,
      pageMemory: getPageMemory(restaurantId),
      systemHealth: evaluateSystemHealth(restaurantId, tenant),
    });
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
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

  wss.on('connection', (ws) => {
    setWebSocketClientCount(DEFAULT_RESTAURANT_ID, wss.clients.size);
    const tenant = getTenant(DEFAULT_RESTAURANT_ID);
    ws.send(
      JSON.stringify({
        type: 'TENANT_SNAPSHOT',
        restaurantId: DEFAULT_RESTAURANT_ID,
        tenant,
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
    const filePath = path.resolve(process.cwd(), filename);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Media file missing on disk' });
      return;
    }
    res.sendFile(filePath);
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, restaurantId: DEFAULT_RESTAURANT_ID });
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
    const { restaurantId = DEFAULT_RESTAURANT_ID, serviceId = 'CHAT_COMENSAL' } = req.body as {
      restaurantId?: string;
      serviceId?: MonitoredServiceId;
    };
    restoreServiceHealth(restaurantId, serviceId);
    broadcastSystemHealth(restaurantId);
    res.json(evaluateSystemHealth(restaurantId, getTenant(restaurantId)));
  });

  app.post('/api/system/incidents/:incidentId/resolve', (req, res) => {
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
    res.json({
      tenant,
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
    const outcome = handleMcpJsonRpc(restaurantId, req.body || {});
    if (outcome.mutated) {
      broadcastTenantUpdate(restaurantId, outcome.reason || 'Actualización vía MCP JSON-RPC');
    }
    res.json(outcome.response);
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

    const result = executeMcpTool(restaurantId, role, toolName, input);
    if (result.mutated) {
      broadcastTenantUpdate(restaurantId, result.message);
    }
    res.status(result.success ? 200 : 400).json({
      ...result,
      tenant: getTenant(restaurantId),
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
    res.json({
      ...chatResult,
      tenant: getTenant(restaurantId),
      pageMemory: getPageMemory(restaurantId),
    });
  });

  app.post('/api/orders/:orderId/status', (req, res) => {
    const { restaurantId = DEFAULT_RESTAURANT_ID, status } = req.body as {
      restaurantId?: string;
      status: Order['status'];
    };
    const tenant = getTenant(restaurantId);
    const order = tenant.orders.find((o) => o.id === req.params.orderId);
    if (!order) {
      res.status(404).json({ error: 'Pedido no encontrado' });
      return;
    }
    order.status = status;
    if (status === 'FINALIZADO' && !order.finalizedAt) {
      order.finalizedAt = new Date().toISOString();
    }
    broadcastTenantUpdate(restaurantId, `Pedido ${order.id} → ${status}`);
    res.json({ ok: true, order, tenant });
  });

  app.post('/api/suggestions/:suggestionId/resolve', (req, res) => {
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
    broadcastTenantUpdate(restaurantId, `Alerta IA atendida: ${sug.title}`);
    res.json({ ok: true, suggestion: sug, tenant });
  });

  app.post('/api/suggestions/simulate', (req, res) => {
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
    broadcastTenantUpdate(restaurantId, suggestion.title);
    res.json({ ok: true, suggestion, tenant });
  });

  app.post('/api/feedback/:feedbackId/status', (req, res) => {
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
    broadcastTenantUpdate(restaurantId, `Feedback ${fb.id} marcado como ${status}`);
    res.json({ ok: true, feedback: fb, tenant });
  });

  if (isProd) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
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

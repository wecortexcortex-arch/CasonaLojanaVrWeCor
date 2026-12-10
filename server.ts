import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import { DEFAULT_RESTAURANT_ID, PHYSICAL_MENU_SOURCES } from './server/data/casonaData.ts';
import {
  executeMcpTool,
  getPageMemory,
  getTenant,
  isValidRepoMedia,
  processChatWebhook,
  type McpToolName,
} from './server/mcp/mcpServer.ts';
import type { Order, Role } from './src/types/restaurant.ts';

const PORT = 3000;
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  function broadcastTenantUpdate(restaurantId: string, reason: string) {
    const payload = JSON.stringify({
      type: 'TENANT_UPDATED',
      restaurantId,
      reason,
      tenant: getTenant(restaurantId),
      pageMemory: getPageMemory(restaurantId),
    });
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }
  }

  wss.on('connection', (ws) => {
    ws.send(
      JSON.stringify({
        type: 'TENANT_SNAPSHOT',
        restaurantId: DEFAULT_RESTAURANT_ID,
        tenant: getTenant(DEFAULT_RESTAURANT_ID),
        pageMemory: getPageMemory(DEFAULT_RESTAURANT_ID),
      }),
    );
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

  app.get('/api/tenant/:restaurantId', (req, res) => {
    const restaurantId = req.params.restaurantId || DEFAULT_RESTAURANT_ID;
    res.json({
      tenant: getTenant(restaurantId),
      pageMemory: getPageMemory(restaurantId),
      physicalMenuSources: PHYSICAL_MENU_SOURCES,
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
    } = req.body as {
      restaurantId?: string;
      role?: Role;
      message?: string;
      attachmentUrl?: string;
      attachmentType?: 'image' | 'video';
    };

    if (!message.trim()) {
      res.status(400).json({ error: 'Mensaje vacío' });
      return;
    }

    const chatResult = processChatWebhook(
      restaurantId,
      role,
      message,
      attachmentUrl,
      attachmentType,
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
    broadcastTenantUpdate(restaurantId, `Pedido ${order.id} → ${status}`);
    res.json({ ok: true, order, tenant });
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

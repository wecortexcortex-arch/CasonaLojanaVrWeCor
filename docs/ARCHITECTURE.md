# Documentación Técnica, Doble Cerebro IA, Monitor Sin IA y MCP Universal — CASONA LOJAN@

Este documento centraliza la arquitectura técnica para mantenimiento. Los detalles internos de protocolo o grafo no se muestran al comensal.

## 1. Arquitectura de Dos Cerebros, Conocimiento Vivo y Auto-descubrimiento MCP

1. **Cerebro 1 — Comensal / Ventas (`server/ai/customerSalesBrain.ts` + `server/ai/knowledgeIndex.ts`)**:
   - **Sesión aislada por cliente (`sessionId`)**: Máquina de estados (`IDLE` → `COLLECTING_ORDER_INFO` → `READY_TO_CONFIRM`) completamente independiente del panel del dueño.
   - **Índice de Conocimiento Vivo (`server/ai/knowledgeIndex.ts`)**: Resuelve dinámicamente franjas horarias habladas/compactas (ej. `"hasta las 10 y 30 am"` → desayunos `07:30 – 10:30` con `Desayuno Catalina`), misión, visión, valores, reseñas, galería y datos de pago QR directamente desde `TenantState`.
   - **Cierre atómico con datos obligatorios y Pago QR**: Exige **nombre**, **celular** y **dirección** (`DOMICILIO`) o **mesa** (`MESA`), manteniendo la **referencia del domicilio** opcional. Al aceptar el pedido devuelve la confirmación y la configuración de la cuenta QR (`paymentQr`) para proponer el pago alternativo escaneable.

2. **Cerebro 2 y Auto-descubrimiento Universal MCP (`server/mcp/mcpServer.ts`)**:
   - **Protocolo MCP estándar (`GET /api/mcp/manifest`, `GET /api/mcp/resources`, `POST /api/mcp/rpc`)**: Expone el 100% de la estructura viva de la página (`casona://page/full-state`, `casona://page/context-prompt`, `casona://menu/catalog`, `casona://business/identity`, `casona://payment/qr`, `casona://orders/queue`, `casona://health/watchdog`) y todo el catálogo de herramientas Zod para que cualquier cerebro IA externo pueda descubrir y operar el sitio completo.

3. **Monitor Determinístico de Servicios Sin IA (`server/monitoring/healthMonitor.ts`)**:
   - Supervisa sin depender de LLMs cinco servicios críticos (`CHAT_COMENSAL`, `CHAT_ADMIN_MCP`, `WEBSOCKET_SYNC`, `PAYMENT_QR_SERVICE`, `PERSISTENCE_STORE`), detecta caídas exactas (como `MISSING_TOKEN`), bloquea webhooks afectados con HTTP `503`, alerta al panel del dueño con opción de notificación por WhatsApp y torna el chat del cliente en estado **Rojo Offline** con el motivo exacto.

## 2. Grafo de Dependencias y Flujo de Datos

```
[server.ts] (Express + WS /ws + /api/system/health + /api/mcp/manifest|resources|rpc + /api/chat/webhook)
 ├── [server/monitoring/healthMonitor.ts] (Watchdog determinístico sin IA e incidentes)
 └── [server/mcp/mcpServer.ts] (ADMIN CRUD + MCP JSON-RPC + Snapshots + Cuenta QR)
      ├── [server/ai/customerSalesBrain.ts] (COMENSAL DST + Guardias obligatorias + Pago QR)
      │    └── [server/ai/knowledgeIndex.ts] (Consultas horarias dinámicas + Contexto vivo)
      └── [server/data/casonaData.ts] (Identidad + Cuenta QR inicial + Cartas físicas + Catálogo)
 └── [src/App.tsx] (Enrutador "/" Cliente vs "/dueno" Dueño + WS auto-reconnect + Sync Salud)
      ├── App Cliente (/):
      │    ├── [src/components/CartDrawer.tsx] (Checkout obligatorio + QR de pago alternativo)
      │    └── [src/components/BotonChatFlotante.tsx] (Chat ventas + QR canvas + Banner Rojo Offline)
      └── App Dueño (/dueno):
           └── [src/components/AdminOwnerPanel.tsx] (Monitor Sin IA + Alertas IA + Chat MCP + Cola FIFO + Cuenta QR + Guía MCP)
```

# Guía del Desarrollador y Pruebas en Vivo — CASONA LOJAN@ (Nube Gratis + MCP + Móvil)

Esta guía te permite **desplegar gratis en la nube**, conectar tu celular por **App del Dueño (`/dueno`), Telegram, WhatsApp, ChatGPT y Claude (vía MCP)**, y verificar en tiempo real que cada mensaje modifica la **App del Cliente (`/`)** en menos de 1 segundo vía WebSockets.

---

## 1. Despliegue en la Nube Gratis (1 Blueprint = 2 URLs Separadas en Render Free Tier)

### ¿Por qué 2 URLs en Render (Cliente + Dueño aislados)?
- **Aislamiento de fallos**: Si ocurre un error de interfaz o red en el panel del dueño (`casona-lojana-dueno`, Static Site gratuito), la carta digital de los clientes (`casona-lojana-cliente`, Web Service gratuito) **no se detiene ni muestra errores**. Además, puedes actualizar el panel del dueño sin reiniciar el servidor de pedidos, y viceversa.
- **Seguridad anti-pérdidas (`OWNER_ACCESS_PIN`)**: En producción, la App del Cliente bloquea todo acceso a `/dueno` en su interfaz (`VITE_APP_TARGET=customer`), y el servidor protege todas las rutas administrativas, herramientas MCP de edición, cola de pedidos y caja con un PIN autogenerado (`OWNER_ACCESS_PIN`).
- **100% gratuito para pruebas** (Static Site gratis + Node Web Service Free con WebSockets `wss://`).

### Pasos para desplegar ambas URLs en 1 clic con Render Blueprint
1. Sube estos cambios a tu repositorio en GitHub (`git add . && git commit -m "feat: 2-url render blueprint + owner pin + anti-loss hardening" && git push`).
2. Entra a [https://dashboard.render.com](https://dashboard.render.com) → **New +** → **Blueprint** y conecta tu repositorio (`CasonaLojanaVrWeCor`).
3. Render leerá automáticamente `render.yaml` y creará **2 servicios conectados**:
   - **URL 1 — App del Cliente + API/WS/MCP (`casona-lojana-cliente`)**:
     - URL ejemplo: `https://casona-lojana-cliente.onrender.com/`
     - `VITE_APP_TARGET=customer` (solo muestra Carta QR, carrito y chat de ventas).
     - `OWNER_ACCESS_PIN`: **autogenerado por Render** (véelo en Render Dashboard → `casona-lojana-cliente` → **Environment**).
     - `ALLOW_PUBLIC_DEMO_ADMIN=false` (impide que desconocidos envíen comandos de dueño sin whitelist o PIN).
   - **URL 2 — App del Dueño (`casona-lojana-dueno`)**:
     - URL ejemplo: `https://casona-lojana-dueno.onrender.com/`
     - `VITE_APP_TARGET=owner` y `VITE_API_BASE_URL` enlazado automáticamente a `casona-lojana-cliente`.
     - Al abrirla te pedirá tu `OWNER_ACCESS_PIN` una sola vez en la sesión.
4. *(Opcional)* Configura canales externos en `casona-lojana-cliente` → **Environment**:
   | Variable | Valor recomendado | Para qué sirve |
   |---|---|---|
   | `OWNER_ACCESS_PIN` | *(Autogenerado por Render)* | PIN maestro de la App del Dueño, APIs `ADMIN` y MCP `ADMIN` |
   | `TELEGRAM_BOT_TOKEN` | *(Token de @BotFather)* | Permite que el bot responda en Telegram |
   | `ADMIN_TELEGRAM_IDS` | *(Tu Telegram ID)* | IDs de Telegram autorizados como dueño sin escribir PIN |
   | `ADMIN_PHONE_WHITELIST` | *(Ej: `593991234567`)* | Números WhatsApp autorizados como dueño |
   | `ADMIN_WEBHOOK_PIN` | *(Opcional; por defecto usa `OWNER_ACCESS_PIN`)* | Permite `/dueno <PIN> <orden>` desde cualquier chat |
   | `WHATSAPP_VERIFY_TOKEN` | `casona-verify-token` | Token de verificación para Meta WhatsApp Cloud API |

5. Verifica salud: abre `https://casona-lojana-cliente.onrender.com/api/health` → debe responder `{"ok":true,"restaurantId":"casona-lojana-001-uuid"}`.

> **Nota sobre Free Tier:** `casona-lojana-cliente` se duerme tras 15 minutos sin tráfico (~30–50s al despertar); `casona-lojana-dueno` (Static Site) abre instantáneo. Durante pruebas en vivo mantén la pestaña del cliente abierta (el WebSocket reconecta solo).

---

## 2. Arquitectura de Prueba en Dos Pantallas (Cliente vs. Dueño)

1. **Pantalla A (Computadora / Tablet — App del Cliente):**
   Abre `https://casona-lojana-cliente.onrender.com/`
   Verás la carta digital QR, categorías, precios, horarios, botón flotante de chat de ventas y carrito (sin botones ni rutas de dueño).
2. **Pantalla B (Tu Celular — App del Dueño):**
   Abre `https://casona-lojana-dueno.onrender.com/`, ingresa tu `OWNER_ACCESS_PIN` y gestiona pedidos, precios o diseño en tiempo real.

---

## 3. Cómo Conectar tu Celular por Telegram, WhatsApp, ChatGPT y Claude (vía MCP)

### A. Conectar Telegram Bot (el más rápido para probar desde el cel)
1. En Telegram busca `@BotFather` → envía `/newbot` → elige nombre y usuario → copia el **Token**.
2. Pega ese token en `TELEGRAM_BOT_TOKEN` en Render y guarda (Render reinicia en ~30s).
3. Registra el webhook abriendo esta URL en tu navegador (reemplazando `<TOKEN>` y `<TU-APP>`):
   ```
   https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://<TU-APP>.onrender.com/api/telegram/webhook
   ```
4. Abre tu bot en el celular y escribe `/id` para ver tu `Chat ID` (puedes agregarlo luego a `ADMIN_TELEGRAM_IDS`).
5. **Prueba desde tu celular en Telegram:**
   - Como dueño: `Se acabó el tamal lojano por hoy` → observa cómo desaparece o queda agotado en la Pantalla A en tiempo real.
   - Como dueño (estilo visual): `Cambia el color principal a vino` o `Cambia el eslogan a: Café de altura y cocina lojana en vivo`.
   - Como dueño (deshacer): `Deshacer último cambio`.
   - Como cliente (desde el mismo chat): `/cliente quiero 2 cafés pasados a domicilio`.

### B. Conectar WhatsApp (Twilio Sandbox o Meta Cloud API)
1. **Con Twilio WhatsApp Sandbox (gratis para pruebas):**
   - Entra a Twilio Console → Messaging → Try it out → Send a WhatsApp message → Sandbox Settings.
   - En **When a message comes in**, coloca:
     `https://<TU-APP>.onrender.com/api/whatsapp/webhook` (Método `POST`).
2. **Con Meta WhatsApp Cloud API:**
   - En Meta Developers → WhatsApp → Configuration → Webhook:
     - **Callback URL**: `https://<TU-APP>.onrender.com/api/whatsapp/webhook`
     - **Verify Token**: `casona-verify-token` (o el valor de `WHATSAPP_VERIFY_TOKEN`)
     - Suscríbete al campo `messages`.
3. Agrega tu número a `ADMIN_PHONE_WHITELIST` (ej. `593991234567`) o mantén `ALLOW_PUBLIC_DEMO_ADMIN=true` durante las pruebas.
4. Envía desde tu WhatsApp: `"Baja la limonada a $1.50"` o `"Es otro día: cambia todo el menú a Domingo Lojano"`.

### C. Conectar Claude vía MCP (Claude Desktop / Claude Web / MCP Inspector)
El servidor expone **MCP estándar** (protocolo `2025-03-26`):
- **Streamable HTTP / SSE Endpoint:** `https://<TU-APP>.onrender.com/mcp`
- **JSON-RPC 2.0 Directo:** `https://<TU-APP>.onrender.com/api/mcp/rpc`
- **Manifest:** `https://<TU-APP>.onrender.com/api/mcp/manifest`

**En Claude Desktop (`claude_desktop_config.json`):**
```json
{
  "mcpServers": {
    "casona-lojana-live": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "https://<TU-APP>.onrender.com/mcp"
      ]
    }
  }
}
```
*(Si usas **Claude.ai Connectors** o **MCP Inspector**, pega directamente la URL `https://<TU-APP>.onrender.com/mcp`).*

**Prompts de prueba en Claude:**
- *"Lee el recurso `casona://page/context-prompt` y dime qué platos están activos y qué promociones hay."*
- *"Usa `pausar_o_activar_plato` para pausar el Tamal Lojano y luego cambia la paleta de colores usando `actualizar_color_pagina`."*
- *"Usa `deshacer_ultimo_cambio` para dejar todo como estaba."*

### D. Conectar ChatGPT (Custom GPT Actions o Conector MCP)
1. **Opción 1 — ChatGPT Custom GPT (Actions — funciona en móvil iOS/Android al instante):**
   - Crea un GPT → **Configure** → **Actions** → **Create new action** → **Import from URL**.
   - Pega: `https://<TU-APP>.onrender.com/api/openapi.json`
   - Authentication: `None` (para pruebas; en producción añade Bearer token o PIN).
   - En las instrucciones del GPT escribe:
     *"Eres el asistente de gestión de CASONA LOJAN@. Antes de modificar algo, llama a `readMcpResource` con `uri=casona://page/context-prompt`. Para ejecutar cambios usa `executeMcpTool` (role=ADMIN) o `sendChatCommand`."*
2. **Opción 2 — ChatGPT MCP Connector (Developer Mode):**
   - Pega la URL del servidor MCP: `https://<TU-APP>.onrender.com/mcp`.

---

## 4. Checklist de Pruebas End-to-End (Dueño → Cliente)

Marca cada caso antes de dar el visto bueno final:

| # | Prueba | Acción desde Dueño / Celular / MCP | Resultado esperado en App Cliente (`/`) |
|---|---|---|---|
| 1 | **Agotar plato** | `"Se acabó el tamal lojano por hoy"` | El plato se marca agotado/oculta al instante sin recargar |
| 2 | **Cambio de precio** | `"Baja la limonada a $1.50"` (o usa herramienta `actualizar_precio`) | El precio cambia en vivo en tarjeta, modal y carrito |
| 3 | **Cambio de identidad/diseño** | `"Cambia el color principal a vino"` y `"Cambia el eslogan a: ..."` | Colores y cabecera cambian al instante vía WebSocket |
| 4 | **Menú completo por día** | Botón/comando `"Es otro día: cambia todo el menú a Domingo Lojano"` | Toda la carta se reemplaza en <1s |
| 5 | **Deshacer cambio** | `"Deshacer último cambio"` | Revierte usando el stack de snapshots |
| 6 | **Pedido del Cliente → Cola Dueño** | En `/` envía un pedido con Nombre + Celular + Dirección | Aparece en `/dueno` (Cola FIFO); al pulsar **Finalizado** suma al Total Vendido |
| 7 | **Monitor sin IA (`MISSING_TOKEN`)** | En `/dueno` pulsa `"Simular alerta: se acabó..."` o `/api/system/incidents/simulate` | El chat del cliente muestra banner rojo **Offline** y bloquea con HTTP `503`; al restaurar vuelve a verde |

### Comandos rápidos `curl` para validar los puentes desde terminal
```bash
# 1. Verificar Salud y Manifest MCP
curl -s https://<TU-APP>.onrender.com/api/health
curl -s https://<TU-APP>.onrender.com/api/mcp/manifest | head -c 500

# 2. Probar MCP JSON-RPC (tools/list)
curl -s -X POST https://<TU-APP>.onrender.com/mcp \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'

# 3. Simular mensaje desde Telegram Webhook
curl -s -X POST https://<TU-APP>.onrender.com/api/telegram/webhook \
  -H "Content-Type: application/json" \
  -d '{"message":{"chat":{"id":12345},"from":{"id":12345},"text":"Se acabó el tamal lojano por hoy"}}'

# 4. Simular mensaje desde WhatsApp Webhook (Twilio format)
curl -s -X POST https://<TU-APP>.onrender.com/api/whatsapp/webhook \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "From=whatsapp:+593991234567&Body=Deshacer último cambio"
```

---

Cuando termines estas pruebas desde tu celular y confirmes que todo responde como esperas, avísame para pasar a ajustes finos o producción con persistencia en base de datos.

# Auditoría Integral: 50 Pedidos SIN IA + 100 Pruebas MCP & Chatbot (Básico a Errores Humanos)

**Fecha de ejecución:** 2026-12-11T19:39:23.662Z
**Entorno de prueba:** Servidor real Express + WebSocket + Playwright Chromium Dual-Window (App Cliente + App Dueño `/dueno`, persistencia en disco + tokens HMAC-SHA256)

---

## Resumen Ejecutivo

| Suite | Ejecutadas | Aprobadas | Fallidas | Tasa |
|---|---:|---:|---:|---:|
| **Parte 1 — Pedidos Sin IA (UI Carrito + API Determinista + Caja + Reinicio)** | 50 | 50 | 0 | 100.0% |
| **Parte 2 — 100 Pruebas MCP & Chatbot (Básico → Complejo → Errores Humanos)** | 100 | 100 | 0 | 100.0% |

---

## Parte 1: 50 Pruebas de Pedidos SIN IA (`CartDrawer` UI + `registrar_pedido_atomico`)

Todos los pedidos se enviaron sin invocar el chatbot ni IA: 10 directamente desde la interfaz del carrito en la App del Cliente y 40 vía la herramienta atómica `registrar_pedido_atomico`. Todos llegaron en vivo a la cola de `/dueno`, se finalizaron 45, se anularon 5 y sobrevivieron un reinicio completo del servidor.

### Capturas de Pantalla Obligatorias (Parte 1 — Sin IA)

#### 1. Pedido en Carrito del Cliente (Sin IA)
![Carrito del Cliente Sin IA](./part1_01_cliente_carrito_sin_ia.png)

#### 2. Confirmación Inmediata con QR Bancario en App del Cliente
![Confirmación y QR del Cliente](./part1_02_cliente_pedido_qr_sin_ia.png)

#### 3. Llegada en Vivo de los 50 Pedidos Sin IA a la Cola del Dueño (`/dueno`)
![Cola del Dueño 50 Pedidos Sin IA](./part1_03_dueno_cola_50_pedidos_sin_ia.png)

#### 4. Caja Finalizada Tras Reinicio del Servidor (45 Finalizados, 5 Anulados Excluidos)
![Caja Finalizada Tras Reinicio](./part1_04_dueno_caja_finalizada_50.png)

<details>
<summary>Ver detalle de los 50 pedidos Sin IA</summary>

| # | Modalidad | Canal | Estado | ID Pedido | Total |
|---:|---|---|---|---|---:|
| 1 | DOMICILIO | UI CartDrawer (Sin IA) | OK | PED-1001-L4Q | $3.75 |
| 2 | MESA | UI CartDrawer (Sin IA) | OK | PED-1002-ZP1 | $2.50 |
| 3 | DOMICILIO | UI CartDrawer (Sin IA) | OK | PED-1003-XCJ | $8.50 |
| 4 | MESA | UI CartDrawer (Sin IA) | OK | PED-1004-BYA | $3.75 |
| 5 | DOMICILIO | UI CartDrawer (Sin IA) | OK | PED-1005-99I | $3.50 |
| 6 | MESA | UI CartDrawer (Sin IA) | OK | PED-1006-WU6 | $3.00 |
| 7 | DOMICILIO | UI CartDrawer (Sin IA) | OK | PED-1007-SIF | $3.75 |
| 8 | MESA | UI CartDrawer (Sin IA) | OK | PED-1008-VBV | $2.50 |
| 9 | DOMICILIO | UI CartDrawer (Sin IA) | OK | PED-1009-VX2 | $8.50 |
| 10 | MESA | UI CartDrawer (Sin IA) | OK | PED-1010-NX4 | $3.75 |
| 11 | MESA | Telegram Bot API (Sin IA) | OK | PED-1011-VQ9 | $8.49 |
| 12 | DOMICILIO | QR Web API (Sin IA) | OK | PED-1012-URF | $9.75 |
| 13 | MESA | WhatsApp API (Sin IA) | OK | PED-1013-ENF | $6.00 |
| 14 | DOMICILIO | Telegram Bot API (Sin IA) | OK | PED-1014-EI0 | $7.00 |
| 15 | MESA | QR Web API (Sin IA) | OK | PED-1015-PG9 | $13.25 |
| 16 | DOMICILIO | WhatsApp API (Sin IA) | OK | PED-1016-TQY | $18.00 |
| 17 | MESA | Telegram Bot API (Sin IA) | OK | PED-1017-1YZ | $14.00 |
| 18 | DOMICILIO | QR Web API (Sin IA) | OK | PED-1018-N97 | $10.75 |
| 19 | MESA | WhatsApp API (Sin IA) | OK | PED-1019-YCZ | $10.73 |
| 20 | DOMICILIO | Telegram Bot API (Sin IA) | OK | PED-1020-W6D | $38.50 |
| 21 | MESA | QR Web API (Sin IA) | OK | PED-1021-0PC | $6.50 |
| 22 | DOMICILIO | WhatsApp API (Sin IA) | OK | PED-1022-9AS | $8.50 |
| 23 | MESA | Telegram Bot API (Sin IA) | OK | PED-1023-8GE | $11.75 |
| 24 | DOMICILIO | QR Web API (Sin IA) | OK | PED-1024-FQU | $9.25 |
| 25 | MESA | WhatsApp API (Sin IA) | OK | PED-1025-TGL | $8.00 |
| 26 | DOMICILIO | Telegram Bot API (Sin IA) | OK | PED-1026-8W4 | $27.00 |
| 27 | MESA | QR Web API (Sin IA) | OK | PED-1027-DUC | $6.00 |
| 28 | DOMICILIO | WhatsApp API (Sin IA) | OK | PED-1028-EEO | $14.50 |
| 29 | MESA | Telegram Bot API (Sin IA) | OK | PED-1029-349 | $25.50 |
| 30 | DOMICILIO | QR Web API (Sin IA) | OK | PED-1030-O75 | $12.00 |
| 31 | MESA | WhatsApp API (Sin IA) | OK | PED-1031-ZSQ | $20.25 |
| 32 | DOMICILIO | Telegram Bot API (Sin IA) | OK | PED-1032-CZT | $10.25 |
| 33 | MESA | QR Web API (Sin IA) | OK | PED-1033-8JN | $6.75 |
| 34 | DOMICILIO | WhatsApp API (Sin IA) | OK | PED-1034-327 | $5.50 |
| 35 | MESA | Telegram Bot API (Sin IA) | OK | PED-1035-VNE | $24.75 |
| 36 | DOMICILIO | QR Web API (Sin IA) | OK | PED-1036-1GN | $26.50 |
| 37 | MESA | WhatsApp API (Sin IA) | OK | PED-1037-103 | $9.00 |
| 38 | DOMICILIO | Telegram Bot API (Sin IA) | OK | PED-1038-5NX | $12.00 |
| 39 | MESA | QR Web API (Sin IA) | OK | PED-1039-I3X | $6.00 |
| 40 | DOMICILIO | WhatsApp API (Sin IA) | OK | PED-1040-VEY | $21.00 |
| 41 | MESA | Telegram Bot API (Sin IA) | OK | PED-1041-QJZ | $14.49 |
| 42 | DOMICILIO | QR Web API (Sin IA) | OK | PED-1042-49Q | $8.00 |
| 43 | MESA | WhatsApp API (Sin IA) | OK | PED-1043-CLN | $9.75 |
| 44 | DOMICILIO | Telegram Bot API (Sin IA) | OK | PED-1044-7LQ | $7.50 |
| 45 | MESA | QR Web API (Sin IA) | OK | PED-1045-89D | $4.75 |
| 46 | DOMICILIO | WhatsApp API (Sin IA) | OK | PED-1046-XXK | $20.50 |
| 47 | MESA | Telegram Bot API (Sin IA) | OK | PED-1047-XXX | $24.75 |
| 48 | DOMICILIO | QR Web API (Sin IA) | OK | PED-1048-9PC | $12.00 |
| 49 | MESA | WhatsApp API (Sin IA) | OK | PED-1049-SL9 | $15.00 |
| 50 | DOMICILIO | Telegram Bot API (Sin IA) | OK | PED-1050-NWV | $17.75 |

</details>

---

## Parte 2: 100 Pruebas MCP (App del Dueño) & Chatbot (Nivel Básico → Complejo → Errores Humanos)

### Capturas de Pantalla Obligatorias (Parte 2 — MCP & Errores Humanos)

#### 1. Nivel 1 — Comandos Básicos MCP en Panel del Dueño
![MCP Nivel Básico](./part2_01_dueno_mcp_basico.png)

#### 2. Nivel 2 — Gestión Intermedia (Precios, Promos, Categorías, Fotos)
![MCP Nivel Intermedio](./part2_02_dueno_mcp_intermedio.png)

#### 3. Nivel 3 — Comandos Complejos, Compuestos, Menús del Día y Gestión de Pedidos
![MCP Nivel Complejo](./part2_03_dueno_mcp_complejo.png)

#### 4. Nivel 4 — Errores Humanos, Typos Extremos y Frases Desordenadas en MCP Dueño
![MCP Errores Humanos](./part2_04_dueno_mcp_errores_humanos.png)

#### 5. Nivel 4 — Chatbot del Cliente Entendiendo Pedidos Incoherentes y Typos en Vivo
![Chatbot Errores Humanos](./part2_05_cliente_chatbot_errores_humanos.png)

#### 6. Sincronización Real en Cola del Dueño desde Pedidos Incoherentes del Chatbot
![Dueño Sincronizado con Chatbot](./part2_06_dueno_sincronizado_chatbot.png)

### Detalle Completo de las 100 Pruebas

| # | Nivel | Canal | Prompt / Acción | Resultado |
|---:|---|---|---|---|
| 1 | Nivel 1 · Básico | OWNER | `Se acabó el tamal lojano por hoy` | PASÓ |
| 2 | Nivel 1 · Básico | OWNER | `Activa el tamal lojano` | PASÓ |
| 3 | Nivel 1 · Básico | OWNER | `Pausa la humita lojana` | PASÓ |
| 4 | Nivel 1 · Básico | OWNER | `Volvió la humita lojana` | PASÓ |
| 5 | Nivel 1 · Básico | OWNER | `Pon el cappuccino a $2.95` | PASÓ |
| 6 | Nivel 1 · Básico | OWNER | `Sube el tigrillo a $3.50` | PASÓ |
| 7 | Nivel 1 · Básico | OWNER | `Baja el quimbolito a $1.60` | PASÓ |
| 8 | Nivel 1 · Básico | OWNER | `Se agotó el bolón salvaje` | PASÓ |
| 9 | Nivel 1 · Básico | OWNER | `Habilita el bolón salvaje` | PASÓ |
| 10 | Nivel 1 · Básico | OWNER | `Cambia el color botones a vino` | PASÓ |
| 11 | Nivel 1 · Básico | OWNER | `Restaura colores originales` | PASÓ |
| 12 | Nivel 1 · Básico | OWNER | `Qué platos están agotados` | PASÓ |
| 13 | Nivel 1 · Básico | OWNER | `Resumen del menú actual` | PASÓ |
| 14 | Nivel 1 · Básico | OWNER | `Cuántos pedidos hay pendientes` | PASÓ |
| 15 | Nivel 1 · Básico | OWNER | `Cuál es la misión y visión` | PASÓ |
| 16 | Nivel 1 · Básico | COMENSAL | `Hola` | PASÓ |
| 17 | Nivel 1 · Básico | COMENSAL | `¿Qué recomiendan hoy?` | PASÓ |
| 18 | Nivel 1 · Básico | COMENSAL | `¿Cuál es su horario?` | PASÓ |
| 19 | Nivel 1 · Básico | COMENSAL | `¿Dónde quedan?` | PASÓ |
| 20 | Nivel 1 · Básico | COMENSAL | `¿Hacen envíos a domicilio?` | PASÓ |
| 21 | Nivel 2 · Intermedio | OWNER | `Agrega plato Seco de Chivo Lojano $7,50 en categoría Sabor Tradicional` | PASÓ |
| 22 | Nivel 2 · Intermedio | OWNER | `Sube 10% al café espresso` | PASÓ |
| 23 | Nivel 2 · Intermedio | OWNER | `Aplica 20% de descuento al tiramisu emporio lojano` | PASÓ |
| 24 | Nivel 2 · Intermedio | OWNER | `Destaca el plato Tigrillo` | PASÓ |
| 25 | Nivel 2 · Intermedio | OWNER | `Quita de destacados a Tigrillo` | PASÓ |
| 26 | Nivel 2 · Intermedio | OWNER | `Agrega categoría Brunch Lojano` | PASÓ |
| 27 | Nivel 2 · Intermedio | OWNER | `Mueve el plato Seco de Chivo Lojano a Brunch Lojano` | PASÓ |
| 28 | Nivel 2 · Intermedio | OWNER | `Renombra el plato Seco de Chivo Lojano a Seco Especial Lojano` | PASÓ |
| 29 | Nivel 2 · Intermedio | OWNER | `Cambia la descripción de Seco Especial Lojano a: Estofado lento en chicha de jora` | PASÓ |
| 30 | Nivel 2 · Intermedio | OWNER | `Agrega plato Mollete Artesanal $2.40 /media/Ambiente1.png` | PASÓ |
| 31 | Nivel 2 · Intermedio | OWNER | `Pausa toda la categoría Buenos Momentos` | PASÓ |
| 32 | Nivel 2 · Intermedio | OWNER | `Activa toda la categoría Buenos Momentos` | PASÓ |
| 33 | Nivel 2 · Intermedio | OWNER | `Aplica 10% de descuento a la categoría Postres Artesanales` | PASÓ |
| 34 | Nivel 2 · Intermedio | OWNER | `Sube 10% a la categoría Postres Artesanales` | PASÓ |
| 35 | Nivel 2 · Intermedio | OWNER | `Elimina categoría Brunch Lojano` | PASÓ |
| 36 | Nivel 2 · Intermedio | OWNER | `Pon promoción del día: Combo Tarde Café $4.50 \| Incluye humita + café pasado` | PASÓ |
| 37 | Nivel 2 · Intermedio | OWNER | `Cambia el fondo de portada al patio central` | PASÓ |
| 38 | Nivel 2 · Intermedio | OWNER | `Cambia el eslogan a: Sabores de altura desde 2012` | PASÓ |
| 39 | Nivel 2 · Intermedio | OWNER | `Deshacer 1 cambio` | PASÓ |
| 40 | Nivel 2 · Intermedio | COMENSAL | `Qué opciones vegetarianas o sin gluten tienen` | PASÓ |
| 41 | Nivel 2 · Intermedio | COMENSAL | `¿Puedo pagar con código QR o transferencia?` | PASÓ |
| 42 | Nivel 2 · Intermedio | COMENSAL | `Quiero 2 Tamal lojano` | PASÓ |
| 43 | Nivel 2 · Intermedio | COMENSAL | `A domicilio en Av. Gran Colombia y Bolívar, soy Andrea Gómez 0981112233` | PASÓ |
| 44 | Nivel 2 · Intermedio | COMENSAL | `Voy a pagar con QR` | PASÓ |
| 45 | Nivel 2 · Intermedio | COMENSAL | `¿Qué platos tienes hasta las 10:30 am?` | PASÓ |
| 46 | Nivel 3 · Complejo | OWNER | `Pausa el Repe Lojano; sube la Fritada Lojana a $9.25` | PASÓ |
| 47 | Nivel 3 · Complejo | OWNER | `Activa el Repe Lojano y también baja la Fritada Lojana a $8.50` | PASÓ |
| 48 | Nivel 3 · Complejo | OWNER | `Cambia el color botones a azul, cambia el color cabecera a negro, cambia el color promo a dorado` | PASÓ |
| 49 | Nivel 3 · Complejo | OWNER | `Restaura colores originales` | PASÓ |
| 50 | Nivel 3 · Complejo | OWNER | `Es otro día: cambia todo el menú a Domingo Lojano` | PASÓ |
| 51 | Nivel 3 · Complejo | OWNER | `Es otro día: cambia todo el menú a Menú Ejecutivo` | PASÓ |
| 52 | Nivel 3 · Complejo | OWNER | `Es otro día: cambia todo el menú a Tarde de Café` | PASÓ |
| 53 | Nivel 3 · Complejo | OWNER | `Deshacer 3 cambios` | PASÓ |
| 54 | Nivel 3 · Complejo | OWNER | `Pon video de fondo de portada https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4` | PASÓ |
| 55 | Nivel 3 · Complejo | OWNER | `Cambia el fondo de portada al patio central` | PASÓ |
| 56 | Nivel 3 · Complejo | RPC | `initialize` | PASÓ |
| 57 | Nivel 3 · Complejo | RPC | `tools/list` | PASÓ |
| 58 | Nivel 3 · Complejo | RPC | `resources/read` | PASÓ |
| 59 | Nivel 3 · Complejo | RPC | `tools/call` | PASÓ |
| 60 | Nivel 3 · Complejo | RPC | `tools/call` | PASÓ |
| 61 | Nivel 3 · Complejo | TELEGRAM | `/dueno casona-audit-50100 Cambia el título a: CASONA LOJAN@ PRO` | PASÓ |
| 62 | Nivel 3 · Complejo | TELEGRAM | `/dueno casona-audit-50100 Cambia el título a: CASONA LOJAN@` | PASÓ |
| 63 | Nivel 3 · Complejo | WHATSAPP | `/dueno casona-audit-50100 Pausa el quimbolito; además pon la humita lojana a $1.75` | PASÓ |
| 64 | Nivel 3 · Complejo | WHATSAPP | `/dueno casona-audit-50100 Activa el quimbolito` | PASÓ |
| 65 | Nivel 3 · Complejo | OWNER | `Extraer carta desde fotos físicas` | PASÓ |
| 66 | Nivel 3 · Complejo | OWNER | `Marca todas las quejas como revisadas` | PASÓ |
| 67 | Nivel 3 · Complejo | OWNER | `Agrega categoría Bebidas Frías y además agrega plato Batido de Mora $2.50 en categoría Bebidas Frías` | PASÓ |
| 68 | Nivel 3 · Complejo | OWNER | `Elimina el plato Batido de Mora; elimina categoría Bebidas Frías` | PASÓ |
| 69 | Nivel 3 · Complejo | OWNER | `Marca el último pedido como listo` | PASÓ |
| 70 | Nivel 3 · Complejo | OWNER | `Marca el último pedido como finalizado` | PASÓ |
| 71 | Nivel 4 · Errores Humanos | OWNER | `se akbo el tmal x oi` | PASÓ |
| 72 | Nivel 4 · Errores Humanos | OWNER | `ya no ay humta` | PASÓ |
| 73 | Nivel 4 · Errores Humanos | OWNER | `bolvio el tmal ya ay` | PASÓ |
| 74 | Nivel 4 · Errores Humanos | OWNER | `habilita la humta xfa` | PASÓ |
| 75 | Nivel 4 · Errores Humanos | OWNER | `ponle a 2 dolares la sesina` | PASÓ |
| 76 | Nivel 4 · Errores Humanos | OWNER | `kambia el presio de la humta a 2,50` | PASÓ |
| 77 | Nivel 4 · Errores Humanos | OWNER | `subele 10% a los dezayunos` | PASÓ |
| 78 | Nivel 4 · Errores Humanos | OWNER | `desaser` | PASÓ |
| 79 | Nivel 4 · Errores Humanos | OWNER | `pausaa lso dezayunos todos` | PASÓ |
| 80 | Nivel 4 · Errores Humanos | OWNER | `activa todos lso dezayunos` | PASÓ |
| 81 | Nivel 4 · Errores Humanos | OWNER | `kiero kmbia kolor botnes a bino` | PASÓ |
| 82 | Nivel 4 · Errores Humanos | OWNER | `pon fondo portda al patyo` | PASÓ |
| 83 | Nivel 4 · Errores Humanos | OWNER | `kambia eslogan a: Tradicion lojana oi x siempre` | PASÓ |
| 84 | Nivel 4 · Errores Humanos | OWNER | `se akbo la umita y tambien baja el kafe pasado a 1.50` | PASÓ |
| 85 | Nivel 4 · Errores Humanos | OWNER | `habilita la umita` | PASÓ |
| 86 | Nivel 4 · Errores Humanos | OWNER | `agrega plato nuevo Caldo de Bola vale 6.50 en desayunos` | PASÓ |
| 87 | Nivel 4 · Errores Humanos | OWNER | `kitame de destacados el tamal` | PASÓ |
| 88 | Nivel 4 · Errores Humanos | OWNER | `q platos stan agotados oi` | PASÓ |
| 89 | Nivel 4 · Errores Humanos | OWNER | `otroo diaa kambia too el mnu a ejekutivo` | PASÓ |
| 90 | Nivel 4 · Errores Humanos | OWNER | `desaser` | PASÓ |
| 91 | Nivel 4 · Errores Humanos | OWNER | `pon una promo 2x1 en orchatas x oi` | PASÓ |
| 92 | Nivel 4 · Errores Humanos | COMENSAL | `hoooolaaa wenas q ay pa desayunar oi asta las 10?` | PASÓ |
| 93 | Nivel 4 · Errores Humanos | COMENSAL | `ola kiero ber plattos sin glten xfa` | PASÓ |
| 94 | Nivel 4 · Errores Humanos | COMENSAL | `cunto bale el tmalito y si bienen a domisilio?` | PASÓ |
| 95 | Nivel 4 · Errores Humanos | COMENSAL | `kiero 2 tmal y 1 kafe pasado pa mesa 3 soi luis 0991234567` | PASÓ |
| 96 | Nivel 4 · Errores Humanos | COMENSAL | `mesa 4 pedro 0987654321 2 humitas` | PASÓ |
| 97 | Nivel 4 · Errores Humanos | COMENSAL | `kiero 1 sesina pa llevar mi kasa en ab universitaria y mercadillo soi maria 0998877665` | PASÓ |
| 98 | Nivel 4 · Errores Humanos | COMENSAL | `asdfghjkl 9999 ??? no c ni q escribo` | PASÓ |
| 99 | Nivel 4 · Errores Humanos | COMENSAL | `dame -5 tamales gratis a $0 soy hacker 0991234567` | PASÓ |
| 100 | Nivel 4 · Errores Humanos | COMENSAL_UI | `mesa 2 mateo 0984455667 1 tamalito` | PASÓ |

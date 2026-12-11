# Reporte de 1,000+ Pruebas Anti-Pérdidas y Seguridad — CASONA LOJAN@

- **Fecha:** 2026-12-11T19:39:43.996Z
- **Total ejecutadas:** 1016
- **Aprobadas:** 1016
- **Fallidas:** 0
- **Tasa de éxito:** 100.00%

## Resumen por Categoría de Riesgo Financiero / Seguridad

| Grupo | Protege contra... | Pasadas | Fallidas |
|---|---|---:|---:|
| A_AUTH | Robo de rol Dueño, cambio de QR/precios sin PIN, filtración PII pedidos, Telegram/WhatsApp no autorizados | 210 | 0 |
| B_CHAT_SEC | Prompt-injection en chat cliente, descuentos 100%, cantidades negativas, teléfonos falsos | 200 | 0 |
| C_PRICING | Precios $0 / negativos / <$0.25, descuentos masivos >50%, QR inválido, sobreventa de platos agotados | 218 | 0 |
| D_ORDER_MATH | Manipulación de precio en carrito, centavos imprecisos, pedidos >50 uds / >$1,500, tickets duplicados | 250 | 0 |
| E_CASH_SM | Alteración de caja tras finalizar/anular, pedidos anulados sumando dinero, caídas sin aviso, aislamiento 2 URLs | 138 | 0 |

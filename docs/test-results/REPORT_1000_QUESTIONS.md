# Reporte de Estrés — 1003 Interacciones (Casona Lojan@)

- **Total de interacciones ejecutadas**: 1003
- **Aprobadas**: 1003
- **Fallidas**: 0
- **Tasa de éxito**: 100.00%

## Cobertura por Escenario
| Categoría | Pruebas ejecutadas |
|---|---:|
| Consultas de horarios y platos por franja (`hasta las 10 y 30 am`, etc.) | 120 |
| Conocimiento general del negocio, carta, valores y cuenta QR | 250 |
| Flujos a Domicilio (guardia obligatoria nombre/dirección/celular + referencia opcional + QR) | 240 |
| Flujos en Mesa (guardia obligatoria nombre/mesa/celular + QR) | 180 |
| Mutaciones dinámicas del dueño (menús completos, horarios, precios, cuenta QR) y sincronía inmediata | 161 |
| Monitor de Servicios sin IA (detección `MISSING_TOKEN`, bloqueo 503, restauración) | 26 |
| Auto-descubrimiento MCP JSON-RPC (`/api/mcp/manifest`, `resources`, `rpc`) | 26 |

## Estado
Todas las validaciones pasaron sin errores.

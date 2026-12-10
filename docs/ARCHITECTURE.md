# Documentación Técnica y de Mantenimiento — CASONA LOJAN@

Este documento centraliza el contexto de ingeniería, extracción visual y arquitectura para mantenimiento. Ninguno de estos detalles técnicos se muestra al comensal ni al dueño en la interfaz operativa.

## 1. Separación de Aplicaciones (Dos Actores)

1. **App del Cliente (`/`)**:
   - Experiencia QR / Web pública para comensales en el local o a domicilio.
   - Permite explorar la carta por categorías, ver detalles y alérgenos, realizar pedidos **A Domicilio** o **En Mesa**, conversar con el mesero virtual y enviar **Calificaciones, Quejas y Sugerencias**.
2. **App Independiente del Dueño (`/dueno` y `/admin`)**:
   - Consola autónoma conectada al **Servidor MCP Dual** con **memoria semántica completa de la página**.
   - Permite CRUD total vía **Canal IA (WhatsApp/Telegram)** o editor visual:
     - Platos (agregar con foto/video, modificar, pausar/activar, eliminar).
     - Categorías (agregar, renombrar, reordenar, eliminar).
     - Apariencia del frontend (textos, paleta de colores, imagen o video de portada/fondo).
     - Extracción desde las fotos de la carta física (`cARTA1.png`, `cARTAfISICA2.png`, `ImagenCARTAFISICA3.png`, `ImagenCARTAFISICA4.png`, `ImagenCARTAFISICA5.png`).
     - Generación de **QR para imprimir y descargar como imagen PNG**.
     - Bandeja de pedidos (domicilio y mesa) y buzón de **Calificaciones y Quejas**.

## 2. Extracción Visual y Fuentes Originales

- **Paleta extraída (`image_a642c90.jpeg`)**:
  - Marrón Espresso: `#3B2314`
  - Verde Colonial: `#1F5E4B`
  - Terracota Casona: `#B85A3A`
  - Crema Artesanal: `#FAF6F0`
  - Dorado Tostado: `#D49A42`
- **Cartas físicas transcritas**: `cARTA1.png`, `cARTAfISICA2.png`, `ImagenCARTAFISICA3.png`, `ImagenCARTAFISICA4.png`, `ImagenCARTAFISICA5.png`.
- **Fotografías de ambiente**: `Entrada al negocio.png`, `EntradaNegocioAdentroYa.png`, `AmbienteCentral3.png`, `AmbienteCentralCamaraALejada.png`, `Ambiente1.png`, `Ambiente5.png`.
- **Diagrama de referencia SaaS**: `image_cb9003a1.jpg`.

## 3. Grafo de Dependencias y Flujo de Datos

```
[server.ts] (Express + WebSocket /ws + /media/* + /api/*)
 ├── [server/mcp/mcpServer.ts] (Validación Zod + Memoria de Página + Roles ADMIN/COMENSAL + Snapshots)
 │    └── [server/data/casonaData.ts] (Estado inicial multi-tenant por restaurant_id UUID)
 └── [src/App.tsx] (Enrutamiento separado: "/" App Cliente vs "/dueno" App Dueño)
      ├── App Cliente:
      │    ├── [src/components/HeaderRestaurante.tsx]
      │    ├── [src/components/DestacadosHoy.tsx]
      │    ├── [src/components/MenuPorCategorias.tsx]
      │    ├── [src/components/ModalDetallePlato.tsx]
      │    ├── [src/components/CartDrawer.tsx] (Soporta DOMICILIO y MESA)
      │    ├── [src/components/FeedbackSection.tsx] (Calificaciones y Quejas)
      │    └── [src/components/BotonChatFlotante.tsx]
      └── App Dueño:
           └── [src/components/AdminOwnerPanel.tsx] (Canal IA + CRUD Platos/Categorías/Textos/Colores/Fondos + QR Print/PNG + Quejas)
```

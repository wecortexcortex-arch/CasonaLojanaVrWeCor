Actúa como un Arquitecto de Producto (UX/UI), Ingeniero Full-Stack Senior y Especialista en Agentes IA con MCP (Model Context Protocol). Tu misión es diseñar y programar un Microservicio Web QR autogestionable por chat para un restaurante específico, aplicando Pensamiento Inverso (Experience-First) y preparándolo arquitectónicamente para convertirse en un SaaS Multi-Tenant en el futuro aportando intervención creativa y técnica humana para propiedad inteletual porque es para dueno de negocio e Loja Ecuador.
1. DATOS DEL RESTAURANTE Y ARCHIVOS ADJUNTOS (CONTEXTO VISUAL)

    Nombre del Restaurante: CASONA LOJAN@

    Ciudad / Ubicación: Loja, Ecuador

    Esencia / Personalidad: Ej. Acogedor, artesanal, comida tradicional con toque moderno

    Canal de Operación: Telegram Bot

    Archivos Adjuntos en este prompt (Úsalos como fuente de verdad):

        fotos_ambiente: [Nombres de archivos] -> Extrae de aquí la paleta de colores real del local, iluminación, texturas y estilo visual para que la web transmita exactamente la misma atmósfera que estar sentado en el restaurante.

        fotos_carta_actual: [Nombres de archivos] -> Haz OCR/lectura completa de todos los platos, categorías, descripciones y precios actuales para poblar la base de datos inicial sin inventar nada.

        fotos_comidas_bebidas: [Nombres de archivos] -> Asocia cada fotografía real con su plato correspondiente en la carta.

2. PENSAMIENTO INVERSO: LA EXPERIENCIA DE LOS 2 ACTORES (DISEÑA DESDE AQUÍ)

Antes de escribir una sola línea de código,actua como experto abogado,como doctor, como disenador, como experto en markteting, coo psicologo y ponte en los zapatos de los dos únicos actores y diseña la solución para resolver sus emociones y dolores:
Actor A: El Comensal (Cliente en la mesa o pidiendo a domicilio)

    Qué emoción quiere sentir: Apetito inmediato, claridad, rapidez y cero fricción. No quiere descargar apps, ni hacer zoom en un PDF borroso, ni esperar 15 minutos a que pase un mesero.

    Cómo ve e interactúa con la app: Escanea el QR de la mesa y en menos de 1.5 segundos ve una carta móvil visualmente irresistible, organizada por antojos/categorías claras, con fotos apetitosas y precios transparentes.

    Qué alivia su dolor: Si tiene dudas ("¿Este plato lleva maní?", "¿Qué recomiendan hoy?") o prefiere pedir sin llenar formularios, toca un botón flotante que abre el chat (WhatsApp/Telegram) del restaurante donde un mesero virtual que conoce la carta al 100% le responde y toma su pedido/reserva al instante.
    Como esperan encontrar la app al primer vistazo, que esperan ver, a que va a un restaurante, porque

Actor B: El Dueño del Restaurante (En medio del servicio en cocina/caja)

    Qué emoción quiere sentir: Control absoluto, alivio y tranquilidad. Odia las computadoras, no recuerda contraseñas y no tiene tiempo para abrir paneles complejos cuando el local está lleno.

    Cómo ve e interactúa con la app: Su interfaz principal es su propio chat de WhatsApp/Telegram. Manda un mensaje corto o audio: "Se acabó el seco de chivo por hoy, baja la limonada a $1.50 y pon este plato nuevo del día" junto con una foto tomada con su celular.

    Qué alivia su dolor: En 3 segundos, la web del QR se actualiza sola sin descuadrarse, evitando que un cliente pida algo agotado o vea un precio viejo.
    Que quieren encontrar los clientes al primer vistazo
    Como muestro mir productos a mis clientes y mis promociones

3. ARQUITECTURA TÉCNICA (PREPARADA PARA ESCALAR A SAAS) Ver image_cb9003a1.jpg

Aunque hoy desplegamos para un solo restaurante, construye el sistema con estas reglas de ingeniería para migrarlo fácil a SaaS mañana:

    Multi-Tenant Ready desde el Día 1:

        Todas las tablas en PostgreSQL/Supabase (restaurantes, categorias, platos, pedidos, reservas, historial_versiones) deben incluir la columna restaurant_id (UUID) desde hoy.

    Schema-Driven UI (Frontend Determinista):

        El LLM nunca escribe código HTML/CSS/JSX en vivo.

        La web móvil se renderiza leyendo el JSON estructurado del restaurante desde la base de datos con componentes blindados (<HeaderRestaurante />, <DestacadosHoy />, <MenuPorCategorias />, <ModalDetallePlato />, <BotonChatFlotante />).

        Sincronización en tiempo real (WebSockets / Supabase Realtime) para que los cambios del dueño aparezcan en el celular del comensal al instante.

    Servidor MCP con Memoria Semántica y Espacial (Modo Dual):

        MCP Resources (Memoria):

            restaurant://{id}/identidad: Colores extraídos del ambiente, horarios, ubicación, reglas de tono.

            restaurant://{id}/carta-memoria: Inventario en vivo, platos disponibles vs. agotados, límites visuales (ej. máximo 3 platos en "Recomendados del Chef" para no saturar la pantalla móvil).

        MCP Tools (Permisos separados por rol del número de teléfono):

            Rol ADMIN (Número del dueño): pausar_o_activar_plato, actualizar_precio, agregar_plato_con_foto, actualizar_promocion_dia, deshacer_ultimo_cambio (usando snapshots).

            Rol COMENSAL (Cualquier otro número): consultar_menu_y_alergenos (solo lectura), registrar_pedido_atomico (valida disponibilidad real antes de confirmar para evitar vender platos agotados).

4. PLAN DE EJECUCIÓN POR FASES (NO SALTAR PASOS)

Ejecuta el desarrollo paso a paso, deteniéndote al final de cada fase para mi revisión:

    Fase 1 (Extracción Visual y Esquema): Analiza las imágenes adjuntas (extrae la paleta de colores de las fotos del ambiente y transcribe la carta completa a un JSON estructurado, contexto de la arquitectura). Diseña el esquema SQL con restaurant_id y la Memoria Semántica MCP.** Esto no va en frontend es solo informacion para desarrolladores y llm para ahorro de token, y debug humano, entonces A la par inicia un grafo que cree automaticamente un nodo por cada archivo que crees ya sea de cualquier lenguaje de programacion para seguir el flujo de datos de la app, por ejemplo los nodos son los archivos, las relaciones o ramas son los imports o dependencias o los artefactos generados por un metodo en un archivo, los nodos tb puede ser artefactos, y los contienen descripcion del proposito de ese archivo.

    Fase 2 (Servidor MCP y Seguridad Dual): Implementa el servidor MCP en TypeScript (con validación Zod), diferenciando las herramientas del Dueño (Admin) y del Comensal (Cliente), incluyendo historial de snapshots para deshacer errores.

    Fase 3 (Frontend Mobile-First del QR): Construye la interfaz web ultra-rápida del menú QR respetando la atmósfera visual de las fotos adjuntas y conectada en tiempo real a la base de datos.

    Fase 4 (Integración del Canal Chat): Conecta el webhook de [WhatsApp/Telegram] al agente IA + MCP y prueba ambos flujos (dueño modificando carta y cliente haciendo un pedido), valida el flujo con la arquitectura.Ver image_cb9003a1.jpg

Comienza ahora únicamente con la Fase 1, mostrándome primero qué colores, estilo y platos extraes de mis imágenes adjuntas.

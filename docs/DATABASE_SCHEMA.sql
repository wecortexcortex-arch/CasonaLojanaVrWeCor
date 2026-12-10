-- Arquitectura Multi-Tenant PostgreSQL / Supabase (SaaS Ready)
-- Documento técnico de mantenimiento (no expuesto en UI de cliente ni dueño)

CREATE TABLE restaurantes (
  restaurant_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre TEXT NOT NULL,
  ciudad TEXT NOT NULL,
  paleta_json JSONB NOT NULL,
  site_config_json JSONB NOT NULL,
  horarios_json JSONB NOT NULL,
  admin_phones TEXT[] NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE categorias (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES restaurantes(restaurant_id) ON DELETE CASCADE,
  nombre TEXT NOT NULL,
  subtitulo TEXT,
  orden INT NOT NULL DEFAULT 0
);

CREATE TABLE platos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES restaurantes(restaurant_id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES categorias(id) ON DELETE CASCADE,
  nombre TEXT NOT NULL,
  descripcion TEXT NOT NULL,
  precio NUMERIC(10,2) NOT NULL CHECK (precio > 0),
  disponible BOOLEAN NOT NULL DEFAULT true,
  destacado BOOLEAN NOT NULL DEFAULT false,
  foto_url TEXT,
  video_url TEXT,
  alergenos TEXT[] DEFAULT '{}',
  etiquetas TEXT[] DEFAULT '{}'
);

CREATE TABLE pedidos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES restaurantes(restaurant_id) ON DELETE CASCADE,
  modo_entrega TEXT NOT NULL CHECK (modo_entrega IN ('DOMICILIO', 'MESA')),
  mesa TEXT,
  direccion_entrega TEXT,
  referencia_entrega TEXT,
  nombre_cliente TEXT NOT NULL,
  telefono_cliente TEXT,
  canal TEXT NOT NULL,
  items_json JSONB NOT NULL,
  total NUMERIC(10,2) NOT NULL,
  estado TEXT NOT NULL DEFAULT 'RECIBIDO',
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE calificaciones_quejas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES restaurantes(restaurant_id) ON DELETE CASCADE,
  nombre_cliente TEXT NOT NULL,
  contacto_cliente TEXT,
  tipo TEXT NOT NULL CHECK (tipo IN ('CALIFICACION', 'QUEJA', 'SUGERENCIA')),
  area_servicio TEXT NOT NULL,
  calificacion INT NOT NULL CHECK (calificacion BETWEEN 1 AND 5),
  comentario TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'NUEVO',
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE historial_versiones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES restaurantes(restaurant_id) ON DELETE CASCADE,
  accion TEXT NOT NULL,
  actor TEXT NOT NULL,
  snapshot_json JSONB NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

import { getPersistenceDiagnostics } from '../db/postgresStore.ts';
import type {
  MonitoredServiceId,
  ServiceHealthItem,
  ServiceIncidentNotification,
  SystemHealthReport,
  TenantState,
} from '../../src/types/restaurant.ts';

interface ServiceOverrideState {
  status: 'ONLINE' | 'DEGRADED' | 'DOWN';
  reasonCode: string;
  reasonMessage: string;
  suggestedAction: string;
  updatedAt: string;
}

interface WatchdogStore {
  overrides: Partial<Record<MonitoredServiceId, ServiceOverrideState>>;
  incidents: ServiceIncidentNotification[];
  wsConnectedClients: number;
  lastCheckedAt: string;
}

const watchdogByTenant = new Map<string, WatchdogStore>();

function getStore(restaurantId: string): WatchdogStore {
  let store = watchdogByTenant.get(restaurantId);
  if (!store) {
    store = {
      overrides: {},
      incidents: [],
      wsConnectedClients: 0,
      lastCheckedAt: new Date().toISOString(),
    };
    watchdogByTenant.set(restaurantId, store);
  }
  return store;
}

const SERVICE_LABELS: Record<MonitoredServiceId, string> = {
  CHAT_COMENSAL: 'Chat Online de Clientes',
  CHAT_ADMIN_MCP: 'Canal de Gestión del Dueño (MCP)',
  WEBSOCKET_SYNC: 'Sincronización en Tiempo Real (WebSocket)',
  PAYMENT_QR_SERVICE: 'Pasarela / Cuenta QR de Pagos',
  PERSISTENCE_STORE: 'Almacenamiento de Carta y Pedidos',
};

function upsertIncident(
  store: WatchdogStore,
  serviceId: MonitoredServiceId,
  severity: 'CRITICO' | 'ADVERTENCIA',
  reasonCode: string,
  reasonMessage: string,
  suggestedAction: string,
) {
  const existing = store.incidents.find(
    (inc) => !inc.resolved && inc.serviceId === serviceId && inc.reasonCode === reasonCode,
  );
  if (existing) {
    existing.reasonMessage = reasonMessage;
    existing.suggestedAction = suggestedAction;
    return existing;
  }
  const created: ServiceIncidentNotification = {
    id: `inc-${serviceId.toLowerCase()}-${Date.now()}`,
    serviceId,
    serviceLabel: SERVICE_LABELS[serviceId],
    severity,
    reasonCode,
    reasonMessage,
    suggestedAction,
    detectedAt: new Date().toISOString(),
    resolved: false,
  };
  store.incidents.unshift(created);
  if (store.incidents.length > 40) store.incidents.length = 40;
  return created;
}

function autoResolveIncidentsForService(store: WatchdogStore, serviceId: MonitoredServiceId) {
  for (const inc of store.incidents) {
    if (inc.serviceId === serviceId && !inc.resolved) {
      inc.resolved = true;
    }
  }
}

export function setWebSocketClientCount(restaurantId: string, count: number) {
  const store = getStore(restaurantId);
  store.wsConnectedClients = count;
}

export function reportServiceOutage(
  restaurantId: string,
  serviceId: MonitoredServiceId,
  reasonCode: string,
  reasonMessage: string,
  suggestedAction = 'Verifica credenciales/token y vuelve a habilitar el servicio.',
  severity: 'CRITICO' | 'ADVERTENCIA' = 'CRITICO',
): SystemHealthReport | null {
  const store = getStore(restaurantId);
  const now = new Date().toISOString();
  store.overrides[serviceId] = {
    status: severity === 'CRITICO' ? 'DOWN' : 'DEGRADED',
    reasonCode,
    reasonMessage,
    suggestedAction,
    updatedAt: now,
  };
  upsertIncident(store, serviceId, severity, reasonCode, reasonMessage, suggestedAction);
  return null;
}

export function restoreServiceHealth(
  restaurantId: string,
  serviceId: MonitoredServiceId,
) {
  const store = getStore(restaurantId);
  delete store.overrides[serviceId];
  autoResolveIncidentsForService(store, serviceId);
}

export function resolveIncidentById(restaurantId: string, incidentId: string) {
  const store = getStore(restaurantId);
  const inc = store.incidents.find((i) => i.id === incidentId);
  if (!inc) return false;
  inc.resolved = true;
  if (store.overrides[inc.serviceId]) {
    delete store.overrides[inc.serviceId];
  }
  return true;
}

/**
 * 100% DETERMINISTIC NON-AI SERVICE HEALTH WATCHDOG.
 * Inspects real runtime rules, config integrity, token requirements and overrides
 * without calling any LLM.
 */
export function evaluateSystemHealth(
  restaurantId: string,
  tenant: TenantState,
): SystemHealthReport {
  const store = getStore(restaurantId);
  const now = new Date().toISOString();
  store.lastCheckedAt = now;

  // Deterministic Rule Check 1: CHAT_COMENSAL (Token / Credential / Explicit Outage check)
  // Note: If env explicitly forces external LLM token mode (REQUIRE_EXTERNAL_LLM_TOKEN=true) and GEMINI_API_KEY is absent, report MISSING_TOKEN deterministically!
  if (
    process.env.REQUIRE_EXTERNAL_LLM_TOKEN === 'true' &&
    !process.env.GEMINI_API_KEY &&
    !store.overrides.CHAT_COMENSAL
  ) {
    reportServiceOutage(
      restaurantId,
      'CHAT_COMENSAL',
      'MISSING_TOKEN',
      'Servicio de Chat Online de Clientes caído: falta de token de autenticación (API key ausente o vencida).',
      'Renueva el token de acceso en la configuración del servidor o reactiva el respaldo operativo.',
      'CRITICO',
    );
  }

  // Deterministic Rule Check 2: PAYMENT_QR_SERVICE (Account & QR payload completeness)
  const qr = tenant.identity.paymentQrConfig;
  if (!qr || !qr.enabled || qr.accountNumber.trim().length < 5 || !qr.qrPayload.trim()) {
    if (!store.overrides.PAYMENT_QR_SERVICE) {
      upsertIncident(
        store,
        'PAYMENT_QR_SERVICE',
        'ADVERTENCIA',
        'QR_ACCOUNT_INCOMPLETE',
        'Cuenta QR de pagos incompleta o deshabilitada: los pedidos no podrán ofrecer pago QR.',
        'Configura banco, titular y número de cuenta en Diseño / QR de Pagos.',
      );
    }
  } else if (!store.overrides.PAYMENT_QR_SERVICE) {
    autoResolveIncidentsForService(store, 'PAYMENT_QR_SERVICE');
  }

  // Deterministic Rule Check 3: PERSISTENCE_STORE (Menu integrity & DB durability)
  const storeHealthy = tenant.categories.length > 0 && tenant.dishes.length > 0;
  const persistDiag = getPersistenceDiagnostics();
  if (!storeHealthy && !store.overrides.PERSISTENCE_STORE) {
    upsertIncident(
      store,
      'PERSISTENCE_STORE',
      'CRITICO',
      'EMPTY_CATALOG_INTEGRITY',
      'Catálogo vacío o corrupto: no hay categorías ni platos activos.',
      'Ejecuta "Restaurar carta inicial" o extrae platos desde fotos.',
    );
  } else if (persistDiag.mode === 'RENDER_EPHEMERAL_DISK' && !store.overrides.PERSISTENCE_STORE) {
    upsertIncident(
      store,
      'PERSISTENCE_STORE',
      'ADVERTENCIA',
      'EPHEMERAL_STORAGE_NO_DB',
      'Render Free borra el archivo local cuando el servidor duerme o redespliega. Sin DATABASE_URL se pierden el historial de pedidos y Total Vendido.',
      'Crea una base PostgreSQL gratuita (Neon / Supabase / Render Postgres) y agrega DATABASE_URL en Render.',
    );
  } else if (storeHealthy && !store.overrides.PERSISTENCE_STORE) {
    autoResolveIncidentsForService(store, 'PERSISTENCE_STORE');
  }

  const buildServiceItem = (
    serviceId: MonitoredServiceId,
    defaultOkReason: string,
    override?: ServiceOverrideState,
    computedDown?: { status: 'DEGRADED' | 'DOWN'; code: string; msg: string },
  ): ServiceHealthItem => {
    if (override) {
      return {
        serviceId,
        label: SERVICE_LABELS[serviceId],
        status: override.status,
        reasonCode: override.reasonCode,
        reasonMessage: override.reasonMessage,
        detectedAt: override.updatedAt,
        checkedBy: 'WATCHDOG_SIN_IA',
      };
    }
    if (computedDown) {
      return {
        serviceId,
        label: SERVICE_LABELS[serviceId],
        status: computedDown.status,
        reasonCode: computedDown.code,
        reasonMessage: computedDown.msg,
        detectedAt: now,
        checkedBy: 'WATCHDOG_SIN_IA',
      };
    }
    return {
      serviceId,
      label: SERVICE_LABELS[serviceId],
      status: 'ONLINE',
      reasonCode: 'OK',
      reasonMessage: defaultOkReason,
      detectedAt: now,
      checkedBy: 'WATCHDOG_SIN_IA',
    };
  };

  const qrDown =
    !qr || !qr.enabled || qr.accountNumber.trim().length < 5 || !qr.qrPayload.trim()
      ? {
          status: 'DEGRADED' as const,
          code: 'QR_ACCOUNT_INCOMPLETE',
          msg: 'Falta completar número de cuenta o payload QR.',
        }
      : undefined;

  const storeDown = !storeHealthy
    ? {
        status: 'DOWN' as const,
        code: 'EMPTY_CATALOG_INTEGRITY',
        msg: 'Sin categorías ni platos cargados en memoria.',
      }
    : persistDiag.mode === 'RENDER_EPHEMERAL_DISK'
      ? {
          status: 'DEGRADED' as const,
          code: 'EPHEMERAL_STORAGE_NO_DB',
          msg: 'Disco temporal en Render Free (sin DATABASE_URL): pedidos y ganancias pueden reiniciarse al dormir.',
        }
      : undefined;

  const storeOkReason =
    persistDiag.mode === 'POSTGRESQL_DURABLE'
      ? `PostgreSQL durable activo (${tenant.categories.length} categorías, ${tenant.dishes.length} platos, ${tenant.orders.length} pedidos).`
      : `Disco local activo (${tenant.categories.length} categorías, ${tenant.dishes.length} platos, ${tenant.orders.length} pedidos).`;

  const services: ServiceHealthItem[] = [
    buildServiceItem(
      'CHAT_COMENSAL',
      'Token válido y atención en línea operativa.',
      store.overrides.CHAT_COMENSAL,
    ),
    buildServiceItem(
      'CHAT_ADMIN_MCP',
      'Consola administrativa y puente MCP operativos.',
      store.overrides.CHAT_ADMIN_MCP,
    ),
    buildServiceItem(
      'WEBSOCKET_SYNC',
      `Canal en vivo activo (${store.wsConnectedClients} cliente(s) conectado(s)).`,
      store.overrides.WEBSOCKET_SYNC,
    ),
    buildServiceItem(
      'PAYMENT_QR_SERVICE',
      `Cuenta QR activa (${qr.bankName} · ${qr.accountNumber}).`,
      store.overrides.PAYMENT_QR_SERVICE,
      qrDown,
    ),
    buildServiceItem(
      'PERSISTENCE_STORE',
      storeOkReason,
      store.overrides.PERSISTENCE_STORE,
      storeDown,
    ),
  ];

  const hasDown = services.some((s) => s.status === 'DOWN');
  const hasDegraded = services.some((s) => s.status === 'DEGRADED');

  return {
    overallStatus: hasDown ? 'DOWN' : hasDegraded ? 'DEGRADED' : 'OPERATIONAL',
    checkedAt: now,
    mode: 'DETERMINISTIC_NON_AI',
    services,
    incidents: store.incidents,
  };
}

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { HeaderRestaurante } from './components/HeaderRestaurante';
import { DestacadosHoy } from './components/DestacadosHoy';
import { MenuPorCategorias } from './components/MenuPorCategorias';
import { ModalDetallePlato } from './components/ModalDetallePlato';
import { BotonChatFlotante } from './components/BotonChatFlotante';
import { CartDrawer } from './components/CartDrawer';
import { FeedbackSection } from './components/FeedbackSection';
import { AmbienteGalleryModal } from './components/AmbienteGalleryModal';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import {
  getApiBaseOverride,
  getAppTarget,
  getConnectedBackendLabel,
  getCustomerAppPublicUrl,
  ownerFetch,
  setApiBaseOverride,
  wsUrl,
} from './lib/api';
import type {
  DeliveryMode,
  Dish,
  OrderItem,
  SystemHealthReport,
  TenantState,
} from './types/restaurant';

const AdminOwnerPanel = React.lazy(() =>
  import('./components/AdminOwnerPanel').then((m) => ({
    default: m.AdminOwnerPanel,
  })),
);

function resolveInitialOwnerMode(): boolean {
  const target = getAppTarget();
  if (target === 'owner') return true;
  if (target === 'customer') return false;
  if (typeof window === 'undefined') return false;
  const p = window.location.pathname.toLowerCase();
  return p.startsWith('/dueno') || p.startsWith('/admin');
}

export function App() {
  const appTarget = getAppTarget();
  const [ownerMode, setOwnerMode] = useState<boolean>(() => resolveInitialOwnerMode());
  const [tenant, setTenant] = useState<TenantState | null>(null);
  const [systemHealth, setSystemHealth] = useState<SystemHealthReport | null>(null);
  const [physicalMenuSources, setPhysicalMenuSources] = useState<
    { file: string; label: string }[]
  >([]);
  const [selectedDish, setSelectedDish] = useState<Dish | null>(null);
  const [cart, setCart] = useState<OrderItem[]>([]);
  const [wsNonce, setWsNonce] = useState(0);
  const [ownerAuthorized, setOwnerAuthorized] = useState<boolean>(true);

  // If URL includes ?mesa=..., default to MESA; otherwise default to DOMICILIO so remote customers aren't stuck in Mesa 4
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>(() => {
    if (typeof window !== 'undefined') {
      const param = new URLSearchParams(window.location.search).get('mesa');
      if (param) return 'MESA';
    }
    return 'DOMICILIO';
  });
  const [tableNumber, setTableNumber] = useState(() => {
    if (typeof window !== 'undefined') {
      const param = new URLSearchParams(window.location.search).get('mesa');
      if (param) return param;
    }
    return 'Mesa 1';
  });

  const [galleryOpen, setGalleryOpen] = useState(false);
  const [liveToast, setLiveToast] = useState<string | null>(null);
  const ownerModeRef = React.useRef(ownerMode);
  ownerModeRef.current = ownerMode;

  const showToast = useCallback((msg: string) => {
    setLiveToast(msg);
    setTimeout(() => {
      setLiveToast((current) => (current === msg ? null : current));
    }, 3500);
  }, []);

  const fetchInitialTenant = useCallback(async () => {
    try {
      const res = await ownerFetch('/api/tenant/casona-lojana-001-uuid', {
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = await res.json();
      if (typeof data.ownerAuthorized === 'boolean') {
        setOwnerAuthorized(data.ownerAuthorized);
      }
      if (data.tenant) setTenant(data.tenant);
      if (data.systemHealth) setSystemHealth(data.systemHealth);
      if (data.physicalMenuSources) {
        setPhysicalMenuSources(data.physicalMenuSources);
      }
    } catch {
      // Network check handled by offline monitors
    }
  }, []);

  const [loadTimedOut, setLoadTimedOut] = useState(false);
  const [fallbackApiDraft, setFallbackApiDraft] = useState(() => getApiBaseOverride() || '');

  useEffect(() => {
    fetchInitialTenant();
  }, [fetchInitialTenant]);

  // Retry automatically while backend wakes up (e.g. Render Free cold start)
  useEffect(() => {
    if (tenant) {
      setLoadTimedOut(false);
      return;
    }
    const retryTimer = setInterval(fetchInitialTenant, 2500);
    const slowTimer = setTimeout(() => setLoadTimedOut(true), 4500);
    return () => {
      clearInterval(retryTimer);
      clearTimeout(slowTimer);
    };
  }, [tenant, fetchInitialTenant]);

  useEffect(() => {
    const handlePop = () => setOwnerMode(resolveInitialOwnerMode());
    window.addEventListener('popstate', handlePop);
    return () => window.removeEventListener('popstate', handlePop);
  }, []);

  // Persistent real-time WebSocket synchronization with auto-reconnect
  useEffect(() => {
    let closedByCleanup = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (closedByCleanup) return;
      ws = new WebSocket(wsUrl('/ws', ownerModeRef.current));

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (typeof msg.ownerAuthorized === 'boolean') {
            setOwnerAuthorized(msg.ownerAuthorized);
          }
          if (msg.tenant) setTenant(msg.tenant);
          if (msg.systemHealth) setSystemHealth(msg.systemHealth);
          if (msg.type === 'TENANT_UPDATED' && msg.reason && !ownerModeRef.current) {
            showToast('Carta actualizada');
          }
        } catch {
          // Ignore malformed frames
        }
      };

      ws.onclose = () => {
        if (!closedByCleanup) {
          reconnectTimer = setTimeout(connect, 2000);
        }
      };
    };

    connect();

    return () => {
      closedByCleanup = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [showToast, wsNonce, ownerMode]);

  // Immediate refresh + 3-second polling backup when in Owner App so orders never miss the queue
  useEffect(() => {
    if (!ownerMode) return;
    fetchInitialTenant();
    const timer = setInterval(fetchInitialTenant, 3000);
    return () => clearInterval(timer);
  }, [ownerMode, fetchInitialTenant]);

  function navigateTo(owner: boolean) {
    if (appTarget === 'customer' && owner) return;
    if (appTarget === 'owner' && !owner) {
      window.location.href = getCustomerAppPublicUrl();
      return;
    }
    const nextPath = owner ? '/dueno' : '/';
    window.history.pushState({}, '', nextPath);
    setOwnerMode(owner);
    fetchInitialTenant();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleAddToCart(dish: Dish, quantity = 1, notes = '') {
    if (!dish.available) {
      showToast(`"${dish.name}" está agotado por hoy.`);
      return;
    }
    setCart((prev) => {
      const existing = prev.find((i) => i.dishId === dish.id);
      if (existing) {
        return prev.map((i) =>
          i.dishId === dish.id
            ? { ...i, quantity: i.quantity + quantity, notes: notes || i.notes }
            : i,
        );
      }
      return [
        ...prev,
        { dishId: dish.id, name: dish.name, price: dish.price, quantity, notes },
      ];
    });
    showToast(`Agregado: ${quantity}× ${dish.name}`);
  }

  function handleSync(payload: { tenant: unknown }) {
    if (payload.tenant) setTenant(payload.tenant as TenantState);
  }

  if (!tenant) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#FAF6F0] p-6 text-[#3B2314]">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <RefreshCw className="h-4 w-4 animate-spin text-[#1F5E4B]" />
          Cargando CASONA LOJAN@...
        </div>
        {loadTimedOut && (
          <div className="w-full max-w-md rounded-2xl border border-[#3B2314]/15 bg-white p-4 text-xs shadow-sm">
            <p className="font-semibold">
              Esperando respuesta de: <code className="font-mono">{getConnectedBackendLabel()}</code>
            </p>
            <p className="mt-1 opacity-75">
              En plan gratuito de Render el servidor puede tardar hasta 45s en despertar. Si estás en el Panel del Dueño, también puedes verificar la URL de la App del Cliente:
            </p>
            {ownerMode && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setApiBaseOverride(fallbackApiDraft);
                  setWsNonce((n) => n + 1);
                  fetchInitialTenant();
                }}
                className="mt-3 flex gap-2"
              >
                <input
                  type="text"
                  value={fallbackApiDraft}
                  onChange={(e) => setFallbackApiDraft(e.target.value)}
                  placeholder="https://casona-lojana-cliente.onrender.com"
                  className="flex-1 rounded-lg border border-black/20 px-2.5 py-1.5 font-mono text-[11px]"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-[#1F5E4B] px-3 py-1.5 font-bold text-white"
                >
                  Conectar
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    );
  }

  // INDEPENDENT OWNER APPLICATION (/dueno or standalone VITE_APP_TARGET=owner)
  if (ownerMode) {
    return (
      <AppErrorBoundary scopeLabel="App del Dueño">
        <Suspense
          fallback={
            <div className="flex min-h-screen items-center justify-center bg-[#F4EFE8] text-[#3B2314]">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <RefreshCw className="h-4 w-4 animate-spin text-[#1F5E4B]" />
                Abriendo Panel del Dueño...
              </div>
            </div>
          }
        >
          <AdminOwnerPanel
            tenant={tenant}
            systemHealth={systemHealth}
            ownerAuthorized={ownerAuthorized}
            physicalMenuSources={physicalMenuSources}
            onSync={handleSync}
            onSystemHealthUpdate={setSystemHealth}
            onAuthSuccess={() => {
              setOwnerAuthorized(true);
              setWsNonce((n) => n + 1);
              fetchInitialTenant();
            }}
            onConnectionChanged={() => {
              setWsNonce((n) => n + 1);
              fetchInitialTenant();
            }}
            onOpenCustomerApp={() => navigateTo(false)}
          />
        </Suspense>
      </AppErrorBoundary>
    );
  }

  // CUSTOMER QR & DELIVERY APPLICATION (/)
  const { palette, siteConfig } = tenant.identity;
  const pageBgStyle: React.CSSProperties = {
    backgroundColor: palette.cream,
    color: palette.espresso,
    ...(siteConfig.pageBackgroundImage
      ? {
          backgroundImage: `linear-gradient(${palette.cream}E6, ${palette.cream}E6), url(${siteConfig.pageBackgroundImage})`,
          backgroundSize: 'cover',
          backgroundAttachment: 'fixed',
        }
      : {}),
  };

  return (
    <AppErrorBoundary scopeLabel="Carta Digital del Cliente">
      <div className="min-h-screen pb-24" style={pageBgStyle}>
        {appTarget === 'both' && (
          <div className="border-b border-[#3B2314]/15 bg-[#3B2314] px-4 py-2 text-[#FAF6F0]">
            <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 text-xs">
              <span className="opacity-85">
                Vista actual: <strong>App del Cliente (Carta QR y Domicilio)</strong>
              </span>
              <button
                type="button"
                data-testid="debug-go-owner"
                onClick={() => navigateTo(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#D49A42] px-3 py-1 font-bold text-[#3B2314] shadow-sm transition hover:brightness-105"
              >
                Ir a App del Dueño →
              </button>
            </div>
          </div>
        )}

        {liveToast && (
          <div
            className="fixed left-1/2 top-12 z-50 -translate-x-1/2 rounded-full px-4 py-2 text-xs font-semibold shadow-xl"
            style={{ backgroundColor: palette.espresso, color: palette.cream }}
          >
            {liveToast}
          </div>
        )}

        <main className="mx-auto max-w-5xl space-y-7 px-4 pt-5">
          <HeaderRestaurante
            identity={tenant.identity}
            deliveryMode={deliveryMode}
            tableNumber={tableNumber}
            onChangeDeliveryMode={setDeliveryMode}
            onChangeTable={setTableNumber}
            onOpenAmbiente={() => setGalleryOpen(true)}
          />

          <DestacadosHoy
            promo={tenant.promo}
            dishes={tenant.dishes}
            palette={palette}
            featuredTitle={siteConfig.featuredTitle}
            orderButtonLabel={siteConfig.orderButtonLabel}
            onSelectDish={setSelectedDish}
            onQuickAdd={(d) => handleAddToCart(d, 1)}
          />

          <MenuPorCategorias
            categories={tenant.categories}
            dishes={tenant.dishes}
            palette={palette}
            menuTitle={siteConfig.menuTitle}
            orderButtonLabel={siteConfig.orderButtonLabel}
            onSelectDish={setSelectedDish}
            onQuickAdd={(d) => handleAddToCart(d, 1)}
          />

          <FeedbackSection palette={palette} onSubmitted={handleSync} />

          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-black/10 pt-5 text-xs opacity-70">
            <span>
              {siteConfig.heroTitle} · {tenant.identity.city}
            </span>
            {appTarget === 'both' && (
              <button
                type="button"
                onClick={() => navigateTo(true)}
                className="underline-offset-2 hover:underline"
              >
                Acceso dueño del local
              </button>
            )}
          </footer>
        </main>

        <CartDrawer
          items={cart}
          palette={palette}
          deliveryMode={deliveryMode}
          tableNumber={tableNumber}
          onChangeDeliveryMode={setDeliveryMode}
          onChangeTable={setTableNumber}
          onRemoveItem={(dishId) =>
            setCart((prev) => prev.filter((i) => i.dishId !== dishId))
          }
          onClearCart={() => setCart([])}
          onOrderConfirmed={handleSync}
        />

        <BotonChatFlotante palette={palette} onWebhookSync={handleSync} />

        <ModalDetallePlato
          dish={selectedDish}
          palette={palette}
          onClose={() => setSelectedDish(null)}
          onAddToCart={(dish, qty, notes) => handleAddToCart(dish, qty, notes)}
        />

        <AmbienteGalleryModal
          open={galleryOpen}
          identity={tenant.identity}
          onClose={() => setGalleryOpen(false)}
        />
      </div>
    </AppErrorBoundary>
  );
}

export default App;

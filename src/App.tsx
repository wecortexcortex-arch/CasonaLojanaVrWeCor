import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { HeaderRestaurante } from './components/HeaderRestaurante';
import { DestacadosHoy } from './components/DestacadosHoy';
import { MenuPorCategorias } from './components/MenuPorCategorias';
import { ModalDetallePlato } from './components/ModalDetallePlato';
import { BotonChatFlotante } from './components/BotonChatFlotante';
import { CartDrawer } from './components/CartDrawer';
import { FeedbackSection } from './components/FeedbackSection';
import { AdminOwnerPanel } from './components/AdminOwnerPanel';
import { AmbienteGalleryModal } from './components/AmbienteGalleryModal';
import type {
  DeliveryMode,
  Dish,
  OrderItem,
  SystemHealthReport,
  TenantState,
} from './types/restaurant';

function isOwnerRoute(): boolean {
  if (typeof window === 'undefined') return false;
  const p = window.location.pathname.toLowerCase();
  return p.startsWith('/dueno') || p.startsWith('/admin');
}

export function App() {
  const [ownerMode, setOwnerMode] = useState<boolean>(() => isOwnerRoute());
  const [tenant, setTenant] = useState<TenantState | null>(null);
  const [systemHealth, setSystemHealth] = useState<SystemHealthReport | null>(null);
  const [physicalMenuSources, setPhysicalMenuSources] = useState<
    { file: string; label: string }[]
  >([]);
  const [selectedDish, setSelectedDish] = useState<Dish | null>(null);
  const [cart, setCart] = useState<OrderItem[]>([]);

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
      const res = await fetch('/api/tenant/casona-lojana-001-uuid', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (data.tenant) setTenant(data.tenant);
      if (data.systemHealth) setSystemHealth(data.systemHealth);
      if (data.physicalMenuSources) {
        setPhysicalMenuSources(data.physicalMenuSources);
      }
    } catch {
      // Network check handled by offline monitors
    }
  }, []);

  useEffect(() => {
    fetchInitialTenant();
  }, [fetchInitialTenant]);

  useEffect(() => {
    const handlePop = () => setOwnerMode(isOwnerRoute());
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
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${protocol}//${window.location.host}/ws`);

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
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
  }, [showToast]);

  // Immediate refresh + 3-second polling backup when in Owner App so orders never miss the queue
  useEffect(() => {
    if (!ownerMode) return;
    fetchInitialTenant();
    const timer = setInterval(fetchInitialTenant, 3000);
    return () => clearInterval(timer);
  }, [ownerMode, fetchInitialTenant]);

  function navigateTo(owner: boolean) {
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
      <div className="flex min-h-screen items-center justify-center bg-[#FAF6F0] text-[#3B2314]">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <RefreshCw className="h-4 w-4 animate-spin text-[#1F5E4B]" />
          Cargando CASONA LOJAN@...
        </div>
      </div>
    );
  }

  // INDEPENDENT OWNER APPLICATION (/dueno or /admin)
  if (ownerMode) {
    return (
      <AdminOwnerPanel
        tenant={tenant}
        systemHealth={systemHealth}
        physicalMenuSources={physicalMenuSources}
        onSync={handleSync}
        onSystemHealthUpdate={setSystemHealth}
        onOpenCustomerApp={() => navigateTo(false)}
      />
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
    <div className="min-h-screen pb-24" style={pageBgStyle}>
      {/* TEMPORARY DEBUG BAR: remove before public launch */}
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
            Debug (temporal): Ir a App del Dueño →
          </button>
        </div>
      </div>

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
          <button
            type="button"
            onClick={() => navigateTo(true)}
            className="underline-offset-2 hover:underline"
          >
            Acceso dueño del local
          </button>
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
  );
}

export default App;

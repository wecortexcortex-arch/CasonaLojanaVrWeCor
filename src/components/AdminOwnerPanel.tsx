import React, { useEffect, useRef, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import {
  Send,
  RotateCcw,
  Power,
  Trash2,
  Plus,
  Edit3,
  Bot,
  ClipboardList,
  Palette,
  QrCode,
  Star,
  MessageSquareWarning,
  Printer,
  Download,
  Share2,
  Paperclip,
  Image as ImageIcon,
  ExternalLink,
  CheckCircle2,
  Home,
  UtensilsCrossed,
  Sparkles,
  BellRing,
  Smartphone,
  DollarSign,
  CalendarSync,
  Copy,
  MessageCircle,
  X,
  WifiOff,
  ShieldAlert,
  Activity,
  Lock,
  LogOut,
  XCircle,
  Link2,
} from 'lucide-react';
import {
  apiUrl,
  getApiBaseOverride,
  getAppTarget,
  getConnectedBackendLabel,
  getCustomerAppPublicUrl,
  mediaUrl,
  ownerFetch,
  setApiBaseOverride,
  setOwnerToken,
} from '../lib/api';
import type {
  AiSuggestion,
  ChatBubble,
  Dish,
  MenuCategory,
  Order,
  PaymentQrConfig,
  SystemHealthReport,
  TenantState,
} from '../types/restaurant';

interface AdminOwnerPanelProps {
  tenant: TenantState;
  systemHealth?: SystemHealthReport | null;
  ownerAuthorized?: boolean;
  physicalMenuSources: { file: string; label: string }[];
  onSync: (payload: { tenant: TenantState }) => void;
  onSystemHealthUpdate?: (health: SystemHealthReport) => void;
  onAuthSuccess?: () => void;
  onConnectionChanged?: () => void;
  onOpenCustomerApp: () => void;
}

type OwnerTab = 'IA_PEDIDOS' | 'CARTA_CRUD' | 'DISENO' | 'QR_QUEJAS' | 'MOVIL_GUIA';

const OWNER_QUICK_COMMANDS = [
  'Cambia el menú agregando fotos a cada plato',
  'Agrega promoción con imagen Combo Café + Humita $3.25 | Disponible toda la tarde',
  'Agrega plato Seco de Chivo Lojano $7.50',
  'Se acabó el tamal lojano por hoy',
  'Cambia el fondo de portada al patio central',
  'Cambia el eslogan a: Tradición y café de altura en Loja',
  'Cambia el color principal a vino',
  'Agrega categoría Bebidas Frías',
  'Es otro día: cambia todo el menú a Domingo Lojano',
  'Es otro día: cambia todo el menú a Menú Ejecutivo',
  'Extraer carta desde fotos adjuntas',
  'Deshacer último cambio',
];

const GENERATED_CULINARY_MEDIA = [
  { file: '/media/promo_combo_casona_1797034224390.jpg', label: 'Promo Combo Café + Humitas + Croissants' },
  { file: '/media/dish_desayuno_lojano_1797034223664.jpg', label: 'Foto Plato — Desayunos & Bolón Lojano' },
  { file: '/media/dish_tamal_humita_1797034223461.jpg', label: 'Foto Plato — Tamal & Humita Lojana' },
  { file: '/media/dish_cecina_lojana_1797034224070.jpg', label: 'Foto Plato — Cecina Lojana & Fuertes' },
  { file: '/media/dish_repe_sopa_1797034224076.jpg', label: 'Foto Plato — Repe Lojano & Sopas' },
  { file: '/media/dish_cafe_especialidad_1797034225309.jpg', label: 'Foto Plato — Café & Postres Artesanales' },
];

export const AdminOwnerPanel: React.FC<AdminOwnerPanelProps> = ({
  tenant,
  systemHealth: externalSystemHealth,
  ownerAuthorized = true,
  physicalMenuSources,
  onSync,
  onSystemHealthUpdate,
  onAuthSuccess,
  onConnectionChanged,
  onOpenCustomerApp,
}) => {
  const [activeTab, setActiveTab] = useState<OwnerTab>('IA_PEDIDOS');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [showServerConnect, setShowServerConnect] = useState(false);
  const [serverUrlDraft, setServerUrlDraft] = useState(() => getApiBaseOverride() || '');
  const [authState, setAuthState] = useState<{
    checked: boolean;
    pinRequired: boolean;
    authenticated: boolean;
  }>({ checked: false, pinRequired: false, authenticated: true });
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [localHealth, setLocalHealth] = useState<SystemHealthReport | null>(
    externalSystemHealth || null,
  );
  const systemHealth = externalSystemHealth || localHealth;
  const [ownerChatOnline, setOwnerChatOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [checkingChatHealth, setCheckingChatHealth] = useState(false);

  // AI Chat state
  const [chatInput, setChatInput] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [attachmentType, setAttachmentType] = useState<'image' | 'video'>('image');
  const [showAttachPicker, setShowAttachPicker] = useState(false);
  const [messages, setMessages] = useState<ChatBubble[]>([
    {
      id: 'owner-welcome',
      sender: 'bot',
      text: '¡Hola! Soy tu asistente de gestión conectado a la página web de CASONA LOJAN@. Pídeme agregar/editar/eliminar platos (con foto o video), crear categorías, cambiar textos, colores o fondos, extraer platos de tus fotos de la carta o deshacer cambios.',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);

  // CRUD state for dishes & categories
  const [dishFilter, setDishFilter] = useState('');
  const [editingDish, setEditingDish] = useState<Dish | null>(null);
  const [newDish, setNewDish] = useState({
    name: '',
    description: '',
    price: '',
    categoryId: tenant.categories[0]?.id || '',
    photo: '',
    video: '',
    featured: false,
  });
  const [newCatName, setNewCatName] = useState('');
  const [newCatSub, setNewCatSub] = useState('');
  const [editingCat, setEditingCat] = useState<MenuCategory | null>(null);

  // Appearance state
  const [texts, setTexts] = useState({ ...tenant.identity.siteConfig });
  const [hours, setHours] = useState({ ...tenant.identity.hours });
  const [colors, setColors] = useState({ ...tenant.identity.palette });
  const [bgType, setBgType] = useState<'image' | 'video'>(
    tenant.identity.siteConfig.heroBackground.type,
  );
  const [bgUrl, setBgUrl] = useState(tenant.identity.siteConfig.heroBackground.url);
  const [pageBgUrl, setPageBgUrl] = useState(
    tenant.identity.siteConfig.pageBackgroundImage || '',
  );
  const [promoDraft, setPromoDraft] = useState({ ...tenant.promo });
  const [qrPaymentDraft, setQrPaymentDraft] = useState<PaymentQrConfig>({
    ...tenant.identity.paymentQrConfig,
  });
  const [orderHistoryFilter, setOrderHistoryFilter] = useState<'ALL' | 'FINALIZADO' | 'CANCELADO'>('ALL');

  const qrCanvasWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setTexts({ ...tenant.identity.siteConfig });
    setHours({ ...tenant.identity.hours });
    setColors({ ...tenant.identity.palette });
    setBgType(tenant.identity.siteConfig.heroBackground.type);
    setBgUrl(tenant.identity.siteConfig.heroBackground.url);
    setPageBgUrl(tenant.identity.siteConfig.pageBackgroundImage || '');
    setPromoDraft({ ...tenant.promo });
    setQrPaymentDraft({ ...tenant.identity.paymentQrConfig });
  }, [tenant]);

  useEffect(() => {
    if (authState.checked && authState.pinRequired && !ownerAuthorized) {
      setOwnerToken('');
      setAuthState((prev) => ({ ...prev, authenticated: false }));
    }
  }, [ownerAuthorized, authState.checked, authState.pinRequired]);

  function handleUnauthorized() {
    setOwnerToken('');
    setAuthState({ checked: true, pinRequired: true, authenticated: false });
    notify('Sesión de dueño expirada o PIN requerido.');
  }

  async function checkOwnerAuthStatus() {
    try {
      const res = await ownerFetch('/api/owner/auth-status', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      setAuthState({
        checked: true,
        pinRequired: Boolean(data.pinRequired),
        authenticated: Boolean(data.authenticated),
      });
    } catch {
      setAuthState((prev) => ({ ...prev, checked: true }));
    }
  }

  async function handlePinSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!pinInput.trim() || busy) return;
    setBusy(true);
    setPinError(null);
    try {
      const res = await fetch(apiUrl('/api/owner/auth'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: pinInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setPinError(data.error || 'PIN incorrecto.');
        return;
      }
      if (data.token) {
        setOwnerToken(data.token);
      }
      setPinInput('');
      setAuthState({
        checked: true,
        pinRequired: Boolean(data.pinRequired),
        authenticated: true,
      });
      onAuthSuccess?.();
      notify('Acceso de dueño desbloqueado.');
    } catch {
      setPinError('No pudimos validar el PIN con el servidor.');
    } finally {
      setBusy(false);
    }
  }

  async function refreshDeterministicHealth() {
    try {
      const res = await fetch(apiUrl('/api/system/health'), { cache: 'no-store' });
      if (!res.ok) return;
      const report = (await res.json()) as SystemHealthReport;
      setLocalHealth(report);
      onSystemHealthUpdate?.(report);
    } catch {
      // Ignore network hiccup
    }
  }

  async function triggerDeterministicTokenOutage() {
    setBusy(true);
    try {
      const res = await ownerFetch('/api/system/incidents/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          restaurantId: tenant.identity.restaurant_id,
          serviceId: 'CHAT_COMENSAL',
          reasonCode: 'MISSING_TOKEN',
          reasonMessage:
            'Chat Online de Clientes caído: falta de token o credencial expirada (detectado sin IA).',
          suggestedAction: 'Renueva el token de servicio o pulsa "Restaurar Chat Clientes".',
        }),
      });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      const report = (await res.json()) as SystemHealthReport;
      setLocalHealth(report);
      onSystemHealthUpdate?.(report);
      notify('Alerta sin IA generada: Chat de Clientes caído por falta de token.');
    } finally {
      setBusy(false);
    }
  }

  async function restoreDeterministicService(serviceId: string) {
    setBusy(true);
    try {
      const res = await ownerFetch('/api/system/incidents/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          restaurantId: tenant.identity.restaurant_id,
          serviceId,
        }),
      });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      const report = (await res.json()) as SystemHealthReport;
      setLocalHealth(report);
      onSystemHealthUpdate?.(report);
      notify('Servicio restaurado y verificado por el monitor automático.');
    } finally {
      setBusy(false);
    }
  }

  async function checkOwnerChatHealth() {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setOwnerChatOnline(false);
      return;
    }
    setCheckingChatHealth(true);
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 3500);
      const res = await fetch(apiUrl('/api/chat/health'), {
        cache: 'no-store',
        signal: controller.signal,
      });
      clearTimeout(t);
      if (!res.ok) {
        setOwnerChatOnline(false);
        return;
      }
      const data = await res.json();
      setOwnerChatOnline(Boolean(data.ok && data.brains?.admin === 'ONLINE'));
    } catch {
      setOwnerChatOnline(false);
    } finally {
      setCheckingChatHealth(false);
    }
  }

  useEffect(() => {
    checkOwnerAuthStatus();
    checkOwnerChatHealth();
    refreshDeterministicHealth();
    const interval = setInterval(() => {
      checkOwnerAuthStatus();
      checkOwnerChatHealth();
      refreshDeterministicHealth();
    }, 5000);
    const onOnline = () => {
      checkOwnerAuthStatus();
      checkOwnerChatHealth();
      refreshDeterministicHealth();
    };
    const onOffline = () => setOwnerChatOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      clearInterval(interval);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const customerUrl = getCustomerAppPublicUrl();
  const ownerUrl =
    typeof window !== 'undefined'
      ? getAppTarget() === 'owner'
        ? `${window.location.origin}/`
        : `${window.location.origin}/dueno`
      : 'https://casonalojana.app/dueno';

  function notify(msg: string) {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3200);
  }

  async function callAdminTool(toolName: string, input: Record<string, unknown>) {
    setBusy(true);
    try {
      const res = await ownerFetch('/api/mcp/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          restaurantId: tenant.identity.restaurant_id,
          role: 'ADMIN',
          toolName,
          input,
        }),
      });
      if (res.status === 401) {
        handleUnauthorized();
        return { success: false };
      }
      const data = await res.json();
      if (data.tenant) onSync({ tenant: data.tenant });
      notify(data.message);
      return data;
    } finally {
      setBusy(false);
    }
  }

  async function sendAdminChat(text: string, overrideAttachUrl?: string) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    const attach = overrideAttachUrl ?? (attachmentUrl.trim() || undefined);
    setBusy(true);
    setChatInput('');
    setMessages((prev) => [
      ...prev,
      {
        id: `u-${Date.now()}`,
        sender: 'user',
        text: trimmed,
        attachmentUrl: attach,
        attachmentType: attach ? attachmentType : undefined,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ]);

    try {
      const res = await ownerFetch('/api/chat/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          restaurantId: tenant.identity.restaurant_id,
          role: 'ADMIN',
          sessionId: `owner-${tenant.identity.restaurant_id}`,
          message: trimmed,
          attachmentUrl: attach,
          attachmentType: attach ? attachmentType : undefined,
        }),
      });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      setOwnerChatOnline(true);
      if (data.tenant) onSync({ tenant: data.tenant });
      setAttachmentUrl('');
      setShowAttachPicker(false);
      setMessages((prev) => [
        ...prev,
        {
          id: `b-${Date.now()}`,
          sender: 'bot',
          text: data.reply,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } catch {
      setOwnerChatOnline(false);
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          sender: 'bot',
          text: 'Chat Offline: no se pudo conectar con el servicio en este momento. Verifica la conexión o toca Reconectar.',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } finally {
      setBusy(false);
    }
  }

  async function updateOrderStatus(orderId: string, status: Order['status']) {
    const res = await ownerFetch(`/api/orders/${orderId}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ restaurantId: tenant.identity.restaurant_id, status }),
    });
    if (res.status === 401) {
      handleUnauthorized();
      return;
    }
    const data = await res.json();
    if (!res.ok && data.error) {
      notify(data.error);
      return;
    }
    if (data.tenant) onSync({ tenant: data.tenant });
  }

  async function markFeedbackReviewed(feedbackId: string) {
    const res = await ownerFetch(`/api/feedback/${feedbackId}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        restaurantId: tenant.identity.restaurant_id,
        status: 'REVISADO',
      }),
    });
    if (res.status === 401) {
      handleUnauthorized();
      return;
    }
    const data = await res.json();
    if (data.tenant) onSync({ tenant: data.tenant });
  }

  async function resolveSuggestion(suggestionId: string) {
    const res = await ownerFetch(`/api/suggestions/${suggestionId}/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ restaurantId: tenant.identity.restaurant_id }),
    });
    if (res.status === 401) {
      handleUnauthorized();
      return;
    }
    const data = await res.json();
    if (data.tenant) onSync({ tenant: data.tenant });
  }

  async function applyAiSuggestion(suggestion: AiSuggestion) {
    setBusy(true);
    try {
      if (suggestion.toolName && suggestion.toolInput) {
        const res = await ownerFetch('/api/mcp/execute', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            restaurantId: tenant.identity.restaurant_id,
            role: 'ADMIN',
            toolName: suggestion.toolName,
            input: suggestion.toolInput,
          }),
        });
        if (res.status === 401) {
          handleUnauthorized();
          return;
        }
        const execData = await res.json();
        if (execData.tenant) onSync({ tenant: execData.tenant });
        notify(execData.message);
      }
      await resolveSuggestion(suggestion.id);
    } finally {
      setBusy(false);
    }
  }

  async function simulateStockAlert(dishName = 'Tamal lojano') {
    setBusy(true);
    try {
      const res = await ownerFetch('/api/suggestions/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          restaurantId: tenant.identity.restaurant_id,
          dishName,
        }),
      });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      const data = await res.json();
      if (data.tenant) onSync({ tenant: data.tenant });
      notify('Alerta proactiva generada y lista para enviar por WhatsApp.');
    } finally {
      setBusy(false);
    }
  }

  function buildBrandedQrPosterBlob(): Promise<Blob | null> {
    return new Promise((resolve) => {
      const qrCanvas = qrCanvasWrapRef.current?.querySelector('canvas');
      if (!qrCanvas) return resolve(null);

      const poster = document.createElement('canvas');
      poster.width = 720;
      poster.height = 960;
      const ctx = poster.getContext('2d');
      if (!ctx) return resolve(null);

      // Background
      ctx.fillStyle = tenant.identity.palette.cream;
      ctx.fillRect(0, 0, poster.width, poster.height);

      // Heritage border
      ctx.strokeStyle = tenant.identity.palette.espresso;
      ctx.lineWidth = 14;
      ctx.strokeRect(24, 24, poster.width - 48, poster.height - 48);

      // Header band
      ctx.fillStyle = tenant.identity.palette.espresso;
      ctx.fillRect(42, 42, poster.width - 84, 175);

      ctx.fillStyle = tenant.identity.palette.toastedGold;
      ctx.font = 'bold 22px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('DESDE 2012 · LOJA, ECUADOR', poster.width / 2, 95);

      ctx.fillStyle = tenant.identity.palette.cream;
      ctx.font = 'bold 52px Georgia, serif';
      ctx.fillText(tenant.identity.siteConfig.heroTitle, poster.width / 2, 160);

      // Instruction text
      ctx.fillStyle = tenant.identity.palette.colonialGreen;
      ctx.font = 'bold 28px sans-serif';
      ctx.fillText('ESCANEA NUESTRA CARTA DIGITAL', poster.width / 2, 285);

      // QR card
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(150, 325, 420, 420);
      ctx.strokeStyle = tenant.identity.palette.colonialGreen;
      ctx.lineWidth = 4;
      ctx.strokeRect(150, 325, 420, 420);
      ctx.drawImage(qrCanvas, 180, 355, 360, 360);

      // Footer copy
      ctx.fillStyle = tenant.identity.palette.espresso;
      ctx.font = 'bold 24px sans-serif';
      ctx.fillText('Pide en tu mesa o a domicilio sin descargar apps', poster.width / 2, 805);

      ctx.fillStyle = tenant.identity.palette.terracotta;
      ctx.font = '18px sans-serif';
      ctx.fillText(tenant.identity.siteConfig.address, poster.width / 2, 855);

      poster.toBlob((blob) => resolve(blob), 'image/png');
    });
  }

  async function handleDownloadQrPng() {
    const blob = await buildBrandedQrPosterBlob();
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'QR-Casona-Lojana.png';
    a.click();
    URL.revokeObjectURL(url);
    notify('Imagen PNG del QR descargada.');
  }

  async function handleShareQr() {
    const blob = await buildBrandedQrPosterBlob();
    if (blob && navigator.share) {
      const file = new File([blob], 'QR-Casona-Lojana.png', { type: 'image/png' });
      try {
        await navigator.share({
          title: tenant.identity.siteConfig.heroTitle,
          text: 'Escanea nuestra carta digital o pide a domicilio:',
          url: customerUrl,
          files: [file],
        });
        return;
      } catch {
        // Fallback to link copy / download
      }
    }
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(customerUrl);
      notify('Enlace de la carta copiado al portapapeles.');
    }
  }

  const avgRating =
    tenant.feedbacks.length > 0
      ? (
          tenant.feedbacks.reduce((acc, f) => acc + f.rating, 0) /
          tenant.feedbacks.length
        ).toFixed(1)
      : '5.0';
  const openComplaints = tenant.feedbacks.filter(
    (f) => f.type === 'QUEJA' && f.status === 'NUEVO',
  ).length;
  const activeSuggestions = (tenant.aiSuggestions || []).filter((s) => !s.resolved);
  const activeOrdersQueue = [...tenant.orders]
    .filter((o) => o.status !== 'FINALIZADO' && o.status !== 'CANCELADO')
    .reverse();
  const finalizedOrders = tenant.orders.filter((o) => o.status === 'FINALIZADO');
  const cancelledOrders = tenant.orders.filter((o) => o.status === 'CANCELADO');
  const closedOrders = tenant.orders.filter(
    (o) => o.status === 'FINALIZADO' || o.status === 'CANCELADO',
  );
  const filteredClosedOrders =
    orderHistoryFilter === 'ALL'
      ? closedOrders
      : closedOrders.filter((o) => o.status === orderHistoryFilter);
  const cancelledOrdersCount = cancelledOrders.length;
  const pendingTotalAmount = activeOrdersQueue.reduce((acc, o) => acc + o.total, 0);
  const finalizedTotalAmount = finalizedOrders.reduce((acc, o) => acc + o.total, 0);
  const finalizedTotalUnits = finalizedOrders.reduce(
    (acc, o) => acc + o.items.reduce((s, item) => s + item.quantity, 0),
    0,
  );
  const persistenceService = systemHealth?.services.find(
    (s) => s.serviceId === 'PERSISTENCE_STORE',
  );

  function exportOrderHistoryCsv() {
    const rows = [
      ['ID', 'Fecha', 'Estado', 'Cliente', 'Telefono', 'Modalidad', 'Pago', 'Detalle', 'Total_USD'],
      ...tenant.orders.map((o) => [
        o.id,
        o.finalizedAt || o.createdAt,
        o.status,
        o.customerName,
        o.customerPhone,
        o.deliveryMode === 'DOMICILIO' ? o.deliveryAddress || 'Domicilio' : o.tableNumber || 'Mesa',
        o.paymentMethod || 'CAJA',
        o.items.map((i) => `${i.quantity}x ${i.name}`).join(' | '),
        o.status === 'CANCELADO' ? '0.00' : o.total.toFixed(2),
      ]),
    ];
    const csv = rows
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `historial-pedidos-casona-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    notify('Historial de pedidos exportado en CSV.');
  }

  const filteredDishes = tenant.dishes.filter((d) =>
    d.name.toLowerCase().includes(dishFilter.trim().toLowerCase()),
  );

  if (authState.checked && authState.pinRequired && !authState.authenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4EFE8] p-6 text-[#3B2314]">
        <form
          onSubmit={handlePinSubmit}
          data-testid="owner-pin-gate"
          className="w-full max-w-md rounded-2xl border border-[#3B2314]/15 bg-white p-6 shadow-xl"
        >
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#1F5E4B]">
            <Lock className="h-4 w-4" />
            Protección Anti-Manipulación
          </div>
          <h1 className="mt-2 font-display text-2xl font-bold">
            Acceso Exclusivo del Dueño · {tenant.identity.siteConfig.heroTitle}
          </h1>
          <p className="mt-1 text-xs opacity-75">
            Ingresa tu PIN de administración (<code>OWNER_ACCESS_PIN</code>) para gestionar precios, pedidos en cola y diseño de la web.
          </p>

          {pinError && (
            <div className="mt-3 rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
              {pinError}
            </div>
          )}

          <input
            type="password"
            required
            autoFocus
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
            placeholder="PIN del dueño..."
            className="mt-4 w-full rounded-xl border border-black/20 px-3.5 py-2.5 text-sm focus:border-[#1F5E4B] focus:outline-none"
          />

          <div className="mt-4 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onOpenCustomerApp}
              className="rounded-xl border border-black/15 px-3.5 py-2 text-xs font-semibold hover:bg-black/5"
            >
              Ir a Web del Cliente
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1F5E4B] px-4 py-2 text-xs font-bold text-white hover:bg-[#174839] disabled:opacity-50"
            >
              <Lock className="h-3.5 w-3.5" />
              Desbloquear Panel
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F4EFE8] text-[#3B2314]">
      {/* Owner Top Bar (hidden when printing QR) */}
      <header className="border-b border-[#3B2314]/15 bg-[#3B2314] text-[#FAF6F0] print:hidden">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3.5">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[#D49A42]">
              <span>Panel Independiente del Dueño</span>
              <span className="rounded bg-white/10 px-2 py-0.5 font-mono text-[10px] font-normal normal-case text-[#FAF6F0]/85">
                Servidor Cliente: {getConnectedBackendLabel()}
              </span>
            </div>
            <h1 className="font-display text-2xl font-bold">
              {tenant.identity.siteConfig.heroTitle} · Administración
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="toggle-server-connect"
              onClick={() => setShowServerConnect((s) => !s)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-semibold hover:bg-white/20"
              title="Conectar este panel a la URL de la App del Cliente"
            >
              <Link2 className="h-3.5 w-3.5 text-[#D49A42]" />
              Enlazar App Cliente
            </button>
            {authState.pinRequired && (
              <button
                type="button"
                onClick={handleUnauthorized}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-semibold hover:bg-white/20"
                title="Bloquear sesión de dueño"
              >
                <LogOut className="h-3.5 w-3.5" />
                Bloquear
              </button>
            )}
            <button
              type="button"
              disabled={busy || tenant.snapshots.length === 0}
              onClick={() => callAdminTool('deshacer_ultimo_cambio', {})}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 text-xs font-semibold hover:bg-white/25 disabled:opacity-40"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Deshacer cambio
            </button>

            <button
              type="button"
              onClick={onOpenCustomerApp}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1F5E4B] px-3.5 py-2 text-xs font-bold text-[#FAF6F0] hover:bg-[#174839]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Ver Web del Cliente
            </button>
          </div>
        </div>

        {showServerConnect && (
          <div className="border-t border-white/10 bg-[#2A180E] px-4 py-2.5 text-xs">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setApiBaseOverride(serverUrlDraft);
                setOwnerToken('');
                setShowServerConnect(false);
                checkOwnerAuthStatus();
                checkOwnerChatHealth();
                refreshDeterministicHealth();
                onConnectionChanged?.();
                notify(
                  serverUrlDraft.trim()
                    ? `Conectado al servidor cliente: ${serverUrlDraft.trim()}`
                    : 'Restaurado a servidor local por defecto.',
                );
              }}
              className="mx-auto flex max-w-7xl flex-wrap items-center gap-2"
            >
              <span className="font-semibold text-[#D49A42]">
                URL de la App del Cliente (para recibir sus pedidos en vivo):
              </span>
              <input
                type="url"
                value={serverUrlDraft}
                onChange={(e) => setServerUrlDraft(e.target.value)}
                placeholder="https://casona-lojana-cliente.onrender.com"
                className="min-w-[260px] flex-1 rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-xs text-white placeholder:text-white/50 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-lg bg-[#1F5E4B] px-3 py-1.5 font-bold text-white hover:bg-[#174839]"
              >
                Conectar en vivo
              </button>
              <button
                type="button"
                onClick={() => {
                  setServerUrlDraft('');
                  setApiBaseOverride('');
                  setShowServerConnect(false);
                  onConnectionChanged?.();
                  notify('Restaurado al servidor actual.');
                }}
                className="rounded-lg bg-white/10 px-2.5 py-1.5 text-white/80 hover:bg-white/20"
              >
                Usar actual
              </button>
            </form>
          </div>
        )}

        <div className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 pb-2">
          {(
            [
              {
                id: 'IA_PEDIDOS',
                label: `Canal IA & Cola de Pedidos${activeOrdersQueue.length > 0 ? ` (${activeOrdersQueue.length})` : ''}`,
                icon: Bot,
              },
              { id: 'CARTA_CRUD', label: 'Carta y Categorías (CRUD)', icon: Edit3 },
              { id: 'DISENO', label: 'Diseño, Textos y Fondos', icon: Palette },
              {
                id: 'QR_QUEJAS',
                label: `QR, Calificaciones y Quejas${openComplaints > 0 ? ` (${openComplaints})` : ''}`,
                icon: QrCode,
              },
              {
                id: 'MOVIL_GUIA',
                label: 'Probar en mi Celular',
                icon: Smartphone,
              },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  activeTab === t.id
                    ? 'bg-[#FAF6F0] text-[#3B2314]'
                    : 'text-[#FAF6F0]/80 hover:bg-white/10'
                }`}
              >
                <Icon className="h-4 w-4" />
                {t.label}
              </button>
            );
          })}
        </div>
      </header>

      {toast && (
        <div className="fixed left-1/2 top-4 z-50 -translate-x-1/2 rounded-full bg-[#1F5E4B] px-4 py-2 text-xs font-semibold text-[#FAF6F0] shadow-xl print:hidden">
          {toast}
        </div>
      )}

      <main className="mx-auto max-w-7xl p-4 sm:p-6 print:p-0">
        {/* TAB 1: MONITOR SIN IA + ALERTAS PROACTIVAS + CANAL IA + COLA DE PEDIDOS */}
        {activeTab === 'IA_PEDIDOS' && (
          <div className="space-y-6">
            {/* Deterministic NON-AI Service Watchdog */}
            <section
              data-testid="non-ai-health-monitor"
              className={`rounded-2xl border bg-white p-4 shadow-sm ${
                systemHealth?.overallStatus === 'DOWN'
                  ? 'border-red-500 ring-2 ring-red-500/30'
                  : 'border-[#1F5E4B]/25'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/10 pb-3">
                <div>
                  <h2 className="flex items-center gap-2 font-display text-xl font-bold text-[#3B2314]">
                    {systemHealth?.overallStatus === 'DOWN' ? (
                      <ShieldAlert className="h-5 w-5 text-red-600" />
                    ) : (
                      <Activity className="h-5 w-5 text-[#1F5E4B]" />
                    )}
                    Monitor de Servicios (Sin IA · Diagnóstico Automático)
                    <span
                      data-testid="non-ai-overall-badge"
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        systemHealth?.overallStatus === 'DOWN'
                          ? 'bg-red-600 text-white'
                          : systemHealth?.overallStatus === 'DEGRADED'
                            ? 'bg-amber-500 text-white'
                            : 'bg-[#1F5E4B] text-white'
                      }`}
                    >
                      {systemHealth?.overallStatus === 'DOWN'
                        ? 'SERVICIO CAÍDO'
                        : systemHealth?.overallStatus === 'DEGRADED'
                          ? 'ADVERTENCIA'
                          : 'TODOS OPERATIVOS'}
                    </span>
                  </h2>
                  <p className="text-xs opacity-75">
                    Supervisa sin depender de IA si el chat de clientes, tokens, WebSocket, QR de pagos o catálogo presentan fallas y notifica la causa exacta.
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-testid="simulate-token-outage-btn"
                    disabled={busy}
                    onClick={triggerDeterministicTokenOutage}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
                  >
                    <ShieldAlert className="h-3.5 w-3.5" />
                    Simular caída: Falta de token
                  </button>
                  {systemHealth?.services.some(
                    (s) => s.serviceId === 'CHAT_COMENSAL' && s.status !== 'ONLINE',
                  ) && (
                    <button
                      type="button"
                      data-testid="restore-chat-service-btn"
                      disabled={busy}
                      onClick={() => restoreDeterministicService('CHAT_COMENSAL')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#1F5E4B] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#174839]"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Restaurar Chat Clientes
                    </button>
                  )}
                </div>
              </div>

              {systemHealth && (
                <>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
                    {systemHealth.services.map((svc) => (
                      <div
                        key={svc.serviceId}
                        data-testid={`svc-card-${svc.serviceId}`}
                        className={`rounded-xl border p-2.5 text-[11px] ${
                          svc.status === 'DOWN'
                            ? 'border-red-400 bg-red-50 text-red-900'
                            : svc.status === 'DEGRADED'
                              ? 'border-amber-400 bg-amber-50 text-amber-900'
                              : 'border-black/10 bg-[#FAF6F0]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 font-bold">
                          <span className="truncate">{svc.label}</span>
                          <span
                            className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold text-white ${
                              svc.status === 'DOWN'
                                ? 'bg-red-600'
                                : svc.status === 'DEGRADED'
                                  ? 'bg-amber-600'
                                  : 'bg-[#1F5E4B]'
                            }`}
                          >
                            {svc.status === 'DOWN' ? 'CAÍDO' : svc.status}
                          </span>
                        </div>
                        <div className="mt-1 opacity-85">{svc.reasonMessage}</div>
                      </div>
                    ))}
                  </div>

                  {systemHealth.incidents.filter((i) => !i.resolved).length > 0 && (
                    <div
                      data-testid="non-ai-active-incidents"
                      className="mt-3 space-y-2"
                    >
                      {systemHealth.incidents
                        .filter((i) => !i.resolved)
                        .map((inc) => (
                          <div
                            key={inc.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-xs text-red-900"
                          >
                            <div>
                              <div className="font-bold">
                                [{inc.reasonCode}] {inc.serviceLabel}
                              </div>
                              <div>{inc.reasonMessage}</div>
                              <div className="mt-0.5 text-[11px] opacity-80">
                                Acción sugerida: {inc.suggestedAction}
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => restoreDeterministicService(inc.serviceId)}
                                className="rounded-lg bg-[#1F5E4B] px-2.5 py-1.5 font-bold text-white"
                              >
                                Restaurar
                              </button>
                              <a
                                href={`https://wa.me/?text=${encodeURIComponent(
                                  `ALERTA TÉCNICA CASONA LOJAN@ [${inc.reasonCode}]: ${inc.reasonMessage}`,
                                )}`}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 rounded-lg border border-red-300 bg-white px-2.5 py-1.5 font-semibold text-red-800"
                              >
                                <MessageCircle className="h-3.5 w-3.5" />
                                Notificar WhatsApp
                              </a>
                            </div>
                          </div>
                        ))}
                    </div>
                  )}
                </>
              )}
            </section>

            {/* Proactive AI Alerts & WhatsApp Communication */}
            <section className="rounded-2xl border border-[#B85A3A]/30 bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/10 pb-3">
                <div>
                  <h2 className="flex items-center gap-2 font-display text-xl font-bold text-[#3B2314]">
                    <BellRing className="h-5 w-5 text-[#B85A3A]" />
                    Comunicación Proactiva de la IA ({activeSuggestions.length} alertas activas)
                  </h2>
                  <p className="text-xs opacity-75">
                    La IA monitorea pedidos y reseñas en tiempo real para avisarte aquí y por WhatsApp cuando un plato pueda agotarse.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => simulateStockAlert('Tamal lojano')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#B85A3A] px-3 py-1.5 text-xs font-bold text-white hover:opacity-95 disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Simular alerta: se acabó Tamal lojano
                </button>
              </div>

              {activeSuggestions.length === 0 ? (
                <p className="py-3 text-xs opacity-65">
                  Todo en orden. Cuando un plato registre alta salida o llegue una queja, verás aquí la sugerencia inmediata y el botón para notificar por WhatsApp.
                </p>
              ) : (
                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  {activeSuggestions.map((sug) => {
                    const waText = `Aviso Casona Lojan@ (${sug.title}): ${sug.message}`;
                    const waLink = `https://wa.me/?text=${encodeURIComponent(waText)}`;
                    return (
                      <div
                        key={sug.id}
                        data-testid={`ai-alert-${sug.id}`}
                        className={`flex flex-col justify-between rounded-xl border p-3.5 text-xs ${
                          sug.severity === 'URGENTE'
                            ? 'border-[#B85A3A]/45 bg-[#B85A3A]/8'
                            : 'border-[#D49A42]/50 bg-[#FAF6F0]'
                        }`}
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <span
                              className={`inline-block rounded px-2 py-0.5 text-[10px] font-bold text-white ${
                                sug.severity === 'URGENTE' ? 'bg-[#B85A3A]' : 'bg-[#D49A42] text-[#3B2314]'
                              }`}
                            >
                              {sug.severity === 'URGENTE' ? 'ALERTA URGENTE IA' : 'SUGERENCIA IA'}
                            </span>
                            <button
                              type="button"
                              onClick={() => resolveSuggestion(sug.id)}
                              title="Descartar alerta"
                              className="rounded p-1 opacity-60 hover:bg-black/5 hover:opacity-100"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <div className="mt-1.5 font-bold">{sug.title}</div>
                          <p className="mt-1 opacity-85">{sug.message}</p>
                        </div>

                        <div className="mt-3 flex flex-wrap gap-2">
                          {sug.toolName && sug.actionLabel && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => applyAiSuggestion(sug)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#1F5E4B] px-3 py-1.5 font-bold text-white hover:bg-[#174839]"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {sug.actionLabel}
                            </button>
                          )}
                          <a
                            href={waLink}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg border border-[#1F5E4B]/30 bg-white px-3 py-1.5 font-semibold text-[#1F5E4B] hover:bg-[#1F5E4B]/5"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            Enviar por WhatsApp
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Canal IA */}
            <section
              className={`flex flex-col overflow-hidden rounded-2xl border bg-white shadow-sm ${
                ownerChatOnline ? 'border-black/10' : 'border-red-500 ring-2 ring-red-500/35'
              }`}
            >
              <div
                data-testid="owner-chat-header"
                className={`flex flex-wrap items-center justify-between gap-2 px-4 py-3.5 text-[#FAF6F0] ${
                  ownerChatOnline ? 'bg-[#1F5E4B]' : 'bg-red-700'
                }`}
              >
                <div>
                  <div className="flex items-center gap-2 text-sm font-bold">
                    {ownerChatOnline ? (
                      <Bot className="h-4 w-4 text-[#D49A42]" />
                    ) : (
                      <WifiOff className="h-4 w-4 text-white" />
                    )}
                    <span>Canal IA · WhatsApp / Telegram del Dueño</span>
                    <span
                      data-testid="owner-chat-status-pill"
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        ownerChatOnline
                          ? 'bg-white/15 text-white'
                          : 'bg-white text-red-700'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          ownerChatOnline ? 'bg-emerald-300' : 'bg-red-600'
                        }`}
                      />
                      {ownerChatOnline ? 'En línea' : 'Offline'}
                    </span>
                  </div>
                  <p className="text-[11px] opacity-85">
                    {ownerChatOnline
                      ? 'Modifica platos, categorías, textos, colores, fondos o renueva todo el menú para otro día'
                      : 'Servicio de chat desconectado — revisa tu red o vuelve a conectar'}
                  </p>
                </div>

                {!ownerChatOnline ? (
                  <button
                    type="button"
                    onClick={checkOwnerChatHealth}
                    disabled={checkingChatHealth}
                    className="inline-flex items-center gap-1 rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-50"
                  >
                    <RotateCcw className={`h-3.5 w-3.5 ${checkingChatHealth ? 'animate-spin' : ''}`} />
                    Reconectar chat
                  </button>
                ) : (
                  /* Quick "Otro día" Full Menu Replacement Task */
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#D49A42]">
                      <CalendarSync className="h-3.5 w-3.5" />
                      ¿Otro día?
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        sendAdminChat('Es otro día, cambia todo el menú a Domingo Lojano')
                      }
                      className="rounded-lg bg-white/15 px-2.5 py-1 text-[11px] font-bold hover:bg-white/25"
                    >
                      Menú Domingo Lojano
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        sendAdminChat('Es otro día, cambia todo el menú a Menú Ejecutivo')
                      }
                      className="rounded-lg bg-white/15 px-2.5 py-1 text-[11px] font-bold hover:bg-white/25"
                    >
                      Menú Ejecutivo
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        sendAdminChat('Es otro día, cambia todo el menú a Tarde de Café')
                      }
                      className="rounded-lg bg-white/15 px-2.5 py-1 text-[11px] font-bold hover:bg-white/25"
                    >
                      Tarde de Café
                    </button>
                  </div>
                )}
              </div>

              <div className="h-80 space-y-2.5 overflow-y-auto bg-[#FAF6F0] p-4">
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${
                      msg.sender === 'user' ? 'items-end' : 'items-start'
                    }`}
                  >
                    <div
                      className={`max-w-[88%] whitespace-pre-line rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                        msg.sender === 'user'
                          ? 'bg-[#3B2314] text-[#FAF6F0]'
                          : 'border border-black/10 bg-white text-[#3B2314]'
                      }`}
                    >
                      {msg.attachmentUrl && (
                        <div className="mb-2 overflow-hidden rounded-lg">
                          {msg.attachmentType === 'video' ? (
                            <video src={msg.attachmentUrl} className="max-h-28 w-full object-cover" controls />
                          ) : (
                            <img src={msg.attachmentUrl} alt="Adjunto" className="max-h-28 w-full object-cover" />
                          )}
                        </div>
                      )}
                      {msg.text}
                    </div>
                    <span className="mt-0.5 text-[10px] opacity-55">{msg.timestamp}</span>
                  </div>
                ))}
              </div>

              {showAttachPicker && (
                <div className="border-t border-black/10 bg-[#FAF6F0] p-3 text-xs">
                  <div className="mb-2 flex items-center justify-between font-bold">
                    <span>Adjuntar foto o video para enviar a la IA</span>
                    <button
                      type="button"
                      onClick={() => setShowAttachPicker(false)}
                      className="text-[#B85A3A]"
                    >
                      Cerrar
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <select
                      value={attachmentType}
                      onChange={(e) => setAttachmentType(e.target.value as 'image' | 'video')}
                      className="rounded-lg border border-black/15 bg-white px-2 py-1.5"
                    >
                      <option value="image">Foto / Imagen</option>
                      <option value="video">Video (.mp4)</option>
                    </select>
                    <input
                      type="text"
                      value={attachmentUrl}
                      onChange={(e) => setAttachmentUrl(e.target.value)}
                      placeholder="Pega URL de foto/video o elige abajo..."
                      className="flex-1 rounded-lg border border-black/15 bg-white px-2.5 py-1.5"
                    />
                  </div>
                  <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1">
                    {[
                      ...GENERATED_CULINARY_MEDIA,
                      ...tenant.identity.galleryPhotos,
                      ...physicalMenuSources,
                    ].map((p) => (
                      <button
                        key={p.file}
                        type="button"
                        data-testid={`attach-media-${p.file.split('/').pop()}`}
                        onClick={() => {
                          setAttachmentType('image');
                          setAttachmentUrl(p.file);
                        }}
                        className={`shrink-0 overflow-hidden rounded-lg border-2 ${
                          attachmentUrl === p.file
                            ? 'border-[#1F5E4B]'
                            : 'border-transparent'
                        }`}
                        title={p.label}
                      >
                        <img src={mediaUrl(p.file)} alt={p.label} referrerPolicy="no-referrer" className="h-12 w-16 object-cover" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="border-t border-black/10 bg-white p-3">
                <div className="mb-2 text-[11px] font-semibold opacity-65">
                  Ejemplos de instrucciones rápidas:
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {OWNER_QUICK_COMMANDS.map((cmd) => (
                    <button
                      key={cmd}
                      type="button"
                      onClick={() => sendAdminChat(cmd)}
                      className="rounded-lg border border-black/10 bg-[#FAF6F0] px-2.5 py-1 text-[11px] font-medium hover:border-[#1F5E4B]"
                    >
                      {cmd}
                    </button>
                  ))}
                </div>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendAdminChat(chatInput);
                }}
                className="flex items-center gap-2 border-t border-black/10 bg-white p-3"
              >
                <button
                  type="button"
                  data-testid="owner-attach-toggle"
                  onClick={() => setShowAttachPicker((s) => !s)}
                  title="Adjuntar foto, video o carta física"
                  className={`rounded-xl border p-2.5 ${
                    attachmentUrl
                      ? 'border-[#1F5E4B] bg-[#1F5E4B]/10 text-[#1F5E4B]'
                      : 'border-black/15 text-[#3B2314]'
                  }`}
                >
                  <Paperclip className="h-4 w-4" />
                </button>
                <input
                  type="text"
                  data-testid="owner-chat-input"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Ej. Es otro día, cambia todo el menú / Agrega plato Humita Especial $2.50"
                  className="flex-1 rounded-xl border border-black/15 px-3 py-2 text-xs focus:outline-none"
                />
                <button
                  type="submit"
                  data-testid="owner-chat-send"
                  disabled={busy}
                  className="rounded-xl bg-[#3B2314] p-2.5 text-[#FAF6F0] disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
            </section>

            {/* LIVE ORDER QUEUE BELOW THE CHAT */}
            <section
              data-testid="owner-orders-queue-section"
              className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/10 pb-3">
                <div>
                  <h2 className="flex items-center gap-2 font-display text-2xl font-bold">
                    <ClipboardList className="h-5 w-5 text-[#B85A3A]" />
                    Cola de Pedidos en Vivo ({activeOrdersQueue.length} en espera)
                  </h2>
                  <p className="text-xs opacity-70">
                    Pedidos entrantes de domicilio y mesas en orden de llegada. Presiona &quot;Finalizado&quot; cuando salga de la cola.
                  </p>
                </div>
                <div className="rounded-xl bg-[#1F5E4B]/10 px-3.5 py-2 text-right">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#1F5E4B]">
                    Total Vendido (Salidos de Cola)
                  </div>
                  <div
                    data-testid="finalized-sales-total"
                    className="font-display text-2xl font-bold text-[#1F5E4B]"
                  >
                    ${finalizedTotalAmount.toFixed(2)}
                  </div>
                </div>
              </div>

              {activeOrdersQueue.length === 0 ? (
                <p className="py-8 text-center text-xs opacity-65">
                  La cola está vacía en este momento. Cuando un cliente realice un pedido a domicilio o en el local aparecerá aquí automáticamente.
                </p>
              ) : (
                <div className="mt-4 grid gap-3 md:grid-cols-2">
                  {activeOrdersQueue.map((order, idx) => (
                    <div
                      key={order.id}
                      data-testid={`queued-order-${order.id}`}
                      className="flex flex-col justify-between rounded-xl border border-black/10 bg-[#FAF6F0] p-4"
                    >
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="rounded-md bg-[#3B2314] px-2 py-0.5 text-[11px] font-bold text-[#FAF6F0]">
                              Cola #{idx + 1}
                            </span>
                            <span className="text-sm font-bold">{order.id}</span>
                            <span
                              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold text-white ${
                                order.deliveryMode === 'DOMICILIO'
                                  ? 'bg-[#B85A3A]'
                                  : 'bg-[#1F5E4B]'
                              }`}
                            >
                              {order.deliveryMode === 'DOMICILIO' ? (
                                <>
                                  <Home className="h-3 w-3" /> A DOMICILIO
                                </>
                              ) : (
                                <>
                                  <UtensilsCrossed className="h-3 w-3" /> {order.tableNumber}
                                </>
                              )}
                            </span>
                          </div>

                          <select
                            value={order.status}
                            onChange={(e) =>
                              updateOrderStatus(order.id, e.target.value as Order['status'])
                            }
                            className="rounded-lg border border-black/15 bg-white px-2 py-1 text-[11px] font-semibold"
                          >
                            <option value="RECIBIDO">RECIBIDO</option>
                            <option value="EN_PREPARACION">EN PREPARACIÓN</option>
                            <option value="LISTO">LISTO</option>
                            <option value="FINALIZADO">FINALIZADO</option>
                            <option value="CANCELADO">ANULADO</option>
                          </select>
                        </div>

                        <div className="mt-2 text-xs">
                          <strong>Cliente:</strong> {order.customerName}
                          {order.customerPhone ? ` · Tel: ${order.customerPhone}` : ''}
                        </div>
                        {order.deliveryMode === 'DOMICILIO' && order.deliveryAddress && (
                          <div className="mt-0.5 text-xs text-[#B85A3A]">
                            <strong>Dirección:</strong> {order.deliveryAddress}
                            {order.deliveryReference ? ` (${order.deliveryReference})` : ''}
                          </div>
                        )}
                        <ul className="mt-2 space-y-0.5 text-xs">
                          {order.items.map((i, itemIdx) => (
                            <li key={itemIdx} className="flex justify-between">
                              <span>
                                {i.quantity}× {i.name}
                              </span>
                              <span className="font-semibold">
                                ${(i.price * i.quantity).toFixed(2)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-black/10 pt-2.5">
                        <div className="text-sm font-bold">
                          Total pedido: ${order.total.toFixed(2)}
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            data-testid={`cancel-order-${order.id}`}
                            onClick={() => updateOrderStatus(order.id, 'CANCELADO')}
                            className="inline-flex items-center gap-1 rounded-xl border border-red-300 bg-white px-2.5 py-2 text-xs font-bold text-red-700 hover:bg-red-50"
                            title="Anular pedido (no suma a caja)"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Anular
                          </button>
                          <button
                            type="button"
                            data-testid={`finalize-order-${order.id}`}
                            onClick={() => updateOrderStatus(order.id, 'FINALIZADO')}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[#1F5E4B] px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#174839]"
                          >
                            <CheckCircle2 className="h-4 w-4" />
                            Finalizado
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* COMPLETE ORDER HISTORY & PROFIT SUMMARY */}
              <div
                data-testid="order-history-section"
                className="mt-6 rounded-xl border border-[#1F5E4B]/25 bg-[#1F5E4B]/5 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="flex items-center gap-1.5 text-sm font-bold text-[#1F5E4B]">
                      <DollarSign className="h-4 w-4" />
                      Historial Completo de Pedidos y Ganancias ({closedOrders.length} cerrados)
                    </h3>
                    <p className="text-xs opacity-75">
                      {finalizedTotalUnits} producto{finalizedTotalUnits === 1 ? '' : 's'} entregado
                      {finalizedTotalUnits === 1 ? '' : 's'} · {finalizedOrders.length} finalizado
                      {finalizedOrders.length === 1 ? '' : 's'}
                      {pendingTotalAmount > 0 ? ` · $${pendingTotalAmount.toFixed(2)} en cola activa` : ''}
                      {cancelledOrdersCount > 0 ? ` · ${cancelledOrdersCount} anulado${cancelledOrdersCount === 1 ? '' : 's'} (excluidos de ganancia)` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={exportOrderHistoryCsv}
                      disabled={tenant.orders.length === 0}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#1F5E4B]/30 bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#1F5E4B] hover:bg-[#1F5E4B]/10 disabled:opacity-40"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Descargar CSV
                    </button>
                    <div className="text-right">
                      <span className="text-xs font-semibold opacity-75">Ganancia Total: </span>
                      <span
                        data-testid="order-history-total-profit"
                        className="font-display text-2xl font-bold text-[#3B2314]"
                      >
                        ${finalizedTotalAmount.toFixed(2)}
                      </span>
                    </div>
                  </div>
                </div>

                {persistenceService?.reasonCode === 'EPHEMERAL_STORAGE_NO_DB' && (
                  <div className="mt-3 rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 text-[11px] text-amber-950">
                    <strong>Atención · Render Free sin base PostgreSQL:</strong> {persistenceService.reasonMessage}{' '}
                    {persistenceService.label}: agrega la variable <code>DATABASE_URL</code> (ej. Neon o Render Postgres gratis) para que tus ventas nunca se borren al dormir el servidor.
                  </div>
                )}

                <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px]">
                  {(
                    [
                      { id: 'ALL', label: `Todos (${closedOrders.length})` },
                      { id: 'FINALIZADO', label: `Finalizados (${finalizedOrders.length})` },
                      { id: 'CANCELADO', label: `Anulados (${cancelledOrdersCount})` },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setOrderHistoryFilter(f.id)}
                      className={`rounded-lg px-2.5 py-1 font-bold transition ${
                        orderHistoryFilter === f.id
                          ? 'bg-[#3B2314] text-white'
                          : 'border border-black/10 bg-white text-[#3B2314] hover:bg-black/5'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                {filteredClosedOrders.length === 0 ? (
                  <p className="mt-3 rounded-lg border border-dashed border-black/15 bg-white/70 px-3 py-4 text-center text-xs opacity-70">
                    No hay pedidos registrados en este filtro todavía. Cuando finalices o anules pedidos de la cola, quedarán auditados aquí con hora y ganancia exacta.
                  </p>
                ) : (
                  <div className="mt-3 max-h-72 divide-y divide-black/10 overflow-y-auto rounded-lg border border-black/10 bg-white">
                    {filteredClosedOrders.map((fo) => {
                      const isCancelled = fo.status === 'CANCELADO';
                      const ts = new Date(fo.finalizedAt || fo.createdAt).toLocaleString([], {
                        month: 'short',
                        day: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      });
                      return (
                        <div
                          key={fo.id}
                          data-testid={`history-order-${fo.id}`}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs"
                        >
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold">{fo.id}</span>
                              <span
                                className={`rounded px-1.5 py-0.5 text-[9px] font-bold text-white ${
                                  isCancelled ? 'bg-red-600' : 'bg-[#1F5E4B]'
                                }`}
                              >
                                {isCancelled ? 'ANULADO' : 'FINALIZADO'}
                              </span>
                              <span>{fo.customerName}</span>
                              <span className="opacity-65">
                                ({fo.deliveryMode === 'DOMICILIO' ? 'Domicilio' : fo.tableNumber})
                              </span>
                              <span className="text-[10px] opacity-55">· {ts}</span>
                            </div>
                            <div className="mt-0.5 text-[11px] opacity-75">
                              {fo.items
                                .map((i) => `${i.quantity}× ${i.name} ($${(i.price * i.quantity).toFixed(2)})`)
                                .join(', ')}
                            </div>
                          </div>
                          <div
                            className={`font-bold ${
                              isCancelled ? 'text-red-600 line-through' : 'text-[#1F5E4B]'
                            }`}
                          >
                            {isCancelled ? `$${fo.total.toFixed(2)} ($0 caja)` : `+$${fo.total.toFixed(2)}`}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          </div>
        )}

        {/* TAB 2: FULL CRUD CARTA, CATEGORIAS Y CARTAS FISICAS FUENTE */}
        {activeTab === 'CARTA_CRUD' && (
          <div className="space-y-6">
            <div className="grid gap-6 lg:grid-cols-12">
              {/* Categories CRUD */}
              <section className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm lg:col-span-5">
                <h2 className="font-display text-2xl font-bold">Categorías</h2>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!newCatName.trim()) return;
                    await callAdminTool('agregar_categoria', {
                      name: newCatName.trim(),
                      subtitle: newCatSub.trim() || undefined,
                    });
                    setNewCatName('');
                    setNewCatSub('');
                  }}
                  className="mt-3 space-y-2 rounded-xl bg-[#FAF6F0] p-3"
                >
                  <div className="text-xs font-bold">Nueva categoría</div>
                  <input
                    type="text"
                    required
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    placeholder="Nombre (ej. Bebidas Frías)"
                    className="w-full rounded-lg border border-black/15 bg-white px-3 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    value={newCatSub}
                    onChange={(e) => setNewCatSub(e.target.value)}
                    placeholder="Subtítulo opcional"
                    className="w-full rounded-lg border border-black/15 bg-white px-3 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#1F5E4B] px-3 py-1.5 text-xs font-bold text-white"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Agregar categoría
                  </button>
                </form>

                <div className="mt-4 space-y-2">
                  {tenant.categories.map((cat) => (
                    <div
                      key={cat.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-black/10 p-3 text-xs"
                    >
                      {editingCat?.id === cat.id ? (
                        <div className="flex flex-1 flex-col gap-1.5">
                          <input
                            type="text"
                            value={editingCat.name}
                            onChange={(e) =>
                              setEditingCat({ ...editingCat, name: e.target.value })
                            }
                            className="rounded border border-black/20 px-2 py-1 text-xs font-semibold"
                          />
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                await callAdminTool('modificar_categoria', {
                                  categoryId: editingCat.id,
                                  name: editingCat.name,
                                });
                                setEditingCat(null);
                              }}
                              className="rounded bg-[#1F5E4B] px-2 py-1 text-[11px] font-bold text-white"
                            >
                              Guardar
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingCat(null)}
                              className="rounded bg-black/10 px-2 py-1 text-[11px]"
                            >
                              Cancelar
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div>
                            <div className="font-bold">{cat.name}</div>
                            {cat.subtitle && (
                              <div className="text-[11px] opacity-65">{cat.subtitle}</div>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingCat(cat)}
                              className="rounded-lg p-1.5 hover:bg-black/5"
                              title="Editar categoría"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                callAdminTool('eliminar_categoria', { categoryId: cat.id })
                              }
                              className="rounded-lg p-1.5 text-[#B85A3A] hover:bg-[#B85A3A]/10"
                              title="Eliminar categoría"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              </section>

              {/* Dishes CRUD */}
              <section className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm lg:col-span-7">
                <h2 className="font-display text-2xl font-bold">
                  Platos y Productos ({tenant.dishes.length})
                </h2>

                {/* Add Dish Form */}
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const price = parseFloat(newDish.price);
                    if (!newDish.name.trim() || isNaN(price) || price <= 0) return;
                    await callAdminTool('agregar_plato', {
                      name: newDish.name.trim(),
                      description:
                        newDish.description.trim() || 'Preparado al momento en Casona Lojan@.',
                      price,
                      categoryId: newDish.categoryId || tenant.categories[0].id,
                      photo: newDish.photo.trim() || undefined,
                      video: newDish.video.trim() || undefined,
                      featured: newDish.featured,
                    });
                    setNewDish({
                      name: '',
                      description: '',
                      price: '',
                      categoryId: tenant.categories[0]?.id || '',
                      photo: '',
                      video: '',
                      featured: false,
                    });
                  }}
                  className="mt-3 grid gap-2 rounded-xl bg-[#FAF6F0] p-3 sm:grid-cols-2"
                >
                  <div className="text-xs font-bold sm:col-span-2">
                    Agregar nuevo plato (con foto o video opcional)
                  </div>
                  <input
                    type="text"
                    required
                    value={newDish.name}
                    onChange={(e) => setNewDish({ ...newDish, name: e.target.value })}
                    placeholder="Nombre del plato"
                    className="rounded-lg border border-black/15 bg-white px-3 py-1.5 text-xs"
                  />
                  <div className="flex gap-2">
                    <input
                      type="number"
                      step="0.01"
                      min="0.10"
                      required
                      value={newDish.price}
                      onChange={(e) => setNewDish({ ...newDish, price: e.target.value })}
                      placeholder="Precio $"
                      className="w-28 rounded-lg border border-black/15 bg-white px-3 py-1.5 text-xs"
                    />
                    <select
                      value={newDish.categoryId}
                      onChange={(e) =>
                        setNewDish({ ...newDish, categoryId: e.target.value })
                      }
                      className="flex-1 rounded-lg border border-black/15 bg-white px-2 py-1.5 text-xs"
                    >
                      {tenant.categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <input
                    type="text"
                    value={newDish.description}
                    onChange={(e) =>
                      setNewDish({ ...newDish, description: e.target.value })
                    }
                    placeholder="Descripción e ingredientes"
                    className="rounded-lg border border-black/15 bg-white px-3 py-1.5 text-xs sm:col-span-2"
                  />
                  <input
                    type="text"
                    value={newDish.photo}
                    onChange={(e) => setNewDish({ ...newDish, photo: e.target.value })}
                    placeholder="URL de foto (opcional)"
                    className="rounded-lg border border-black/15 bg-white px-3 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    value={newDish.video}
                    onChange={(e) => setNewDish({ ...newDish, video: e.target.value })}
                    placeholder="URL de video .mp4 (opcional)"
                    className="rounded-lg border border-black/15 bg-white px-3 py-1.5 text-xs"
                  />
                  <div className="flex items-center justify-between sm:col-span-2">
                    <label className="inline-flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={newDish.featured}
                        onChange={(e) =>
                          setNewDish({ ...newDish, featured: e.target.checked })
                        }
                      />
                      Destacar en portada
                    </label>
                    <button
                      type="submit"
                      disabled={busy}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#1F5E4B] px-3.5 py-1.5 text-xs font-bold text-white"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Publicar plato
                    </button>
                  </div>
                </form>

                {/* Filter + Bulk Photo Action + Dish List */}
                <div className="mt-4 flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={dishFilter}
                    onChange={(e) => setDishFilter(e.target.value)}
                    placeholder="Buscar plato para editar, pausar o eliminar..."
                    className="flex-1 rounded-xl border border-black/15 px-3 py-2 text-xs"
                  />
                  <button
                    type="button"
                    data-testid="assign-all-dish-photos-btn"
                    disabled={busy}
                    onClick={() => callAdminTool('asignar_fotos_menu', { onlyMissing: false })}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#B85A3A] px-3 py-2 text-xs font-bold text-white hover:opacity-95 disabled:opacity-50"
                  >
                    <ImageIcon className="h-3.5 w-3.5" />
                    Agregar fotos a todos los platos
                  </button>
                </div>

                <div className="mt-3 max-h-96 space-y-2 overflow-y-auto pr-1">
                  {filteredDishes.map((dish) => (
                    <div
                      key={dish.id}
                      className="rounded-xl border border-black/10 p-3 text-xs"
                    >
                      {editingDish?.id === dish.id ? (
                        <div className="space-y-2">
                          <div className="grid gap-2 sm:grid-cols-2">
                            <input
                              type="text"
                              value={editingDish.name}
                              onChange={(e) =>
                                setEditingDish({ ...editingDish, name: e.target.value })
                              }
                              className="rounded border border-black/20 px-2.5 py-1.5 text-xs font-semibold"
                            />
                            <input
                              type="number"
                              step="0.01"
                              value={editingDish.price}
                              onChange={(e) =>
                                setEditingDish({
                                  ...editingDish,
                                  price: parseFloat(e.target.value) || 0,
                                })
                              }
                              className="rounded border border-black/20 px-2.5 py-1.5 text-xs"
                            />
                          </div>
                          <input
                            type="text"
                            value={editingDish.description}
                            onChange={(e) =>
                              setEditingDish({
                                ...editingDish,
                                description: e.target.value,
                              })
                            }
                            className="w-full rounded border border-black/20 px-2.5 py-1.5 text-xs"
                          />
                          <div className="grid gap-2 sm:grid-cols-2">
                            <input
                              type="text"
                              value={editingDish.photo || ''}
                              onChange={(e) =>
                                setEditingDish({ ...editingDish, photo: e.target.value })
                              }
                              placeholder="URL foto"
                              className="rounded border border-black/20 px-2.5 py-1.5 text-xs"
                            />
                            <input
                              type="text"
                              value={editingDish.video || ''}
                              onChange={(e) =>
                                setEditingDish({ ...editingDish, video: e.target.value })
                              }
                              placeholder="URL video .mp4"
                              className="rounded border border-black/20 px-2.5 py-1.5 text-xs"
                            />
                          </div>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={async () => {
                                await callAdminTool('modificar_plato', {
                                  dishId: editingDish.id,
                                  name: editingDish.name,
                                  description: editingDish.description,
                                  price: editingDish.price,
                                  photo: editingDish.photo || '',
                                  video: editingDish.video || '',
                                });
                                setEditingDish(null);
                              }}
                              className="rounded-lg bg-[#1F5E4B] px-3 py-1.5 text-xs font-bold text-white"
                            >
                              Guardar cambios
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingDish(null)}
                              className="rounded-lg bg-black/10 px-3 py-1.5 text-xs"
                            >
                              Cancelar
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-bold">{dish.name}</div>
                            <div className="text-[11px] opacity-65">
                              ${dish.price.toFixed(2)} · {dish.available ? 'Disponible' : 'Agotado'}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                callAdminTool('pausar_o_activar_plato', {
                                  dishId: dish.id,
                                  available: !dish.available,
                                })
                              }
                              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                                dish.available
                                  ? 'bg-[#1F5E4B]/15 text-[#1F5E4B]'
                                  : 'bg-[#B85A3A] text-white'
                              }`}
                            >
                              <Power className="h-3 w-3" />
                              {dish.available ? 'Activo' : 'Agotado'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingDish(dish)}
                              className="rounded-lg p-1.5 hover:bg-black/5"
                              title="Editar plato"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                callAdminTool('eliminar_plato', { dishId: dish.id })
                              }
                              className="rounded-lg p-1.5 text-[#B85A3A] hover:bg-[#B85A3A]/10"
                              title="Eliminar plato"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            </div>

            {/* Cartas Físicas Fuente (Owner-only tool to re-extract/check physical menus) */}
            <section className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="flex items-center gap-2 font-display text-2xl font-bold">
                    <ImageIcon className="h-5 w-5 text-[#1F5E4B]" />
                    Cartas Físicas Adjuntas (Fuente para IA)
                  </h3>
                  <p className="text-xs opacity-70">
                    Puedes pedirle a la IA que extraiga o restaure los platos desde cualquiera de tus fotos de carta física.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    callAdminTool('extraer_carta_desde_fotos', {
                      sourcePhoto: 'Todas las cartas físicas',
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#3B2314] px-3.5 py-2 text-xs font-bold text-[#FAF6F0]"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[#D49A42]" />
                  Extraer toda la carta desde fotos
                </button>
              </div>

              <div className="mt-4 grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
                {physicalMenuSources.map((scan) => (
                  <div
                    key={scan.file}
                    className="flex flex-col overflow-hidden rounded-xl border border-black/10 bg-[#FAF6F0]"
                  >
                    <img
                      src={mediaUrl(scan.file)}
                      alt={scan.label}
                      className="h-40 w-full object-cover"
                    />
                    <div className="flex flex-1 flex-col justify-between p-2.5">
                      <div className="text-[11px] font-medium">{scan.label}</div>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('IA_PEDIDOS');
                          sendAdminChat(`Extrae el menú de esta carta física`, scan.file);
                        }}
                        className="mt-2 rounded-lg bg-[#1F5E4B] px-2.5 py-1.5 text-[11px] font-bold text-white"
                      >
                        Enviar a la IA
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {/* TAB 3: DISEÑO, TEXTOS, COLORES Y FONDOS */}
        {activeTab === 'DISENO' && (
          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm">
              <h2 className="font-display text-2xl font-bold">
                Textos y Horarios de la Web
              </h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  callAdminTool('actualizar_texto_pagina', {
                    ...texts,
                    breakfastHours: hours.breakfast,
                    cafeteriaHours: hours.cafeteria,
                  });
                }}
                className="mt-4 space-y-3 text-xs"
              >
                <div>
                  <label className="font-semibold">Nombre / Título principal</label>
                  <input
                    type="text"
                    value={texts.heroTitle}
                    onChange={(e) => setTexts({ ...texts, heroTitle: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-black/15 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="font-semibold">Eslogan</label>
                  <input
                    type="text"
                    value={texts.tagline}
                    onChange={(e) => setTexts({ ...texts, tagline: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-black/15 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="font-semibold">Descripción / Esencia</label>
                  <textarea
                    rows={2}
                    value={texts.essence}
                    onChange={(e) => setTexts({ ...texts, essence: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-black/15 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="font-semibold">Dirección</label>
                  <input
                    type="text"
                    value={texts.address}
                    onChange={(e) => setTexts({ ...texts, address: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-black/15 px-3 py-2"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold">Título destacados</label>
                    <input
                      type="text"
                      value={texts.featuredTitle}
                      onChange={(e) =>
                        setTexts({ ...texts, featuredTitle: e.target.value })
                      }
                      className="mt-1 w-full rounded-xl border border-black/15 px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="font-semibold">Texto botón pedir</label>
                    <input
                      type="text"
                      value={texts.orderButtonLabel}
                      onChange={(e) =>
                        setTexts({ ...texts, orderButtonLabel: e.target.value })
                      }
                      className="mt-1 w-full rounded-xl border border-black/15 px-3 py-2"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold">Horario desayunos</label>
                    <input
                      type="text"
                      value={hours.breakfast}
                      onChange={(e) => setHours({ ...hours, breakfast: e.target.value })}
                      className="mt-1 w-full rounded-xl border border-black/15 px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="font-semibold">Horario cafetería</label>
                    <input
                      type="text"
                      value={hours.cafeteria}
                      onChange={(e) => setHours({ ...hours, cafeteria: e.target.value })}
                      className="mt-1 w-full rounded-xl border border-black/15 px-3 py-2"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-[#1F5E4B] px-4 py-2.5 font-bold text-white"
                >
                  Guardar textos y horarios
                </button>
              </form>
            </section>

            <section className="space-y-6">
              {/* Colors */}
              <div className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm">
                <h2 className="font-display text-2xl font-bold">
                  Colores de la Página
                </h2>
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {(
                    [
                      { key: 'espresso', label: 'Cabecera y Texto' },
                      { key: 'colonialGreen', label: 'Botones Principales' },
                      { key: 'terracotta', label: 'Promos y Acentos' },
                      { key: 'cream', label: 'Fondo de Página' },
                      { key: 'toastedGold', label: 'Detalles Dorados' },
                    ] as const
                  ).map((c) => (
                    <label
                      key={c.key}
                      className="flex items-center gap-2 rounded-xl border border-black/10 p-2 text-xs"
                    >
                      <input
                        type="color"
                        value={colors[c.key]}
                        onChange={(e) =>
                          setColors({ ...colors, [c.key]: e.target.value })
                        }
                        className="h-8 w-8 cursor-pointer rounded border-0"
                      />
                      <div>
                        <div className="font-semibold">{c.label}</div>
                        <div className="font-mono text-[10px] opacity-65">
                          {colors[c.key]}
                        </div>
                      </div>
                    </label>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => callAdminTool('actualizar_color_pagina', colors)}
                  className="mt-4 rounded-xl bg-[#3B2314] px-4 py-2 text-xs font-bold text-white"
                >
                  Aplicar colores en vivo
                </button>
              </div>

              {/* Hero / Page Background Image or Video */}
              <div className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm">
                <h2 className="font-display text-2xl font-bold">
                  Imagen o Video de Fondo (Portada y Página)
                </h2>
                <div className="mt-3 space-y-3 text-xs">
                  <div className="flex gap-2">
                    <select
                      value={bgType}
                      onChange={(e) => setBgType(e.target.value as 'image' | 'video')}
                      className="rounded-xl border border-black/15 px-3 py-2"
                    >
                      <option value="image">Imagen de portada</option>
                      <option value="video">Video de portada (.mp4)</option>
                    </select>
                    <input
                      type="text"
                      value={bgUrl}
                      onChange={(e) => setBgUrl(e.target.value)}
                      placeholder="URL de imagen o video .mp4"
                      className="flex-1 rounded-xl border border-black/15 px-3 py-2"
                    />
                  </div>
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {tenant.identity.galleryPhotos.map((p) => (
                      <button
                        key={p.file}
                        type="button"
                        onClick={() => {
                          setBgType('image');
                          setBgUrl(p.file);
                        }}
                        className="shrink-0 overflow-hidden rounded-lg border border-black/15"
                        title={p.label}
                      >
                        <img src={mediaUrl(p.file)} alt={p.label} className="h-14 w-20 object-cover" />
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      callAdminTool('actualizar_fondo_pagina', {
                        target: 'hero',
                        mediaType: bgType,
                        url: bgUrl,
                      })
                    }
                    className="rounded-xl bg-[#1F5E4B] px-4 py-2 font-bold text-white"
                  >
                    Actualizar fondo de portada
                  </button>

                  <div className="border-t border-black/10 pt-3">
                    <label className="font-semibold">
                      Imagen de fondo de página completa (opcional)
                    </label>
                    <div className="mt-1 flex gap-2">
                      <input
                        type="text"
                        value={pageBgUrl}
                        onChange={(e) => setPageBgUrl(e.target.value)}
                        placeholder="URL de textura o foto de fondo"
                        className="flex-1 rounded-xl border border-black/15 px-3 py-2"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          callAdminTool('actualizar_fondo_pagina', {
                            target: 'page',
                            mediaType: 'image',
                            url: pageBgUrl || '',
                          })
                        }
                        className="rounded-xl bg-[#3B2314] px-3 py-2 font-bold text-white"
                      >
                        Aplicar
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Promo del día */}
              <div className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm">
                <h2 className="font-display text-2xl font-bold">
                  Promoción del Día (Banner arriba de Recomendados)
                </h2>
                <p className="mt-0.5 text-[11px] opacity-70">
                  Se muestra en la Web del Cliente en la sección <strong>&quot;Hoy en la Casona&quot;</strong> debajo de la portada y antes de <em>Recomendados de la Casa</em>.
                </p>
                <div className="mt-3 space-y-2 text-xs">
                  <input
                    type="text"
                    value={promoDraft.title}
                    onChange={(e) =>
                      setPromoDraft({ ...promoDraft, title: e.target.value })
                    }
                    placeholder="Título de la promoción"
                    className="w-full rounded-xl border border-black/15 px-3 py-2"
                  />
                  <textarea
                    rows={2}
                    value={promoDraft.description}
                    onChange={(e) =>
                      setPromoDraft({ ...promoDraft, description: e.target.value })
                    }
                    placeholder="Detalle de la promoción"
                    className="w-full rounded-xl border border-black/15 px-3 py-2"
                  />
                  <input
                    type="text"
                    value={promoDraft.imageUrl || ''}
                    onChange={(e) =>
                      setPromoDraft({ ...promoDraft, imageUrl: e.target.value })
                    }
                    placeholder="URL o ruta /media/... de imagen promocional (opcional)"
                    className="w-full rounded-xl border border-black/15 px-3 py-2"
                  />
                  <div className="flex gap-1.5 overflow-x-auto pb-1">
                    {GENERATED_CULINARY_MEDIA.map((p) => (
                      <button
                        key={p.file}
                        type="button"
                        onClick={() => setPromoDraft({ ...promoDraft, imageUrl: p.file })}
                        className={`shrink-0 overflow-hidden rounded-lg border-2 ${
                          promoDraft.imageUrl === p.file
                            ? 'border-[#1F5E4B]'
                            : 'border-transparent'
                        }`}
                        title={p.label}
                      >
                        <img src={mediaUrl(p.file)} alt={p.label} referrerPolicy="no-referrer" className="h-12 w-16 object-cover" />
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        callAdminTool('actualizar_promocion_dia', {
                          title: promoDraft.title,
                          description: promoDraft.description,
                          badge: promoDraft.badge,
                          imageUrl: promoDraft.imageUrl || '',
                          active: promoDraft.active,
                        })
                      }
                      className="rounded-xl bg-[#B85A3A] px-4 py-2 font-bold text-white"
                    >
                      Publicar promoción
                    </button>
                    {promoDraft.imageUrl && (
                      <button
                        type="button"
                        onClick={() => setPromoDraft({ ...promoDraft, imageUrl: '' })}
                        className="rounded-xl border border-black/15 px-3 py-2 font-semibold"
                      >
                        Quitar imagen
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Cuenta QR de Pagos */}
              <div className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm">
                <h2 className="font-display text-2xl font-bold">
                  Cuenta QR de Pagos (Propuesta al cerrar pedidos)
                </h2>
                <div className="mt-3 space-y-2 text-xs">
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={qrPaymentDraft.bankName}
                      onChange={(e) =>
                        setQrPaymentDraft({ ...qrPaymentDraft, bankName: e.target.value })
                      }
                      placeholder="Banco / Billetera"
                      className="rounded-xl border border-black/15 px-3 py-2"
                    />
                    <input
                      type="text"
                      value={qrPaymentDraft.accountNumber}
                      onChange={(e) =>
                        setQrPaymentDraft({
                          ...qrPaymentDraft,
                          accountNumber: e.target.value,
                        })
                      }
                      placeholder="Número de cuenta"
                      className="rounded-xl border border-black/15 px-3 py-2"
                    />
                  </div>
                  <input
                    type="text"
                    value={qrPaymentDraft.accountHolder}
                    onChange={(e) =>
                      setQrPaymentDraft({
                        ...qrPaymentDraft,
                        accountHolder: e.target.value,
                      })
                    }
                    placeholder="Titular de la cuenta"
                    className="w-full rounded-xl border border-black/15 px-3 py-2"
                  />
                  <button
                    type="button"
                    onClick={() => callAdminTool('actualizar_qr_pago', { ...qrPaymentDraft })}
                    className="rounded-xl bg-[#1F5E4B] px-4 py-2 font-bold text-white"
                  >
                    Guardar cuenta QR
                  </button>
                </div>
              </div>
            </section>
          </div>
        )}

        {/* TAB 4: QR PARA IMPRIMIR / COMPARTIR + CALIFICACIONES Y QUEJAS */}
        {activeTab === 'QR_QUEJAS' && (
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Printable & Shareable QR Card */}
            <section className="flex flex-col items-center rounded-2xl border border-black/10 bg-white p-6 text-center shadow-sm lg:col-span-5 print:col-span-12 print:border-4 print:border-[#3B2314]">
              <span className="rounded-md bg-[#1F5E4B]/15 px-2.5 py-1 text-[11px] font-bold text-[#1F5E4B]">
                QR DE TU RESTAURANTE
              </span>
              <h2 className="mt-2 font-display text-3xl font-bold">
                {tenant.identity.siteConfig.heroTitle}
              </h2>
              <p className="mt-1 text-xs opacity-70">
                Escanea para ver la carta y pedir en el local o a domicilio
              </p>

              <div
                ref={qrCanvasWrapRef}
                className="mt-5 rounded-2xl border-4 border-[#3B2314] bg-[#FAF6F0] p-5"
              >
                <QRCodeCanvas
                  value={customerUrl}
                  size={210}
                  fgColor={tenant.identity.palette.espresso}
                  bgColor={tenant.identity.palette.cream}
                  level="H"
                />
              </div>

              <p className="mt-3 text-[11px] opacity-65">{customerUrl}</p>

              <div className="mt-5 flex flex-wrap justify-center gap-2 print:hidden">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#3B2314] px-3.5 py-2 text-xs font-bold text-white"
                >
                  <Printer className="h-4 w-4" />
                  Imprimir QR
                </button>
                <button
                  type="button"
                  onClick={handleDownloadQrPng}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#1F5E4B] px-3.5 py-2 text-xs font-bold text-white"
                >
                  <Download className="h-4 w-4" />
                  Descargar imagen PNG
                </button>
                <button
                  type="button"
                  onClick={handleShareQr}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#B85A3A] px-3.5 py-2 text-xs font-bold text-white"
                >
                  <Share2 className="h-4 w-4" />
                  Compartir
                </button>
              </div>
            </section>

            {/* Customer Ratings & Complaints */}
            <section className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm lg:col-span-7 print:hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/10 pb-3">
                <div>
                  <h2 className="font-display text-2xl font-bold">
                    Calificaciones y Quejas de Clientes
                  </h2>
                  <p className="text-xs opacity-70">
                    Opiniones enviadas desde la carta digital de los clientes
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="rounded-xl bg-[#FAF6F0] px-3 py-2 text-center">
                    <div className="flex items-center gap-1 text-base font-bold">
                      <Star
                        className="h-4 w-4"
                        fill={tenant.identity.palette.toastedGold}
                        stroke={tenant.identity.palette.toastedGold}
                      />
                      {avgRating}
                    </div>
                    <div className="text-[10px] opacity-65">
                      {tenant.feedbacks.length} reseñas
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-4 max-h-[480px] space-y-3 overflow-y-auto">
                {tenant.feedbacks.length === 0 ? (
                  <p className="py-8 text-center text-xs opacity-65">
                    Aún no hay calificaciones ni quejas registradas.
                  </p>
                ) : (
                  tenant.feedbacks.map((fb) => (
                    <div
                      key={fb.id}
                      className={`rounded-xl border p-4 text-xs ${
                        fb.type === 'QUEJA'
                          ? 'border-[#B85A3A]/40 bg-[#B85A3A]/8'
                          : 'border-black/10 bg-[#FAF6F0]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold text-white ${
                              fb.type === 'QUEJA'
                                ? 'bg-[#B85A3A]'
                                : fb.type === 'SUGERENCIA'
                                  ? 'bg-[#D49A42]'
                                  : 'bg-[#1F5E4B]'
                            }`}
                          >
                            {fb.type === 'QUEJA' && (
                              <MessageSquareWarning className="h-3 w-3" />
                            )}
                            {fb.type}
                          </span>
                          <span className="font-bold">{fb.customerName}</span>
                          <span className="opacity-65">· {fb.serviceArea}</span>
                        </div>

                        <div className="flex items-center gap-1">
                          {Array.from({ length: 5 }).map((_, i) => (
                            <Star
                              key={i}
                              className="h-3.5 w-3.5"
                              fill={
                                i < fb.rating
                                  ? tenant.identity.palette.toastedGold
                                  : 'transparent'
                              }
                              stroke={
                                i < fb.rating
                                  ? tenant.identity.palette.toastedGold
                                  : '#9CA3AF'
                              }
                            />
                          ))}
                        </div>
                      </div>

                      <p className="mt-2 leading-relaxed">{fb.comment}</p>

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] opacity-75">
                        <span>
                          {fb.customerContact
                            ? `Contacto: ${fb.customerContact}`
                            : 'Sin contacto adjunto'}
                        </span>

                        {fb.status === 'NUEVO' ? (
                          <button
                            type="button"
                            onClick={() => markFeedbackReviewed(fb.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#1F5E4B] px-2.5 py-1 font-bold text-white"
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            Marcar revisado
                          </button>
                        ) : (
                          <span className="font-semibold text-[#1F5E4B]">
                            Revisado
                          </span>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        )}
        {/* TAB 5: GUIA PARA PROBAR LA APP DEL DUEÑO EN TU CELULAR REAL */}
        {activeTab === 'MOVIL_GUIA' && (
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="flex flex-col items-center rounded-2xl border border-black/10 bg-white p-6 text-center shadow-sm lg:col-span-5">
              <span className="rounded-md bg-[#1F5E4B]/15 px-2.5 py-1 text-[11px] font-bold text-[#1F5E4B]">
                ACCESO DIRECTO PARA TU CELULAR
              </span>
              <h2 className="mt-2 font-display text-2xl font-bold">
                Escanea para abrir la App del Dueño
              </h2>
              <p className="mt-1 text-xs opacity-70">
                Abre la cámara de tu teléfono y escanea este código para gestionar tu restaurante desde el móvil.
              </p>

              <div className="mt-4 rounded-2xl border-4 border-[#3B2314] bg-[#FAF6F0] p-4">
                <QRCodeCanvas
                  value={ownerUrl}
                  size={200}
                  fgColor={tenant.identity.palette.espresso}
                  bgColor={tenant.identity.palette.cream}
                  level="H"
                />
              </div>

              <p className="mt-3 break-all text-[11px] font-mono opacity-70">{ownerUrl}</p>

              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    if (navigator.clipboard) {
                      await navigator.clipboard.writeText(ownerUrl);
                      notify('Enlace de la App del Dueño copiado.');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#3B2314] px-3.5 py-2 text-xs font-bold text-white"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copiar enlace del Dueño
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(
                    `Enlace para gestionar Casona Lojan@ desde mi celular: ${ownerUrl}`,
                  )}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#1F5E4B] px-3.5 py-2 text-xs font-bold text-white"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  Enviarme por WhatsApp
                </a>
              </div>
            </section>

            <section className="rounded-2xl border border-black/10 bg-white p-6 shadow-sm lg:col-span-7">
              <h2 className="flex items-center gap-2 font-display text-2xl font-bold">
                <Smartphone className="h-6 w-6 text-[#1F5E4B]" />
                Guía práctica: Cómo probar con tu celular real
              </h2>
              <p className="mt-1 text-xs opacity-75">
                Sigue estos pasos para validar en la vida real que todos los cambios desde tu teléfono se reflejan al instante en la pantalla del cliente.
              </p>

              <ol className="mt-4 space-y-3 text-xs leading-relaxed">
                <li className="rounded-xl border border-black/10 bg-[#FAF6F0] p-3.5">
                  <div className="font-bold text-[#3B2314]">
                    1. Abre la App del Dueño en tu celular
                  </div>
                  <p className="mt-1 opacity-80">
                    Escanea el QR de la izquierda con la cámara de tu teléfono o pulsa <strong>&quot;Enviarme por WhatsApp&quot;</strong> para abrir directamente <code>/dueno</code>. Deja tu computadora o tablet abierta en la <strong>App del Cliente (<code>/</code>)</strong> para ver los cambios en vivo.
                  </p>
                  <p className="mt-1 text-[11px] text-[#B85A3A]">
                    Tip de conexión: Si ves <code>localhost</code> en el enlace, ábrelo usando la URL pública compartida de la vista previa (HTTPS) o tu dirección IP local en el mismo Wi-Fi para que el celular pueda conectar.
                  </p>
                </li>

                <li className="rounded-xl border border-black/10 bg-[#FAF6F0] p-3.5">
                  <div className="font-bold text-[#3B2314]">
                    2. Prueba el Chat IA desde el celular y valida en tiempo real
                  </div>
                  <p className="mt-1 opacity-80">
                    En tu celular escribe: <em>&quot;Se acabó el tamal lojano por hoy&quot;</em> o <em>&quot;Cambia el color principal a vino&quot;</em>. Verás que en menos de 1 segundo la carta del cliente en la otra pantalla oculta el tamal y cambia de color sin recargar.
                  </p>
                </li>

                <li className="rounded-xl border border-black/10 bg-[#FAF6F0] p-3.5">
                  <div className="font-bold text-[#3B2314]">
                    3. Valida la Cola de Pedidos y el Total de Caja
                  </div>
                  <p className="mt-1 opacity-80">
                    Haz un pedido de prueba desde la App del Cliente (a domicilio o mesa). Verás que aparece al instante en tu celular <strong>debajo del chat</strong>. Al entregar el pedido, toca <strong>&quot;Finalizado&quot;</strong> en tu celular: saldrá de la cola y sumará su valor automáticamente al <strong>Total Vendido</strong>.
                  </p>
                </li>

                <li className="rounded-xl border border-black/10 bg-[#FAF6F0] p-3.5">
                  <div className="font-bold text-[#3B2314]">
                    4. Prueba las Alertas Proactivas de Agotamiento y Cambio Total de Menú
                  </div>
                  <p className="mt-1 opacity-80">
                    Toca <strong>&quot;Simular alerta: se acabó Tamal lojano&quot;</strong> arriba del chat para probar el aviso inmediato con botón de ocultar y envío por WhatsApp. Luego prueba los botones <strong>&quot;¿Otro día?&quot;</strong> para reemplazar toda la carta en un solo comando.
                  </p>
                </li>

                <li className="rounded-xl border border-[#1F5E4B]/25 bg-[#1F5E4B]/5 p-3.5">
                  <div className="font-bold text-[#1F5E4B]">
                    5. Conectar cualquier cerebro IA externo (Auto-descubrimiento MCP)
                  </div>
                  <p className="mt-1 opacity-85">
                    La página expone su estructura completa, catálogo, colores, horarios y herramientas CRUD en tiempo real para cualquier agente externo:
                  </p>
                  <div className="mt-2 space-y-1 font-mono text-[11px] opacity-85">
                    <div>Manifest: GET /api/mcp/manifest</div>
                    <div>Recursos: GET /api/mcp/resources?uri=casona://page/full-state</div>
                    <div>JSON-RPC 2.0: POST /api/mcp/rpc</div>
                  </div>
                </li>
              </ol>
            </section>
          </div>
        )}
      </main>
    </div>
  );
};

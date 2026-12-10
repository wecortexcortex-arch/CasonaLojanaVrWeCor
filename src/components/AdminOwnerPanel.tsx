import React, { useRef, useState } from 'react';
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
} from 'lucide-react';
import type {
  ChatBubble,
  Dish,
  MenuCategory,
  Order,
  TenantState,
} from '../types/restaurant';

interface AdminOwnerPanelProps {
  tenant: TenantState;
  physicalMenuSources: { file: string; label: string }[];
  onSync: (payload: { tenant: TenantState }) => void;
  onOpenCustomerApp: () => void;
}

type OwnerTab = 'IA_PEDIDOS' | 'CARTA_CRUD' | 'DISENO' | 'QR_QUEJAS';

const OWNER_QUICK_COMMANDS = [
  'Agrega plato Seco de Chivo Lojano $7.50',
  'Cambia el fondo de portada al patio central',
  'Cambia el eslogan a: Tradición y café de altura en Loja',
  'Cambia el color principal a vino',
  'Agrega categoría Bebidas Frías',
  'Se acabó el tamal lojano por hoy',
  'Extraer carta desde fotos adjuntas',
  'Deshacer último cambio',
];

export const AdminOwnerPanel: React.FC<AdminOwnerPanelProps> = ({
  tenant,
  physicalMenuSources,
  onSync,
  onOpenCustomerApp,
}) => {
  const [activeTab, setActiveTab] = useState<OwnerTab>('IA_PEDIDOS');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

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

  const qrCanvasWrapRef = useRef<HTMLDivElement>(null);

  const customerUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/` : 'https://casonalojana.app/';

  function notify(msg: string) {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3200);
  }

  async function callAdminTool(toolName: string, input: Record<string, unknown>) {
    setBusy(true);
    try {
      const res = await fetch('/api/mcp/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          restaurantId: tenant.identity.restaurant_id,
          role: 'ADMIN',
          toolName,
          input,
        }),
      });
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
      const res = await fetch('/api/chat/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          restaurantId: tenant.identity.restaurant_id,
          role: 'ADMIN',
          message: trimmed,
          attachmentUrl: attach,
          attachmentType: attach ? attachmentType : undefined,
        }),
      });
      const data = await res.json();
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
    } finally {
      setBusy(false);
    }
  }

  async function updateOrderStatus(orderId: string, status: Order['status']) {
    const res = await fetch(`/api/orders/${orderId}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ restaurantId: tenant.identity.restaurant_id, status }),
    });
    const data = await res.json();
    if (data.tenant) onSync({ tenant: data.tenant });
  }

  async function markFeedbackReviewed(feedbackId: string) {
    const res = await fetch(`/api/feedback/${feedbackId}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        restaurantId: tenant.identity.restaurant_id,
        status: 'REVISADO',
      }),
    });
    const data = await res.json();
    if (data.tenant) onSync({ tenant: data.tenant });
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

  const filteredDishes = tenant.dishes.filter((d) =>
    d.name.toLowerCase().includes(dishFilter.trim().toLowerCase()),
  );

  return (
    <div className="min-h-screen bg-[#F4EFE8] text-[#3B2314]">
      {/* Owner Top Bar (hidden when printing QR) */}
      <header className="border-b border-[#3B2314]/15 bg-[#3B2314] text-[#FAF6F0] print:hidden">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3.5">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#D49A42]">
              Panel Independiente del Dueño
            </div>
            <h1 className="font-display text-2xl font-bold">
              {tenant.identity.siteConfig.heroTitle} · Administración
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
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

        <div className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 pb-2">
          {(
            [
              { id: 'IA_PEDIDOS', label: 'Canal IA & Pedidos', icon: Bot },
              { id: 'CARTA_CRUD', label: 'Carta y Categorías (CRUD)', icon: Edit3 },
              { id: 'DISENO', label: 'Diseño, Textos y Fondos', icon: Palette },
              {
                id: 'QR_QUEJAS',
                label: `QR, Calificaciones y Quejas${openComplaints > 0 ? ` (${openComplaints})` : ''}`,
                icon: QrCode,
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
        {/* TAB 1: CANAL IA (WHATSAPP / TELEGRAM) + PEDIDOS EN VIVO */}
        {activeTab === 'IA_PEDIDOS' && (
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Canal IA */}
            <section className="flex flex-col overflow-hidden rounded-2xl border border-black/10 bg-white shadow-sm lg:col-span-6">
              <div className="flex items-center justify-between bg-[#1F5E4B] px-4 py-3.5 text-[#FAF6F0]">
                <div>
                  <div className="flex items-center gap-2 text-sm font-bold">
                    <Bot className="h-4 w-4 text-[#D49A42]" />
                    Canal IA · WhatsApp / Telegram del Dueño
                  </div>
                  <p className="text-[11px] opacity-85">
                    Modifica platos, categorías, textos, colores o fondos conversando
                  </p>
                </div>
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
                    {[...tenant.identity.galleryPhotos, ...physicalMenuSources].map((p) => (
                      <button
                        key={p.file}
                        type="button"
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
                        <img src={p.file} alt={p.label} className="h-12 w-16 object-cover" />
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
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Ej. Agrega plato Humita Especial $2.50 / Cambia el color..."
                  className="flex-1 rounded-xl border border-black/15 px-3 py-2 text-xs focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-[#3B2314] p-2.5 text-[#FAF6F0] disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
            </section>

            {/* Live Orders Queue */}
            <section className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm lg:col-span-6">
              <div className="flex items-center justify-between border-b border-black/10 pb-3">
                <h2 className="flex items-center gap-2 font-display text-2xl font-bold">
                  <ClipboardList className="h-5 w-5 text-[#B85A3A]" />
                  Pedidos Recibidos ({tenant.orders.length})
                </h2>
              </div>

              {tenant.orders.length === 0 ? (
                <p className="py-10 text-center text-xs opacity-65">
                  Aún no llegan pedidos. Cuando un cliente pida a domicilio o desde una mesa aparecerá aquí al instante.
                </p>
              ) : (
                <div className="mt-4 max-h-[500px] space-y-3 overflow-y-auto">
                  {tenant.orders.map((order) => (
                    <div
                      key={order.id}
                      className="rounded-xl border border-black/10 bg-[#FAF6F0] p-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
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
                          className="rounded-lg border border-black/15 bg-white px-2.5 py-1 text-xs font-semibold"
                        >
                          <option value="RECIBIDO">RECIBIDO</option>
                          <option value="EN_PREPARACION">EN PREPARACIÓN</option>
                          <option value="LISTO">LISTO</option>
                          <option value="ENTREGADO">ENTREGADO</option>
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
                      <div className="mt-2 text-xs">
                        {order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')} —{' '}
                        <strong>${order.total.toFixed(2)}</strong>
                      </div>
                    </div>
                  ))}
                </div>
              )}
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

                {/* Filter + Dish List */}
                <div className="mt-4">
                  <input
                    type="text"
                    value={dishFilter}
                    onChange={(e) => setDishFilter(e.target.value)}
                    placeholder="Buscar plato para editar, pausar o eliminar..."
                    className="w-full rounded-xl border border-black/15 px-3 py-2 text-xs"
                  />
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
                      src={scan.file}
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
                        <img src={p.file} alt={p.label} className="h-14 w-20 object-cover" />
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
                <h2 className="font-display text-2xl font-bold">Promoción del Día</h2>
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
                  <button
                    type="button"
                    onClick={() =>
                      callAdminTool('actualizar_promocion_dia', {
                        title: promoDraft.title,
                        description: promoDraft.description,
                        badge: promoDraft.badge,
                        active: promoDraft.active,
                      })
                    }
                    className="rounded-xl bg-[#B85A3A] px-4 py-2 font-bold text-white"
                  >
                    Publicar promoción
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
      </main>
    </div>
  );
};

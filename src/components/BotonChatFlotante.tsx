import React, { useCallback, useEffect, useRef, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { MessageCircle, X, Send, Sparkles, WifiOff, RefreshCw, QrCode, Copy, Check } from 'lucide-react';
import { apiUrl } from '../lib/api';
import type { BrandPalette, ChatBubble } from '../types/restaurant';

interface BotonChatFlotanteProps {
  palette: BrandPalette;
  onWebhookSync: (payload: { tenant: unknown }) => void;
}

const DEFAULT_CUSTOMER_PROMPTS = [
  '¿Qué recomiendan hoy?',
  '¿Qué platos tienes hasta las 10:30 am?',
  'Dame 1 Desayuno Catalina',
  '¿Cuál es su misión y valores?',
];

export const BotonChatFlotante: React.FC<BotonChatFlotanteProps> = ({
  palette,
  onWebhookSync,
}) => {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [chatOnline, setChatOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [offlineReason, setOfflineReason] = useState<string>(
    'Chatbot fuera de línea por conexión o mantenimiento.',
  );
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [copiedAccount, setCopiedAccount] = useState<string | null>(null);
  const [quickReplies, setQuickReplies] = useState<string[]>(DEFAULT_CUSTOMER_PROMPTS);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  // Isolated per-browser-tab session for Cerebro 1 (Customer Sales Brain)
  const [sessionId, setSessionId] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const existing = window.sessionStorage.getItem('casona_customer_session_id');
      if (existing) return existing;
      const created = `cust-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      window.sessionStorage.setItem('casona_customer_session_id', created);
      return created;
    }
    return 'cust-default';
  });

  const [messages, setMessages] = useState<ChatBubble[]>([
    {
      id: 'welcome-comensal',
      sender: 'bot',
      text: '¡Hola! Bienvenido a CASONA LOJAN@. Puedo recomendarte platos de nuestra carta, responder horarios o alérgenos, o tomar tu pedido directo para tu mesa o a domicilio.',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);

  const checkChatHealth = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setChatOnline(false);
      setOfflineReason('Sin conexión a internet en tu dispositivo.');
      return false;
    }
    setCheckingHealth(true);
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3500);
      const res = await fetch(apiUrl('/api/chat/health'), {
        cache: 'no-store',
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (!res.ok) {
        setChatOnline(false);
        setOfflineReason(`Servicio no disponible (HTTP ${res.status}).`);
        return false;
      }
      const data = await res.json();
      const ok = Boolean(data.ok && data.brains?.comensal === 'ONLINE');
      setChatOnline(ok);
      if (!ok && data.reasonMessage) {
        setOfflineReason(data.reasonMessage);
      }
      return ok;
    } catch {
      setChatOnline(false);
      setOfflineReason('No se pudo conectar con el servidor de atención.');
      return false;
    } finally {
      setCheckingHealth(false);
    }
  }, []);

  useEffect(() => {
    checkChatHealth();
    const interval = setInterval(checkChatHealth, 5000);
    const goOnline = () => checkChatHealth();
    const goOffline = () => {
      setChatOnline(false);
      setOfflineReason('Sin conexión a internet en tu dispositivo.');
    };

    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      clearInterval(interval);
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, [checkChatHealth]);

  useEffect(() => {
    if (open && scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
    }
  }, [messages, open]);

  async function sendMessage(text: string) {
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    setMessages((prev) => [
      ...prev,
      {
        id: `u-${Date.now()}`,
        sender: 'user',
        text: trimmed,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
    setInput('');
    setSending(true);

    try {
      const res = await fetch(apiUrl('/api/chat/webhook'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: 'COMENSAL',
          sessionId,
          message: trimmed,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setChatOnline(false);
        const reason =
          data?.reasonMessage ||
          `Servicio desconectado (HTTP ${res.status}).`;
        setOfflineReason(reason);
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            sender: 'bot',
            text: `Servicio desconectado (Offline): ${reason}`,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
        return;
      }
      setChatOnline(true);
      if (data.tenant) onWebhookSync({ tenant: data.tenant });
      if (Array.isArray(data.quickReplies) && data.quickReplies.length > 0) {
        setQuickReplies(data.quickReplies);
      } else {
        setQuickReplies(DEFAULT_CUSTOMER_PROMPTS);
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `b-${Date.now()}`,
          sender: 'bot',
          text: data.reply,
          paymentQr: data.paymentQr,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } catch {
      setChatOnline(false);
      setOfflineReason('No pude contactar con el restaurante en este momento.');
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          sender: 'bot',
          text: 'Servicio desconectado (Offline). No pude contactar con el restaurante en este momento. Toca "Reconectar" o intenta nuevamente.',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      {!open && (
        <button
          type="button"
          data-testid="customer-chat-trigger"
          data-online={chatOnline ? 'true' : 'false'}
          onClick={() => {
            setOpen(true);
            checkChatHealth();
          }}
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full px-4 py-3.5 text-sm font-bold shadow-xl ring-2 transition hover:scale-105"
          style={
            chatOnline
              ? {
                  backgroundColor: palette.colonialGreen,
                  color: palette.cream,
                  borderColor: palette.toastedGold,
                }
              : {
                  backgroundColor: '#DC2626',
                  color: '#FFFFFF',
                  borderColor: '#FCA5A5',
                }
          }
        >
          {chatOnline ? (
            <>
              <MessageCircle className="h-5 w-5" style={{ color: palette.toastedGold }} />
              <span>¿Dudas o Pedido? Chatea</span>
            </>
          ) : (
            <>
              <WifiOff className="h-5 w-5 text-white" />
              <span>Chat Offline</span>
            </>
          )}
        </button>
      )}

      {open && (
        <div
          data-testid="customer-chat-panel"
          className={`fixed bottom-4 right-4 z-50 flex h-[520px] w-[calc(100vw-2rem)] max-w-sm flex-col overflow-hidden rounded-2xl border shadow-2xl ${
            chatOnline ? 'border-black/15' : 'border-red-500 ring-2 ring-red-500/40'
          }`}
          style={{ backgroundColor: palette.cream, color: palette.espresso }}
        >
          <div
            data-testid="customer-chat-header"
            className="flex items-center justify-between px-4 py-3"
            style={
              chatOnline
                ? { backgroundColor: palette.espresso, color: palette.cream }
                : { backgroundColor: '#B91C1C', color: '#FFFFFF' }
            }
          >
            <div>
              <div className="flex items-center gap-2 text-sm font-bold">
                {chatOnline ? (
                  <Sparkles className="h-4 w-4" style={{ color: palette.toastedGold }} />
                ) : (
                  <WifiOff className="h-4 w-4 text-white" />
                )}
                <span>Asistente CASONA LOJAN@</span>
                <span
                  data-testid="customer-chat-status-pill"
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    chatOnline ? 'bg-[#1F5E4B] text-white' : 'bg-white text-red-700'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      chatOnline ? 'bg-emerald-300' : 'bg-red-600'
                    }`}
                  />
                  {chatOnline ? 'En línea' : 'Offline'}
                </span>
              </div>
              <p className="text-[11px] opacity-85">
                {chatOnline
                  ? 'Consultas de la carta y pedidos al instante'
                  : 'Sin conexión con el servicio de chat'}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                title="Nueva conversación"
                onClick={() => {
                  const fresh = `cust-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
                  if (typeof window !== 'undefined') {
                    window.sessionStorage.setItem('casona_customer_session_id', fresh);
                  }
                  setSessionId(fresh);
                  setQuickReplies(DEFAULT_CUSTOMER_PROMPTS);
                  setMessages([
                    {
                      id: `welcome-${Date.now()}`,
                      sender: 'bot',
                      text: '¡Hola! Bienvenido a CASONA LOJAN@. ¿En qué te ayudo hoy? Puedes pedirme recomendaciones, horarios o hacer tu pedido directo aquí.',
                      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                    },
                  ]);
                }}
                className="rounded-lg p-1 hover:bg-white/10"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg p-1 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {!chatOnline && (
            <div
              data-testid="customer-chat-offline-banner"
              className="flex items-center justify-between gap-2 bg-red-50 px-3 py-2 text-[11px] font-medium text-red-800 border-b border-red-200"
            >
              <span>{offlineReason}</span>
              <button
                type="button"
                onClick={checkChatHealth}
                disabled={checkingHealth}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1 font-bold text-white hover:bg-red-700"
              >
                <RefreshCw className={`h-3 w-3 ${checkingHealth ? 'animate-spin' : ''}`} />
                Reconectar
              </button>
            </div>
          )}

          <div ref={scrollContainerRef} className="flex-1 space-y-2.5 overflow-y-auto p-3">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.sender === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className="max-w-[90%] whitespace-pre-line rounded-2xl px-3.5 py-2 text-xs leading-relaxed"
                  style={
                    msg.sender === 'user'
                      ? { backgroundColor: palette.colonialGreen, color: palette.cream }
                      : { backgroundColor: '#FFFFFF', color: palette.espresso }
                  }
                >
                  {msg.text.split(/(\*\*[^*]+\*\*)/g).map((part, idx) =>
                    part.startsWith('**') && part.endsWith('**') ? (
                      <strong key={idx}>{part.slice(2, -2)}</strong>
                    ) : (
                      <React.Fragment key={idx}>{part}</React.Fragment>
                    ),
                  )}

                  {msg.paymentQr && (
                    <div
                      data-testid="chat-payment-qr-card"
                      className="mt-3 rounded-xl border border-black/10 bg-[#FAF6F0] p-3 text-center"
                    >
                      <div className="flex items-center justify-center gap-1.5 text-[11px] font-bold text-[#1F5E4B]">
                        <QrCode className="h-3.5 w-3.5" />
                        Pagar con QR (Opcional) · ${msg.paymentQr.amount.toFixed(2)}
                      </div>
                      <div className="mt-2 inline-block rounded-lg border border-black/10 bg-white p-2">
                        <QRCodeCanvas
                          value={`${msg.paymentQr.config.qrPayload}&order=${msg.paymentQr.orderId}&amount=${msg.paymentQr.amount.toFixed(2)}`}
                          size={132}
                          fgColor={palette.espresso}
                          bgColor="#FFFFFF"
                          level="M"
                        />
                      </div>
                      <div className="mt-2 space-y-0.5 text-[10px] leading-snug text-[#3B2314]">
                        <div className="font-bold">{msg.paymentQr.config.bankName}</div>
                        <div>
                          {msg.paymentQr.config.accountType}:{' '}
                          <strong>{msg.paymentQr.config.accountNumber}</strong>
                        </div>
                        <div>{msg.paymentQr.config.accountHolder}</div>
                        <div className="opacity-75">{msg.paymentQr.config.identification}</div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          if (navigator.clipboard) {
                            await navigator.clipboard.writeText(
                              msg.paymentQr!.config.accountNumber,
                            );
                            setCopiedAccount(msg.paymentQr!.orderId);
                            setTimeout(() => setCopiedAccount(null), 2000);
                          }
                        }}
                        className="mt-2 inline-flex items-center gap-1 rounded-lg bg-[#1F5E4B] px-2.5 py-1 text-[10px] font-bold text-white"
                      >
                        {copiedAccount === msg.paymentQr.orderId ? (
                          <>
                            <Check className="h-3 w-3" /> Cuenta copiada
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" /> Copiar N° de cuenta
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
                <span className="mt-0.5 text-[10px] opacity-50">{msg.timestamp}</span>
              </div>
            ))}
          </div>

          <div className="flex gap-1.5 overflow-x-auto border-t border-black/10 bg-white/75 px-3 py-2">
            {quickReplies.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => sendMessage(q)}
                className="shrink-0 rounded-lg border bg-white px-2.5 py-1 text-[11px] font-semibold"
                style={{
                  borderColor: `${palette.colonialGreen}45`,
                  color: palette.colonialGreen,
                }}
              >
                {q}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage(input);
            }}
            className="flex items-center gap-2 border-t border-black/10 bg-white p-2.5"
          >
            <input
              type="text"
              data-testid="customer-chat-input"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                chatOnline
                  ? 'Ej. Dame 1 Desayuno Catalina...'
                  : 'Servicio offline — intenta reconectar'
              }
              className="flex-1 rounded-xl border border-black/15 px-3 py-2 text-xs focus:outline-none"
            />
            <button
              type="submit"
              data-testid="customer-chat-send"
              disabled={sending}
              className="rounded-xl p-2.5 disabled:opacity-50"
              style={
                chatOnline
                  ? { backgroundColor: palette.colonialGreen, color: palette.cream }
                  : { backgroundColor: '#DC2626', color: '#FFFFFF' }
              }
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      )}
    </>
  );
};


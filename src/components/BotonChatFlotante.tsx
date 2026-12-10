import React, { useState } from 'react';
import { MessageCircle, X, Send, Sparkles } from 'lucide-react';
import type { BrandPalette, ChatBubble } from '../types/restaurant';

interface BotonChatFlotanteProps {
  palette: BrandPalette;
  onWebhookSync: (payload: { tenant: unknown }) => void;
}

const QUICK_CUSTOMER_PROMPTS = [
  '¿Qué recomiendan hoy?',
  '¿Algún plato lleva maní?',
  'Opciones sin gluten',
  '¿Hacen envíos a domicilio?',
];

export const BotonChatFlotante: React.FC<BotonChatFlotanteProps> = ({
  palette,
  onWebhookSync,
}) => {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<ChatBubble[]>([
    {
      id: 'welcome-comensal',
      sender: 'bot',
      text: '¡Hola! Bienvenido a CASONA LOJAN@. Pregúntame por recomendaciones del día, ingredientes, alérgenos o envíos a domicilio.',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);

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
      const res = await fetch('/api/chat/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: 'COMENSAL',
          message: trimmed,
        }),
      });
      const data = await res.json();
      onWebhookSync({ tenant: data.tenant });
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
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          sender: 'bot',
          text: 'No pude conectar en este momento. Intenta en unos segundos.',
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
          onClick={() => setOpen(true)}
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full px-4 py-3.5 text-sm font-bold shadow-xl ring-2 transition hover:scale-105"
          style={{
            backgroundColor: palette.colonialGreen,
            color: palette.cream,
            borderColor: palette.toastedGold,
          }}
        >
          <MessageCircle className="h-5 w-5" style={{ color: palette.toastedGold }} />
          <span>¿Dudas? Pregúntanos</span>
        </button>
      )}

      {open && (
        <div
          className="fixed bottom-4 right-4 z-50 flex h-[470px] w-[calc(100vw-2rem)] max-w-sm flex-col overflow-hidden rounded-2xl border border-black/15 shadow-2xl"
          style={{ backgroundColor: palette.cream, color: palette.espresso }}
        >
          <div
            className="flex items-center justify-between px-4 py-3"
            style={{ backgroundColor: palette.espresso, color: palette.cream }}
          >
            <div>
              <div className="flex items-center gap-1.5 text-sm font-bold">
                <Sparkles className="h-4 w-4" style={{ color: palette.toastedGold }} />
                Asistente CASONA LOJAN@
              </div>
              <p className="text-[11px] opacity-80">
                Respuestas al instante sobre nuestra carta
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-lg p-1 hover:bg-white/10"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 space-y-2.5 overflow-y-auto p-3">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.sender === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className="max-w-[85%] whitespace-pre-line rounded-2xl px-3.5 py-2 text-xs leading-relaxed"
                  style={
                    msg.sender === 'user'
                      ? { backgroundColor: palette.colonialGreen, color: palette.cream }
                      : { backgroundColor: '#FFFFFF', color: palette.espresso }
                  }
                >
                  {msg.text}
                </div>
                <span className="mt-0.5 text-[10px] opacity-50">{msg.timestamp}</span>
              </div>
            ))}
          </div>

          <div className="flex gap-1.5 overflow-x-auto border-t border-black/10 bg-white/70 px-3 py-2">
            {QUICK_CUSTOMER_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => sendMessage(q)}
                className="shrink-0 rounded-lg border bg-white px-2.5 py-1 text-[11px] font-medium"
                style={{
                  borderColor: `${palette.colonialGreen}40`,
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
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Escribe tu pregunta..."
              className="flex-1 rounded-xl border border-black/15 px-3 py-2 text-xs focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending}
              className="rounded-xl p-2.5 disabled:opacity-50"
              style={{ backgroundColor: palette.colonialGreen, color: palette.cream }}
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      )}
    </>
  );
};

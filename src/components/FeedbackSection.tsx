import React, { useState } from 'react';
import { Star, MessageSquareWarning, Send, CheckCircle2 } from 'lucide-react';
import { apiUrl } from '../lib/api';
import type { BrandPalette, CustomerFeedback } from '../types/restaurant';

interface FeedbackSectionProps {
  palette: BrandPalette;
  onSubmitted: (payload: { tenant: unknown }) => void;
}

export const FeedbackSection: React.FC<FeedbackSectionProps> = ({
  palette,
  onSubmitted,
}) => {
  const [type, setType] = useState<CustomerFeedback['type']>('CALIFICACION');
  const [serviceArea, setServiceArea] =
    useState<CustomerFeedback['serviceArea']>('Comida y Bebidas');
  const [rating, setRating] = useState(5);
  const [customerName, setCustomerName] = useState('');
  const [customerContact, setCustomerContact] = useState('');
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sentMessage, setSentMessage] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!comment.trim() || submitting) return;
    setSubmitting(true);
    setSentMessage(null);

    try {
      const res = await fetch(apiUrl('/api/mcp/execute'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: 'COMENSAL',
          toolName: 'registrar_feedback',
          input: {
            customerName: customerName.trim() || 'Cliente',
            customerContact: customerContact.trim() || undefined,
            type,
            serviceArea,
            rating,
            comment: comment.trim(),
          },
        }),
      });
      const data = await res.json();
      if (data.success) {
        onSubmitted({ tenant: data.tenant });
        setComment('');
        setCustomerName('');
        setCustomerContact('');
        setSentMessage(data.message);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm sm:p-6"
      style={{ color: palette.espresso }}
    >
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-bold">
            Califica tu experiencia o envíanos una queja
          </h2>
          <p className="text-xs opacity-70">
            Tu opinión llega directamente a la gerencia de CASONA LOJAN@ para mejorar cada día.
          </p>
        </div>
      </div>

      {sentMessage && (
        <div
          className="mt-4 flex items-center gap-2 rounded-xl p-3 text-xs font-semibold"
          style={{
            backgroundColor: `${palette.colonialGreen}18`,
            color: palette.colonialGreen,
          }}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{sentMessage}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'CALIFICACION', label: 'Calificar servicio' },
              { id: 'QUEJA', label: 'Reportar queja' },
              { id: 'SUGERENCIA', label: 'Sugerencia' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setType(opt.id)}
              className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition"
              style={
                type === opt.id
                  ? {
                      backgroundColor:
                        opt.id === 'QUEJA' ? palette.terracotta : palette.colonialGreen,
                      color: palette.cream,
                      borderColor: 'transparent',
                    }
                  : { borderColor: 'rgba(0,0,0,0.15)', color: palette.espresso }
              }
            >
              {opt.id === 'QUEJA' && <MessageSquareWarning className="h-3.5 w-3.5" />}
              {opt.label}
            </button>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold">Área del servicio</label>
            <select
              value={serviceArea}
              onChange={(e) =>
                setServiceArea(e.target.value as CustomerFeedback['serviceArea'])
              }
              className="mt-1 w-full rounded-xl border border-black/15 bg-white px-3 py-2 text-xs focus:outline-none"
            >
              <option value="Comida y Bebidas">Comida y Bebidas</option>
              <option value="Atención al Cliente">Atención al Cliente</option>
              <option value="Entrega a Domicilio">Entrega a Domicilio</option>
              <option value="Ambiente">Ambiente del Local</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold">Calificación</label>
            <div className="mt-1.5 flex items-center gap-1.5">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setRating(star)}
                  className="p-0.5 transition hover:scale-110"
                  aria-label={`${star} estrellas`}
                >
                  <Star
                    className="h-6 w-6"
                    fill={star <= rating ? palette.toastedGold : 'transparent'}
                    stroke={star <= rating ? palette.toastedGold : '#9CA3AF'}
                  />
                </button>
              ))}
              <span className="ml-2 text-xs font-semibold opacity-75">
                {rating}/5
              </span>
            </div>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold">Tu nombre</label>
            <input
              type="text"
              required
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Ej. Lucía Mendoza"
              className="mt-1 w-full rounded-xl border border-black/15 px-3 py-2 text-xs focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold">
              WhatsApp o correo (opcional, si deseas respuesta)
            </label>
            <input
              type="text"
              value={customerContact}
              onChange={(e) => setCustomerContact(e.target.value)}
              placeholder="Ej. 099 555 1234"
              className="mt-1 w-full rounded-xl border border-black/15 px-3 py-2 text-xs focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold">
            {type === 'QUEJA'
              ? 'Cuéntanos qué ocurrió para solucionarlo'
              : 'Tu comentario'}
          </label>
          <textarea
            required
            rows={3}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder={
              type === 'QUEJA'
                ? 'Describe el inconveniente con tu pedido, atención o entrega...'
                : '¿Qué fue lo que más disfrutaste o qué podemos mejorar?'
            }
            className="mt-1 w-full rounded-xl border border-black/15 px-3 py-2 text-xs focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition disabled:opacity-50"
          style={{
            backgroundColor: type === 'QUEJA' ? palette.terracotta : palette.colonialGreen,
            color: palette.cream,
          }}
        >
          <Send className="h-3.5 w-3.5" />
          {submitting
            ? 'Enviando...'
            : type === 'QUEJA'
              ? 'Enviar queja al dueño'
              : 'Enviar calificación'}
        </button>
      </form>
    </section>
  );
};

import React, { useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import {
  ShoppingBag,
  Trash2,
  CheckCircle2,
  X,
  AlertCircle,
  Home,
  UtensilsCrossed,
  QrCode,
} from 'lucide-react';
import { apiUrl } from '../lib/api';
import type { BrandPalette, DeliveryMode, OrderItem, PaymentQrConfig } from '../types/restaurant';

interface CartDrawerProps {
  items: OrderItem[];
  palette: BrandPalette;
  deliveryMode: DeliveryMode;
  tableNumber: string;
  onChangeDeliveryMode: (mode: DeliveryMode) => void;
  onChangeTable: (table: string) => void;
  onRemoveItem: (dishId: string) => void;
  onClearCart: () => void;
  onOrderConfirmed: (payload: { tenant: unknown }) => void;
}

export const CartDrawer: React.FC<CartDrawerProps> = ({
  items,
  palette,
  deliveryMode,
  tableNumber,
  onChangeDeliveryMode,
  onChangeTable,
  onRemoveItem,
  onClearCart,
  onOrderConfirmed,
}) => {
  const [open, setOpen] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [deliveryReference, setDeliveryReference] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    ok: boolean;
    text: string;
    paymentQr?: { orderId: string; amount: number; config: PaymentQrConfig };
  } | null>(null);

  const count = items.reduce((acc, i) => acc + i.quantity, 0);
  const total = items.reduce((acc, i) => acc + i.price * i.quantity, 0);

  if (count === 0 && !feedback) return null;

  async function handleConfirmOrder(e: React.FormEvent) {
    e.preventDefault();
    if (items.length === 0 || submitting) return;
    if (customerName.trim().length < 2) {
      setFeedback({ ok: false, text: 'Ingresa tu nombre completo (obligatorio).' });
      return;
    }
    if (customerPhone.replace(/\D/g, '').length < 7) {
      setFeedback({ ok: false, text: 'Ingresa tu número de celular válido (obligatorio).' });
      return;
    }
    if (deliveryMode === 'DOMICILIO' && deliveryAddress.trim().length < 5) {
      setFeedback({ ok: false, text: 'Ingresa tu dirección exacta en Loja (obligatoria).' });
      return;
    }

    setSubmitting(true);
    setFeedback(null);

    try {
      const res = await fetch(apiUrl('/api/mcp/execute'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: 'COMENSAL',
          toolName: 'registrar_pedido_atomico',
          input: {
            deliveryMode,
            tableNumber: deliveryMode === 'MESA' ? tableNumber : undefined,
            deliveryAddress: deliveryMode === 'DOMICILIO' ? deliveryAddress.trim() : undefined,
            deliveryReference:
              deliveryMode === 'DOMICILIO' ? deliveryReference.trim() : undefined,
            customerName: customerName.trim(),
            customerPhone: customerPhone.trim(),
            channel: 'QR Web',
            items: items.map((i) => ({
              dishId: i.dishId,
              quantity: i.quantity,
              notes: i.notes,
            })),
          },
        }),
      });
      const data = await res.json();
      if (data.success) {
        onOrderConfirmed({ tenant: data.tenant });
        onClearCart();
        setCustomerName('');
        setCustomerPhone('');
        setDeliveryAddress('');
        setDeliveryReference('');
        setFeedback({
          ok: true,
          text: `${data.message} Como alternativa rápida al efectivo, puedes pagar escaneando nuestro código QR abajo.`,
          paymentQr: data.paymentQr,
        });
      } else {
        setFeedback({ ok: false, text: data.message });
      }
    } catch {
      setFeedback({ ok: false, text: 'No pudimos enviar tu pedido. Intenta nuevamente.' });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      {count > 0 && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed bottom-5 left-5 z-40 inline-flex items-center gap-2.5 rounded-full px-4 py-3.5 text-sm font-bold shadow-xl transition hover:scale-105"
          style={{ backgroundColor: palette.terracotta, color: palette.cream }}
        >
          <ShoppingBag className="h-5 w-5" />
          <span>
            Tu Pedido ({count}) · ${total.toFixed(2)}
          </span>
        </button>
      )}

      {(open || feedback) && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4"
          onClick={() => {
            setOpen(false);
            setFeedback(null);
          }}
        >
          <div
            className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-3xl p-5 shadow-2xl sm:rounded-3xl"
            style={{ backgroundColor: palette.cream, color: palette.espresso }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-black/10 pb-3">
              <h3 className="font-display text-2xl font-bold">
                Finalizar Pedido
              </h3>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setFeedback(null);
                }}
                className="rounded-full p-1.5 hover:bg-black/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {feedback && (
              <div className="mt-4 space-y-3">
                <div
                  className="flex items-start gap-2 rounded-xl p-3 text-xs font-medium"
                  style={{
                    backgroundColor: feedback.ok
                      ? `${palette.colonialGreen}20`
                      : `${palette.terracotta}20`,
                    color: feedback.ok ? palette.colonialGreen : palette.terracotta,
                  }}
                >
                  {feedback.ok ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  ) : (
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  )}
                  <span>{feedback.text}</span>
                </div>

                {feedback.ok && feedback.paymentQr && (
                  <div className="rounded-2xl border border-black/10 bg-white p-4 text-center">
                    <div className="flex items-center justify-center gap-1.5 text-xs font-bold text-[#1F5E4B]">
                      <QrCode className="h-4 w-4" />
                      Pagar con QR (Alternativa) · ${feedback.paymentQr.amount.toFixed(2)}
                    </div>
                    <div className="mt-3 inline-block rounded-xl border border-black/10 bg-[#FAF6F0] p-2.5">
                      <QRCodeCanvas
                        value={`${feedback.paymentQr.config.qrPayload}&order=${feedback.paymentQr.orderId}&amount=${feedback.paymentQr.amount.toFixed(2)}`}
                        size={156}
                        fgColor={palette.espresso}
                        bgColor="#FAF6F0"
                        level="M"
                      />
                    </div>
                    <div className="mt-2 text-xs">
                      <div className="font-bold">{feedback.paymentQr.config.bankName}</div>
                      <div>
                        {feedback.paymentQr.config.accountType}:{' '}
                        <strong>{feedback.paymentQr.config.accountNumber}</strong>
                      </div>
                      <div className="text-[11px] opacity-75">
                        {feedback.paymentQr.config.accountHolder}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {items.length > 0 && (
              <form onSubmit={handleConfirmOrder} className="mt-4 space-y-4">
                {/* Explicit toggle: Domicilio vs En el Local */}
                <div className="grid grid-cols-2 gap-2 rounded-xl bg-black/5 p-1">
                  <button
                    type="button"
                    onClick={() => onChangeDeliveryMode('DOMICILIO')}
                    className="flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition"
                    style={
                      deliveryMode === 'DOMICILIO'
                        ? { backgroundColor: palette.terracotta, color: palette.cream }
                        : { color: palette.espresso }
                    }
                  >
                    <Home className="h-3.5 w-3.5" />
                    A Domicilio
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeDeliveryMode('MESA')}
                    className="flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition"
                    style={
                      deliveryMode === 'MESA'
                        ? { backgroundColor: palette.colonialGreen, color: palette.cream }
                        : { color: palette.espresso }
                    }
                  >
                    <UtensilsCrossed className="h-3.5 w-3.5" />
                    En el Local (Mesa)
                  </button>
                </div>

                <div className="max-h-44 space-y-2 overflow-y-auto">
                  {items.map((item) => (
                    <div
                      key={item.dishId}
                      className="flex items-center justify-between rounded-xl border border-black/10 bg-white p-3"
                    >
                      <div>
                        <div className="text-sm font-semibold">
                          {item.quantity}× {item.name}
                        </div>
                        {item.notes && (
                          <div className="text-[11px] opacity-65">
                            Nota: {item.notes}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-sm font-bold">
                          ${(item.price * item.quantity).toFixed(2)}
                        </span>
                        <button
                          type="button"
                          onClick={() => onRemoveItem(item.dishId)}
                          style={{ color: palette.terracotta }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="space-y-2.5">
                  <div>
                    <label className="block text-xs font-semibold">Tu nombre</label>
                    <input
                      type="text"
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Ej. María / Carlos"
                      className="mt-1 w-full rounded-xl border border-black/15 bg-white px-3 py-2 text-sm focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold">
                      Celular / WhatsApp (obligatorio)
                    </label>
                    <input
                      type="tel"
                      required
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="Ej. 098 154 6218"
                      className="mt-1 w-full rounded-xl border border-black/15 bg-white px-3 py-2 text-sm focus:outline-none"
                    />
                  </div>

                  {deliveryMode === 'DOMICILIO' ? (
                    <>
                      <div>
                        <label className="block text-xs font-semibold">
                          Dirección de entrega en Loja
                        </label>
                        <input
                          type="text"
                          required
                          value={deliveryAddress}
                          onChange={(e) => setDeliveryAddress(e.target.value)}
                          placeholder="Calle principal, intersección y número de casa"
                          className="mt-1 w-full rounded-xl border border-black/15 bg-white px-3 py-2 text-sm focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold">
                          Referencia (opcional)
                        </label>
                        <input
                          type="text"
                          value={deliveryReference}
                          onChange={(e) => setDeliveryReference(e.target.value)}
                          placeholder="Ej. Casa esquinera portón café"
                          className="mt-1 w-full rounded-xl border border-black/15 bg-white px-3 py-2 text-sm focus:outline-none"
                        />
                      </div>
                    </>
                  ) : (
                    <div>
                      <label className="block text-xs font-semibold">Mesa en el local</label>
                      <select
                        value={tableNumber}
                        onChange={(e) => onChangeTable(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-black/15 bg-white px-3 py-2 text-sm focus:outline-none"
                      >
                        <option value="Mesa 1">Mesa 1 · Patio Central</option>
                        <option value="Mesa 2">Mesa 2 · Corredor</option>
                        <option value="Mesa 3">Mesa 3 · Patio Central</option>
                        <option value="Mesa 4">Mesa 4 · Salón Madera</option>
                        <option value="Mesa 5">Mesa 5 · Salón Madera</option>
                        <option value="Mesa 6">Mesa 6 · Galería</option>
                      </select>
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-xl py-3 text-sm font-bold transition disabled:opacity-50"
                  style={{ backgroundColor: palette.colonialGreen, color: palette.cream }}
                >
                  {submitting
                    ? 'Confirmando pedido...'
                    : `Confirmar pedido · $${total.toFixed(2)}`}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
};

import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'docs', 'marketing');
const TMP_VIDEO_DIR = '/tmp/casona_video_slides';

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(TMP_VIDEO_DIR, { recursive: true });

function toDataUri(relPath) {
  const full = path.join(ROOT, relPath);
  const buf = fs.readFileSync(full);
  const ext = path.extname(relPath).toLowerCase();
  const mime = ext === '.png' ? 'image/png' : 'image/jpeg';
  return `data:${mime};base64,${buf.toString('base64')}`;
}

const IMG = {
  dolorHero: toDataUri('src/assets/images/dolor_vs_control_hero_1796937320995.jpg'),
  duenoCel: toDataUri('src/assets/images/dueno_celular_cafe_1796937323667.jpg'),
  mesaQr: toDataUri('src/assets/images/mesa_qr_sin_pdf_1796937323118.jpg'),
  fondoTimeline: toDataUri('src/assets/images/fondo_timeline_editorial_1796937322967.jpg'),
  clienteFeliz: toDataUri('src/assets/images/escena_cliente_feliz_1796937324528.jpg'),
  ssClienteMenu: toDataUri('docs/test-results/00_comensal_desayunos_sync.png'),
  ssDuenoCola: toDataUri('docs/test-results/proof_owner_queue_and_monitor.png'),
  ssClienteChat: toDataUri('docs/test-results/proof_customer_chat_order.png'),
  ssOrdenQr: toDataUri('docs/test-results/proof_order_accepted_qr.png'),
  ssDuenoReto: toDataUri('docs/test-results/reto_025_dueno.png'),
  ssClienteReto: toDataUri('docs/test-results/reto_025_cliente.png'),
  ssSumCaja: toDataUri('docs/test-results/proof_owner_finalized_sum.png'),
};

const BASE_CSS = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: 'Noto Sans', system-ui, -apple-system, sans-serif;
    color: #2A190E;
    -webkit-font-smoothing: antialiased;
  }
  .mono { font-family: 'JetBrains Mono', monospace; }
`;

function buildTimelineHtml() {
  const posts = [
    {
      day: 'DÍA 1 · 09:00 AM',
      badge: 'VALIDACIÓN DE MERCADO',
      badgeColor: '#B85A3A',
      type: 'ENCUESTA + IMAGEN DOLOR',
      fbText:
        '¿Cuánto tardas (o cuánto te cobra el técnico) cada vez que sube el precio de un plato o se te acaba un producto? 😅👇 Vota aquí.',
      imgMain: IMG.dolorHero,
      imgInset: null,
      videoBadge: null,
      cta: '¿Te pasa seguido? Comenta "YO" y te muestro cómo resolverlo sin saber código.',
      reactions: '48 comentarios · 19 veces compartido',
    },
    {
      day: 'DÍA 1 · 06:00 PM',
      badge: 'DOLOR VS SOLUCIÓN',
      badgeColor: '#3B2314',
      type: 'IMAGEN COMPARATIVA',
      fbText:
        'Tus clientes odian hacer zoom a un PDF borroso en el celular. Convierte tu mesa en un mesero digital rápido y sin comisiones.',
      imgMain: IMG.mesaQr,
      imgInset: IMG.ssClienteMenu,
      videoBadge: null,
      cta: 'Pide el enlace de prueba vivo en tu celular 👉',
      reactions: '64 Me gusta · 22 comentarios',
    },
    {
      day: 'DÍA 2 · 11:00 AM',
      badge: 'DEMO IRREFUTABLE EN VIVO',
      badgeColor: '#1F5E4B',
      type: 'VIDEO 36s CON AUDIO + MCP',
      fbText:
        'Escribes "Se acabó el tamal y baja la limonada a $1.50" desde WhatsApp, Telegram, ChatGPT o Claude... y tu web cambia en 1 segundo. 🤯',
      imgMain: IMG.duenoCel,
      imgInset: IMG.ssDuenoReto,
      videoBadge: '▶ VIDEO 0:36 · MÚSICA + SFX',
      cta: 'Mira la sincronización real sin recargar la página.',
      reactions: '142 reproducciones · 31 guardados',
    },
    {
      day: 'DÍA 2 · 07:00 PM',
      badge: 'VALIDACIÓN DE COMPRA',
      badgeColor: '#925B18',
      type: 'CASO REAL + PAGO QR',
      fbText:
        'El cliente pide desde su mesa o domicilio (nombre, celular y dirección validados) y paga directo a tu cuenta QR. 0% comisiones por venta.',
      imgMain: IMG.clienteFeliz,
      imgInset: IMG.ssOrdenQr,
      videoBadge: null,
      cta: 'Comenta "DEMO" y pruébalo enviándote un pedido real.',
      reactions: '53 Me gusta · 18 mensajes al DM',
    },
    {
      day: 'DÍA 3 · 10:00 AM',
      badge: 'CIERRE DE VENTA (72H)',
      badgeColor: '#1F5E4B',
      type: 'OFERTA FUNDADOR · 3 CUPOS',
      fbText:
        'Deja de ser rehén de WordPress roto o agencias lentas. Esta semana montamos tu Web Viva modificable por Chat + MCP en 48h con garantía.',
      imgMain: IMG.ssDuenoCola,
      imgInset: IMG.ssSumCaja,
      videoBadge: null,
      cta: 'Solo 3 cupos con precio fundador · Escríbenos hoy 🚀',
      reactions: '27 clics a WhatsApp · 3 demos agendadas',
    },
  ];

  const cardsHtml = posts
    .map(
      (p, idx) => `
      <div class="col">
        <div class="fb-card">
          <div class="fb-top">
            <div class="fb-avatar">WV</div>
            <div class="fb-meta">
              <div class="fb-author">Web Viva · Chat & MCP</div>
              <div class="fb-sub">${p.day} · 🌐</div>
            </div>
            <span class="fb-pill" style="background:${p.badgeColor}">${p.badge}</span>
          </div>
          <div class="fb-copy">${p.fbText}</div>
          <div class="fb-media">
            <img src="${p.imgMain}" class="main-img" />
            ${p.imgInset ? `<img src="${p.imgInset}" class="inset-img" />` : ''}
            ${p.videoBadge ? `<div class="vid-badge">${p.videoBadge}</div>` : ''}
            <div class="type-tag">${p.type}</div>
          </div>
          <div class="fb-cta">${p.cta}</div>
          <div class="fb-stats">${p.reactions}</div>
          <div class="fb-actions">
            <span>👍 Me gusta</span>
            <span>💬 Comentar</span>
            <span>↗ Compartir</span>
          </div>
        </div>
        <div class="connector">
          <div class="stem"></div>
          <div class="dot" style="background:${p.badgeColor}">${idx + 1}</div>
        </div>
        <div class="node-label">${p.day}</div>
      </div>`,
    )
    .join('');

  return `<!doctype html>
  <html>
  <head>
  <meta charset="utf-8" />
  <style>
    ${BASE_CSS}
    body {
      width: 2400px;
      height: 1350px;
      background-image: url('${IMG.fondoTimeline}');
      background-size: cover;
      position: relative;
      overflow: hidden;
      padding: 46px 56px 40px 56px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      border-bottom: 2px solid rgba(59,35,20,0.14);
      padding-bottom: 20px;
    }
    .kicker {
      display: inline-block;
      background: #1F5E4B;
      color: #FAF6F0;
      font-size: 17px;
      font-weight: 800;
      letter-spacing: 0.12em;
      padding: 7px 16px;
      border-radius: 999px;
      margin-bottom: 10px;
    }
    h1 {
      font-size: 46px;
      font-weight: 900;
      color: #2A190E;
      line-height: 1.1;
      letter-spacing: -0.02em;
    }
    .subtitle {
      font-size: 21px;
      color: #5C4332;
      margin-top: 8px;
      max-width: 1500px;
    }
    .reverse-box {
      background: #2A190E;
      color: #FAF6F0;
      padding: 18px 24px;
      border-radius: 18px;
      max-width: 680px;
      border-left: 6px solid #D49A42;
      box-shadow: 0 12px 30px rgba(42,25,14,0.14);
    }
    .reverse-title {
      font-size: 14px;
      font-weight: 800;
      color: #D49A42;
      letter-spacing: 0.1em;
      margin-bottom: 6px;
    }
    .reverse-text {
      font-size: 17px;
      line-height: 1.4;
      color: #FAF6F0;
    }
    .stage {
      position: relative;
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 24px;
      align-items: end;
      margin-top: 22px;
      flex: 1;
    }
    .timeline-rail {
      position: absolute;
      left: 40px;
      right: 40px;
      bottom: 62px;
      height: 8px;
      background: linear-gradient(90deg, #B85A3A 0%, #3B2314 25%, #1F5E4B 55%, #D49A42 80%, #1F5E4B 100%);
      border-radius: 999px;
      z-index: 1;
    }
    .col {
      position: relative;
      z-index: 2;
      display: flex;
      flex-direction: column;
      align-items: center;
      height: 100%;
      justify-content: flex-end;
    }
    .fb-card {
      width: 100%;
      background: #FFFFFF;
      border-radius: 20px;
      border: 1.5px solid rgba(59,35,20,0.12);
      box-shadow: 0 18px 40px rgba(42,25,14,0.12);
      overflow: hidden;
      display: flex;
      flex-direction: column;
    }
    .fb-top {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 14px 16px 10px 16px;
    }
    .fb-avatar {
      width: 40px;
      height: 40px;
      border-radius: 999px;
      background: linear-gradient(135deg, #1F5E4B, #3B2314);
      color: #FAF6F0;
      font-weight: 900;
      font-size: 15px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .fb-meta { flex: 1; min-width: 0; }
    .fb-author { font-size: 15px; font-weight: 800; color: #1C1E21; }
    .fb-sub { font-size: 12px; color: #65676B; }
    .fb-pill {
      font-size: 11px;
      font-weight: 800;
      color: #FFFFFF;
      padding: 5px 9px;
      border-radius: 8px;
      white-space: nowrap;
    }
    .fb-copy {
      padding: 0 16px 12px 16px;
      font-size: 16px;
      line-height: 1.38;
      color: #1C1E21;
      font-weight: 500;
      min-height: 82px;
    }
    .fb-media {
      position: relative;
      height: 415px;
      background: #1A120D;
      overflow: hidden;
    }
    .main-img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .inset-img {
      position: absolute;
      right: 12px;
      bottom: 44px;
      width: 46%;
      height: 58%;
      object-fit: cover;
      border-radius: 12px;
      border: 3px solid #FAF6F0;
      box-shadow: 0 10px 24px rgba(0,0,0,0.45);
    }
    .vid-badge {
      position: absolute;
      top: 12px;
      left: 12px;
      background: rgba(184,90,58,0.95);
      color: #fff;
      font-size: 13px;
      font-weight: 800;
      padding: 6px 12px;
      border-radius: 999px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.3);
    }
    .type-tag {
      position: absolute;
      left: 12px;
      bottom: 10px;
      background: rgba(42,25,14,0.88);
      color: #FAF6F0;
      font-size: 12px;
      font-weight: 800;
      letter-spacing: 0.06em;
      padding: 5px 10px;
      border-radius: 6px;
    }
    .fb-cta {
      padding: 10px 16px 6px 16px;
      font-size: 14px;
      font-weight: 700;
      color: #1F5E4B;
      background: #F4F7F5;
      border-top: 1px solid rgba(0,0,0,0.06);
    }
    .fb-stats {
      padding: 6px 16px;
      font-size: 12px;
      color: #65676B;
      background: #F4F7F5;
    }
    .fb-actions {
      display: flex;
      justify-content: space-around;
      padding: 10px 12px;
      border-top: 1px solid #E4E6EB;
      font-size: 14px;
      font-weight: 700;
      color: #65676B;
      background: #FFFFFF;
    }
    .connector {
      display: flex;
      flex-direction: column;
      align-items: center;
      margin-top: 4px;
    }
    .stem {
      width: 4px;
      height: 36px;
      background: #3B2314;
      opacity: 0.35;
    }
    .dot {
      width: 48px;
      height: 48px;
      border-radius: 999px;
      color: #FFFFFF;
      font-size: 20px;
      font-weight: 900;
      display: flex;
      align-items: center;
      justify-content: center;
      border: 4px solid #FAF6F0;
      box-shadow: 0 6px 16px rgba(42,25,14,0.25);
    }
    .node-label {
      margin-top: 10px;
      font-size: 16px;
      font-weight: 900;
      color: #2A190E;
      letter-spacing: 0.04em;
    }
  </style>
  </head>
  <body>
    <div class="header">
      <div>
        <div class="kicker">EMBUDO 72 HORAS · VALIDACIÓN + DEMO + CIERRE</div>
        <h1>Línea Cronológica de Contenidos (Estilo Posts de Facebook)</h1>
        <p class="subtitle">Cómo vender páginas web modificables en vivo desde WhatsApp, Telegram, ChatGPT o Claude (MCP) atacando dolores reales de dueños de negocios.</p>
      </div>
      <div class="reverse-box">
        <div class="reverse-title">PENSAMIENTO INVERSO (QUÉ QUIERE EL CLIENTE)</div>
        <div class="reverse-text">El dueño NO quiere "MCP ni código". Quiere dejar de pagar $100/h por cambios simples, eliminar PDFs borrosos y actualizar su web en 3 segundos desde su celular.</div>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:2fr 2fr 1fr;gap:24px;margin-top:18px;">
      <div style="background:rgba(184,90,58,0.12);border:1.5px solid rgba(184,90,58,0.35);border-radius:14px;padding:12px 18px;display:flex;justify-content:space-between;align-items:center;">
        <span style="font-weight:900;font-size:17px;color:#B85A3A;">FASE 1 · DÍA 1: VALIDACIÓN DE MERCADO & DOLORES REALES</span>
        <span style="font-size:15px;font-weight:700;color:#3B2314;">Encuesta + PDF vs Web Viva (Meta: 20+ comentarios)</span>
      </div>
      <div style="background:rgba(31,94,75,0.12);border:1.5px solid rgba(31,94,75,0.35);border-radius:14px;padding:12px 18px;display:flex;justify-content:space-between;align-items:center;">
        <span style="font-weight:900;font-size:17px;color:#1F5E4B;">FASE 2 · DÍA 2: DEMO EN VIVO POR CHAT + PAGO QR</span>
        <span style="font-size:15px;font-weight:700;color:#3B2314;">Video con audio + Prueba real (Meta: 10+ DMs)</span>
      </div>
      <div style="background:rgba(42,25,14,0.92);border-radius:14px;padding:12px 18px;display:flex;justify-content:center;align-items:center;">
        <span style="font-weight:900;font-size:17px;color:#D49A42;">FASE 3 · DÍA 3: CIERRE 72H</span>
      </div>
    </div>

    <div class="stage">
      <div class="timeline-rail"></div>
      ${cardsHtml}
    </div>
  </body>
  </html>`;
}

function buildPost1Html() {
  return `<!doctype html>
  <html><head><meta charset="utf-8" /><style>
    ${BASE_CSS}
    body {
      width: 1200px; height: 1200px;
      background: #FAF6F0;
      display: flex; flex-direction: column;
      padding: 48px;
      justify-content: space-between;
    }
    .top-pill {
      display: inline-block; align-self: flex-start;
      background: #B85A3A; color: #fff; font-weight: 900; font-size: 20px;
      padding: 10px 22px; border-radius: 999px; letter-spacing: 0.06em;
    }
    h1 { font-size: 56px; font-weight: 900; line-height: 1.08; color: #2A190E; margin-top: 16px; }
    h1 span { color: #1F5E4B; }
    .split-wrap {
      position: relative;
      height: 620px;
      border-radius: 28px;
      overflow: hidden;
      border: 3px solid #2A190E;
      box-shadow: 0 24px 50px rgba(42,25,14,0.18);
    }
    .split-img { width: 100%; height: 100%; object-fit: cover; }
    .badge-left, .badge-right {
      position: absolute; top: 24px; padding: 14px 22px; border-radius: 16px;
      font-size: 22px; font-weight: 900; box-shadow: 0 10px 24px rgba(0,0,0,0.35);
    }
    .badge-left { left: 24px; background: rgba(153,27,27,0.94); color: #fff; }
    .badge-right { right: 24px; background: rgba(31,94,75,0.95); color: #fff; }
    .screen-card {
      position: absolute; right: 24px; bottom: 24px; width: 410px;
      background: #fff; padding: 10px; border-radius: 18px;
      box-shadow: 0 16px 36px rgba(0,0,0,0.45); border: 2px solid #D49A42;
    }
    .screen-card img { width: 100%; border-radius: 12px; display: block; }
    .screen-cap { font-size: 16px; font-weight: 800; color: #1F5E4B; text-align: center; margin-top: 6px; }
    .pains {
      display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px;
    }
    .pain-box {
      background: #fff; border: 1.5px solid rgba(59,35,20,0.15); border-radius: 18px; padding: 18px 20px;
    }
    .pain-box strong { display: block; font-size: 20px; color: #B85A3A; margin-bottom: 4px; }
    .pain-box p { font-size: 17px; color: #3B2314; line-height: 1.35; }
    .footer {
      display: flex; justify-content: space-between; align-items: center;
      background: #2A190E; color: #FAF6F0; padding: 20px 28px; border-radius: 18px;
      font-size: 24px; font-weight: 800;
    }
    .footer span { color: #D49A42; }
  </style></head>
  <body>
    <div>
      <div class="top-pill">DÍA 1 · PREGUNTA REAL A DUEÑOS DE NEGOCIO</div>
      <h1>¿Sigues pagando por cambiar un precio o <span>rompiendo tu web</span>?</h1>
    </div>
    <div class="split-wrap">
      <img src="${IMG.dolorHero}" class="split-img" />
      <div class="badge-left">❌ ANTES: $100/h · Plugins rotos · PDFs</div>
      <div class="badge-right">✅ HOY: 1 mensaje en WhatsApp o ChatGPT</div>
      <div class="screen-card">
        <img src="${IMG.ssDuenoReto}" />
        <div class="screen-cap">⚡ Cambio en vivo sincronizado al instante</div>
      </div>
    </div>
    <div class="pains">
      <div class="pain-box"><strong>1. Adiós al Técnico</strong><p>Cambia precios, platos o textos en 3 segundos desde tu celular.</p></div>
      <div class="pain-box"><strong>2. Adiós al PDF Borroso</strong><p>Carta móvil veloz que tus clientes entienden sin hacer zoom.</p></div>
      <div class="pain-box"><strong>3. Cero Errores en Caja</strong><p>Si algo se agota, lo pausas por chat y desaparece al instante.</p></div>
    </div>
    <div class="footer">
      <div>Comenta <span>"YO"</span> si quieres probarlo en tu celular hoy</div>
      <div>0% Comisiones</div>
    </div>
  </body></html>`;
}

function buildPost2Html() {
  return `<!doctype html>
  <html><head><meta charset="utf-8" /><style>
    ${BASE_CSS}
    body {
      width: 1200px; height: 1200px;
      background: linear-gradient(180deg, #1F5E4B 0%, #143D30 100%);
      color: #FAF6F0;
      display: flex; flex-direction: column;
      padding: 46px; justify-content: space-between;
    }
    .tag {
      display: inline-block; align-self: flex-start;
      background: #D49A42; color: #2A190E; font-weight: 900; font-size: 20px;
      padding: 10px 22px; border-radius: 999px;
    }
    h1 { font-size: 54px; font-weight: 900; line-height: 1.08; margin-top: 14px; }
    .grid {
      display: grid; grid-template-columns: 1.05fr 0.95fr; gap: 24px; height: 670px;
    }
    .photo-card {
      position: relative; border-radius: 26px; overflow: hidden;
      border: 3px solid rgba(250,246,240,0.35);
    }
    .photo-card img { width: 100%; height: 100%; object-fit: cover; }
    .photo-cap {
      position: absolute; left: 20px; right: 20px; bottom: 20px;
      background: rgba(42,25,14,0.92); padding: 18px 20px; border-radius: 16px;
      font-size: 22px; font-weight: 800; border-left: 6px solid #D49A42;
    }
    .shots { display: flex; flex-direction: column; gap: 20px; }
    .shot-box {
      flex: 1; background: #FAF6F0; color: #2A190E; border-radius: 22px; padding: 14px;
      display: flex; flex-direction: column; justify-content: space-between;
      box-shadow: 0 18px 36px rgba(0,0,0,0.28);
    }
    .shot-box img { width: 100%; height: 245px; object-fit: cover; border-radius: 14px; }
    .shot-title { font-size: 20px; font-weight: 900; color: #1F5E4B; margin-top: 8px; }
    .bottom-bar {
      background: rgba(250,246,240,0.12); border: 1.5px solid rgba(250,246,240,0.25);
      border-radius: 20px; padding: 22px 28px; display: flex; justify-content: space-between; align-items: center;
      font-size: 24px; font-weight: 800;
    }
    .cta-btn {
      background: #D49A42; color: #2A190E; padding: 14px 26px; border-radius: 14px; font-weight: 900;
    }
  </style></head>
  <body>
    <div>
      <div class="tag">DÍA 2 · PRUEBA REAL (NO ES PROMESA, ESTÁ FUNCIONANDO)</div>
      <h1>Tu cliente escanea, pregunta por chat y paga directo a tu QR</h1>
    </div>
    <div class="grid">
      <div class="photo-card">
        <img src="${IMG.clienteFeliz}" />
        <div class="photo-cap">Cero descargas de apps. Cero zoom en PDFs. Menú móvil en menos de 1.5s.</div>
      </div>
      <div class="shots">
        <div class="shot-box">
          <img src="${IMG.ssClienteChat}" />
          <div class="shot-title">1. Asistente que toma pedidos con datos obligatorios</div>
        </div>
        <div class="shot-box">
          <img src="${IMG.ssOrdenQr}" />
          <div class="shot-title">2. Confirmación instantánea + QR de tu banco</div>
        </div>
      </div>
    </div>
    <div class="bottom-bar">
      <div>Conectado a WhatsApp, Telegram, ChatGPT y Claude (MCP)</div>
      <div class="cta-btn">Comenta "DEMO"</div>
    </div>
  </body></html>`;
}

function buildPost3Html() {
  return `<!doctype html>
  <html><head><meta charset="utf-8" /><style>
    ${BASE_CSS}
    body {
      width: 1200px; height: 1200px;
      background: #2A190E; color: #FAF6F0;
      display: flex; flex-direction: column;
      padding: 48px; justify-content: space-between;
    }
    .top { display: flex; justify-content: space-between; align-items: center; }
    .pill { background: #D49A42; color: #2A190E; font-weight: 900; font-size: 20px; padding: 10px 22px; border-radius: 999px; }
    .scarcity { font-size: 20px; font-weight: 800; color: #F5B084; }
    h1 { font-size: 56px; font-weight: 900; line-height: 1.08; margin-top: 16px; }
    h1 span { color: #D49A42; }
    .hero-row { display: grid; grid-template-columns: 0.9fr 1.1fr; gap: 24px; height: 540px; }
    .portrait { border-radius: 24px; overflow: hidden; border: 3px solid #D49A42; position: relative; }
    .portrait img { width: 100%; height: 100%; object-fit: cover; }
    .portrait-cap {
      position: absolute; bottom: 16px; left: 16px; right: 16px;
      background: rgba(31,94,75,0.94); padding: 14px 16px; border-radius: 14px;
      font-size: 20px; font-weight: 800;
    }
    .right-stack { display: flex; flex-direction: column; gap: 18px; }
    .card-ui { background: #FAF6F0; color: #2A190E; border-radius: 20px; padding: 14px; flex: 1; }
    .card-ui img { width: 100%; height: 185px; object-fit: cover; border-radius: 12px; }
    .card-ui div { font-size: 18px; font-weight: 900; margin-top: 8px; color: #1F5E4B; }
    .offer-strip {
      background: #FAF6F0; color: #2A190E; border-radius: 22px; padding: 24px 30px;
      display: flex; justify-content: space-between; align-items: center;
    }
    .offer-left h2 { font-size: 32px; font-weight: 900; color: #1F5E4B; }
    .offer-left p { font-size: 20px; margin-top: 4px; color: #3B2314; }
    .offer-cta {
      background: #1F5E4B; color: #FAF6F0; font-size: 21px; font-weight: 900;
      padding: 18px 26px; border-radius: 16px; white-space: nowrap; flex-shrink: 0;
    }
  </style></head>
  <body>
    <div>
      <div class="top">
        <div class="pill">DÍA 3 · OFERTA FUNDADOR (72 HORAS)</div>
        <div class="scarcity">⏳ Solo 3 negocios esta semana</div>
      </div>
      <h1>Tu Web Viva modificable por Chat + IA <span>lista en 48 horas</span></h1>
    </div>
    <div class="hero-row">
      <div class="portrait">
        <img src="${IMG.duenoCel}" />
        <div class="portrait-cap">"Desde mi celular cambio todo el menú en 5 segundos."</div>
      </div>
      <div class="right-stack">
        <div class="card-ui">
          <img src="${IMG.ssDuenoCola}" />
          <div>✔ Cola de pedidos en vivo + Monitor automático 24/7</div>
        </div>
        <div class="card-ui">
          <img src="${IMG.ssSumCaja}" />
          <div>✔ Control real de caja + Botón "Deshacer" si te equivocas</div>
        </div>
      </div>
    </div>
    <div class="offer-strip">
      <div class="offer-left">
        <h2>Pruébalo GRATIS hoy en tu propio celular</h2>
        <p>Si no actualizas tu carta en menos de 10 segundos, no pagas nada.</p>
      </div>
      <div class="offer-cta">Escribe "QUIERO MI DEMO" →</div>
    </div>
  </body></html>`;
}

function buildVideoSlideHtml(slideIndex) {
  const slides = [
    {
      kicker: '01 · EL PROBLEMA REAL',
      title: '¿Rehén de un programador o de un PDF borroso?',
      sub: 'Cambiar un precio cuesta $100/h, tarda días y hace perder clientes cuando un plato se agota.',
      bg: IMG.dolorHero,
      inset: null,
      accent: '#B85A3A',
    },
    {
      kicker: '02 · PENSAMIENTO INVERSO',
      title: 'Tu web ahora obedece a tu voz o chat en 3 segundos',
      sub: 'Envía un mensaje desde WhatsApp, Telegram, ChatGPT o Claude conectado vía MCP.',
      bg: IMG.duenoCel,
      inset: IMG.ssDuenoReto,
      accent: '#D49A42',
    },
    {
      kicker: '03 · SINCRONIZACIÓN EN VIVO',
      title: '"Se acabó el tamal" → Desaparece al instante',
      sub: 'Sin recargar la página. Sin romper diseños. Con botón Deshacer por si te equivocas.',
      bg: IMG.ssClienteReto,
      inset: IMG.ssClienteMenu,
      accent: '#1F5E4B',
    },
    {
      kicker: '04 · EXPERIENCIA DEL COMENSAL',
      title: 'Escanea el QR, pregunta al mesero IA y pide sin fricción',
      sub: 'Valida nombre, celular y dirección obligatorios y cobra directo a tu cuenta QR bancaria.',
      bg: IMG.clienteFeliz,
      inset: IMG.ssOrdenQr,
      accent: '#1F5E4B',
    },
    {
      kicker: '05 · CONTROL TOTAL EN CAJA',
      title: 'Cola de pedidos en vivo + Monitor automático 24/7',
      sub: 'Cero comisiones por venta. Al finalizar el pedido suma automáticamente al Total Vendido.',
      bg: IMG.ssDuenoCola,
      inset: IMG.ssSumCaja,
      accent: '#D49A42',
    },
    {
      kicker: '06 · OFERTA DE LANZAMIENTO (72H)',
      title: 'Prueba tu Web Viva hoy en tu propio celular',
      sub: 'Solo 3 cupos esta semana · Comenta "DEMO" o escríbenos por WhatsApp ahora.',
      bg: IMG.mesaQr,
      inset: null,
      accent: '#1F5E4B',
    },
  ];
  const s = slides[slideIndex];
  return `<!doctype html>
  <html><head><meta charset="utf-8" /><style>
    ${BASE_CSS}
    body {
      width: 1280px; height: 720px; position: relative; overflow: hidden; background: #1A100A;
    }
    .bg {
      position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover;
      filter: brightness(0.45);
    }
    .vignette {
      position: absolute; inset: 0;
      background: linear-gradient(90deg, rgba(26,16,10,0.92) 0%, rgba(26,16,10,0.65) 55%, rgba(26,16,10,0.28) 100%);
    }
    .content {
      position: relative; z-index: 2; height: 100%;
      display: grid; grid-template-columns: ${s.inset ? '1.1fr 0.9fr' : '1fr'};
      gap: 36px; align-items: center; padding: 56px 64px;
    }
    .kicker {
      display: inline-block; background: ${s.accent}; color: #FAF6F0;
      font-size: 18px; font-weight: 900; letter-spacing: 0.1em;
      padding: 8px 18px; border-radius: 999px; margin-bottom: 20px;
    }
    h1 {
      font-size: ${s.inset ? '52px' : '62px'}; font-weight: 900; line-height: 1.08;
      color: #FAF6F0; text-shadow: 0 4px 20px rgba(0,0,0,0.5);
    }
    p {
      margin-top: 20px; font-size: 25px; line-height: 1.4; color: #EDE2D4;
      max-width: 720px;
    }
    .bar {
      margin-top: 28px; width: 120px; height: 6px; border-radius: 999px; background: #D49A42;
    }
    .inset-card {
      background: #FAF6F0; padding: 14px; border-radius: 22px;
      border: 3px solid #D49A42; box-shadow: 0 24px 60px rgba(0,0,0,0.6);
      transform: rotate(-1.5deg);
    }
    .inset-card img { width: 100%; border-radius: 14px; display: block; }
  </style></head>
  <body>
    <img src="${s.bg}" class="bg" />
    <div class="vignette"></div>
    <div class="content">
      <div>
        <div class="kicker">${s.kicker}</div>
        <h1>${s.title}</h1>
        <p>${s.sub}</p>
        <div class="bar"></div>
      </div>
      ${s.inset ? `<div class="inset-card"><img src="${s.inset}" /></div>` : ''}
    </div>
  </body></html>`;
}

async function main() {
  const executablePath = '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell';
  const browser = await chromium.launch({ headless: true, executablePath });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();

    // 1. Timeline master infographic (2400x1350)
    await page.setViewportSize({ width: 2400, height: 1350 });
    await page.setContent(buildTimelineHtml(), { waitUntil: 'load' });
    await page.screenshot({
      path: path.join(OUT_DIR, '01_linea_cronologica_facebook_3dias.png'),
      type: 'png',
    });

    // 2. Three Facebook Post Artifacts (1200x1200)
    await page.setViewportSize({ width: 1200, height: 1200 });
    for (const [filename, html] of [
      ['post_01_validacion_dolor.png', buildPost1Html()],
      ['post_02_qr_sin_pdf_pedidos.png', buildPost2Html()],
      ['post_03_oferta_fundador_3dias.png', buildPost3Html()],
    ]) {
      await page.setContent(html, { waitUntil: 'load' });
      await page.screenshot({ path: path.join(OUT_DIR, filename), type: 'png' });
    }

    // 3. Six 1280x720 HD slides for the promo video
    await page.setViewportSize({ width: 1280, height: 720 });
    for (let i = 0; i < 6; i++) {
      await page.setContent(buildVideoSlideHtml(i), { waitUntil: 'load' });
      await page.screenshot({
        path: path.join(TMP_VIDEO_DIR, `slide_0${i + 1}.png`),
        type: 'png',
      });
    }

    console.log('Generated all marketing PNGs and video slides cleanly.');
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

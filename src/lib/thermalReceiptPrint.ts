import type { CustomerOrder, Language, MenuSettings } from '../types/menu';
import {
  formatDisplayName,
  formatFoodSizeLabel,
  maskSaudiPhone,
  normalizeCampaignLabel,
} from './formatters';
import {
  LAUNCH_CAMPAIGN_LABEL,
  SIGNATURE_BILINGUAL_TITLE,
  formatSar,
} from './pricing';

export interface ThermalPrintOptions {
  lang: Language;
  settings?: MenuSettings | null;
  auto?: boolean;
}

export interface ThermalPrintOutcome {
  status: 'printed' | 'blocked';
  reason?: 'tab-hidden' | 'browser-gesture-required' | 'iframe-error';
}

function escapeHtml(raw: string | undefined | null): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatReceiptDateTime(iso: string, lang: Language): string {
  try {
    const dt = new Date(iso);
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-nu-latn' : 'en-GB', {
      timeZone: 'Asia/Riyadh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(dt);
  } catch {
    return iso;
  }
}

function resolvePaymentText(order: CustomerOrder, lang: Language): string {
  const method = order.paymentMethod ?? 'pickup';
  const status = order.paymentStatus ?? 'on_pickup';

  if (lang === 'ar') {
    const methodAr =
      method === 'cash'
        ? 'كاش'
        : method === 'card'
        ? 'شبكة (مدى / بطاقة)'
        : 'عند الاستلام';
    const statusAr = status === 'paid' ? 'مدفوع' : 'الدفع عند الاستلام';
    return method === 'pickup' ? statusAr : `${methodAr} · ${statusAr}`;
  }

  const methodEn =
    method === 'cash' ? 'Cash' : method === 'card' ? 'Card / Mada' : 'Pay on Pickup';
  const statusEn = status === 'paid' ? 'Paid' : 'Pay at Window';
  return method === 'pickup' ? statusEn : `${methodEn} · ${statusEn}`;
}

export function buildThermalReceiptHtml(
  order: CustomerOrder,
  options: ThermalPrintOptions
): string {
  const { lang, settings } = options;
  const isAr = lang === 'ar';
  const dir = isAr ? 'rtl' : 'ltr';
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const logoSrc = `${origin}/assets/brand/logo-transparent.png`;
  const currency = isAr ? 'ر.س' : 'SAR';

  const igHandle = (settings?.instagramHandle || 'geesha_bite').replace(/^@+/, '');
  const ttHandle = (settings?.tiktokHandle || 'geesha.bite').replace(/^@+/, '');
  const shortPhone = order.customerPhone ? maskSaudiPhone(order.customerPhone) : '';
  const sourceLabel =
    order.orderSource === 'cashier'
      ? isAr
        ? 'طلب كاشير'
        : 'Cashier Order'
      : isAr
      ? 'طلب إلكتروني'
      : 'Online Order';

  const itemsHtml = order.items
    .map((line) => {
      const itemTitle =
        line.itemId === 'prod_signature'
          ? SIGNATURE_BILINGUAL_TITLE
          : formatDisplayName(isAr ? line.nameAr : line.nameEn);
      const sizeText =
        line.size !== 'standard'
          ? `${
              line.size === 'large'
                ? isAr
                  ? 'كبير'
                  : 'Large'
                : isAr
                ? 'صغير'
                : 'Small'
            }${
              formatFoodSizeLabel(line.itemId, line.size, line.sizeLabel, lang)
                ? ` · ${formatFoodSizeLabel(line.itemId, line.size, line.sizeLabel, lang)}`
                : ''
            }`
          : '';

      const details: string[] = [];
      if (sizeText) details.push(sizeText);
      if (line.cupChoice) {
        const prefix =
          line.bowlChoice || line.itemId === 'prod_signature'
            ? isAr
              ? 'المشروب:'
              : 'Drink:'
            : isAr
            ? 'النكهة:'
            : 'Flavor:';
        details.push(
          `${prefix} ${formatDisplayName(isAr ? line.cupChoice.nameAr : line.cupChoice.nameEn)}`
        );
      }
      if (line.bowlChoice) {
        details.push(
          `${isAr ? 'الصحن:' : 'Bowl:'} ${formatDisplayName(
            isAr ? line.bowlChoice.nameAr : line.bowlChoice.nameEn
          )}`
        );
      }
      if (line.extraSauces && line.extraSauces.length > 0) {
        const saucesStr = line.extraSauces
          .map((s) => formatDisplayName(isAr ? s.nameAr : s.nameEn))
          .join(isAr ? '، ' : ', ');
        details.push(`${isAr ? 'صلصات:' : 'Sauces:'} ${saucesStr}`);
      }

      const hasLineDiscount =
        line.originalLineTotal !== undefined && line.originalLineTotal > line.lineTotal;

      return `
        <div class="item-row">
          <div class="item-main">
            <div class="item-name">
              <span class="qty" dir="ltr">${line.quantity}×</span>
              <span>${escapeHtml(itemTitle)}</span>
            </div>
            <div class="item-price" dir="ltr">
              ${
                hasLineDiscount
                  ? `<span class="orig-price">${escapeHtml(formatSar(line.originalLineTotal!))}</span>`
                  : ''
              }
              <span class="final-price">${escapeHtml(formatSar(line.lineTotal))}</span>
            </div>
          </div>
          ${
            details.length > 0
              ? `<div class="item-meta">${details.map((d) => escapeHtml(d)).join(' · ')}</div>`
              : ''
          }
        </div>
      `;
    })
    .join('');

  const hasLaunchDiscount = (order.launchDiscountAmount ?? 0) > 0;
  const campaignLabel = normalizeCampaignLabel(
    (isAr ? order.launchCampaignLabelAr : order.launchCampaignLabelEn) ||
      (isAr ? LAUNCH_CAMPAIGN_LABEL.ar : LAUNCH_CAMPAIGN_LABEL.en)
  );
  const hasLoyaltyFree = (order.loyaltyRedeemedFreeCups ?? 0) > 0;
  const hasAnyDiscount =
    order.subtotalBeforeDiscount !== undefined &&
    order.subtotalBeforeDiscount > order.totalAmount;

  const loyaltyLines: string[] = [];
  if (hasLoyaltyFree) {
    loyaltyLines.push(
      isAr
        ? `مكافأة ولاء: قيشا سيجنتشر مجاني (-${formatSar(order.loyaltyDiscountAmount ?? 0)} ر.س)`
        : `Loyalty Reward: Free GEESHA'S SIGNATURE (-${formatSar(order.loyaltyDiscountAmount ?? 0)} SAR)`
    );
  }
  if (order.loyaltyMemberPhone && (order.loyaltyPendingStamps ?? 0) > 0) {
    loyaltyLines.push(
      order.loyaltyStampsCredited
        ? isAr
          ? `الولاء: تمت إضافة +${order.loyaltyPendingStamps} ختم قيشا سيجنتشر ✓`
          : `Loyalty: +${order.loyaltyPendingStamps} GEESHA'S SIGNATURE stamp(s) credited ✓`
        : isAr
        ? `الولاء: +${order.loyaltyPendingStamps} ختم قيشا سيجنتشر عند التسليم`
        : `Loyalty: +${order.loyaltyPendingStamps} stamp(s) on delivery`
    );
  } else if (order.loyaltyMemberPhone && !hasLoyaltyFree) {
    loyaltyLines.push(isAr ? 'عضو ولاء موثّق' : 'Verified Loyalty Member');
  }

  return `<!doctype html>
<html lang="${lang}" dir="${dir}">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(isAr ? `فاتورة طلب #${order.orderNumber}` : `Receipt #${order.orderNumber}`)}</title>
  <style>
    @page {
      size: 80mm auto;
      margin: 0mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body {
      margin: 0;
      padding: 0;
      width: 80mm;
      background: #ffffff;
      color: #000000;
      font-family: 'IBM Plex Sans Arabic', 'Tahoma', 'Segoe UI', Arial, sans-serif;
      font-size: 12px;
      line-height: 1.4;
      height: fit-content;
      min-height: 0;
      overflow: hidden;
    }
    .receipt {
      width: 72mm;
      max-width: 76mm;
      margin: 0 auto;
      padding: 2mm 1.5mm 2.5mm;
      page-break-after: avoid;
      break-after: avoid-page;
    }
    @media print {
      html, body {
        width: 80mm !important;
        margin: 0 !important;
        padding: 0 !important;
        height: auto !important;
        min-height: 0 !important;
        overflow: hidden !important;
      }
      .receipt {
        width: 72mm !important;
        max-width: 76mm !important;
        margin: 0 auto !important;
        padding: 2mm 1.5mm 2.5mm !important;
        page-break-after: avoid !important;
        break-after: avoid-page !important;
      }
    }
    .center {
      text-align: center;
    }
    .logo {
      display: block;
      margin: 0 auto 4px;
      height: 36px;
      width: auto;
      object-fit: contain;
    }
    .brand-ar {
      font-size: 17px;
      font-weight: 900;
      letter-spacing: -0.01em;
      margin: 0;
    }
    .brand-en {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.06em;
      margin-top: 1px;
    }
    .divider {
      border: 0;
      border-top: 1px dashed #000000;
      margin: 7px 0;
    }
    .divider-solid {
      border: 0;
      border-top: 2px solid #000000;
      margin: 7px 0;
    }
    .order-hero {
      border: 2px solid #000000;
      border-radius: 6px;
      padding: 5px 6px;
      text-align: center;
      margin: 6px 0;
    }
    .order-label {
      font-size: 10px;
      font-weight: 700;
    }
    .order-num {
      font-family: 'IBM Plex Mono', 'Courier New', monospace;
      font-size: 26px;
      font-weight: 900;
      line-height: 1.1;
      margin: 2px 0;
    }
    .order-source {
      font-size: 10px;
      font-weight: 700;
    }
    .meta-row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 6px;
      font-size: 11px;
      margin: 2px 0;
    }
    .meta-key {
      font-weight: 700;
      white-space: nowrap;
    }
    .meta-val {
      text-align: end;
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .section-title {
      font-size: 11px;
      font-weight: 800;
      margin-bottom: 4px;
    }
    .item-row {
      padding: 4px 0;
      border-bottom: 1px dotted #555555;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .item-row:last-child {
      border-bottom: none;
    }
    .item-main {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 6px;
    }
    .item-name {
      flex: 1;
      min-width: 0;
      font-size: 12px;
      font-weight: 800;
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .qty {
      font-family: 'IBM Plex Mono', 'Courier New', monospace;
      font-weight: 900;
      margin-inline-end: 4px;
    }
    .item-price {
      white-space: nowrap;
      font-family: 'IBM Plex Mono', 'Courier New', monospace;
      font-size: 12px;
      font-weight: 800;
      display: inline-flex;
      align-items: baseline;
      gap: 4px;
    }
    .orig-price {
      font-size: 10px;
      font-weight: 700;
      text-decoration: line-through;
    }
    .item-meta {
      font-size: 10px;
      font-weight: 600;
      margin-top: 2px;
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .summary-row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 6px;
      font-size: 11px;
      font-weight: 700;
      margin: 3px 0;
    }
    .total-box {
      border: 2px solid #000000;
      border-radius: 6px;
      padding: 6px 8px;
      margin: 7px 0;
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 6px;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .total-label {
      font-size: 13px;
      font-weight: 900;
    }
    .total-val {
      font-family: 'IBM Plex Mono', 'Courier New', monospace;
      font-size: 21px;
      font-weight: 900;
      white-space: nowrap;
    }
    .info-box {
      border: 1px solid #000000;
      border-radius: 4px;
      padding: 4px 6px;
      font-size: 10.5px;
      font-weight: 700;
      margin: 5px 0;
      word-break: break-word;
      overflow-wrap: anywhere;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .footer {
      text-align: center;
      margin-top: 8px;
      font-size: 11px;
      font-weight: 700;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .socials {
      margin-top: 4px;
      font-size: 10.5px;
      font-weight: 700;
      direction: ltr;
    }
  </style>
</head>
<body>
  <div class="receipt">
    <div class="center">
      <img class="logo" src="${escapeHtml(logoSrc)}" alt="قيشا بايتز" onerror="this.style.display='none'" />
      <div class="brand-ar">قيشا بايتز</div>
      <div class="brand-en">GEESHA'S BITE</div>
    </div>

    <div class="order-hero">
      <div class="order-label">${escapeHtml(isAr ? 'رقم الطلب' : 'ORDER NUMBER')}</div>
      <div class="order-num" dir="ltr">#${escapeHtml(String(order.orderNumber))}</div>
      <div class="order-source">${escapeHtml(sourceLabel)}</div>
    </div>

    <div class="meta-row">
      <span class="meta-key">${escapeHtml(isAr ? 'التاريخ:' : 'Date:')}</span>
      <span class="meta-val" dir="ltr">${escapeHtml(formatReceiptDateTime(order.createdAt, lang))}</span>
    </div>
    <div class="meta-row">
      <span class="meta-key">${escapeHtml(isAr ? 'العميل:' : 'Customer:')}</span>
      <span class="meta-val">${escapeHtml(order.customerName || (isAr ? 'عميل كاشير' : 'Walk-in'))}</span>
    </div>
    ${
      shortPhone
        ? `<div class="meta-row">
             <span class="meta-key">${escapeHtml(isAr ? 'الجوال:' : 'Phone:')}</span>
             <span class="meta-val" dir="ltr">${escapeHtml(shortPhone)}</span>
           </div>`
        : ''
    }

    <hr class="divider" />
    <div class="section-title">${escapeHtml(isAr ? 'الأصناف' : 'Items')}</div>
    <div>${itemsHtml}</div>

    <hr class="divider" />
    ${
      hasAnyDiscount
        ? `<div class="summary-row">
             <span>${escapeHtml(isAr ? 'قبل الخصم:' : 'Subtotal:')}</span>
             <span dir="ltr">${escapeHtml(formatSar(order.subtotalBeforeDiscount!))} ${escapeHtml(currency)}</span>
           </div>`
        : ''
    }
    ${
      hasLaunchDiscount
        ? `<div class="summary-row">
             <span>${escapeHtml(`${campaignLabel} (-${order.launchDiscountPercent ?? 20}%)`)}</span>
             <span dir="ltr">-${escapeHtml(formatSar(order.launchDiscountAmount ?? 0))} ${escapeHtml(currency)}</span>
           </div>`
        : ''
    }
    ${
      hasLoyaltyFree
        ? `<div class="summary-row">
             <span>${escapeHtml(isAr ? 'مكافأة ولاء (مجاني):' : 'Loyalty Free Reward:')}</span>
             <span dir="ltr">-${escapeHtml(formatSar(order.loyaltyDiscountAmount ?? 0))} ${escapeHtml(currency)}</span>
           </div>`
        : ''
    }

    <div class="total-box">
      <span class="total-label">${escapeHtml(isAr ? 'المجموع النهائي' : 'TOTAL')}</span>
      <span class="total-val" dir="ltr">${escapeHtml(formatSar(order.totalAmount))} ${escapeHtml(currency)}</span>
    </div>

    <div class="meta-row">
      <span class="meta-key">${escapeHtml(isAr ? 'الدفع:' : 'Payment:')}</span>
      <span class="meta-val">${escapeHtml(resolvePaymentText(order, lang))}</span>
    </div>

    ${
      loyaltyLines.length > 0
        ? `<div class="info-box">${loyaltyLines.map((l) => `<div>${escapeHtml(l)}</div>`).join('')}</div>`
        : ''
    }
    ${
      order.notes?.trim()
        ? `<div class="info-box">${escapeHtml(isAr ? 'ملاحظة:' : 'Note:')} ${escapeHtml(order.notes.trim())}</div>`
        : ''
    }

    <hr class="divider" />
    <div class="footer">
      <div>${escapeHtml(isAr ? 'شكراً لطلبك من قيشا بايتز!' : "Thank you for ordering from Geesha's Bite!")}</div>
      <div class="socials">Instagram: @${escapeHtml(igHandle)} · TikTok: @${escapeHtml(ttHandle)}</div>
    </div>
  </div>
</body>
</html>`;
}

/**
 * Prints an 80mm thermal receipt via an isolated hidden iframe (zero popups, zero A4 page collision).
 * Detects browser-suppressed async auto-print so the Admin UI can honestly show an instant manual print banner.
 */
export function printThermalReceipt(
  order: CustomerOrder,
  options: ThermalPrintOptions
): Promise<ThermalPrintOutcome> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve({ status: 'blocked', reason: 'iframe-error' });
  }

  if (options.auto && document.visibilityState === 'hidden') {
    return Promise.resolve({ status: 'blocked', reason: 'tab-hidden' });
  }

  return new Promise<ThermalPrintOutcome>((resolve) => {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.left = '-9999px';
    iframe.style.top = '0';
    iframe.style.width = '80mm';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      try {
        if (iframe.parentNode) {
          iframe.parentNode.removeChild(iframe);
        }
      } catch {
        // Ignore DOM cleanup errors
      }
    };

    try {
      document.body.appendChild(iframe);
      const doc = iframe.contentDocument || iframe.contentWindow?.document;
      const win = iframe.contentWindow;
      if (!doc || !win) {
        cleanup();
        resolve({ status: 'blocked', reason: 'iframe-error' });
        return;
      }

      doc.open();
      doc.write(buildThermalReceiptHtml(order, options));
      doc.close();

      let triggered = false;
      const runPrint = () => {
        if (triggered) return;
        triggered = true;

        let beforePrintFired = false;
        const onBeforePrint = () => {
          beforePrintFired = true;
        };
        const onAfterPrint = () => {
          win.removeEventListener('beforeprint', onBeforePrint);
          win.removeEventListener('afterprint', onAfterPrint);
          window.setTimeout(cleanup, 300);
        };

        win.addEventListener('beforeprint', onBeforePrint);
        win.addEventListener('afterprint', onAfterPrint);

        try {
          const startedAt = performance.now();
          win.focus();
          win.print();
          const elapsed = performance.now() - startedAt;

          // If this was an async auto-print and the browser silently ignored print()
          // (no beforeprint event and print() returned immediately in <80ms), report blocked.
          if (options.auto && !beforePrintFired && elapsed < 80) {
            win.removeEventListener('beforeprint', onBeforePrint);
            win.removeEventListener('afterprint', onAfterPrint);
            cleanup();
            resolve({ status: 'blocked', reason: 'browser-gesture-required' });
            return;
          }

          window.setTimeout(cleanup, 60000);
          resolve({ status: 'printed' });
        } catch {
          win.removeEventListener('beforeprint', onBeforePrint);
          win.removeEventListener('afterprint', onAfterPrint);
          cleanup();
          resolve({ status: 'blocked', reason: 'browser-gesture-required' });
        }
      };

      // Wait briefly for the brand logo image inside the iframe to decode (max 450ms)
      const img = doc.querySelector('img');
      if (img && !img.complete) {
        const fallbackTimer = window.setTimeout(runPrint, 450);
        img.addEventListener(
          'load',
          () => {
            window.clearTimeout(fallbackTimer);
            runPrint();
          },
          { once: true }
        );
        img.addEventListener(
          'error',
          () => {
            window.clearTimeout(fallbackTimer);
            runPrint();
          },
          { once: true }
        );
      } else {
        // Trigger synchronously when invoked from a click so browser user-activation is preserved
        if (!options.auto) {
          runPrint();
        } else {
          window.setTimeout(runPrint, 40);
        }
      }
    } catch {
      cleanup();
      resolve({ status: 'blocked', reason: 'iframe-error' });
    }
  });
}

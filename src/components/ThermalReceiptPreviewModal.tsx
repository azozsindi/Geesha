import { useEffect, useMemo, useRef, useState } from 'react';
import { Printer, X } from 'lucide-react';
import type { CustomerOrder, Language, MenuSettings } from '../types/menu';
import { buildThermalReceiptHtml, printThermalReceipt } from '../lib/thermalReceiptPrint';
import { useBodyScrollLock } from '../lib/useBodyScrollLock';
import { useEscapeKey } from '../lib/useEscapeKey';

interface ThermalReceiptPreviewModalProps {
  order: CustomerOrder | null;
  lang: Language;
  settings?: MenuSettings | null;
  onClose: () => void;
  onPrinted?: (orderId: string) => void;
}

export function ThermalReceiptPreviewModal({
  order,
  lang,
  settings,
  onClose,
  onPrinted,
}: ThermalReceiptPreviewModalProps) {
  const open = Boolean(order);
  useBodyScrollLock(open);
  useEscapeKey(open, onClose);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [iframeHeight, setIframeHeight] = useState<number>(480);
  const [printing, setPrinting] = useState(false);

  const receiptHtml = useMemo(() => {
    if (!order) return '';
    return buildThermalReceiptHtml(order, { lang, settings, auto: false });
  }, [lang, order, settings]);

  useEffect(() => {
    if (!order) return;
    setIframeHeight(480);
  }, [order?.id, lang]);

  const measureIframeHeight = () => {
    try {
      const doc = iframeRef.current?.contentDocument;
      if (!doc) return;
      const bodyHeight = doc.body?.scrollHeight || 0;
      const rootHeight = doc.documentElement?.scrollHeight || 0;
      const measured = Math.max(bodyHeight, rootHeight, 320);
      setIframeHeight(measured + 8);
    } catch {
      // Ignore cross-frame measurement errors
    }
  };

  if (!order) return null;

  const handlePrintNow = async () => {
    if (printing) return;
    setPrinting(true);
    try {
      const win = iframeRef.current?.contentWindow;
      if (win) {
        win.focus();
        win.print();
        onPrinted?.(order.id);
      } else {
        const outcome = await printThermalReceipt(order, { lang, settings, auto: false });
        if (outcome.status === 'printed') {
          onPrinted?.(order.id);
        }
      }
    } catch {
      const outcome = await printThermalReceipt(order, { lang, settings, auto: false });
      if (outcome.status === 'printed') {
        onPrinted?.(order.id);
      }
    } finally {
      window.setTimeout(() => setPrinting(false), 300);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="thermal-receipt-preview-title"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white border border-[#E6E6E8] rounded-2xl w-full max-w-md max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
      >
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-[#E6E6E8] flex items-start justify-between gap-3 shrink-0 bg-white">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Printer className="w-4 h-4 text-[#111113] shrink-0" />
              <h3
                id="thermal-receipt-preview-title"
                className="text-sm sm:text-base font-bold text-[#111113] leading-snug"
              >
                {lang === 'ar'
                  ? `معاينة الفاتورة الحرارية (80 مم) · #${order.orderNumber}`
                  : `80mm Thermal Receipt Preview · #${order.orderNumber}`}
              </h3>
            </div>
            <p className="text-xs text-[#5C5C62] mt-0.5 leading-snug">
              {lang === 'ar'
                ? 'الشكل المعروض مطابق تماماً لما سيخرج على ورق الكاشير بعرض 80 مم.'
                : 'Exact WYSIWYG preview of the 80mm thermal receipt that will print.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
            className="p-1.5 rounded-lg text-[#5C5C62] hover:text-[#111113] hover:bg-[#F4F4F5] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable 80mm Paper Preview */}
        <div className="flex-1 overflow-y-auto bg-[#E4E4E7] p-4 sm:p-5 flex justify-center items-start">
          <div className="bg-white shadow-lg border border-[#D4D4D8] rounded-sm overflow-hidden w-[80mm] max-w-full">
            <iframe
              ref={iframeRef}
              title={
                lang === 'ar'
                  ? `معاينة فاتورة طلب #${order.orderNumber}`
                  : `Receipt Preview #${order.orderNumber}`
              }
              srcDoc={receiptHtml}
              onLoad={() => {
                measureIframeHeight();
                // Re-measure shortly after fonts/logo settle
                window.setTimeout(measureIframeHeight, 250);
              }}
              style={{
                width: '80mm',
                maxWidth: '100%',
                height: `${iframeHeight}px`,
                border: 0,
                display: 'block',
                background: '#ffffff',
              }}
            />
          </div>
        </div>

        {/* Sticky Footer Actions */}
        <div className="px-4 py-3 border-t border-[#E6E6E8] bg-white flex items-center justify-between gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 text-xs sm:text-sm font-semibold text-[#5C5C62] hover:text-[#111113] bg-[#FAFAFA] hover:bg-[#F4F4F5] border border-[#E6E6E8] rounded-xl transition-colors cursor-pointer"
          >
            {lang === 'ar' ? 'إغلاق' : 'Close'}
          </button>

          <button
            type="button"
            disabled={printing}
            onClick={() => void handlePrintNow()}
            className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#111113] hover:bg-[#27272A] disabled:opacity-60 text-white text-xs sm:text-sm font-bold rounded-xl transition-colors cursor-pointer shadow-sm"
          >
            <Printer className="w-4 h-4 shrink-0" />
            <span>{lang === 'ar' ? 'اطبع الآن' : 'Print Now'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

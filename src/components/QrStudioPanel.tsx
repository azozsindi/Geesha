import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { jsPDF } from 'jspdf';
import { AlertTriangle, Check, Copy, Download, ExternalLink, FileText, Printer } from 'lucide-react';
import { OFFICIAL_LOGO_PATH, type Language } from '../types/menu';
import { t } from '../i18n/translations';
import { BrandLogo } from './BrandLogo';

interface QrStudioPanelProps {
  lang: Language;
  onOpenQrMenu: () => void;
}

const PRODUCTION_BASE_URL = 'https://www.geeshabite.com';

export function QrStudioPanel({ lang, onOpenQrMenu }: QrStudioPanelProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [exporting, setExporting] = useState<'png' | 'pdf' | null>(null);

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : PRODUCTION_BASE_URL;
  const isPrivatePreview =
    currentOrigin.includes('ais-dev-') ||
    currentOrigin.includes('localhost') ||
    currentOrigin.includes('127.0.0.1');
  const isLegacyVercelDomain = currentOrigin.includes('geesha.vercel.app');

  // Default to the official custom domain when inside a private preview or legacy vercel.app host
  const [linkMode, setLinkMode] = useState<'public' | 'current'>(() =>
    isPrivatePreview || isLegacyVercelDomain ? 'public' : 'current'
  );

  const baseUrl = useMemo(() => {
    if ((isPrivatePreview || isLegacyVercelDomain) && linkMode === 'public') {
      return PRODUCTION_BASE_URL;
    }
    return currentOrigin;
  }, [currentOrigin, isLegacyVercelDomain, isPrivatePreview, linkMode]);

  const qrUrl = `${baseUrl}/`;
  const adminUrl = `${baseUrl}/admin`;

  useEffect(() => {
    if (!qrUrl) return;
    let active = true;
    QRCode.toDataURL(qrUrl, {
      width: 900,
      margin: 2,
      errorCorrectionLevel: 'H',
      color: {
        dark: '#111113',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch((err) => {
        console.error('QR generation failed:', err);
      });
    return () => {
      active = false;
    };
  }, [qrUrl]);

  const loadImage = (src: string): Promise<HTMLImageElement> =>
    new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });

  // Renders a crisp print-ready branded poster canvas (1200 x 1650 px)
  const renderBrandedPosterCanvas = async (): Promise<HTMLCanvasElement> => {
    const canvas = document.createElement('canvas');
    const W = 1200;
    const H = 1650;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');

    // Pure white background
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, H);

    // Subtle outer border frame
    ctx.strokeStyle = '#E6E6E8';
    ctx.lineWidth = 4;
    ctx.strokeRect(44, 44, W - 88, H - 88);

    // Top jet black accent bar
    ctx.fillStyle = '#111113';
    ctx.fillRect(44, 44, W - 88, 16);

    // Official Logo (Geesha's Bite)
    try {
      const logoImg = await loadImage(OFFICIAL_LOGO_PATH);
      const maxLogoW = 540;
      const maxLogoH = 200;
      const ratio = Math.min(maxLogoW / logoImg.width, maxLogoH / logoImg.height);
      const drawW = logoImg.width * ratio;
      const drawH = logoImg.height * ratio;
      ctx.save();
      ctx.filter = 'brightness(1.09) contrast(1.32)';
      ctx.drawImage(logoImg, (W - drawW) / 2, 100, drawW, drawH);
      ctx.restore();
    } catch {
      // Continue if logo fails to draw
    }

    // Brand Name Bilingual
    ctx.fillStyle = '#111113';
    ctx.textAlign = 'center';
    ctx.font = '700 42px "IBM Plex Sans Arabic", "Outfit", sans-serif';
    ctx.fillText("قيشا بايتز  |  Geesha's Bite", W / 2, 340);

    // Subtle divider
    ctx.fillStyle = '#E6E6E8';
    ctx.fillRect(W / 2 - 140, 422, 280, 2);

    // QR Code container
    const qrBoxSize = 680;
    const qrBoxX = (W - qrBoxSize) / 2;
    const qrBoxY = 480;
    ctx.fillStyle = '#FAFAFA';
    ctx.fillRect(qrBoxX - 24, qrBoxY - 24, qrBoxSize + 48, qrBoxSize + 48);
    ctx.strokeStyle = '#E6E6E8';
    ctx.lineWidth = 3;
    ctx.strokeRect(qrBoxX - 24, qrBoxY - 24, qrBoxSize + 48, qrBoxSize + 48);

    if (qrDataUrl) {
      const qrImg = await loadImage(qrDataUrl);
      ctx.drawImage(qrImg, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize);
    }

    // Bilingual Scan Callout
    ctx.fillStyle = '#111113';
    ctx.font = '700 40px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText('امسح الرمز لتصفح المنيو الإلكتروني', W / 2, 1280);

    ctx.fillStyle = '#111113';
    ctx.font = '600 30px "Outfit", sans-serif';
    ctx.fillText('SCAN FOR DIGITAL MENU', W / 2, 1345);

    // Permanent URL footer
    ctx.fillStyle = '#5C5C62';
    ctx.font = '500 22px "IBM Plex Mono", monospace';
    const truncatedUrl = qrUrl.length > 62 ? `${qrUrl.slice(0, 62)}...` : qrUrl;
    ctx.fillText(truncatedUrl, W / 2, 1460);

    // Bottom jet black hairline
    ctx.fillStyle = '#111113';
    ctx.fillRect(W / 2 - 60, 1525, 120, 6);

    return canvas;
  };

  const handleDownloadPng = async () => {
    setExporting('png');
    try {
      const canvas = await renderBrandedPosterCanvas();
      const link = document.createElement('a');
      link.download = 'geeshas-bite-qr-menu.png';
      link.href = canvas.toDataURL('image/png');
      link.click();
    } finally {
      setExporting(null);
    }
  };

  const handleDownloadPdf = async () => {
    setExporting('pdf');
    try {
      const canvas = await renderBrandedPosterCanvas();
      const imgData = canvas.toDataURL('image/jpeg', 0.94);
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a5',
      });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      pdf.addImage(imgData, 'JPEG', 0, 0, pageW, pageH);
      pdf.save('geeshas-bite-qr-menu.pdf');
    } finally {
      setExporting(null);
    }
  };

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // Fallback
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-6">
      <div className="no-print">
        <h2 className="text-xl font-bold text-[#111113]">{t(lang, 'qrStudioTitle')}</h2>
        <p className="text-sm text-[#5C5C62] mt-1">{t(lang, 'qrStudioDesc')}</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Printable Branded QR Card Preview */}
        <div className="lg:col-span-5 bg-white border border-[#E6E6E8] rounded-xl overflow-hidden">
          <div className="h-2 bg-[#111113]" />
          <div className="p-6 sm:p-8 flex flex-col items-center text-center">
            <div className="mb-4">
              <BrandLogo lang={lang} variant="dual" heightClass="h-12 sm:h-14" />
            </div>
            <div className="text-base font-bold text-[#111113] mb-5">
              {t(lang, 'brandFull')}
            </div>

            <div className="p-4 bg-[#FAFAFA] border border-[#E6E6E8] rounded-xl mb-5">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="Geesha's Bite QR Menu Code"
                  className="w-56 h-56 sm:w-64 sm:h-64 object-contain"
                />
              ) : (
                <div className="w-56 h-56 sm:w-64 sm:h-64 bg-[#EEEEF0] animate-pulse rounded-lg" />
              )}
            </div>

            <div className="text-base font-bold text-[#111113]">
              {t(lang, 'qrScanHintAr')}
            </div>
            <div className="text-xs font-semibold text-[#5C5C62] font-display mt-1">
              {t(lang, 'qrScanHintEn')}
            </div>
          </div>
        </div>

        {/* Controls & Export Actions */}
        <div className="lg:col-span-7 space-y-5 no-print">
          {isPrivatePreview && (
            <div className="bg-white border border-[#111113] rounded-xl p-4 space-y-3">
              <div className="flex items-start gap-2.5 text-xs text-[#111113] leading-relaxed">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <p>
                  {lang === 'ar'
                    ? 'رابط المعاينة داخل بيئة التطوير (ais-dev) يطلب تسجيل دخول بحساب قوقل على الجوال. لكي يفتح للعملاء على الآيفون مباشرة بدون قوقل، استخدم الدومين الرسمي (www.geeshabite.com).'
                    : 'The private development preview URL (ais-dev) requires Google Sign-In on mobile devices. Use your official domain (www.geeshabite.com) so customers on iPhone/Android open the menu directly with zero login.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setLinkMode('public')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                    linkMode === 'public'
                      ? 'bg-[#111113] text-white border-[#111113]'
                      : 'bg-[#FAFAFA] text-[#5C5C62] border-[#E6E6E8] hover:text-[#111113]'
                  }`}
                >
                  {lang === 'ar' ? 'الرابط العام للعملاء (بدون قوقل)' : 'Public Customer URL (No Login)'}
                </button>
                <button
                  type="button"
                  onClick={() => setLinkMode('current')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                    linkMode === 'current'
                      ? 'bg-[#111113] text-white border-[#111113]'
                      : 'bg-[#FAFAFA] text-[#5C5C62] border-[#E6E6E8] hover:text-[#111113]'
                  }`}
                >
                  {lang === 'ar' ? 'رابط المعاينة الحالي' : 'Current Preview URL'}
                </button>
              </div>
            </div>
          )}

          {/* Official Permanent Links */}
          <div className="bg-white border border-[#E6E6E8] rounded-xl p-5 space-y-4">
            {[
              {
                key: 'menu',
                label: lang === 'ar' ? 'رابط المنيو العام للعملاء (QR)' : 'Public Customer Menu Link (QR)',
                url: qrUrl,
              },
              {
                key: 'admin',
                label: lang === 'ar' ? 'رابط لوحة الإدارة الخاص' : 'Private Admin Dashboard Link',
                url: adminUrl,
              },
            ].map((item) => (
              <div key={item.key} className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#5C5C62]">
                  {item.label}
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    readOnly
                    dir="ltr"
                    value={item.url}
                    className="flex-1 px-3.5 py-2.5 text-xs font-mono-num bg-[#FAFAFA] border border-[#E6E6E8] rounded-lg text-[#111113]"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopy(item.key, item.url)}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#111113] hover:bg-[#27272A] text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {copiedKey === item.key ? (
                      <Check className="w-4 h-4" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                    <span>{copiedKey === item.key ? t(lang, 'copied') : t(lang, 'copyLink')}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Download & Print Actions */}
          <div className="bg-white border border-[#E6E6E8] rounded-xl p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                disabled={!qrDataUrl || exporting !== null}
                onClick={handleDownloadPng}
                className="inline-flex items-center justify-center gap-2 px-4 py-3 bg-[#111113] hover:bg-[#27272A] disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>{exporting === 'png' ? '...' : t(lang, 'downloadPng')}</span>
              </button>

              <button
                type="button"
                disabled={!qrDataUrl || exporting !== null}
                onClick={handleDownloadPdf}
                className="inline-flex items-center justify-center gap-2 px-4 py-3 bg-[#111113] hover:bg-[#27272A] disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
              >
                <FileText className="w-4 h-4" />
                <span>{exporting === 'pdf' ? '...' : t(lang, 'downloadPdf')}</span>
              </button>

              <button
                type="button"
                onClick={handlePrint}
                className="inline-flex items-center justify-center gap-2 px-4 py-3 bg-white hover:bg-[#F3F3F5] text-[#111113] border border-[#D4D4D8] text-sm font-semibold rounded-lg transition-colors cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>{t(lang, 'printQrCard')}</span>
              </button>

              <button
                type="button"
                onClick={onOpenQrMenu}
                className="inline-flex items-center justify-center gap-2 px-4 py-3 bg-white hover:bg-[#F3F3F5] text-[#111113] border border-[#D4D4D8] text-sm font-semibold rounded-lg transition-colors cursor-pointer"
              >
                <ExternalLink className="w-4 h-4" />
                <span>{t(lang, 'openQrMenu')}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

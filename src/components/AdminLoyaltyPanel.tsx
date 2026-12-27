import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Check,
  CheckCircle2,
  Coffee,
  Gift,
  Pencil,
  Phone,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import type { Language } from '../types/menu';
import {
  fetchAdminLoyaltyOverview,
  updateAdminLoyaltyMemberName,
  type AdminLoyaltyOverview,
} from '../lib/loyaltyClient';

interface AdminLoyaltyPanelProps {
  lang: Language;
}

function formatDate(iso: string, lang: Language): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA' : 'en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  } catch {
    return '';
  }
}

export function AdminLoyaltyPanel({ lang }: AdminLoyaltyPanelProps) {
  const [overview, setOverview] = useState<AdminLoyaltyOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [editingPhone, setEditingPhone] = useState<string | null>(null);
  const [editNameValue, setEditNameValue] = useState('');
  const [savingPhone, setSavingPhone] = useState<string | null>(null);
  const [renameFeedback, setRenameFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const handleStartEditName = (phone: string, currentName: string) => {
    setEditingPhone(phone);
    setEditNameValue(currentName || '');
    setRenameFeedback(null);
  };

  const handleCancelEditName = () => {
    setEditingPhone(null);
    setEditNameValue('');
  };

  const handleSaveMemberName = async (phone: string) => {
    const clean = editNameValue.trim();
    if (!clean) {
      setRenameFeedback({
        type: 'error',
        text: lang === 'ar' ? 'يرجى إدخال اسم صحيح للعضو.' : 'Please enter a valid member name.',
      });
      return;
    }
    setSavingPhone(phone);
    setRenameFeedback(null);
    try {
      const updated = await updateAdminLoyaltyMemberName(phone, clean);
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              members: prev.members.map((m) => (m.phone === updated.phone ? updated : m)),
            }
          : prev
      );
      setEditingPhone(null);
      setEditNameValue('');
      setRenameFeedback({
        type: 'success',
        text: lang === 'ar' ? 'تم تحديث اسم العضو وحفظه.' : 'Member name updated and saved.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg !== 'SESSION_EXPIRED') {
        setRenameFeedback({
          type: 'error',
          text:
            lang === 'ar'
              ? 'تعذّر حفظ الاسم حالياً. حاول مرة أخرى.'
              : 'Could not save member name right now. Please try again.',
        });
      }
    } finally {
      setSavingPhone(null);
    }
  };

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAdminLoyaltyOverview();
      setOverview(data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg !== 'SESSION_EXPIRED') {
        setError(
          lang === 'ar'
            ? 'تعذّر تحميل بيانات نظام الولاء حالياً. اضغط «تحديث» للمحاولة مرة أخرى.'
            : 'Could not load loyalty data right now. Click Refresh to try again.'
        );
      }
    } finally {
      setLoading(false);
    }
  }, [lang]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const filteredMembers = useMemo(() => {
    if (!overview) return [];
    const q = search.trim().toLowerCase();
    if (!q) return overview.members;
    return overview.members.filter(
      (m) =>
        m.phone.toLowerCase().includes(q) ||
        (m.name || '').toLowerCase().includes(q)
    );
  }, [overview, search]);

  const stampsRequired = overview?.stampsRequired ?? 5;
  const configMode = overview?.config.mode ?? 'unconfigured';

  return (
    <div className="space-y-5">
      {/* Header & Tawked Status */}
      <div className="bg-white border border-[#E6E6E8] rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#111113] flex items-center gap-2">
              <Award className="w-5 h-5 shrink-0" />
              <span>
                {lang === 'ar'
                  ? 'ولاء قيشا سيجنتشر (توكيد)'
                  : "GEESHA'S SIGNATURE Loyalty Program (Tawked)"}
              </span>
            </h2>
            <p className="text-xs text-[#5C5C62] mt-0.5 leading-relaxed">
              {lang === 'ar'
                ? 'الأختام على قيشا سيجنتشر فقط: اشترِ 5 واحصل على السادس مجانًا تلقائيًا عند الطلب.'
                : "Stamps on GEESHA'S SIGNATURE only: Buy 5 delivered, get the 6th FREE automatically on checkout."}
            </p>
          </div>

          <button
            type="button"
            onClick={() => void loadOverview()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white text-[#111113] border border-[#E6E6E8] hover:border-[#111113] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{lang === 'ar' ? 'تحديث' : 'Refresh'}</span>
          </button>
        </div>

        {/* Tawked Integration Connection Card */}
        {overview && (
          <div
            className={`rounded-xl p-4 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              configMode === 'live'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                : configMode === 'test'
                ? 'bg-[#FAFAFA] border-[#111113] text-[#111113]'
                : 'bg-[#FAFAFA] border-2 border-[#111113] text-[#111113]'
            }`}
          >
            <div className="flex items-start gap-2.5 text-xs sm:text-sm leading-relaxed">
              {configMode === 'live' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              ) : configMode === 'test' ? (
                <ShieldCheck className="w-4 h-4 text-[#111113] shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-[#111113] shrink-0 mt-0.5" />
              )}
              <div>
                <div className="font-bold">
                  {configMode === 'live'
                    ? lang === 'ar'
                      ? 'توكيد مربوط — الوضع الفعلي (Live)'
                      : 'Tawked Connected — Live Mode'
                    : configMode === 'test'
                    ? lang === 'ar'
                      ? 'توكيد مربوط — وضع التجربة (Test)'
                      : 'Tawked Connected — Test Mode'
                    : lang === 'ar'
                    ? 'بانتظار ربط مفتاح توكيد (TAWKED_API_KEY)'
                    : 'Waiting for Tawked API Key (TAWKED_API_KEY)'}
                </div>
                <p className="text-xs opacity-85 mt-0.5">
                  {configMode === 'live'
                    ? lang === 'ar'
                      ? 'يستطيع جميع عملاء قيشا بايتز تسجيل الدخول برمز التحقق SMS وحفظ أختام قيشا سيجنتشر.'
                      : "All customers can sign in via SMS OTP and collect GEESHA'S SIGNATURE stamps."
                    : configMode === 'test'
                    ? lang === 'ar'
                      ? 'المفتاح الحالي تجريبي (tk_test_) ويصل لرقمك المسجّل في توكيد فقط. عند الجاهزية استبدله بمفتاح فعلي (tk_live_) في إعدادات Vercel.'
                      : 'Using a test key (tk_test_). Codes only reach your registered Tawked number. Switch to tk_live_ in Vercel when ready.'
                    : lang === 'ar'
                      ? 'أنشئ مفتاح API من لوحة توكيد (إعدادات التطبيق ← مفاتيح API) وأضفه في Vercel Environment Variables باسم TAWKED_API_KEY ثم أعد النشر (Redeploy).'
                      : 'Create an API key in Tawked (App Settings → API Keys), add it to Vercel Environment Variables as TAWKED_API_KEY, and redeploy.'}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* 4 KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-[#F0F0F2]">
          <div className="bg-[#FAFAFA] border border-[#E6E6E8] rounded-lg p-3">
            <div className="flex items-center justify-between text-[11px] text-[#71717A]">
              <span>{lang === 'ar' ? 'الأعضاء المسجّلون' : 'Registered Members'}</span>
              <Users className="w-3.5 h-3.5" />
            </div>
            <div className="font-mono-num text-2xl font-bold text-[#111113] mt-1">
              {overview?.totalMembers ?? 0}
            </div>
          </div>

          <div className="bg-[#FAFAFA] border border-[#E6E6E8] rounded-lg p-3">
            <div className="flex items-center justify-between text-[11px] text-[#71717A]">
              <span>{lang === 'ar' ? 'أختام قيشا سيجنتشر' : "GEESHA'S SIGNATURE Stamps"}</span>
              <Coffee className="w-3.5 h-3.5" />
            </div>
            <div className="font-mono-num text-2xl font-bold text-[#111113] mt-1">
              {overview?.totalStampsIssued ?? 0}
            </div>
          </div>

          <div className="bg-emerald-50/70 border border-emerald-200 rounded-lg p-3">
            <div className="flex items-center justify-between text-[11px] text-emerald-800">
              <span>{lang === 'ar' ? 'المجاني المستحق حالياً' : 'Free Rewards Available'}</span>
              <Gift className="w-3.5 h-3.5" />
            </div>
            <div className="font-mono-num text-2xl font-bold text-emerald-800 mt-1">
              {overview?.totalFreeCupsAvailable ?? 0}
            </div>
          </div>

          <div className="bg-[#111113] text-white rounded-lg p-3">
            <div className="flex items-center justify-between text-[11px] text-white/75">
              <span>{lang === 'ar' ? 'المجاني المستبدَل' : 'Free Rewards Redeemed'}</span>
              <Award className="w-3.5 h-3.5" />
            </div>
            <div className="font-mono-num text-2xl font-bold mt-1">
              {overview?.totalFreeCupsRedeemed ?? 0}
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div className="bg-[#111113] text-white rounded-xl p-4 flex items-center justify-between gap-3 text-xs sm:text-sm">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="px-3 py-1.5 bg-white text-[#111113] text-xs font-bold rounded-lg cursor-pointer whitespace-nowrap shrink-0"
          >
            {lang === 'ar' ? 'إعادة المحاولة' : 'Retry'}
          </button>
        </div>
      )}

      {/* Members Directory */}
      <div className="bg-white border border-[#E6E6E8] rounded-xl overflow-hidden">
        <div className="p-4 border-b border-[#F0F0F2] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#111113]">
              {lang === 'ar' ? 'قائمة أعضاء الولاء' : 'Loyalty Members'}
            </h3>
            <p className="text-xs text-[#71717A] mt-0.5">
              {lang === 'ar'
                ? 'تُضاف الأختام تلقائياً عند تحويل حالة الطلب إلى «تم التسليم».'
                : 'Stamps are credited automatically when an order is marked Completed.'}
            </p>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-[#71717A] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                lang === 'ar' ? 'ابحث برقم الجوال أو الاسم...' : 'Search by phone or name...'
              }
              className="w-full ps-9 pe-3 py-2 text-xs sm:text-sm bg-[#FAFAFA] focus:bg-white border border-[#E6E6E8] focus:border-[#111113] rounded-lg focus:outline-none"
            />
          </div>
        </div>

        {renameFeedback && (
          <div
            className={`px-4 py-2.5 text-xs font-semibold border-b flex items-center justify-between gap-2 ${
              renameFeedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-[#111113] border-[#111113] text-white'
            }`}
          >
            <span>{renameFeedback.text}</span>
            <button
              type="button"
              onClick={() => setRenameFeedback(null)}
              className="opacity-75 hover:opacity-100 cursor-pointer"
              aria-label={lang === 'ar' ? 'إغلاق' : 'Dismiss'}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {loading && !overview ? (
          <div className="p-10 text-center text-xs text-[#71717A]">
            {lang === 'ar' ? 'جاري تحميل بيانات الأعضاء...' : 'Loading members...'}
          </div>
        ) : filteredMembers.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Award className="w-10 h-10 text-[#D4D4D8] mx-auto" />
            <div className="text-sm font-bold text-[#111113]">
              {search.trim()
                ? lang === 'ar'
                  ? 'لا يوجد عضو مطابق للبحث'
                  : 'No matching member found'
                : lang === 'ar'
                ? 'لا يوجد أعضاء ولاء مسجلون بعد'
                : 'No loyalty members yet'}
            </div>
            <p className="text-xs text-[#71717A]">
              {lang === 'ar'
                ? 'عندما يسجّل أي عميل في نظام الولاء من صفحة المنيو، سيظهر هنا مع عدد أختام قيشا سيجنتشر.'
                : 'When customers sign into the loyalty program from the menu, they will appear here.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E6E6E8] bg-[#FAFAFA] text-xs text-[#5C5C62]">
                  <th className="py-3 px-4 text-start font-semibold">
                    {lang === 'ar' ? 'العميل والجوال' : 'Member & Phone'}
                  </th>
                  <th className="py-3 px-3 text-start font-semibold">
                    {lang === 'ar' ? 'أختام قيشا سيجنتشر' : "GEESHA'S SIGNATURE Stamps"}
                  </th>
                  <th className="py-3 px-3 text-start font-semibold">
                    {lang === 'ar' ? 'المجاني المتاح' : 'Free Available'}
                  </th>
                  <th className="py-3 px-3 text-start font-semibold">
                    {lang === 'ar' ? 'إجمالي الأختام' : 'Lifetime Stamps'}
                  </th>
                  <th className="py-3 px-4 text-end font-semibold">
                    {lang === 'ar' ? 'آخر تحديث' : 'Last Activity'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F0F2]">
                {filteredMembers.map((member) => (
                  <tr key={member.phone} className="hover:bg-[#FAFAFA]/70">
                    <td className="py-3.5 px-4">
                      {editingPhone === member.phone ? (
                        <div className="flex items-center gap-1.5 max-w-xs">
                          <input
                            type="text"
                            maxLength={60}
                            autoFocus
                            value={editNameValue}
                            onChange={(e) => setEditNameValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleSaveMemberName(member.phone);
                              } else if (e.key === 'Escape') {
                                handleCancelEditName();
                              }
                            }}
                            placeholder={lang === 'ar' ? 'اسم العميل' : 'Member name'}
                            className="min-w-0 flex-1 px-2.5 py-1 text-xs bg-white border border-[#111113] rounded-md focus:outline-none text-[#111113]"
                          />
                          <button
                            type="button"
                            disabled={savingPhone === member.phone}
                            onClick={() => void handleSaveMemberName(member.phone)}
                            aria-label={lang === 'ar' ? 'حفظ الاسم' : 'Save name'}
                            className="p-1.5 rounded-md bg-[#111113] hover:bg-[#27272A] disabled:opacity-50 text-white cursor-pointer shrink-0"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={savingPhone === member.phone}
                            onClick={handleCancelEditName}
                            aria-label={lang === 'ar' ? 'إلغاء' : 'Cancel'}
                            className="p-1.5 rounded-md bg-[#F4F4F5] hover:bg-[#E4E4E7] text-[#5C5C62] cursor-pointer shrink-0"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-[#111113]">
                            {member.name || (lang === 'ar' ? 'عميل قيشا' : 'Geesha Member')}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleStartEditName(member.phone, member.name || '')}
                            title={lang === 'ar' ? 'تعديل اسم العضو' : 'Edit member name'}
                            aria-label={lang === 'ar' ? 'تعديل اسم العضو' : 'Edit member name'}
                            className="p-1 rounded-md text-[#71717A] hover:text-[#111113] hover:bg-[#F4F4F5] transition-colors cursor-pointer shrink-0"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                      <a
                        href={`tel:${member.phone.replace(/[^0-9+]/g, '')}`}
                        dir="ltr"
                        className="inline-flex items-center gap-1 font-mono-num text-xs text-[#5C5C62] hover:text-[#111113] hover:underline mt-0.5"
                      >
                        <Phone className="w-3 h-3" />
                        <span>{member.phone}</span>
                      </a>
                    </td>
                    <td className="py-3.5 px-3">
                      <div className="flex items-center gap-1.5">
                        {Array.from({ length: stampsRequired }).map((_, idx) => {
                          const filled = idx < member.stamps;
                          return (
                            <span
                              key={idx}
                              className={`w-5 h-5 rounded-full border flex items-center justify-center text-[10px] font-bold ${
                                filled
                                  ? 'bg-[#111113] border-[#111113] text-white'
                                  : 'bg-white border-[#D4D4D8] text-[#A1A1AA]'
                              }`}
                            >
                              {idx + 1}
                            </span>
                          );
                        })}
                        <span className="font-mono-num text-xs font-bold text-[#111113] ms-1">
                          {member.stamps}/{stampsRequired}
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 px-3">
                      {member.freeCupsAvailable > 0 ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold font-mono-num">
                          <Gift className="w-3.5 h-3.5" />
                          <span>{member.freeCupsAvailable}</span>
                        </span>
                      ) : (
                        <span className="font-mono-num text-xs text-[#71717A]">0</span>
                      )}
                    </td>
                    <td className="py-3.5 px-3">
                      <div className="font-mono-num text-xs font-semibold text-[#111113]">
                        {member.totalSignatureCupsEarned}
                      </div>
                      {member.totalFreeCupsRedeemed > 0 && (
                        <div className="text-[11px] text-[#71717A]">
                          {lang === 'ar'
                            ? `استرد ${member.totalFreeCupsRedeemed} مجاني`
                            : `${member.totalFreeCupsRedeemed} redeemed`}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-end text-xs text-[#71717A] tabular-nums">
                      {formatDate(member.updatedAt, lang)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

'use client';

import { SearchableSelect } from '@/components/SearchableSelect';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { Mail, MessageCircle, Phone, Send } from 'lucide-react';
import { registeredCampaign } from '@/lib/analytics-payload';
import { readCampaignParams, trackContactForm } from '@/lib/ga4-events';
import {
  WARRANTEE_PHONE_DISPLAY,
  WARRANTEE_PHONE_TEL_URL,
  getWarranteeWhatsAppUrl,
} from '@/lib/contact-details';
import { ContactActionLink } from '@/components/ContactActionLink';
import { PageViewTracker } from '@/components/PageViewTracker';
import { Footer } from '@/components/Footer';
import { Navbar } from '@/components/Navbar';
import { getDictionary, normalizeLocale } from '@/lib/i18n';

export default function ContactPage() {
  const params = useParams() ?? {};
  const locale = normalizeLocale(String(params.locale || 'en'));
  const isRTL = locale === 'ar';
  const dictionary = getDictionary(locale);
  const copy = isRTL
    ? {
        sentTitle: 'تم استلام طلبك',
        sentBody: 'حفظنا طلبك. احتفظ برقم المرجع للمتابعة معنا.',
        home: 'العودة للرئيسية',
        error: 'تعذر إرسال النموذج الآن. يمكنك مراسلتنا مباشرة على hello@warrantee.io.',
        title: 'تواصل معنا',
        subtitle: 'لديك سؤال أو تحتاج مساعدة أو ترغب بمعرفة المزيد؟ يسعدنا التواصل معك.',
        email: 'البريد الإلكتروني',
        emailHint: 'للاستفسارات العامة والدعم',
        phone: 'الهاتف',
        phoneHint: 'للاستفسارات العامة والدعم',
        whatsapp: 'واتساب',
        whatsappHint: 'ابدأ محادثة مع توضيح أنها من Warrantee',
        whatsappAction: 'تواصل عبر واتساب',
        formTitle: 'أرسل لنا رسالة',
        name: 'الاسم الكامل *',
        namePlaceholder: 'اسمك',
        company: 'الشركة',
        companyPlaceholder: 'اسم الشركة (اختياري)',
        subject: 'الموضوع *',
        message: 'الرسالة *',
        messagePlaceholder: 'أخبرنا كيف يمكننا مساعدتك...',
        sending: 'جارٍ الإرسال...',
        submit: 'إرسال الرسالة',
        subjects: {
          general: 'استفسار عام',
          support: 'دعم فني',
          partnership: 'استفسار شراكة',
          enterprise: 'الشركات / طلب عرض توضيحي',
          api: 'العلامة البيضاء / API / CLI / MCP',
          press: 'الصحافة / الإعلام',
        },
      }
    : {
        sentTitle: 'Request received',
        sentBody: "Your request is saved. Keep this reference for follow-up.",
        home: 'Back to Home',
        error: 'We could not submit the form right now. You can still email hello@warrantee.io directly.',
        title: 'Contact Us',
        subtitle: "Have a question, need help, or want to learn more? We'd love to hear from you.",
        email: 'Email',
        emailHint: 'General inquiries and support',
        phone: 'Phone',
        phoneHint: 'General inquiries and support',
        whatsapp: 'WhatsApp',
        whatsappHint: 'Start a chat identified as coming from Warrantee',
        whatsappAction: 'Message on WhatsApp',
        formTitle: 'Send Us a Message',
        name: 'Full Name *',
        namePlaceholder: 'Your name',
        company: 'Company',
        companyPlaceholder: 'Company name (optional)',
        subject: 'Subject *',
        message: 'Message *',
        messagePlaceholder: 'Tell us how we can help...',
        sending: 'Sending...',
        submit: 'Send Message',
        subjects: {
          general: 'General Inquiry',
          support: 'Technical Support',
          partnership: 'Partnership Inquiry',
          enterprise: 'Enterprise / Demo Request',
          api: 'White Label / API / CLI / MCP',
          press: 'Press / Media',
        },
      };
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    company: '',
    subject: 'general',
    message: '',
  });
  const [directReview, setDirectReview] = useState(false);
  const [receipt, setReceipt] = useState('');
  const review = formData.subject === 'service-review';
  const reviewLabel = isRTL ? 'مراجعة إجراءات صيانة الضمان' : 'Warranty service review';
  const reviewMessage = isRTL
    ? 'أرغب في مراجعة إجراءات صيانة الضمان لمدة ١٥ دقيقة باستخدام مثال افتراضي.'
    : 'Please contact me for a 15-minute warranty service review using a fictional example.';
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const intent = new URLSearchParams(window.location.search).get('intent');
    if (intent === 'service-review') {
      setDirectReview(true);
      setFormData((current) => ({ ...current, subject: 'service-review' }));
    }
    if (intent === 'professional-access' || intent === 'professional') {
      setFormData((current) => ({
        ...current, subject: 'professional',
        message: current.message || (isRTL ? 'أرغب في مناقشة تفعيل الخطة الاحترافية لفريقي.' : 'I would like to discuss Professional access for my team.'),
      }));
    }
    if (intent === 'enterprise-demo' || intent === 'enterprise') {
      setFormData((current) => ({
        ...current,
        subject: 'enterprise',
        message: current.message || (isRTL
          ? 'أرغب في عرض توضيحي لمعرفة كيف يمكن استخدام Warrantee لإدارة الضمانات والمطالبات والتكاملات.'
          : 'I would like a demo to understand how Warrantee can support warranty management, claims, and integrations.'),
      }));
    }
    if (intent === 'api' || intent === 'integration') {
      setFormData((current) => ({
        ...current,
        subject: 'api',
        message: current.message || (isRTL
          ? 'أرغب في مناقشة تكامل API / CLI / MCP مع أنظمتنا.'
          : 'I would like to discuss API / CLI / MCP integration with our systems.'),
      }));
    }
  }, [isRTL]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    if (formData.name.trim().length < 2 || (review && !formData.company.trim()) || (!review && formData.message.trim().length < 10)) {
      setError(isRTL ? 'أكمل الحقول المطلوبة وتحقق من طول النص.' : 'Check the required fields and text lengths.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const response = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...formData,
          message: review ? [reviewMessage, formData.message.trim()].filter(Boolean).join('\n') : formData.message,
          campaign: registeredCampaign(readCampaignParams().utm_campaign),
          locale,
        }),
      });
      if (!response.ok) {
        throw new Error('Unable to submit form');
      }
      const saved = await response.json();
      const reference = saved?.ticket?.ticket_number;
      if (saved?.success !== true || typeof reference !== 'string' || !/^SUP-[A-Z0-9]{1,32}$/.test(reference)) {
        throw new Error('Missing confirmation');
      }
      setReceipt(reference);
    } catch {
      setError(copy.error);
      return;
    } finally {
      setSubmitting(false);
    }
    trackContactForm(formData.subject);
  }

  if (receipt) {
    return (
      <div dir={isRTL ? 'rtl' : 'ltr'} className="min-h-screen bg-[#fbfbfd] text-[#1d1d1f]">
        <Navbar locale={locale} dictionary={dictionary} />
        <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center px-4 py-20">
          <div className="text-center max-w-md">
            <div className="w-16 h-16 bg-[#0071e3]/10 rounded-full flex items-center justify-center mx-auto mb-6">
              <Send className="w-8 h-8 text-[#0071e3]" />
            </div>
            <h1 className="text-3xl font-bold text-[#1d1d1f] mb-4">{copy.sentTitle}</h1>
            <p className="text-[#6e6e73] mb-8">
              {copy.sentBody} <bdi className="font-mono font-semibold text-navy">{receipt}</bdi>
            </p>
            <a
              href={`/${locale}`}
              className="px-8 py-3 bg-[#0071e3] text-white font-semibold rounded-full hover:bg-[#0077ED] transition-all inline-block"
            >
              {copy.home}
            </a>
          </div>
        </div>
        <Footer locale={locale} dictionary={dictionary} />
      </div>
    );
  }

  return (
    <div dir={isRTL ? 'rtl' : 'ltr'} className="min-h-screen bg-[#fbfbfd] text-[#1d1d1f]">
      <Navbar locale={locale} dictionary={dictionary} />
      <PageViewTracker pageName="contact_page" pageType="marketing" locale={locale} />
      <section className="pt-12 pb-8 px-4 sm:px-6 lg:px-8 text-center bg-[#fbfbfd]">
        <div className="max-w-3xl mx-auto">
          <h1 className="text-3xl sm:text-5xl font-bold text-navy tracking-tight mb-4">{review ? reviewLabel : copy.title}</h1>
          <p className="text-xl text-navy/60">
            {review ? (isRTL ? 'نراجع مع فريقك مكالمة صيانة واحدة خلال ١٥ دقيقة. سنراسلك لتنسيق الموعد. لا تحتاج إلى حساب أو ملفات عملاء.' : 'Walk through one warranty call in 15 minutes. We’ll email you to arrange a time. No account or customer files needed.') : copy.subtitle}
          </p>
        </div>
      </section>

      {!review && (
      <section className="px-4 sm:px-6 lg:px-8 pb-8">
        <div className="max-w-6xl mx-auto grid lg:grid-cols-3 gap-6">
          <div className="bg-white rounded-2xl border-2 border-[#0071e3]/20 p-5 text-center hover:border-[#0071e3]/40 transition-colors">
            <Mail className="w-10 h-10 text-[#0071e3] mx-auto mb-4" />
            <h3 className="font-bold text-lg text-navy mb-2">{copy.email}</h3>
            <p className="text-navy/60 text-sm mb-3">{copy.emailHint}</p>
            <a href="mailto:hello@warrantee.io" className="break-words text-[#0071e3] font-semibold hover:underline">
              hello@warrantee.io
            </a>
          </div>
          <div className="bg-white rounded-2xl border-2 border-[#0071e3]/20 p-5 text-center hover:border-[#0071e3]/40 transition-colors">
            <Phone className="w-10 h-10 text-[#0071e3] mx-auto mb-4" />
            <h3 className="font-bold text-lg text-navy mb-2">{copy.phone}</h3>
            <p className="text-navy/60 text-sm mb-3">{copy.phoneHint}</p>
            <ContactActionLink
              href={WARRANTEE_PHONE_TEL_URL}
              channel="phone"
              locale={locale}
              location="contact_page"
              dir="ltr"
              className="break-words text-[#0071e3] font-semibold hover:underline"
            >
              {WARRANTEE_PHONE_DISPLAY}
            </ContactActionLink>
          </div>
          <div className="bg-white rounded-2xl border-2 border-navy/10 p-5 text-center hover:border-navy/20 transition-colors">
            <MessageCircle className="w-10 h-10 text-[#0071e3] mx-auto mb-4" />
            <h3 className="font-bold text-lg text-navy mb-2">{copy.whatsapp}</h3>
            <p className="text-navy/60 text-sm mb-3">{copy.whatsappHint}</p>
            <ContactActionLink
              href={getWarranteeWhatsAppUrl(locale)}
              channel="whatsapp"
              locale={locale}
              location="contact_page"
              target="_blank"
              rel="noopener noreferrer"
              className="break-words text-[#0071e3] font-semibold hover:underline"
            >
              {copy.whatsappAction}
            </ContactActionLink>
          </div>
        </div>
      </section>

      )}
      <section className="px-4 sm:px-6 lg:px-8 pb-20">
        <div className="max-w-2xl mx-auto">
          <h2 className={review ? "sr-only" : "text-2xl font-bold text-navy mb-6"}>{copy.formTitle}</h2>
          <form method="post" onSubmit={handleSubmit} className="bg-white rounded-2xl border border-navy/5 p-5 sm:p-8 space-y-5">
            {error ? (
              <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                {error}
              </div>
            ) : null}
            <div className="grid md:grid-cols-2 gap-5">
              <div>
                <label htmlFor="contact-name" className="block text-sm font-semibold text-navy mb-1.5">{copy.name}</label>
                <input
                  id="contact-name"
                  name="name" minLength={2} maxLength={120}
                  type="text"
                  autoComplete="name"
                  required
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full px-4 py-3 rounded-xl border border-navy/10 focus:outline-none focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 text-sm"
                  placeholder={copy.namePlaceholder}
                />
              </div>
              <div>
                <label htmlFor="contact-email" className="block text-sm font-semibold text-navy mb-1.5">{copy.email} *</label>
                <input
                  id="contact-email"
                  name="email" maxLength={254}
                  type="email"
                  autoComplete="email"
                  required
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  className="w-full px-4 py-3 rounded-xl border border-navy/10 focus:outline-none focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 text-sm"
                  placeholder="you@company.com"
                />
              </div>
            </div>
            <div className={directReview ? undefined : "grid md:grid-cols-2 gap-5"}>
              <div>
                <label htmlFor="contact-company" className="block text-sm font-semibold text-navy mb-1.5">{copy.company}{review ? ' *' : ''}</label>
                <input
                  id="contact-company"
                  name="company" required={review} maxLength={200}
                  type="text"
                  autoComplete="organization"
                  value={formData.company}
                  onChange={(e) => setFormData({ ...formData, company: e.target.value })}
                  className="w-full px-4 py-3 rounded-xl border border-navy/10 focus:outline-none focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 text-sm"
                  placeholder={review ? copy.company : copy.companyPlaceholder}
                />
              </div>
              {!directReview && <div>
                <label htmlFor="contact-subject" className="block text-sm font-semibold text-navy mb-1.5">{copy.subject}</label>
                <SearchableSelect
                  id="contact-subject"
                  name="subject"
                  value={formData.subject}
                  onChange={(e) => setFormData({ ...formData, subject: e.target.value })}
                  className="w-full px-4 py-3 rounded-xl border border-navy/10 focus:outline-none focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 text-sm"
                >
                  <option value="service-review">{reviewLabel}</option>
                  <option value="professional">{isRTL ? 'تفعيل الخطة الاحترافية' : 'Professional access'}</option>
                  <option value="general">{copy.subjects.general}</option>
                  <option value="support">{copy.subjects.support}</option>
                  <option value="partnership">{copy.subjects.partnership}</option>
                  <option value="enterprise">{copy.subjects.enterprise}</option>
                  <option value="api">{copy.subjects.api}</option>
                  <option value="press">{copy.subjects.press}</option>
                </SearchableSelect>
              </div>}
            </div>
            <div>
              <label htmlFor="contact-message" className="block text-sm font-semibold text-navy mb-1.5">{review ? (isRTL ? 'ما الذي يؤخّر الرد على العميل؟ (اختياري)' : 'What slows down a warranty call? (optional)') : copy.message}</label>
              <textarea
                id="contact-message"
                name="message"
                required={!review}
                minLength={review ? undefined : 10}
                maxLength={review ? 3800 : 4000}
                value={formData.message}
                onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                rows={review ? 2 : 5}
                className="w-full px-4 py-3 rounded-xl border border-navy/10 focus:outline-none focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 text-sm resize-vertical"
                placeholder={review ? (isRTL ? 'مثلًا، نحتاج إلى طلب فاتورة الشراء مرة أخرى.' : 'For example, we have to ask the customer for the invoice again.') : copy.messagePlaceholder}
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="px-8 py-3 bg-[#0071e3] text-white font-semibold rounded-full hover:bg-[#0077ED] transition-all inline-flex items-center gap-2"
            >
              {submitting ? copy.sending : review ? (isRTL ? 'اطلب المراجعة' : 'Request my review') : copy.submit}
              <Send className="w-4 h-4" />
            </button>
            {directReview && (
              <button type="button" className="block text-sm text-slate-600 underline" onClick={() => {
                setDirectReview(false);
                setFormData((current) => ({ ...current, subject: 'general' }));
                const url = new URL(window.location.href);
                url.searchParams.delete('intent');
                window.history.replaceState(null, '', url);
              }}>
                {isRTL ? 'لديّ استفسار آخر' : 'I have a different question'}
              </button>
            )}
            {review && <p className="text-sm text-slate-600">{isRTL ? 'للتواصل عبر البريد ' : 'Prefer email? '}<a href="mailto:hello@warrantee.io" className="break-words underline">hello@warrantee.io</a></p>}
          </form>
        </div>
      </section>
      <Footer locale={locale} dictionary={dictionary} />
    </div>
  );
}

import type { Metadata } from "next";
import { ArrowRight } from "lucide-react";
import { Footer } from "@/components/Footer";
import { Navbar } from "@/components/Navbar";
import { PageViewTracker } from "@/components/PageViewTracker";
import { TrackedLink } from "@/components/TrackedLink";
import { WarrantyProofPreview } from "@/components/marketing/WarrantyProofPreview";
import { getDictionary, normalizeLocale } from "@/lib/i18n";

interface DemoPassportPageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: DemoPassportPageProps): Promise<Metadata> {
  const ar = (await params).locale === "ar";
  return {
    title: ar ? "مثال على طلب صيانة وضمان المعدات | Warrantee" : "Equipment warranty lookup demo | Warrantee",
    description: ar ? "اختر معدّة وجرّب مراجعة سجل ضمان افتراضي من منظور موظف الصيانة والعميل." : "Choose a sample product and follow a warranty call from the service desk to the customer’s view.",
    robots: { index: false, follow: true },
  };
}

export default async function DemoProductPassportPage({ params }: DemoPassportPageProps) {
  const locale = normalizeLocale((await params).locale);
  const dictionary = getDictionary(locale);
  const ar = locale === "ar";
  return (
    <div dir={ar ? "rtl" : "ltr"} className="min-h-screen bg-[#f3f7fc] text-[#102843]">
      <Navbar locale={locale} dictionary={dictionary} />
      <PageViewTracker pageName="service_demo" pageType="marketing" locale={locale} />
      <main className="mx-auto grid max-w-[1220px] items-center gap-9 px-4 py-12 sm:px-8 lg:grid-cols-2 lg:gap-14 lg:py-24">
        <div className="min-w-0">
          <p className="brand-eyebrow">{ar ? "تجربة تفاعلية دون تسجيل" : "Interactive demo · No signup"}</p>
          <h1 className="mt-5 text-[38px] font-semibold leading-tight tracking-tight sm:text-[52px]">
            {ar ? "هل يشمل الضمان هذا الإصلاح؟" : "Is this repair covered?"}
          </h1>
          <p className="mt-5 text-lg leading-8 text-slate-600">
            {ar ? "افتح السجل التجريبي، ثم اختر «العميل» لمشاهدة ما يظهر له بعد إصدار الشهادة. سريان الضمان وحده لا يحسم تغطية العطل." : "Open the sample record, then switch to Customer to see what’s public after issuance. A valid date alone can’t tell you whether the repair is covered."}
          </p>
          <div className="mt-7 border-s-2 border-[#0071e3] ps-4 text-sm leading-6 text-slate-700">
            {ar ? "كيف يصل فريقك اليوم إلى محضر التركيب؟ في مراجعة مدتها ١٥ دقيقة نقارن الخطوات بمثال افتراضي دون مشاركة بيانات العملاء." : "How does your team find the installation report today? In a 15-minute review, compare your steps with this example. No customer documents needed."}
          </div>
          <div className="mt-7 flex flex-wrap items-center gap-4">
            <TrackedLink href={`/${locale}/contact?intent=service-review`} cta="service_review" locale={locale} location="service_demo" className="brand-action-primary text-center">
              {ar ? "اطلب مراجعة لفريقك" : "Request a team review"}<ArrowRight size={17} aria-hidden="true" className="shrink-0 rtl:rotate-180" />
            </TrackedLink>
            <TrackedLink href={`/${locale}/auth?tab=signup&account=business`} cta="demo_business" locale={locale} location="service_demo" className="text-sm font-semibold text-[#0062bc] underline underline-offset-4">
              {ar ? "أنشئ حساب أعمال مجانيًا" : "Start a free business account"}
            </TrackedLink>
          </div>
        </div>
        <WarrantyProofPreview locale={locale} detailed />
      </main>
      <Footer locale={locale} dictionary={dictionary} />
    </div>
  );
}

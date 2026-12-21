"use client";

import { useState } from "react";
import { FileCheck2, LockKeyhole, PhoneIncoming, ScanLine } from "lucide-react";
import { trackFunnelCtaClick } from "@/lib/ga4-events";
import type { Locale } from "@/lib/i18n";

// Each case is fictional. No external serial lookup or customer data.
export function WarrantyProofPreview({ locale, detailed = false }: { locale: Locale; detailed?: boolean }) {
  const ar = locale === "ar";
  const [view, setView] = useState<"call" | "desk" | "buyer">(detailed ? "call" : "desk");
  const examples = [
    { key: "pump", label: ar ? "مضخة" : "Pump", serial: "WP-4821",
      product: ar ? "مضخة مياه صناعية" : "Industrial water pump",
      caller: ar ? "اتصال من مسؤول المرافق" : "Facilities manager calling",
      question: ar ? "«مضخة المياه تسرّب. هل يشمل الضمان إصلاحها؟»" : "“Our water pump is leaking. Is the repair covered?”" },
    { key: "ac", label: ar ? "مكيّف" : "AC unit", serial: "AC-6038",
      product: ar ? "وحدة تكييف تجارية" : "Commercial air conditioner",
      caller: ar ? "اتصال من مدير فرع" : "Branch manager calling",
      question: ar ? "«المكيّف يعمل لكنّه لا يبرّد. هل ما زال الضاغط تحت الضمان؟»" : "“The unit runs but doesn’t cool. Is the compressor still under warranty?”" },
    { key: "generator", label: ar ? "مولّد" : "Generator", serial: "GN-9502",
      product: ar ? "مولّد كهرباء احتياطي" : "Standby generator",
      caller: ar ? "اتصال من مهندس الموقع" : "Site engineer calling",
      question: ar ? "«المولّد الاحتياطي لا يعمل. هل يشمل الضمان زيارة الفني؟»" : "“Our backup generator won’t start. Does the warranty cover a site visit?”" },
    { key: "espresso", label: ar ? "إسبريسو" : "Espresso", serial: "ES-4821",
      product: ar ? "ماكينة إسبريسو تجارية" : "Commercial espresso machine",
      caller: ar ? "اتصال من مقهى" : "Incoming call from a café",
      question: ar ? "«ماكينة الإسبريسو تسرّب الماء. هل لا تزال تحت الضمان؟»" : "“Our espresso machine is leaking. Is it still under warranty?”" },
  ];
  const [selected, setSelected] = useState(0);
  const sample = examples[selected];
  const reference = "WR-SAMPLE-" + sample.serial.slice(0, 2);
  const choose = (next: typeof view) => {
    setView(next);
    trackFunnelCtaClick("sample_" + next, "/" + locale + "/demo/product-passport", {
      locale, location: detailed ? "service_demo" : "home_hero",
    });
  };
  const tabs = [
    ["call", ar ? "المكالمة" : "Call"],
    ["desk", ar ? "فريق الصيانة" : "Service desk"],
    ["buyer", ar ? "العميل" : "Customer"],
  ] as const;
  const rows = view === "buyer" ? [
    [ar ? "مرجع الضمان" : "Warranty reference", reference],
    [ar ? "الرقم التسلسلي" : "Serial number", "•••• " + sample.serial.slice(-4)],
    [ar ? "نهاية الضمان" : "Warranty ends", ar ? "٣١ ديسمبر ٢٠٢٧" : "31 Dec 2027"],
  ] : [
    [ar ? "مرجع الفاتورة" : "Invoice reference", "INV-0158"],
    [ar ? "فترة الضمان" : "Warranty dates", ar ? "١ يناير ٢٠٢٦ – ٣١ ديسمبر ٢٠٢٧" : "1 Jan 2026 – 31 Dec 2027"],
    [ar ? "المرفقات" : "Attachments", ar ? "فاتورة ومحضر تركيب" : "Invoice and installation report"],
  ];
  return (
    <div className="min-w-0 rounded-[26px] bg-[#102843] p-3 text-white shadow-[0_24px_55px_-22px_#13345655] sm:p-5" data-testid="equipment-sample">
      <div className="flex flex-wrap items-center justify-between gap-2 px-2 pb-4 pt-1">
        <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#c7e5ff]"><ScanLine size={17} aria-hidden="true" />{ar ? "مثال توضيحي" : "Fictional example"}</span>
        <bdi className="font-mono text-xs text-white/80">{reference}</bdi>
      </div>
      {detailed && (
        <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label={ar ? "اختر مثالًا" : "Choose equipment"}>
          {examples.map((item, i) => (
            <button key={item.key} type="button" aria-pressed={i === selected}
              onClick={() => { setSelected(i); setView("call"); }}
              className="min-h-11 flex-auto rounded-xl border border-white/40 px-2 text-sm aria-pressed:bg-white aria-pressed:font-bold aria-pressed:text-[#102843]">
              {item.label}
            </button>
          ))}
        </div>
      )}
      <div className="grid grid-cols-[0.8fr_1.25fr_1fr] gap-1 rounded-xl bg-black/20 p-1 text-xs font-semibold sm:text-sm">
        {tabs.map(([key, title]) => (
          <button key={key} type="button" aria-pressed={view === key} onClick={() => choose(key)}
            className="min-h-11 rounded-lg px-1 text-white/85 transition hover:bg-white/10 aria-pressed:bg-white aria-pressed:text-[#102843]">
            {title}
          </button>
        ))}
      </div>
      <div aria-live="polite" className="mt-3 min-h-[308px] rounded-2xl bg-white p-4 text-[#102843] sm:p-6">
        {view === "call" ? (
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-[#0065c9]"><PhoneIncoming size={18} aria-hidden="true" />{sample.caller}</div>
            <p className="mt-5 text-[23px] font-semibold leading-snug">{sample.question}</p>
            <p className="mt-4 text-sm leading-6 text-slate-600">{ar ? "الرقم التسلسلي للمعدّة" : "Serial on the machine"} <bdi className="font-mono font-semibold text-[#102843]">{sample.serial}</bdi></p>
            <button className="brand-action-primary mt-5 w-full" type="button" onClick={() => choose("desk")}>{ar ? "افتح سجل المعدّة" : "Look up the sample record"}</button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-lg font-bold sm:text-xl">{sample.product}</p>
                <p className="mt-1 text-sm text-slate-600">{view === "desk" ? <bdi className="font-mono">{sample.serial}</bdi> : ar ? "عرض التحقق العام" : "Public verification view"}</p>
              </div>
              <span className="rounded-full bg-[#e1f6ec] px-3 py-1 text-xs font-bold text-[#12654a]">{ar ? "ساري المدة" : "Within term"}</span>
            </div>
            <dl className="my-4 divide-y divide-slate-100">
              {rows.map(([key, value]) => <div key={key} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2 text-sm">
                <dt className="text-slate-600">{key}</dt><dd className="font-semibold"><bdi>{value}</bdi></dd>
              </div>)}
            </dl>
            <div className="flex items-start gap-2 rounded-xl bg-[#eff6fd] p-3 text-[13px] leading-5 text-[#21496f]">
              {view === "desk" ? <FileCheck2 className="mt-0.5 shrink-0" size={16} aria-hidden="true" /> : <LockKeyhole className="mt-0.5 shrink-0" size={16} aria-hidden="true" />}
              <p>{view === "desk" ? ar ? "راجع محضر التركيب وشروط الضمان قبل تأكيد تغطية الإصلاح." : "Check the installation report and warranty terms before confirming coverage for the repair." : ar ? "تبقى الفاتورة ومحضر التركيب ضمن ملفات فريقك الخاصة." : "The invoice and installation report stay private. The service team decides whether the repair is covered."}</p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

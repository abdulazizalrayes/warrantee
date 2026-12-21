import { after, NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createClient } from "@supabase/supabase-js";
import { contactRateLimit, getClientIp, getRateLimitHeaders } from "@/lib/rate-limit";
import { validateContactInput } from "@/lib/validation";
import { upsertCrmContact } from "@/lib/crm";
import { sendEmail } from "@/lib/email";
import { isTrustedSameOriginRequest } from "@/lib/request-origin";
import { assessUntrustedContent, isInstructionAttack } from "@/lib/untrusted-content";
import { recordUntrustedContentEvent } from "@/lib/server/untrusted-content-events";
import { registeredCampaign } from "@/lib/analytics-payload";
import { classifyTrafficUserAgent } from "@/lib/traffic-classification";

function createSupabaseAdminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

function buildTicketNumber() {
  return `SUP-${crypto.randomUUID().replace(/-/g, "").slice(0, 16).toUpperCase()}`;
}

const salesKinds = new Set([
  "seller_application", "service-review", "professional", "professional-access",
  "enterprise", "enterprise-demo", "api", "integration", "partnership",
]);

// Only registered codes may enter funnel metadata. Support subjects can be free text.
function contactKind(kind: string | undefined, subject: string) {
  if (kind && kind !== "contact_form") {
    return salesKinds.has(kind) || ["support_request", "billing", "technical", "support"].includes(kind)
      ? kind : "contact_form";
  }
  if (subject === "seller_application") return "contact_form";
  return salesKinds.has(subject) || ["general", "support", "press"].includes(subject)
    ? subject : "contact_form";
}

function normalizeSupportCategory(kind: string) {
  if (kind === "billing") return "billing";
  return ["technical", "support_request", "support"].includes(kind) ? "technical" : "other";
}

function buildNotificationHtml(input: {
  name: string;
  email: string;
  company: string | null;
  subject: string;
  message: string;
  phone?: string | null;
  kind?: string;
}) {
  const escapeHtml = (value: string | null | undefined) =>
    (value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  return `
    <div style="font-family: Arial, sans-serif; max-width: 680px; margin: 0 auto; padding: 24px;">
      <h1 style="font-size: 22px; color: #0f172a; margin-bottom: 16px;">New Warrantee lead</h1>
      <p><strong>Type:</strong> ${escapeHtml(input.kind || "contact_form")}</p>
      <p><strong>Name:</strong> ${escapeHtml(input.name)}</p>
      <p><strong>Email:</strong> ${escapeHtml(input.email)}</p>
      <p><strong>Company:</strong> ${escapeHtml(input.company || "-")}</p>
      <p><strong>Phone:</strong> ${escapeHtml(input.phone || "-")}</p>
      <p><strong>Subject:</strong> ${escapeHtml(input.subject)}</p>
      <div style="margin-top: 20px;">
        <strong>Message</strong>
        <pre style="white-space: pre-wrap; font-family: Arial, sans-serif; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px;">${escapeHtml(input.message)}</pre>
      </div>
    </div>
  `;
}

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request);
    const rateLimitResult = await contactRateLimit(ip);
    if (!rateLimitResult.success) {
      return NextResponse.json(
        { error: "Too many requests" },
        { status: 429, headers: getRateLimitHeaders(rateLimitResult) }
      );
    }

    if (!isTrustedSameOriginRequest(request)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json();
    const validation = validateContactInput(body);
    if (!validation.valid || !validation.sanitized) {
      return NextResponse.json(
        { error: "Validation failed", details: validation.errors },
        { status: 400 }
      );
    }

    const input = validation.sanitized;
    const contentAssessment = assessUntrustedContent(
      [input.subject, input.message, input.name, input.company].filter(Boolean).join("\n"),
    );
    if (isInstructionAttack(contentAssessment) && contentAssessment.category !== "none") {
      await recordUntrustedContentEvent("contact_form", contentAssessment.category);
      return NextResponse.json({ error: "Unsafe external instructions are not accepted" }, { status: 400 });
    }

    const supabase = await createServerSupabaseClient();
    const { data: auth } = await supabase.auth.getUser();
    const supabaseAdmin = createSupabaseAdminClient();
    const kind = contactKind(input.kind, input.subject);
    const campaign = registeredCampaign(body.campaign);
    const attribution = {
      ...(campaign ? { utm_campaign: campaign } : {}),
      ...(body.locale === "ar" || body.locale === "en" ? { locale: body.locale as string } : {}),
    };
    const baseTicket = {
      ticket_number: buildTicketNumber(),
      user_id: auth.user?.id || null,
      subject: input.subject,
      description: input.message,
      category: normalizeSupportCategory(kind),
      priority: salesKinds.has(kind) ? "medium" : "low",
      status: "open",
    };
    const requester = {
      requester_email: input.email,
      requester_name: input.name,
      company: input.company,
      source: "contact_form",
    };
    let metadata: Record<string, string | null> = {
      ...attribution,
      phone: input.phone || null,
      original_kind: kind,
      crm_status: "pending",
      email_status: "pending",
      content_boundary: "untrusted_external_text",
      execution_policy: "display_only_no_actions",
    };
    let result = await supabaseAdmin
      .from("support_tickets")
      .insert({ ...baseTicket, ...requester, metadata })
      .select("id, ticket_number")
      .single();

    // Only a definite missing-column rejection permits the legacy shape. A timeout
    // or lost response may already have committed the first insert.
    if (!result.data && (result.error?.code === "PGRST204" || result.error?.code === "42703")) {
      metadata = { ...metadata, ...requester };
      result = await supabaseAdmin
        .from("support_tickets")
        .insert({ ...baseTicket, metadata })
        .select("id, ticket_number")
        .single();
    }

    const ticket = result.data;
    if (result.error || !ticket?.id) {
      console.warn("Contact ticket persistence unconfirmed");
      return NextResponse.json({ error: "Unable to confirm contact request" }, { status: 503 });
    }

    const event = {
      actor_id: baseTicket.user_id,
      entity_type: "funnel_event",
      entity_id: crypto.randomUUID(),
      action: kind === "seller_application" ? "seller_application_submit" : "contact_form_submit",
      metadata: {
        ...attribution,
        source: "contact_api",
        original_kind: kind,
        traffic_class: classifyTrafficUserAgent(request.headers.get("user-agent")),
      },
    };

    // The ticket is the receipt. Provider failure must never invite a duplicate submission.
    try {
      after(async () => {
        const [crm, email, funnel] = await Promise.allSettled([
          upsertCrmContact({
            email: input.email,
            firstname: input.name,
            phone: input.phone,
            company: input.company,
            lifecycleStage: kind === "seller_application" ? "lead" : undefined,
            source: kind,
          }),
          sendEmail({
            to: "hello@warrantee.io",
            subject: `[Warrantee] ${input.subject}`,
            html: buildNotificationHtml({ ...input, kind }),
          }),
          supabaseAdmin.from("activity_log").insert(event),
        ]);
        if (funnel.status === "rejected" || funnel.value.error) {
          console.warn("Contact funnel log failed");
        }
        const crmStatus = crm.status === "rejected" ? "failed"
          : !crm.value.enabled ? "disabled"
          : "contactId" in crm.value && crm.value.contactId ? "synced" : "unconfirmed";
        const emailStatus = email.status === "fulfilled" && email.value.success ? "accepted" : "unconfirmed";
        try {
          const { error } = await supabaseAdmin.from("support_tickets").update({
            metadata: { ...metadata, crm_status: crmStatus, email_status: emailStatus },
          }).eq("id", ticket.id);
          if (error) console.warn("Contact follow-up status unavailable");
        } catch {
          console.warn("Contact follow-up status unavailable");
        }
      });
    } catch {
      console.warn("Contact follow-up scheduling unavailable");
    }

    return NextResponse.json(
      { success: true, ticket: { ticket_number: ticket.ticket_number || baseTicket.ticket_number } },
      { status: 201 }
    );
  } catch {
    console.warn("Contact submission failed");
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// GA4 Conversion Event Tracking for Warrantee
// Usage: import { trackSignup, trackUpgrade, trackClaim } from "@/lib/ga4-events";

import { getBrowserTrafficClass } from "@/lib/traffic-classification";
import { readStoredCookieConsent } from "@/lib/cookie-consent";
import {
  isRegisteredCampaignParam,
  sanitizeAnalyticsPath,
  sanitizeAnalyticsPayload,
  sanitizeAnalyticsReferrer,
  serverFunnelEvents,
} from "@/lib/analytics-payload";

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
    dataLayer?: unknown[];
  }
}

function gtag(...args: unknown[]) {
  if (typeof window !== "undefined" && window.gtag) {
    window.gtag(...args);
  }
}

function pushDataLayer(event: string, payload: Record<string, unknown>) {
  if (typeof window !== "undefined" && Array.isArray(window.dataLayer)) {
    window.dataLayer.push({ event, ...payload });
  }
}

const gtmForwardedEvents = new Set(["whatsapp_click"]);

export const campaignParamKeys = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "ref",
] as const;

export function readCampaignParams() {
  if (typeof window === "undefined") return {};

  const params = new URLSearchParams(window.location.search);
  const entries: Array<[string, string]> = [];
  for (const key of campaignParamKeys) {
    const value = params.get(key);
    if (value && isRegisteredCampaignParam(key, value)) entries.push([key, value]);
  }
  return Object.fromEntries(entries);
}

export function appendCampaignParams(destination: string) {
  if (typeof window === "undefined") return destination;
  if (!destination || destination.startsWith("#")) return destination;

  let url: URL;
  try {
    url = new URL(destination, window.location.origin);
  } catch {
    return destination;
  }

  if (url.origin !== window.location.origin) return destination;

  const campaign = readCampaignParams();
  for (const [key, value] of Object.entries(campaign)) {
    if (!url.searchParams.has(key)) {
      url.searchParams.set(key, value);
    }
  }

  return `${url.pathname}${url.search}${url.hash}`;
}

function sendServerFunnelEvent(event: string, payload: Record<string, unknown>) {
  if (typeof window === "undefined" || !serverFunnelEvents.has(event)) return;

  const body = JSON.stringify({
    event_id: globalThis.crypto?.randomUUID?.(),
    event,
    path: sanitizeAnalyticsPath(window.location.pathname),
    referrer: sanitizeAnalyticsReferrer(document.referrer),
    metadata: payload,
  });

  try {
    // A queued beacon is not an acknowledgement; reuse this body/ID for a bounded retry.
    const send = async (retry: boolean): Promise<void> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const response = await fetch("/api/funnel/events", {
          method: "POST", headers: { "Content-Type": "application/json" }, body,
          keepalive: true, signal: controller.signal,
        });
        if (response.status >= 500 && retry) await send(false);
      } catch {
        if (retry) await send(false);
      } finally {
        clearTimeout(timer);
      }
    };
    void send(true);
  } catch {
    // Client analytics should never block the user journey.
  }
}

function emitEvent(event: string, payload: Record<string, unknown>) {
  const classifiedPayload = sanitizeAnalyticsPayload(event, {
    ...readCampaignParams(),
    ...payload,
  }, getBrowserTrafficClass());
  if (!classifiedPayload) return;
  const directPayload = {
    ...classifiedPayload,
    page_location: `https://warrantee.io${sanitizeAnalyticsPath(typeof window === "undefined" ? null : window.location.pathname) || "/[other]"}`,
    page_referrer: sanitizeAnalyticsReferrer(typeof document === "undefined" ? null : document.referrer) || "",
  };

  let analyticsAllowed = false;
  try {
    if (typeof window !== "undefined" && window.__warranteeConsentStorageFailed !== true) {
      const saved = window.localStorage.getItem("warrantee_cookie_consent");
      analyticsAllowed = readStoredCookieConsent(saved)?.analytics === true;
      if (analyticsAllowed && saved) window.localStorage.setItem("warrantee_cookie_consent", saved);
    }
  } catch {
    if (typeof window !== "undefined") {
      window.__warranteeConsentStorageFailed = true;
      window.dispatchEvent(new CustomEvent("warrantee_cookie_consent_updated"));
    }
    analyticsAllowed = false;
  }

  if (analyticsAllowed && process.env.NEXT_PUBLIC_GTM_ID) {
    pushDataLayer(event, classifiedPayload);
    if (event !== "page_view" && !gtmForwardedEvents.has(event)) {
      // GTM's Google tag does not configure gtag's default destination group.
      gtag("event", event, {
        ...directPayload,
        ...(process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID
          ? { send_to: process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID }
          : {}),
      });
    }
  } else if (analyticsAllowed && process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID && event !== "page_view") {
    // The bootstrap owns initial and sanitized SPA pageviews in both modes.
    gtag("event", event, directPayload);
  }

  // The contact API writes the first-party receipt after a durable save.
  // Its consented Google event is still dispatched above.
  if (event !== "contact_form_submit") sendServerFunnelEvent(event, classifiedPayload);
}

export function trackPageView(pageName: string, metadata: Record<string, unknown> = {}) {
  emitEvent("page_view", {
    page_name: pageName,
    ...metadata,
  });
}

export function trackAuthIntent(
  action: "login" | "signup" | "oauth_start" | "magic_link_start" | "password_start",
  method: "email" | "password" | "google" | "apple",
  metadata: Record<string, unknown> = {}
) {
  emitEvent("auth_intent", {
    action,
    method,
    event_category: "authentication",
    ...metadata,
  });
}

export function trackFunnelCtaClick(
  cta: string,
  destination: string,
  metadata: Record<string, unknown> = {}
) {
  emitEvent("funnel_cta_click", {
    cta,
    destination,
    event_category: "conversion_path",
    event_label: cta,
    ...metadata,
  });
}

export function trackWhatsappClick(
  location: string,
  metadata: Record<string, unknown> = {}
) {
  emitEvent("whatsapp_click", {
    event_category: "contact",
    event_label: "warrantee_whatsapp",
    location,
    ...metadata,
  });
}

export function trackSignupSubmit(metadata: Record<string, unknown> = {}) {
  emitEvent("signup_submit", {
    event_category: "authentication",
    event_label: "signup_form_submit",
    ...metadata,
  });
}

// Core conversion events
export function trackSignup(method: string = "email") {
  emitEvent("sign_up", {
    method,
    event_category: "engagement",
    event_label: "user_registration",
  });
}

export function trackOnboardingCompleted(metadata: Record<string, unknown> = {}) {
  emitEvent("onboarding_completed", {
    event_category: "activation",
    event_label: "first_run_onboarding_completed",
    ...metadata,
  });
}

type JourneyMetadata = {
  locale?: unknown;
  step?: number;
  outcome?: "success" | "failure" | "pending";
  reason?: "network" | "timeout" | "unauthorized" | "validation" | "unavailable" | "upload" | "unknown";
  account_type?: "consumer" | "business";
};

type WarrantyJourneyMetadata = JourneyMetadata & {
  step?: 1 | 2 | 3 | 4;
  field?: "productName" | "productNameAr" | "category" | "quantity" | "startDate" | "endDate" | "sellerEmail";
};

export function trackAuthJourney(
  stage: "started" | "confirmed" | "failed",
  metadata: JourneyMetadata & { method?: "email" | "password" | "google" | "apple" } = {},
) {
  emitEvent("auth_journey", { ...metadata, stage });
}

export function trackOnboardingJourney(
  stage: "opened" | "step_completed" | "save_failed",
  metadata: JourneyMetadata = {},
) {
  emitEvent("onboarding_journey", { ...metadata, stage });
}

export function trackWarrantyJourney(
  stage: "form_opened" | "step_completed" | "validation_failed" | "save_started" | "save_failed" | "attachment_failed" | "draft_resumed",
  metadata: WarrantyJourneyMetadata = {},
) {
  emitEvent("warranty_journey", { ...metadata, stage });
}

export function trackActivationStarted(metadata: Record<string, unknown> = {}) {
  emitEvent("activation_started", {
    event_category: "activation",
    event_label: "first_warranty_path_started",
    ...metadata,
  });
}

export function trackActivationMilestone(
  milestone: "template_selected" | "first_warranty_created" | "certificate_opened" | "passport_opened",
  metadata: Record<string, unknown> = {}
) {
  emitEvent("activation_milestone", {
    milestone,
    event_category: "activation",
    event_label: milestone,
    ...metadata,
  });
}

export function trackOnboardingTemplateSelected(template: string, metadata: Record<string, unknown> = {}) {
  emitEvent("onboarding_template_selected", {
    template,
    event_category: "activation",
    event_label: "industry_template_selected",
    ...metadata,
  });
}

export function trackUpgrade(plan: string, value: number = 1) {
  emitEvent("purchase", {
    currency: "SAR",
    value,
    items: [{ item_name: plan, item_category: "subscription", price: value }],
    event_category: "conversion",
    event_label: "plan_upgrade",
  });
}

export function trackClaim(warrantyId?: string) {
  emitEvent("claim_submitted", {
    event_category: "conversion",
    event_label: "warranty_claim",
    warranty_id: warrantyId,
  });
}

// Additional tracking events
export function trackWarrantyCreated(source: string = "manual") {
  emitEvent("warranty_created", {
    event_category: "engagement",
    event_label: "warranty_created",
    source,
  });
}

export function trackWarrantyScan(status: "started" | "rejected" | "completed" | "failed", metadata: Record<string, unknown> = {}) {
  emitEvent("warranty_scan", {
    status,
    event_category: "warranty",
    ...metadata,
  });
}

export function trackExtensionRequest(metadata: Record<string, unknown> = {}) {
  emitEvent("extension_request", {
    event_category: "conversion",
    event_label: "warranty_extension_request",
    ...metadata,
  });
}

export function trackExtensionWishlist(metadata: Record<string, unknown> = {}) {
  emitEvent("extension_wishlist", {
    event_category: "demand_signal",
    event_label: "extension_interest",
    ...metadata,
  });
}

export function trackDocumentView(metadata: Record<string, unknown> = {}) {
  emitEvent("document_view", {
    event_category: "evidence",
    event_label: "warranty_document_opened",
    ...metadata,
  });
}

export function trackContactForm(subject?: string) {
  emitEvent("contact_form_submit", {
    event_category: "engagement",
    event_label: "contact_form_submit",
    subject,
  });
}

export function trackPricingView(plan?: string) {
  emitEvent("view_item", {
    event_category: "engagement",
    event_label: "pricing_page_view",
    plan,
  });
}

export function trackFeatureView(feature?: string) {
  emitEvent("view_item", {
    event_category: "engagement",
    event_label: "feature_page_view",
    feature,
  });
}

export function trackSellerInvite() {
  emitEvent("seller_invite_sent", {
    event_category: "engagement",
    event_label: "seller_invite_sent",
  });
}

export function trackSellerApplication(metadata: Record<string, unknown> = {}) {
  emitEvent("seller_application_submit", {
    event_category: "conversion",
    event_label: "seller_application_submit",
    ...metadata,
  });
}

export function trackTeamInvite(metadata: Record<string, unknown> = {}) {
  emitEvent("team_invite", {
    event_category: "account",
    event_label: "team_member_invited",
    ...metadata,
  });
}

export function trackApprovalAction(action: "approve" | "reject" | "submit", metadata: Record<string, unknown> = {}) {
  emitEvent("approval_action", {
    action,
    event_category: "workflow",
    ...metadata,
  });
}

export function trackReportExport(metadata: Record<string, unknown> = {}) {
  emitEvent("report_export_requested", {
    event_category: "analytics",
    ...metadata,
  });
}

import { afterEach, describe, expect, it, vi } from "vitest";
import { runInNewContext } from "node:vm";
import { buildGaBootstrap, buildGtmBootstrap } from "../analytics-bootstrap.mjs";
import { appendCampaignParams } from "../ga4-events";

describe("campaign attribution helpers", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubWindow(search: string) {
    vi.stubGlobal("window", {
      location: {
        origin: "https://warrantee.io",
        search,
      },
    });
  }

  it("preserves current campaign params when routing to internal conversion paths", () => {
    stubWindow("?utm_source=manual_outreach&utm_medium=direct&utm_campaign=seller_pilot_july_2026&ref=founder");

    expect(appendCampaignParams("/en/auth?tab=signup")).toBe(
      "/en/auth?tab=signup&utm_source=manual_outreach&utm_medium=direct&utm_campaign=seller_pilot_july_2026&ref=founder"
    );
  });

  it("carries only registered campaign fields into a localized review", () => {
    stubWindow("?utm_source=personal&utm_campaign=service_desk_dec_2026&ref=123456&utm_term=private&utm_content=name&token=secret");
    expect(appendCampaignParams("/ar/contact?intent=service-review")).toBe(
      "/ar/contact?intent=service-review&utm_campaign=service_desk_dec_2026"
    );
  });

  it("does not overwrite explicit campaign params or modify external/hash destinations", () => {
    stubWindow("?utm_source=manual_outreach&utm_campaign=business_pilot_july_2026");

    expect(appendCampaignParams("/en/pricing?utm_source=partner")).toBe(
      "/en/pricing?utm_source=partner&utm_campaign=business_pilot_july_2026"
    );
    expect(appendCampaignParams("https://example.com/en/auth")).toBe("https://example.com/en/auth");
    expect(appendCampaignParams("#contact")).toBe("#contact");
  });
});

describe("browser analytics dispatch", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetModules();
    delete process.env.NEXT_PUBLIC_GTM_ID;
    delete process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
  });

  function stubAnalyticsGlobals() {
    const dataLayer: unknown[] = [];
    const gtag = vi.fn();
    const sendBeacon = vi.fn(() => true);
    const fetcher = vi.fn().mockResolvedValue({ status: 201 });
    vi.stubGlobal("fetch", fetcher);

    vi.stubGlobal("window", {
      location: {
        origin: "https://warrantee.io",
        pathname: "/en/auth",
        search: "",
      },
      dataLayer,
      gtag,
      dispatchEvent: vi.fn(),
      localStorage: { getItem: () => JSON.stringify({ analytics: true, marketing: false }), setItem: vi.fn() },
    });
    vi.stubGlobal("document", {
      referrer: "",
    });
    vi.stubGlobal("navigator", {
      sendBeacon,
    });

    return { dataLayer, gtag, sendBeacon, fetcher };
  }

  it.each(["reject", "unavailable"])("retries bounded first-party %s once with the same identifier", async failure => {
    process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = "G-TEST";
    const { sendBeacon, gtag } = stubAnalyticsGlobals();
    const fetcher = vi.fn();
    if (failure === "reject") fetcher.mockRejectedValueOnce(new Error("Synthetic network failure"));
    else fetcher.mockResolvedValueOnce({ status: 503 });
    fetcher.mockResolvedValueOnce({ status: 201 });
    vi.stubGlobal("fetch", fetcher);
    const { trackWarrantyJourney } = await import("../ga4-events");
    trackWarrantyJourney("save_started", { locale: "en", account_type: "consumer" });
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    const first = fetcher.mock.calls[0][1];
    const second = fetcher.mock.calls[1][1];
    expect(second.body).toBe(first.body);
    expect(JSON.parse(first.body).event_id).toMatch(/^[a-f0-9-]{36}$/);
    expect(first.signal).toBeInstanceOf(AbortSignal);
    expect(first.keepalive).toBe(true);
    expect(sendBeacon).not.toHaveBeenCalled();
    expect(gtag).toHaveBeenCalledOnce();
  });

  it.each([200, 201, 400, 401, 403, 409, 429])("does not retry an acknowledged or non-retryable response (%s)", async status => {
    const { fetcher, sendBeacon } = stubAnalyticsGlobals();
    fetcher.mockResolvedValue({ status });
    const { trackWarrantyJourney } = await import("../ga4-events");
    trackWarrantyJourney("save_failed", { reason: "validation" });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(fetcher).toHaveBeenCalledOnce();
    expect(sendBeacon).not.toHaveBeenCalled();
  });

  it.each(["network", "server"])("stops after two attempts when %s failures persist", async failure => {
    const { fetcher } = stubAnalyticsGlobals();
    if (failure === "network") fetcher.mockRejectedValue(new Error("Synthetic failure"));
    else fetcher.mockResolvedValue({ status: 503 });
    const { trackWarrantyJourney } = await import("../ga4-events");
    trackWarrantyJourney("save_started");
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[1][1].body).toBe(fetcher.mock.calls[0][1].body);
  });

  it("bounds timed-out delivery to two attempts with the same event ID", async () => {
    vi.useFakeTimers();
    const { fetcher } = stubAnalyticsGlobals();
    fetcher.mockImplementation((_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener("abort", () => reject(new Error("Synthetic abort")), { once: true });
    }));
    const { trackWarrantyJourney } = await import("../ga4-events");
    trackWarrantyJourney("save_started");
    await vi.advanceTimersByTimeAsync(10000);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[1][1].body).toBe(fetcher.mock.calls[0][1].body);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("latches failed grant persistence and requires explicit successful recovery", async () => {
    process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = "G-TEST";
    const { dataLayer, gtag } = stubAnalyticsGlobals();
    const saved = window.localStorage.getItem("warrantee_cookie_consent")!;
    vi.mocked(window.localStorage.setItem).mockImplementation(() => { throw new Error("Read-only storage"); });
    const { trackSignup } = await import("../ga4-events");
    trackSignup("email");
    expect(window.__warranteeConsentStorageFailed).toBe(true);
    expect(window.localStorage.getItem("warrantee_cookie_consent")).toBe(saved);
    expect(gtag).not.toHaveBeenCalled();
    expect(dataLayer).toHaveLength(0);
    vi.mocked(window.localStorage.setItem).mockImplementation(() => {});
    trackSignup("email");
    expect(gtag).not.toHaveBeenCalled();
    window.localStorage.setItem("warrantee_cookie_consent", saved);
    window.__warranteeConsentStorageFailed = false;
    trackSignup("email");
    expect(gtag).toHaveBeenCalledTimes(1);
  });

  it.each(["GA", "GTM"])("revokes an already-loaded %s bootstrap after custom-event storage failure", async (mode) => {
    process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = "G-ZQJ4LRG4GN";
    if (mode === "GTM") process.env.NEXT_PUBLIC_GTM_ID = "GTM-WFLBH83M";
    stubAnalyticsGlobals();
    const listeners: Record<string, () => void> = {};
    const commands: ArrayLike<unknown>[] = [];
    const scripts: unknown[] = [];
    const runtime = window as unknown as Record<string, unknown>;
    const doc = {
      title: "Synthetic QA", referrer: "", createElement: () => ({}),
      head: { appendChild: (script: unknown) => scripts.push(script) },
      getElementsByTagName: () => [{ parentNode: { insertBefore: (script: unknown) => scripts.push(script) } }],
    };
    Object.assign(runtime, {
      dataLayer: commands, gtag: undefined, document: doc, URL,
      addEventListener: (name: string, callback: () => void) => { listeners[name] = callback; },
      dispatchEvent: (event: Event) => { listeners[event.type]?.(); return true; },
      history: {
        pushState: (_state: unknown, _title: string, path: string) => { window.location.pathname = path; },
        replaceState: () => {},
      },
    });
    runtime.window = runtime;
    vi.stubGlobal("document", doc);
    runInNewContext(mode === "GA" ? buildGaBootstrap("G-ZQJ4LRG4GN") : buildGtmBootstrap("GTM-WFLBH83M", "G-ZQJ4LRG4GN"), runtime);
    expect(scripts).toHaveLength(1);
    expect(runtime["ga-disable-G-ZQJ4LRG4GN"]).toBe(false);
    vi.mocked(window.localStorage.setItem).mockImplementation(() => { throw new Error("Read-only storage"); });
    const { trackSignup } = await import("../ga4-events");
    trackSignup("email");
    expect(window.__warranteeConsentStorageFailed).toBe(true);
    window.history.pushState(null, "", "/en/pricing");
    expect(commands.filter(command => command[0] === "event")).toHaveLength(0);
    expect(runtime["ga-disable-G-ZQJ4LRG4GN"]).toBe(true);
    expect(scripts).toHaveLength(1);
  });

  it("queues GTM context and the GA4 event when GTM is configured", async () => {
    process.env.NEXT_PUBLIC_GTM_ID = "GTM-TEST";
    process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = "G-TEST";
    const { dataLayer, gtag } = stubAnalyticsGlobals();
    const { trackSignup } = await import("../ga4-events");

    trackSignup("email");

    expect(gtag).toHaveBeenCalledWith(
      "event",
      "sign_up",
      expect.objectContaining({
        method: "email",
        traffic_class: "human",
        send_to: "G-TEST",
      })
    );
    expect(dataLayer).toContainEqual(
      expect.objectContaining({
        event: "sign_up",
        method: "email",
        traffic_class: "human",
      })
    );
    expect(dataLayer).toHaveLength(1);
  });

  it("routes one QA pricing CTA to the configured property without adding private data", async () => {
    process.env.NEXT_PUBLIC_GTM_ID = "GTM-WFLBH83M";
    process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = "G-ZQJ4LRG4GN";
    const { dataLayer, gtag, sendBeacon, fetcher } = stubAnalyticsGlobals();
    vi.stubGlobal("navigator", { webdriver: true, sendBeacon });
    const { trackFunnelCtaClick } = await import("../ga4-events");

    trackFunnelCtaClick("pricing_personal", "/en/auth?tab=signup", { locale: "en" });

    expect(gtag).toHaveBeenCalledExactlyOnceWith("event", "funnel_cta_click", {
      cta: "pricing_personal",
      destination: "/en/auth",
      event_category: "conversion_path",
      event_label: "pricing_personal",
      locale: "en",
      traffic_class: "qa",
      page_location: "https://warrantee.io/en/auth",
      page_referrer: "",
      send_to: "G-ZQJ4LRG4GN",
    });
    expect(dataLayer).toHaveLength(1);
    expect(dataLayer[0]).not.toHaveProperty("send_to");
    expect(sendBeacon).not.toHaveBeenCalled();
    expect(fetcher).toHaveBeenCalledOnce();
    const body = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(body.metadata.traffic_class).toBe("qa");
    expect(body.metadata).not.toHaveProperty("send_to");
    expect(body.metadata).not.toHaveProperty("page_location");
    expect(body.metadata).not.toHaveProperty("page_referrer");
  });

  it("does not invent a destination when only GTM is configured", async () => {
    process.env.NEXT_PUBLIC_GTM_ID = "GTM-TEST";
    const { gtag } = stubAnalyticsGlobals();
    const { trackSignup } = await import("../ga4-events");
    trackSignup();
    expect(gtag.mock.calls[0][2]).not.toHaveProperty("send_to");
  });

  it("falls back to direct GA events when GTM is not configured", async () => {
    process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = "G-TEST";
    const { dataLayer, gtag } = stubAnalyticsGlobals();
    const { trackSignup } = await import("../ga4-events");

    trackSignup("email");

    expect(gtag).toHaveBeenCalledWith(
      "event",
      "sign_up",
      expect.objectContaining({
        method: "email",
      })
    );
    expect(dataLayer).toEqual([]);
    expect(gtag).toHaveBeenCalledOnce();
    expect(gtag.mock.calls[0][2]).not.toHaveProperty("send_to");
  });

  it("does not duplicate GTM's automatic GA4 page view", async () => {
    process.env.NEXT_PUBLIC_GTM_ID = "GTM-TEST";
    process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = "G-TEST";
    const { dataLayer, gtag } = stubAnalyticsGlobals();
    const { trackPageView } = await import("../ga4-events");

    trackPageView("home", { locale: "en" });

    expect(gtag).not.toHaveBeenCalled();
    expect(dataLayer).toContainEqual(
      expect.objectContaining({
        event: "page_view",
        page_name: "home",
        traffic_class: "human",
      })
    );
  });

  it("does not duplicate bootstrap pageviews in direct GA mode", async () => {
    delete process.env.NEXT_PUBLIC_GTM_ID;
    process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = "G-TEST";
    const { gtag, fetcher } = stubAnalyticsGlobals();
    const { trackPageView } = await import("../ga4-events");
    trackPageView("home", { locale: "en" });
    expect(gtag).not.toHaveBeenCalled();
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("emits a dedicated privacy-safe WhatsApp click event", async () => {
    process.env.NEXT_PUBLIC_GTM_ID = "GTM-TEST";
    const { dataLayer, gtag, fetcher } = stubAnalyticsGlobals();
    const { trackWhatsappClick } = await import("../ga4-events");

    trackWhatsappClick("footer", { locale: "en" });

    expect(gtag).not.toHaveBeenCalled();
    expect(dataLayer).toContainEqual(
      expect.objectContaining({
        event: "whatsapp_click",
        event_category: "contact",
        event_label: "warrantee_whatsapp",
        location: "footer",
        locale: "en",
        traffic_class: "human",
      })
    );
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it.each([true, false])("uses authoritative private-path and referrer normalization for direct events (GTM=%s)", async (withGtm) => {
    if (withGtm) process.env.NEXT_PUBLIC_GTM_ID = "GTM-TEST";
    process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = "G-TEST";
    const { dataLayer, gtag, sendBeacon, fetcher } = stubAnalyticsGlobals();
    window.location.pathname = "/en/approval/private-warranty-id";
    window.location.search = "?email=private@example.test&token=private-token";
    vi.stubGlobal("document", { referrer: "https://referrer.test/private-person?token=private-token#private" });
    vi.stubGlobal("navigator", { webdriver: true, sendBeacon });
    const { trackPageView, trackFunnelCtaClick } = await import("../ga4-events");
    trackFunnelCtaClick("pricing_plan_cta", "/en/auth?email=private@example.test#private", {
      traffic_class: "human", send_to: "G-PRIVATE", page_location: "https://private.example", page_referrer: "https://private.example",
      warranty_id: "private-id", reason: "private reason", email: "private@example.test", nested: { name: "private" },
      utm_source: "manual_outreach", utm_campaign: "private_person_123", utm_content: "private",
    });
    expect(gtag).toHaveBeenCalledOnce();
    const params = gtag.mock.calls[0][2];
    expect(params).toMatchObject({ destination: "/en/auth", traffic_class: "qa", page_location: "https://warrantee.io/en/approval/[id]", page_referrer: "https://referrer.test", utm_source: "manual_outreach" });
    expect(params.send_to).toBe(withGtm ? "G-TEST" : undefined);
    expect(JSON.stringify(params)).not.toContain("private");
    if (withGtm) {
      expect(dataLayer).toHaveLength(1);
      expect(dataLayer[0]).not.toHaveProperty("page_location");
      expect(dataLayer[0]).not.toHaveProperty("page_referrer");
      expect(JSON.stringify(dataLayer)).not.toContain("private");
    }
    const body = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(body).toMatchObject({ path: "/en/approval/[id]", referrer: "https://referrer.test" });
    expect(body.metadata).not.toHaveProperty("page_location");
    expect(body.metadata).not.toHaveProperty("page_referrer");
    expect(JSON.stringify(body)).not.toContain("private");
    if (withGtm) {
      trackPageView("home");
      expect(gtag).toHaveBeenCalledOnce();
    }
  });

  it("drops positional IDs, domains and OCR errors from every custom browser sink", async () => {
    process.env.NEXT_PUBLIC_GTM_ID = "GTM-TEST";
    process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = "G-TEST";
    const { dataLayer, gtag, fetcher } = stubAnalyticsGlobals();
    const { trackClaim, trackDocumentView, trackTeamInvite, trackWarrantyScan, trackContactForm } = await import("../ga4-events");
    trackClaim("private-warranty-id");
    trackDocumentView({ document_id: "private-doc", warranty_id: "private-warranty", file_type: "application/pdf" });
    trackTeamInvite({ role: "viewer", allowed_domain: "private.example" });
    trackWarrantyScan("failed", { reason: "private OCR text and path" });
    trackContactForm("private subject");
    expect(gtag).toHaveBeenCalledTimes(5);
    expect(dataLayer).toHaveLength(5);
    expect(JSON.stringify(dataLayer)).not.toContain("private");
    expect(JSON.stringify(gtag.mock.calls)).not.toContain("private");
    expect(fetcher).toHaveBeenCalledOnce();
    expect(JSON.parse(fetcher.mock.calls[0][1].body).event).toBe("warranty_scan");
    expect(gtag).toHaveBeenCalledWith("event", "contact_form_submit", expect.any(Object));
    expect(JSON.stringify(fetcher.mock.calls)).not.toContain("private");
  });

  it.each([true, false])("delivers every sanitized scan outcome first-party with analytics consent=%s", async consent => {
    process.env.NEXT_PUBLIC_GTM_ID = "GTM-TEST";
    process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = "G-TEST";
    const { dataLayer, gtag, fetcher, sendBeacon } = stubAnalyticsGlobals();
    window.localStorage.getItem = () => JSON.stringify({ analytics: consent });
    const { trackWarrantyScan, trackWarrantyJourney } = await import("../ga4-events");
    for (const status of ["started", "rejected", "failed", "completed"] as const) {
      trackWarrantyScan(status, {
        locale: "en", reason: "validation", account_type: "consumer", file_type: "image/png",
        file: { name: "private.png" }, error: "private error", extracted_text: "private OCR text",
      });
    }
    trackWarrantyJourney("validation_failed", {
      locale: "en", step: 1, outcome: "failure", reason: "validation", field: "productName", account_type: "consumer",
    });
    expect(sendBeacon).not.toHaveBeenCalled();
    expect(fetcher).toHaveBeenCalledTimes(5);
    const events = fetcher.mock.calls.map(([, request]) => JSON.parse(request.body));
    expect(events.slice(0, 4).map(event => event.metadata.status)).toEqual(["started", "rejected", "failed", "completed"]);
    expect(events[4]).toMatchObject({ event: "warranty_journey", metadata: { stage: "validation_failed", field: "productName", step: 1 } });
    expect(new Set(events.map(event => event.event_id)).size).toBe(5);
    expect(JSON.stringify(events)).not.toContain("private");
    expect(JSON.stringify(dataLayer)).not.toContain("private");
    expect(JSON.stringify(gtag.mock.calls)).not.toContain("private");
    expect(dataLayer).toHaveLength(consent ? 5 : 0);
    expect(gtag).toHaveBeenCalledTimes(consent ? 5 : 0);
  });

  it("keeps the sanitized envelope in acknowledged fetch delivery", async () => {
    process.env.NEXT_PUBLIC_GTM_ID = "GTM-TEST";
    const { sendBeacon } = stubAnalyticsGlobals();
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    window.location.pathname = "/en/warranties/private-id/claim";
    vi.stubGlobal("document", { referrer: "https://referrer.test/private?token=private" });
    const { trackAuthIntent } = await import("../ga4-events");
    trackAuthIntent("magic_link_start", "email", { email: "private@example.test", account_type: "consumer" });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(sendBeacon).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls[0][0]).toBe("/api/funnel/events");
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toMatchObject({ path: "/en/warranties/[id]/claim", referrer: "https://referrer.test", metadata: { action: "magic_link_start", method: "email", account_type: "consumer" } });
    expect(JSON.stringify(body)).not.toContain("private");
    expect(body.metadata).not.toHaveProperty("page_location");
    expect(body.metadata).not.toHaveProperty("send_to");
  });

  it.each([null, "invalid", JSON.stringify({ analytics: false, marketing: true }), JSON.stringify({ analytics: "false" })])(
    "does not queue Google events without explicit analytics consent (%s)", async (consent) => {
      process.env.NEXT_PUBLIC_GTM_ID = "GTM-TEST";
      process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = "G-TEST";
      const { dataLayer, gtag, fetcher } = stubAnalyticsGlobals();
      window.localStorage.getItem = () => consent as string;
      const { trackFunnelCtaClick } = await import("../ga4-events");
      trackFunnelCtaClick("pricing_plan_cta", "/en/auth");
      expect(gtag).not.toHaveBeenCalled();
      expect(dataLayer).toEqual([]);
      expect(fetcher).toHaveBeenCalledOnce();
    },
  );
});

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const projectRoot = process.cwd();

function readProjectFile(relativePath: string) {
  return fs.readFileSync(path.join(projectRoot, relativePath), "utf8");
}

describe("operational hardening", () => {
  it("keeps individual funnel rows out of the generic admin activity feed", () => {
    expect(readProjectFile("src/app/[locale]/admin/page.tsx")).toContain(".from('activity_log').select('*').neq('entity_type', 'funnel_event')");
  });
  it("keeps ordinary CI off production QA while retaining the existing scheduled identity lock", () => {
    const ci = readProjectFile(".github/workflows/ci.yml");
    const productionSecurity = readProjectFile(".github/workflows/production-security.yml");

    expect(productionSecurity).toContain("group: warrantee-production-qa-identity");
    expect(productionSecurity).toContain("cancel-in-progress: false");
    expect(ci).not.toContain("secrets.SUPABASE_SERVICE_ROLE_KEY");
    expect(ci).not.toContain("qa:user:ensure");
    expect(ci).toContain("run-isolated-signup-journey.mjs --run");
  });

  it("keeps dashboard, seller, billing, and email ingestion off broken summary RPCs", () => {
    const checkedFiles = [
      "src/app/[locale]/dashboard/page.tsx",
      "src/app/[locale]/billing/page.tsx",
      "src/app/[locale]/seller/page.tsx",
      "src/app/api/ingest/email/route.ts",
    ];

    for (const file of checkedFiles) {
      const source = readProjectFile(file);
      expect(source).not.toContain("get_user_dashboard_stats");
      expect(source).not.toContain("get_user_subscription");
      expect(source).not.toContain("get_seller_dashboard_stats");
      expect(source).not.toContain("check_rate_limit");
    }
  });

  it("enforces CSP and keeps the readiness gate aligned with production headers", () => {
    const nextConfig = readProjectFile("next.config.ts");
    const readiness = readProjectFile("scripts/operational-readiness-check.mjs");
    const proxy = readProjectFile("src/proxy.ts");

    expect(nextConfig).toContain('key: "Content-Security-Policy"');
    expect(nextConfig).not.toContain("Content-Security-Policy-Report-Only");
    expect(readProjectFile("src/lib/csp-policy.mjs")).toContain("https://static.cloudflareinsights.com");
    expect(readiness).toContain('"content-security-policy"');
    expect(readiness).toContain('csp: "enforced"');
    expect(proxy).toContain("hasSupabaseClientConfig");
    expect(proxy).toContain("function buildNoIndexAuthRedirect");
    expect(proxy).toContain("return buildNoIndexAuthRedirect(request, locale);");
  });

  it("ships the complete Tesseract worker dependency chain in serverless OCR routes", () => {
    const nextConfig = readProjectFile("next.config.ts");

    expect(nextConfig.match(/\.\/node_modules\/tesseract\.js\/src\/worker-script\/node\/index\.js/g)).toHaveLength(2);
    expect(nextConfig.match(/\.\/node_modules\/node-fetch\/\*\*\/\*/g)).toHaveLength(2);
    expect(nextConfig.match(/\.\/node_modules\/whatwg-url\/\*\*\/\*/g)).toHaveLength(2);
    expect(nextConfig.match(/\.\/node_modules\/tr46\/\*\*\/\*/g)).toHaveLength(2);
    expect(nextConfig.match(/\.\/node_modules\/webidl-conversions\/\*\*\/\*/g)).toHaveLength(2);
  });

  it("keeps optional Google Vision credentials out of observable request URLs", () => {
    const ocrRoute = readProjectFile("src/app/api/ocr/route.ts");

    expect(ocrRoute).toContain('"x-goog-api-key": apiKey');
    expect(ocrRoute).toContain('fetch("https://vision.googleapis.com/v1/images:annotate"');
    expect(ocrRoute).not.toContain("images:annotate?key=");
  });

  it("automates Sentry inventory with a separate read-only secret and safe CI output", () => {
    const inventory = readProjectFile("scripts/sentry-issue-readiness.mjs");
    const productionSecurity = readProjectFile(".github/workflows/production-security.yml");

    expect(inventory).toContain('process.argv.includes("--summary-only")');
    expect(inventory).toContain('process.argv.includes("--fail-on-unresolved")');
    expect(inventory).toContain("SENTRY_ISSUES_READ_TOKEN || env.SENTRY_AUTH_TOKEN");
    expect(productionSecurity).toContain("SENTRY_ISSUES_READ_TOKEN: ${{ secrets.SENTRY_ISSUES_READ_TOKEN }}");
    expect(productionSecurity).toContain("--summary-only --fail-on-unresolved");
  });

  it("keeps dashboard browser counts aligned with production schema", () => {
    const dashboard = readProjectFile("src/app/[locale]/dashboard/page.tsx");

    expect(dashboard).toContain('.eq("is_read", false)');
    expect(dashboard).not.toContain('.eq("read", false)');
    expect(dashboard).toContain('.in("warranty_id", visibleWarrantyIds)');
    expect(dashboard).not.toMatch(/from\("warranty_claims"\)[\s\S]{0,300}\.eq\("user_id", user\.id\)/);
  });

  it("defines subscription state with RLS and webhook-only writes", () => {
    const migration = readProjectFile(
      "supabase/migrations/20260605175727_subscription_billing_state.sql"
    ).toLowerCase();
    const webhook = readProjectFile("src/app/api/stripe/webhook/route.ts");

    expect(migration).toContain("create table if not exists public.subscriptions");
    expect(migration).toContain("alter table public.subscriptions enable row level security");
    expect(migration).toContain("revoke all on table public.subscriptions from anon");
    expect(migration).toContain("grant select on table public.subscriptions to authenticated");
    expect(migration).toContain("grant select, insert, update, delete on table public.subscriptions to service_role");
    expect(migration).toContain("user_id = auth.uid()");
    expect(webhook).toContain('case "customer.subscription.updated"');
    expect(webhook).toContain('from("subscriptions")');
  });

  it("keeps Professional billing aligned with the SAR launch price and no hidden trial", () => {
    const stripePlans = readProjectFile("src/lib/stripe.ts");
    const checkoutRoute = readProjectFile("src/app/api/stripe/checkout/route.ts");
    const adminPage = readProjectFile("src/app/[locale]/admin/page.tsx");

    expect(stripePlans).toContain("price: PROFESSIONAL_PRICE_SAR");
    expect(stripePlans).toContain('currency: "SAR"');
    expect(stripePlans).toContain("Full warranty history");
    expect(stripePlans).not.toContain("30-day history");
    expect(stripePlans).not.toContain("12-month history");
    expect(stripePlans).not.toContain("8% commission on extensions");
    expect(checkoutRoute).not.toContain("trial_period_days");
    expect(adminPage).toContain("estimatedSubscriptionMrr");
    expect(adminPage).toContain("return sum + PROFESSIONAL_PRICE_SAR");
    expect(adminPage).not.toContain("length * 1");
  });

  it("enforces account-aware warranty quotas at the database boundary", () => {
    const migration = readProjectFile(
      "supabase/migrations/20260830143000_account_aware_plans_and_warranty_quotas.sql"
    );
    const oauthCallback = readProjectFile("src/app/auth/callback/route.ts");

    expect(migration).toContain("when new.account_type = 'business'::public.account_type then 100");
    expect(migration).toContain("when 'pro' then");
    expect(migration).toContain("plan_warranty_limit := 1000");
    expect(migration).toContain("perform pg_advisory_xact_lock");
    expect(migration).toContain("message = 'warranty_limit_reached'");
    expect(migration).toContain("before insert on public.warranties");
    expect(oauthCallback).toContain("resumeOAuthSignupSetup");
    expect(readProjectFile("src/lib/server/oauth-signup-setup.ts")).toContain('"resume_oauth_signup_setup"');
  });

  it("keeps the Supabase-backed health route on Node runtime without uptime leakage", () => {
    const healthRoute = readProjectFile("src/app/api/health/route.ts");

    expect(healthRoute).toContain('export const runtime = "nodejs"');
    expect(healthRoute).toContain("checkCrmReadiness");
    expect(healthRoute).toContain("checks.checks.crm");
    expect(healthRoute).not.toContain("process.uptime");
  });

  it("verifies production CRM readiness when the local shell has no Twenty key", () => {
    const readiness = readProjectFile("scripts/operational-readiness-check.mjs");

    expect(readiness).toContain('`${baseUrl}/api/health`');
    expect(readiness).toContain('crmStatus !== "ok"');
    expect(readiness).toContain('mode: "production-health"');
    expect(readiness).not.toContain('status: "disabled", provider: "twenty"');
  });

  it("keeps public marketing routes from loading authenticated providers unnecessarily", () => {
    const routeProviders = readProjectFile("src/components/RouteProviders.tsx");
    const pricingPage = readProjectFile("src/app/[locale]/pricing/page.tsx");

    expect(routeProviders).not.toContain('"/pricing",');
    expect(routeProviders).toContain("const PUBLIC_ROUTE_PREFIXES");
    expect(routeProviders).toContain('"/seller/register"');
    expect(routeProviders).toContain("{ ssr: false }");
    expect(pricingPage).not.toContain('from "@/lib/auth-context"');
    expect(pricingPage).not.toContain('fetch("/api/stripe/checkout"');
    expect(pricingPage).toContain("professional-access");
    expect(pricingPage).toContain("Request pilot access");
  });

  it("keeps the frontend performance budget compatible with Next.js 16 manifests", () => {
    const budget = readProjectFile("scripts/check-frontend-performance-budget.mjs");

    expect(budget).toContain("_client-reference-manifest.js");
    expect(budget).toContain("globalThis.__RSC_MANIFEST");
    expect(budget).toContain("decodeURIComponent(relativeFile)");
    expect(budget).toContain("appManifest ? routeChunkBytes : sharedBytes + routeChunkBytes");
  });

  it("keeps first-run onboarding behind the authenticated application boundary", () => {
    const proxy = readProjectFile("src/proxy.ts");

    expect(proxy).toMatch(
      /const protectedAppPrefixes = \[[\s\S]*["']\/onboarding["'][\s\S]*\]/,
    );
    expect(proxy).toContain(
      "if ((isProtectedAppArea || isAdminArea || isApprovalArea) && !user)",
    );
    expect(proxy).toContain("return buildNoIndexAuthRedirect(request, locale);");
  });

  it("keeps static public content pages server-rendered unless they need browser state", () => {
    const staticPublicPages = [
      "src/app/[locale]/features/page.tsx",
      "src/app/[locale]/faq/page.tsx",
      "src/app/[locale]/guide/page.tsx",
      "src/app/[locale]/privacy/page.tsx",
      "src/app/[locale]/terms/page.tsx",
      "src/app/[locale]/cookies/page.tsx",
    ];

    for (const page of staticPublicPages) {
      const source = readProjectFile(page);
      expect(source).not.toMatch(/["']use client["']/);
      expect(source).not.toContain("useParams");
      expect(source).not.toContain("usePathname");
    }
  });

  it("keeps production rate limiting distributed by default", () => {
    const rateLimit = readProjectFile("src/lib/rate-limit.ts");
    const readiness = readProjectFile("scripts/operational-readiness-check.mjs");
    const productionSecurity = readProjectFile(".github/workflows/production-security.yml");

    expect(rateLimit).toContain("process.env.NODE_ENV === \"production\"");
    expect(rateLimit).toContain("RATE_LIMIT_ALLOW_MEMORY_FALLBACK");
    expect(rateLimit).toContain("RATE_LIMIT_REQUIRE_REDIS");
    expect(rateLimit).toContain("identifier: \"public-lookup\"");
    expect(rateLimit).toContain("maxRequests: 30");
    expect(rateLimit).toContain("return { success: false, remaining: 0, resetIn: windowMs }");
    expect(readiness).toContain("checkRateLimitBackend");
    expect(readiness).toContain("UPSTASH_REDIS_REST_URL");
    expect(readiness).toContain("RATE_LIMIT_REQUIRE_REDIS must be set to 1");
    expect(productionSecurity).toContain("UPSTASH_REDIS_REST_URL");
    expect(productionSecurity).toContain("RATE_LIMIT_REQUIRE_REDIS: \"1\"");
  });

  it("keeps high-risk API responses on the shared no-store security helper", () => {
    const helper = readProjectFile("src/lib/api-response.ts");
    const publicVerify = readProjectFile("src/app/api/v1/warranties/verify/route.ts");

    expect(helper).toContain("\"Cache-Control\": \"no-store\"");
    expect(helper).toContain("\"X-Content-Type-Options\": \"nosniff\"");
    expect(publicVerify).toContain("apiJson");
  });

  it("keeps document uploads bounded and routed through signed download paths", () => {
    const uploadRoute = readProjectFile("src/app/api/warranties/[id]/documents/route.ts");
    const uploadUrlRoute = readProjectFile("src/app/api/warranties/[id]/documents/upload-url/route.ts");
    const downloadRoute = readProjectFile("src/app/api/documents/[id]/download/route.ts");
    const documentsHelper = readProjectFile("src/lib/documents.ts");
    const scanner = readProjectFile("src/lib/server/document-security-scanner.ts");
    const baselineScanner = readProjectFile("src/lib/server/document-security-baseline.ts");
    const scanRoute = readProjectFile("src/app/api/cron/scan-documents/route.ts");
    const internalScanRoute = readProjectFile("src/app/api/internal/document-security-scan/route.ts");
    const documentSecurityMigration = readProjectFile(
      "supabase/migrations/20260610194500_document_security_status.sql"
    );
    const uploadComponent = readProjectFile("src/components/DocumentUpload.tsx");

    expect(documentSecurityMigration).toContain("security_status");
    expect(documentSecurityMigration).toContain("pending_scan");
    expect(documentSecurityMigration).toContain("blocked");
    expect(uploadRoute).toContain("WARRANTY_DOCUMENT_MAX_SIZE");
    expect(uploadRoute).toContain('security_status: "pending_scan"');
    expect(uploadUrlRoute).toContain("createSignedUploadUrl");
    expect(uploadUrlRoute).toContain("resolveWarrantyAccessOrClause");
    expect(uploadUrlRoute).toContain("document-signed-upload");
    expect(downloadRoute).toContain("isWarrantyDocumentDownloadBlocked");
    expect(downloadRoute).toContain("Document is blocked by security review");
    expect(documentsHelper).toContain("DOCUMENT_DOWNLOAD_REQUIRE_CLEAN");
    expect(scanner).toContain("DOCUMENT_SECURITY_SCANNER_URL");
    expect(scanner).toContain("security_status: input.verdict");
    expect(scanner).toContain("document_security_scanned");
    expect(scanner).toContain('normalizedVerdict === "blocked"');
    expect(baselineScanner).toContain("warrantee_baseline_document_scanner");
    expect(baselineScanner).toContain("PDF_RISK_PATTERNS");
    expect(internalScanRoute).toContain("DOCUMENT_SECURITY_SCANNER_TOKEN");
    expect(internalScanRoute).toContain("scanDocumentBaseline");
    expect(readProjectFile("scripts/operational-readiness-check.mjs")).toContain(
      "checkDocumentSecurityScanner"
    );
    expect(readProjectFile("scripts/operational-readiness-check.mjs")).toContain(
      "DOCUMENT_SECURITY_SCANNER_TOKEN is required"
    );
    expect(readProjectFile("scripts/operational-readiness-check.mjs")).toContain(
      "External document scanner health check failed"
    );
    expect(readProjectFile("scripts/operational-readiness-check.mjs")).toContain(
      "pending_provider"
    );
    expect(scanRoute).toContain("requireInternalBearer");
    expect(scanRoute).toContain("scanPendingWarrantyDocuments");
    expect(uploadRoute).toContain("File too large (max 20MB)");
    expect(uploadRoute).not.toContain("getPublicUrl(filePath)");
    expect(uploadComponent).toContain("max 20MB");
    expect(uploadComponent).toContain("uploadToSignedUrl");
    expect(uploadComponent).toContain("computeSha256Hex");
  });

  it("bounds OCR near-duplicate detection with indexed SimHash candidates", () => {
    const fraudDetection = readProjectFile("src/lib/ingestion/fraud-detection.ts");
    const migration = readProjectFile(
      "supabase/migrations/20260823132449_index_simhash_duplicate_candidates.sql"
    );

    expect(fraudDetection).toContain("getSimHashBuckets");
    expect(fraudDetection).toContain("sim_hash_bucket_1.eq.");
    expect(fraudDetection).toContain(".limit(500)");
    expect(migration.match(/generated always/g)).toHaveLength(4);
    expect(migration.match(/sim_hash_bucket_[1-4]_idx/g)).toHaveLength(4);
  });

  it("keeps Stripe extension fulfillment verified against stored offer values", () => {
    const webhook = readProjectFile("src/app/api/stripe/webhook/route.ts");
    const billingMigration = readProjectFile(
      "supabase/migrations/20260724214255_atomic_billing_and_data_constraints.sql"
    );

    expect(webhook).toContain("fulfillVerifiedExtensionPayment");
    expect(webhook).toContain("Stripe payment amount did not match extension offer");
    expect(webhook).toContain("Stripe payment currency did not match extension offer");
    expect(webhook).toContain("fulfill_warranty_extension_payment");
    expect(webhook).toContain("claim_stripe_webhook_event");
    expect(billingMigration).toContain("for update");
    expect(billingMigration).toContain("extension_end_date_must_increase");
  });

  it("keeps public API usage metered and token lifecycle audited", () => {
    const migration = readProjectFile("supabase/migrations/20260610193000_api_usage_events.sql");
    const tokenScopeMigration = readProjectFile(
      "supabase/migrations/20260616120000_expand_api_integration_token_scopes.sql"
    );
    const apiCollection = readProjectFile("src/app/api/v1/warranties/route.ts");
    const apiItem = readProjectFile("src/app/api/v1/warranties/[id]/route.ts");
    const tokenCreate = readProjectFile("src/app/api/integration-tokens/route.ts");
    const tokenDelete = readProjectFile("src/app/api/integration-tokens/[id]/route.ts");
    const tokenUsage = readProjectFile("src/app/api/integration-tokens/usage/route.ts");

    expect(migration).toContain("create table if not exists public.api_usage_events");
    expect(migration).toContain("user_id = auth.uid()");
    expect(apiCollection).toContain("authorizeApiV1Request");
    expect(apiCollection).toContain("recordApiV1Usage");
    expect(apiItem).toContain("recordApiV1Usage");
    expect(apiItem).toContain(
      ".or(await resolveWarrantyAccessOrClause(supabase, requester.userId))"
    );
    expect(tokenScopeMigration).toContain("'claims:read'");
    expect(tokenScopeMigration).toContain("'documents:read'");
    expect(tokenCreate).toContain("api_token_created");
    expect(tokenCreate).toContain("createSupabaseAdminClient()");
    expect(tokenCreate).toContain('.eq("user_id", user.id)');
    expect(tokenDelete).toContain("api_token_revoked");
    expect(tokenDelete).toContain("createSupabaseAdminClient()");
    expect(tokenDelete).toContain('.eq("user_id", user.id)');
    expect(tokenUsage).toContain(".eq(\"user_id\", user.id)");
    expect(tokenUsage).toContain("createSupabaseAdminClient()");
    expect(tokenUsage).toContain("api_usage_events");
  });

  it("keeps funnel attribution privacy-safe and campaign-aware", () => {
    const ga4Events = readProjectFile("src/lib/ga4-events.ts");
    const funnelRoute = readProjectFile("src/app/api/funnel/events/route.ts");
    const payloadPolicy = readProjectFile("src/lib/analytics-payload.ts");
    const growthReadiness = readProjectFile("scripts/check-growth-readiness.mjs");
    const campaignLinks = readProjectFile("scripts/generate-campaign-links.mjs");
    const homePage = readProjectFile("src/app/[locale]/page.tsx");
    const adminPage = readProjectFile("src/app/[locale]/admin/page.tsx");
    const agentQuestionsRoute = readProjectFile("src/app/api/admin/agent-concierge/questions/route.ts");
    const docs = readProjectFile("docs/ONBOARDING_FUNNEL_ANALYTICS_2026-06-23.md");

    for (const key of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "ref"]) {
      expect(ga4Events).toContain(key);
      expect(docs).toContain(key);
    }
    for (const key of ["utm_source", "utm_medium", "utm_campaign", "ref"]) {
      expect(payloadPolicy).toContain(key);
    }
    for (const key of ["tab", "auth_mode", "account_type", "has_company_name"]) {
      expect(payloadPolicy).toContain(key);
    }

    expect(ga4Events).toContain("readCampaignParams");
    expect(ga4Events).toContain("new URLSearchParams(window.location.search)");
    expect(funnelRoute).toContain("sanitizeAnalyticsPayload(event, body.metadata, classifyTrafficUserAgent(userAgent))");
    expect(growthReadiness).toContain("analytics-payload.test.ts");
    expect(growthReadiness).toContain("funnel-events-route.test.ts");
    expect(growthReadiness).toContain("ga4-events.test.ts");
    expect(adminPage).toContain("campaignFunnelCounts");
    expect(adminPage).toContain("campaignBreakdown");
    const activationReport = readProjectFile("src/lib/server/activation-report.ts");
    expect(activationReport).toContain("metadata->>utm_source");
    expect(activationReport).toContain("metadata->>utm_campaign");
    expect(adminPage).toContain("/api/admin/activation");
    expect(adminPage).toContain('max-w-[1600px] mx-auto flex flex-col lg:flex-row');
    expect(adminPage).toContain('lg:hidden w-full min-w-0 overflow-x-auto');
    expect(adminPage).toContain("/api/admin/agent-concierge/report?days=30&limit=50&page=1");
    expect(adminPage).toContain("Agent Concierge Insights");
    expect(agentQuestionsRoute).toContain('["admin", "super_admin"]');
    expect(agentQuestionsRoute).toContain('.neq("client_class", "automation")');
    expect(agentQuestionsRoute).not.toContain("ip_address");
    expect(agentQuestionsRoute).not.toContain("user_agent");
    expect(campaignLinks).toContain("seller_pilot_sep_2026");
    expect(campaignLinks).toContain("business_pilot_sep_2026");
    expect(campaignLinks).toContain("integration_pilot_sep_2026");
    expect(campaignLinks).toContain("safeTrackingValue");
    expect(docs).toContain("npm run campaign:links");
    expect(docs).toContain("Do not place names, emails, phone numbers");
    expect(homePage).not.toContain('href={`/${locale}/auth`}');
    expect(homePage).toContain('href={`/${locale}/contact?intent=service-review`}');
    expect(homePage).toContain('href={`/${locale}/demo/product-passport`}');
    expect(homePage).toContain('/auth?tab=signup&account=business');
    expect(homePage).toContain('/auth?tab=signup&account=consumer');
    expect(homePage).toContain('location="home_pricing"');
    expect(homePage).toContain('location="home_bottom_cta"');
  });

  it("keeps payment provider env reads runtime-safe for local and Vercel execution", () => {
    const paymentCreate = readProjectFile("src/app/api/payments/create/route.ts");

    expect(paymentCreate).toContain("function getPaymentProviderSecrets()");
    expect(paymentCreate).not.toContain("const STRIPE_SECRET = process.env.STRIPE_SECRET_KEY");
    expect(paymentCreate).not.toContain("const MOYASAR_SECRET = process.env.MOYASAR_SECRET_KEY");
    expect(paymentCreate).toContain("const { stripeSecret } = getPaymentProviderSecrets();");
    expect(paymentCreate).not.toContain("moyasarSecret");
    expect(paymentCreate).toContain('process.env["STRIPE_SECRET_KEY"]');
  });

  it("keeps local full QA sequential and env-file aware", () => {
    const packageJson = readProjectFile("package.json");
    const loopbackGuard = readProjectFile("scripts/check-no-loopback-links.mjs");
    const fullQa = readProjectFile("scripts/run-local-full-qa.mjs");

    expect(packageJson).toContain('"qa:full-local": "node scripts/run-local-full-qa.mjs"');
    expect(loopbackGuard).toContain('file: "scripts/run-local-full-qa.mjs"');
    expect(loopbackGuard).toContain("The takeover QA harness starts an isolated local server");
    expect(fullQa).toContain('const envFiles = [".env.production.local", ".env.local"]');
    expect(fullQa).toContain("env.E2E_BASE_URL = baseUrl");
    expect(fullQa).toContain("env.NEXT_PUBLIC_APP_URL = baseUrl");
    expect(fullQa).toContain('env.VERCEL_ENV = "development"');
    expect(fullQa).toContain('"--workers=1"');
    expect(fullQa).toContain('"--timeout=90000"');
    expect(fullQa).toContain("tests/e2e/authenticated-shell.spec.ts");
    expect(fullQa).toContain("tests/e2e/business-workflows.spec.ts");
    expect(fullQa).toContain("tests/e2e/operational-workflows.spec.ts");
    expect(fullQa).toContain("hasLocalStripeSecret");
    expect(fullQa).toContain('E2E_BASE_URL: "https://warrantee.io"');
  });

  it("documents API integrations without password sharing", () => {
    const apiDocs = readProjectFile("src/app/[locale]/api-docs/page.tsx");
    const nextConfig = readProjectFile("next.config.ts");

    expect(apiDocs).toContain("do not store a Warrantee username or password");
    expect(apiDocs).toContain("No shared usernames or passwords");
    expect(apiDocs).toContain("x-api-key: YOUR_SERVER_INTEGRATION_TOKEN");
    expect(apiDocs).toContain("Recommended for server integrations");
    expect(apiDocs).toContain("Settings > API / CLI / MCP");
    expect(apiDocs).toContain("never ask users for passwords");
    expect(apiDocs).toContain("claims:read");
    expect(apiDocs).toContain("documents:read");
    expect(apiDocs).toContain("without private file URLs");
    expect(nextConfig).toContain("x-api-key");
    expect(nextConfig).toContain("Idempotency-Key");
  });

  it("keeps password recovery routed through the auth callback", () => {
    const forgotPassword = readProjectFile("src/app/[locale]/forgot-password/page.tsx");
    const resetPassword = readProjectFile("src/app/[locale]/reset-password/page.tsx");

    expect(forgotPassword).toContain("resetPasswordForEmail");
    expect(forgotPassword).toContain("/auth/callback?next=");
    expect(forgotPassword).toContain("Your username is your registered email address.");
    expect(forgotPassword).toContain("<Navbar locale={locale} dictionary={dictionary} />");
    expect(forgotPassword).toContain("<Footer locale={locale} dictionary={dictionary} />");
    expect(forgotPassword).toContain("bg-[#fbfbfd]");
    expect(resetPassword).toContain("updateUser({ password })");
    expect(resetPassword).toContain('router.push("/" + locale + "/auth")');
    expect(resetPassword).toContain("<Navbar locale={locale} dictionary={dictionary} />");
    expect(resetPassword).toContain("<Footer locale={locale} dictionary={dictionary} />");
    expect(resetPassword).toContain("bg-[#fbfbfd]");
    expect(resetPassword).not.toContain('router.push("/" + locale + "/login")');
  });

  it("routes signup and OAuth through the CRM-enabled auth callback", () => {
    const authContext = readProjectFile("src/lib/auth-context.tsx");
    const callback = readProjectFile("src/app/auth/callback/route.ts");

    expect(authContext).toContain('`${origin}/auth/callback?next=');
    expect(authContext).not.toContain('`${origin}/${safeLocale}/auth/callback?next=');
    expect(callback).toContain("enqueueAuthFollowupJobs");
    expect(callback).not.toContain("await upsertCrmContact");
    const followups = readProjectFile("src/lib/server/auth-followup-jobs.ts");
    expect(followups).toContain("upsertCrmContact");
    expect(followups).toContain('source: "signup"');
  });

  it("keeps public contact details out of fallback query URLs", () => {
    const contact = readProjectFile("src/app/[locale]/contact/page.tsx");
    const support = readProjectFile("src/app/[locale]/support/page.tsx");

    expect(contact).toContain('<form method="post" onSubmit={handleSubmit}');
    expect(support).toContain('<form method="post" onSubmit={handleSubmit}');
    expect(contact).toContain("intent === 'enterprise-demo' || intent === 'enterprise'");
    expect(contact).toContain("intent === 'api' || intent === 'integration'");
  });

  it("keeps admin ingestion management on service-role reads after admin authorization", () => {
    const ingestionList = readProjectFile("src/app/api/admin/ingestion/route.ts");
    const ingestionStats = readProjectFile("src/app/api/admin/ingestion/stats/route.ts");
    const ingestionResolve = readProjectFile("src/app/api/admin/ingestion/[id]/resolve/route.ts");

    expect(ingestionList).toContain("createSupabaseAdminClient");
    expect(ingestionList).toContain("let query = supabaseAdmin");
    expect(ingestionList).toContain("boundedPositiveInteger");
    expect(ingestionStats).toContain("authorizeAdmin");
    expect(ingestionStats).toContain("const supabaseAdmin = createSupabaseAdminClient()");
    expect(ingestionStats).toContain("supabaseAdmin");
    expect(ingestionResolve).toContain("createSupabaseAdminClient");
    expect(ingestionResolve).toContain("RESOLVE_ACTIONS");
    expect(ingestionResolve).toContain("Invalid action");
    expect(ingestionResolve).toContain("fraud_signal_ids is required");
  });

  it("keeps Arabic typography on the Warrantee brand font stack", () => {
    const documentShell = readProjectFile("src/components/DocumentShell.tsx");
    const globals = readProjectFile("src/app/globals.css");
    const certificate = readProjectFile("src/app/api/certificates/generate/route.ts");
    const signedCertificate = readProjectFile("src/app/api/warranties/[id]/certificate/route.ts");
    const publicCertificate = readProjectFile("src/app/api/v1/warranties/verify/[id]/certificate/route.ts");
    const adminLogin = readProjectFile("src/app/[locale]/admin/login/page.tsx");

    expect(documentShell).toContain("IBM_Plex_Sans_Arabic");
    expect(documentShell).toContain("--font-arabic-brand");
    expect(globals).toContain("--font-arabic-fallback");
    expect(globals).toContain("IBM Plex Sans Arabic");
    expect(globals).toContain("letter-spacing: 0");
    expect(certificate).toContain("IBM Plex Sans Arabic");
    expect(signedCertificate).toContain("IBM Plex Sans Arabic");
    expect(publicCertificate).toContain("IBM Plex Sans Arabic");
    expect(adminLogin).toContain("var(--font-arabic-fallback)");
  });

  it("validates and sandboxes generated HTML certificates", () => {
    const certificate = readProjectFile("src/app/api/certificates/generate/route.ts");

    expect(certificate).toContain("isValidUUID(warrantyId)");
    expect(certificate).toContain('locale === "ar" ? "ar" : "en"');
    expect(certificate).toContain("certificate_number: certNumber");
    expect(certificate).toContain("encodeURIComponent(String(certNumber))");
    expect(certificate).toContain("default-src 'none'; style-src 'unsafe-inline'; sandbox");
  });

  it("keeps production smoke failures diagnostic", () => {
    const smoke = readProjectFile("scripts/production-smoke.mjs");
    const vercel = readProjectFile("vercel.json");

    expect(smoke).toContain("class SmokeCheckError");
    expect(smoke).toContain("runCheck(\"public\"");
    expect(smoke).toContain("Request timed out after 15000ms");
    expect(smoke).toContain("details:");
    expect(smoke).toContain("/api/email/send");
    expect(smoke).toContain("/api/internal/document-security-scan");
    expect(smoke).toContain("/api/cron/scan-documents");
    expect(smoke).toContain("/api/cron/data-retention");
    expect(vercel).toContain("/api/cron/check-expiry");
    expect(vercel).toContain("/api/cron/scan-documents");
    expect(vercel).toContain("/api/cron/data-retention");
  });

  it("keeps internal email sending active and authenticated in readiness", () => {
    const readiness = readProjectFile("scripts/operational-readiness-check.mjs");
    const productionSecurity = readProjectFile(".github/workflows/production-security.yml");
    const emailSendRoute = readProjectFile("src/app/api/email/send/route.ts");

    expect(emailSendRoute).toContain("EMAIL_SEND_API_SECRET");
    expect(readiness).toContain("checkEmailSendEndpoint");
    expect(readiness).toContain("EMAIL_SEND_API_SECRET");
    expect(readiness).toContain("authenticated-no-send-probe");
    expect(productionSecurity).toContain("EMAIL_SEND_API_SECRET");
  });

  it("keeps operational data retention protected and batch-bounded", () => {
    const migration = readProjectFile(
      "supabase/migrations/20260617071602_operational_data_retention_controls.sql"
    );
    const retention = readProjectFile("src/lib/server/data-retention.ts");
    const route = readProjectFile("src/app/api/cron/data-retention/route.ts");
    const readiness = readProjectFile("scripts/operational-readiness-check.mjs");
    const envExample = readProjectFile(".env.local.example");

    expect(migration).toContain("sensitive_payload_redacted_at");
    expect(migration).toContain("sensitive_ocr_redacted_at");
    expect(migration).toContain("api_usage_events_retention_created_idx");
    expect(route).toContain("requireInternalBearer");
    expect(route).toContain("process.env.CRON_SECRET");
    expect(route).toContain("runOperationalDataRetention");
    expect(retention).toContain("DATA_RETENTION_INGESTION_PAYLOAD_DAYS");
    expect(retention).toContain("DATA_RETENTION_OCR_TEXT_DAYS");
    expect(retention).toContain("DATA_RETENTION_API_USAGE_DAYS");
    expect(retention).toContain("DATA_RETENTION_WEBHOOK_EVENT_DAYS");
    expect(retention).toContain("DATA_RETENTION_BATCH_LIMIT");
    expect(retention).toContain("raw_payload: null");
    expect(retention).toContain("text_body: null");
    expect(retention).toContain("html_body: null");
    expect(retention).toContain("ocr_raw_text: null");
    expect(retention).toContain(".limit(config.limit)");
    expect(readiness).toContain("checkDataRetentionEndpoint");
    expect(readiness).toContain("/api/cron/data-retention");
    expect(envExample).toContain("DATA_RETENTION_INGESTION_PAYLOAD_DAYS=90");
    expect(envExample).toContain("DATA_RETENTION_API_USAGE_DAYS=400");
    expect(envExample).toContain("DATA_RETENTION_WEBHOOK_EVENT_DAYS=400");
  });

  it("keeps growth telemetry private and extension checkout explicitly gated", () => {
    const passportRoute = readProjectFile("src/app/api/passport/events/route.ts");
    const extensionRoute = readProjectFile("src/app/api/warranties/[id]/extension-interest/route.ts");
    const paymentRoute = readProjectFile("src/app/api/payments/create/route.ts");
    const maintenance = readProjectFile("src/lib/server/operational-maintenance.ts");

    expect(passportRoute).toContain("allowedEventTypes");
    expect(passportRoute).toContain("isTrustedSameOriginRequest");
    expect(passportRoute).toContain("PUBLIC_WARRANTY_STATUSES");
    expect(passportRoute).toContain('.in("status", [...PUBLIC_WARRANTY_STATUSES])');
    expect(passportRoute).toContain("classifyTrafficUserAgent");
    expect(passportRoute).not.toContain("email");
    expect(passportRoute).not.toContain("phone");
    expect(extensionRoute).toContain("warranty_extension_requests");
    expect(extensionRoute).toContain("canViewWarrantyForUser");
    expect(paymentRoute).toContain("WARRANTY_EXTENSION_MARKETPLACE_ENABLED !== 'true'");
    expect(maintenance).toContain("refresh_analytics_daily_rollups");
    expect(maintenance).toContain("reconcile_internal_payment_ledger");
    expect(maintenance).toContain("recover_stale_async_jobs");
  });

  it("keeps readiness aligned with the fail-closed extension marketplace", () => {
    const readiness = readProjectFile("scripts/operational-readiness-check.mjs");
    const operationalE2E = readProjectFile("tests/e2e/operational-workflows.spec.ts");
    const readinessCheckout = readiness.slice(
      readiness.indexOf("async function checkRemoteStripeCheckout("),
      readiness.indexOf("async function checkOCRProvider("),
    );

    expect(readinessCheckout).toContain("headers: { Origin: baseUrl }");
    expect(readinessCheckout).toContain("result.status !== 503");
    expect(readinessCheckout).toContain(
      "Warranty extension checkout is not available yet. Your interest can still be recorded."
    );
    expect(readinessCheckout).toContain('mode: "disabled-by-policy"');
    expect(readinessCheckout).toContain("data: {},");
    expect(readiness).not.toContain("seedStripeCheckoutData");
    expect(operationalE2E).toContain("headers: { Origin: trustedOrigin }");
    expect(operationalE2E).toMatch(/page\.request\.post\("\/api\/payments\/create", \{\s*headers: \{ Origin: trustedOrigin \},\s*data: \{\},/);
    expect(operationalE2E).not.toContain("/api/cron/scan-documents");
    expect(operationalE2E).toContain('mode: "commit"');
    expect(operationalE2E).toContain('Origin: "https://attacker.invalid"');
    expect(operationalE2E).toContain("rolledBack: 1");
    expect(operationalE2E).toContain("await expectResponseStatus(checkoutResponse, 503)");
    expect(operationalE2E).toContain(
      "Warranty extension checkout is not available yet. Your interest can still be recorded."
    );
  });

  it("keeps bulk import commits and rollbacks behind explicit same-origin checks", () => {
    const importRoute = readProjectFile("src/app/api/warranties/bulk-import/route.ts");
    const rollbackRoute = readProjectFile(
      "src/app/api/warranties/bulk-import/[batchId]/rollback/route.ts"
    );

    expect(importRoute).toContain("isTrustedSameOriginRequest");
    expect(importRoute).toContain('return NextResponse.json({ error: "Forbidden" }, { status: 403 })');
    expect(rollbackRoute).toContain("isTrustedSameOriginRequest");
    expect(rollbackRoute).toContain('return NextResponse.json({ error: "Forbidden" }, { status: 403 })');
    expect(rollbackRoute).toContain("resolveWarrantyAccessOrClause");
  });
});

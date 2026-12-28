import { tqlBolEmails } from "../tql-bol-email";
import "server-only";
import { beforeShipmentSubmission, NoShipmentSubmissionError, isTqlValidationRejection } from "../booking-errors";

import type { NormalizedRate, QuoteRequest } from "./types";
import type { ShipmentBookingResult, ShipmentParty, StoredQuote } from "./shipment-types";

const packaging: Record<string, string> = {
  Bale: "UNITS",
  Carton: "CARTON",
  Crate: "CRATE",
  Loose: "UNITS",
  Pallet: "PLT",
  Roll: "ROLLS",
};

const accessorialCodes: Record<string, string> = {
  "Liftgate at pickup": "LGPU",
  "Liftgate at delivery": "LGDEL",
  "Appointment delivery": "APPTDEL",
};

let cachedToken: { value: string; expiresAt: number } | null = null;

export function tqlConnectionStatus() {
  const mode = process.env.TQL_AUTH_MODE?.trim() || (process.env.TQL_CLIENT_SECRET?.trim() ? "legacy" : "public");
  if (!["public", "legacy"].includes(mode)) throw new Error("TQL_AUTH_MODE must be public or legacy.");
  const required = ["TQL_SUBSCRIPTION_KEY", "TQL_CLIENT_ID", "TQL_USERNAME", "TQL_PASSWORD", "TQL_SCOPE"];
  if (mode === "legacy") required.push("TQL_CLIENT_SECRET");
  return { mode, missing: required.filter((name) => !process.env[name]?.trim()) };
}

export function auditTqlConfiguration() {
  const status = tqlConnectionStatus();
  const expectedScopes = ["LTLQuotes.Read", "LTLQuotes.Write", "LTLQuotes.Tender", "LoadTracking.Read"].map((name) => `https://tqlidentity.onmicrosoft.com/services_combined/${name}`);
  const scopes = (process.env.TQL_SCOPE || "").trim().split(/\s+/).filter(Boolean);
  const id = process.env.TQL_CLIENT_ID?.trim() || "";
  const key = process.env.TQL_SUBSCRIPTION_KEY?.trim() || "";
  const password = process.env.TQL_PASSWORD || "";
  const required = ["TQL_CLIENT_ID", "TQL_SUBSCRIPTION_KEY", "TQL_USERNAME", "TQL_PASSWORD"];
  return {
    mode: status.mode, missing: status.missing,
    checks: {
      authEndpointMatchesEmail: (process.env.TQL_AUTH_URL?.trim() || "https://public.api.tql.com/identity/token") === "https://public.api.tql.com/identity/token",
      apiBaseMatchesProduction: (process.env.TQL_API_BASE?.trim() || "https://public.api.tql.com/ltl").replace(/\/$/, "") === "https://public.api.tql.com/ltl",
      scopesMatchEmail: scopes.length === expectedScopes.length && expectedScopes.every((scope) => scopes.includes(scope)),
      clientIdIsSingleUuid: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id),
      subscriptionKeyHasNoWhitespace: Boolean(key) && !/\s/.test(key),
      noCredentialPlaceholders: required.every((name) => !/^(?:YOUR_|REPLACE_|<|placeholder|fixture-|test-only)/i.test(process.env[name]?.trim() || "")),
      passwordHasNoEdgeWhitespace: Boolean(password) && password === password.trim(),
      scopeUsesSingleSpaces: (process.env.TQL_SCOPE?.trim() || "") === scopes.join(" "),
    },
  };
}

function configuration() {
  const status = tqlConnectionStatus();
  if (status.missing.length) throw new Error(`TQL API is not configured: ${status.missing.join(", ")}.`);
  const authUrl = process.env.TQL_AUTH_URL?.trim() || "https://public.api.tql.com/identity/token";
  const apiBase = process.env.TQL_API_BASE?.trim() || "https://public.api.tql.com/ltl";
  for (const endpoint of [authUrl, apiBase]) {
    const url = new URL(endpoint);
    if (url.origin !== "https://public.api.tql.com" || url.username || url.password || url.search || url.hash) throw new Error("Use the HTTPS public.api.tql.com endpoints supplied by TQL.");
  }
  return { authUrl, apiBase: apiBase.replace(/\/$/, ""), mode: status.mode,
    subscriptionKey: process.env.TQL_SUBSCRIPTION_KEY!.trim(), clientId: process.env.TQL_CLIENT_ID!.trim(),
    clientSecret: process.env.TQL_CLIENT_SECRET?.trim(), username: process.env.TQL_USERNAME!.trim(),
    password: process.env.TQL_PASSWORD!, scope: process.env.TQL_SCOPE!.trim() };
}

async function getToken(force = false) {
  if (!force && cachedToken && cachedToken.expiresAt > Date.now() + 30_000) return cachedToken.value;
  const config = configuration();
  const body = new URLSearchParams({ client_id: config.clientId, scope: config.scope,
    grant_type: "password", username: config.username, password: config.password });
  if (config.mode === "legacy") body.set("client_secret", config.clientSecret!);
  const response = await fetch(config.authUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
      "Ocp-Apim-Subscription-Key": config.subscriptionKey,
    },
    body,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
  });
  const raw = await response.text();
  let data: unknown = null;
  try { data = JSON.parse(raw); } catch { /* A public-client endpoint may return the JWT directly. */ }
  const root = data && typeof data === "object" && !Array.isArray(data) ? data as Record<string, unknown> : {};
  const envelopes = [root, root.content, root.data].filter((value): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value));
  const direct = typeof data === "string" ? data.trim() : raw.trim();
  const directJwt = /^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(direct);
  let token = directJwt ? direct : "", expires = 3600;
  for (const envelope of envelopes) {
    const candidate = envelope.access_token ?? envelope.accessToken ?? envelope.token;
    if (typeof candidate === "string" && candidate.trim()) {
      token = candidate.trim(); expires = Number(envelope.expires_in ?? envelope.expiresIn ?? 3600); break;
    }
  }
  // Return field names only, never values: identity-provider errors can echo credentials.
  if (!response.ok || !token) {
    const names = (record: Record<string, unknown>) => Object.keys(record).filter((key) => /^[a-zA-Z_][a-zA-Z0-9_]{0,39}$/.test(key)).slice(0, 12).join(", ") || "none";
    const shape = envelopes.map((envelope, index) => `${index === 0 ? "root" : "envelope"}: ${names(envelope)}`).join("; ");
    const format = data === null ? (response.headers.get("content-type")?.split(";")[0] || "non-JSON") : Array.isArray(data) ? "JSON array" : typeof data;
    const htmlHint = format === "text/html" ? /captcha|challenge|verify you are human|bot protection|incapsula|imperva|cloudflare/i.test(raw) ? " HTML category: access verification." : /access denied|request blocked|forbidden|security policy|blocked request/i.test(raw) ? " HTML category: access denied." : " HTML category: webpage, not an API token." : "";
    throw new Error(`TQL authentication returned HTTP ${response.status}. Response format: ${format}. Response fields (${shape}).${htmlHint} Check the subscription key, TRAX login, scopes and authentication mode.`);
  }
  cachedToken = { value: token, expiresAt: Date.now() + (Number.isFinite(expires) && expires > 0 ? Math.min(expires, 3600) : 3600) * 1000 };
  return cachedToken.value;
}

export async function testTqlAuthentication() {
  await getToken(true);
  return { authenticated: true, mode: tqlConnectionStatus().mode };
}

async function headers() {
  const config = configuration();
  return {
    "Content-Type": "application/json",
    "Ocp-Apim-Subscription-Key": config.subscriptionKey,
    Authorization: `Bearer ${await getToken()}`,
  };
}

function tqlError(data: unknown, status: number, operation: string) {
  if (data && typeof data === "object") {
    const record = data as Record<string, unknown>;
    const content = record.content && typeof record.content === "object" ? record.content as Record<string, unknown> : null;
    const errors = Array.isArray(content?.errors) ? content.errors : Array.isArray(record.errors) ? record.errors : [];
    const messages = errors.map((item) => typeof item === "string" ? item : JSON.stringify(item)).filter(Boolean);
    const message = record.informationalMessage || record.message || record.error_description || record.error;
    if (messages.length || message) return `TQL ${operation}: ${messages.join(" ") || String(message)}`;
  }
  return `TQL ${operation} returned HTTP ${status}.`;
}

function locationType(input: QuoteRequest, side: "pickup" | "delivery") {
  if (input.services.includes(side === "pickup" ? "Residential pickup" : "Residential delivery")) return "Residential";
  if (side === "delivery" && input.services.includes("Limited access")) return "Limited Access";
  return "Commercial";
}

// Classify explicit validation errors only; never display carrier response values.
export function tqlQuoteIssue(data: unknown) {
  if (!data || typeof data !== "object") return "unknown";
  const root = data as Record<string, unknown>;
  const content = root.content && typeof root.content === "object" ? root.content as Record<string, unknown> : {};
  const errors = content.errors ?? root.errors;
  const entries: string[] = [];
  const visit = (value: unknown, field = "", depth = 0) => {
    if (depth > 4 || entries.length >= 50) return;
    if (typeof value === "string") entries.push(`${field} ${value}`);
    else if (Array.isArray(value)) value.slice(0, 50).forEach(item => visit(item, field, depth + 1));
    else if (value && typeof value === "object") Object.entries(value).slice(0, 50).forEach(([key, item]) => visit(item, `${field} ${key}`, depth + 1));
  };
  visit(errors);
  // Some TQL validation responses use a top-level message instead of errors.
  for (const key of ["message", "informationalMessage", "error_description"]) {
    if (typeof root[key] === "string") entries.push(root[key] as string);
  }
  const text = entries.join(" ").slice(0, 12000);
  const date = /shipment\s*date|pickup\s*date|ready\s*date/i.test(text);
  if (date && /weekend|non[ -]?business|not a (?:business|working) day|must (?:be|fall on) a (?:business|working) day|holiday/i.test(text)) return "non_business_day";
  if (!/invalid|required|must|cannot|can not|missing|exceed|not (?:valid|allowed|supported)|out of range|maximum|minimum|too (?:large|long|small)|unsupported/i.test(text)) return "unknown";
  const issues = [
    date ? "pickup_date" : "",
    /postal|zip\s*code|zipcode|origin|destination|\bcity\b|\bstate\b|\bcountry\b/i.test(text) ? "location" : "",
    /quoteCommodit|dimensions?|weight|freight\s*class|quantity|unit\s*type|nmfc|commodity|commodity\s*description/i.test(text) ? "freight" : "",
  ].filter(Boolean);
  return issues.length === 1 ? issues[0] : issues.length > 1 ? "validation" : "unknown";
}

export async function getTqlRates(input: QuoteRequest): Promise<NormalizedRate[]> {
  const pickup = new Date(`${input.readyDate}T12:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.readyDate) || !Number.isFinite(pickup.getTime()) || pickup.toISOString().slice(0, 10) !== input.readyDate) {
    throw Object.assign(new Error("Invalid TQL pickup date."), { quoteIssue: "pickup_date" });
  }
  // Do not silently send Saturday/Sunday requests that TQL rejects.
  if ([0, 6].includes(pickup.getUTCDay())) {
    throw Object.assign(new Error("TQL pickup requires a business day."), { quoteIssue: "non_business_day" });
  }
  const config = configuration();
  const response = await fetch(`${config.apiBase}/quotes`, {
    method: "POST",
    headers: await headers(),
    body: JSON.stringify({
      accessorials: input.services.map((service) => accessorialCodes[service]).filter(Boolean),
      quoteCommodities: input.items.map((item) => ({
        freightClassCode: item.freightClass,
        ...(item.nmfc ? { nmfc: item.nmfc } : {}),
        unitTypeCode: packaging[item.packaging] || "PLT",
        description: (item.commodity || "General merchandise").slice(0, 250),
        quantity: item.pallets,
        weight: Math.ceil(item.totalWeight),
        dimensionLength: Math.ceil(item.length),
        dimensionWidth: Math.ceil(item.width),
        dimensionHeight: Math.ceil(item.height),
        isHazmat: item.hazmat,
        isStackable: item.stackable,
      })),
      pickLocationType: locationType(input, "pickup"),
      dropLocationType: locationType(input, "delivery"),
      shipmentDate: `${input.readyDate}T12:00:00-05:00`,
      origin: { postalCode: input.origin.zip, city: input.origin.city, state: input.origin.state, country: "USA" },
      destination: { postalCode: input.destination.zip, city: input.destination.city, state: input.destination.state, country: "USA" },
    }),
    cache: "no-store",
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(tqlError(data, response.status, "quote")), { quoteHttpStatus: response.status, quoteIssue: response.status === 400 ? tqlQuoteIssue(data) : "unknown" });
  const content = data?.content || {};
  const quoteId = Number(content.quoteId);
  const prices = Array.isArray(content.carrierPrices) ? content.carrierPrices : [];
  return prices.map((price: Record<string, unknown>): NormalizedRate | null => {
    const amount = Number(price.customerRate);
    const carrierPriceId = Number(price.id);
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(carrierPriceId) || !Number.isFinite(quoteId)) return null;
    return {
      provider: "tql",
      carrier: String(price.carrier || price.scac || "TQL carrier"),
      carrierCode: price.scac ? String(price.scac) : undefined,
      service: String(price.serviceLevelDescription || price.serviceLevel || "Standard LTL"),
      transitDays: Number.isFinite(Number(price.transitDays)) ? Number(price.transitDays) : null,
      price: amount,
      providerRef: { quoteId, carrierPriceId },
    };
  }).filter((rate: NormalizedRate | null): rate is NormalizedRate => rate !== null);
}

function twelveHourTime(value: string) {
  const [hoursText, minutes = "00"] = value.slice(0, 5).split(":");
  const hours = Number(hoursText);
  const suffix = hours >= 12 ? "PM" : "AM";
  return `${hours % 12 || 12}:${minutes} ${suffix}`;
}

function partyDetails(party: ShipmentParty, hoursOpen: string, hoursClose: string) {
  return {
    stopName: party.company.slice(0, 50),
    contactName: party.contact.slice(0, 50),
    contactPhone: party.phone,
    contactExtension: party.extension ? party.extension.slice(0, 20) : null,
    address1: party.address1.slice(0, 50),
    address2: party.address2 ? party.address2.slice(0, 50) : null,
    hoursOpen,
    hoursClose,
  };
}

async function getTenderedPoNumber(quoteId: number) {
  const config = configuration();
  const response = await fetch(`${config.apiBase}/quotes/${quoteId}`, { headers: await headers(), cache: "no-store" });
  if (!response.ok) throw new Error("TQL existing-tender lookup failed. Verify the shipment before booking.");
  const data = await response.json();
  if (!data?.content || typeof data.content !== "object" || Array.isArray(data.content) || Number(data.content.quoteId) !== quoteId) throw new Error("TQL existing-tender response was invalid or belonged to a different quote. Verify before booking.");
  if (!Object.hasOwn(data.content, "poNumber") || data.content.poNumber === undefined || (data.content.tenderedDate && !data.content.poNumber)) throw new Error("TQL tender status is incomplete. Keep the reservation pending for verification.");
  return data?.content?.poNumber ? String(data.content.poNumber) : null;
}

export function buildTqlTenderBody(quote: StoredQuote) {
  return {
    carrierPriceId: Number(quote.provider_ref.carrierPriceId),
    customerEmailAddresses: tqlBolEmails(process.env.TQL_BOL_EMAIL, quote.sender.email, quote.receiver.email),
    shipmentDate: quote.ready_date,
    pickupDetails: {
      ...partyDetails(quote.sender, twelveHourTime(quote.pickup_ready_time), twelveHourTime(quote.pickup_close_time)),
      puNumber: quote.reference.slice(0, 300),
    },
    deliveryDetails: {
      ...partyDetails(quote.receiver, twelveHourTime(quote.receiver.deliveryStartTime || "08:00"), twelveHourTime(quote.receiver.deliveryEndTime || "17:00")),
      deliveryPO: quote.reference.slice(0, 1000),
    },
  };
}

export async function inspectTqlTracking(poNumber: string) {
  if (!/^\d+$/.test(poNumber)) throw new Error("Invalid TQL PO number.");
  const response = await fetch(`https://public.api.tql.com/tracking/${poNumber}`, {
    headers: await headers(), cache: "no-store", signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) return { httpStatus: response.status, poNumber: null, status: null, firstPick: null, lastDrop: null, stops: [] };
  const body = await response.json();
  const data = body?.content || body;
  if (String(data?.poNumber) !== poNumber) throw new Error("TQL tracking did not return the requested PO.");
  return {
    httpStatus: response.status, poNumber: String(data.poNumber),
    status: typeof data.status === "string" ? data.status : null,
    firstPick: typeof data.firstPick === "string" ? data.firstPick : null,
    lastDrop: typeof data.lastDrop === "string" ? data.lastDrop : null,
    stops: (Array.isArray(data.stopDetails) ? data.stopDetails : []).map((stop: Record<string, unknown>) => ({
      stopType: String(stop.stopType || ""), city: String(stop.city || ""), state: String(stop.state || ""), zip: String(stop.zip || ""),
    })),
  };
}

async function verifyTqlBooking(poNumber: string, quote: StoredQuote) {
  const tracking = await inspectTqlTracking(poNumber);
  const state = String(tracking.status || "").toLowerCase().replace(/[^a-z]/g, "");
  const matches = (kind: string, party: ShipmentParty) => tracking.stops.some((stop: { stopType: string; zip: string; state: string; city: string }) =>
    stop.stopType.toLowerCase() === kind && stop.zip === party.zip && stop.state.toUpperCase() === party.state.toUpperCase() && !!stop.city.trim());
  // Live tracking may omit stop city/state/ZIP even for a valid shipment.
  // Its documented firstPick/lastDrop still identify the operational route.
  const place = (value: string | null) => String(value || "").trim().replace(/\s+/g, " ").toLowerCase();
  const hasStopLocations = tracking.stops.some((stop: { city: string; state: string; zip: string }) => !!(stop.city || stop.state || stop.zip));
  const routeMatches = (matches("pick", quote.sender) && matches("drop", quote.receiver)) ||
    (!hasStopLocations && place(tracking.firstPick) === place(`${quote.sender.city}, ${quote.sender.state}`) && place(tracking.lastDrop) === place(`${quote.receiver.city}, ${quote.receiver.state}`));
  if (tracking.httpStatus !== 200 || !["tendered", "intransit", "delivered"].includes(state) || !routeMatches) {
    throw new Error("TQL returned a PO but its shipment details are not verified. Keep the reservation pending; do not tender again.");
  }
}

export async function dispatchTqlShipment(quote: StoredQuote, reconcileOnly = false, audit?: (stage: "request" | "response", value: Record<string, unknown>) => Promise<void>): Promise<ShipmentBookingResult> {
  if (quote.freight_items.some((item) => item.hazmat)) {
    throw new Error("TQL hazmat BOL requires UN number, shipping name, hazard class, packing group, and emergency contact.");
  }
  const quoteId = Number(quote.provider_ref.quoteId);
  const carrierPriceId = Number(quote.provider_ref.carrierPriceId);
  if (!Number.isFinite(quoteId) || !Number.isFinite(carrierPriceId)) throw new Error("The TQL quote reference is missing or expired. Request new rates.");

  const existingPoNumber = await beforeShipmentSubmission(() => getTenderedPoNumber(quoteId), "TQL lookup failed before tender; no booking request was submitted.");
  if (existingPoNumber) {
    await verifyTqlBooking(existingPoNumber, quote);
    return { shipmentId: existingPoNumber, pickupId: null, bolNumber: existingPoNumber, bolUrl: null, documentRef: "email" };
  }

  if (reconcileOnly) throw new Error("No completed TQL tender was found. Keep the reservation pending for manual reconciliation.");
  const tenderBody = buildTqlTenderBody(quote);
  const config = configuration();
  const tenderHeaders = await beforeShipmentSubmission(() => headers(), "TQL authentication failed before tender.");
  if (audit) await beforeShipmentSubmission(() => audit("request", tenderBody), "TQL request audit could not be saved; no booking request was submitted.");
  const response = await fetch(`${config.apiBase}/quotes/tender`, {
    method: "POST",
    headers: tenderHeaders,
    body: JSON.stringify(tenderBody),
    cache: "no-store",
  });
  const data = await response.json().catch(() => ({}));
  if (audit) await audit("response", { httpStatus: response.status, statusCode: data.statusCode ?? null,
    quoteId: data.content?.quoteId ?? null, poNumber: data.content?.poNumber ?? null, errors: data.content?.errors ?? null });
  if (isTqlValidationRejection(response.status, data)) {
    // A bare HTTP 400 is insufficient: require structured validation errors AND
    // another successful quote lookup with no PO. A failed lookup stays pending.
    const afterRejection = await getTenderedPoNumber(quoteId);
    if (!afterRejection) throw new NoShipmentSubmissionError("TQL rejected invalid booking details and a follow-up lookup found no tendered PO.", "validation_rejected");
  }
  if (!response.ok) throw new Error(tqlError(data, response.status, "tender"));
  const bolNumber = String(data?.content?.poNumber || "");
  if (!/^\d+$/.test(bolNumber) || Number(data.content?.quoteId) !== quoteId || data.statusCode !== 201 || !Array.isArray(data.content?.errors) || data.content.errors.length) {
    throw new Error("TQL tender confirmation is incomplete or contains errors. Keep the reservation pending and verify with TQL; do not resubmit.");
  }
  await verifyTqlBooking(bolNumber, quote);
  return { shipmentId: bolNumber, pickupId: null, bolNumber, bolUrl: null, documentRef: "email" };
}

export async function cancelTqlShipment() {
  throw new Error("TQL does not provide a cancellation API. Contact TQL to cancel the shipment and pickup; the deposit has not been refunded.");
}

// Read-only reconciliation evidence. Never tenders, cancels, sends email or changes funds.
export async function inspectTqlShipment(quoteId: number) {
  if (!Number.isSafeInteger(quoteId) || quoteId <= 0) throw new Error("Invalid TQL quote reference.");
  const config = configuration();
  const requestHeaders = await headers();
  const response = await fetch(`${config.apiBase}/quotes/${quoteId}`, {
    headers: requestHeaders, cache: "no-store", signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error(`TQL quote lookup returned HTTP ${response.status}.`);
  const data = await response.json();
  const content = data?.content;
  if (!content || Number(content.quoteId) !== quoteId) throw new Error("TQL quote lookup did not return the requested quote.");
  const pick = (value: unknown, keys: string[]) => {
    const object = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
    return Object.fromEntries(keys.map(key => [key, ["string", "number", "boolean"].includes(typeof object[key]) ? object[key] : null]));
  };
  const stop = (value: Record<string, unknown> | undefined) => ({
    ...pick(value, ["stopName", "contactName", "contactPhone", "address1", "address2", "hoursOpen", "hoursClose", "hoursClosed", "puNumber", "deliveryPO"]),
    location: pick(value?.location, ["postalCode", "city", "state", "country"]),
  });
  const result = {
    quote: {
      ...pick(content, ["quoteId", "poNumber", "createdDate", "tenderedDate", "shipmentDate", "expirationDate", "pickLocationType", "dropLocationType"]),
      httpStatus: response.status,
      apiStatus: typeof data.statusCode === "number" ? data.statusCode : null,
      errorCount: Array.isArray(content.errors) ? content.errors.length : null,
      pickup: stop(content.pickupDetails), delivery: stop(content.deliveryDetails),
      commodities: (Array.isArray(content.quoteCommodities) ? content.quoteCommodities : []).map((item: unknown) => pick(item, ["commodityId", "freightClassCode", "nmfc", "unitTypeCode", "description", "quantity", "weight", "dimensionLength", "dimensionWidth", "dimensionHeight", "isHazmat", "isStackable"])),
      accessorials: (Array.isArray(content.accessorials) ? content.accessorials : []).filter((value: unknown) => typeof value === "string"),
      carrierPrices: (Array.isArray(content.carrierPrices) ? content.carrierPrices : []).map((item: unknown) => pick(item, ["id", "carrier", "scac", "customerRate", "serviceLevel", "serviceType", "transitDays"])),
    },
    tracking: null as Record<string, unknown> | null,
    emailDeliveryVerified: false,
  };
  const po = String(content.poNumber || "");
  if (/^\d+$/.test(po)) {
    const tracking = await fetch(`https://public.api.tql.com/tracking/${po}`, {
      headers: requestHeaders, cache: "no-store", signal: AbortSignal.timeout(12000),
    });
    if (!tracking.ok) result.tracking = { httpStatus: tracking.status };
    else {
      const body = await tracking.json();
      const record = body?.content || body;
      if (String(record?.poNumber) !== po) throw new Error("TQL tracking did not return the requested PO.");
      result.tracking = {
        httpStatus: tracking.status,
        ...pick(record, ["poNumber", "status", "firstPick", "lastDrop", "nextStop"]),
        stops: (Array.isArray(record.stopDetails) ? record.stopDetails : []).map((value: unknown) => pick(value, ["stopType", "city", "state", "zip"])),
        events: (Array.isArray(record.trackingDetails) ? record.trackingDetails : []).map((value: unknown) => pick(value, ["time", "status", "location"])),
      };
    }
  }
  return result;
}

import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/auth-server";
import { supabaseRequest } from "@/lib/supabase-server";
import { inspectTqlShipment, inspectTqlTracking, buildTqlTenderBody } from "@/lib/carriers/tql";
import type { StoredQuote } from "@/lib/carriers/shipment-types";

export const runtime = "nodejs";
export const maxDuration = 60;
const json = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAdminSession();
  if (auth.response || !auth.session) return auth.response;
  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "Invalid quote ID." }, 400);
  try {
    const response = await supabaseRequest(`saved_quotes?select=*&id=eq.${encodeURIComponent(id)}&limit=1`);
    if (!response.ok) return json({ error: "Unable to read saved quote." }, 502);
    const quote = (await response.json())[0];
    if (!quote) return json({ error: "Quote not found." }, 404);
    if (quote.provider !== "tql") return json({ error: "This quote is not a TQL shipment." }, 400);
    const tql = await inspectTqlShipment(Number(quote.provider_ref?.quoteId));
    const comparePo = new URL(_request.url).searchParams.get("comparePo");
    if (comparePo && !/^\d{1,20}$/.test(comparePo)) return json({ error: "Invalid comparison PO." }, 400);
    let preparedRequest: object | null = null;
    try { preparedRequest = buildTqlTenderBody(quote as StoredQuote); } catch { /* No reconstruction if required values are absent. */ }
    return json({
      saved: {
        quoteNumber: quote.quote_number, status: quote.status, bolNumber: quote.bol_number,
        carrierPriceId: quote.provider_ref?.carrierPriceId, route: [quote.origin_zip, quote.destination_zip],
        readyDate: quote.ready_date, price: quote.price, sender: quote.sender, receiver: quote.receiver,
        items: quote.freight_items, services: quote.services,
      },
      tql,
      preparedRequest,
      historicalTenderAudit: quote.provider_ref?.tqlTenderAudit ? JSON.parse(String(quote.provider_ref.tqlTenderAudit)) : null,
      ...(comparePo ? { comparisonTracking: await inspectTqlTracking(comparePo) } : {}),
      note: "Read-only lookup; no booking, cancellation, email or financial action was performed. Current configuration cannot prove the recipients used in an earlier tender request.",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return json({ error: /^TQL (?:quote lookup|tracking) (?:returned HTTP \d+\.|did not return the requested (?:quote|PO)\.)$/.test(message) ? message : "TQL read-only verification could not complete. No shipment or balance was changed." }, 502);
  }
}

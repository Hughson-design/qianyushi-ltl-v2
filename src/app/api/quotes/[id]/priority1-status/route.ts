import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/auth-server";
import { supabaseRequest } from "@/lib/supabase-server";
import { inspectPriority1Shipment, inspectPriority1BolDocument } from "@/lib/carriers/priority1";

export const runtime = "nodejs";
export const maxDuration = 30;
const json = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAdminSession();
  if (auth.response || !auth.session) return auth.response;
  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "Invalid quote ID." }, 400);
  try {
    const response = await supabaseRequest(`saved_quotes?select=id,quote_number,status,provider,provider_ref,origin_zip,destination_zip,ready_date,price,bol_number&id=eq.${encodeURIComponent(id)}&limit=1`);
    if (!response.ok) return json({ error: "Unable to read saved quote." }, 502);
    const quote = (await response.json())[0];
    if (!quote) return json({ error: "Quote not found." }, 404);
    if (quote.provider !== "priority1") return json({ error: "This is not a Priority1 quote." }, 400);
    return json({ saved: {
      id: quote.id, quoteNumber: quote.quote_number, status: quote.status, route: [quote.origin_zip, quote.destination_zip],
      readyDate: quote.ready_date, price: quote.price, bolNumber: quote.bol_number, carrierQuoteId: quote.provider_ref?.quoteId,
    }, priority1: await inspectPriority1Shipment(id),
      ...(new URL(_request.url).searchParams.get("document") === "true" ? { document: await inspectPriority1BolDocument(id, quote.bol_number) } : {}) });
  } catch { return json({ error: "Priority1 read-only verification could not complete. No shipment or balance was changed." }, 502); }
}

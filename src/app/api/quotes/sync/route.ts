import { NextResponse } from "next/server";
import { requireAppSession, customerFilter } from "@/lib/auth-server";
import { supabaseRequest } from "@/lib/supabase-server";
import { syncPendingBooking } from "@/lib/pending-bookings";
import type { StoredQuote } from "@/lib/carriers/shipment-types";

export const runtime = "nodejs";
export const maxDuration = 60;
const recent = new Map<string, number>();
const json = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST() {
  const auth = await requireAppSession();
  if (auth.response || !auth.session) return auth.response;
  const key = `${auth.session.userId}:${auth.session.customerId || "all"}`;
  const now = Date.now();
  if (now - (recent.get(key) || 0) < 50_000) return json({ checked: 0, throttled: true });
  if (recent.size > 1000) for (const [id, time] of recent) if (now - time > 60_000) recent.delete(id);
  recent.set(key, now);
  try {
    const response = await supabaseRequest(`saved_quotes?select=*&status=eq.booking&order=updated_at.asc&limit=5${customerFilter(auth.session)}`);
    if (!response.ok) return json({ error: "Unable to check pending shipments." }, 502);
    const quotes: StoredQuote[] = await response.json();
    const results = await Promise.allSettled(quotes.map(async quote => {
      try { return await syncPendingBooking(quote); }
      finally {
        // Rotate even failed checks so a permanently pending record cannot starve others.
        await supabaseRequest(`saved_quotes?id=eq.${encodeURIComponent(quote.id)}&status=eq.booking${customerFilter(auth.session)}`, {
          method: "PATCH", body: JSON.stringify({ updated_at: new Date().toISOString() }),
        });
      }
    }));
    return json({ checked: quotes.length, confirmed: results.filter(item => item.status === "fulfilled" && item.value === "confirmed").length });
  } catch { return json({ error: "Status check temporarily unavailable. Existing reservations remain unchanged." }, 502); }
}

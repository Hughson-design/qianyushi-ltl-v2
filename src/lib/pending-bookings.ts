import "server-only";
import { inspectPriority1Shipment } from "./carriers/priority1";
import { dispatchTqlShipment } from "./carriers/tql";
import { dispatchWwexShipment } from "./carriers/wwex";
import { priority1BookingReference } from "./booking-safety";
import { verifyShipmentProof } from "./quote-integrity";
import { supabaseRequest, supabaseRpc } from "./supabase-server";
import type { StoredQuote, ShipmentBookingResult } from "./carriers/shipment-types";

// This flow only inspects existing shipments. It never submits a new booking,
// reserves another deposit, refunds, or cancels a shipment.
export async function syncPendingBooking(quote: StoredQuote): Promise<"confirmed" | "pending" | "unverified"> {
  if (quote.status !== "booking" || quote.provider_ref?.bookingVersion !== 2 || !quote.customer_id ||
    !verifyShipmentProof(quote.provider_ref.shipmentProof, quote.id, quote.customer_id, quote.provider_ref.offerExpiresAt)) return "unverified";
  let booking: ShipmentBookingResult;
  if (quote.provider === "priority1") {
    const result = await inspectPriority1Shipment(quote.id);
    if (result.httpStatus !== 200 || result.shipments.length !== 1) return "pending";
    const shipment = result.shipments[0];
    const identifiers = shipment.shipmentIdentifiers;
    if (!identifiers.some((item: { type: string; value: string }) => item.type === "CUSTOMER_REFERENCE" && item.value === priority1BookingReference(quote.id))) return "unverified";
    const bol = identifiers.find((item: { type: string; value: string }) => item.type === "BILL_OF_LADING")?.value;
    const pickup = identifiers.find((item: { type: string; value: string }) => item.type === "PICKUP")?.value;
    if (!shipment.id || !bol) return "pending";
    const state = String(shipment.status || "").toLowerCase().replace(/[^a-z]/g, "");
    const confirmed = ["dispatched", "intransit", "delivered"].includes(state) || (!!pickup && (!state || state === "pending"));
    const bolUrl = `/api/quotes/${quote.id}/document`;
    if (!confirmed) {
      // Save existing BOL evidence without asserting pickup or touching funds.
      const saved = await supabaseRequest(`saved_quotes?id=eq.${encodeURIComponent(quote.id)}&customer_id=eq.${encodeURIComponent(quote.customer_id)}&status=eq.booking`, {
        method: "PATCH", body: JSON.stringify({
          bol_number: bol, bol_url: bolUrl, provider_shipment_id: String(shipment.id),
          provider_ref: { ...quote.provider_ref, carrierStatus: String(shipment.status || "Pending"), carrierCheckedAt: new Date().toISOString() },
        }),
      });
      if (!saved.ok) throw new Error("Unable to save pending BOL evidence");
      return "pending";
    }
    booking = { shipmentId: String(shipment.id), bolNumber: bol, pickupId: pickup || null, bolUrl, documentRef: null };
  } else if (quote.provider === "tql") {
    booking = await dispatchTqlShipment(quote, true);
  } else if (quote.provider === "wwex") {
    booking = await dispatchWwexShipment(quote, true);
  } else return "unverified";
  const result = await supabaseRpc("complete_quote_bol", {
    p_quote_id: quote.id, p_bol_number: booking.bolNumber, p_bol_url: booking.bolUrl,
    p_provider_shipment_id: booking.shipmentId, p_provider_pickup_id: booking.pickupId, p_provider_document_ref: booking.documentRef,
  });
  if (!result.ok) throw new Error("Unable to finalize confirmed shipment");
  return "confirmed";
}

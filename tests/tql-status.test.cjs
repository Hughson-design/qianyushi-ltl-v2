const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { stripTypeScriptTypes } = require('node:module');
function load(path, names, globals = {}) {
  const code = stripTypeScriptTypes(fs.readFileSync(path, 'utf8').replace(/^import .*;\r?\n/gm, '')).replace(/\bexport /g, '');
  return vm.runInNewContext(code + ';({' + names.join(',') + '})', { Request, Response, URL, URLSearchParams, AbortSignal, Date, ...globals });
}
function harness({ quoteId = 123, po = 456, trackingPo = 456, status = 200 } = {}) {
  const calls = [];
  const api = load('src/lib/carriers/tql.ts', ['inspectTqlShipment'], {
    process: { env: { TQL_CLIENT_ID: 'fixture', TQL_SUBSCRIPTION_KEY: 'fixture', TQL_USERNAME: 'fixture', TQL_PASSWORD: 'fixture', TQL_SCOPE: 'fixture' } },
    fetch: async (url, init) => {
      calls.push({ url, method: init.method || 'GET' });
      if (url.endsWith('/token')) return Response.json({ access_token: 'fixture' });
      if (url.includes('/tracking/')) return Response.json({ poNumber: trackingPo, status: 'Tendered', stopDetails: [], trackingDetails: [] });
      return Response.json({ content: { quoteId, poNumber: po, tenderedDate: '2026-12-28', pickupDetails: { stopName: 'Fixture', address1: '1 Test St', location: { postalCode: '77087', city: 'Houston', state: 'TX' } }, quoteCommodities: [{ quantity: 2, weight: 771 }], secret: 'NEVER_RETURN' }, statusCode: 200 }, { status });
    },
  });
  return { ...api, calls };
}
test('TQL verification reads quote and tracking only, preserving actual data without a mail-delivery claim', async () => {
  const h = harness(), result = await h.inspectTqlShipment(123);
  assert.equal(result.quote.pickup.location.city, 'Houston');
  assert.equal(result.quote.commodities[0].weight, 771);
  assert.equal(result.tracking.status, 'Tendered');
  assert.equal(result.emailDeliveryVerified, false);
  assert.equal(JSON.stringify(result).includes('NEVER_RETURN'), false);
  assert.equal(h.calls.filter(c => c.method !== 'GET' && !c.url.endsWith('/token')).length, 0);
  assert.ok(h.calls.every(c => !/\/tender|\/cancel/.test(c.url)));
});
test('verification rejects mismatched quote or tracking IDs and does not infer a shipment from empty PO', async () => {
  await assert.rejects(harness({ quoteId: 999 }).inspectTqlShipment(123), /requested quote/);
  await assert.rejects(harness({ trackingPo: 999 }).inspectTqlShipment(123), /requested PO/);
  const h = harness({ po: null });
  assert.equal((await h.inspectTqlShipment(123)).tracking, null);
  assert.equal(h.calls.some(c => c.url.includes('/tracking/')), false);
  await assert.rejects(harness({ status: 403 }).inspectTqlShipment(123), /HTTP 403/);
});
test('read-only endpoint blocks non-admins before accessing customer or carrier records', async () => {
  const api = load('src/app/api/quotes/[id]/tql-status/route.ts', ['GET'], {
    NextResponse: { json: (b, o) => Response.json(b, o) },
    requireAdminSession: async () => ({ response: Response.json({ error: 'Denied' }, { status: 403 }) }),
    supabaseRequest: () => { throw Error('must not read'); },
    inspectTqlShipment: () => { throw Error('must not call'); },
  });
  assert.equal((await api.GET(new Request('https://fixture'), { params: Promise.resolve({ id: '12345678-1234-1234-1234-123456789abc' }) })).status, 403);
});

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { stripTypeScriptTypes } = require('node:module');
function load(path, names, globals = {}) {
  const code = stripTypeScriptTypes(fs.readFileSync(path, 'utf8').replace(/^import .*;\r?\n/gm, '')).replace(/\bexport /g, '');
  return vm.runInNewContext(code + ';({' + names.join(',') + '})', { Request, Response, AbortSignal, ...globals });
}
test('Priority1 diagnostic only queries the exact system reference and reveals partial BOL/pickup evidence', async () => {
  const requests = [];
  const api = load('src/lib/carriers/priority1.ts', ['inspectPriority1Shipment'], {
    process: { env: { PRIORITY1_API_BASE: 'https://fixture', PRIORITY1_API_KEY: 'fixture' } },
    priority1BookingReference: () => 'QY-fixture',
    fetch: async (url, init) => { requests.push({ url, body: JSON.parse(init.body) }); return Response.json({ shipments: [{ id: 123, shipmentIdentifiers: [{ type: 'BILL_OF_LADING', value: 'fixture-bol' }], infoMessages: [{ text: 'Pickup not scheduled' }], privateField: 'never-return' }] }); },
  });
  const result = await api.inspectPriority1Shipment('fixture');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://fixture/v2/ltl/shipments/status');
  assert.deepEqual(requests[0].body, { identifierType: 'CUSTOMER_REFERENCE', identifierValue: 'QY-fixture' });
  assert.equal(result.shipments[0].shipmentIdentifiers[0].value, 'fixture-bol');
  assert.equal(result.shipments[0].infoMessages[0].text, 'Pickup not scheduled');
  assert.equal(JSON.stringify(result).includes('never-return'), false);
});
test('Priority1 diagnostic denies non-admins before customer or carrier reads', async () => {
  const api = load('src/app/api/quotes/[id]/priority1-status/route.ts', ['GET'], {
    NextResponse: { json: (b, o) => Response.json(b, o) },
    requireAdminSession: async () => ({ response: Response.json({ error: 'Denied' }, { status: 403 }) }),
    supabaseRequest: () => { throw Error('must not read'); },
    inspectPriority1Shipment: () => { throw Error('must not read'); },
  });
  assert.equal((await api.GET(new Request('https://fixture'), { params: Promise.resolve({ id: '12345678-1234-1234-1234-123456789abc' }) })).status, 403);
});

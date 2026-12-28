const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { stripTypeScriptTypes } = require('node:module');
function load(path, names, globals = {}) {
  const code = stripTypeScriptTypes(fs.readFileSync(path, 'utf8').replace(/^import .*;\r?\n/gm, '')).replace(/\bexport /g, '');
  return vm.runInNewContext(code + ';({' + names.join(',') + '})', { Response, URLSearchParams, AbortSignal, URL, Date, process: { env: {} }, ...globals });
}
const emails = load('src/lib/tql-bol-email.ts', ['tqlBolEmails']);
test('default recipients are split, deduplicated and do not accidentally include shipment contacts', () => {
  assert.deepEqual(Array.from(emails.tqlBolEmails(' ops@example.com, owner@example.com;ops@example.com\n', 'sender@example.com', 'receiver@example.com')), ['ops@example.com', 'owner@example.com']);
  assert.deepEqual(Array.from(emails.tqlBolEmails('', 'sender@example.com', 'receiver@example.com')), ['sender@example.com']);
  assert.deepEqual(Array.from(emails.tqlBolEmails('', '', 'receiver@example.com')), ['receiver@example.com']);
  assert.throws(() => emails.tqlBolEmails('', '', ''), /Add a BOL recipient email/);
  assert.throws(() => emails.tqlBolEmails('ops@example.com, invalid', 'sender@example.com'), /configuration is invalid/);
});
test('TQL tender sends each default recipient separately with empty shipper and consignee emails', async () => {
  const calls = [];
  const errors = load('src/lib/booking-errors.ts', ['NoShipmentSubmissionError', 'beforeShipmentSubmission', 'isTqlValidationRejection']);
  const api = load('src/lib/carriers/tql.ts', ['dispatchTqlShipment'], {
    ...emails, ...errors,
    process: { env: { TQL_CLIENT_ID: 'fixture', TQL_SUBSCRIPTION_KEY: 'fixture', TQL_USERNAME: 'fixture', TQL_PASSWORD: 'fixture', TQL_SCOPE: 'fixture', TQL_BOL_EMAIL: 'ops@example.com,owner@example.com' } },
    fetch: async (url, init) => {
      if (url.endsWith('/token')) return Response.json({ access_token: 'fixture' });
      if (url.endsWith('/tender')) { calls.push(JSON.parse(init.body)); return Response.json({ content: { quoteId: 1, poNumber: 12345, errors: [] }, statusCode: 201 }, { status: 201 }); }
      if (url.includes('/tracking/')) return Response.json({ poNumber: 12345, status: 'Tendered', stopDetails: [{stopType:'Pick',city:'Houston',state:'TX',zip:'77087'},{stopType:'Drop',city:'Houston',state:'TX',zip:'77087'}] });
      return Response.json({ content: { quoteId: 1, poNumber: null } });
    },
  });
  const party = { company: 'Fixture', contact: 'Fixture', phone: '5572145975', email: '', address1: '1 Test St', city: 'Houston', state: 'TX', zip: '77087' };
  const result = await api.dispatchTqlShipment({ freight_items: [], provider_ref: { quoteId: 1, carrierPriceId: 2 }, sender: party, receiver: party, ready_date: '2026-12-28', reference: 'fixture', pickup_ready_time: '09:00', pickup_close_time: '16:00' });
  assert.equal(result.bolNumber, '12345');
  assert.deepEqual(calls[0].customerEmailAddresses, ['ops@example.com', 'owner@example.com']);
  assert.equal(calls.length, 1);
});

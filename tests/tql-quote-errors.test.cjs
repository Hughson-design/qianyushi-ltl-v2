const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { stripTypeScriptTypes } = require('node:module');
function carrier(fetch) {
  const source = stripTypeScriptTypes(fs.readFileSync('src/lib/carriers/tql.ts', 'utf8').replace(/^import .*;\r?\n/gm, '')).replace(/\bexport /g, '');
  return vm.runInNewContext(source + ';({getTqlRates,tqlQuoteIssue})', { Date, URL, URLSearchParams, AbortSignal, Response, fetch, process: { env: { TQL_AUTH_MODE: 'public', TQL_CLIENT_ID: 'fixture', TQL_SUBSCRIPTION_KEY: 'fixture', TQL_USERNAME: 'fixture', TQL_PASSWORD: 'fixture', TQL_SCOPE: 'fixture' } } });
}
test('Saturday and Sunday stop before authentication or quote calls; malformed dates are distinct', async () => {
  let calls = 0;
  const api = carrier(async () => { calls++; throw Error('unexpected call'); });
  for (const readyDate of ['2026-11-28','2026-11-29']) await assert.rejects(api.getTqlRates({readyDate}), e => e.quoteIssue === 'non_business_day');
  for (const readyDate of ['2026-02-30','not a date','2026-13-01']) await assert.rejects(api.getTqlRates({readyDate}), e => e.quoteIssue === 'pickup_date');
  assert.equal(calls,0);
});
test('explicit field validation is classified without guessing from a generic HTTP 400', () => {
  const { tqlQuoteIssue } = carrier();
  assert.equal(tqlQuoteIssue({errors:{shipmentDate:['Must be a business day.']}}),'non_business_day');
  assert.equal(tqlQuoteIssue({content:{errors:['ShipmentDate must not be in the past.']}}),'pickup_date');
  assert.equal(tqlQuoteIssue({errors:{'origin.postalCode':['Invalid postal code.']}}),'location');
  assert.equal(tqlQuoteIssue({errors:[{field:'quoteCommodities[0].weight',message:'Weight must be positive.'}]}),'freight');
  assert.equal(tqlQuoteIssue({errors:{shipmentDate:['Invalid date.'], 'destination.postalCode':['Invalid ZIP.']}}),'validation');
  for (const value of [null, {}, {message:'Bad Request'}, {errors:['Internal processing error']}, {shipmentDate:'2026-11-28',message:'Something failed'}]) assert.equal(tqlQuoteIssue(value),'unknown');
});
test('weekday quote rejection carries its actual validation category and HTTP status', async () => {
  const calls=[];
  const api=carrier(async (url,init) => { calls.push(url); return url.endsWith('/token') ? Response.json({access_token:'fixture-token',expires_in:3600}) : Response.json({errors:{'destination.postalCode':['Invalid postal code.']}},{status:400}); });
  await assert.rejects(api.getTqlRates({readyDate:'2026-11-30',origin:{zip:'91710'},destination:{zip:'94553'},items:[],services:[]}),e=>e.quoteHttpStatus===400&&e.quoteIssue==='location');
  assert.equal(calls.length,2);
  assert.ok(calls.every(url=>url.startsWith('https://public.api.tql.com/')));
});

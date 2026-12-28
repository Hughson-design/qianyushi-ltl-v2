const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { stripTypeScriptTypes } = require('node:module');
const source = stripTypeScriptTypes(fs.readFileSync('src/lib/us-location.ts', 'utf8')).replace(/\bexport /g, '');
const { bookingAddress, parseUsLocation } = vm.runInNewContext(source + ';({bookingAddress,parseUsLocation})');
const postal = require('../src/data/us-postal-cities.json');
const parse = (address, zip) => JSON.parse(JSON.stringify(bookingAddress(address, zip, postal[zip])));

test('booking keeps Houston street out of city without a comma before Houston', () => {
  assert.deepEqual(parse('6216 Dixie Drive Houston, TX 77087', '77087'), {
    address1: '6216 Dixie Drive', address2: '', city: 'Houston', state: 'TX', zip: '77087',
  });
});

test('booking preserves Lewisville instead of the first ZIP city and separates Building and Suite', () => {
  for (const country of ['', ' United States', ', USA']) {
    assert.deepEqual(parse('2701 E State Hwy 121 Building 7, Suite 700 Lewisville, TX 75056' + country, '75056'), {
      address1: '2701 E State Hwy 121', address2: 'Building 7, Suite 700', city: 'Lewisville', state: 'TX', zip: '75056',
    });
  }
});

test('full state names, Chinese commas and saved address suffixes remain supported', () => {
  assert.deepEqual(parse('523 East Noble Street, Lebanon, Indiana 46052, United States', '46052'), {
    address1: '523 East Noble Street', address2: '', city: 'Lebanon', state: 'IN', zip: '46052',
  });
  assert.deepEqual(parse('13602 12th St Unit B，Chino, , CA 91710 · Saved address', '91710'), {
    address1: '13602 12th St', address2: 'Unit B', city: 'Chino', state: 'CA', zip: '91710',
  });
});

test('ZIP-only inputs leave street empty; mismatched state is rejected instead of silently changed', () => {
  assert.equal(parse('77087', '77087').address1, '');
  assert.equal(parse('', '77087').city, 'Houston');
  assert.throws(() => parse('6216 Dixie Drive, Houston, CA 77087', '77087'), /belongs to TX/);
});

test('quote and booking use the same city and preserve every street and unit identifier', () => {
  const address = '2701 E State Hwy 121 Building 7, Suite 700 Lewisville, TX 75056 United States';
  const rate = parseUsLocation(address, '75056', postal['75056']);
  const booking = parse(address, '75056');
  assert.equal(rate.city, booking.city);
  assert.equal(rate.state, booking.state);
  assert.equal([booking.address1, booking.address2].filter(Boolean).join(' '), rate.addressLine);
});

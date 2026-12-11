import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  canManageSpot,
  decodeConfigHash,
  encodeConfigHash,
  isValidFirebaseConfig,
  parseFirebaseConfigInput,
  validateSpotInput,
} from '../config-utils.js';
import { matchDistrictFromText } from '../districts.js';

test('matchDistrictFromText matches TP.HCM district names from GPS reverse geocoding', () => {
  assert.equal(matchDistrictFromText('Phường 7, Gò Vấp, Thành phố Hồ Chí Minh'), 'Gò Vấp');
  assert.equal(matchDistrictFromText('Ben Nghe Ward, District 1, Ho Chi Minh City'), 'Quận 1');
  assert.equal(matchDistrictFromText('Thành phố Thủ Đức'), 'TP. Thủ Đức');
  assert.equal(matchDistrictFromText('Quận 10, HCM'), 'Quận 10');
  assert.equal(matchDistrictFromText('Đà Lạt, Lâm Đồng'), '');
});

test('parseFirebaseConfigInput parses both Firebase Console JS snippets and JSON', () => {
  const snippet = `
    // Import the functions you need
    const firebaseConfig = {
      apiKey: "AIzaSyTestKey123",
      authDomain: "food-locket.firebaseapp.com",
      projectId: "food-locket",
      storageBucket: "food-locket.firebasestorage.app",
      messagingSenderId: "99887766",
      appId: "1:99887766:web:abcdef"
    };
  `;
  const parsed = parseFirebaseConfigInput(snippet);
  assert.equal(parsed.apiKey, 'AIzaSyTestKey123');
  assert.equal(parsed.projectId, 'food-locket');
  assert.equal(parsed.appId, '1:99887766:web:abcdef');
  assert.equal(isValidFirebaseConfig(parsed), true);

  assert.equal(parseFirebaseConfigInput('{ "apiKey": "only-one" }'), null);
});

test('encodeConfigHash and decodeConfigHash round-trip cleanly', () => {
  const original = {
    apiKey: 'AIzaSyDemo',
    authDomain: 'demo.firebaseapp.com',
    projectId: 'demo-proj',
    appId: '1:123:web:abc',
  };
  const encoded = encodeConfigHash(original);
  const decoded = decodeConfigHash(encoded);
  assert.deepEqual(decoded, original);
  assert.equal(decodeConfigHash('invalid!!!'), null);
});

test('validateSpotInput checks required fields, image format, size, and district', () => {
  assert.match(validateSpotInput({}).error, /ảnh/i);
  assert.match(validateSpotInput({ photoData: 'data:image/jpeg;base64,abc' }).error, /tên quán/i);
  assert.match(
    validateSpotInput({ photoData: 'data:image/jpeg;base64,abc', name: 'Bún bò' }).error,
    /địa chỉ/i
  );
  assert.match(
    validateSpotInput({
      photoData: 'data:image/jpeg;base64,abc',
      name: 'Bún bò',
      address: '12 Lê Lợi',
      district: 'Unknown',
    }).error,
    /Quận/i
  );

  const ok = validateSpotInput({
    photoData: 'data:image/jpeg;base64,abc',
    name: '  Bún bò Huế  ',
    address: '  12 Lê Lợi  ',
    district: 'Quận 1',
    author: '  Đức Anh ',
  });
  assert.equal(ok.error, undefined);
  assert.deepEqual(ok.data, {
    name: 'Bún bò Huế',
    address: '12 Lê Lợi',
    district: 'Quận 1',
    author: 'Đức Anh',
    photoData: 'data:image/jpeg;base64,abc',
  });
});

test('canManageSpot enforces device ownership on live spots while allowing legacy spots', () => {
  assert.equal(canManageSpot({ id: '1', ownerUid: 'uid-a' }, { isLive: true, currentUid: 'uid-a' }), true);
  assert.equal(canManageSpot({ id: '1', ownerUid: 'uid-a' }, { isLive: true, currentUid: 'uid-b' }), false);
  assert.equal(canManageSpot({ id: '1', ownerUid: 'uid-a' }, { isLive: true, currentUid: '' }), false);
  assert.equal(canManageSpot({ id: 'legacy' }, { isLive: true, currentUid: 'uid-b' }), true);
  assert.equal(canManageSpot({ id: 'demo', ownerUid: 'x' }, { isLive: false, currentUid: '' }), true);
});

test('all static entry files exist and index.html loads module app.js', () => {
  const root = new URL('..', import.meta.url).pathname;
  for (const file of ['index.html', 'app.js', 'styles.css', 'firebase-config.js', 'firestore.rules']) {
    assert.ok(fs.existsSync(path.join(root, file)), `Missing ${file}`);
  }
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /type="module" src="\.\/app\.js"/);
  assert.match(html, /capture="environment"/);
});

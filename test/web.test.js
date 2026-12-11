import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildGoogleMapsUrl,
  buildPinCredentials,
  canDeleteComment,
  canManageSpot,
  decodeConfigHash,
  dedupePlaceSuggestions,
  encodeConfigHash,
  formatPhotonSuggestion,
  getCommentPhotoPreview,
  getSpotPhotos,
  isValidFirebaseConfig,
  normalizePin,
  parseFirebaseConfigInput,
  sanitizeAvatarData,
  validateCommentInput,
  validateSpotInput,
} from '../config-utils.js';
import { matchDistrictFromText, matchWardToDistrict, resolveDistrictFromGeocode } from '../districts.js';

test('matchDistrictFromText matches TP.HCM urban and suburban district names from GPS reverse geocoding', () => {
  assert.equal(matchDistrictFromText('Phường 7, Gò Vấp, Thành phố Hồ Chí Minh'), 'Gò Vấp');
  assert.equal(matchDistrictFromText('Ben Nghe Ward, District 1, Ho Chi Minh City'), 'Quận 1');
  assert.equal(matchDistrictFromText('Thành phố Thủ Đức'), 'TP. Thủ Đức');
  assert.equal(matchDistrictFromText('Xã Nhơn Đức, Huyện Nhà Bè, TP.HCM'), 'Nhà Bè');
  assert.equal(matchDistrictFromText('Huyện Bình Chánh'), 'Bình Chánh');
  assert.equal(matchDistrictFromText('Quận 10, HCM'), 'Quận 10');
  assert.equal(matchDistrictFromText('Đà Lạt, Lâm Đồng'), '');
});

test('resolveDistrictFromGeocode maps real 2025 TP.HCM Nominatim ward responses to familiar districts', () => {
  // Real live Nominatim outputs from 2026 (post-2025 Vietnam admin reform without Quận/Huyện names)
  assert.equal(
    resolveDistrictFromGeocode({
      address: { road: 'Ngô Quang Thắm', neighbourhood: 'Ấp Nhơn Đức', city_district: 'Xã Hiệp Phước', city: 'Thành phố Hồ Chí Minh', 'ISO3166-2-lvl4': 'VN-SG' },
      lat: 10.6625,
      lng: 106.7025,
    }),
    'Nhà Bè'
  );
  assert.equal(
    resolveDistrictFromGeocode({
      address: { road: 'Đường Lý Tự Trọng', suburb: 'Phường Sài Gòn', city: 'Thành phố Hồ Chí Minh', 'ISO3166-2-lvl4': 'VN-SG' },
      lat: 10.7769,
      lng: 106.7009,
    }),
    'Quận 1'
  );
  assert.equal(
    resolveDistrictFromGeocode({
      address: { road: 'Đường Nguyễn Văn Bảo', suburb: 'Phường Hạnh Thông', city: 'Thành phố Hồ Chí Minh', 'ISO3166-2-lvl4': 'VN-SG' },
      lat: 10.8222,
      lng: 106.6875,
    }),
    'Gò Vấp'
  );
  assert.equal(
    resolveDistrictFromGeocode({
      address: { road: 'Hẻm 69/2 Nguyễn Gia Trí', suburb: 'Phường Thạnh Mỹ Tây', city: 'Thành phố Hồ Chí Minh', 'ISO3166-2-lvl4': 'VN-SG' },
      lat: 10.8038,
      lng: 106.7147,
    }),
    'Bình Thạnh'
  );
  assert.equal(
    resolveDistrictFromGeocode({
      address: { road: 'Hẻm 356 Võ Văn Ngân', suburb: 'Phường Thủ Đức', city: 'Thành phố Hồ Chí Minh', 'ISO3166-2-lvl4': 'VN-SG' },
      lat: 10.8494,
      lng: 106.7717,
    }),
    'TP. Thủ Đức'
  );
  // Ambiguous ward prefixes: Phú Thọ (Q.11) vs Phú Thọ Hòa (Tân Phú); Tân Sơn (Tân Bình) vs Tân Sơn Nhì (Tân Phú)
  assert.equal(matchWardToDistrict('Phường Phú Thọ Hòa'), 'Tân Phú');
  assert.equal(matchWardToDistrict('Phường Phú Thọ'), 'Quận 11');
  assert.equal(matchWardToDistrict('Phường Tân Sơn'), 'Tân Bình');
  assert.equal(matchWardToDistrict('Phường Tân Sơn Nhì'), 'Tân Phú');
  // Outside TP.HCM -> Khu vực khác
  assert.equal(
    resolveDistrictFromGeocode({
      address: { city: 'Thành phố Đà Lạt', state: 'Tỉnh Lâm Đồng' },
      lat: 11.9404,
      lng: 108.4583,
    }),
    'Khu vực khác'
  );
});

test('buildGoogleMapsUrl prioritizes exact GPS coordinates, direct Maps links, and clean street queries', () => {
  // 1. Exact GPS coordinates
  assert.equal(
    buildGoogleMapsUrl({
      name: 'Test',
      address: 'Hẻm 1991/8 Lê Văn Lương',
      district: 'Nhà Bè',
      lat: 10.671234,
      lng: 106.704321,
    }),
    'https://www.google.com/maps/search/?api=1&query=10.671234,106.704321'
  );

  // 2. Direct Google Maps URL pasted in address
  assert.equal(
    buildGoogleMapsUrl({
      name: 'Quán phở',
      address: 'https://maps.app.goo.gl/abc123XYZ',
      district: 'Quận 1',
    }),
    'https://maps.app.goo.gl/abc123XYZ'
  );

  // 3. Normal street address (excludes arbitrary spot name so Maps finds the address)
  assert.equal(
    decodeURIComponent(
      buildGoogleMapsUrl({
        name: 'Quán ngon xỉu',
        address: '123 Nguyễn Trãi, P. Bến Thành',
        district: 'Quận 1',
      })
    ),
    'https://www.google.com/maps/search/?api=1&query=123 Nguyễn Trãi, P. Bến Thành, Quận 1, TP. Hồ Chí Minh'
  );

  // 4. Rural address should not be broken by a conflicting urban Quận tag
  assert.equal(
    decodeURIComponent(
      buildGoogleMapsUrl({
        name: 'Test',
        address: 'Hẻm 1991/8 Lê Văn Lương, Ấp Nhơn Hòa',
        district: 'Quận 1',
      })
    ),
    'https://www.google.com/maps/search/?api=1&query=Hẻm 1991/8 Lê Văn Lương, Ấp Nhơn Hòa, TP. Hồ Chí Minh'
  );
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

  const multi = validateSpotInput({
    photos: [
      'data:image/jpeg;base64,img1',
      'data:image/jpeg;base64,img2',
      'data:image/jpeg;base64,img3',
    ],
    name: 'Ốc Đào',
    note: '  Nên gọi ốc hương rang muối + càng ghẹ  ',
    address: '212B Nguyễn Trãi',
    district: 'Quận 1',
    author: 'Đức Anh',
  });
  assert.equal(multi.error, undefined);
  assert.equal(multi.data.note, 'Nên gọi ốc hương rang muối + càng ghẹ');
  assert.equal(multi.data.photoData, 'data:image/jpeg;base64,img1');
  assert.deepEqual(multi.data.extraPhotos, [
    'data:image/jpeg;base64,img2',
    'data:image/jpeg;base64,img3',
  ]);
  assert.deepEqual(getSpotPhotos(multi.data), [
    'data:image/jpeg;base64,img1',
    'data:image/jpeg;base64,img2',
    'data:image/jpeg;base64,img3',
  ]);

  const tooMany = validateSpotInput({
    photos: [
      'data:image/jpeg;base64,1',
      'data:image/jpeg;base64,2',
      'data:image/jpeg;base64,3',
      'data:image/jpeg;base64,4',
      'data:image/jpeg;base64,5',
    ],
    name: 'Test',
    address: '12 Lê Lợi',
    district: 'Quận 1',
  });
  assert.match(tooMany.error, /tối đa 4 ảnh/i);
});

test('canManageSpot enforces device ownership on live spots while allowing legacy spots', () => {
  assert.equal(canManageSpot({ id: '1', ownerUid: 'uid-a' }, { isLive: true, currentUid: 'uid-a' }), true);
  assert.equal(canManageSpot({ id: '1', ownerUid: 'uid-a' }, { isLive: true, currentUid: 'uid-b' }), false);
  assert.equal(canManageSpot({ id: '1', ownerUid: 'uid-a' }, { isLive: true, currentUid: '' }), false);
  assert.equal(canManageSpot({ id: 'legacy' }, { isLive: true, currentUid: 'uid-b' }), true);
  assert.equal(canManageSpot({ id: 'demo', ownerUid: 'x' }, { isLive: false, currentUid: '' }), true);
});

test('validateCommentInput and canDeleteComment enforce validation and ownership', () => {
  assert.match(validateCommentInput({}).error, /bài viết/i);
  assert.match(validateCommentInput({ spotId: 's1', text: '   ' }).error, /nội dung/i);

  const photoOnly = validateCommentInput({
    spotId: 's1',
    text: '',
    photoData: 'data:image/jpeg;base64,commentimg',
    author: 'Minh',
  });
  assert.equal(photoOnly.error, undefined);
  assert.equal(photoOnly.data.text, '📷');
  assert.equal(photoOnly.data.photoData, 'data:image/jpeg;base64,commentimg');

  const ok = validateCommentInput({
    spotId: 's1',
    text: '  Quán này ngon xỉu!  ',
    author: '  An ',
    authorAvatar: 'data:image/jpeg;base64,tinyavatar',
  });
  assert.equal(ok.error, undefined);
  assert.deepEqual(ok.data, {
    spotId: 's1',
    text: 'Quán này ngon xỉu!',
    author: 'An',
    authorAvatar: 'data:image/jpeg;base64,tinyavatar',
  });

  assert.equal(sanitizeAvatarData('data:image/jpeg;base64,ok'), 'data:image/jpeg;base64,ok');
  assert.equal(sanitizeAvatarData('javascript:alert(1)'), '');
  assert.equal(sanitizeAvatarData(`data:image/jpeg;base64,${'a'.repeat(30000)}`), '');

  assert.equal(canDeleteComment({ ownerUid: 'u1' }, { isLive: true, currentUid: 'u1' }), true);
  assert.equal(canDeleteComment({ ownerUid: 'u1' }, { isLive: true, currentUid: 'u2' }), false);
  assert.equal(canDeleteComment({ ownerUid: '' }, { isLive: true, currentUid: 'u1' }), false);
  assert.equal(canDeleteComment({ ownerUid: 'demo' }, { isLive: false, currentUid: '' }), true);

  // Feed corner preview: max 3 newest comment photos + extra count
  const emptyPreview = getCommentPhotoPreview([{ text: 'Ngon quá' }]);
  assert.deepEqual(emptyPreview, { items: [], total: 0, extraCount: 0 });

  const fivePhotoComments = [
    { id: 'c1', text: 'text only' },
    { id: 'c2', photoData: 'data:image/jpeg;base64,p1' },
    { id: 'c3', photoData: 'data:image/jpeg;base64,p2' },
    { id: 'c4', photoData: 'data:image/jpeg;base64,p3' },
    { id: 'c5', photoData: 'data:image/jpeg;base64,p4' },
    { id: 'c6', photoData: 'data:image/jpeg;base64,p5' },
  ];
  const preview = getCommentPhotoPreview(fivePhotoComments, 3);
  assert.equal(preview.total, 5);
  assert.equal(preview.extraCount, 2);
  assert.deepEqual(
    preview.items.map((c) => c.id),
    ['c6', 'c5', 'c4']
  );
});

test('formatPhotonSuggestion and dedupePlaceSuggestions normalize places and auto-resolve TP.HCM districts', () => {
  const s1 = formatPhotonSuggestion({
    geometry: { coordinates: [106.6927189, 10.7713922] },
    properties: {
      name: 'Bánh Mì Huỳnh Hoa',
      housenumber: '26',
      street: 'Đường Lê Thị Riêng',
      district: 'Bến Thành',
      city: 'Ho Chi Minh City',
    },
  });
  assert.equal(s1.name, 'Bánh Mì Huỳnh Hoa');
  assert.equal(s1.address, '26 Đường Lê Thị Riêng, Bến Thành');
  assert.equal(s1.district, 'Quận 1');
  assert.equal(s1.lat, 10.771392);
  assert.equal(s1.lng, 106.692719);

  const s1Dup = formatPhotonSuggestion({
    geometry: { coordinates: [106.692371, 10.7714689] },
    properties: {
      name: 'Bánh Mì Huynh Hoa',
      housenumber: '26',
      street: 'Đường Lê Thị Riêng',
      district: 'Bến Thành',
      city: 'Thành phố Hồ Chí Minh',
    },
  });

  const s2 = formatPhotonSuggestion({
    geometry: { coordinates: [106.6893777, 10.7897734] },
    properties: {
      name: 'Phở Hòa Pasteur',
      street: 'Đường Pasteur',
      district: 'Xuân Hòa',
      city: 'Thành phố Hồ Chí Minh',
    },
  });
  assert.equal(s2.district, 'Quận 3');

  const deduped = dedupePlaceSuggestions([s1, s1Dup, s2]);
  assert.equal(deduped.length, 2);
  assert.equal(deduped[0].name, 'Bánh Mì Huỳnh Hoa');
  assert.equal(deduped[1].name, 'Phở Hòa Pasteur');
});

test('normalizePin and buildPinCredentials preserve leading zeros and reject invalid PINs', () => {
  assert.equal(normalizePin('0007'), '0007');
  assert.equal(normalizePin('1996'), '1996');
  assert.equal(normalizePin('123'), '');
  assert.equal(normalizePin('abcd'), '');
  assert.deepEqual(buildPinCredentials('0042'), {
    pin: '0042',
    email: 'pin0042@foodlocket.app',
    password: 'fl-pin-0042-account',
  });
  assert.equal(buildPinCredentials('12'), null);
});

test('all static entry files exist, index.html has valid unique structure and hides technical Firebase UI', () => {
  const root = new URL('..', import.meta.url).pathname;
  for (const file of [
    'index.html',
    'app.js',
    'styles.css',
    'firebase-config.js',
    'firestore.rules',
    'manifest.json',
    'icon-180.png',
    'icon-512.png',
    'apple-touch-icon.png',
  ]) {
    assert.ok(fs.existsSync(path.join(root, file)), `Missing ${file}`);
  }
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /type="module" src="\.\/app\.js(?:\?v=\d+)?"/);
  assert.match(html, /name="apple-mobile-web-app-title" content="Food Locket"/);
  assert.match(html, /rel="apple-touch-icon"/);
  assert.match(html, /rel="manifest"/);
  assert.match(html, /capture="environment"/);
  assert.doesNotMatch(html, /firebase|firestore|firebaseConfig/i);
  assert.equal((html.match(/<head>/g) || []).length, 1);
  assert.equal((html.match(/<\/head>/g) || []).length, 1);
  assert.equal((html.match(/<body>/g) || []).length, 1);
  assert.equal((html.match(/<\/body>/g) || []).length, 1);
  assert.equal((html.match(/<script\b/g) || []).length, 1);
  assert.equal((html.match(/class="photo-bar"/g) || []).length, 1);
  assert.equal((html.match(/id="districtSelect"/g) || []).length, 1);
  assert.equal((html.match(/id="districtChips"/g) || []).length, 0);
  assert.equal((html.match(/<div\b/g) || []).length, (html.match(/<\/div>/g) || []).length);

  // Ensure every id="..." in index.html is globally unique
  const idCounts = new Map();
  for (const [, id] of html.matchAll(/\bid="([^"]+)"/g)) {
    idCounts.set(id, (idCounts.get(id) || 0) + 1);
  }
  const duplicateIds = [...idCounts.entries()].filter(([, count]) => count > 1);
  assert.deepEqual(duplicateIds, [], `Duplicate IDs in index.html: ${JSON.stringify(duplicateIds)}`);

  // Ensure every getElementById referenced by app.js exists in index.html
  const appJs = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  for (const [, id] of appJs.matchAll(/document\.getElementById\(['"]([^'"]+)['"]\)/g)) {
    assert.ok(idCounts.has(id), `app.js references missing HTML id="${id}"`);
  }
  assert.match(appJs, /Đang tải/);
  assert.match(appJs, /Đăng quán thành công!/);
});

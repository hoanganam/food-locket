import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildGoogleMapsUrl,
  buildLatestPhotoStories,
  buildNotificationPayloads,
  buildPinCredentials,
  calcDistanceKm,
  canDeleteComment,
  canManageSpot,
  decodeConfigHash,
  dedupePlaceSuggestions,
  encodeConfigHash,
  extractMentionsFromText,
  filterMentionCandidates,
  formatDistanceLabel,
  formatPhotonSuggestion,
  formatTopbarNotifSummary,
  getActiveMentionQuery,
  getCommentPhotoPreview,
  getRatingReaction,
  getSpotPhotos,
  isValidFirebaseConfig,
  normalizePin,
  parseFirebaseConfigInput,
  rankSpotsForEatToday,
  resolvePhotoFrameAspect,
  sanitizeAvatarData,
  sanitizeRatingsMap,
  summarizeSpotRatings,
  tokenizeCommentMentions,
  validateCommentInput,
  validateSpotInput,
} from '../config-utils.js';
import { matchDistrictFromText, matchWardToDistrict, resolveDistrictFromGeocode } from '../districts.js';
import { findNearbyRestaurants, pickDailyRestaurant } from '../restaurant-discovery.js';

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

test('mention autocomplete, extraction, highlighting, and notification payloads work for Vietnamese names', () => {
  const profiles = [
    { pin: '2110', name: 'Đức Anh', avatar: '' },
    { pin: '1710', name: 'Tên gì hỏi chi', avatar: '' },
    { pin: '0009', name: 'Minh', avatar: '' },
  ];

  // Active @mention query detection
  assert.deepEqual(getActiveMentionQuery('Rủ @duc', 7), { query: 'duc', startIndex: 3, endIndex: 7 });
  assert.deepEqual(getActiveMentionQuery('@', 1), { query: '', startIndex: 0, endIndex: 1 });
  assert.equal(getActiveMentionQuery('email@domain.com', 16), null);

  // Diacritic-insensitive member filtering excluding self
  const matched = filterMentionCandidates(profiles, 'duc', { excludePin: '1710' });
  assert.deepEqual(
    matched.map((p) => p.pin),
    ['2110']
  );

  // Extracting mentions from comment text
  const extracted = extractMentionsFromText(
    'Đi ăn lại nha @Đức Anh với @Minh!',
    [],
    profiles
  );
  assert.deepEqual(extracted.pins, ['2110', '0009']);
  assert.deepEqual(extracted.names, ['Đức Anh', 'Minh']);

  // Safe mention tokenizing
  const tokens = tokenizeCommentMentions('Rủ @Đức Anh đi ăn với @Minh nha', extracted.names);
  assert.deepEqual(tokens, [
    { text: 'Rủ ', isMention: false },
    { text: '@Đức Anh', isMention: true },
    { text: ' đi ăn với ', isMention: false },
    { text: '@Minh', isMention: true },
    { text: ' nha', isMention: false },
  ]);

  // Notification payloads: like (deterministic docId, skips self-like)
  const likeSelf = buildNotificationPayloads({
    type: 'like',
    actor: { pin: '2110', name: 'Đức Anh', uid: 'u-2110' },
    spot: { id: 'spot-1', name: 'Phở Lý Quốc Sư', authorPin: '2110' },
  });
  assert.equal(likeSelf.length, 0);

  const likeOther = buildNotificationPayloads({
    type: 'like',
    actor: { pin: '1710', name: 'Tên gì hỏi chi', uid: 'u-1710' },
    spot: { id: 'spot-1', name: 'Phở Lý Quốc Sư', authorPin: '2110' },
  });
  assert.equal(likeOther.length, 1);
  assert.equal(likeOther[0].docId, 'like_spot-1_1710');
  assert.equal(likeOther[0].data.toPin, '2110');
  assert.equal(likeOther[0].data.type, 'like');

  // Notification payloads: comment tagging post owner deduplicates into 1 mention notif (no double alert)
  const commentWithTag = buildNotificationPayloads({
    type: 'comment',
    actor: { pin: '1710', name: 'Tên gì hỏi chi', uid: 'u-1710' },
    spot: { id: 'spot-1', name: 'Phở Lý Quốc Sư', authorPin: '2110' },
    commentText: '@Đức Anh @Minh đi ăn lại nha',
    mentionedPins: ['2110', '0009', '1710'],
  });
  assert.equal(commentWithTag.length, 2);
  assert.deepEqual(
    commentWithTag.map((n) => [n.data.toPin, n.data.type]),
    [
      ['2110', 'mention'],
      ['0009', 'mention'],
    ]
  );

  // Regular comment notifies post owner with type 'comment'
  const commentPlain = buildNotificationPayloads({
    type: 'comment',
    actor: { pin: '0009', name: 'Minh', uid: 'u-0009' },
    spot: { id: 'spot-1', name: 'Phở Lý Quốc Sư', authorPin: '2110' },
    commentText: '📷',
    commentHasPhoto: true,
    mentionedPins: [],
  });
  assert.equal(commentPlain.length, 1);
  assert.equal(commentPlain[0].data.type, 'comment');
  assert.equal(commentPlain[0].data.text, 'Đã gửi 1 ảnh');

  // Compact topbar Dynamic Island notification pill summaries
  assert.deepEqual(
    formatTopbarNotifSummary({ type: 'like', spotName: 'Hadilao' }, 'cục hoa lê'),
    { text: 'cục hoa lê thích Hadilao', icon: '♥', kind: 'like' }
  );
  assert.deepEqual(
    formatTopbarNotifSummary({ type: 'mention', spotName: 'Phở Lý Quốc Sư' }, 'Minh'),
    { text: 'Minh tag bạn · Phở Lý Quốc Sư', icon: '@', kind: 'mention' }
  );
  assert.deepEqual(
    formatTopbarNotifSummary({ type: 'comment', text: 'Đã gửi 1 ảnh', spotName: 'Hadilao' }, 'Minh'),
    { text: 'Minh gửi ảnh · Hadilao', icon: '📷', kind: 'comment' }
  );
  assert.deepEqual(
    formatTopbarNotifSummary({ type: 'comment', text: 'Quán này ngon xỉu', spotName: 'Hadilao' }, 'Minh'),
    { text: 'Minh: Quán này ngon xỉu', icon: '💬', kind: 'comment' }
  );
});

test('rankSpotsForEatToday ranks nearest spots first using GPS pin or district centroid fallback', () => {
  const userInNhaBe = { lat: 10.676, lng: 106.725 };
  const spots = [
    { id: 'q1', name: 'Phở Hòa', district: 'Quận 1', photoData: 'data:image/jpeg;base64,a', createdAtMs: 300 },
    { id: 'nb', name: 'Phở Lý Quốc Sư', district: 'Nhà Bè', lat: 10.678, lng: 106.724, photoData: 'data:image/jpeg;base64,b', createdAtMs: 100 },
    { id: 'q7', name: 'Hadilao', district: 'Quận 7', photoData: 'data:image/jpeg;base64,c', createdAtMs: 200 },
  ];

  const ranked = rankSpotsForEatToday(spots, userInNhaBe);
  assert.deepEqual(
    ranked.map((r) => r.spot.id),
    ['nb', 'q7', 'q1']
  );
  assert.equal(ranked[0].approx, false);
  assert.equal(ranked[1].approx, true);
  assert.match(ranked[0].distanceLabel, /^\d+ m$/);
  assert.match(ranked[1].distanceLabel, /^~\d+(\.\d)? km$/);
  assert.ok(calcDistanceKm(10.676, 106.725, 10.678, 106.724) < 0.5);
  assert.equal(formatDistanceLabel(0.32), '300 m');
  assert.equal(formatDistanceLabel(2.46, { approx: true }), '~2.5 km');
});

test('buildLatestPhotoStories merges latest post photos and comment photos newest-first', () => {
  const spots = [
    {
      id: 's1',
      name: 'Hadilao',
      district: 'Quận 7',
      photoData: 'data:image/jpeg;base64,s1a',
      extraPhotos: ['data:image/jpeg;base64,s1b'],
      createdAtMs: 1000,
    },
    {
      id: 's2',
      name: 'Phở Lý Quốc Sư',
      district: 'Nhà Bè',
      photoData: 'data:image/jpeg;base64,s2a',
      createdAtMs: 2000,
    },
  ];
  const comments = [
    { id: 'c1', spotId: 's1', text: 'text only', createdAtMs: 5000 },
    { id: 'c2', spotId: 's1', text: 'Nước lẩu ngon!', photoData: 'data:image/jpeg;base64,c2p', createdAtMs: 3000 },
  ];

  const stories = buildLatestPhotoStories(spots, comments, { maxItems: 10 });
  assert.equal(stories.length, 4);
  assert.deepEqual(
    stories.map((s) => s.photoUrl),
    [
      'data:image/jpeg;base64,c2p',
      'data:image/jpeg;base64,s2a',
      'data:image/jpeg;base64,s1a',
      'data:image/jpeg;base64,s1b',
    ]
  );
  assert.equal(stories[0].isCommentPhoto, true);
  assert.equal(stories[0].spot.name, 'Hadilao');
  assert.equal(stories[1].isCommentPhoto, false);

  // Adaptive photo frame aspect ratios: 4/5 portrait, 5/4 landscape, 1/1 square
  assert.equal(resolvePhotoFrameAspect(900, 1200), '4 / 5');
  assert.equal(resolvePhotoFrameAspect(1080, 1920), '4 / 5');
  assert.equal(resolvePhotoFrameAspect(1600, 1200), '5 / 4');
  assert.equal(resolvePhotoFrameAspect(1920, 1080), '5 / 4');
  assert.equal(resolvePhotoFrameAspect(1000, 1000), '1 / 1');
  assert.equal(resolvePhotoFrameAspect(0, 0), '1 / 1');

  // Star rating sanitization, aggregation, and playful reactions
  assert.deepEqual(sanitizeRatingsMap({ s1: 5, s2: 0, s3: 6, s4: '4' }), { s1: 5, s4: 4 });
  assert.match(getRatingReaction(5), /Đỉnh nóc/i);
  assert.match(getRatingReaction(1), /Né gấp/i);

  const profiles = new Map([
    ['2110', { pin: '2110', name: 'Đức Anh', ratings: { s1: 4 } }],
    ['1710', { pin: '1710', name: 'Kitty Lê', ratings: { s1: 5 } }],
  ]);
  const summary = summarizeSpotRatings('s1', profiles, '2110', { s1: 5 });
  assert.equal(summary.count, 2);
  assert.equal(summary.avgText, '5.0');
  assert.equal(summary.ownScore, 5);
  assert.equal(summary.voters.length, 2);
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
  assert.match(html, /fonts\.googleapis\.com\/css2\?family=Inter/);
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
  assert.equal((html.match(/id="notifTopBtn"/g) || []).length, 1);
  assert.equal((html.match(/id="topbarNotifPill"/g) || []).length, 1);
  assert.equal((html.match(/id="notifModal"/g) || []).length, 1);
  assert.equal((html.match(/id="eatTodayModal"/g) || []).length, 1);
  assert.equal((html.match(/id="storyViewerModal"/g) || []).length, 1);
  assert.equal((html.match(/id="mentionMenu"/g) || []).length, 1);
  assert.equal((html.match(/id="shareTopBtn"/g) || []).length, 0);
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

test('discovery keeps the ten nearest restaurants within 3 km and marks district distances approximate', () => {
  const center = { lat: 10.7757, lng: 106.7004 };
  const nearby = Array.from({ length: 12 }, (_, index) => ({
    name: `Quán ${index}`,
    lat: center.lat + index * 0.001,
    lng: center.lng,
  }));
  const outside = { name: 'Ngoài bán kính', lat: center.lat + 0.04, lng: center.lng };

  const results = findNearbyRestaurants([outside, ...nearby.reverse()], center, { approximate: true });
  assert.equal(results.length, 10);
  assert.equal(results[0].place.name, 'Quán 0');
  assert.equal(results[9].place.name, 'Quán 9');
  assert.match(results[0].distanceLabel, /^~/);
  assert.deepEqual(findNearbyRestaurants([outside], center), []);
  assert.equal(findNearbyRestaurants([outside], center, { radiusKm: 8 })[0].place, outside);
  assert.deepEqual(findNearbyRestaurants(nearby, null), []);
});

test('the daily wall recommendation stays stable on the same local day and rotates the next day', () => {
  const restaurants = [{ name: 'Quán A' }, { name: 'Quán B' }, { name: 'Quán C' }];
  const morning = pickDailyRestaurant(restaurants, new Date(2026, 11, 11, 0, 1));
  assert.equal(morning, pickDailyRestaurant(restaurants, new Date(2026, 11, 11, 23, 59)));
  assert.notEqual(morning, pickDailyRestaurant(restaurants, new Date(2026, 11, 12, 0, 1)));
  assert.equal(pickDailyRestaurant([]), null);
});

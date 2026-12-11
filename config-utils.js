import {
  matchDistrictFromText,
  resolveDistrictFromGeocode,
  VALID_DISTRICT_VALUES,
} from './districts.js';

const CONFIG_KEYS = [
  'apiKey',
  'authDomain',
  'projectId',
  'storageBucket',
  'messagingSenderId',
  'appId',
];

const MAX_PHOTO_DATA_LENGTH = 340_000;
const MAX_COMMENT_PHOTO_LENGTH = 220_000;
const MAX_TOTAL_PHOTOS_LENGTH = 820_000;
const MAX_AVATAR_DATA_LENGTH = 25_000;
export const MAX_PHOTOS_PER_SPOT = 4;

/** Return normalized array of valid photo data URLs for a spot (1..4 photos). */
export function getSpotPhotos(spot) {
  if (!spot) return [];
  const raw = [];
  if (typeof spot.photoData === 'string' && spot.photoData.startsWith('data:image/')) {
    raw.push(spot.photoData);
  }
  if (Array.isArray(spot.extraPhotos)) {
    for (const p of spot.extraPhotos) {
      if (typeof p === 'string' && p.startsWith('data:image/')) {
        raw.push(p);
      }
    }
  }
  return raw.slice(0, MAX_PHOTOS_PER_SPOT);
}

/** Normalize and validate a 4-digit account PIN string (preserving leading zeros). */
export function normalizePin(raw) {
  const digits = String(raw || '').replace(/\D/g, '').slice(0, 4);
  return /^\d{4}$/.test(digits) ? digits : '';
}

/** Build deterministic internal auth credentials for a 4-digit PIN account. */
export function buildPinCredentials(rawPin) {
  const pin = normalizePin(rawPin);
  if (!pin) return null;
  return {
    pin,
    email: `pin${pin}@foodlocket.app`,
    password: `fl-pin-${pin}-account`,
  };
}

/** Validate an optional profile avatar data URL (small square image). */
export function sanitizeAvatarData(avatarData) {
  const clean = String(avatarData || '').trim();
  if (!clean || !clean.startsWith('data:image/') || clean.length > MAX_AVATAR_DATA_LENGTH) {
    return '';
  }
  return clean;
}

/** Check whether a Firebase config object has the required fields to initialize Firestore. */
export function isValidFirebaseConfig(cfg) {
  return Boolean(
    cfg &&
      typeof cfg === 'object' &&
      String(cfg.apiKey || '').trim() &&
      String(cfg.projectId || '').trim() &&
      String(cfg.appId || '').trim()
  );
}

/** Parse either JSON or a Firebase Console JS snippet without using eval. */
export function parseFirebaseConfigInput(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;

  try {
    const parsed = JSON.parse(text);
    if (isValidFirebaseConfig(parsed)) {
      return pickConfigKeys(parsed);
    }
  } catch {
    // Fall through to JS snippet regex extraction
  }

  const extracted = {};
  for (const key of CONFIG_KEYS) {
    const re = new RegExp(`["']?${key}["']?\\s*:\\s*["']([^"']+)["']`);
    const match = text.match(re);
    if (match?.[1]) {
      extracted[key] = match[1].trim();
    }
  }

  return isValidFirebaseConfig(extracted) ? extracted : null;
}

function pickConfigKeys(obj) {
  const out = {};
  for (const key of CONFIG_KEYS) {
    if (obj[key]) out[key] = String(obj[key]).trim();
  }
  return out;
}

/** Encode a Firebase config into a URL-safe base64 token for easy phone sharing. */
export function encodeConfigHash(cfg) {
  const json = JSON.stringify(pickConfigKeys(cfg));
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Decode a URL-safe base64 token from #cfg=... back into a Firebase config object. */
export function decodeConfigHash(token) {
  const clean = String(token || '').trim();
  if (!clean) return null;
  try {
    const base64 = clean.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(base64);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json);
    return isValidFirebaseConfig(parsed) ? pickConfigKeys(parsed) : null;
  } catch {
    return null;
  }
}

/** Validate a Food Locket spot payload before writing to Firestore. */
export function validateSpotInput({
  name,
  note,
  address,
  district,
  photoData,
  photos,
  author,
  authorPin,
  authorAvatar,
  lat,
  lng,
}) {
  const cleanName = String(name || '').trim().slice(0, 120);
  const cleanNote = String(note || '').trim().slice(0, 160);
  const cleanAddress = String(address || '').trim().slice(0, 240);
  const cleanDistrict = String(district || '').trim();
  const cleanAuthor = String(author || '').trim().slice(0, 40) || 'Ẩn danh';
  const cleanPin = normalizePin(authorPin);
  const cleanAvatar = sanitizeAvatarData(authorAvatar);

  const rawPhotos = Array.isArray(photos)
    ? photos.map((p) => String(p || '').trim()).filter(Boolean)
    : photoData
      ? [String(photoData).trim()]
      : [];

  if (!rawPhotos.length || !rawPhotos.every((p) => p.startsWith('data:image/'))) {
    return { error: 'Bạn nhớ chụp hoặc chọn ít nhất 1 tấm ảnh quán / món ăn nhé.' };
  }
  if (rawPhotos.length > MAX_PHOTOS_PER_SPOT) {
    return { error: `Mỗi bài tối đa ${MAX_PHOTOS_PER_SPOT} ảnh thôi nhé.` };
  }
  if (rawPhotos.some((p) => p.length > MAX_PHOTO_DATA_LENGTH)) {
    return { error: 'Có ảnh hơi nặng, bạn chụp lại giúp mình nhé.' };
  }
  const totalLen = rawPhotos.reduce((sum, p) => sum + p.length, 0);
  if (totalLen > MAX_TOTAL_PHOTOS_LENGTH) {
    return { error: 'Tổng dung lượng ảnh hơi lớn, bạn bớt 1 ảnh hoặc chụp lại nhé.' };
  }
  if (!cleanName) {
    return { error: 'Bạn nhập tên quán hoặc món ngon nhé.' };
  }
  if (!cleanAddress) {
    return { error: 'Bạn nhập địa chỉ quán để bạn bè tìm tới nhé.' };
  }
  if (!VALID_DISTRICT_VALUES.has(cleanDistrict)) {
    return { error: 'Bạn chọn Quận của quán nhé.' };
  }

  const data = {
    name: cleanName,
    address: cleanAddress,
    district: cleanDistrict,
    author: cleanAuthor,
    photoData: rawPhotos[0],
  };

  if (cleanNote) {
    data.note = cleanNote;
  }

  if (rawPhotos.length > 1) {
    data.extraPhotos = rawPhotos.slice(1);
  }

  if (cleanAvatar) {
    data.authorAvatar = cleanAvatar;
  }

  if (cleanPin) {
    data.authorPin = cleanPin;
  }

  if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
    data.lat = Number(lat.toFixed(6));
    data.lng = Number(lng.toFixed(6));
  }

  return { data };
}

/** Build a reliable Google Maps URL prioritizing exact GPS coordinates or direct Maps links. */
export function buildGoogleMapsUrl(spot) {
  const lat = Number(spot?.lat);
  const lng = Number(spot?.lng);
  if (
    spot?.lat != null &&
    spot?.lng != null &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180
  ) {
    return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
  }

  const address = String(spot?.address || '').trim();
  const directUrlMatch = address.match(
    /https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps|(?:www\.)?google\.com\/maps|maps\.google\.com)\S*/i
  );
  if (directUrlMatch) {
    return directUrlMatch[0];
  }

  const district = String(spot?.district || '').trim();
  const addressLower = address.toLowerCase();
  const addressDistrict = matchDistrictFromText(address);
  const hasRuralUnit = /(?:^|[\s,])(?:ấp|xã|huyện|thị trấn)\s/i.test(address);
  const isUrbanDistrict = /^quận\s/i.test(district);

  const parts = [];
  if (address) parts.push(address);

  // Append district only when it won't contradict an address already naming a rural commune or another district
  const shouldIncludeDistrict =
    district &&
    district !== 'Khu vực khác' &&
    !addressLower.includes(district.toLowerCase()) &&
    (!addressDistrict || addressDistrict === district) &&
    !(hasRuralUnit && isUrbanDistrict);

  if (shouldIncludeDistrict) {
    parts.push(district);
  }

  const hasCity = /hồ chí minh|ho chi minh|tp\.?\s*hcm|sài gòn|saigon/i.test(addressLower);
  if (district !== 'Khu vực khác' && !hasCity) {
    parts.push('TP. Hồ Chí Minh');
  }

  const queryText = parts.join(', ') || String(spot?.name || '').trim();
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(queryText)}`;
}

/** Determine whether the current device/session can edit or delete a spot. */
export function canManageSpot(spot, { isLive, currentUid }) {
  if (!spot) return false;
  if (!isLive) return true;
  if (!spot.ownerUid) return true;
  return Boolean(currentUid && spot.ownerUid === currentUid);
}

/** Validate a comment payload before writing to Firestore. */
export function validateCommentInput({
  spotId,
  text,
  photoData,
  author,
  authorPin,
  authorAvatar,
}) {
  const cleanSpotId = String(spotId || '').trim().slice(0, 128);
  const cleanText = String(text || '').trim().slice(0, 300);
  const cleanPhoto = String(photoData || '').trim();
  const cleanAuthor = String(author || '').trim().slice(0, 40) || 'Bạn ẩn danh';
  const cleanPin = normalizePin(authorPin);
  const cleanAvatar = sanitizeAvatarData(authorAvatar);

  if (!cleanSpotId) {
    return { error: 'Không tìm thấy bài viết để bình luận.' };
  }
  if (cleanPhoto && (!cleanPhoto.startsWith('data:image/') || cleanPhoto.length > MAX_COMMENT_PHOTO_LENGTH)) {
    return { error: 'Ảnh bình luận không hợp lệ hoặc quá lớn, bạn thử chọn ảnh khác nhé.' };
  }
  if (!cleanText && !cleanPhoto) {
    return { error: 'Bạn nhập nội dung bình luận hoặc chọn ảnh nhé.' };
  }

  const data = {
    spotId: cleanSpotId,
    text: cleanText || '📷',
    author: cleanAuthor,
  };

  if (cleanPhoto) {
    data.photoData = cleanPhoto;
  }

  if (cleanAvatar) {
    data.authorAvatar = cleanAvatar;
  }

  if (cleanPin) {
    data.authorPin = cleanPin;
  }

  return { data };
}

/** Determine whether the current device/session can delete a comment. */
export function canDeleteComment(comment, { isLive, currentUid }) {
  if (!comment) return false;
  if (!isLive) return true;
  return Boolean(currentUid && comment.ownerUid && comment.ownerUid === currentUid);
}

/** Pick up to maxCount (default 3) latest comment photos for the feed corner preview. */
export function getCommentPhotoPreview(comments, maxCount = 3) {
  const withPhotos = (Array.isArray(comments) ? comments : []).filter(
    (c) => typeof c?.photoData === 'string' && c.photoData.startsWith('data:image/')
  );
  const limit = Math.max(1, Number(maxCount) || 3);
  const items = withPhotos.slice(-limit).reverse();
  return {
    items,
    total: withPhotos.length,
    extraCount: Math.max(0, withPhotos.length - limit),
  };
}

function normalizeSuggestionKey(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Convert an OpenStreetMap Photon GeoJSON feature into a Food Locket place suggestion. */
export function formatPhotonSuggestion(feature) {
  const p = feature?.properties || {};
  const coords = feature?.geometry?.coordinates;
  const name = String(p.name || '').trim();
  if (!name || !Array.isArray(coords) || coords.length < 2) return null;

  const lng = Number(coords[0]);
  const lat = Number(coords[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const street = [p.housenumber, p.street].filter(Boolean).join(' ').trim();
  const ward = String(p.district || p.locality || '').trim();
  const address = [street, ward].filter(Boolean).join(', ') || String(p.city || '').trim();

  const district = resolveDistrictFromGeocode({
    address: {
      suburb: p.district || '',
      quarter: p.locality || '',
      city: p.city || 'Thành phố Hồ Chí Minh',
      'ISO3166-2-lvl4': 'VN-SG',
    },
    displayName: [street, ward, p.city].filter(Boolean).join(', '),
    lat,
    lng,
  });

  const subtitle = [address, district && district !== 'Khu vực khác' ? district : '']
    .filter(Boolean)
    .join(' · ');

  return {
    name,
    address: address || district || 'TP. Hồ Chí Minh',
    district: district || '',
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
    subtitle,
    source: 'map',
  };
}

/** Deduplicate place suggestions by normalized name + address. */
export function dedupePlaceSuggestions(items, limit = 6) {
  const seen = new Set();
  const out = [];
  for (const item of items || []) {
    if (!item || !item.name) continue;
    const key = `${normalizeSuggestionKey(item.name)}|${normalizeSuggestionKey(item.address)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= limit) break;
  }
  return out;
}




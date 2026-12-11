import { VALID_DISTRICT_VALUES } from './districts.js';

const CONFIG_KEYS = [
  'apiKey',
  'authDomain',
  'projectId',
  'storageBucket',
  'messagingSenderId',
  'appId',
];

const MAX_PHOTO_DATA_LENGTH = 340_000;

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
export function validateSpotInput({ name, address, district, photoData, author }) {
  const cleanName = String(name || '').trim().slice(0, 120);
  const cleanAddress = String(address || '').trim().slice(0, 240);
  const cleanDistrict = String(district || '').trim();
  const cleanAuthor = String(author || '').trim().slice(0, 40) || 'Ẩn danh';
  const cleanPhoto = String(photoData || '').trim();

  if (!cleanPhoto || !cleanPhoto.startsWith('data:image/')) {
    return { error: 'Bạn nhớ chụp hoặc chọn 1 tấm ảnh quán / món ăn nhé.' };
  }
  if (cleanPhoto.length > MAX_PHOTO_DATA_LENGTH) {
    return { error: 'Ảnh nén vẫn hơi nặng, bạn chụp lại giúp mình nhé.' };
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

  return {
    data: {
      name: cleanName,
      address: cleanAddress,
      district: cleanDistrict,
      author: cleanAuthor,
      photoData: cleanPhoto,
    },
  };
}

/** Determine whether the current device/session can edit or delete a spot. */
export function canManageSpot(spot, { isLive, currentUid }) {
  if (!spot) return false;
  if (!isLive) return true;
  if (!spot.ownerUid) return true;
  return Boolean(currentUid && spot.ownerUid === currentUid);
}


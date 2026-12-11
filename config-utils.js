import {
  getDistrictCentroid,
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
  mentions,
  mentionNames,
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

  const cleanMentions = Array.isArray(mentions)
    ? [...new Set(mentions.map((p) => normalizePin(p)).filter(Boolean))].slice(0, 10)
    : [];
  if (cleanMentions.length > 0) {
    data.mentions = cleanMentions;
  }

  const cleanMentionNames = Array.isArray(mentionNames)
    ? [
        ...new Set(
          mentionNames
            .map((n) => String(n || '').trim().slice(0, 40))
            .filter(Boolean)
        ),
      ].slice(0, 10)
    : [];
  if (cleanMentionNames.length > 0) {
    data.mentionNames = cleanMentionNames;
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

function escapeRegExp(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Detect an active @mention token immediately before cursorPos. */
export function getActiveMentionQuery(text, cursorPos = String(text || '').length) {
  const raw = String(text || '');
  const end = Math.max(0, Math.min(raw.length, Number(cursorPos)));
  const before = raw.slice(0, end);
  const match = before.match(/(?:^|[\s([,])@([^@\n]{0,24})$/);
  if (!match) return null;
  const query = match[1];
  const atOffset = before.lastIndexOf('@');
  if (atOffset < 0) return null;
  return {
    query,
    startIndex: atOffset,
    endIndex: end,
  };
}

/** Filter group member profiles matching a Vietnamese/diacritic-insensitive @mention query. */
export function filterMentionCandidates(profiles, query = '', { excludePin = '', limit = 6 } = {}) {
  const list = profiles instanceof Map ? [...profiles.values()] : Array.isArray(profiles) ? profiles : [];
  const q = normalizeSuggestionKey(query);
  const skipPin = normalizePin(excludePin);
  const matches = [];

  for (const p of list) {
    const pin = normalizePin(p?.pin);
    const name = String(p?.name || '').trim();
    if (!pin || !name || (skipPin && pin === skipPin)) continue;
    const norm = normalizeSuggestionKey(name);
    if (q && !norm.includes(q)) continue;
    matches.push({
      pin,
      name,
      avatar: sanitizeAvatarData(p?.avatar),
      startsWith: Boolean(q && norm.startsWith(q)),
    });
  }

  matches.sort((a, b) => {
    if (a.startsWith !== b.startsWith) return a.startsWith ? -1 : 1;
    return a.name.localeCompare(b.name, 'vi');
  });

  return matches.slice(0, limit).map(({ pin, name, avatar }) => ({ pin, name, avatar }));
}

/** Extract deduplicated mentioned PINs and display names present as @Name in comment text. */
export function extractMentionsFromText(text, selectedMentions = [], allProfiles = []) {
  const raw = String(text || '');
  if (!raw.includes('@')) return { pins: [], names: [] };

  const candidates = [];
  const seenKey = new Set();
  const addCandidate = (pin, name) => {
    const cleanPin = normalizePin(pin);
    const cleanName = String(name || '').trim().slice(0, 40);
    if (!cleanPin || !cleanName) return;
    const k = `${cleanPin}|${cleanName.toLowerCase()}`;
    if (seenKey.has(k)) return;
    seenKey.add(k);
    candidates.push({ pin: cleanPin, name: cleanName });
  };

  for (const m of selectedMentions || []) addCandidate(m?.pin, m?.name);
  const profileList =
    allProfiles instanceof Map ? [...allProfiles.values()] : Array.isArray(allProfiles) ? allProfiles : [];
  for (const p of profileList) addCandidate(p?.pin, p?.name);

  candidates.sort((a, b) => b.name.length - a.name.length);

  const pins = [];
  const names = [];
  const usedPins = new Set();

  for (const c of candidates) {
    if (usedPins.has(c.pin)) continue;
    const re = new RegExp(
      `(?:^|[\\s([,])@${escapeRegExp(c.name)}(?=$|[^\\p{L}\\p{N}_])`,
      'iu'
    );
    if (re.test(raw)) {
      usedPins.add(c.pin);
      pins.push(c.pin);
      names.push(c.name);
      if (pins.length >= 10) break;
    }
  }

  return { pins, names };
}

/** Split comment text into plain and @mention segments for XSS-safe highlighting. */
export function tokenizeCommentMentions(text, mentionNames = []) {
  const raw = String(text || '');
  const cleanNames = [
    ...new Set(
      (mentionNames || [])
        .map((n) => String(n || '').trim())
        .filter(Boolean)
    ),
  ].sort((a, b) => b.length - a.length);

  if (!raw || !raw.includes('@') || cleanNames.length === 0) {
    return [{ text: raw, isMention: false }];
  }

  const alternation = cleanNames.map(escapeRegExp).join('|');
  const re = new RegExp(`(^|[\\s([,])(@(?:${alternation}))(?=$|[^\\p{L}\\p{N}_])`, 'giu');
  const segments = [];
  let lastIndex = 0;

  for (const m of raw.matchAll(re)) {
    const prefix = m[1] || '';
    const mentionToken = m[2];
    const matchStart = m.index ?? 0;
    const mentionStart = matchStart + prefix.length;

    if (mentionStart > lastIndex) {
      segments.push({ text: raw.slice(lastIndex, mentionStart), isMention: false });
    }
    segments.push({ text: mentionToken, isMention: true });
    lastIndex = mentionStart + mentionToken.length;
  }

  if (lastIndex < raw.length) {
    segments.push({ text: raw.slice(lastIndex), isMention: false });
  }

  return segments.length ? segments : [{ text: raw, isMention: false }];
}

/** Build deduplicated notification records for likes, comments, and @mentions. */
export function buildNotificationPayloads({
  type,
  actor,
  spot,
  spotOwnerPin = '',
  commentText = '',
  commentHasPhoto = false,
  mentionedPins = [],
}) {
  const fromPin = normalizePin(actor?.pin);
  const fromUid = String(actor?.uid || '').trim().slice(0, 128);
  const fromName = String(actor?.name || '').trim().slice(0, 40) || (fromPin ? `Bạn #${fromPin}` : '');
  const spotId = String(spot?.id || '').trim().slice(0, 128);
  const spotName = String(spot?.name || '').trim().slice(0, 120);
  const ownerPin = normalizePin(spotOwnerPin || spot?.authorPin);

  if (!fromPin || !fromUid || !fromName || !spotId || !spotName) {
    return [];
  }

  if (type === 'like') {
    if (!ownerPin || ownerPin === fromPin) return [];
    return [
      {
        docId: `like_${spotId}_${fromPin}`,
        data: {
          type: 'like',
          toPin: ownerPin,
          fromPin,
          fromName,
          fromUid,
          spotId,
          spotName,
          read: false,
        },
      },
    ];
  }

  if (type === 'comment') {
    const rawText = String(commentText || '').trim();
    const snippet =
      commentHasPhoto && (!rawText || rawText === '📷')
        ? 'Đã gửi 1 ảnh'
        : commentHasPhoto
          ? `${rawText.slice(0, 120)} 📷`
          : rawText.slice(0, 140);

    const out = [];
    const notified = new Set();

    for (const rawPin of mentionedPins || []) {
      const targetPin = normalizePin(rawPin);
      if (!targetPin || targetPin === fromPin || notified.has(targetPin)) continue;
      notified.add(targetPin);
      out.push({
        docId: null,
        data: {
          type: 'mention',
          toPin: targetPin,
          fromPin,
          fromName,
          fromUid,
          spotId,
          spotName,
          text: snippet,
          read: false,
        },
      });
    }

    if (ownerPin && ownerPin !== fromPin && !notified.has(ownerPin)) {
      out.push({
        docId: null,
        data: {
          type: 'comment',
          toPin: ownerPin,
          fromPin,
          fromName,
          fromUid,
          spotId,
          spotName,
          text: snippet,
          read: false,
        },
      });
    }

    return out;
  }

  return [];
}

/** Format a compact 1-line label and icon kind for the animated topbar notification pill. */
export function formatTopbarNotifSummary(notif, senderName = '') {
  const who = String(senderName || notif?.fromName || 'Bạn bè').trim();
  const spotName = String(notif?.spotName || '').trim();
  const text = String(notif?.text || '').trim();

  if (notif?.type === 'like') {
    return {
      text: spotName ? `${who} thích ${spotName}` : `${who} vừa thả tim`,
      icon: '♥',
      kind: 'like',
    };
  }
  if (notif?.type === 'mention') {
    return {
      text: spotName ? `${who} tag bạn · ${spotName}` : `${who} đã tag bạn`,
      icon: '@',
      kind: 'mention',
    };
  }
  if (text === 'Đã gửi 1 ảnh') {
    return {
      text: spotName ? `${who} gửi ảnh · ${spotName}` : `${who} vừa gửi 1 ảnh`,
      icon: '📷',
      kind: 'comment',
    };
  }
  if (text) {
    return {
      text: `${who}: ${text}`,
      icon: '💬',
      kind: 'comment',
    };
  }
  return {
    text: spotName ? `${who} bình luận · ${spotName}` : `${who} vừa bình luận`,
    icon: '💬',
    kind: 'comment',
  };
}

/** Haversine distance in kilometers between two lat/lng coordinates. */
export function calcDistanceKm(lat1, lng1, lat2, lng2) {
  if (
    !Number.isFinite(lat1) ||
    !Number.isFinite(lng1) ||
    !Number.isFinite(lat2) ||
    !Number.isFinite(lng2)
  ) {
    return null;
  }
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return 6371 * c;
}

/** Format a friendly Vietnamese distance badge label. */
export function formatDistanceLabel(distanceKm, { approx = false } = {}) {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) return '';
  const prefix = approx ? '~' : '';
  if (distanceKm < 1) {
    const meters = Math.max(50, Math.round((distanceKm * 1000) / 50) * 50);
    return `${prefix}${meters} m`;
  }
  const km = distanceKm < 10 ? distanceKm.toFixed(1) : String(Math.round(distanceKm));
  return `${prefix}${km} km`;
}

/** Rank spots for "Hôm nay ăn gì?" prioritizing closest spots to userCoords (GPS pin or district centroid fallback). */
export function rankSpotsForEatToday(spots, userCoords = null) {
  const list = Array.isArray(spots) ? spots.filter((s) => s && s.id) : [];
  const hasUser =
    userCoords && Number.isFinite(Number(userCoords.lat)) && Number.isFinite(Number(userCoords.lng));
  const uLat = hasUser ? Number(userCoords.lat) : null;
  const uLng = hasUser ? Number(userCoords.lng) : null;

  const enriched = list.map((spot) => {
    let distanceKm = null;
    let approx = false;

    if (hasUser) {
      if (spot.lat != null && spot.lng != null && Number.isFinite(Number(spot.lat)) && Number.isFinite(Number(spot.lng))) {
        distanceKm = calcDistanceKm(uLat, uLng, Number(spot.lat), Number(spot.lng));
        approx = false;
      } else {
        const center = getDistrictCentroid(spot.district);
        if (center) {
          distanceKm = calcDistanceKm(uLat, uLng, center.lat, center.lng);
          approx = true;
        }
      }
    }

    return {
      spot,
      distanceKm,
      approx,
      distanceLabel: distanceKm != null ? formatDistanceLabel(distanceKm, { approx }) : '',
    };
  });

  enriched.sort((a, b) => {
    if (a.distanceKm != null && b.distanceKm != null) {
      if (Math.abs(a.distanceKm - b.distanceKm) > 0.05) {
        return a.distanceKm - b.distanceKm;
      }
    } else if (a.distanceKm != null) {
      return -1;
    } else if (b.distanceKm != null) {
      return 1;
    }
    return (b.spot.createdAtMs || 0) - (a.spot.createdAtMs || 0);
  });

  return enriched;
}

/** Build newest photo slides across spots and comment photo attachments for the Story Viewer. */
export function buildLatestPhotoStories(spots, comments = [], { maxItems = 20 } = {}) {
  const spotById = new Map();
  const slides = [];

  for (const spot of Array.isArray(spots) ? spots : []) {
    if (!spot?.id) continue;
    spotById.set(spot.id, spot);
    const photos = getSpotPhotos(spot);
    photos.forEach((photoUrl, idx) => {
      slides.push({
        id: `spot-${spot.id}-${idx}`,
        spotId: spot.id,
        spot,
        photoUrl,
        createdAtMs: (spot.createdAtMs || 0) - idx,
        isCommentPhoto: false,
        caption: spot.note || '',
        author: spot.author || 'Ẩn danh',
        authorPin: spot.authorPin || '',
        ownerUid: spot.ownerUid || '',
        authorAvatar: spot.authorAvatar || '',
      });
    });
  }

  for (const comment of Array.isArray(comments) ? comments : []) {
    if (!comment?.spotId || typeof comment?.photoData !== 'string' || !comment.photoData.startsWith('data:image/')) {
      continue;
    }
    const parentSpot = spotById.get(comment.spotId);
    if (!parentSpot) continue;
    slides.push({
      id: `comment-${comment.id || Math.random()}`,
      spotId: parentSpot.id,
      spot: parentSpot,
      photoUrl: comment.photoData,
      createdAtMs: comment.createdAtMs || 0,
      isCommentPhoto: true,
      caption: comment.text && comment.text !== '📷' ? comment.text : '',
      author: comment.author || 'Bạn ẩn danh',
      authorPin: comment.authorPin || '',
      ownerUid: comment.ownerUid || '',
      authorAvatar: comment.authorAvatar || '',
    });
  }

  slides.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
  return slides.slice(0, Math.max(1, Number(maxItems) || 20));
}

/** Pick clean adaptive frame aspect ratio (4/5 portrait, 5/4 landscape, or 1/1 square) from image dimensions. */
export function resolvePhotoFrameAspect(width, height) {
  const w = Number(width);
  const h = Number(height);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
    return '1 / 1';
  }
  const ratio = w / h;
  if (ratio < 0.92) return '4 / 5';
  if (ratio > 1.08) return '5 / 4';
  return '1 / 1';
}

const RATING_REACTIONS = {
  1: 'Né gấp nha cả nhà 😅',
  2: 'Ăn cho biết thôi á 🫠',
  3: 'Ổn áp, ăn tạm được 👌',
  4: 'Ngon nha, đáng thử! 😋',
  5: 'Đỉnh nóc kịch trần! 🔥',
};

/** Return a playful Vietnamese reaction label for a 1..5 star rating. */
export function getRatingReaction(score) {
  const n = Math.round(Number(score));
  return RATING_REACTIONS[n] || '';
}

/** Validate and clamp a user's spotId -> 1..5 rating map (max 200 entries). */
export function sanitizeRatingsMap(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const clean = {};
  let count = 0;
  for (const [spotId, val] of Object.entries(raw)) {
    const key = String(spotId || '').trim().slice(0, 128);
    const num = Math.round(Number(val));
    if (!key || !Number.isFinite(num) || num < 1 || num > 5) continue;
    clean[key] = num;
    count += 1;
    if (count >= 200) break;
  }
  return clean;
}

/** Aggregate group star ratings for a spot, prioritizing local ownRatings for instant UI feedback. */
export function summarizeSpotRatings(spotId, profilesByPin, ownPin = '', ownRatings = {}) {
  const cleanSpotId = String(spotId || '').trim();
  const cleanOwnPin = normalizePin(ownPin);
  const safeOwnRatings = sanitizeRatingsMap(ownRatings);
  const ownScore = safeOwnRatings[cleanSpotId] || 0;

  if (!cleanSpotId) {
    return { avg: 0, avgText: '', count: 0, ownScore: 0, voters: [] };
  }

  const list =
    profilesByPin instanceof Map
      ? [...profilesByPin.values()]
      : Array.isArray(profilesByPin)
        ? profilesByPin
        : [];

  let sum = 0;
  let count = 0;
  let countedOwnPin = false;
  const voters = [];

  for (const profile of list) {
    const pin = normalizePin(profile?.pin);
    if (!pin) continue;
    let score = 0;
    if (cleanOwnPin && pin === cleanOwnPin) {
      countedOwnPin = true;
      score = ownScore;
    } else {
      const map = sanitizeRatingsMap(profile?.ratings);
      score = map[cleanSpotId] || 0;
    }
    if (score >= 1 && score <= 5) {
      sum += score;
      count += 1;
      voters.push({
        pin,
        name: String(profile?.name || `Bạn #${pin}`).trim(),
        score,
      });
    }
  }

  if (!countedOwnPin && ownScore >= 1 && ownScore <= 5) {
    sum += ownScore;
    count += 1;
    voters.push({ pin: cleanOwnPin || 'local', name: 'Bạn', score: ownScore });
  }

  voters.sort((a, b) => b.score - a.score);
  const avg = count > 0 ? sum / count : 0;
  return {
    avg,
    avgText: count > 0 ? avg.toFixed(1) : '',
    count,
    ownScore,
    voters,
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




export const DISTRICTS = [
  { value: 'Quận 1', label: 'Quận 1' },
  { value: 'Quận 3', label: 'Quận 3' },
  { value: 'Quận 4', label: 'Quận 4' },
  { value: 'Quận 5', label: 'Quận 5' },
  { value: 'Quận 6', label: 'Quận 6' },
  { value: 'Quận 7', label: 'Quận 7' },
  { value: 'Quận 8', label: 'Quận 8' },
  { value: 'Quận 10', label: 'Quận 10' },
  { value: 'Quận 11', label: 'Quận 11' },
  { value: 'Quận 12', label: 'Quận 12' },
  { value: 'Bình Thạnh', label: 'Bình Thạnh' },
  { value: 'Phú Nhuận', label: 'Phú Nhuận' },
  { value: 'Gò Vấp', label: 'Gò Vấp' },
  { value: 'Tân Bình', label: 'Tân Bình' },
  { value: 'Tân Phú', label: 'Tân Phú' },
  { value: 'Bình Tân', label: 'Bình Tân' },
  { value: 'TP. Thủ Đức', label: 'Thủ Đức' },
  { value: 'Nhà Bè', label: 'Nhà Bè' },
  { value: 'Bình Chánh', label: 'Bình Chánh' },
  { value: 'Hóc Môn', label: 'Hóc Môn' },
  { value: 'Khu vực khác', label: 'Khác' },
];

export const VALID_DISTRICT_VALUES = new Set(DISTRICTS.map((d) => d.value));

const DISTRICT_MATCHERS = [
  { pattern: /thủ đức|thu duc/i, value: 'TP. Thủ Đức' },
  { pattern: /nhà bè|nha be/i, value: 'Nhà Bè' },
  { pattern: /bình chánh|binh chanh/i, value: 'Bình Chánh' },
  { pattern: /hóc môn|hoc mon/i, value: 'Hóc Môn' },
  { pattern: /bình thạnh|binh thanh/i, value: 'Bình Thạnh' },
  { pattern: /phú nhuận|phu nhuan/i, value: 'Phú Nhuận' },
  { pattern: /gò vấp|go vap/i, value: 'Gò Vấp' },
  { pattern: /tân bình|tan binh/i, value: 'Tân Bình' },
  { pattern: /tân phú|tan phu/i, value: 'Tân Phú' },
  { pattern: /bình tân|binh tan/i, value: 'Bình Tân' },
  { pattern: /quận\s*12|district\s*12/i, value: 'Quận 12' },
  { pattern: /quận\s*11|district\s*11/i, value: 'Quận 11' },
  { pattern: /quận\s*10|district\s*10/i, value: 'Quận 10' },
  { pattern: /quận\s*8|district\s*8/i, value: 'Quận 8' },
  { pattern: /quận\s*7|district\s*7/i, value: 'Quận 7' },
  { pattern: /quận\s*6|district\s*6/i, value: 'Quận 6' },
  { pattern: /quận\s*5|district\s*5/i, value: 'Quận 5' },
  { pattern: /quận\s*4|district\s*4/i, value: 'Quận 4' },
  { pattern: /quận\s*3|district\s*3/i, value: 'Quận 3' },
  { pattern: /quận\s*1\b|district\s*1\b/i, value: 'Quận 1' },
];

// Official 2025 TP.HCM Wards/Communes (Nghị quyết 1685/NQ-UBTVQH15) + key legacy ward names
const WARDS_BY_DISTRICT = {
  'Quận 1': [
    'sài gòn', 'tân định', 'bến thành', 'cầu ông lãnh',
    'bến nghé', 'đa kao', 'nguyễn thái bình', 'phạm ngũ lão', 'nguyễn cư trinh', 'cầu kho', 'cô giang',
  ],
  'Quận 3': ['bàn cờ', 'xuân hòa', 'xuân hoà', 'nhiêu lộc', 'võ thị sáu'],
  'Quận 4': ['xóm chiếu', 'khánh hội', 'vĩnh hội'],
  'Quận 5': ['chợ quán', 'an đông', 'chợ lớn'],
  'Quận 6': ['bình tây', 'bình tiên', 'bình phú', 'phú lâm'],
  'Quận 7': [
    'tân thuận', 'phú thuận', 'tân mỹ', 'tân hưng',
    'tân phong', 'tân quy', 'tân kiểng', 'phú mỹ', 'bình thuận', 'tân thuận đông', 'tân thuận tây',
  ],
  'Quận 8': ['chánh hưng', 'phú định', 'bình đông', 'xóm củi'],
  'Quận 10': ['vườn lài', 'diên hồng', 'hòa hưng', 'hoà hưng'],
  'Quận 11': ['minh phụng', 'bình thới', 'hòa bình', 'hoà bình', 'phú thọ'],
  'Quận 12': [
    'đông hưng thuận', 'trung mỹ tây', 'tân thới hiệp', 'thới an', 'an phú đông',
    'tân chánh hiệp', 'hiệp thành', 'tân thới nhất', 'tân hưng thuận',
  ],
  'Bình Thạnh': ['gia định', 'bình thạnh', 'bình lợi trung', 'thạnh mỹ tây', 'bình quới'],
  'Phú Nhuận': ['đức nhuận', 'cầu kiệu', 'phú nhuận'],
  'Gò Vấp': ['hạnh thông', 'an nhơn', 'gò vấp', 'an hội đông', 'thông tây hội', 'an hội tây'],
  'Tân Bình': ['tân sơn hòa', 'tân sơn hoà', 'tân sơn nhất', 'tân hòa', 'tân hoà', 'bảy hiền', 'tân bình', 'tân sơn'],
  'Tân Phú': [
    'tây thạnh', 'tân sơn nhì', 'phú thọ hòa', 'phú thọ hoà', 'tân phú', 'phú thạnh',
    'sơn kỳ', 'tân quý', 'tân thành', 'hiệp tân', 'hòa thạnh', 'hoà thạnh',
  ],
  'Bình Tân': [
    'an lạc', 'bình tân', 'tân tạo', 'bình trị đông', 'bình hưng hòa', 'bình hưng hoà',
    'an lạc a', 'bình trị đông a', 'bình trị đông b', 'bình hưng hòa a', 'bình hưng hòa b', 'tân tạo a',
  ],
  'TP. Thủ Đức': [
    'hiệp bình', 'thủ đức', 'tam bình', 'linh xuân', 'tăng nhơn phú', 'long bình',
    'long phước', 'long trường', 'cát lái', 'bình trưng', 'phước long', 'an khánh',
    'thảo điền', 'thủ thiêm', 'an lợi đông', 'an phú', 'hiệp bình chánh', 'hiệp bình phước',
    'linh chiểu', 'linh trung', 'linh đông', 'linh tây', 'bình thọ', 'trường thọ',
    'tam phú', 'bình chiểu', 'hiệp phú', 'long thạnh mỹ', 'trường thạnh', 'phú hữu',
    'thạnh mỹ lợi', 'bình trưng đông', 'bình trưng tây', 'phước bình', 'phước long a', 'phước long b',
    'tăng nhơn phú a', 'tăng nhơn phú b',
  ],
  'Nhà Bè': ['nhà bè', 'hiệp phước', 'nhơn đức', 'phú xuân', 'phước kiển', 'phước lộc', 'long thới'],
  'Hóc Môn': [
    'hóc môn', 'xuân thới sơn', 'bà điểm', 'đông thạnh',
    'tân hiệp', 'tân xuân', 'trung chánh', 'tân thới nhì', 'xuân thới thượng', 'xuân thới đông', 'nhị bình',
  ],
  'Bình Chánh': [
    'vĩnh lộc', 'tân vĩnh lộc', 'bình lợi', 'tân nhựt', 'bình chánh', 'hưng long', 'bình hưng',
    'vĩnh lộc a', 'vĩnh lộc b', 'phong phú', 'đa phước', 'lê minh xuân', 'phạm văn hai', 'tân kiên', 'tân túc', 'an phú tây',
  ],
};

// Approximate district centers used ONLY as a last-resort fallback inside TP.HCM
const DISTRICT_CENTROIDS = [
  { value: 'Quận 1', lat: 10.7757, lng: 106.7004 },
  { value: 'Quận 3', lat: 10.7844, lng: 106.6844 },
  { value: 'Quận 4', lat: 10.7578, lng: 106.7013 },
  { value: 'Quận 5', lat: 10.754, lng: 106.6634 },
  { value: 'Quận 6', lat: 10.7481, lng: 106.6352 },
  { value: 'Quận 7', lat: 10.734, lng: 106.7218 },
  { value: 'Quận 8', lat: 10.7241, lng: 106.6286 },
  { value: 'Quận 10', lat: 10.7746, lng: 106.6679 },
  { value: 'Quận 11', lat: 10.7629, lng: 106.6501 },
  { value: 'Quận 12', lat: 10.8672, lng: 106.6413 },
  { value: 'Bình Thạnh', lat: 10.8106, lng: 106.7091 },
  { value: 'Phú Nhuận', lat: 10.7992, lng: 106.6803 },
  { value: 'Gò Vấp', lat: 10.8387, lng: 106.6653 },
  { value: 'Tân Bình', lat: 10.8015, lng: 106.6526 },
  { value: 'Tân Phú', lat: 10.7901, lng: 106.6282 },
  { value: 'Bình Tân', lat: 10.7652, lng: 106.6038 },
  { value: 'TP. Thủ Đức', lat: 10.8494, lng: 106.7717 },
  { value: 'Nhà Bè', lat: 10.675, lng: 106.726 },
  { value: 'Bình Chánh', lat: 10.72, lng: 106.565 },
  { value: 'Hóc Môn', lat: 10.886, lng: 106.592 },
];

const DISTRICT_CENTROID_MAP = new Map(DISTRICT_CENTROIDS.map((c) => [c.value, { lat: c.lat, lng: c.lng }]));

/** Return approximate lat/lng center for a supported TP.HCM district, or null. */
export function getDistrictCentroid(district) {
  return DISTRICT_CENTROID_MAP.get(String(district || '').trim()) || null;
}

function stripVietnameseDiacritics(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

function normalizeAdminName(raw) {
  return stripVietnameseDiacritics(String(raw || '').toLowerCase())
    .replace(/^(phuong|xa|thi tran|p\.|ward|commune)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const WARD_LOOKUP = new Map();
for (const [district, wards] of Object.entries(WARDS_BY_DISTRICT)) {
  for (const ward of wards) {
    WARD_LOOKUP.set(normalizeAdminName(ward), district);
  }
}

/** Match an administrative ward/commune label (e.g. "Phường Hạnh Thông", "Xã Hiệp Phước") to its TP.HCM district. */
export function matchWardToDistrict(rawWard) {
  const key = normalizeAdminName(rawWard);
  if (!key) return '';
  return WARD_LOOKUP.get(key) || '';
}

/** Match free-form address text to one of the supported TP.HCM district names. */
export function matchDistrictFromText(text) {
  const input = String(text || '');
  for (const rule of DISTRICT_MATCHERS) {
    if (rule.pattern.test(input)) return rule.value;
  }

  // Also check explicit "Phường X" / "P. X" / "Xã X" segments in free-form addresses
  const wardMatches = input.matchAll(/(?:phường|p\.|xã|thị trấn)\s+([^,.;]+)/gi);
  for (const m of wardMatches) {
    const found = matchWardToDistrict(m[1]);
    if (found) return found;
  }

  return '';
}

function nearestDistrictByCoords(lat, lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return '';
  // TP.HCM bounding box check
  if (lat < 10.35 || lat > 11.16 || lng < 106.35 || lng > 107.02) {
    return 'Khu vực khác';
  }
  let best = '';
  let bestDistSq = Infinity;
  for (const c of DISTRICT_CENTROIDS) {
    const dLat = lat - c.lat;
    const dLng = lng - c.lng;
    const distSq = dLat * dLat + dLng * dLng;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      best = c.value;
    }
  }
  return best;
}

/** Resolve TP.HCM district accurately from OpenStreetMap Nominatim reverse-geocode response + GPS coords. */
export function resolveDistrictFromGeocode({ address = {}, displayName = '', lat, lng } = {}) {
  const cityText = `${address.city || ''} ${address.state || ''} ${displayName || ''}`;
  const isOutsideHcm =
    cityText.trim() &&
    !/hồ chí minh|ho chi minh|tp\.?\s*hcm|sài gòn|saigon/i.test(cityText) &&
    address['ISO3166-2-lvl4'] !== 'VN-SG';

  if (isOutsideHcm) {
    return 'Khu vực khác';
  }

  // 1. Exact 2025 ward/commune fields from Nominatim (handles post-2025 Vietnam admin reform)
  const adminCandidates = [
    address.suburb,
    address.city_district,
    address.quarter,
    address.village,
    address.town,
    address.county,
    address.neighbourhood,
  ];
  for (const field of adminCandidates) {
    const byWard = matchWardToDistrict(field);
    if (byWard) return byWard;
  }

  // 2. Direct district keyword match in structured address or display_name
  for (const field of [...adminCandidates, displayName]) {
    const byName = matchDistrictFromText(field);
    if (byName) return byName;
  }

  // 3. Coordinate centroid fallback inside TP.HCM
  return nearestDistrictByCoords(lat, lng);
}

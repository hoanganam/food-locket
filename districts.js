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

/** Match free-form address text to one of the supported TP.HCM district names. */
export function matchDistrictFromText(text) {
  const input = String(text || '');
  for (const rule of DISTRICT_MATCHERS) {
    if (rule.pattern.test(input)) return rule.value;
  }
  return '';
}

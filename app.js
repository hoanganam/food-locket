import {
  decodeConfigHash,
  encodeConfigHash,
  isValidFirebaseConfig,
  parseFirebaseConfigInput,
  validateSpotInput,
} from './config-utils.js';
import { DISTRICTS, matchDistrictFromText } from './districts.js';
import { DEFAULT_FIREBASE_CONFIG } from './firebase-config.js';

const STORAGE_CONFIG_KEY = 'food_locket_firebase_cfg_v1';
const STORAGE_DEMO_SPOTS_KEY = 'food_locket_demo_spots_v1';
const STORAGE_AUTHOR_KEY = 'food_locket_author_v1';
const FIREBASE_SDK_VERSION = '11.4.0';

const DEMO_SAMPLE_SPOTS = [
  {
    id: 'demo-1',
    name: 'Bánh mì chảo xíu mại [Mẫu]',
    address: '123 Nguyễn Trãi, P. Bến Thành',
    district: 'Quận 1',
    author: 'Minh',
    createdAtMs: Date.now() - 25 * 60 * 1000,
    photoData: makeDemoSvgDataUrl('🥖', 'Bánh mì chảo', '#ff7a00'),
  },
  {
    id: 'demo-2',
    name: 'Bún đậu mắm tôm mẹt [Mẫu]',
    address: '45 Phan Văn Trị, P.7',
    district: 'Gò Vấp',
    author: 'Linh',
    createdAtMs: Date.now() - 95 * 60 * 1000,
    photoData: makeDemoSvgDataUrl('🥢', 'Bún đậu', '#ffb800'),
  },
  {
    id: 'demo-3',
    name: 'Phở bò tái nạm [Mẫu]',
    address: '88 Nguyễn Gia Trí (D2), P.25',
    district: 'Bình Thạnh',
    author: 'An',
    createdAtMs: Date.now() - 4 * 60 * 60 * 1000,
    photoData: makeDemoSvgDataUrl('🍜', 'Phở bò Sài Gòn', '#fb7185'),
  },
];

function makeDemoSvgDataUrl(emoji, caption, accent) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#22222c"/><stop offset="100%" stop-color="#131318"/></linearGradient></defs>
    <rect width="600" height="600" fill="url(#g)"/>
    <circle cx="300" cy="255" r="118" fill="${accent}" fill-opacity="0.18"/>
    <text x="300" y="290" text-anchor="middle" font-size="130">${emoji}</text>
    <text x="300" y="435" text-anchor="middle" fill="#f7f7f9" font-family="sans-serif" font-size="30" font-weight="700">${caption}</text>
    <text x="300" y="476" text-anchor="middle" fill="#9b9ba8" font-family="sans-serif" font-size="20">Ảnh mẫu xem trước</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const state = {
  activeConfig: null,
  configSource: 'demo',
  db: null,
  firestoreApi: null,
  unsubscribe: null,
  spots: [],
  selectedDistrict: '',
  feedMode: 'stream',
  feedDistrictFilter: '',
  photoData: '',
  isSubmitting: false,
};

const el = {
  modePillBtn: document.getElementById('modePillBtn'),
  shareLinkBtn: document.getElementById('shareLinkBtn'),
  demoBanner: document.getElementById('demoBanner'),
  openSetupFromBanner: document.getElementById('openSetupFromBanner'),
  tabCaptureBtn: document.getElementById('tabCaptureBtn'),
  tabFeedBtn: document.getElementById('tabFeedBtn'),
  captureView: document.getElementById('captureView'),
  feedView: document.getElementById('feedView'),
  cameraInput: document.getElementById('cameraInput'),
  galleryInput: document.getElementById('galleryInput'),
  locketFrame: document.getElementById('locketFrame'),
  emptyPrompt: document.getElementById('emptyPrompt'),
  previewImg: document.getElementById('previewImg'),
  retakeBtn: document.getElementById('retakeBtn'),
  pickGalleryBtn: document.getElementById('pickGalleryBtn'),
  photoMeta: document.getElementById('photoMeta'),
  spotForm: document.getElementById('spotForm'),
  nameInput: document.getElementById('nameInput'),
  addressInput: document.getElementById('addressInput'),
  authorInput: document.getElementById('authorInput'),
  locateBtn: document.getElementById('locateBtn'),
  districtGrid: document.getElementById('districtGrid'),
  selectedDistrictText: document.getElementById('selectedDistrictText'),
  submitBtn: document.getElementById('submitBtn'),
  statusBanner: document.getElementById('statusBanner'),
  modeStreamBtn: document.getElementById('modeStreamBtn'),
  modeDistrictBtn: document.getElementById('modeDistrictBtn'),
  feedFilters: document.getElementById('feedFilters'),
  feedContainer: document.getElementById('feedContainer'),
  setupModal: document.getElementById('setupModal'),
  closeSetupBtn: document.getElementById('closeSetupBtn'),
  configTextarea: document.getElementById('configTextarea'),
  saveConfigBtn: document.getElementById('saveConfigBtn'),
  clearConfigBtn: document.getElementById('clearConfigBtn'),
  setupMsg: document.getElementById('setupMsg'),
  detailModal: document.getElementById('detailModal'),
  closeDetailBtn: document.getElementById('closeDetailBtn'),
  detailBody: document.getElementById('detailBody'),
};

function resolveInitialConfig() {
  const hash = window.location.hash || '';
  const match = hash.match(/cfg=([^&]+)/);
  if (match?.[1]) {
    const decoded = decodeConfigHash(match[1]);
    if (decoded) {
      localStorage.setItem(STORAGE_CONFIG_KEY, JSON.stringify(decoded));
      return { config: decoded, source: 'url' };
    }
  }

  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_CONFIG_KEY) || 'null');
    if (isValidFirebaseConfig(saved)) {
      return { config: saved, source: 'local' };
    }
  } catch {
    // ignore corrupted local storage
  }

  if (isValidFirebaseConfig(DEFAULT_FIREBASE_CONFIG)) {
    return { config: DEFAULT_FIREBASE_CONFIG, source: 'repo' };
  }

  return { config: null, source: 'demo' };
}

function getShareUrl() {
  const baseUrl = `${window.location.origin}${window.location.pathname}`;
  if (state.activeConfig && state.configSource !== 'repo') {
    return `${baseUrl}#cfg=${encodeConfigHash(state.activeConfig)}`;
  }
  return baseUrl;
}

function showBanner(type, message) {
  el.statusBanner.className = `banner ${type}`;
  el.statusBanner.textContent = message;
  el.statusBanner.classList.remove('hidden');
}

function hideBanner() {
  el.statusBanner.classList.add('hidden');
}

function setDistrict(value) {
  state.selectedDistrict = value;
  el.selectedDistrictText.textContent = value || 'Chưa chọn';
  for (const btn of el.districtGrid.querySelectorAll('.chip')) {
    btn.classList.toggle('selected', btn.dataset.value === value);
  }
}

function renderDistrictButtons() {
  el.districtGrid.replaceChildren();
  for (const d of DISTRICTS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip';
    btn.dataset.value = d.value;
    btn.textContent = d.label;
    btn.addEventListener('click', () => setDistrict(d.value));
    el.districtGrid.appendChild(btn);
  }
}

function switchTab(tab) {
  const isCapture = tab === 'capture';
  el.tabCaptureBtn.classList.toggle('active', isCapture);
  el.tabFeedBtn.classList.toggle('active', !isCapture);
  el.captureView.classList.toggle('hidden', !isCapture);
  el.feedView.classList.toggle('hidden', isCapture);
  if (!isCapture) {
    renderFeed();
  }
}

function switchFeedMode(mode) {
  state.feedMode = mode;
  el.modeStreamBtn.classList.toggle('active', mode === 'stream');
  el.modeDistrictBtn.classList.toggle('active', mode === 'district');
  el.feedFilters.classList.toggle('hidden', mode !== 'stream');
  renderFeed();
}

async function compressPhotoForFirestore(file) {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = objectUrl;
    });

    const attempts = [
      { maxDim: 720, quality: 0.78 },
      { maxDim: 560, quality: 0.68 },
      { maxDim: 440, quality: 0.6 },
    ];

    for (const { maxDim, quality } of attempts) {
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
      const width = Math.max(1, Math.round(img.naturalWidth * scale));
      const height = Math.max(1, Math.round(img.naturalHeight * scale));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);

      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      if (dataUrl.length <= 320_000) {
        return {
          dataUrl,
          sizeKb: Math.max(1, Math.round((dataUrl.length * 0.75) / 1024)),
        };
      }
    }

    throw new Error('Ảnh quá lớn sau khi nén');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function handleFileSelected(file) {
  if (!file) return;
  hideBanner();
  el.photoMeta.textContent = 'Đang nén ảnh...';
  try {
    const { dataUrl, sizeKb } = await compressPhotoForFirestore(file);
    state.photoData = dataUrl;
    el.previewImg.src = dataUrl;
    el.previewImg.classList.remove('hidden');
    el.emptyPrompt.classList.add('hidden');
    el.retakeBtn.classList.remove('hidden');
    el.locketFrame.classList.add('has-photo');
    el.photoMeta.textContent = `Sẵn sàng · ${sizeKb} KB`;
  } catch (err) {
    state.photoData = '';
    el.photoMeta.textContent = 'Lỗi đọc ảnh';
    showBanner('error', err.message || 'Không đọc được ảnh này, bạn thử chụp lại nhé.');
  }
}

async function fillCurrentLocation() {
  if (!navigator.geolocation) {
    showBanner('warn', 'Trình duyệt chưa hỗ trợ GPS, bạn nhập tay địa chỉ nhé.');
    return;
  }

  el.locateBtn.disabled = true;
  el.locateBtn.textContent = '⏳...';
  hideBanner();

  try {
    const pos = await new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 30000,
      });
    });

    const { latitude, longitude } = pos.coords;
    const resp = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
        latitude
      )}&lon=${encodeURIComponent(longitude)}&accept-language=vi`
    );
    if (!resp.ok) throw new Error('Reverse geocode failed');
    const geo = await resp.json();
    const addr = geo.address || {};

    const street = [addr.house_number, addr.road].filter(Boolean).join(' ');
    const ward = addr.suburb || addr.quarter || addr.neighbourhood || '';
    const districtText = addr.city_district || addr.district || addr.county || geo.display_name || '';
    const shortAddress = [street, ward].filter(Boolean).join(', ') || geo.display_name || '';

    if (shortAddress) el.addressInput.value = shortAddress;
    const matched = matchDistrictFromText(`${districtText} ${geo.display_name || ''}`);
    if (matched) setDistrict(matched);
  } catch {
    showBanner('warn', 'Chưa lấy được GPS (hãy bật quyền vị trí hoặc tự nhập địa chỉ).');
  } finally {
    el.locateBtn.disabled = false;
    el.locateBtn.textContent = '📍 Vị trí';
  }
}

function loadDemoSpots() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_DEMO_SPOTS_KEY) || 'null');
    if (Array.isArray(saved) && saved.length) return saved;
  } catch {
    // fall back to defaults
  }
  return [...DEMO_SAMPLE_SPOTS];
}

function saveDemoSpots(spots) {
  localStorage.setItem(STORAGE_DEMO_SPOTS_KEY, JSON.stringify(spots.slice(0, 40)));
}

async function connectBackend() {
  if (state.unsubscribe) {
    state.unsubscribe();
    state.unsubscribe = null;
  }

  const resolved = resolveInitialConfig();
  state.activeConfig = resolved.config;
  state.configSource = resolved.source;

  if (!state.activeConfig) {
    el.modePillBtn.textContent = '⚡ Demo · Cài Firebase';
    el.modePillBtn.classList.remove('live');
    el.demoBanner.classList.remove('hidden');
    state.db = null;
    state.spots = loadDemoSpots();
    renderFeed();
    return;
  }

  el.modePillBtn.textContent = '● Live Firestore';
  el.modePillBtn.classList.add('live');
  el.demoBanner.classList.add('hidden');

  try {
    const [appMod, fsMod] = await Promise.all([
      import(`https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-app.js`),
      import(`https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-firestore.js`),
    ]);

    const appName = `food-locket-${state.activeConfig.projectId}`;
    const existingApps = appMod.getApps();
    const app =
      existingApps.find((a) => a.name === appName) ||
      appMod.initializeApp(state.activeConfig, appName);
    const db = fsMod.getFirestore(app);
    state.db = db;
    state.firestoreApi = fsMod;

    const q = fsMod.query(
      fsMod.collection(db, 'spots'),
      fsMod.orderBy('createdAt', 'desc'),
      fsMod.limit(80)
    );

    state.unsubscribe = fsMod.onSnapshot(
      q,
      (snapshot) => {
        state.spots = snapshot.docs.map((doc) => {
          const d = doc.data();
          const ts = d.createdAt?.toMillis ? d.createdAt.toMillis() : Date.now();
          return {
            id: doc.id,
            name: d.name || '',
            address: d.address || '',
            district: d.district || 'Khu vực khác',
            author: d.author || 'Ẩn danh',
            photoData: d.photoData || '',
            createdAtMs: ts,
          };
        });
        renderFeed();
      },
      (err) => {
        showBanner(
          'error',
          `Không đọc được Firestore (${err.message}). Hãy kiểm tra Firestore Rules đã cho phép đọc/ghi chưa.`
        );
      }
    );
  } catch (err) {
    showBanner('error', `Lỗi kết nối Firebase: ${err.message}`);
  }
}

function formatRelativeTime(ms) {
  if (!ms) return 'Vừa xong';
  const diffMin = Math.floor((Date.now() - ms) / 60000);
  if (diffMin < 1) return 'Vừa xong';
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} giờ trước`;
  const diffDay = Math.floor(diffHour / 24);
  return `${diffDay} ngày trước`;
}

function buildGoogleMapsUrl(spot) {
  const q = encodeURIComponent(`${spot.name} ${spot.address} ${spot.district}`.trim());
  return `https://www.google.com/maps/search/?api=1&query=${q}`;
}

function renderFeedFilters() {
  el.feedFilters.replaceChildren();
  const counts = new Map();
  for (const s of state.spots) {
    counts.set(s.district, (counts.get(s.district) || 0) + 1);
  }

  const options = [{ value: '', label: `Tất cả (${state.spots.length})` }];
  for (const d of DISTRICTS) {
    const count = counts.get(d.value) || 0;
    if (count > 0) {
      options.push({ value: d.value, label: `${d.label} (${count})` });
    }
  }

  for (const opt of options) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `chip ${state.feedDistrictFilter === opt.value ? 'selected' : ''}`;
    btn.textContent = opt.label;
    btn.addEventListener('click', () => {
      state.feedDistrictFilter = opt.value;
      renderFeed();
    });
    el.feedFilters.appendChild(btn);
  }
}

function buildStreamCard(spot) {
  const card = document.createElement('article');
  card.className = 'feed-card';

  const photoWrap = document.createElement('div');
  photoWrap.className = 'feed-photo-wrap';

  if (spot.photoData && spot.photoData.startsWith('data:image/')) {
    const img = document.createElement('img');
    img.className = 'feed-photo';
    img.src = spot.photoData;
    img.alt = spot.name;
    img.loading = 'lazy';
    photoWrap.appendChild(img);
  }

  const dPill = document.createElement('span');
  dPill.className = 'feed-district-pill';
  dPill.textContent = spot.district;
  photoWrap.appendChild(dPill);

  const tPill = document.createElement('span');
  tPill.className = 'feed-time-pill';
  tPill.textContent = formatRelativeTime(spot.createdAtMs);
  photoWrap.appendChild(tPill);

  const body = document.createElement('div');
  body.className = 'feed-body';

  const title = document.createElement('h3');
  title.className = 'feed-title';
  title.textContent = spot.name;
  body.appendChild(title);

  const addr = document.createElement('p');
  addr.className = 'feed-address';
  addr.textContent = `📍 ${spot.address}`;
  body.appendChild(addr);

  const actions = document.createElement('div');
  actions.className = 'feed-actions';

  const mapLink = document.createElement('a');
  mapLink.className = 'map-btn';
  mapLink.href = buildGoogleMapsUrl(spot);
  mapLink.target = '_blank';
  mapLink.rel = 'noopener noreferrer';
  mapLink.textContent = '🗺️ Mở Google Maps';
  actions.appendChild(mapLink);

  const author = document.createElement('span');
  author.className = 'author-tag';
  author.textContent = `📸 ${spot.author || 'Ẩn danh'}`;
  actions.appendChild(author);

  body.appendChild(actions);
  card.appendChild(photoWrap);
  card.appendChild(body);
  return card;
}

function openSpotDetail(spot) {
  el.detailBody.replaceChildren();
  const card = buildStreamCard(spot);
  el.detailBody.appendChild(card);
  el.detailModal.classList.remove('hidden');
}

function renderDistrictGroupedBoard() {
  const byDistrict = new Map();
  for (const spot of state.spots) {
    if (!byDistrict.has(spot.district)) byDistrict.set(spot.district, []);
    byDistrict.get(spot.district).push(spot);
  }

  const wrapper = document.createElement('div');
  wrapper.className = 'district-sections';

  for (const d of DISTRICTS) {
    const list = byDistrict.get(d.value);
    if (!list?.length) continue;

    const section = document.createElement('section');
    section.className = 'district-group';

    const head = document.createElement('div');
    head.className = 'district-group-head';

    const title = document.createElement('div');
    title.className = 'district-group-title';
    title.textContent = `📍 ${d.value}`;

    const count = document.createElement('div');
    count.className = 'district-group-count';
    count.textContent = `${list.length} quán`;

    head.appendChild(title);
    head.appendChild(count);
    section.appendChild(head);

    const grid = document.createElement('div');
    grid.className = 'mini-grid';

    for (const spot of list) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mini-card';
      btn.addEventListener('click', () => openSpotDetail(spot));

      if (spot.photoData && spot.photoData.startsWith('data:image/')) {
        const img = document.createElement('img');
        img.className = 'mini-photo';
        img.src = spot.photoData;
        img.alt = spot.name;
        img.loading = 'lazy';
        btn.appendChild(img);
      }

      const meta = document.createElement('div');
      meta.className = 'mini-meta';

      const name = document.createElement('div');
      name.className = 'mini-name';
      name.textContent = spot.name;

      const addr = document.createElement('div');
      addr.className = 'mini-addr';
      addr.textContent = spot.address;

      meta.appendChild(name);
      meta.appendChild(addr);
      btn.appendChild(meta);
      grid.appendChild(btn);
    }

    section.appendChild(grid);
    wrapper.appendChild(section);
  }

  return wrapper;
}

function renderFeed() {
  renderFeedFilters();
  el.feedContainer.replaceChildren();

  if (!state.spots.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'Chưa có quán nào. Chụp ảnh quán đầu tiên ngay nhé!';
    el.feedContainer.appendChild(empty);
    return;
  }

  if (state.feedMode === 'district') {
    el.feedContainer.appendChild(renderDistrictGroupedBoard());
    return;
  }

  const filtered = state.feedDistrictFilter
    ? state.spots.filter((s) => s.district === state.feedDistrictFilter)
    : state.spots;

  if (!filtered.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = `Chưa có quán nào ở ${state.feedDistrictFilter}.`;
    el.feedContainer.appendChild(empty);
    return;
  }

  for (const spot of filtered) {
    el.feedContainer.appendChild(buildStreamCard(spot));
  }
}

function resetCaptureForm() {
  state.photoData = '';
  el.cameraInput.value = '';
  el.galleryInput.value = '';
  el.previewImg.src = '';
  el.previewImg.classList.add('hidden');
  el.emptyPrompt.classList.remove('hidden');
  el.retakeBtn.classList.add('hidden');
  el.locketFrame.classList.remove('has-photo');
  el.photoMeta.textContent = 'Chưa có ảnh';
  el.nameInput.value = '';
  el.addressInput.value = '';
}

async function copyShareLink() {
  const url = getShareUrl();
  try {
    await navigator.clipboard.writeText(url);
    showBanner(
      'success',
      state.activeConfig
        ? '✅ Đã copy link Food Locket! Gửi link này vào nhóm chat cho bạn bè dùng ngay.'
        : '✅ Đã copy link xem thử (nhớ kết nối Firebase để lưu chung cho cả nhóm).'
    );
  } catch {
    window.prompt('Copy link gửi bạn bè:', url);
  }
}

function openSetupModal() {
  el.setupMsg.classList.add('hidden');
  if (state.activeConfig) {
    el.configTextarea.value = JSON.stringify(state.activeConfig, null, 2);
  }
  el.setupModal.classList.remove('hidden');
}

function setupEventListeners() {
  el.tabCaptureBtn.addEventListener('click', () => switchTab('capture'));
  el.tabFeedBtn.addEventListener('click', () => switchTab('feed'));
  el.modeStreamBtn.addEventListener('click', () => switchFeedMode('stream'));
  el.modeDistrictBtn.addEventListener('click', () => switchFeedMode('district'));

  el.locketFrame.addEventListener('click', (e) => {
    if (e.target === el.retakeBtn) return;
    if (!state.photoData) el.cameraInput.click();
  });
  el.retakeBtn.addEventListener('click', () => el.cameraInput.click());
  el.pickGalleryBtn.addEventListener('click', () => el.galleryInput.click());
  el.cameraInput.addEventListener('change', (e) => handleFileSelected(e.target.files?.[0]));
  el.galleryInput.addEventListener('change', (e) => handleFileSelected(e.target.files?.[0]));
  el.locateBtn.addEventListener('click', fillCurrentLocation);

  el.modePillBtn.addEventListener('click', openSetupModal);
  el.openSetupFromBanner.addEventListener('click', openSetupModal);
  el.closeSetupBtn.addEventListener('click', () => el.setupModal.classList.add('hidden'));
  el.closeDetailBtn.addEventListener('click', () => el.detailModal.classList.add('hidden'));
  el.shareLinkBtn.addEventListener('click', copyShareLink);

  el.saveConfigBtn.addEventListener('click', async () => {
    const parsed = parseFirebaseConfigInput(el.configTextarea.value);
    if (!parsed) {
      el.setupMsg.className = 'banner error';
      el.setupMsg.textContent =
        'Chưa tìm thấy apiKey / projectId / appId hợp lệ. Bạn copy nguyên đoạn firebaseConfig từ Firebase Console dán vào nhé.';
      el.setupMsg.classList.remove('hidden');
      return;
    }

    localStorage.setItem(STORAGE_CONFIG_KEY, JSON.stringify(parsed));
    window.location.hash = `cfg=${encodeConfigHash(parsed)}`;
    el.setupModal.classList.add('hidden');
    await connectBackend();
    showBanner(
      'success',
      '✅ Đã kết nối Firebase Firestore! Bấm nút "🔗 Share link" ở góc trên để gửi link cho bạn bè.'
    );
  });

  el.clearConfigBtn.addEventListener('click', async () => {
    localStorage.removeItem(STORAGE_CONFIG_KEY);
    if (window.location.hash) {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    el.configTextarea.value = '';
    el.setupModal.classList.add('hidden');
    await connectBackend();
  });

  el.spotForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (state.isSubmitting) return;
    hideBanner();

    const author = el.authorInput.value.trim();
    if (author) localStorage.setItem(STORAGE_AUTHOR_KEY, author);

    const validated = validateSpotInput({
      name: el.nameInput.value,
      address: el.addressInput.value,
      district: state.selectedDistrict,
      photoData: state.photoData,
      author,
    });

    if (validated.error) {
      showBanner('error', validated.error);
      return;
    }

    state.isSubmitting = true;
    el.submitBtn.disabled = true;
    el.submitBtn.textContent = '⏳ Đang gửi quán...';

    try {
      if (state.db && state.firestoreApi) {
        await state.firestoreApi.addDoc(
          state.firestoreApi.collection(state.db, 'spots'),
          {
            ...validated.data,
            createdAt: state.firestoreApi.serverTimestamp(),
          }
        );
        showBanner(
          'success',
          `✅ Đã chia sẻ "${validated.data.name}" (${validated.data.district}) lên Locket chung!`
        );
      } else {
        const newDemo = {
          id: `demo-${Date.now()}`,
          ...validated.data,
          createdAtMs: Date.now(),
        };
        state.spots = [newDemo, ...state.spots];
        saveDemoSpots(state.spots);
        showBanner(
          'success',
          `✅ Đã lưu thử "${validated.data.name}" trên máy! (Kết nối Firebase để đồng bộ bạn bè).`
        );
      }
      resetCaptureForm();
    } catch (err) {
      showBanner(
        'error',
        `Gửi thất bại (${err.message}). Hãy kiểm tra Firestore Rules đã bật cho phép tạo mới chưa.`
      );
    } finally {
      state.isSubmitting = false;
      el.submitBtn.disabled = false;
      el.submitBtn.textContent = '🚀 Gửi quán lên Locket';
    }
  });
}

// Init
el.authorInput.value = localStorage.getItem(STORAGE_AUTHOR_KEY) || '';
renderDistrictButtons();
setupEventListeners();
connectBackend();

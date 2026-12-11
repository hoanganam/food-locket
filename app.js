import {
  buildGoogleMapsUrl,
  canManageSpot,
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
const STORAGE_LIKES_KEY = 'food_locket_likes_v1';
const FIREBASE_SDK_VERSION = '11.4.0';

const SHORT_DISTRICT = {
  'Quận 1': 'Q.1',
  'Quận 3': 'Q.3',
  'Quận 4': 'Q.4',
  'Quận 5': 'Q.5',
  'Quận 6': 'Q.6',
  'Quận 7': 'Q.7',
  'Quận 8': 'Q.8',
  'Quận 10': 'Q.10',
  'Quận 11': 'Q.11',
  'Quận 12': 'Q.12',
  'Bình Thạnh': 'B.Thạnh',
  'Phú Nhuận': 'P.Nhuận',
  'Gò Vấp': 'Gò Vấp',
  'Tân Bình': 'T.Bình',
  'Tân Phú': 'T.Phú',
  'Bình Tân': 'B.Tân',
  'TP. Thủ Đức': 'Thủ Đức',
  'Nhà Bè': 'Nhà Bè',
  'Bình Chánh': 'B.Chánh',
  'Hóc Môn': 'Hóc Môn',
  'Khu vực khác': 'Khác',
};

const state = {
  activeConfig: null,
  configSource: 'demo',
  db: null,
  firestoreApi: null,
  auth: null,
  authApi: null,
  authUnsubscribe: null,
  currentUid: '',
  unsubscribe: null,
  spots: [],
  activeTab: 'feed',
  districtFilter: '',
  onlyLiked: false,
  searchQuery: '',
  selectedDistrict: '',
  editingSpotId: null,
  coords: null,
  photoData: '',
  isSubmitting: false,
  likedIds: loadLikedIds(),
};

const el = {
  menuDistrictBtn: document.getElementById('menuDistrictBtn'),
  brandResetBtn: document.getElementById('brandResetBtn'),
  shareTopBtn: document.getElementById('shareTopBtn'),
  liveDot: document.getElementById('liveDot'),
  storyStrip: document.getElementById('storyStrip'),
  activeFilterRow: document.getElementById('activeFilterRow'),
  activeFilterLabel: document.getElementById('activeFilterLabel'),
  clearFilterBtn: document.getElementById('clearFilterBtn'),
  feedView: document.getElementById('feedView'),
  feedList: document.getElementById('feedList'),
  exploreView: document.getElementById('exploreView'),
  searchInput: document.getElementById('searchInput'),
  districtBoard: document.getElementById('districtBoard'),
  dockFeedBtn: document.getElementById('dockFeedBtn'),
  dockAddBtn: document.getElementById('dockAddBtn'),
  dockExploreBtn: document.getElementById('dockExploreBtn'),
  dockProfileBtn: document.getElementById('dockProfileBtn'),
  dockAvatarInitial: document.getElementById('dockAvatarInitial'),
  toast: document.getElementById('toast'),
  cameraInput: document.getElementById('cameraInput'),
  galleryInput: document.getElementById('galleryInput'),
  captureModal: document.getElementById('captureModal'),
  captureModalTitle: document.getElementById('captureModalTitle'),
  closeCaptureBtn: document.getElementById('closeCaptureBtn'),
  captureBox: document.getElementById('captureBox'),
  capturePrompt: document.getElementById('capturePrompt'),
  previewImg: document.getElementById('previewImg'),
  retakeBtn: document.getElementById('retakeBtn'),
  pickGalleryBtn: document.getElementById('pickGalleryBtn'),
  photoMeta: document.getElementById('photoMeta'),
  spotForm: document.getElementById('spotForm'),
  nameInput: document.getElementById('nameInput'),
  addressInput: document.getElementById('addressInput'),
  locateBtn: document.getElementById('locateBtn'),
  gpsPinBadge: document.getElementById('gpsPinBadge'),
  clearGpsBtn: document.getElementById('clearGpsBtn'),
  districtChips: document.getElementById('districtChips'),
  selectedDistrictText: document.getElementById('selectedDistrictText'),
  submitBtn: document.getElementById('submitBtn'),
  formError: document.getElementById('formError'),
  profileModal: document.getElementById('profileModal'),
  closeProfileBtn: document.getElementById('closeProfileBtn'),
  authorInput: document.getElementById('authorInput'),
  copyLinkMenuBtn: document.getElementById('copyLinkMenuBtn'),
  toggleSavedFilterBtn: document.getElementById('toggleSavedFilterBtn'),
  savedFilterLabel: document.getElementById('savedFilterLabel'),
  openFirebaseBtn: document.getElementById('openFirebaseBtn'),
  firebaseStatusLabel: document.getElementById('firebaseStatusLabel'),
  firebaseModal: document.getElementById('firebaseModal'),
  closeFirebaseBtn: document.getElementById('closeFirebaseBtn'),
  configTextarea: document.getElementById('configTextarea'),
  saveConfigBtn: document.getElementById('saveConfigBtn'),
  resetConfigBtn: document.getElementById('resetConfigBtn'),
  configError: document.getElementById('configError'),
  detailModal: document.getElementById('detailModal'),
  closeDetailBtn: document.getElementById('closeDetailBtn'),
  detailTitle: document.getElementById('detailTitle'),
  detailContent: document.getElementById('detailContent'),
};

let toastTimer = null;

function showToast(message) {
  el.toast.textContent = message;
  el.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.add('hidden'), 2600);
}

function loadLikedIds() {
  try {
    const arr = JSON.parse(localStorage.getItem(STORAGE_LIKES_KEY) || '[]');
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

function saveLikedIds() {
  localStorage.setItem(STORAGE_LIKES_KEY, JSON.stringify([...state.likedIds]));
}

function getAuthorName() {
  return (localStorage.getItem(STORAGE_AUTHOR_KEY) || '').trim();
}

function updateAvatarBadge() {
  const name = getAuthorName();
  el.dockAvatarInitial.textContent = name ? name.charAt(0).toUpperCase() : 'F';
}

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

function getInitial(name) {
  const clean = String(name || '').trim();
  return clean ? clean.charAt(0).toUpperCase() : '🍜';
}

function switchTab(tab) {
  state.activeTab = tab;
  const isFeed = tab === 'feed';
  el.feedView.classList.toggle('hidden', !isFeed);
  el.exploreView.classList.toggle('hidden', isFeed);
  el.dockFeedBtn.classList.toggle('active', isFeed);
  el.dockExploreBtn.classList.toggle('active', !isFeed);
  renderAll();
}

function setDistrictFilter(district) {
  state.onlyLiked = false;
  state.districtFilter = state.districtFilter === district ? '' : district;
  if (state.activeTab !== 'feed') {
    switchTab('feed');
  } else {
    renderAll();
  }
}

function renderStoryStrip() {
  el.storyStrip.replaceChildren();

  // First oval: Quick Add / Camera Snap
  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'story-item';
  addBtn.addEventListener('click', openCaptureModal);

  const addOval = document.createElement('div');
  addOval.className = 'story-oval';

  const addClip = document.createElement('div');
  addClip.className = 'story-oval-clip story-oval-add';
  addClip.innerHTML =
    '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>';

  const addBadge = document.createElement('span');
  addBadge.className = 'story-badge dark';
  addBadge.textContent = '+';

  addOval.appendChild(addClip);
  addOval.appendChild(addBadge);

  const addLabel = document.createElement('span');
  addLabel.className = 'story-label';
  addLabel.textContent = 'Chụp mới';

  addBtn.appendChild(addOval);
  addBtn.appendChild(addLabel);
  el.storyStrip.appendChild(addBtn);

  // District ovals populated from real spots (latest photo per district)
  const latestByDistrict = new Map();
  const countByDistrict = new Map();
  for (const spot of state.spots) {
    countByDistrict.set(spot.district, (countByDistrict.get(spot.district) || 0) + 1);
    if (!latestByDistrict.has(spot.district)) {
      latestByDistrict.set(spot.district, spot);
    }
  }

  for (const d of DISTRICTS) {
    const sample = latestByDistrict.get(d.value);
    if (!sample) continue;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `story-item ${state.districtFilter === d.value ? 'active' : ''}`;
    btn.addEventListener('click', () => setDistrictFilter(d.value));

    const oval = document.createElement('div');
    oval.className = 'story-oval';

    const clip = document.createElement('div');
    clip.className = 'story-oval-clip';

    if (sample.photoData && sample.photoData.startsWith('data:image/')) {
      const img = document.createElement('img');
      img.className = 'story-oval-img';
      img.src = sample.photoData;
      img.alt = d.value;
      clip.appendChild(img);
    }

    const badge = document.createElement('span');
    badge.className = `story-badge ${state.districtFilter === d.value ? 'dark' : ''}`;
    badge.textContent = String(countByDistrict.get(d.value) || 1);

    oval.appendChild(clip);
    oval.appendChild(badge);

    const label = document.createElement('span');
    label.className = 'story-label';
    label.textContent = SHORT_DISTRICT[d.value] || d.label;

    btn.appendChild(oval);
    btn.appendChild(label);
    el.storyStrip.appendChild(btn);
  }
}

function renderActiveFilterBar() {
  if (state.activeTab !== 'feed' || (!state.districtFilter && !state.onlyLiked)) {
    el.activeFilterRow.classList.add('hidden');
    return;
  }

  el.activeFilterLabel.textContent = state.onlyLiked
    ? 'Quán bạn đã thả tim'
    : `Đang lọc: ${state.districtFilter}`;
  el.activeFilterRow.classList.remove('hidden');
}

async function shareSpot(spot) {
  const shareText = `${spot.name} — ${spot.address} (${spot.district})`;
  const url = getShareUrl();
  if (navigator.share) {
    try {
      await navigator.share({ title: spot.name, text: shareText, url });
      return;
    } catch {
      // user cancelled or unsupported
    }
  }
  try {
    await navigator.clipboard.writeText(`${shareText}\n${url}`);
    showToast('Đã copy thông tin quán & link');
  } catch {
    showToast(shareText);
  }
}

function openSpotActions(spot) {
  el.detailTitle.textContent = spot.name;
  el.detailContent.replaceChildren();

  const sub = document.createElement('p');
  sub.style.cssText = 'margin: 0 0 14px; font-size: 13.5px; color: var(--muted-2); line-height: 1.45;';
  sub.textContent = `${spot.district} · ${spot.address} · chia sẻ bởi ${spot.author || 'Ẩn danh'}`;
  el.detailContent.appendChild(sub);

  if (spot.photoData && spot.photoData.startsWith('data:image/')) {
    const frame = document.createElement('div');
    frame.className = 'post-photo-frame';
    frame.style.marginBottom = '14px';
    const img = document.createElement('img');
    img.className = 'post-photo';
    img.src = spot.photoData;
    img.alt = spot.name;
    frame.appendChild(img);
    el.detailContent.appendChild(frame);
  }

  const menu = document.createElement('div');
  menu.className = 'sheet-menu';

  const mapLink = document.createElement('a');
  mapLink.className = 'sheet-menu-btn';
  mapLink.href = buildGoogleMapsUrl(spot);
  mapLink.target = '_blank';
  mapLink.rel = 'noopener noreferrer';
  mapLink.innerHTML = '<span>Mở chỉ đường Google Maps</span><span>↗</span>';
  menu.appendChild(mapLink);

  const copyAddr = document.createElement('button');
  copyAddr.type = 'button';
  copyAddr.className = 'sheet-menu-btn';
  copyAddr.innerHTML = '<span>Copy địa chỉ quán</span><span>📋</span>';
  copyAddr.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(`${spot.address}, ${spot.district}`);
      showToast('Đã copy địa chỉ');
    } catch {
      showToast(spot.address);
    }
    el.detailModal.classList.add('hidden');
  });
  menu.appendChild(copyAddr);

  const shareBtn = document.createElement('button');
  shareBtn.type = 'button';
  shareBtn.className = 'sheet-menu-btn';
  shareBtn.innerHTML = '<span>Chia sẻ quán này</span><span>↗</span>';
  shareBtn.addEventListener('click', () => {
    el.detailModal.classList.add('hidden');
    shareSpot(spot);
  });
  menu.appendChild(shareBtn);

  if (canManageSpot(spot, { isLive: Boolean(state.db), currentUid: state.currentUid })) {
    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'sheet-menu-btn';
    editBtn.innerHTML = '<span>Chỉnh sửa quán / Đổi ảnh</span><span>✎</span>';
    editBtn.addEventListener('click', () => {
      el.detailModal.classList.add('hidden');
      openEditModal(spot);
    });
    menu.appendChild(editBtn);

    let confirmDelete = false;
    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'sheet-menu-btn danger';
    deleteBtn.innerHTML = '<span>Xoá bài đăng này</span><span>✕</span>';
    deleteBtn.addEventListener('click', async () => {
      if (!confirmDelete) {
        confirmDelete = true;
        deleteBtn.className = 'sheet-menu-btn danger-confirm';
        deleteBtn.innerHTML = '<span>Bấm lần nữa để xác nhận xoá</span><span>✕</span>';
        return;
      }
      deleteBtn.disabled = true;
      deleteBtn.innerHTML = '<span>Đang xoá...</span><span>...</span>';
      await deleteSpot(spot);
    });
    menu.appendChild(deleteBtn);
  }

  el.detailContent.appendChild(menu);
  el.detailModal.classList.remove('hidden');
}

function buildPostCard(spot) {
  const card = document.createElement('article');
  card.className = 'post-card';

  // Header
  const head = document.createElement('div');
  head.className = 'post-head';

  const authorWrap = document.createElement('div');
  authorWrap.className = 'post-author-wrap';

  const avatar = document.createElement('div');
  avatar.className = 'post-avatar';
  avatar.textContent = getInitial(spot.author || spot.name);

  const meta = document.createElement('div');
  meta.className = 'post-meta';

  const title = document.createElement('h3');
  title.className = 'post-title';
  title.textContent = spot.name;

  const sub = document.createElement('p');
  sub.className = 'post-sub';
  const authorLabel = spot.author && spot.author !== 'Ẩn danh' ? `bởi ${spot.author}` : '';
  sub.textContent = [spot.address, authorLabel, formatRelativeTime(spot.createdAtMs)]
    .filter(Boolean)
    .join(' · ');

  meta.appendChild(title);
  meta.appendChild(sub);
  authorWrap.appendChild(avatar);
  authorWrap.appendChild(meta);

  const moreBtn = document.createElement('button');
  moreBtn.type = 'button';
  moreBtn.className = 'more-btn';
  moreBtn.setAttribute('aria-label', 'Tuỳ chọn quán');
  moreBtn.innerHTML =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>';
  moreBtn.addEventListener('click', () => openSpotActions(spot));

  head.appendChild(authorWrap);
  head.appendChild(moreBtn);

  // Unobstructed Photo Frame
  const photoFrame = document.createElement('div');
  photoFrame.className = 'post-photo-frame';
  if (spot.photoData && spot.photoData.startsWith('data:image/')) {
    const img = document.createElement('img');
    img.className = 'post-photo';
    img.src = spot.photoData;
    img.alt = spot.name;
    img.loading = 'lazy';
    photoFrame.appendChild(img);
  }

  // Minimal Footer Bar
  const actions = document.createElement('div');
  actions.className = 'post-actions';

  const leftActions = document.createElement('div');
  leftActions.className = 'post-actions-left';

  const isLiked = state.likedIds.has(spot.id);
  const likeBtn = document.createElement('button');
  likeBtn.type = 'button';
  likeBtn.className = `action-btn ${isLiked ? 'liked' : ''}`;
  likeBtn.setAttribute('aria-label', 'Lưu yêu thích');
  likeBtn.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>';
  likeBtn.addEventListener('click', () => {
    if (state.likedIds.has(spot.id)) state.likedIds.delete(spot.id);
    else state.likedIds.add(spot.id);
    saveLikedIds();
    renderFeed();
  });

  const districtBtn = document.createElement('button');
  districtBtn.type = 'button';
  districtBtn.className = 'district-inline-btn';
  districtBtn.textContent = spot.district;
  districtBtn.addEventListener('click', () => setDistrictFilter(spot.district));

  const mapBtn = document.createElement('a');
  mapBtn.className = 'action-btn';
  mapBtn.href = buildGoogleMapsUrl(spot);
  mapBtn.target = '_blank';
  mapBtn.rel = 'noopener noreferrer';
  mapBtn.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg><span>Maps</span>';

  leftActions.appendChild(likeBtn);
  leftActions.appendChild(districtBtn);
  leftActions.appendChild(mapBtn);

  const shareBtn = document.createElement('button');
  shareBtn.type = 'button';
  shareBtn.className = 'action-btn';
  shareBtn.setAttribute('aria-label', 'Chia sẻ');
  shareBtn.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/></svg>';
  shareBtn.addEventListener('click', () => shareSpot(spot));

  actions.appendChild(leftActions);
  actions.appendChild(shareBtn);

  card.appendChild(head);
  card.appendChild(photoFrame);
  card.appendChild(actions);
  return card;
}

function renderFeed() {
  el.feedList.replaceChildren();
  renderActiveFilterBar();

  let visible = state.spots;
  if (state.onlyLiked) {
    visible = visible.filter((s) => state.likedIds.has(s.id));
  } else if (state.districtFilter) {
    visible = visible.filter((s) => s.district === state.districtFilter);
  }

  if (!visible.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';

    const title = document.createElement('h3');
    title.className = 'empty-state-title';
    title.textContent = state.onlyLiked
      ? 'Chưa có quán nào được thả tim'
      : state.districtFilter
        ? `Chưa có quán ở ${state.districtFilter}`
        : 'Chưa có quán ngon nào';

    const sub = document.createElement('p');
    sub.className = 'empty-state-sub';
    sub.textContent = state.onlyLiked
      ? 'Thả tim vào các quán bạn thích để lưu xem lại nhanh.'
      : 'Chụp ảnh món đầu tiên và gắn địa chỉ để mở hàng cho nhóm bạn nhé.';

    empty.appendChild(title);
    empty.appendChild(sub);

    if (!state.onlyLiked) {
      const cta = document.createElement('button');
      cta.type = 'button';
      cta.className = 'primary-pill-btn';
      cta.textContent = 'Chụp quán ngay';
      cta.addEventListener('click', openCaptureModal);
      empty.appendChild(cta);
    }

    el.feedList.appendChild(empty);
    return;
  }

  for (const spot of visible) {
    el.feedList.appendChild(buildPostCard(spot));
  }
}

function renderDistrictBoard() {
  el.districtBoard.replaceChildren();
  const q = state.searchQuery.trim().toLowerCase();

  const matching = q
    ? state.spots.filter((s) =>
        `${s.name} ${s.address} ${s.district} ${s.author}`.toLowerCase().includes(q)
      )
    : state.spots;

  const byDistrict = new Map();
  for (const spot of matching) {
    if (!byDistrict.has(spot.district)) byDistrict.set(spot.district, []);
    byDistrict.get(spot.district).push(spot);
  }

  let sectionsRendered = 0;

  for (const d of DISTRICTS) {
    const list = byDistrict.get(d.value);
    if (!list?.length) continue;
    sectionsRendered += 1;

    const section = document.createElement('section');

    const head = document.createElement('div');
    head.className = 'district-section-head';

    const title = document.createElement('div');
    title.className = 'district-section-title';
    title.textContent = d.value;

    const count = document.createElement('div');
    count.className = 'district-section-count';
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
      btn.addEventListener('click', () => openSpotActions(spot));

      const wrap = document.createElement('div');
      wrap.className = 'mini-photo-wrap';
      if (spot.photoData && spot.photoData.startsWith('data:image/')) {
        const img = document.createElement('img');
        img.className = 'mini-photo';
        img.src = spot.photoData;
        img.alt = spot.name;
        img.loading = 'lazy';
        wrap.appendChild(img);
      }

      const name = document.createElement('div');
      name.className = 'mini-title';
      name.textContent = spot.name;

      const addr = document.createElement('div');
      addr.className = 'mini-addr';
      addr.textContent = spot.address;

      btn.appendChild(wrap);
      btn.appendChild(name);
      btn.appendChild(addr);
      grid.appendChild(btn);
    }

    section.appendChild(grid);
    el.districtBoard.appendChild(section);
  }

  if (!sectionsRendered) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    const title = document.createElement('h3');
    title.className = 'empty-state-title';
    title.textContent = q ? 'Không tìm thấy quán phù hợp' : 'Chưa có quán nào được chia sẻ';
    const sub = document.createElement('p');
    sub.className = 'empty-state-sub';
    sub.textContent = q
      ? 'Thử tìm bằng tên đường hoặc quận khác nhé.'
      : 'Bấm nút ảnh ở thanh dưới để chụp và gửi quán đầu tiên.';
    empty.appendChild(title);
    empty.appendChild(sub);
    el.districtBoard.appendChild(empty);
  }
}

function renderAll() {
  renderStoryStrip();
  if (state.activeTab === 'feed') renderFeed();
  else renderDistrictBoard();
}

function renderDistrictChips() {
  el.districtChips.replaceChildren();
  for (const d of DISTRICTS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `chip ${state.selectedDistrict === d.value ? 'selected' : ''}`;
    btn.dataset.value = d.value;
    btn.textContent = d.label;
    btn.addEventListener('click', () => setFormDistrict(d.value));
    el.districtChips.appendChild(btn);
  }
}

function setFormDistrict(value) {
  state.selectedDistrict = value;
  el.selectedDistrictText.textContent = value || 'Chưa chọn';
  for (const btn of el.districtChips.querySelectorAll('.chip')) {
    btn.classList.toggle('selected', btn.dataset.value === value);
  }
}

function setCoords(coords) {
  state.coords = coords;
  el.gpsPinBadge.classList.toggle('hidden', !coords);
}

function openCaptureModal() {
  if (state.editingSpotId) {
    resetCaptureForm();
  }
  state.editingSpotId = null;
  el.captureModalTitle.textContent = 'Chia sẻ quán ngon';
  el.submitBtn.textContent = 'Gửi quán';
  el.formError.classList.add('hidden');
  el.captureModal.classList.remove('hidden');
}

function openEditModal(spot) {
  state.editingSpotId = spot.id;
  el.captureModalTitle.textContent = 'Chỉnh sửa quán';
  el.submitBtn.textContent = 'Lưu thay đổi';
  el.formError.classList.add('hidden');

  el.nameInput.value = spot.name || '';
  el.addressInput.value = spot.address || '';
  setFormDistrict(spot.district || '');
  setCoords(
    spot.lat != null && spot.lng != null ? { lat: spot.lat, lng: spot.lng } : null
  );

  state.photoData = spot.photoData || '';
  if (state.photoData) {
    el.previewImg.src = state.photoData;
    el.previewImg.classList.remove('hidden');
    el.capturePrompt.classList.add('hidden');
    el.retakeBtn.classList.remove('hidden');
    el.captureBox.classList.add('has-photo');
    el.photoMeta.textContent = 'Ảnh hiện tại (có thể chụp lại)';
  } else {
    el.previewImg.classList.add('hidden');
    el.capturePrompt.classList.remove('hidden');
    el.retakeBtn.classList.add('hidden');
    el.captureBox.classList.remove('has-photo');
    el.photoMeta.textContent = 'Chưa có ảnh';
  }

  el.captureModal.classList.remove('hidden');
}

function resetCaptureForm() {
  state.editingSpotId = null;
  state.photoData = '';
  setCoords(null);
  el.cameraInput.value = '';
  el.galleryInput.value = '';
  el.previewImg.src = '';
  el.previewImg.classList.add('hidden');
  el.capturePrompt.classList.remove('hidden');
  el.retakeBtn.classList.add('hidden');
  el.captureBox.classList.remove('has-photo');
  el.photoMeta.textContent = 'Chưa có ảnh';
  el.nameInput.value = '';
  el.addressInput.value = '';
  el.formError.classList.add('hidden');
  el.captureModalTitle.textContent = 'Chia sẻ quán ngon';
  el.submitBtn.textContent = 'Gửi quán';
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
      { maxDim: 760, quality: 0.8 },
      { maxDim: 600, quality: 0.7 },
      { maxDim: 460, quality: 0.6 },
    ];

    for (const { maxDim, quality } of attempts) {
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
      const width = Math.max(1, Math.round(img.naturalWidth * scale));
      const height = Math.max(1, Math.round(img.naturalHeight * scale));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d').drawImage(img, 0, 0, width, height);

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
  el.formError.classList.add('hidden');
  el.photoMeta.textContent = 'Đang nén ảnh...';
  try {
    const { dataUrl, sizeKb } = await compressPhotoForFirestore(file);
    state.photoData = dataUrl;
    el.previewImg.src = dataUrl;
    el.previewImg.classList.remove('hidden');
    el.capturePrompt.classList.add('hidden');
    el.retakeBtn.classList.remove('hidden');
    el.captureBox.classList.add('has-photo');
    el.photoMeta.textContent = `Sẵn sàng · ${sizeKb} KB`;
  } catch (err) {
    state.photoData = '';
    el.photoMeta.textContent = 'Lỗi đọc ảnh';
    el.formError.textContent = err.message || 'Không đọc được ảnh này, bạn thử chụp lại nhé.';
    el.formError.classList.remove('hidden');
  }
}

async function fillCurrentLocation() {
  if (!navigator.geolocation) {
    showToast('Trình duyệt chưa hỗ trợ GPS');
    return;
  }

  el.locateBtn.disabled = true;
  el.locateBtn.textContent = '...';

  try {
    const pos = await new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 30000,
      });
    });

    const { latitude, longitude } = pos.coords;
    setCoords({ lat: Number(latitude.toFixed(6)), lng: Number(longitude.toFixed(6)) });

    const resp = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
        latitude
      )}&lon=${encodeURIComponent(longitude)}&accept-language=vi`
    );
    if (!resp.ok) throw new Error('Reverse geocode failed');
    const geo = await resp.json();
    const addr = geo.address || {};

    const street = [addr.house_number, addr.road].filter(Boolean).join(' ');
    const ward = addr.suburb || addr.quarter || addr.neighbourhood || addr.village || '';
    const districtText =
      addr.city_district || addr.district || addr.county || addr.town || geo.display_name || '';
    const shortAddress = [street, ward].filter(Boolean).join(', ') || geo.display_name || '';

    if (shortAddress) el.addressInput.value = shortAddress;
    const matched = matchDistrictFromText(`${districtText} ${geo.display_name || ''}`);
    if (matched) setFormDistrict(matched);
  } catch {
    showToast('Chưa lấy được GPS, bạn nhập tay địa chỉ nhé');
  } finally {
    el.locateBtn.disabled = false;
    el.locateBtn.textContent = '📍 Vị trí';
  }
}

function loadDemoSpots() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_DEMO_SPOTS_KEY) || 'null');
    if (Array.isArray(saved)) return saved;
  } catch {
    // ignore
  }
  return [];
}

function saveDemoSpots(spots) {
  localStorage.setItem(STORAGE_DEMO_SPOTS_KEY, JSON.stringify(spots.slice(0, 40)));
}

async function ensureSignedIn() {
  if (!state.auth || !state.authApi) return '';
  if (state.auth.currentUser?.uid) {
    state.currentUid = state.auth.currentUser.uid;
    return state.currentUid;
  }
  const cred = await state.authApi.signInAnonymously(state.auth);
  state.currentUid = cred.user?.uid || '';
  return state.currentUid;
}

async function deleteSpot(spot) {
  try {
    if (state.db && state.firestoreApi) {
      await ensureSignedIn();
      const ref = state.firestoreApi.doc(state.db, 'spots', spot.id);
      await state.firestoreApi.deleteDoc(ref);
    } else {
      state.spots = state.spots.filter((s) => s.id !== spot.id);
      saveDemoSpots(state.spots);
      renderAll();
    }
    el.detailModal.classList.add('hidden');
    showToast(`Đã xoá ${spot.name}`);
  } catch (err) {
    el.detailModal.classList.add('hidden');
    showToast(`Không thể xoá: ${err.message}`);
  }
}

async function connectBackend() {
  if (state.unsubscribe) {
    state.unsubscribe();
    state.unsubscribe = null;
  }
  if (state.authUnsubscribe) {
    state.authUnsubscribe();
    state.authUnsubscribe = null;
  }

  const resolved = resolveInitialConfig();
  state.activeConfig = resolved.config;
  state.configSource = resolved.source;

  if (!state.activeConfig) {
    el.liveDot.classList.add('demo');
    el.firebaseStatusLabel.textContent = 'Chế độ Demo · Cài Firebase';
    state.db = null;
    state.auth = null;
    state.currentUid = '';
    state.spots = loadDemoSpots();
    renderAll();
    return;
  }

  el.liveDot.classList.remove('demo');
  el.firebaseStatusLabel.textContent = `Live Firestore (${state.activeConfig.projectId})`;

  try {
    const [appMod, fsMod, authMod] = await Promise.all([
      import(`https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-app.js`),
      import(`https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-firestore.js`),
      import(`https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-auth.js`),
    ]);

    const appName = `food-locket-${state.activeConfig.projectId}`;
    const app =
      appMod.getApps().find((a) => a.name === appName) ||
      appMod.initializeApp(state.activeConfig, appName);
    const db = fsMod.getFirestore(app);
    const auth = authMod.getAuth(app);
    state.db = db;
    state.firestoreApi = fsMod;
    state.auth = auth;
    state.authApi = authMod;

    state.authUnsubscribe = authMod.onAuthStateChanged(auth, (user) => {
      state.currentUid = user?.uid || '';
    });

    if (!auth.currentUser) {
      authMod.signInAnonymously(auth).catch((err) => {
        showToast(`Chưa bật đăng nhập ẩn danh: ${err.message}`);
      });
    } else {
      state.currentUid = auth.currentUser.uid;
    }

    const q = fsMod.query(
      fsMod.collection(db, 'spots'),
      fsMod.orderBy('createdAt', 'desc'),
      fsMod.limit(80)
    );

    state.unsubscribe = fsMod.onSnapshot(
      q,
      (snapshot) => {
        state.spots = snapshot.docs.map((docSnap) => {
          const d = docSnap.data();
          const ts = d.createdAt?.toMillis ? d.createdAt.toMillis() : Date.now();
          return {
            id: docSnap.id,
            name: d.name || '',
            address: d.address || '',
            district: d.district || 'Khu vực khác',
            author: d.author || 'Ẩn danh',
            ownerUid: d.ownerUid || '',
            lat: typeof d.lat === 'number' ? d.lat : null,
            lng: typeof d.lng === 'number' ? d.lng : null,
            photoData: d.photoData || '',
            createdAtMs: ts,
          };
        });
        renderAll();
      },
      (err) => {
        showToast(`Lỗi đồng bộ Firestore: ${err.message}`);
      }
    );
  } catch (err) {
    showToast(`Lỗi kết nối Firebase: ${err.message}`);
  }
}

async function copyAppLink() {
  const url = getShareUrl();
  if (navigator.share) {
    try {
      await navigator.share({
        title: 'Food Locket — Chia sẻ quán ngon',
        text: 'Vào chụp ảnh & share quán ngon cùng nhóm nhé!',
        url,
      });
      return;
    } catch {
      // fall back to copy
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    showToast('Đã copy link gửi bạn bè');
  } catch {
    window.prompt('Copy link gửi bạn bè:', url);
  }
}

function wireEvents() {
  el.menuDistrictBtn.addEventListener('click', () =>
    switchTab(state.activeTab === 'explore' ? 'feed' : 'explore')
  );
  el.brandResetBtn.addEventListener('click', () => {
    state.districtFilter = '';
    state.onlyLiked = false;
    switchTab('feed');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  el.shareTopBtn.addEventListener('click', copyAppLink);

  el.clearFilterBtn.addEventListener('click', () => {
    state.districtFilter = '';
    state.onlyLiked = false;
    renderAll();
  });

  el.dockFeedBtn.addEventListener('click', () => switchTab('feed'));
  el.dockExploreBtn.addEventListener('click', () => switchTab('explore'));
  el.dockAddBtn.addEventListener('click', openCaptureModal);
  el.dockProfileBtn.addEventListener('click', () => {
    el.authorInput.value = getAuthorName();
    el.savedFilterLabel.textContent = state.onlyLiked
      ? 'Đang xem quán đã thả tim (bấm để tắt)'
      : `Xem các quán đã thả tim (${state.likedIds.size})`;
    el.profileModal.classList.remove('hidden');
  });

  el.searchInput.addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderDistrictBoard();
  });

  // Capture Sheet
  el.closeCaptureBtn.addEventListener('click', () => el.captureModal.classList.add('hidden'));
  el.captureModal.addEventListener('click', (e) => {
    if (e.target === el.captureModal) el.captureModal.classList.add('hidden');
  });
  el.captureBox.addEventListener('click', (e) => {
    if (e.target === el.retakeBtn) return;
    if (!state.photoData) el.cameraInput.click();
  });
  el.retakeBtn.addEventListener('click', () => el.cameraInput.click());
  el.pickGalleryBtn.addEventListener('click', () => el.galleryInput.click());
  el.cameraInput.addEventListener('change', (e) => handleFileSelected(e.target.files?.[0]));
  el.galleryInput.addEventListener('change', (e) => handleFileSelected(e.target.files?.[0]));
  el.locateBtn.addEventListener('click', fillCurrentLocation);
  el.clearGpsBtn.addEventListener('click', () => setCoords(null));

  // Profile & Settings
  el.closeProfileBtn.addEventListener('click', () => el.profileModal.classList.add('hidden'));
  el.profileModal.addEventListener('click', (e) => {
    if (e.target === el.profileModal) el.profileModal.classList.add('hidden');
  });
  el.authorInput.addEventListener('input', (e) => {
    localStorage.setItem(STORAGE_AUTHOR_KEY, e.target.value.trim().slice(0, 40));
    updateAvatarBadge();
  });
  el.copyLinkMenuBtn.addEventListener('click', () => {
    el.profileModal.classList.add('hidden');
    copyAppLink();
  });
  el.toggleSavedFilterBtn.addEventListener('click', () => {
    state.onlyLiked = !state.onlyLiked;
    state.districtFilter = '';
    el.profileModal.classList.add('hidden');
    switchTab('feed');
  });
  el.openFirebaseBtn.addEventListener('click', () => {
    el.profileModal.classList.add('hidden');
    el.configError.classList.add('hidden');
    if (state.activeConfig) {
      el.configTextarea.value = JSON.stringify(state.activeConfig, null, 2);
    }
    el.firebaseModal.classList.remove('hidden');
  });

  // Firebase Modal
  el.closeFirebaseBtn.addEventListener('click', () => el.firebaseModal.classList.add('hidden'));
  el.firebaseModal.addEventListener('click', (e) => {
    if (e.target === el.firebaseModal) el.firebaseModal.classList.add('hidden');
  });
  el.saveConfigBtn.addEventListener('click', async () => {
    const parsed = parseFirebaseConfigInput(el.configTextarea.value);
    if (!parsed) {
      el.configError.textContent = 'Chưa tìm thấy apiKey / projectId / appId hợp lệ.';
      el.configError.classList.remove('hidden');
      return;
    }
    localStorage.setItem(STORAGE_CONFIG_KEY, JSON.stringify(parsed));
    window.location.hash = `cfg=${encodeConfigHash(parsed)}`;
    el.firebaseModal.classList.add('hidden');
    await connectBackend();
    showToast('Đã kết nối Firebase Firestore');
  });
  el.resetConfigBtn.addEventListener('click', async () => {
    localStorage.removeItem(STORAGE_CONFIG_KEY);
    if (window.location.hash) {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    el.firebaseModal.classList.add('hidden');
    await connectBackend();
    showToast('Đã về cấu hình mặc định');
  });

  // Detail Sheet
  el.closeDetailBtn.addEventListener('click', () => el.detailModal.classList.add('hidden'));
  el.detailModal.addEventListener('click', (e) => {
    if (e.target === el.detailModal) el.detailModal.classList.add('hidden');
  });

  // Form Submit
  el.spotForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (state.isSubmitting) return;
    el.formError.classList.add('hidden');

    const validated = validateSpotInput({
      name: el.nameInput.value,
      address: el.addressInput.value,
      district: state.selectedDistrict,
      photoData: state.photoData,
      author: getAuthorName(),
      lat: state.coords?.lat,
      lng: state.coords?.lng,
    });

    if (validated.error) {
      el.formError.textContent = validated.error;
      el.formError.classList.remove('hidden');
      return;
    }

    const isEditing = Boolean(state.editingSpotId);
    state.isSubmitting = true;
    el.submitBtn.disabled = true;
    el.submitBtn.textContent = isEditing ? 'Đang lưu...' : 'Đang gửi...';

    try {
      if (state.db && state.firestoreApi) {
        const uid = await ensureSignedIn();
        if (!uid) {
          throw new Error('Không xác thực được phiên gửi bài (hãy thử tải lại trang).');
        }
        if (isEditing) {
          const ref = state.firestoreApi.doc(state.db, 'spots', state.editingSpotId);
          await state.firestoreApi.updateDoc(ref, {
            ...validated.data,
            lat: validated.data.lat ?? null,
            lng: validated.data.lng ?? null,
            ownerUid: uid,
          });
        } else {
          await state.firestoreApi.addDoc(state.firestoreApi.collection(state.db, 'spots'), {
            ...validated.data,
            ownerUid: uid,
            createdAt: state.firestoreApi.serverTimestamp(),
          });
        }
      } else {
        if (isEditing) {
          state.spots = state.spots.map((s) =>
            s.id === state.editingSpotId ? { ...s, ...validated.data } : s
          );
        } else {
          const item = {
            id: `demo-${Date.now()}`,
            ...validated.data,
            ownerUid: 'demo',
            createdAtMs: Date.now(),
          };
          state.spots = [item, ...state.spots];
        }
        saveDemoSpots(state.spots);
        renderAll();
      }

      const savedName = validated.data.name;
      const savedDistrict = validated.data.district;
      resetCaptureForm();
      el.captureModal.classList.add('hidden');
      state.districtFilter = '';
      state.onlyLiked = false;
      switchTab('feed');
      showToast(
        isEditing
          ? `Đã cập nhật ${savedName} (${savedDistrict})`
          : `Đã gửi ${savedName} (${savedDistrict})`
      );
    } catch (err) {
      el.formError.textContent = `${isEditing ? 'Lưu' : 'Gửi'} thất bại: ${err.message}`;
      el.formError.classList.remove('hidden');
    } finally {
      state.isSubmitting = false;
      el.submitBtn.disabled = false;
      el.submitBtn.textContent = state.editingSpotId ? 'Lưu thay đổi' : 'Gửi quán';
    }
  });
}

// Init
updateAvatarBadge();
renderDistrictChips();
wireEvents();
connectBackend();

import {
  buildGoogleMapsUrl,
  buildLatestPhotoStories,
  buildNotificationPayloads,
  buildPinCredentials,
  canDeleteComment,
  canManageSpot,
  dedupePlaceSuggestions,
  extractMentionsFromText,
  filterMentionCandidates,
  formatPhotonSuggestion,
  formatTopbarNotifSummary,
  getActiveMentionQuery,
  getCommentPhotoPreview,
  getRatingReaction,
  getSpotPhotos,
  isValidFirebaseConfig,
  MAX_PHOTOS_PER_SPOT,
  normalizePin,
  rankSpotsForEatToday,
  resolvePhotoFrameAspect,
  sanitizeAvatarData,
  sanitizeRatingsMap,
  summarizeSpotRatings,
  tokenizeCommentMentions,
  validateCommentInput,
  validateSpotInput,
} from './config-utils.js?v=27';
import { DISTRICTS, getDistrictCentroid, matchDistrictFromText, resolveDistrictFromGeocode } from './districts.js?v=27';
import { fetchRestaurantCatalog, findNearbyRestaurants, pickDailyRestaurant } from './restaurant-discovery.js?v=28';
import { DEFAULT_FIREBASE_CONFIG } from './firebase-config.js?v=27';

const DEFAULT_APP_ICON_URL = './icon-180.png?v=27';
const TOPBAR_NOTIF_ROTATE_MS = 700;

const ICON_SVG = {
  check:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
  heart:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>',
  comment:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>',
  at:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/></svg>',
  send:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>',
  shuffle:
    '<svg class="inline-svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/></svg>',
};

const STORAGE_DEMO_SPOTS_KEY = 'food_locket_demo_spots_v1';
const STORAGE_DEMO_COMMENTS_KEY = 'food_locket_demo_comments_v1';
const STORAGE_DEMO_PROFILES_KEY = 'food_locket_demo_profiles_v1';
const STORAGE_DEMO_NOTIFS_KEY = 'food_locket_demo_notifs_v1';
const STORAGE_PIN_KEY = 'food_locket_pin_v1';
const STORAGE_AUTHOR_KEY = 'food_locket_author_v1';
const STORAGE_AVATAR_KEY = 'food_locket_avatar_v1';
const STORAGE_LIKES_KEY = 'food_locket_likes_v1';
const STORAGE_RATINGS_KEY = 'food_locket_ratings_v1';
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
  db: null,
  firestoreApi: null,
  auth: null,
  authApi: null,
  authUnsubscribe: null,
  spotsUnsubscribe: null,
  commentsUnsubscribe: null,
  profilesUnsubscribe: null,
  notifsUnsubscribe: null,
  notifsSubscribedPin: '',
  currentUid: '',
  accountPin: normalizePin(localStorage.getItem(STORAGE_PIN_KEY) || ''),
  pinRevealed: false,
  pendingAction: null,
  pinDraft: { pin: '', exists: false, existingProfile: null, newAvatar: '' },
  profilesByPin: new Map(),
  profilesByUid: new Map(),
  isLoadingSpots: true,
  isLoadingComments: true,
  isLoadingNotifs: false,
  spots: [],
  comments: [],
  commentsBySpot: new Map(),
  notifications: [],
  topbarNotifIdx: 0,
  topbarNotifTimer: null,
  topbarNotifWasVisible: false,
  activeTab: 'feed',
  districtFilter: '',
  onlyLiked: false,
  searchQuery: '',
  selectedDistrict: '',
  editingSpotId: null,
  activeCommentSpotId: null,
  commentPhotoData: '',
  commentMentions: new Map(),
  activeMention: null,
  userCoords: null,
  eatTodayLoadingGps: false,
  eatTodayMode: 'group',
  eatTodayArea: null,
  restaurantCatalog: [],
  restaurantCatalogStatus: 'idle',
  eatTodayItems: [],
  eatTodayIdx: 0,
  storySlides: [],
  storyIdx: 0,
  coords: null,
  photos: [],
  activePhotoIdx: 0,
  replaceActivePhoto: false,
  isSubmitting: false,
  isSendingComment: false,
  isSyncingProfile: false,
  likedIds: loadLikedIds(),
  ratings: loadRatings(),
  openRatingSpotId: '',
};

const el = {
  menuDistrictBtn: document.getElementById('menuDistrictBtn'),
  brandResetBtn: document.getElementById('brandResetBtn'),
  topbarNotifPill: document.getElementById('topbarNotifPill'),
  topbarNotifSlide: document.getElementById('topbarNotifSlide'),
  topbarNotifAvatar: document.getElementById('topbarNotifAvatar'),
  topbarNotifText: document.getElementById('topbarNotifText'),
  topbarNotifIcon: document.getElementById('topbarNotifIcon'),
  notifTopBtn: document.getElementById('notifTopBtn'),
  notifBadge: document.getElementById('notifBadge'),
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
  dockAvatarImg: document.getElementById('dockAvatarImg'),
  toast: document.getElementById('toast'),
  cameraInput: document.getElementById('cameraInput'),
  galleryInput: document.getElementById('galleryInput'),
  avatarInput: document.getElementById('avatarInput'),
  pinAvatarInput: document.getElementById('pinAvatarInput'),
  commentPhotoInput: document.getElementById('commentPhotoInput'),
  captureModal: document.getElementById('captureModal'),
  captureModalTitle: document.getElementById('captureModalTitle'),
  closeCaptureBtn: document.getElementById('closeCaptureBtn'),
  captureBox: document.getElementById('captureBox'),
  capturePrompt: document.getElementById('capturePrompt'),
  previewImg: document.getElementById('previewImg'),
  retakeBtn: document.getElementById('retakeBtn'),
  photoThumbStrip: document.getElementById('photoThumbStrip'),
  pickGalleryBtn: document.getElementById('pickGalleryBtn'),
  photoMeta: document.getElementById('photoMeta'),
  spotForm: document.getElementById('spotForm'),
  nameInput: document.getElementById('nameInput'),
  nameSuggestions: document.getElementById('nameSuggestions'),
  noteInput: document.getElementById('noteInput'),
  addressInput: document.getElementById('addressInput'),
  locateBtn: document.getElementById('locateBtn'),
  gpsPinBadge: document.getElementById('gpsPinBadge'),
  clearGpsBtn: document.getElementById('clearGpsBtn'),
  districtSelect: document.getElementById('districtSelect'),
  submitBtn: document.getElementById('submitBtn'),
  formError: document.getElementById('formError'),
  commentsModal: document.getElementById('commentsModal'),
  commentsTitle: document.getElementById('commentsTitle'),
  closeCommentsBtn: document.getElementById('closeCommentsBtn'),
  commentsList: document.getElementById('commentsList'),
  commentForm: document.getElementById('commentForm'),
  mentionMenu: document.getElementById('mentionMenu'),
  commentPhotoBtn: document.getElementById('commentPhotoBtn'),
  commentPhotoPreviewWrap: document.getElementById('commentPhotoPreviewWrap'),
  commentPhotoPreviewImg: document.getElementById('commentPhotoPreviewImg'),
  commentPhotoStatus: document.getElementById('commentPhotoStatus'),
  removeCommentPhotoBtn: document.getElementById('removeCommentPhotoBtn'),
  commentTextInput: document.getElementById('commentTextInput'),
  commentSendBtn: document.getElementById('commentSendBtn'),
  notifModal: document.getElementById('notifModal'),
  closeNotifBtn: document.getElementById('closeNotifBtn'),
  markAllReadBtn: document.getElementById('markAllReadBtn'),
  notifList: document.getElementById('notifList'),
  pinModal: document.getElementById('pinModal'),
  closePinBtn: document.getElementById('closePinBtn'),
  pinInput: document.getElementById('pinInput'),
  pinLoadingRow: document.getElementById('pinLoadingRow'),
  pinExistingBox: document.getElementById('pinExistingBox'),
  pinExistingAvatar: document.getElementById('pinExistingAvatar'),
  pinExistingName: document.getElementById('pinExistingName'),
  pinExistingSub: document.getElementById('pinExistingSub'),
  pinNewBox: document.getElementById('pinNewBox'),
  pinNewAvatarBtn: document.getElementById('pinNewAvatarBtn'),
  pinNewAvatarInitial: document.getElementById('pinNewAvatarInitial'),
  pinNewAvatarImg: document.getElementById('pinNewAvatarImg'),
  pinNewAvatarTextBtn: document.getElementById('pinNewAvatarTextBtn'),
  pinNewNameInput: document.getElementById('pinNewNameInput'),
  pinConfirmBtn: document.getElementById('pinConfirmBtn'),
  pinError: document.getElementById('pinError'),
  profileModal: document.getElementById('profileModal'),
  closeProfileBtn: document.getElementById('closeProfileBtn'),
  profileAvatarPreviewBtn: document.getElementById('profileAvatarPreviewBtn'),
  profileAvatarInitial: document.getElementById('profileAvatarInitial'),
  profileAvatarImg: document.getElementById('profileAvatarImg'),
  changeAvatarBtn: document.getElementById('changeAvatarBtn'),
  removeAvatarBtn: document.getElementById('removeAvatarBtn'),
  profilePinPill: document.getElementById('profilePinPill'),
  authorInput: document.getElementById('authorInput'),
  saveProfileNameBtn: document.getElementById('saveProfileNameBtn'),
  copyLinkMenuBtn: document.getElementById('copyLinkMenuBtn'),
  toggleSavedFilterBtn: document.getElementById('toggleSavedFilterBtn'),
  savedFilterLabel: document.getElementById('savedFilterLabel'),
  switchAccountBtn: document.getElementById('switchAccountBtn'),
  switchAccountLabel: document.getElementById('switchAccountLabel'),
  detailModal: document.getElementById('detailModal'),
  closeDetailBtn: document.getElementById('closeDetailBtn'),
  detailTitle: document.getElementById('detailTitle'),
  detailContent: document.getElementById('detailContent'),
  eatTodayModal: document.getElementById('eatTodayModal'),
  closeEatTodayBtn: document.getElementById('closeEatTodayBtn'),
  eatTodayStatus: document.getElementById('eatTodayStatus'),
  eatTodayGroupBtn: document.getElementById('eatTodayGroupBtn'),
  eatTodayDiscoverBtn: document.getElementById('eatTodayDiscoverBtn'),
  eatTodayAreaRow: document.getElementById('eatTodayAreaRow'),
  eatTodayAreaSelect: document.getElementById('eatTodayAreaSelect'),
  eatTodayGpsBtn: document.getElementById('eatTodayGpsBtn'),
  eatTodayBody: document.getElementById('eatTodayBody'),
  storyViewerModal: document.getElementById('storyViewerModal'),
  storyProgressBars: document.getElementById('storyProgressBars'),
  storyViewerAvatar: document.getElementById('storyViewerAvatar'),
  storyViewerTitle: document.getElementById('storyViewerTitle'),
  storyViewerSub: document.getElementById('storyViewerSub'),
  closeStoryViewerBtn: document.getElementById('closeStoryViewerBtn'),
  storyViewerStage: document.getElementById('storyViewerStage'),
  storyViewerImg: document.getElementById('storyViewerImg'),
  storyPrevZone: document.getElementById('storyPrevZone'),
  storyNextZone: document.getElementById('storyNextZone'),
  storyViewerCaption: document.getElementById('storyViewerCaption'),
  storyLikeBtn: document.getElementById('storyLikeBtn'),
  storyLikeLabel: document.getElementById('storyLikeLabel'),
  storyCommentBtn: document.getElementById('storyCommentBtn'),
  storyCommentLabel: document.getElementById('storyCommentLabel'),
  storyMapBtn: document.getElementById('storyMapBtn'),
  photoLightbox: document.getElementById('photoLightbox'),
  lightboxImg: document.getElementById('lightboxImg'),
};

let toastTimer = null;
let lastAppIconSource = null;
let appIconSeq = 0;

function setHeadIconLinks(href) {
  const favicon = document.getElementById('appFavicon');
  if (favicon) favicon.setAttribute('href', href);

  const oldTouch = document.getElementById('appleTouchIcon');
  if (oldTouch) oldTouch.remove();
  const nextTouch = document.createElement('link');
  nextTouch.id = 'appleTouchIcon';
  nextTouch.rel = 'apple-touch-icon';
  nextTouch.sizes = '180x180';
  nextTouch.href = href;
  document.head.appendChild(nextTouch);
}

async function updateAppHomeIcon(avatarData) {
  const clean = getAccountPin() ? sanitizeAvatarData(avatarData) : '';
  if (clean === lastAppIconSource) return;
  lastAppIconSource = clean;
  const seq = ++appIconSeq;

  if (!clean) {
    setHeadIconLinks(DEFAULT_APP_ICON_URL);
    return;
  }

  try {
    const img = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = clean;
    });
    if (seq !== appIconSeq) return;

    const canvas = document.createElement('canvas');
    canvas.width = 180;
    canvas.height = 180;
    const ctx = canvas.getContext('2d');
    // Solid opaque fill prevents iOS black artifacts around masked icons
    ctx.fillStyle = '#fff5ec';
    ctx.fillRect(0, 0, 180, 180);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const side = Math.min(img.naturalWidth || 180, img.naturalHeight || 180);
    const sx = Math.round(((img.naturalWidth || side) - side) / 2);
    const sy = Math.round(((img.naturalHeight || side) - side) / 2);
    ctx.drawImage(img, sx, sy, side, side, 0, 0, 180, 180);

    const pngDataUrl = canvas.toDataURL('image/png');
    if (seq === appIconSeq) {
      setHeadIconLinks(pngDataUrl);
    }
  } catch {
    if (seq === appIconSeq) {
      setHeadIconLinks(DEFAULT_APP_ICON_URL);
    }
  }
}

function hasOpenModal() {
  return Boolean(
    document.querySelector('.modal-backdrop:not(.hidden), .story-viewer-backdrop:not(.hidden)')
  );
}

function showToast(message, variant = 'default', durationMs = 2800) {
  const floating = hasOpenModal();
  el.toast.replaceChildren();
  el.toast.className = [
    'toast',
    variant === 'success' ? 'success' : '',
    floating ? 'toast-floating' : '',
  ]
    .filter(Boolean)
    .join(' ');
  if (variant === 'success') {
    const check = document.createElement('span');
    check.className = 'toast-check';
    check.innerHTML = ICON_SVG.check;
    el.toast.appendChild(check);
  }
  const text = document.createElement('span');
  text.className = 'toast-text';
  text.textContent = message;
  el.toast.appendChild(text);
  el.toast.classList.remove('hidden');
  document.body.classList.toggle('toast-open', !floating);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.toast.classList.add('hidden');
    document.body.classList.remove('toast-open');
  }, durationMs);
}

function createLoadingBox(label = 'Đang tải...') {
  const box = document.createElement('div');
  box.className = 'loading-box';
  const spinner = document.createElement('span');
  spinner.className = 'spinner';
  const text = document.createElement('span');
  text.textContent = label;
  box.appendChild(spinner);
  box.appendChild(text);
  return box;
}

function setButtonLoading(btn, label) {
  btn.replaceChildren();
  const spin = document.createElement('span');
  spin.className = 'btn-spinner';
  const txt = document.createElement('span');
  txt.textContent = label;
  btn.appendChild(spin);
  btn.appendChild(txt);
}

function loadLikedIds() {
  try {
    const arr = JSON.parse(localStorage.getItem(STORAGE_LIKES_KEY) || '[]');
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

function loadRatings() {
  try {
    return sanitizeRatingsMap(JSON.parse(localStorage.getItem(STORAGE_RATINGS_KEY) || '{}'));
  } catch {
    return {};
  }
}

function saveLikedIds() {
  localStorage.setItem(STORAGE_LIKES_KEY, JSON.stringify([...state.likedIds]));
  updateCachedOwnProfile({ likedIds: [...state.likedIds] });
  syncCurrentProfileToServer();
}

function saveRatings() {
  const clean = sanitizeRatingsMap(state.ratings);
  state.ratings = clean;
  localStorage.setItem(STORAGE_RATINGS_KEY, JSON.stringify(clean));
  updateCachedOwnProfile({ ratings: clean });
  syncCurrentProfileToServer();
}

function setSpotRating(spot, score) {
  if (!spot?.id) return;
  const current = state.ratings[spot.id] || 0;
  const next = current === score ? 0 : score;
  if (next > 0) {
    state.ratings[spot.id] = next;
  } else {
    delete state.ratings[spot.id];
  }
  saveRatings();
  if (next > 0) {
    showToast(`${next}★ · ${getRatingReaction(next)}`, 'success', 2600);
  } else {
    showToast('Đã bỏ chấm sao');
  }
  state.openRatingSpotId = '';
  renderAll();
}

function countSpotLikes(spotId) {
  let count = 0;
  let countedOwnPin = false;
  for (const profile of state.profilesByPin.values()) {
    if (state.accountPin && profile.pin === state.accountPin) {
      countedOwnPin = true;
      if (state.likedIds.has(spotId)) count += 1;
    } else if (Array.isArray(profile.likedIds) && profile.likedIds.includes(spotId)) {
      count += 1;
    }
  }
  if (!countedOwnPin && state.likedIds.has(spotId)) {
    count += 1;
  }
  return count;
}

function getAccountPin() {
  return state.accountPin;
}

function setAccountPin(rawPin) {
  const clean = normalizePin(rawPin);
  state.accountPin = clean;
  if (clean) localStorage.setItem(STORAGE_PIN_KEY, clean);
  else localStorage.removeItem(STORAGE_PIN_KEY);
  state.pinRevealed = false;
  updateProfilePinUi();
  subscribeNotifications();
}

function updateProfilePinUi() {
  if (state.accountPin) {
    el.profilePinPill.classList.remove('hidden');
    el.profilePinPill.textContent = state.pinRevealed
      ? `Mã đăng nhập: ${state.accountPin} (bấm để ẩn)`
      : 'Mã đăng nhập: •••• (bấm để xem)';
    el.switchAccountLabel.textContent = 'Đổi sang mã 4 số khác';
  } else {
    el.profilePinPill.classList.add('hidden');
    el.switchAccountLabel.textContent = 'Tạo / Đăng nhập bằng mã 4 số';
  }
}

function updateCachedOwnProfile(patch) {
  if (!state.accountPin) return;
  const prev = state.profilesByPin.get(state.accountPin) || {
    pin: state.accountPin,
    name: (localStorage.getItem(STORAGE_AUTHOR_KEY) || '').trim() || `Bạn #${state.accountPin}`,
    avatar: sanitizeAvatarData(localStorage.getItem(STORAGE_AVATAR_KEY) || ''),
    likedIds: [...state.likedIds],
    ratings: { ...state.ratings },
    ownerUid: state.currentUid || '',
  };
  const next = { ...prev, ...patch };
  state.profilesByPin.set(state.accountPin, next);
  if (next.ownerUid) state.profilesByUid.set(next.ownerUid, next);
  if (state.currentUid) state.profilesByUid.set(state.currentUid, next);
}

function getAuthorName() {
  const localName = (localStorage.getItem(STORAGE_AUTHOR_KEY) || '').trim();
  if (localName) return localName;
  const liveProfile = state.accountPin ? state.profilesByPin.get(state.accountPin) : null;
  return (liveProfile?.name || '').trim();
}

function setAuthorName(val) {
  const clean = String(val || '').trim().slice(0, 40);
  localStorage.setItem(STORAGE_AUTHOR_KEY, clean);
  updateCachedOwnProfile({ name: clean || (state.accountPin ? `Bạn #${state.accountPin}` : '') });
  updateAvatarBadge();
}

function getAuthorAvatar() {
  return sanitizeAvatarData(localStorage.getItem(STORAGE_AVATAR_KEY) || '');
}

function setAuthorAvatar(dataUrl) {
  const clean = sanitizeAvatarData(dataUrl);
  if (clean) localStorage.setItem(STORAGE_AVATAR_KEY, clean);
  else localStorage.removeItem(STORAGE_AVATAR_KEY);
  updateCachedOwnProfile({ avatar: clean });
  updateAvatarBadge();
}

function resolveAuthorInfo(item) {
  const liveProfile =
    (item?.authorPin && state.profilesByPin.get(item.authorPin)) ||
    (item?.ownerUid && state.profilesByUid.get(item.ownerUid)) ||
    null;
  const isOwn =
    (state.accountPin && item?.authorPin === state.accountPin) ||
    (state.currentUid && item?.ownerUid && item.ownerUid === state.currentUid);

  if (liveProfile) {
    return {
      name: liveProfile.name || item?.author || 'Ẩn danh',
      avatar: sanitizeAvatarData(liveProfile.avatar || ''),
    };
  }

  const name = (isOwn ? getAuthorName() : '') || item?.author || 'Ẩn danh';
  const avatar = sanitizeAvatarData((isOwn ? getAuthorAvatar() : '') || item?.authorAvatar || '');
  return { name, avatar };
}

function renderAvatarBox(container, avatarSrc, fallbackLabel) {
  container.replaceChildren();
  const clean = sanitizeAvatarData(avatarSrc);
  if (clean) {
    const img = document.createElement('img');
    img.className = 'avatar-fill';
    img.src = clean;
    img.alt = fallbackLabel || 'Avatar';
    container.appendChild(img);
  } else {
    container.textContent = getInitial(fallbackLabel);
  }
}

function updateAvatarBadge() {
  const name = getAuthorName();
  const initial = name ? name.charAt(0).toUpperCase() : 'F';
  const avatar = getAuthorAvatar();

  el.dockAvatarInitial.textContent = initial;
  el.profileAvatarInitial.textContent = initial;

  if (avatar) {
    el.dockAvatarImg.src = avatar;
    el.dockAvatarImg.classList.remove('hidden');
    el.dockAvatarInitial.classList.add('hidden');
    el.profileAvatarImg.src = avatar;
    el.profileAvatarImg.classList.remove('hidden');
    el.profileAvatarInitial.classList.add('hidden');
    el.removeAvatarBtn.classList.remove('hidden');
  } else {
    el.dockAvatarImg.src = '';
    el.dockAvatarImg.classList.add('hidden');
    el.dockAvatarInitial.classList.remove('hidden');
    el.profileAvatarImg.src = '';
    el.profileAvatarImg.classList.add('hidden');
    el.profileAvatarInitial.classList.remove('hidden');
    el.removeAvatarBtn.classList.add('hidden');
  }
  updateProfilePinUi();
  updateAppHomeIcon(avatar);
}

function fillAvatarElement(container, item, fallbackLabel) {
  const { name, avatar } = resolveAuthorInfo(item);
  renderAvatarBox(container, avatar, name || fallbackLabel);
}

function getShareUrl() {
  return `${window.location.origin}${window.location.pathname}`;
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

function rebuildCommentsIndex() {
  const map = new Map();
  for (const c of state.comments) {
    if (!map.has(c.spotId)) map.set(c.spotId, []);
    map.get(c.spotId).push(c);
  }
  state.commentsBySpot = map;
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

function toggleSpotLike(spot) {
  if (!spot?.id) return false;
  const willLike = !state.likedIds.has(spot.id);
  if (willLike) state.likedIds.add(spot.id);
  else state.likedIds.delete(spot.id);
  saveLikedIds();
  sendLikeNotification(spot, willLike);
  renderAll();
  return willLike;
}

function renderStoryStrip() {
  el.storyStrip.replaceChildren();

  // 1. Facebook-style Create Story Card ("Chụp mới")
  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'story-card story-card-create';
  addBtn.addEventListener('click', openCaptureModal);

  const createTop = document.createElement('div');
  createTop.className = 'story-create-top';
  const myAvatar = getAuthorAvatar();
  if (myAvatar) {
    const img = document.createElement('img');
    img.src = myAvatar;
    img.alt = 'Chụp mới';
    createTop.appendChild(img);
  } else {
    createTop.innerHTML =
      '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>';
  }

  const plus = document.createElement('span');
  plus.className = 'story-create-plus';
  plus.textContent = '+';

  const createBottom = document.createElement('div');
  createBottom.className = 'story-create-bottom';
  createBottom.textContent = 'Chụp mới';

  addBtn.appendChild(createTop);
  addBtn.appendChild(plus);
  addBtn.appendChild(createBottom);
  el.storyStrip.appendChild(addBtn);

  // 2. "Hôm nay ăn gì?" Nearby Recommender Card
  const eatBtn = document.createElement('button');
  eatBtn.type = 'button';
  eatBtn.className = 'story-card story-card-eat';
  eatBtn.addEventListener('click', openEatTodayModal);

  const featuredEat = rankSpotsForEatToday(state.spots, state.userCoords)[0]?.spot;
  const featuredEatPhoto = featuredEat ? getSpotPhotos(featuredEat)[0] : '';
  if (featuredEatPhoto) {
    const bg = document.createElement('img');
    bg.className = 'story-card-bg';
    bg.src = featuredEatPhoto;
    bg.alt = 'Hôm nay ăn gì?';
    bg.loading = 'lazy';
    eatBtn.appendChild(bg);
  }
  const eatScrim = document.createElement('span');
  eatScrim.className = 'story-card-scrim';
  const eatTitle = document.createElement('span');
  eatTitle.className = 'story-card-title';
  eatTitle.textContent = 'Hôm nay ăn gì?';
  eatBtn.appendChild(eatScrim);
  eatBtn.appendChild(eatTitle);
  el.storyStrip.appendChild(eatBtn);

  // 3. "Bản tin mới" Latest Photos Story Viewer Card
  const latestSlides = buildLatestPhotoStories(state.spots, state.comments, { maxItems: 1 });
  const latestBtn = document.createElement('button');
  latestBtn.type = 'button';
  latestBtn.className = 'story-card story-card-latest';
  latestBtn.addEventListener('click', openStoryViewerModal);

  if (latestSlides[0]?.photoUrl) {
    const bg = document.createElement('img');
    bg.className = 'story-card-bg';
    bg.src = latestSlides[0].photoUrl;
    bg.alt = 'Tin';
    bg.loading = 'lazy';
    latestBtn.appendChild(bg);
  }
  const latestScrim = document.createElement('span');
  latestScrim.className = 'story-card-scrim';
  const latestTitle = document.createElement('span');
  latestTitle.className = 'story-card-title';
  latestTitle.textContent = 'Tin';
  latestBtn.appendChild(latestScrim);
  latestBtn.appendChild(latestTitle);
  el.storyStrip.appendChild(latestBtn);

  // 4. District Story Cards (clean FB rectangles, NO number badges)
  const latestByDistrict = new Map();
  for (const spot of state.spots) {
    if (!latestByDistrict.has(spot.district)) {
      latestByDistrict.set(spot.district, spot);
    }
  }

  for (const d of DISTRICTS) {
    const sample = latestByDistrict.get(d.value);
    if (!sample) continue;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `story-card ${state.districtFilter === d.value ? 'active' : ''}`;
    btn.addEventListener('click', () => setDistrictFilter(d.value));

    const cover = getSpotPhotos(sample)[0];
    if (cover) {
      const img = document.createElement('img');
      img.className = 'story-card-bg';
      img.src = cover;
      img.alt = d.value;
      img.loading = 'lazy';
      btn.appendChild(img);
    }

    const scrim = document.createElement('span');
    scrim.className = 'story-card-scrim';

    const title = document.createElement('span');
    title.className = 'story-card-title';
    title.textContent = d.label;

    btn.appendChild(scrim);
    btn.appendChild(title);
    el.storyStrip.appendChild(btn);
  }
}

async function loadRestaurantCatalog({ retry = false } = {}) {
  if (state.restaurantCatalogStatus !== 'idle' && !(retry && state.restaurantCatalogStatus === 'error')) {
    return;
  }
  state.restaurantCatalogStatus = 'loading';
  try {
    state.restaurantCatalog = await fetchRestaurantCatalog();
    state.restaurantCatalogStatus = 'ready';
  } catch {
    state.restaurantCatalogStatus = 'error';
  }
  if (state.activeTab === 'feed') renderFeed();
  renderEatTodayModal();
}

function requestUserLocationForEatToday({ discover = false } = {}) {
  if (!navigator.geolocation || state.eatTodayLoadingGps) return;
  state.eatTodayLoadingGps = true;
  renderEatTodayModal();
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      state.userCoords = {
        lat: Number(pos.coords.latitude.toFixed(6)),
        lng: Number(pos.coords.longitude.toFixed(6)),
      };
      state.eatTodayLoadingGps = false;
      if (discover) state.eatTodayArea = '';
      if (discover || state.eatTodayMode === 'group') state.eatTodayIdx = 0;
      renderEatTodayModal();
      renderStoryStrip();
    },
    () => {
      state.eatTodayLoadingGps = false;
      if (discover) showToast('Không lấy được vị trí. Bạn vẫn có thể chọn khu vực.');
      renderEatTodayModal();
    },
    { enableHighAccuracy: false, timeout: 4500, maximumAge: 300000 }
  );
}

function setEatTodayMode(mode) {
  state.eatTodayMode = mode;
  state.eatTodayIdx = 0;
  if (mode === 'nearby') {
    if (state.eatTodayArea === null) {
      state.eatTodayArea = state.userCoords ? '' : (
        getDistrictCentroid(state.districtFilter) ? state.districtFilter : 'Quận 1'
      );
    }
    loadRestaurantCatalog();
  }
  renderEatTodayModal();
}

function openEatTodayModal(mode = 'group') {
  el.eatTodayModal.classList.remove('hidden');
  setEatTodayMode(mode);
  if (mode === 'group' && !state.userCoords && state.spots.length > 0) {
    requestUserLocationForEatToday();
  }
}

function buildDiscoveredRestaurant(place, label, distanceLabel = '') {
  const card = document.createElement('article');
  card.className = 'eat-card';

  const sourceLabel = document.createElement('p');
  sourceLabel.className = 'restaurant-label';
  sourceLabel.textContent = label;
  const title = document.createElement('h3');
  title.className = 'eat-spot-name';
  title.textContent = place.name;
  card.append(sourceLabel, title);

  const description = [place.address, distanceLabel].filter(Boolean).join(' · ');
  if (description) {
    const meta = document.createElement('p');
    meta.className = 'eat-spot-meta';
    meta.textContent = description;
    card.appendChild(meta);
  }

  const actions = document.createElement('div');
  actions.className = 'eat-actions-bar';
  const map = document.createElement('a');
  map.className = 'eat-action-chip';
  map.href = buildGoogleMapsUrl(place);
  map.target = '_blank';
  map.rel = 'noopener noreferrer';
  map.textContent = 'Mở bản đồ';
  actions.appendChild(map);

  const source = document.createElement('a');
  source.className = 'restaurant-source';
  source.href = 'https://www.openstreetmap.org/copyright';
  source.target = '_blank';
  source.rel = 'noopener noreferrer';
  source.textContent = '© OpenStreetMap contributors';
  card.append(actions, source);

  return { card, actions };
}

function renderDailyRestaurant() {
  if (state.districtFilter || state.onlyLiked) return null;
  loadRestaurantCatalog();

  const place = pickDailyRestaurant(state.restaurantCatalog);
  if (!place) return null;

  const { card, actions } = buildDiscoveredRestaurant(place, 'Gợi ý hôm nay');
  card.classList.add('daily-restaurant-card');
  const discover = document.createElement('button');
  discover.type = 'button';
  discover.className = 'eat-action-chip';
  discover.textContent = 'Khám phá quanh đây';
  discover.addEventListener('click', () => openEatTodayModal('nearby'));
  actions.appendChild(discover);
  return card;
}

function renderNearbyRestaurants() {
  el.eatTodayAreaSelect.options[0].hidden = !state.userCoords;
  el.eatTodayAreaSelect.options[0].disabled = !state.userCoords;
  el.eatTodayAreaSelect.value = state.eatTodayArea;
  el.eatTodayGpsBtn.hidden = !navigator.geolocation;
  el.eatTodayGpsBtn.disabled = state.eatTodayLoadingGps;
  el.eatTodayGpsBtn.textContent = state.eatTodayLoadingGps ? 'Đang lấy vị trí…' : 'Gần tôi';

  if (state.restaurantCatalogStatus === 'loading') {
    el.eatTodayBody.appendChild(createLoadingBox('Đang tải quán quanh đây...'));
    return;
  }

  if (state.restaurantCatalogStatus === 'error') {
    const feedback = document.createElement('div');
    feedback.className = 'eat-card';
    const message = document.createElement('p');
    message.className = 'eat-spot-meta';
    message.setAttribute('role', 'status');
    message.textContent = 'Chưa tải được danh sách quán.';
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'eat-action-chip';
    retry.textContent = 'Thử tải lại';
    retry.addEventListener('click', () => {
      loadRestaurantCatalog({ retry: true });
      renderEatTodayModal();
    });
    feedback.append(message, retry);
    el.eatTodayBody.appendChild(feedback);
    return;
  }

  const approximate = Boolean(state.eatTodayArea);
  const center = approximate ? getDistrictCentroid(state.eatTodayArea) : state.userCoords;
  const closeResults = findNearbyRestaurants(state.restaurantCatalog, center, { approximate });
  const results = closeResults.length
    ? closeResults
    : findNearbyRestaurants(state.restaurantCatalog, center, { approximate, radiusKm: 8 });
  if (!results.length) {
    const empty = document.createElement('p');
    empty.className = 'comment-empty';
    empty.setAttribute('role', 'status');
    empty.textContent = 'Chưa có quán quanh đây. Bạn thử chọn khu vực khác nhé.';
    el.eatTodayBody.appendChild(empty);
    return;
  }

  state.eatTodayIdx %= results.length;
  const { place, distanceLabel } = results[state.eatTodayIdx];
  const distance = approximate ? `${distanceLabel} từ tâm khu vực` : `${distanceLabel} từ vị trí của bạn`;
  const label = closeResults.length ? 'Quán gần đây' : 'Quán trong bán kính 8 km';
  const { card, actions } = buildDiscoveredRestaurant(place, label, distance);
  if (results.length > 1) {
    const next = document.createElement('button');
    next.dataset.nextRestaurant = '';
    next.type = 'button';
    next.className = 'eat-action-chip';
    next.textContent = 'Đổi quán';
    next.addEventListener('click', () => {
      state.eatTodayIdx = (state.eatTodayIdx + 1) % results.length;
      renderEatTodayModal();
      el.eatTodayBody.querySelector('[data-next-restaurant]')?.focus({ preventScroll: true });
    });
    actions.appendChild(next);
  }
  el.eatTodayBody.appendChild(card);
}

function renderEatTodayModal() {
  if (el.eatTodayModal.classList.contains('hidden')) return;
  const discovering = state.eatTodayMode === 'nearby';
  el.eatTodayGroupBtn.setAttribute('aria-pressed', String(!discovering));
  el.eatTodayDiscoverBtn.setAttribute('aria-pressed', String(discovering));
  el.eatTodayAreaRow.classList.toggle('hidden', !discovering);
  el.eatTodayStatus.replaceChildren();
  el.eatTodayBody.replaceChildren();
  if (discovering) {
    el.eatTodayStatus.classList.add('hidden');
    renderNearbyRestaurants();
    return;
  }

  state.eatTodayItems = rankSpotsForEatToday(state.spots, state.userCoords);
  if (state.eatTodayLoadingGps) {
    const loading = document.createElement('span');
    loading.className = 'eat-status-pill';
    loading.innerHTML = '<span class="spinner" style="width:13px;height:13px;border-width:2px"></span><span>Đang tải tìm quán gần bạn...</span>';
    el.eatTodayStatus.appendChild(loading);
  } else if (state.userCoords) {
    // Nearby ranking active: keep header clean (no extra label)
  } else {
    const pill = document.createElement('span');
    pill.className = 'eat-status-pill';
    pill.textContent = '✨ Gợi ý quán ngon trong nhóm';
    el.eatTodayStatus.appendChild(pill);
    if (navigator.geolocation) {
      const gpsBtn = document.createElement('button');
      gpsBtn.type = 'button';
      gpsBtn.className = 'subtle-btn';
      gpsBtn.textContent = '📍 Tìm gần tôi';
      gpsBtn.addEventListener('click', () => requestUserLocationForEatToday());
      el.eatTodayStatus.appendChild(gpsBtn);
    }
  }
  el.eatTodayStatus.classList.toggle('hidden', el.eatTodayStatus.childElementCount === 0);

  if (state.isLoadingSpots) {
    el.eatTodayBody.appendChild(createLoadingBox('Đang tải danh sách quán...'));
    return;
  }
  if (!state.eatTodayItems.length) {
    const empty = document.createElement('div');
    empty.className = 'comment-empty';
    empty.textContent = 'Chưa có quán nào trong nhóm. Chụp quán đầu tiên ngay nhé!';
    el.eatTodayBody.appendChild(empty);
    return;
  }

  state.eatTodayIdx = state.eatTodayIdx % state.eatTodayItems.length;
  const current = state.eatTodayItems[state.eatTodayIdx];
  const { spot, distanceLabel } = current;
  const { name: spotAuthorName } = resolveAuthorInfo(spot);

  const card = document.createElement('div');
  card.className = 'eat-card';

  const photoWrap = document.createElement('div');
  photoWrap.className = 'eat-photo-wrap';
  const { frameEl, dotsEl } = buildPhotoGallery(spot);
  if (distanceLabel) {
    const distBadge = document.createElement('span');
    distBadge.className = 'eat-distance-badge';
    distBadge.textContent = `📍 ${distanceLabel}`;
    frameEl.appendChild(distBadge);
  }
  photoWrap.appendChild(frameEl);
  card.appendChild(photoWrap);
  if (dotsEl) card.appendChild(dotsEl);

  const title = document.createElement('h3');
  title.className = 'eat-spot-name';
  title.textContent = spot.name;
  card.appendChild(title);

  const meta = document.createElement('p');
  meta.className = 'eat-spot-meta';
  meta.textContent = [
    spot.district,
    spot.address,
    spotAuthorName && spotAuthorName !== 'Ẩn danh' ? `bởi ${spotAuthorName}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  card.appendChild(meta);

  if (spot.note) {
    const note = document.createElement('p');
    note.className = 'detail-note';
    note.style.margin = '0';
    note.textContent = `“${spot.note}”`;
    card.appendChild(note);
  }

  // Interactive Like, Comment, Maps buttons
  const actionsBar = document.createElement('div');
  actionsBar.className = 'eat-actions-bar';

  const isLiked = state.likedIds.has(spot.id);
  const likeCount = countSpotLikes(spot.id);
  const likeBtn = document.createElement('button');
  likeBtn.type = 'button';
  likeBtn.className = `eat-action-chip ${isLiked ? 'liked' : ''}`;
  likeBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg><span>${likeCount > 0 ? `Thích (${likeCount})` : 'Thích'}</span>`;
  likeBtn.addEventListener('click', () => toggleSpotLike(spot));

  const commentCount = (state.commentsBySpot.get(spot.id) || []).length;
  const commentBtn = document.createElement('button');
  commentBtn.type = 'button';
  commentBtn.className = 'eat-action-chip';
  commentBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg><span>${commentCount > 0 ? `Bình luận (${commentCount})` : 'Bình luận'}</span>`;
  commentBtn.addEventListener('click', () => openCommentsModal(spot));

  const mapBtn = document.createElement('a');
  mapBtn.className = 'eat-action-chip';
  mapBtn.href = buildGoogleMapsUrl(spot);
  mapBtn.target = '_blank';
  mapBtn.rel = 'noopener noreferrer';
  mapBtn.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg><span>Maps</span>';

  actionsBar.appendChild(likeBtn);
  actionsBar.appendChild(commentBtn);
  actionsBar.appendChild(mapBtn);
  card.appendChild(actionsBar);

  if (state.eatTodayItems.length > 1) {
    const nextRow = document.createElement('div');
    nextRow.className = 'eat-next-row';

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'submit-pill';
    nextBtn.style.marginTop = '0';
    nextBtn.innerHTML = `${ICON_SVG.shuffle} <span>Gợi ý quán khác (${state.eatTodayIdx + 1}/${state.eatTodayItems.length})</span>`;
    nextBtn.addEventListener('click', () => {
      state.eatTodayIdx = (state.eatTodayIdx + 1) % state.eatTodayItems.length;
      renderEatTodayModal();
    });

    nextRow.appendChild(nextBtn);
    card.appendChild(nextRow);
  }

  el.eatTodayBody.appendChild(card);
}

function openStoryViewerModal() {
  state.storySlides = buildLatestPhotoStories(state.spots, state.comments, { maxItems: 20 });
  if (!state.storySlides.length) {
    showToast('Chưa có ảnh mới nào, bạn chụp ảnh đầu tiên nhé!');
    return;
  }
  state.storyIdx = 0;
  el.storyViewerModal.classList.remove('hidden');
  renderStoryViewer();
}

function closeStoryViewerModal() {
  el.storyViewerModal.classList.add('hidden');
}

function stepStoryViewer(delta) {
  if (!state.storySlides.length) return;
  const next = state.storyIdx + delta;
  if (next < 0) {
    state.storyIdx = 0;
    renderStoryViewer();
    return;
  }
  if (next >= state.storySlides.length) {
    closeStoryViewerModal();
    return;
  }
  state.storyIdx = next;
  renderStoryViewer();
}

function renderStoryViewer() {
  if (el.storyViewerModal.classList.contains('hidden')) return;
  state.storySlides = buildLatestPhotoStories(state.spots, state.comments, { maxItems: 20 });
  if (!state.storySlides.length) {
    closeStoryViewerModal();
    return;
  }
  state.storyIdx = Math.max(0, Math.min(state.storySlides.length - 1, state.storyIdx));
  const slide = state.storySlides[state.storyIdx];
  const spot = slide.spot;
  const { name: whoName, avatar: whoAvatar } = resolveAuthorInfo(slide);

  el.storyProgressBars.replaceChildren();
  for (let i = 0; i < state.storySlides.length; i += 1) {
    const seg = document.createElement('span');
    seg.className = `story-progress-seg ${i <= state.storyIdx ? 'filled' : ''}`;
    el.storyProgressBars.appendChild(seg);
  }

  renderAvatarBox(el.storyViewerAvatar, whoAvatar, whoName || spot.name);
  el.storyViewerTitle.textContent = spot.name;
  el.storyViewerSub.textContent = [
    slide.isCommentPhoto ? `Ảnh bình luận · ${whoName}` : whoName,
    spot.district,
    formatRelativeTime(slide.createdAtMs),
  ]
    .filter(Boolean)
    .join(' · ');

  el.storyViewerImg.src = slide.photoUrl;
  el.storyViewerImg.alt = spot.name;

  if (slide.caption) {
    el.storyViewerCaption.textContent = slide.isCommentPhoto
      ? `${whoName}: ${slide.caption}`
      : `“${slide.caption}”`;
    el.storyViewerCaption.classList.remove('hidden');
  } else {
    el.storyViewerCaption.classList.add('hidden');
  }

  const isLiked = state.likedIds.has(spot.id);
  const likeCount = countSpotLikes(spot.id);
  el.storyLikeBtn.classList.toggle('liked', isLiked);
  el.storyLikeLabel.textContent = likeCount > 0 ? `Thích (${likeCount})` : 'Thích';

  const commentCount = (state.commentsBySpot.get(spot.id) || []).length;
  el.storyCommentLabel.textContent = commentCount > 0 ? `Bình luận (${commentCount})` : 'Bình luận';
  el.storyMapBtn.href = buildGoogleMapsUrl(spot);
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

function openPhotoLightbox(src) {
  if (!src || !src.startsWith('data:image/')) return;
  el.lightboxImg.src = src;
  el.photoLightbox.classList.remove('hidden');
}

function resetCommentPhoto() {
  state.commentPhotoData = '';
  el.commentPhotoInput.value = '';
  el.commentPhotoPreviewImg.src = '';
  el.commentPhotoPreviewWrap.classList.add('hidden');
  el.commentPhotoStatus.textContent = 'Đã chọn ảnh';
}

async function handleCommentPhotoSelected(file) {
  if (!file) return;
  el.commentPhotoStatus.textContent = 'Đang tải ảnh...';
  el.commentPhotoPreviewWrap.classList.remove('hidden');
  el.commentPhotoBtn.disabled = true;
  try {
    const { dataUrl } = await compressPhotoForFirestore(file);
    state.commentPhotoData = dataUrl;
    el.commentPhotoPreviewImg.src = dataUrl;
    el.commentPhotoStatus.textContent = 'Đã chọn ảnh';
  } catch (err) {
    resetCommentPhoto();
    showToast(err.message || 'Không đọc được ảnh này, bạn thử chọn ảnh khác nhé');
  } finally {
    el.commentPhotoBtn.disabled = false;
    el.commentPhotoInput.value = '';
  }
}

function hideMentionMenu() {
  state.activeMention = null;
  el.mentionMenu.classList.add('hidden');
  el.mentionMenu.replaceChildren();
}

function selectMentionCandidate(candidate) {
  if (!candidate) return;
  const input = el.commentTextInput;
  const val = input.value;
  const mention = state.activeMention;
  const insertText = `@${candidate.name} `;

  if (mention) {
    const before = val.slice(0, mention.startIndex);
    const after = val.slice(mention.endIndex);
    input.value = `${before}${insertText}${after}`;
    const nextPos = before.length + insertText.length;
    input.setSelectionRange(nextPos, nextPos);
  } else {
    const prefix = val && !/\s$/.test(val) ? `${val} ` : val;
    input.value = `${prefix}${insertText}`;
    const nextPos = input.value.length;
    input.setSelectionRange(nextPos, nextPos);
  }

  state.commentMentions.set(candidate.pin, candidate.name);
  hideMentionMenu();
  input.focus();
}

function renderMentionMenu() {
  const active = state.activeMention;
  if (!active || !active.candidates.length) {
    el.mentionMenu.classList.add('hidden');
    el.mentionMenu.replaceChildren();
    return;
  }

  el.mentionMenu.replaceChildren();
  active.candidates.forEach((candidate, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `mention-item ${idx === active.activeIdx ? 'active' : ''}`;
    btn.setAttribute('role', 'option');

    const av = document.createElement('span');
    av.className = 'mention-avatar';
    renderAvatarBox(av, candidate.avatar, candidate.name);

    const name = document.createElement('span');
    name.className = 'mention-name';
    name.textContent = candidate.name;

    const tag = document.createElement('span');
    tag.className = 'mention-at';
    tag.textContent = '@tag';

    btn.appendChild(av);
    btn.appendChild(name);
    btn.appendChild(tag);
    btn.addEventListener('mousedown', (e) => e.preventDefault());
    btn.addEventListener('click', () => selectMentionCandidate(candidate));
    el.mentionMenu.appendChild(btn);
  });

  el.mentionMenu.classList.remove('hidden');
}

function updateMentionAutocomplete() {
  const input = el.commentTextInput;
  const cursor = input.selectionStart ?? input.value.length;
  const found = getActiveMentionQuery(input.value, cursor);
  if (!found) {
    hideMentionMenu();
    return;
  }
  const candidates = filterMentionCandidates(state.profilesByPin, found.query, {
    excludePin: state.accountPin,
    limit: 6,
  });
  if (!candidates.length) {
    hideMentionMenu();
    return;
  }
  state.activeMention = { ...found, candidates, activeIdx: 0 };
  renderMentionMenu();
}

function startReplyToComment(comment) {
  const { name } = resolveAuthorInfo(comment);
  const pin =
    normalizePin(comment?.authorPin) ||
    normalizePin(state.profilesByUid.get(comment?.ownerUid)?.pin || '');
  const input = el.commentTextInput;
  if (name && name !== 'Bạn ẩn danh' && name !== 'Ẩn danh') {
    const tag = `@${name} `;
    if (!input.value.toLowerCase().includes(`@${name.toLowerCase()}`)) {
      const prefix = input.value && !/\s$/.test(input.value) ? `${input.value} ` : input.value;
      input.value = `${prefix}${tag}`;
    }
    if (pin) state.commentMentions.set(pin, name);
  }
  hideMentionMenu();
  input.focus();
  const len = input.value.length;
  input.setSelectionRange(len, len);
}

function renderCommentTextWithMentions(container, text, comment) {
  const names = new Set();
  if (Array.isArray(comment?.mentionNames)) {
    for (const n of comment.mentionNames) if (n) names.add(n);
  }
  if (Array.isArray(comment?.mentions)) {
    for (const pin of comment.mentions) {
      const p = state.profilesByPin.get(normalizePin(pin));
      if (p?.name) names.add(p.name);
    }
  }
  for (const p of state.profilesByPin.values()) {
    if (p?.name) names.add(p.name);
  }

  const segments = tokenizeCommentMentions(text, [...names]);
  for (const seg of segments) {
    if (seg.isMention) {
      const span = document.createElement('span');
      span.className = 'mention-tag';
      span.textContent = seg.text;
      container.appendChild(span);
    } else {
      container.appendChild(document.createTextNode(seg.text));
    }
  }
}

function openCommentsModal(spot) {
  state.activeCommentSpotId = spot.id;
  el.commentTextInput.value = '';
  state.commentMentions.clear();
  hideMentionMenu();
  resetCommentPhoto();
  renderCommentsModal();
  el.commentsModal.classList.remove('hidden');
}

function resolveSpotOwnerPin(spot) {
  return (
    normalizePin(spot?.authorPin) ||
    normalizePin(state.profilesByUid.get(spot?.ownerUid)?.pin || '')
  );
}

function renderTopbarNotifSlide(notif, { animateHop = false } = {}) {
  if (!notif) return;
  const senderProfile = state.profilesByPin.get(notif.fromPin);
  const senderName = senderProfile?.name || notif.fromName || 'Bạn bè';
  const senderAvatar = sanitizeAvatarData(senderProfile?.avatar || '');
  const summary = formatTopbarNotifSummary(notif, senderName);

  renderAvatarBox(el.topbarNotifAvatar, senderAvatar, senderName);
  el.topbarNotifText.textContent = summary.text;
  el.topbarNotifIcon.className = `topbar-notif-icon ${summary.kind}`;
  el.topbarNotifIcon.innerHTML =
    summary.kind === 'like'
      ? ICON_SVG.heart
      : summary.kind === 'mention'
        ? ICON_SVG.at
        : ICON_SVG.comment;

  if (animateHop) {
    el.topbarNotifSlide.classList.remove('hop');
    void el.topbarNotifSlide.offsetWidth;
    el.topbarNotifSlide.classList.add('hop');
  }
}

function stopTopbarNotifTimer() {
  if (state.topbarNotifTimer) {
    clearInterval(state.topbarNotifTimer);
    state.topbarNotifTimer = null;
  }
}

function syncTopbarNotifTicker() {
  const unread = state.notifications.filter((n) => !n.read);
  if (!unread.length) {
    stopTopbarNotifTimer();
    state.topbarNotifIdx = 0;
    state.topbarNotifWasVisible = false;
    el.topbarNotifPill.classList.add('hidden');
    el.brandResetBtn.classList.remove('hidden');
    return;
  }

  el.brandResetBtn.classList.add('hidden');
  if (!state.topbarNotifWasVisible) {
    state.topbarNotifWasVisible = true;
    state.topbarNotifIdx = 0;
    el.topbarNotifPill.classList.remove('hidden');
  } else {
    el.topbarNotifPill.classList.remove('hidden');
    state.topbarNotifIdx = state.topbarNotifIdx % unread.length;
  }

  renderTopbarNotifSlide(unread[state.topbarNotifIdx], { animateHop: false });

  if (unread.length > 1) {
    if (!state.topbarNotifTimer) {
      state.topbarNotifTimer = setInterval(() => {
        if (document.hidden) return;
        const currentUnread = state.notifications.filter((n) => !n.read);
        if (currentUnread.length <= 1) {
          stopTopbarNotifTimer();
          return;
        }
        state.topbarNotifIdx = (state.topbarNotifIdx + 1) % currentUnread.length;
        renderTopbarNotifSlide(currentUnread[state.topbarNotifIdx], { animateHop: true });
      }, TOPBAR_NOTIF_ROTATE_MS);
    }
  } else {
    stopTopbarNotifTimer();
  }
}

function updateNotifBadge() {
  const unreadCount = state.notifications.filter((n) => !n.read).length;
  if (unreadCount > 0) {
    el.notifBadge.textContent = unreadCount > 9 ? '9+' : String(unreadCount);
    el.notifBadge.classList.remove('hidden');
  } else {
    el.notifBadge.textContent = '';
    el.notifBadge.classList.add('hidden');
  }
  if (el.markAllReadBtn) {
    el.markAllReadBtn.classList.toggle('hidden', unreadCount === 0);
  }
  syncTopbarNotifTicker();
}

async function markNotificationRead(notif) {
  if (!notif || notif.read) return;
  notif.read = true;
  updateNotifBadge();
  if (!el.notifModal.classList.contains('hidden')) renderNotifModal();

  if (state.db && state.firestoreApi) {
    try {
      await ensureSignedIn();
      await state.firestoreApi.updateDoc(
        state.firestoreApi.doc(state.db, 'notifications', notif.id),
        { read: true }
      );
    } catch {
      // Non-blocking read sync
    }
  } else {
    const all = loadDemoList(STORAGE_DEMO_NOTIFS_KEY).map((n) =>
      n.id === notif.id ? { ...n, read: true } : n
    );
    saveDemoList(STORAGE_DEMO_NOTIFS_KEY, all);
  }
}

async function markAllNotificationsRead() {
  const unread = state.notifications.filter((n) => !n.read);
  if (!unread.length) return;
  for (const n of unread) n.read = true;
  updateNotifBadge();
  renderNotifModal();

  if (state.db && state.firestoreApi) {
    try {
      await ensureSignedIn();
      await Promise.allSettled(
        unread.map((n) =>
          state.firestoreApi.updateDoc(state.firestoreApi.doc(state.db, 'notifications', n.id), {
            read: true,
          })
        )
      );
    } catch {
      // ignore
    }
  } else {
    const unreadIds = new Set(unread.map((n) => n.id));
    const all = loadDemoList(STORAGE_DEMO_NOTIFS_KEY).map((n) =>
      unreadIds.has(n.id) ? { ...n, read: true } : n
    );
    saveDemoList(STORAGE_DEMO_NOTIFS_KEY, all);
  }
  showToast('Đã đánh dấu đọc tất cả', 'success');
}

function handleNotifClick(notif) {
  markNotificationRead(notif);
  el.notifModal.classList.add('hidden');
  const spot = state.spots.find((s) => s.id === notif.spotId);
  if (!spot) {
    showToast('Bài viết này không còn tồn tại');
    return;
  }
  if (notif.type === 'comment' || notif.type === 'mention') {
    openCommentsModal(spot);
    return;
  }
  state.districtFilter = '';
  state.onlyLiked = false;
  switchTab('feed');
  requestAnimationFrame(() => {
    const card = el.feedList.querySelector(`[data-spot-id="${CSS.escape(spot.id)}"]`);
    if (card) {
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      card.classList.remove('highlight-flash');
      void card.offsetWidth;
      card.classList.add('highlight-flash');
    }
  });
}

function renderNotifModal() {
  updateNotifBadge();
  el.notifList.replaceChildren();

  if (state.isLoadingNotifs) {
    el.notifList.appendChild(createLoadingBox('Đang tải thông báo...'));
    return;
  }

  if (!state.notifications.length) {
    const empty = document.createElement('div');
    empty.className = 'comment-empty';
    empty.textContent =
      'Chưa có thông báo nào. Khi bạn bè thả tim, bình luận hoặc tag @tên bạn sẽ hiện ngay tại đây!';
    el.notifList.appendChild(empty);
    return;
  }

  for (const notif of state.notifications) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `notif-item ${notif.read ? '' : 'unread'}`;

    const senderProfile = state.profilesByPin.get(notif.fromPin);
    const senderName = senderProfile?.name || notif.fromName || 'Bạn bè';
    const senderAvatar = sanitizeAvatarData(senderProfile?.avatar || '');

    const avWrap = document.createElement('div');
    avWrap.className = 'notif-avatar-wrap';
    const av = document.createElement('div');
    av.className = 'notif-avatar';
    renderAvatarBox(av, senderAvatar, senderName);
    const typeBadge = document.createElement('span');
    typeBadge.className = `notif-type-badge ${notif.type}`;
    typeBadge.textContent = notif.type === 'like' ? '♥' : notif.type === 'mention' ? '@' : '💬';
    avWrap.appendChild(av);
    avWrap.appendChild(typeBadge);

    const body = document.createElement('div');
    body.className = 'notif-body';

    const textEl = document.createElement('div');
    textEl.className = 'notif-text';
    const whoEl = document.createElement('strong');
    whoEl.textContent = senderName;
    const spotEl = document.createElement('strong');
    spotEl.textContent = notif.spotName || 'quán ăn';

    textEl.appendChild(whoEl);
    if (notif.type === 'like') {
      textEl.appendChild(document.createTextNode(' đã thích bài '));
      textEl.appendChild(spotEl);
    } else if (notif.type === 'mention') {
      textEl.appendChild(document.createTextNode(' đã nhắc đến bạn ở '));
      textEl.appendChild(spotEl);
    } else {
      textEl.appendChild(document.createTextNode(' đã bình luận ở '));
      textEl.appendChild(spotEl);
    }
    body.appendChild(textEl);

    if (notif.text) {
      const quote = document.createElement('div');
      quote.className = 'notif-quote';
      quote.textContent = notif.text;
      body.appendChild(quote);
    }

    const timeRow = document.createElement('div');
    timeRow.className = 'notif-time';
    if (!notif.read) {
      const dot = document.createElement('span');
      dot.className = 'notif-unread-dot';
      timeRow.appendChild(dot);
    }
    const timeText = document.createElement('span');
    timeText.textContent = formatRelativeTime(notif.createdAtMs);
    timeRow.appendChild(timeText);
    body.appendChild(timeRow);

    btn.appendChild(avWrap);
    btn.appendChild(body);

    const spot = state.spots.find((s) => s.id === notif.spotId);
    const thumbSrc = spot ? getSpotPhotos(spot)[0] : '';
    if (thumbSrc) {
      const thumb = document.createElement('img');
      thumb.className = 'notif-thumb';
      thumb.src = thumbSrc;
      thumb.alt = notif.spotName || 'Quán ăn';
      thumb.loading = 'lazy';
      btn.appendChild(thumb);
    }

    btn.addEventListener('click', () => handleNotifClick(notif));
    el.notifList.appendChild(btn);
  }
}

function openNotifModal() {
  if (!state.accountPin) {
    openPinModal(() => openNotifModal());
    return;
  }
  renderNotifModal();
  el.notifModal.classList.remove('hidden');
}

function subscribeNotifications() {
  const pin = state.accountPin;
  if (!pin) {
    if (state.notifsUnsubscribe) {
      state.notifsUnsubscribe();
      state.notifsUnsubscribe = null;
    }
    state.notifsSubscribedPin = '';
    state.isLoadingNotifs = false;
    state.notifications = [];
    updateNotifBadge();
    return;
  }

  if (state.db && state.firestoreApi) {
    if (state.notifsSubscribedPin === pin && state.notifsUnsubscribe) return;
    if (state.notifsUnsubscribe) {
      state.notifsUnsubscribe();
      state.notifsUnsubscribe = null;
    }
    state.notifsSubscribedPin = pin;
    state.isLoadingNotifs = true;

    const q = state.firestoreApi.query(
      state.firestoreApi.collection(state.db, 'notifications'),
      state.firestoreApi.where('toPin', '==', pin),
      state.firestoreApi.limit(80)
    );
    state.notifsUnsubscribe = state.firestoreApi.onSnapshot(
      q,
      (snapshot) => {
        state.isLoadingNotifs = false;
        state.notifications = snapshot.docs
          .map((docSnap) => {
            const d = docSnap.data();
            const ts = d.createdAt?.toMillis ? d.createdAt.toMillis() : Date.now();
            return {
              id: docSnap.id,
              type: d.type || 'comment',
              toPin: normalizePin(d.toPin),
              fromPin: normalizePin(d.fromPin),
              fromName: d.fromName || 'Bạn bè',
              fromUid: d.fromUid || '',
              spotId: d.spotId || '',
              spotName: d.spotName || '',
              text: d.text || '',
              read: Boolean(d.read),
              createdAtMs: ts,
            };
          })
          .sort((a, b) => b.createdAtMs - a.createdAtMs);
        updateNotifBadge();
        if (!el.notifModal.classList.contains('hidden')) renderNotifModal();
      },
      () => {
        state.isLoadingNotifs = false;
        updateNotifBadge();
        if (!el.notifModal.classList.contains('hidden')) renderNotifModal();
      }
    );
  } else {
    state.notifsSubscribedPin = pin;
    state.isLoadingNotifs = false;
    state.notifications = loadDemoList(STORAGE_DEMO_NOTIFS_KEY)
      .filter((n) => n.toPin === pin)
      .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
    updateNotifBadge();
    if (!el.notifModal.classList.contains('hidden')) renderNotifModal();
  }
}

async function sendLikeNotification(spot, liked) {
  if (!spot || !state.accountPin) return;
  const spotOwnerPin = resolveSpotOwnerPin(spot);
  if (!spotOwnerPin || spotOwnerPin === state.accountPin) return;

  const docId = `like_${spot.id}_${state.accountPin}`;
  if (state.db && state.firestoreApi) {
    try {
      const uid = await ensureSignedIn();
      if (!uid) return;
      const ref = state.firestoreApi.doc(state.db, 'notifications', docId);
      if (liked) {
        const payloads = buildNotificationPayloads({
          type: 'like',
          actor: { pin: state.accountPin, name: getAuthorName(), uid },
          spot,
          spotOwnerPin,
        });
        if (!payloads.length) return;
        await state.firestoreApi.setDoc(ref, {
          ...payloads[0].data,
          createdAt: state.firestoreApi.serverTimestamp(),
        });
      } else {
        await state.firestoreApi.deleteDoc(ref);
      }
    } catch {
      // Non-blocking notification sync
    }
  } else {
    let all = loadDemoList(STORAGE_DEMO_NOTIFS_KEY).filter((n) => n.id !== docId);
    if (liked) {
      const payloads = buildNotificationPayloads({
        type: 'like',
        actor: { pin: state.accountPin, name: getAuthorName(), uid: 'demo' },
        spot,
        spotOwnerPin,
      });
      if (payloads.length) {
        all = [{ id: docId, ...payloads[0].data, createdAtMs: Date.now() }, ...all];
      }
    }
    saveDemoList(STORAGE_DEMO_NOTIFS_KEY, all);
  }
}

async function sendCommentNotifications(spot, { text, hasPhoto, mentionedPins }) {
  if (!spot || !state.accountPin) return;
  const spotOwnerPin = resolveSpotOwnerPin(spot);
  if (state.db && state.firestoreApi) {
    try {
      const uid = await ensureSignedIn();
      if (!uid) return;
      const payloads = buildNotificationPayloads({
        type: 'comment',
        actor: { pin: state.accountPin, name: getAuthorName(), uid },
        spot,
        spotOwnerPin,
        commentText: text,
        commentHasPhoto: hasPhoto,
        mentionedPins,
      });
      if (!payloads.length) return;
      await Promise.allSettled(
        payloads.map((item) =>
          state.firestoreApi.addDoc(state.firestoreApi.collection(state.db, 'notifications'), {
            ...item.data,
            createdAt: state.firestoreApi.serverTimestamp(),
          })
        )
      );
    } catch {
      // Non-blocking notification sync
    }
  } else {
    const payloads = buildNotificationPayloads({
      type: 'comment',
      actor: { pin: state.accountPin, name: getAuthorName(), uid: 'demo' },
      spot,
      spotOwnerPin,
      commentText: text,
      commentHasPhoto: hasPhoto,
      mentionedPins,
    });
    if (!payloads.length) return;
    const all = loadDemoList(STORAGE_DEMO_NOTIFS_KEY);
    const created = payloads.map((item, i) => ({
      id: `demo-n-${Date.now()}-${i}`,
      ...item.data,
      createdAtMs: Date.now(),
    }));
    saveDemoList(STORAGE_DEMO_NOTIFS_KEY, [...created, ...all]);
  }
}

function renderCommentsModal() {
  if (!state.activeCommentSpotId) return;
  const spot = state.spots.find((s) => s.id === state.activeCommentSpotId);
  const list = state.commentsBySpot.get(state.activeCommentSpotId) || [];

  el.commentsTitle.textContent = spot
    ? `Bình luận · ${spot.name} (${list.length})`
    : `Bình luận (${list.length})`;

  el.commentsList.replaceChildren();

  if (state.isLoadingComments) {
    el.commentsList.appendChild(createLoadingBox('Đang tải bình luận...'));
    return;
  }

  if (!list.length) {
    const empty = document.createElement('div');
    empty.className = 'comment-empty';
    empty.textContent = 'Chưa có bình luận nào. Viết cảm nhận đầu tiên về quán này nhé!';
    el.commentsList.appendChild(empty);
    return;
  }

  for (const comment of list) {
    const row = document.createElement('div');
    row.className = 'comment-row';

    const { name: commentAuthorName } = resolveAuthorInfo(comment);
    const avatar = document.createElement('div');
    avatar.className = 'comment-avatar';
    fillAvatarElement(avatar, comment, commentAuthorName);

    const bubble = document.createElement('div');
    bubble.className = 'comment-bubble';

    const meta = document.createElement('div');
    meta.className = 'comment-meta';

    const author = document.createElement('span');
    author.className = 'comment-author';
    author.textContent = commentAuthorName || 'Bạn ẩn danh';

    const time = document.createElement('span');
    time.className = 'comment-time';
    time.textContent = formatRelativeTime(comment.createdAtMs);

    meta.appendChild(author);
    meta.appendChild(time);

    if (commentAuthorName && commentAuthorName !== 'Bạn ẩn danh' && commentAuthorName !== 'Ẩn danh') {
      const replyBtn = document.createElement('button');
      replyBtn.type = 'button';
      replyBtn.className = 'comment-reply-btn';
      replyBtn.textContent = 'Trả lời';
      replyBtn.addEventListener('click', () => startReplyToComment(comment));
      meta.appendChild(replyBtn);
    }

    if (canDeleteComment(comment, { isLive: Boolean(state.db), currentUid: state.currentUid })) {
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'comment-del-btn';
      delBtn.textContent = 'Xoá';
      delBtn.addEventListener('click', () => deleteComment(comment));
      meta.appendChild(delBtn);
    }

    bubble.appendChild(meta);
    const hasPhoto = Boolean(comment.photoData && comment.photoData.startsWith('data:image/'));
    if (comment.text && !(hasPhoto && comment.text === '📷')) {
      const text = document.createElement('p');
      text.className = 'comment-text';
      renderCommentTextWithMentions(text, comment.text, comment);
      bubble.appendChild(text);
    }
    if (hasPhoto) {
      const photoImg = document.createElement('img');
      photoImg.className = 'comment-photo-img';
      photoImg.src = comment.photoData;
      photoImg.alt = 'Ảnh bình luận';
      photoImg.loading = 'lazy';
      photoImg.addEventListener('click', () => openPhotoLightbox(comment.photoData));
      bubble.appendChild(photoImg);
    }
    row.appendChild(avatar);
    row.appendChild(bubble);
    el.commentsList.appendChild(row);
  }

  el.commentsList.scrollTop = el.commentsList.scrollHeight;
}

function applyAdaptiveAspect(frame, img) {
  const sync = () => {
    if (img.naturalWidth && img.naturalHeight) {
      frame.style.aspectRatio = resolvePhotoFrameAspect(img.naturalWidth, img.naturalHeight);
    }
  };
  img.addEventListener('load', sync);
  if (img.complete && img.naturalWidth) sync();
}

function buildPhotoGallery(spot) {
  const photos = getSpotPhotos(spot);
  const frame = document.createElement('div');
  frame.className = 'post-photo-frame';

  if (photos.length <= 1) {
    if (photos[0]) {
      const img = document.createElement('img');
      img.className = 'post-photo';
      applyAdaptiveAspect(frame, img);
      img.src = photos[0];
      img.alt = spot.name;
      img.loading = 'lazy';
      img.addEventListener('click', () => openPhotoLightbox(photos[0]));
      frame.appendChild(img);
    }
    return { frameEl: frame, dotsEl: null };
  }

  // BeReal-style photo-in-photo layout for 2, 3, or 4 photos (tap any mini card to swap!)
  let mainIdx = 0;

  const mainImg = document.createElement('img');
  mainImg.className = 'post-photo bereal-main';
  mainImg.loading = 'lazy';
  applyAdaptiveAspect(frame, mainImg);
  mainImg.addEventListener('click', () => openPhotoLightbox(photos[mainIdx]));

  const pipRow = document.createElement('div');
  pipRow.className = `bereal-pip-row ${photos.length === 2 ? 'single' : 'multi'}`;

  const renderBereal = (animate = false) => {
    mainImg.src = photos[mainIdx];
    mainImg.alt = `${spot.name} (${mainIdx + 1})`;
    if (animate) {
      mainImg.classList.remove('swapping');
      void mainImg.offsetWidth;
      mainImg.classList.add('swapping');
    }

    pipRow.replaceChildren();
    photos.forEach((src, i) => {
      if (i === mainIdx) return;
      const pipBtn = document.createElement('button');
      pipBtn.type = 'button';
      pipBtn.className = `bereal-pip-card ${animate ? 'pop' : ''}`;
      pipBtn.setAttribute('aria-label', `Chuyển sang ảnh ${i + 1}`);

      const pipImg = document.createElement('img');
      pipImg.src = src;
      pipImg.alt = `${spot.name} (${i + 1})`;
      pipImg.loading = 'lazy';
      pipBtn.appendChild(pipImg);

      pipBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        mainIdx = i;
        renderBereal(true);
      });
      pipRow.appendChild(pipBtn);
    });
  };

  frame.appendChild(mainImg);
  frame.appendChild(pipRow);
  renderBereal(false);
  return { frameEl: frame, dotsEl: null };
}

function openSpotActions(spot) {
  el.detailTitle.textContent = spot.name;
  el.detailContent.replaceChildren();

  const { name: spotAuthorName } = resolveAuthorInfo(spot);
  const sub = document.createElement('p');
  sub.style.cssText = 'margin: 0 0 12px; font-size: 13.5px; color: var(--muted-2); line-height: 1.45;';
  sub.textContent = `${spot.district} · ${spot.address} · chia sẻ bởi ${spotAuthorName || 'Ẩn danh'}`;
  el.detailContent.appendChild(sub);

  if (spot.note) {
    const noteBox = document.createElement('p');
    noteBox.className = 'detail-note';
    noteBox.textContent = `“${spot.note}”`;
    el.detailContent.appendChild(noteBox);
  }

  const photos = getSpotPhotos(spot);
  if (photos.length > 0) {
    const { frameEl, dotsEl } = buildPhotoGallery(spot);
    frameEl.style.marginBottom = dotsEl ? '8px' : '14px';
    el.detailContent.appendChild(frameEl);
    if (dotsEl) {
      dotsEl.style.marginBottom = '14px';
      el.detailContent.appendChild(dotsEl);
    }
  }

  const menu = document.createElement('div');
  menu.className = 'sheet-menu';

  const commentCount = (state.commentsBySpot.get(spot.id) || []).length;
  const commentBtn = document.createElement('button');
  commentBtn.type = 'button';
  commentBtn.className = 'sheet-menu-btn';
  commentBtn.innerHTML = `<span>Bình luận (${commentCount})</span><span>💬</span>`;
  commentBtn.addEventListener('click', () => {
    el.detailModal.classList.add('hidden');
    openCommentsModal(spot);
  });
  menu.appendChild(commentBtn);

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
      deleteBtn.innerHTML = '<span>Đang tải · Đang xoá...</span><span>...</span>';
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
  card.dataset.spotId = spot.id;

  const head = document.createElement('div');
  head.className = 'post-head';

  const authorWrap = document.createElement('div');
  authorWrap.className = 'post-author-wrap';

  const { name: spotAuthorName } = resolveAuthorInfo(spot);
  const avatar = document.createElement('div');
  avatar.className = 'post-avatar';
  fillAvatarElement(avatar, spot, spot.name);

  const meta = document.createElement('div');
  meta.className = 'post-meta';

  const title = document.createElement('h3');
  title.className = 'post-title';
  title.textContent = spot.name;

  const sub = document.createElement('p');
  sub.className = 'post-sub';
  if (spot.district) {
    const distLink = document.createElement('button');
    distLink.type = 'button';
    distLink.className = 'post-district-link';
    distLink.textContent = spot.district;
    distLink.addEventListener('click', () => setDistrictFilter(spot.district));
    sub.appendChild(distLink);
    sub.appendChild(document.createTextNode(' · '));
  }
  const authorLabel = spotAuthorName && spotAuthorName !== 'Ẩn danh' ? `bởi ${spotAuthorName}` : '';
  sub.appendChild(
    document.createTextNode(
      [spot.address, authorLabel, formatRelativeTime(spot.createdAtMs)].filter(Boolean).join(' · ')
    )
  );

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

  const spotComments = state.commentsBySpot.get(spot.id) || [];
  const { frameEl: photoFrame, dotsEl: photoDots } = buildPhotoGallery(spot);
  const commentPhotos = getCommentPhotoPreview(spotComments, 3);
  if (commentPhotos.total > 0) {
    const overlay = document.createElement('button');
    overlay.type = 'button';
    overlay.className = `comment-photo-overlay ${commentPhotos.items.length > 1 ? 'multi' : ''}`;
    overlay.setAttribute('aria-label', `Xem ${commentPhotos.total} ảnh trong bình luận`);

    commentPhotos.items.forEach((c, idx) => {
      const thumb = document.createElement('span');
      thumb.className = 'comment-overlay-thumb';
      const img = document.createElement('img');
      img.src = c.photoData;
      img.alt = `Ảnh bình luận từ ${resolveAuthorInfo(c).name || 'bạn bè'}`;
      img.loading = 'lazy';
      thumb.appendChild(img);

      if (commentPhotos.extraCount > 0 && idx === commentPhotos.items.length - 1) {
        const more = document.createElement('span');
        more.className = 'comment-overlay-more';
        more.textContent = `+${commentPhotos.extraCount}`;
        thumb.appendChild(more);
      }
      overlay.appendChild(thumb);
    });

    overlay.addEventListener('click', (e) => {
      e.stopPropagation();
      openCommentsModal(spot);
    });
    photoFrame.appendChild(overlay);
  }

  const actions = document.createElement('div');
  actions.className = 'post-actions';

  const leftActions = document.createElement('div');
  leftActions.className = 'post-actions-left';

  const isLiked = state.likedIds.has(spot.id);
  const likeCount = countSpotLikes(spot.id);
  const ratingInfo = summarizeSpotRatings(spot.id, state.profilesByPin, state.accountPin, state.ratings);

  const likeRateGroup = document.createElement('div');
  likeRateGroup.className = 'like-rate-group';

  const likeBtn = document.createElement('button');
  likeBtn.type = 'button';
  likeBtn.className = `action-btn ${isLiked ? 'liked' : ''}`;
  likeBtn.setAttribute('aria-label', 'Lưu yêu thích');
  likeBtn.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>';
  if (likeCount > 0) {
    const likeSpan = document.createElement('span');
    likeSpan.textContent = String(likeCount);
    likeBtn.appendChild(likeSpan);
  }
  likeBtn.addEventListener('click', () => toggleSpotLike(spot));

  const sep = document.createElement('span');
  sep.className = 'action-sep';
  sep.textContent = '|';

  const rateBtn = document.createElement('button');
  rateBtn.type = 'button';
  rateBtn.className = `action-btn rate-trigger ${ratingInfo.ownScore > 0 ? 'rated' : ratingInfo.count > 0 ? 'has-avg' : ''}`;
  rateBtn.setAttribute('aria-label', 'Chấm sao quán này');
  rateBtn.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
  if (ratingInfo.avgText) {
    const avgSpan = document.createElement('span');
    avgSpan.textContent = ratingInfo.avgText;
    rateBtn.appendChild(avgSpan);
  }
  rateBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    state.openRatingSpotId = state.openRatingSpotId === spot.id ? '' : spot.id;
    renderFeed();
  });

  likeRateGroup.appendChild(likeBtn);
  likeRateGroup.appendChild(sep);
  likeRateGroup.appendChild(rateBtn);

  if (state.openRatingSpotId === spot.id) {
    const pop = document.createElement('div');
    pop.className = 'rating-popover';
    pop.addEventListener('click', (e) => e.stopPropagation());

    const starsRow = document.createElement('div');
    starsRow.className = 'rating-stars-row';
    for (let s = 1; s <= 5; s += 1) {
      const starBtn = document.createElement('button');
      starBtn.type = 'button';
      starBtn.className = `rating-star-btn ${s <= ratingInfo.ownScore ? 'active' : ''}`;
      starBtn.setAttribute('aria-label', `Chấm ${s} sao`);
      starBtn.innerHTML =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
      starBtn.addEventListener('click', () => setSpotRating(spot, s));
      starsRow.appendChild(starBtn);
    }
    pop.appendChild(starsRow);

    const hint = document.createElement('div');
    hint.className = 'rating-pop-hint';
    hint.textContent =
      ratingInfo.ownScore > 0
        ? `${ratingInfo.ownScore}★ · ${getRatingReaction(ratingInfo.ownScore)}`
        : 'Chạm sao để chấm điểm vui!';
    pop.appendChild(hint);

    if (ratingInfo.voters.length > 0) {
      const votersEl = document.createElement('div');
      votersEl.className = 'rating-voters';
      votersEl.textContent = ratingInfo.voters
        .slice(0, 4)
        .map((v) => `${v.name} ${v.score}★`)
        .join(' · ');
      pop.appendChild(votersEl);
    }

    likeRateGroup.appendChild(pop);
  }

  const commentBtn = document.createElement('button');
  commentBtn.type = 'button';
  commentBtn.className = 'action-btn';
  commentBtn.setAttribute('aria-label', 'Bình luận');
  commentBtn.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>';
  if (spotComments.length > 0) {
    const countSpan = document.createElement('span');
    countSpan.textContent = String(spotComments.length);
    commentBtn.appendChild(countSpan);
  }
  commentBtn.addEventListener('click', () => openCommentsModal(spot));

  const mapBtn = document.createElement('a');
  mapBtn.className = 'action-btn';
  mapBtn.href = buildGoogleMapsUrl(spot);
  mapBtn.target = '_blank';
  mapBtn.rel = 'noopener noreferrer';
  mapBtn.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg><span>Maps</span>';

  leftActions.appendChild(likeRateGroup);
  leftActions.appendChild(commentBtn);
  leftActions.appendChild(mapBtn);

  const shareBtn = document.createElement('button');
  shareBtn.type = 'button';
  shareBtn.className = 'action-btn';
  shareBtn.setAttribute('aria-label', 'Chia sẻ');
  shareBtn.innerHTML = ICON_SVG.send;
  shareBtn.addEventListener('click', () => shareSpot(spot));

  actions.appendChild(leftActions);
  actions.appendChild(shareBtn);

  card.appendChild(head);
  card.appendChild(photoFrame);
  if (photoDots) card.appendChild(photoDots);
  card.appendChild(actions);

  if (spot.note) {
    const noteP = document.createElement('p');
    noteP.className = 'post-note';
    if (spotAuthorName && spotAuthorName !== 'Ẩn danh') {
      const noteAuthor = document.createElement('span');
      noteAuthor.className = 'post-note-author';
      noteAuthor.textContent = spotAuthorName;
      noteP.appendChild(noteAuthor);
    }
    const noteTxt = document.createElement('span');
    noteTxt.textContent = spot.note;
    noteP.appendChild(noteTxt);
    card.appendChild(noteP);
  }

  if (spotComments.length > 0) {
    const latest = spotComments[spotComments.length - 1];
    const previewBtn = document.createElement('button');
    previewBtn.type = 'button';
    previewBtn.className = 'comment-preview-btn';
    previewBtn.addEventListener('click', () => openCommentsModal(spot));

    const line = document.createElement('div');
    line.className = 'comment-preview-line';
    const who = document.createElement('span');
    who.className = 'comment-preview-author';
    who.textContent = resolveAuthorInfo(latest).name || 'Bạn ẩn danh';
    const body = document.createElement('span');
    body.textContent =
      latest.photoData && latest.text === '📷'
        ? 'Đã gửi 1 ảnh'
        : latest.photoData
          ? `${latest.text} 📷`
          : latest.text;
    line.appendChild(who);
    line.appendChild(body);
    previewBtn.appendChild(line);

    if (spotComments.length > 1) {
      const more = document.createElement('span');
      more.className = 'comment-preview-more';
      more.textContent = `Xem tất cả ${spotComments.length} bình luận`;
      previewBtn.appendChild(more);
    }

    card.appendChild(previewBtn);
  }

  return card;
}

function renderFeed() {
  el.feedList.replaceChildren();
  renderActiveFilterBar();
  const dailyRestaurant = renderDailyRestaurant();

  if (state.isLoadingSpots) {
    el.feedList.appendChild(createLoadingBox('Đang tải danh sách quán...'));
    if (dailyRestaurant) el.feedList.appendChild(dailyRestaurant);
    return;
  }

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

    if (dailyRestaurant) el.feedList.appendChild(dailyRestaurant);
    el.feedList.appendChild(empty);
    return;
  }

  visible.forEach((spot, index) => {
    el.feedList.appendChild(buildPostCard(spot));
    if (index === 0 && dailyRestaurant) el.feedList.appendChild(dailyRestaurant);
  });
}

function renderDistrictBoard() {
  el.districtBoard.replaceChildren();

  if (state.isLoadingSpots) {
    el.districtBoard.appendChild(createLoadingBox('Đang tải danh sách quán...'));
    return;
  }

  const q = state.searchQuery.trim().toLowerCase();

  const matching = q
    ? state.spots.filter((s) =>
      `${s.name} ${s.note || ''} ${s.address} ${s.district} ${s.author}`.toLowerCase().includes(q)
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
      const spotPhotos = getSpotPhotos(spot);
      if (spotPhotos[0]) {
        const img = document.createElement('img');
        img.className = 'mini-photo';
        img.src = spotPhotos[0];
        img.alt = spot.name;
        img.loading = 'lazy';
        wrap.appendChild(img);
      }
      if (spotPhotos.length > 1) {
        const multiBadge = document.createElement('span');
        multiBadge.className = 'mini-multi-badge';
        multiBadge.textContent = `${spotPhotos.length} ảnh`;
        wrap.appendChild(multiBadge);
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
  if (state.activeCommentSpotId && !el.commentsModal.classList.contains('hidden')) {
    renderCommentsModal();
  }
  if (!el.notifModal.classList.contains('hidden')) {
    renderNotifModal();
  }
  if (!el.eatTodayModal.classList.contains('hidden')) {
    renderEatTodayModal();
  }
  if (!el.storyViewerModal.classList.contains('hidden')) {
    renderStoryViewer();
  }
  updateNotifBadge();
}

function renderDistrictOptions() {
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = 'Chọn quận / khu vực...';
  el.districtSelect.replaceChildren(placeholder);
  for (const d of DISTRICTS) {
    const opt = document.createElement('option');
    opt.value = d.value;
    opt.textContent = d.value;
    el.districtSelect.appendChild(opt);
  }
  setFormDistrict(state.selectedDistrict);
}

function setFormDistrict(value) {
  state.selectedDistrict = value || '';
  el.districtSelect.value = state.selectedDistrict;
  el.districtSelect.classList.toggle('empty', !state.selectedDistrict);
}

function setCoords(coords) {
  state.coords = coords;
  el.gpsPinBadge.classList.toggle('hidden', !coords);
  el.locateBtn.classList.toggle('pinned', Boolean(coords));
}

function renderCapturePhotos() {
  if (!state.photos.length) {
    state.activePhotoIdx = 0;
    el.previewImg.src = '';
    el.previewImg.classList.add('hidden');
    el.capturePrompt.classList.remove('hidden');
    el.retakeBtn.classList.add('hidden');
    el.captureBox.classList.remove('has-photo');
    el.photoThumbStrip.classList.add('hidden');
    el.photoThumbStrip.replaceChildren();
    el.photoMeta.textContent = `Tối đa ${MAX_PHOTOS_PER_SPOT} ảnh`;
    return;
  }

  state.activePhotoIdx = Math.max(0, Math.min(state.photos.length - 1, state.activePhotoIdx));
  el.previewImg.src = state.photos[state.activePhotoIdx];
  el.previewImg.classList.remove('hidden');
  el.capturePrompt.classList.add('hidden');
  el.retakeBtn.classList.remove('hidden');
  el.captureBox.classList.add('has-photo');
  el.photoMeta.textContent = `Đã chọn ${state.photos.length}/${MAX_PHOTOS_PER_SPOT} ảnh`;

  el.photoThumbStrip.replaceChildren();
  state.photos.forEach((src, i) => {
    const tile = document.createElement('div');
    tile.className = `photo-thumb ${i === state.activePhotoIdx ? 'active' : ''}`;
    tile.addEventListener('click', () => {
      state.activePhotoIdx = i;
      renderCapturePhotos();
    });

    const img = document.createElement('img');
    img.src = src;
    img.alt = `Ảnh ${i + 1}`;
    tile.appendChild(img);

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'photo-thumb-remove';
    removeBtn.setAttribute('aria-label', 'Xoá ảnh');
    removeBtn.textContent = '✕';
    removeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      state.photos.splice(i, 1);
      renderCapturePhotos();
    });
    tile.appendChild(removeBtn);
    el.photoThumbStrip.appendChild(tile);
  });

  if (state.photos.length < MAX_PHOTOS_PER_SPOT) {
    const addMoreBtn = document.createElement('button');
    addMoreBtn.type = 'button';
    addMoreBtn.className = 'photo-thumb-add';
    addMoreBtn.setAttribute('aria-label', 'Chụp thêm ảnh');
    addMoreBtn.textContent = '+';
    addMoreBtn.addEventListener('click', () => {
      state.replaceActivePhoto = false;
      el.cameraInput.click();
    });
    el.photoThumbStrip.appendChild(addMoreBtn);
  }

  el.photoThumbStrip.classList.remove('hidden');
}

function openCaptureModal() {
  if (!state.accountPin) {
    openPinModal(() => openCaptureModal());
    return;
  }
  if (state.editingSpotId) {
    resetCaptureForm();
  }
  state.editingSpotId = null;
  el.captureModalTitle.textContent = 'Chia sẻ quán ngon';
  el.submitBtn.textContent = 'Gửi quán';
  el.formError.classList.add('hidden');
  renderCapturePhotos();
  el.captureModal.classList.remove('hidden');
}

function openEditModal(spot) {
  state.editingSpotId = spot.id;
  el.captureModalTitle.textContent = 'Chỉnh sửa quán';
  el.submitBtn.textContent = 'Lưu thay đổi';
  el.formError.classList.add('hidden');

  el.nameInput.value = spot.name || '';
  el.noteInput.value = spot.note || '';
  el.addressInput.value = spot.address || '';
  setFormDistrict(spot.district || '');
  setCoords(spot.lat != null && spot.lng != null ? { lat: spot.lat, lng: spot.lng } : null);

  state.photos = getSpotPhotos(spot);
  state.activePhotoIdx = 0;
  renderCapturePhotos();
  el.captureModal.classList.remove('hidden');
}

function resetCaptureForm() {
  hidePlaceSuggestions();
  state.editingSpotId = null;
  state.photos = [];
  state.activePhotoIdx = 0;
  state.replaceActivePhoto = false;
  setCoords(null);
  setFormDistrict('');
  el.cameraInput.value = '';
  el.galleryInput.value = '';
  el.nameInput.value = '';
  el.noteInput.value = '';
  el.addressInput.value = '';
  el.formError.classList.add('hidden');
  el.captureModalTitle.textContent = 'Chia sẻ quán ngon';
  el.submitBtn.textContent = 'Gửi quán';
  renderCapturePhotos();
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
      { maxDim: 680, quality: 0.76 },
      { maxDim: 560, quality: 0.68 },
      { maxDim: 440, quality: 0.58 },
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
      if (dataUrl.length <= 195_000) {
        return { dataUrl };
      }
    }
    throw new Error('Ảnh hơi lớn, bạn chụp lại giúp mình nhé.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function compressAvatarFile(file) {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = objectUrl;
    });

    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = Math.round((img.naturalWidth - side) / 2);
    const sy = Math.round((img.naturalHeight - side) / 2);

    for (const { dim, quality } of [
      { dim: 180, quality: 0.8 },
      { dim: 128, quality: 0.78 },
      { dim: 128, quality: 0.6 },
    ]) {
      const canvas = document.createElement('canvas');
      canvas.width = dim;
      canvas.height = dim;
      canvas.getContext('2d').drawImage(img, sx, sy, side, side, 0, 0, dim, dim);
      const clean = sanitizeAvatarData(canvas.toDataURL('image/jpeg', quality));
      if (clean) return clean;
    }
    return '';
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function syncAvatarToOwnSpots(avatarData) {
  if (!state.db || !state.firestoreApi || !state.currentUid) return;
  const ownSpots = state.spots.filter((s) => s.ownerUid && s.ownerUid === state.currentUid);
  if (!ownSpots.length) return;

  try {
    const uid = await ensureSignedIn();
    if (!uid) return;
    await Promise.allSettled(
      ownSpots.slice(0, 15).map((spot) =>
        state.firestoreApi.updateDoc(state.firestoreApi.doc(state.db, 'spots', spot.id), {
          authorAvatar: avatarData || '',
          ownerUid: uid,
        })
      )
    );
  } catch {
    // Non-blocking background sync
  }
}

async function handleAvatarSelected(file) {
  if (!file) return;
  el.changeAvatarBtn.disabled = true;
  el.changeAvatarBtn.textContent = 'Đang tải ảnh...';
  try {
    const compressed = await compressAvatarFile(file);
    if (!compressed) {
      showToast('Không đọc được ảnh đại diện, bạn thử chọn ảnh khác nhé');
      return;
    }
    setAuthorAvatar(compressed);
    renderAll();
    const synced = await syncCurrentProfileToServer({ avatar: compressed });
    if (synced) {
      showToast('Đã cập nhật ảnh đại diện thành công!', 'success');
      syncAvatarToOwnSpots(compressed);
    } else {
      showToast('Lưu ảnh đại diện chưa thành công, bạn thử lại nhé');
    }
  } catch {
    showToast('Không đọc được ảnh đại diện, bạn thử lại nhé');
  } finally {
    el.changeAvatarBtn.disabled = false;
    el.changeAvatarBtn.textContent = 'Đổi ảnh đại diện';
    el.avatarInput.value = '';
  }
}

async function handleFilesSelected(fileList, { replace = false } = {}) {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  el.formError.classList.add('hidden');
  el.photoMeta.textContent = 'Đang tải ảnh...';

  try {
    if (replace && state.photos.length > 0) {
      const { dataUrl } = await compressPhotoForFirestore(files[0]);
      state.photos[state.activePhotoIdx] = dataUrl;
      renderCapturePhotos();
      return;
    }

    const remaining = MAX_PHOTOS_PER_SPOT - state.photos.length;
    if (remaining <= 0) {
      showToast(`Mỗi bài tối đa ${MAX_PHOTOS_PER_SPOT} ảnh`);
      renderCapturePhotos();
      return;
    }

    if (files.length > remaining) {
      showToast(`Chỉ thêm tối đa ${MAX_PHOTOS_PER_SPOT} ảnh mỗi quán`);
    }

    const toProcess = files.slice(0, remaining);
    for (const f of toProcess) {
      const { dataUrl } = await compressPhotoForFirestore(f);
      state.photos.push(dataUrl);
      state.activePhotoIdx = state.photos.length - 1;
    }
    renderCapturePhotos();
  } catch (err) {
    renderCapturePhotos();
    el.formError.textContent = err.message || 'Không đọc được ảnh này, bạn thử chụp lại nhé.';
    el.formError.classList.remove('hidden');
  } finally {
    el.cameraInput.value = '';
    el.galleryInput.value = '';
  }
}

const FOOD_OSM_TAGS = [
  'amenity:restaurant',
  'amenity:cafe',
  'amenity:fast_food',
  'amenity:food_court',
  'amenity:bar',
  'amenity:pub',
  'amenity:ice_cream',
  'shop:bakery',
  'shop:coffee',
  'shop:tea',
  'shop:seafood',
  'shop:pastry',
  'shop:beverages',
];

let suggestTimer = null;
let suggestAbort = null;

function hidePlaceSuggestions() {
  clearTimeout(suggestTimer);
  if (suggestAbort) {
    suggestAbort.abort();
    suggestAbort = null;
  }
  el.nameSuggestions.classList.add('hidden');
  el.nameSuggestions.replaceChildren();
}

function applyPlaceSuggestion(item) {
  hidePlaceSuggestions();
  el.nameInput.value = item.name;
  if (item.address) el.addressInput.value = item.address;
  if (item.lat != null && item.lng != null) {
    setCoords({ lat: item.lat, lng: item.lng });
  }
  if (item.district) {
    setFormDistrict(item.district);
    showToast(`Đã điền địa chỉ & ${item.district}`, 'success');
  } else {
    showToast('Đã điền địa chỉ quán', 'success');
  }
}

function renderPlaceSuggestions(items, { loading = false } = {}) {
  el.nameSuggestions.replaceChildren();

  if (loading && !items.length) {
    const row = document.createElement('div');
    row.className = 'suggestion-loading';
    const spin = document.createElement('span');
    spin.className = 'spinner';
    const txt = document.createElement('span');
    txt.textContent = 'Đang tải gợi ý quán...';
    row.appendChild(spin);
    row.appendChild(txt);
    el.nameSuggestions.appendChild(row);
    el.nameSuggestions.classList.remove('hidden');
    return;
  }

  if (!items.length) {
    el.nameSuggestions.classList.add('hidden');
    return;
  }

  for (const item of items) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'suggestion-item';
    btn.setAttribute('role', 'option');
    btn.addEventListener('click', () => applyPlaceSuggestion(item));

    const pin = document.createElement('span');
    pin.className = 'suggestion-pin';
    pin.textContent = item.source === 'group' ? '🍜' : '📍';

    const body = document.createElement('div');
    body.className = 'suggestion-body';

    const nameEl = document.createElement('div');
    nameEl.className = 'suggestion-name';
    nameEl.textContent = item.name;

    const subEl = document.createElement('div');
    subEl.className = 'suggestion-sub';
    subEl.textContent = item.subtitle || item.address;

    body.appendChild(nameEl);
    body.appendChild(subEl);
    btn.appendChild(pin);
    btn.appendChild(body);

    if (item.source === 'group') {
      const tag = document.createElement('span');
      tag.className = 'suggestion-tag';
      tag.textContent = 'Nhóm';
      btn.appendChild(tag);
    }

    el.nameSuggestions.appendChild(btn);
  }

  el.nameSuggestions.classList.remove('hidden');
}

function getLocalSpotSuggestions(queryLower) {
  return state.spots
    .filter((s) => s.name.toLowerCase().includes(queryLower))
    .slice(0, 2)
    .map((s) => ({
      name: s.name,
      address: s.address,
      district: s.district,
      lat: s.lat,
      lng: s.lng,
      subtitle: [s.address, s.district].filter(Boolean).join(' · '),
      source: 'group',
    }));
}

async function fetchPhotonSuggestions(queryText, signal) {
  const biasLat = state.coords?.lat ?? 10.7769;
  const biasLng = state.coords?.lng ?? 106.7009;
  const base =
    `https://photon.komoot.io/api/?q=${encodeURIComponent(queryText)}` +
    `&lat=${biasLat}&lon=${biasLng}&limit=6&bbox=106.35,10.35,107.02,11.16`;
  const tagParams = FOOD_OSM_TAGS.map((t) => `&osm_tag=${encodeURIComponent(t)}`).join('');

  const resp = await fetch(`${base}${tagParams}`, { signal });
  if (!resp.ok) return [];
  const data = await resp.json();
  let items = (data.features || []).map(formatPhotonSuggestion).filter(Boolean);

  // Fallback without food tag if user searches a mall/street/niche place
  if (!items.length) {
    const fallbackResp = await fetch(base, { signal });
    if (fallbackResp.ok) {
      const fbData = await fallbackResp.json();
      items = (fbData.features || []).map(formatPhotonSuggestion).filter(Boolean);
    }
  }
  return items;
}

function handleNameInputChanged() {
  const queryText = el.nameInput.value.trim();
  clearTimeout(suggestTimer);
  if (suggestAbort) {
    suggestAbort.abort();
    suggestAbort = null;
  }

  if (queryText.length < 2) {
    el.nameSuggestions.classList.add('hidden');
    el.nameSuggestions.replaceChildren();
    return;
  }

  const localItems = getLocalSpotSuggestions(queryText.toLowerCase());
  renderPlaceSuggestions(localItems, { loading: true });

  suggestTimer = setTimeout(async () => {
    const controller = new AbortController();
    suggestAbort = controller;
    try {
      const remoteItems = await fetchPhotonSuggestions(queryText, controller.signal);
      if (controller.signal.aborted) return;
      const merged = dedupePlaceSuggestions([...localItems, ...remoteItems], 6);
      renderPlaceSuggestions(merged, { loading: false });
    } catch {
      if (!controller.signal.aborted) {
        renderPlaceSuggestions(localItems, { loading: false });
      }
    }
  }, 280);
}

async function fillCurrentLocation() {
  if (!navigator.geolocation) {
    showToast('Thiết bị chưa hỗ trợ lấy vị trí');
    return;
  }

  el.locateBtn.disabled = true;
  el.locateBtn.textContent = 'Đang tải...';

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

    let addr = {};
    let displayName = '';
    try {
      const resp = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
          latitude
        )}&lon=${encodeURIComponent(longitude)}&accept-language=vi`
      );
      if (resp.ok) {
        const geo = await resp.json();
        addr = geo.address || {};
        displayName = geo.display_name || '';
      }
    } catch {
      // Fall back to coordinate-based district detection below
    }

    const street = [addr.house_number, addr.road].filter(Boolean).join(' ');
    const ward =
      addr.suburb || addr.city_district || addr.quarter || addr.neighbourhood || addr.village || '';
    const shortAddress = [street, ward].filter(Boolean).join(', ') || displayName;

    if (shortAddress) el.addressInput.value = shortAddress;
    const matched = resolveDistrictFromGeocode({
      address: addr,
      displayName,
      lat: latitude,
      lng: longitude,
    });
    if (matched) {
      setFormDistrict(matched);
      showToast(`Đã tự chọn: ${matched}`, 'success');
    } else if (!shortAddress) {
      showToast('Đã gắn vị trí quán, bạn nhập thêm địa chỉ nhé');
    }
  } catch {
    showToast('Chưa lấy được vị trí, bạn nhập tay địa chỉ nhé');
  } finally {
    el.locateBtn.disabled = false;
    el.locateBtn.textContent = 'Vị trí';
  }
}

function loadDemoList(key) {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || 'null');
    if (Array.isArray(saved)) return saved;
  } catch {
    // ignore
  }
  return [];
}

function saveDemoList(key, items) {
  localStorage.setItem(key, JSON.stringify(items.slice(0, 100)));
}

async function authenticateWithPin(pin, { createIfMissing = false } = {}) {
  const creds = buildPinCredentials(pin);
  if (!creds) throw new Error('Mã phải gồm đúng 4 chữ số.');
  if (!state.auth || !state.authApi) return 'demo';

  if (state.auth.currentUser?.email === creds.email) {
    state.currentUid = state.auth.currentUser.uid;
    return state.currentUid;
  }

  try {
    const res = await state.authApi.signInWithEmailAndPassword(
      state.auth,
      creds.email,
      creds.password
    );
    state.currentUid = res.user?.uid || '';
    return state.currentUid;
  } catch (err) {
    const code = err?.code || '';
    if (
      createIfMissing ||
      code === 'auth/user-not-found' ||
      code === 'auth/invalid-credential'
    ) {
      try {
        const created = await state.authApi.createUserWithEmailAndPassword(
          state.auth,
          creds.email,
          creds.password
        );
        state.currentUid = created.user?.uid || '';
        return state.currentUid;
      } catch (createErr) {
        if (createErr?.code === 'auth/email-already-in-use') {
          const retry = await state.authApi.signInWithEmailAndPassword(
            state.auth,
            creds.email,
            creds.password
          );
          state.currentUid = retry.user?.uid || '';
          return state.currentUid;
        }
        throw createErr;
      }
    }
    throw err;
  }
}

async function ensureSignedIn() {
  if (!state.auth || !state.authApi) return '';
  if (state.accountPin) {
    try {
      return await authenticateWithPin(state.accountPin, { createIfMissing: true });
    } catch {
      // fall back to current session
    }
  }
  if (state.auth.currentUser?.uid) {
    state.currentUid = state.auth.currentUser.uid;
    return state.currentUid;
  }
  const cred = await state.authApi.signInAnonymously(state.auth);
  state.currentUid = cred.user?.uid || '';
  return state.currentUid;
}

async function syncCurrentProfileToServer(overrides = {}) {
  if (!state.accountPin) return true;
  const name =
    (overrides.name !== undefined ? String(overrides.name).trim().slice(0, 40) : getAuthorName()) ||
    `Bạn #${state.accountPin}`;
  const avatar =
    overrides.avatar !== undefined ? sanitizeAvatarData(overrides.avatar) : getAuthorAvatar();
  const likedArr = [...state.likedIds].slice(0, 200);
  const ratingsObj = sanitizeRatingsMap(state.ratings);

  if (state.db && state.firestoreApi) {
    state.isSyncingProfile = true;
    try {
      const uid = await ensureSignedIn();
      if (!uid) return false;
      const ref = state.firestoreApi.doc(state.db, 'profiles', state.accountPin);
      await state.firestoreApi.setDoc(
        ref,
        {
          pin: state.accountPin,
          name,
          avatar,
          likedIds: likedArr,
          ratings: ratingsObj,
          ownerUid: uid,
          updatedAt: state.firestoreApi.serverTimestamp(),
        },
        { merge: true }
      );
      updateCachedOwnProfile({
        name,
        avatar,
        likedIds: likedArr,
        ratings: ratingsObj,
        ownerUid: uid,
      });
      return true;
    } catch {
      return false;
    } finally {
      state.isSyncingProfile = false;
    }
  } else {
    const demoProfiles = loadDemoList(STORAGE_DEMO_PROFILES_KEY).filter(
      (p) => p.pin !== state.accountPin
    );
    const updated = {
      pin: state.accountPin,
      name,
      avatar,
      likedIds: likedArr,
      ratings: ratingsObj,
      ownerUid: 'demo',
    };
    demoProfiles.push(updated);
    saveDemoList(STORAGE_DEMO_PROFILES_KEY, demoProfiles);
    state.profilesByPin.set(state.accountPin, updated);
    renderAll();
    return true;
  }
}

function applyLoadedProfile(profile) {
  if (!profile) return;
  if (profile.name) localStorage.setItem(STORAGE_AUTHOR_KEY, profile.name);
  if (profile.avatar) localStorage.setItem(STORAGE_AVATAR_KEY, profile.avatar);
  else localStorage.removeItem(STORAGE_AVATAR_KEY);

  if (Array.isArray(profile.likedIds)) {
    state.likedIds = new Set(profile.likedIds);
    localStorage.setItem(STORAGE_LIKES_KEY, JSON.stringify([...state.likedIds]));
  }
  if (profile.ratings && typeof profile.ratings === 'object') {
    state.ratings = sanitizeRatingsMap(profile.ratings);
    localStorage.setItem(STORAGE_RATINGS_KEY, JSON.stringify(state.ratings));
  }
  updateAvatarBadge();
}

function resetPinModalUi() {
  state.pinDraft = { pin: '', exists: false, existingProfile: null, newAvatar: getAuthorAvatar() };
  el.pinInput.value = '';
  el.pinLoadingRow.classList.add('hidden');
  el.pinExistingBox.classList.add('hidden');
  el.pinNewBox.classList.add('hidden');
  el.pinConfirmBtn.classList.add('hidden');
  el.pinError.classList.add('hidden');
  el.pinNewNameInput.value = getAuthorName();
  updatePinNewAvatarUi();
}

function updatePinNewAvatarUi() {
  const name = el.pinNewNameInput.value.trim() || getAuthorName();
  const initial = name ? name.charAt(0).toUpperCase() : '?';
  el.pinNewAvatarInitial.textContent = initial;
  if (state.pinDraft.newAvatar) {
    el.pinNewAvatarImg.src = state.pinDraft.newAvatar;
    el.pinNewAvatarImg.classList.remove('hidden');
    el.pinNewAvatarInitial.classList.add('hidden');
  } else {
    el.pinNewAvatarImg.src = '';
    el.pinNewAvatarImg.classList.add('hidden');
    el.pinNewAvatarInitial.classList.remove('hidden');
  }
}

function openPinModal(onComplete = null) {
  state.pendingAction = typeof onComplete === 'function' ? onComplete : null;
  resetPinModalUi();
  el.pinModal.classList.remove('hidden');
  setTimeout(() => el.pinInput.focus(), 120);
}

async function lookupProfileByPin(pin) {
  const cached = state.profilesByPin.get(pin);
  if (cached) return cached;
  if (state.db && state.firestoreApi) {
    try {
      const snap = await state.firestoreApi.getDoc(
        state.firestoreApi.doc(state.db, 'profiles', pin)
      );
      if (snap.exists()) {
        const d = snap.data();
        return {
          pin,
          name: d.name || `Bạn #${pin}`,
          avatar: sanitizeAvatarData(d.avatar),
          likedIds: Array.isArray(d.likedIds) ? d.likedIds : [],
          ratings: sanitizeRatingsMap(d.ratings),
          ownerUid: d.ownerUid || '',
        };
      }
    } catch {
      // fall through
    }
  } else {
    const found = loadDemoList(STORAGE_DEMO_PROFILES_KEY).find((p) => p.pin === pin);
    if (found) return found;
  }
  return null;
}

let pinLookupNonce = 0;

async function handlePinInputChange() {
  const cleanDigits = el.pinInput.value.replace(/\D/g, '').slice(0, 4);
  if (el.pinInput.value !== cleanDigits) el.pinInput.value = cleanDigits;

  el.pinError.classList.add('hidden');
  el.pinExistingBox.classList.add('hidden');
  el.pinNewBox.classList.add('hidden');
  el.pinConfirmBtn.classList.add('hidden');

  if (cleanDigits.length < 4) {
    el.pinLoadingRow.classList.add('hidden');
    state.pinDraft.pin = '';
    return;
  }

  const nonce = ++pinLookupNonce;
  el.pinLoadingRow.classList.remove('hidden');
  const existing = await lookupProfileByPin(cleanDigits);
  if (nonce !== pinLookupNonce) return;

  el.pinLoadingRow.classList.add('hidden');
  state.pinDraft.pin = cleanDigits;

  if (existing) {
    state.pinDraft.exists = true;
    state.pinDraft.existingProfile = existing;
    renderAvatarBox(el.pinExistingAvatar, existing.avatar, existing.name);
    el.pinExistingName.textContent = existing.name;
    el.pinExistingSub.textContent = `Đã tìm thấy hồ sơ · Mã ${cleanDigits}`;
    el.pinExistingBox.classList.remove('hidden');
    el.pinConfirmBtn.textContent = 'Vào tài khoản này';
    el.pinConfirmBtn.classList.remove('hidden');
  } else {
    state.pinDraft.exists = false;
    state.pinDraft.existingProfile = null;
    updatePinNewAvatarUi();
    el.pinNewBox.classList.remove('hidden');
    el.pinConfirmBtn.textContent = 'Tạo tài khoản & Vào ngay';
    el.pinConfirmBtn.classList.remove('hidden');
  }
}

async function handlePinConfirm() {
  const { pin, exists, existingProfile, newAvatar } = state.pinDraft;
  if (!normalizePin(pin)) return;

  el.pinError.classList.add('hidden');

  if (!exists) {
    const newName = el.pinNewNameInput.value.trim().slice(0, 40);
    if (!newName) {
      el.pinError.textContent = 'Bạn nhập tên hiển thị của mình nhé.';
      el.pinError.classList.remove('hidden');
      el.pinNewNameInput.focus();
      return;
    }
  }

  el.pinConfirmBtn.disabled = true;
  setButtonLoading(el.pinConfirmBtn, exists ? 'Đang tải · Đang đăng nhập...' : 'Đang tải · Đang tạo tài khoản...');

  try {
    const uid = await authenticateWithPin(pin, { createIfMissing: !exists });
    if (exists && existingProfile) {
      setAccountPin(pin);
      applyLoadedProfile(existingProfile);
      el.pinModal.classList.add('hidden');
      renderAll();
      showToast(`Chào mừng trở lại, ${existingProfile.name}!`, 'success', 3500);
    } else {
      const newName = el.pinNewNameInput.value.trim().slice(0, 40);
      const cleanAvatar = sanitizeAvatarData(newAvatar);
      setAccountPin(pin);
      setAuthorName(newName);
      setAuthorAvatar(cleanAvatar);

      if (state.db && state.firestoreApi && uid) {
        await state.firestoreApi.setDoc(
          state.firestoreApi.doc(state.db, 'profiles', pin),
          {
            pin,
            name: newName,
            avatar: cleanAvatar,
            likedIds: [...state.likedIds].slice(0, 200),
            ownerUid: uid,
            updatedAt: state.firestoreApi.serverTimestamp(),
          },
          { merge: true }
        );
      } else {
        await syncCurrentProfileToServer();
      }

      el.pinModal.classList.add('hidden');
      renderAll();
      showToast(`Tạo tài khoản thành công! (Mã ${pin})`, 'success', 4000);
    }

    const next = state.pendingAction;
    state.pendingAction = null;
    if (next) next();
  } catch {
    el.pinError.textContent = 'Đăng nhập chưa thành công, bạn thử lại nhé.';
    el.pinError.classList.remove('hidden');
  } finally {
    el.pinConfirmBtn.disabled = false;
    el.pinConfirmBtn.textContent = state.pinDraft.exists ? 'Vào tài khoản này' : 'Tạo tài khoản & Vào ngay';
  }
}

async function handlePinNewAvatarSelected(file) {
  if (!file) return;
  el.pinNewAvatarTextBtn.disabled = true;
  el.pinNewAvatarTextBtn.textContent = 'Đang tải ảnh...';
  try {
    const compressed = await compressAvatarFile(file);
    if (compressed) {
      state.pinDraft.newAvatar = compressed;
      updatePinNewAvatarUi();
    }
  } catch {
    showToast('Không đọc được ảnh đại diện, bạn thử chọn lại nhé');
  } finally {
    el.pinNewAvatarTextBtn.disabled = false;
    el.pinNewAvatarTextBtn.textContent = 'Chọn ảnh đại diện (tuỳ chọn)';
    el.pinAvatarInput.value = '';
  }
}

async function deleteSpot(spot) {
  try {
    if (state.db && state.firestoreApi) {
      await ensureSignedIn();
      await state.firestoreApi.deleteDoc(state.firestoreApi.doc(state.db, 'spots', spot.id));
    } else {
      state.spots = state.spots.filter((s) => s.id !== spot.id);
      saveDemoList(STORAGE_DEMO_SPOTS_KEY, state.spots);
      renderAll();
    }
    el.detailModal.classList.add('hidden');
    showToast(`Đã xoá ${spot.name} thành công!`, 'success');
  } catch {
    el.detailModal.classList.add('hidden');
    showToast('Không thể xoá bài này, bạn thử lại nhé');
  }
}

async function deleteComment(comment) {
  try {
    if (state.db && state.firestoreApi) {
      await ensureSignedIn();
      await state.firestoreApi.deleteDoc(
        state.firestoreApi.doc(state.db, 'comments', comment.id)
      );
    } else {
      state.comments = state.comments.filter((c) => c.id !== comment.id);
      rebuildCommentsIndex();
      saveDemoList(STORAGE_DEMO_COMMENTS_KEY, state.comments);
      renderAll();
    }
    showToast('Đã xoá bình luận');
  } catch {
    showToast('Không thể xoá bình luận này');
  }
}

async function connectBackend() {
  state.isLoadingSpots = true;
  state.isLoadingComments = true;
  renderAll();

  if (!isValidFirebaseConfig(DEFAULT_FIREBASE_CONFIG)) {
    state.isLoadingSpots = false;
    state.isLoadingComments = false;
    state.spots = loadDemoList(STORAGE_DEMO_SPOTS_KEY);
    state.comments = loadDemoList(STORAGE_DEMO_COMMENTS_KEY);
    rebuildCommentsIndex();
    renderAll();
    return;
  }

  try {
    const [appMod, fsMod, authMod] = await Promise.all([
      import(`https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-app.js`),
      import(`https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-firestore.js`),
      import(`https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-auth.js`),
    ]);

    const appName = `food-locket-${DEFAULT_FIREBASE_CONFIG.projectId}`;
    const app =
      appMod.getApps().find((a) => a.name === appName) ||
      appMod.initializeApp(DEFAULT_FIREBASE_CONFIG, appName);
    const db = fsMod.getFirestore(app);
    const auth = authMod.getAuth(app);

    state.db = db;
    state.firestoreApi = fsMod;
    state.auth = auth;
    state.authApi = authMod;

    state.authUnsubscribe = authMod.onAuthStateChanged(auth, (user) => {
      state.currentUid = user?.uid || '';
      renderAll();
    });

    if (state.accountPin) {
      authenticateWithPin(state.accountPin, { createIfMissing: false }).catch(() => {
        // Silent retry on next write
      });
    } else if (!auth.currentUser) {
      authMod.signInAnonymously(auth).catch(() => {
        // Silent retry on user write action
      });
    } else {
      state.currentUid = auth.currentUser.uid;
    }

    state.profilesUnsubscribe = fsMod.onSnapshot(
      fsMod.collection(db, 'profiles'),
      (snapshot) => {
        const byPin = new Map();
        const byUid = new Map();
        for (const docSnap of snapshot.docs) {
          const d = docSnap.data();
          const pin = normalizePin(d.pin || docSnap.id);
          if (!pin) continue;
          const profile = {
            pin,
            name: d.name || `Bạn #${pin}`,
            avatar: sanitizeAvatarData(d.avatar),
            likedIds: Array.isArray(d.likedIds) ? d.likedIds : [],
            ratings: sanitizeRatingsMap(d.ratings),
            ownerUid: d.ownerUid || '',
          };
          byPin.set(pin, profile);
          if (profile.ownerUid) byUid.set(profile.ownerUid, profile);
        }
        state.profilesByPin = byPin;
        state.profilesByUid = byUid;

        if (state.accountPin && byPin.has(state.accountPin)) {
          if (state.isSyncingProfile) {
            updateCachedOwnProfile({
              name: getAuthorName() || byPin.get(state.accountPin).name,
              avatar: getAuthorAvatar(),
            });
          } else {
            applyLoadedProfile(byPin.get(state.accountPin));
          }
        }
        renderAll();
      },
      () => {
        // Ignore silent profile listener errors until rules propagate
      }
    );

    const spotsQuery = fsMod.query(
      fsMod.collection(db, 'spots'),
      fsMod.orderBy('createdAt', 'desc'),
      fsMod.limit(80)
    );

    state.spotsUnsubscribe = fsMod.onSnapshot(
      spotsQuery,
      (snapshot) => {
        state.isLoadingSpots = false;
        state.spots = snapshot.docs.map((docSnap) => {
          const d = docSnap.data();
          const ts = d.createdAt?.toMillis ? d.createdAt.toMillis() : Date.now();
          return {
            id: docSnap.id,
            name: d.name || '',
            note: d.note || '',
            address: d.address || '',
            district: d.district || 'Khu vực khác',
            author: d.author || 'Ẩn danh',
            authorPin: normalizePin(d.authorPin || ''),
            authorAvatar: sanitizeAvatarData(d.authorAvatar),
            ownerUid: d.ownerUid || '',
            lat: typeof d.lat === 'number' ? d.lat : null,
            lng: typeof d.lng === 'number' ? d.lng : null,
            photoData: d.photoData || '',
            extraPhotos: Array.isArray(d.extraPhotos) ? d.extraPhotos : [],
            createdAtMs: ts,
          };
        });
        renderAll();
      },
      () => {
        state.isLoadingSpots = false;
        renderAll();
        showToast('Không tải được danh sách quán, bạn thử tải lại trang nhé');
      }
    );

    const commentsQuery = fsMod.query(
      fsMod.collection(db, 'comments'),
      fsMod.orderBy('createdAt', 'asc'),
      fsMod.limit(300)
    );

    state.commentsUnsubscribe = fsMod.onSnapshot(
      commentsQuery,
      (snapshot) => {
        state.isLoadingComments = false;
        state.comments = snapshot.docs.map((docSnap) => {
          const d = docSnap.data();
          const ts = d.createdAt?.toMillis ? d.createdAt.toMillis() : Date.now();
          return {
            id: docSnap.id,
            spotId: d.spotId || '',
            text: d.text || '',
            photoData:
              typeof d.photoData === 'string' && d.photoData.startsWith('data:image/')
                ? d.photoData
                : '',
            author: d.author || 'Bạn ẩn danh',
            authorPin: normalizePin(d.authorPin || ''),
            authorAvatar: sanitizeAvatarData(d.authorAvatar),
            mentions: Array.isArray(d.mentions) ? d.mentions : [],
            mentionNames: Array.isArray(d.mentionNames) ? d.mentionNames : [],
            ownerUid: d.ownerUid || '',
            createdAtMs: ts,
          };
        });
        rebuildCommentsIndex();
        renderAll();
      },
      () => {
        state.isLoadingComments = false;
        renderAll();
      }
    );

    subscribeNotifications();
  } catch {
    state.isLoadingSpots = false;
    state.isLoadingComments = false;
    renderAll();
    showToast('Kết nối mạng không ổn định, bạn thử tải lại trang nhé');
  }
}

async function copyAppLink() {
  const url = getShareUrl();
  if (navigator.share) {
    try {
      await navigator.share({
        title: 'Food Locket — Chia sẻ quán ngon',
        text: 'Vào chụp ảnh & chia sẻ quán ngon cùng nhóm nhé!',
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
  el.topbarNotifPill.addEventListener('click', () => {
    const unread = state.notifications.filter((n) => !n.read);
    if (!unread.length) {
      openNotifModal();
      return;
    }
    const target = unread[state.topbarNotifIdx % unread.length];
    handleNotifClick(target);
  });
  el.notifTopBtn.addEventListener('click', openNotifModal);
  el.closeNotifBtn.addEventListener('click', () => el.notifModal.classList.add('hidden'));
  el.notifModal.addEventListener('click', (e) => {
    if (e.target === el.notifModal) el.notifModal.classList.add('hidden');
  });
  el.markAllReadBtn.addEventListener('click', markAllNotificationsRead);

  el.clearFilterBtn.addEventListener('click', () => {
    state.districtFilter = '';
    state.onlyLiked = false;
    renderAll();
  });

  el.dockFeedBtn.addEventListener('click', () => switchTab('feed'));
  el.dockExploreBtn.addEventListener('click', () => switchTab('explore'));
  el.dockAddBtn.addEventListener('click', openCaptureModal);
  el.dockProfileBtn.addEventListener('click', () => {
    if (!state.accountPin) {
      openPinModal(() => {
        el.authorInput.value = getAuthorName();
        updateProfilePinUi();
        el.savedFilterLabel.textContent = state.onlyLiked
          ? 'Đang xem quán đã thả tim (bấm để tắt)'
          : `Xem các quán đã thả tim (${state.likedIds.size})`;
        el.profileModal.classList.remove('hidden');
      });
      return;
    }
    el.authorInput.value = getAuthorName();
    updateProfilePinUi();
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
  el.closeCaptureBtn.addEventListener('click', () => {
    hidePlaceSuggestions();
    el.captureModal.classList.add('hidden');
  });
  el.captureModal.addEventListener('click', (e) => {
    if (e.target === el.captureModal) {
      hidePlaceSuggestions();
      el.captureModal.classList.add('hidden');
      return;
    }
    if (!e.target.closest('.autocomplete-wrap')) {
      hidePlaceSuggestions();
    }
  });
  el.nameInput.addEventListener('input', handleNameInputChanged);
  el.nameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hidePlaceSuggestions();
  });
  el.captureBox.addEventListener('click', (e) => {
    if (e.target === el.retakeBtn) return;
    if (!state.photos.length) {
      state.replaceActivePhoto = false;
      el.cameraInput.click();
    }
  });
  el.retakeBtn.addEventListener('click', () => {
    state.replaceActivePhoto = true;
    el.cameraInput.click();
  });
  el.pickGalleryBtn.addEventListener('click', () => el.galleryInput.click());
  el.cameraInput.addEventListener('change', (e) =>
    handleFilesSelected(e.target.files, { replace: state.replaceActivePhoto })
  );
  el.galleryInput.addEventListener('change', (e) =>
    handleFilesSelected(e.target.files, { replace: false })
  );
  el.locateBtn.addEventListener('click', fillCurrentLocation);
  el.clearGpsBtn.addEventListener('click', () => setCoords(null));
  el.districtSelect.addEventListener('change', (e) => setFormDistrict(e.target.value));
  el.addressInput.addEventListener('blur', () => {
    if (state.selectedDistrict) return;
    const guessed = matchDistrictFromText(el.addressInput.value);
    if (guessed) setFormDistrict(guessed);
  });

  // Comments Sheet
  el.closeCommentsBtn.addEventListener('click', () => {
    state.activeCommentSpotId = null;
    state.commentMentions.clear();
    hideMentionMenu();
    resetCommentPhoto();
    el.commentsModal.classList.add('hidden');
  });
  el.commentsModal.addEventListener('click', (e) => {
    if (e.target === el.commentsModal) {
      state.activeCommentSpotId = null;
      state.commentMentions.clear();
      hideMentionMenu();
      resetCommentPhoto();
      el.commentsModal.classList.add('hidden');
    }
  });
  el.commentTextInput.addEventListener('input', updateMentionAutocomplete);
  el.commentTextInput.addEventListener('click', updateMentionAutocomplete);
  el.commentTextInput.addEventListener('keydown', (e) => {
    if (!state.activeMention || !state.activeMention.candidates.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      state.activeMention.activeIdx =
        (state.activeMention.activeIdx + 1) % state.activeMention.candidates.length;
      renderMentionMenu();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      state.activeMention.activeIdx =
        (state.activeMention.activeIdx - 1 + state.activeMention.candidates.length) %
        state.activeMention.candidates.length;
      renderMentionMenu();
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      selectMentionCandidate(state.activeMention.candidates[state.activeMention.activeIdx]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      hideMentionMenu();
    }
  });
  el.commentPhotoBtn.addEventListener('click', () => el.commentPhotoInput.click());
  el.commentPhotoInput.addEventListener('change', (e) =>
    handleCommentPhotoSelected(e.target.files?.[0])
  );
  el.removeCommentPhotoBtn.addEventListener('click', resetCommentPhoto);
  el.photoLightbox.addEventListener('click', () => {
    el.photoLightbox.classList.add('hidden');
    el.lightboxImg.src = '';
  });
  el.commentForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (state.isSendingComment || !state.activeCommentSpotId) return;

    if (!state.accountPin) {
      openPinModal(() => {
        el.commentsModal.classList.remove('hidden');
        el.commentTextInput.focus();
      });
      return;
    }

    const selectedEntries = [...state.commentMentions.entries()].map(([pin, name]) => ({
      pin,
      name,
    }));
    const { pins: mentionedPins, names: mentionNames } = extractMentionsFromText(
      el.commentTextInput.value,
      selectedEntries,
      state.profilesByPin
    );

    const validated = validateCommentInput({
      spotId: state.activeCommentSpotId,
      text: el.commentTextInput.value,
      photoData: state.commentPhotoData,
      author: getAuthorName(),
      authorPin: getAccountPin(),
      authorAvatar: getAuthorAvatar(),
      mentions: mentionedPins,
      mentionNames,
    });
    if (validated.error) {
      showToast(validated.error);
      return;
    }

    const targetSpot = state.spots.find((s) => s.id === state.activeCommentSpotId);
    state.isSendingComment = true;
    el.commentSendBtn.disabled = true;
    const prevPlaceholder = el.commentTextInput.placeholder;
    el.commentTextInput.placeholder = 'Đang tải...';

    try {
      if (state.db && state.firestoreApi) {
        const uid = await ensureSignedIn();
        if (!uid) throw new Error('auth');
        await state.firestoreApi.addDoc(state.firestoreApi.collection(state.db, 'comments'), {
          ...validated.data,
          ownerUid: uid,
          createdAt: state.firestoreApi.serverTimestamp(),
        });
      } else {
        state.comments = [
          ...state.comments,
          {
            id: `demo-c-${Date.now()}`,
            ...validated.data,
            ownerUid: 'demo',
            createdAtMs: Date.now(),
          },
        ];
        rebuildCommentsIndex();
        saveDemoList(STORAGE_DEMO_COMMENTS_KEY, state.comments);
        renderAll();
      }
      el.commentTextInput.value = '';
      state.commentMentions.clear();
      hideMentionMenu();
      resetCommentPhoto();
      showToast('Đã gửi bình luận thành công!', 'success');
      if (targetSpot) {
        sendCommentNotifications(targetSpot, {
          text: validated.data.text,
          hasPhoto: Boolean(validated.data.photoData),
          mentionedPins: validated.data.mentions || [],
        });
      }
    } catch {
      showToast('Gửi bình luận chưa thành công, bạn thử lại nhé');
    } finally {
      state.isSendingComment = false;
      el.commentSendBtn.disabled = false;
      el.commentTextInput.placeholder = prevPlaceholder;
    }
  });

  // 4-Digit PIN Sheet
  el.closePinBtn.addEventListener('click', () => {
    state.pendingAction = null;
    el.pinModal.classList.add('hidden');
  });
  el.pinModal.addEventListener('click', (e) => {
    if (e.target === el.pinModal) {
      state.pendingAction = null;
      el.pinModal.classList.add('hidden');
    }
  });
  el.pinInput.addEventListener('input', handlePinInputChange);
  el.pinNewNameInput.addEventListener('input', updatePinNewAvatarUi);
  el.pinNewAvatarBtn.addEventListener('click', () => el.pinAvatarInput.click());
  el.pinNewAvatarTextBtn.addEventListener('click', () => el.pinAvatarInput.click());
  el.pinAvatarInput.addEventListener('change', (e) =>
    handlePinNewAvatarSelected(e.target.files?.[0])
  );
  el.pinConfirmBtn.addEventListener('click', handlePinConfirm);

  // Profile & Settings
  el.closeProfileBtn.addEventListener('click', () => el.profileModal.classList.add('hidden'));
  el.profileModal.addEventListener('click', (e) => {
    if (e.target === el.profileModal) el.profileModal.classList.add('hidden');
  });
  el.profileAvatarPreviewBtn.addEventListener('click', () => el.avatarInput.click());
  el.changeAvatarBtn.addEventListener('click', () => el.avatarInput.click());
  el.avatarInput.addEventListener('change', (e) => handleAvatarSelected(e.target.files?.[0]));
  el.removeAvatarBtn.addEventListener('click', async () => {
    el.removeAvatarBtn.disabled = true;
    setAuthorAvatar('');
    renderAll();
    const synced = await syncCurrentProfileToServer({ avatar: '' });
    el.removeAvatarBtn.disabled = false;
    if (synced) {
      showToast('Đã xoá ảnh đại diện', 'success');
      syncAvatarToOwnSpots('');
    } else {
      showToast('Xoá ảnh đại diện chưa thành công, bạn thử lại nhé');
    }
  });
  el.profilePinPill.addEventListener('click', () => {
    state.pinRevealed = !state.pinRevealed;
    updateProfilePinUi();
  });
  el.saveProfileNameBtn.addEventListener('click', async () => {
    const newName = el.authorInput.value.trim().slice(0, 40);
    if (!newName) {
      showToast('Bạn nhập tên hiển thị nhé');
      return;
    }
    el.saveProfileNameBtn.disabled = true;
    el.saveProfileNameBtn.textContent = 'Đang tải...';
    setAuthorName(newName);
    const synced = await syncCurrentProfileToServer({ name: newName });
    renderAll();
    el.saveProfileNameBtn.disabled = false;
    el.saveProfileNameBtn.textContent = 'Lưu tên';
    showToast(
      synced ? 'Đã cập nhật tên thành công!' : 'Lưu tên chưa thành công, bạn thử lại nhé',
      synced ? 'success' : 'default'
    );
  });
  el.switchAccountBtn.addEventListener('click', () => {
    el.profileModal.classList.add('hidden');
    openPinModal();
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

  // Detail Sheet
  el.closeDetailBtn.addEventListener('click', () => el.detailModal.classList.add('hidden'));
  el.detailModal.addEventListener('click', (e) => {
    if (e.target === el.detailModal) el.detailModal.classList.add('hidden');
  });

  // Eat Today Nearby Recommender Sheet
  el.eatTodayGroupBtn.addEventListener('click', () => setEatTodayMode('group'));
  el.eatTodayDiscoverBtn.addEventListener('click', () => setEatTodayMode('nearby'));
  for (const { value } of DISTRICTS) {
    if (getDistrictCentroid(value)) el.eatTodayAreaSelect.add(new Option(value, value));
  }
  el.eatTodayAreaSelect.addEventListener('change', () => {
    state.eatTodayArea = el.eatTodayAreaSelect.value;
    state.eatTodayIdx = 0;
    renderEatTodayModal();
  });
  el.eatTodayGpsBtn.addEventListener('click', () => requestUserLocationForEatToday({ discover: true }));
  el.closeEatTodayBtn.addEventListener('click', () => el.eatTodayModal.classList.add('hidden'));
  el.eatTodayModal.addEventListener('click', (e) => {
    if (e.target === el.eatTodayModal) el.eatTodayModal.classList.add('hidden');
  });

  // Latest Photos Story Viewer
  el.closeStoryViewerBtn.addEventListener('click', closeStoryViewerModal);
  el.storyPrevZone.addEventListener('click', () => stepStoryViewer(-1));
  el.storyNextZone.addEventListener('click', () => stepStoryViewer(1));
  el.storyLikeBtn.addEventListener('click', () => {
    const slide = state.storySlides[state.storyIdx];
    if (slide?.spot) toggleSpotLike(slide.spot);
  });
  el.storyCommentBtn.addEventListener('click', () => {
    const slide = state.storySlides[state.storyIdx];
    if (slide?.spot) openCommentsModal(slide.spot);
  });

  let storyTouchStartX = 0;
  el.storyViewerStage.addEventListener(
    'touchstart',
    (e) => {
      storyTouchStartX = e.touches?.[0]?.clientX || 0;
    },
    { passive: true }
  );
  el.storyViewerStage.addEventListener(
    'touchend',
    (e) => {
      const endX = e.changedTouches?.[0]?.clientX || 0;
      const dx = endX - storyTouchStartX;
      if (Math.abs(dx) > 45) {
        stepStoryViewer(dx < 0 ? 1 : -1);
      }
    },
    { passive: true }
  );
  document.addEventListener('click', () => {
    if (state.openRatingSpotId) {
      state.openRatingSpotId = '';
      renderFeed();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (el.storyViewerModal.classList.contains('hidden')) return;
    if (!el.commentsModal.classList.contains('hidden')) return;
    if (e.key === 'ArrowRight') stepStoryViewer(1);
    else if (e.key === 'ArrowLeft') stepStoryViewer(-1);
    else if (e.key === 'Escape') closeStoryViewerModal();
  });

  // Spot Form Submit
  el.spotForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (state.isSubmitting) return;
    el.formError.classList.add('hidden');

    const validated = validateSpotInput({
      name: el.nameInput.value,
      note: el.noteInput.value,
      address: el.addressInput.value,
      district: state.selectedDistrict,
      photos: state.photos,
      author: getAuthorName(),
      authorPin: getAccountPin(),
      authorAvatar: getAuthorAvatar(),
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
    setButtonLoading(el.submitBtn, isEditing ? 'Đang tải · Lưu thay đổi...' : 'Đang tải · Đang đăng quán...');

    try {
      if (state.db && state.firestoreApi) {
        const uid = await ensureSignedIn();
        if (!uid) throw new Error('auth');
        if (isEditing) {
          const ref = state.firestoreApi.doc(state.db, 'spots', state.editingSpotId);
          await state.firestoreApi.updateDoc(ref, {
            ...validated.data,
            note: validated.data.note || '',
            extraPhotos: validated.data.extraPhotos || [],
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
        saveDemoList(STORAGE_DEMO_SPOTS_KEY, state.spots);
        renderAll();
      }

      const savedName = validated.data.name;
      const savedDistrict = validated.data.district;
      resetCaptureForm();
      el.captureModal.classList.add('hidden');
      state.districtFilter = '';
      state.onlyLiked = false;
      switchTab('feed');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      showToast(
        isEditing
          ? `Cập nhật quán thành công! (${savedName})`
          : `Đăng quán thành công! · ${savedName} (${savedDistrict})`,
        'success',
        4000
      );
    } catch {
      el.formError.textContent = isEditing
        ? 'Lưu thay đổi chưa thành công, bạn thử lại nhé.'
        : 'Đăng quán chưa thành công, bạn thử lại nhé.';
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
renderDistrictOptions();
wireEvents();
connectBackend();

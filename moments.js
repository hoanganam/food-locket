import { createLiveCamera, makeCameraFrame } from './live-camera.js?v=36';
import { createMomentActivity } from './moment-activity.js?v=37';
import { POST_PUSH_URL } from './post-push-config.js?v=31';

const photoLimit = 3;
const momentId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const refreshInterval = 45_000;

async function resizePhoto(source, width, height, sizes) {
  for (const [maxDimension, quality, byteLimit] of sizes) {
    const scale = Math.min(1, maxDimension / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d', { alpha: false });
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    const image = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (image && image.size <= byteLimit) return image;
  }
  throw new Error('Ảnh hơi lớn. Bạn thử ảnh khác nhé.');
}

async function createDraftPhoto(source, width, height) {
  const picture = resizePhoto(source, width, height, [
    [1080, 0.82, 220_000], [860, 0.72, 220_000], [640, 0.65, 220_000],
  ]);
  const thumb = resizePhoto(source, width, height, [[360, 0.72, 40_000], [280, 0.62, 40_000]]);
  const [photo, preview] = await Promise.all([picture, thumb]);
  return { photo, preview, url: URL.createObjectURL(preview) };
}

async function readFilePhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = url;
    });
    return await createDraftPhoto(image, image.naturalWidth, image.naturalHeight);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function allPhotos(moments) {
  return moments.flatMap(item =>
    Array.from({ length: item.photoCount }, (_, number) => ({ item, number }))
  );
}

function coversFor(moments) {
  if (new Set(moments.map(moment => moment.author)).size <= 1) return allPhotos(moments).slice(0, 3);
  const authors = new Set();
  const covers = [];
  for (const item of moments) {
    if (authors.has(item.author)) continue;
    authors.add(item.author);
    covers.push({ item, number: 0 });
    if (covers.length === 3) break;
  }
  return covers;
}

function expiryLabel(item) {
  const minutes = Math.max(1, Math.ceil((item.expiresAt - Date.now()) / 60_000));
  return minutes >= 60 ? `Còn ${Math.ceil(minutes / 60)} giờ` : `Còn ${minutes} phút`;
}

export function createMoments({
  section, composer, viewer, getUser, getName, renderAuthorAvatar, requestAccount, notify, playSound,
}) {
  const select = (root, name) => root.querySelector('[data-moment-' + name + ']');
  const inSection = name => select(section, name);
  const inComposer = name => select(composer, name);
  const inViewer = name => select(viewer, name);
  const collage = inSection('collage');
  const camera = inComposer('video');
  const files = inComposer('draft');
  const viewImage = inViewer('view-image');

  let active = true;
  let account = '';
  let moments = [];
  let listing;
  let poll;
  let expiration;
  let collageVisible = false;
  let lastViewed = 0;
  let pendingNotification = new URL(location.href).searchParams.get('moment');
  if (!momentId.test(pendingNotification || '')) pendingNotification = null;
  let coverUrls = new Map();
  let coverKey = '';
  let viewing = [];
  let currentPhoto = 0;
  let viewerRequest = 0;
  let viewerUrl = '';
  let draft = [];
  let draftId = '';
  let draftVersion = 0;
  let working = false;
  let submitting = false;

  async function request(path, options = {}, user = getUser()) {
    if (!user) throw new Error('Cần đăng nhập để xem tin.');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 18_000);
    try {
      const token = await user.getIdToken();
      return await fetch(POST_PUSH_URL + '/moments' + path, {
        ...options,
        headers: { ...options.headers, Authorization: 'Bearer ' + token },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  const activity = createMomentActivity({ viewer, request, getName });

  function cancelViewing() {
    viewerRequest++;
    viewImage.removeAttribute('src');
    if (viewerUrl) URL.revokeObjectURL(viewerUrl);
    viewerUrl = '';
  }

  function clearCovers() {
    for (const url of coverUrls.values()) if (url) URL.revokeObjectURL(url);
    coverUrls = new Map();
    coverKey = '';
    collage.replaceChildren();
  }

  async function getPhoto({ item, number }, aspect) {
    const response = await request('/' + item.id + '/' + number + '/' + aspect);
    if (!response.ok) throw new Error(response.status === 404 ? 'Tin này đã hết hạn.' : 'Chưa tải được ảnh.');
    return URL.createObjectURL(await response.blob());
  }

  function markSeen(through) {
    const controller = navigator.serviceWorker?.controller;
    if (!controller || through <= lastViewed) return;
    controller.postMessage({ type: 'food-locket-moments-viewed', through });
    lastViewed = through;
  }

  function markVisibleMoments() {
    if (active && collageVisible && document.visibilityState === 'visible' && moments.length) {
      markSeen(moments[0].createdAt);
    }
  }

  function render(animate = false) {
    const covers = coversFor(moments);
    const status = moments[0]?.status || '';
    inSection('caption').textContent = status;
    inSection('caption').classList.toggle('hidden', !status);
    collage.classList.toggle('hidden', !covers.length);
    collage.dataset.count = String(covers.length);

    const keys = covers.map(({ item, number }) => item.id + '/' + number);
    if (coverKey !== keys.join(',')) {
      clearCovers();
      coverKey = keys.join(',');
      const urls = coverUrls;
      covers.forEach((photo, index) => {
        const button = document.createElement('button');
        const image = document.createElement('img');
        const label = document.createElement('span');
        const key = keys[index];
        button.type = 'button';
        button.className = animate ? 'moment-tile is-new' : 'moment-tile';
        button.setAttribute('aria-label', 'Xem tin của ' + photo.item.name);
        button.addEventListener('click', () => openViewer(photo.item.id, photo.number));
        image.alt = '';
        image.decoding = 'async';
        label.textContent = photo.item.name;
        button.append(image, label);
        collage.appendChild(button);
        urls.set(key, '');
        getPhoto(photo, 'thumb').then(url => {
          if (urls !== coverUrls) URL.revokeObjectURL(url);
          else {
            urls.set(key, url);
            image.src = url;
          }
        }).catch(() => {});
      });
    }
    markVisibleMoments();
  }

  function scheduleExpiration() {
    clearTimeout(expiration);
    const now = Date.now();
    const openPhotos = viewer.open ? viewing : [];
    const next = Math.min(
      ...moments.map(item => item.expiresAt),
      ...openPhotos.map(photo => photo.item.expiresAt)
    );
    if (!Number.isFinite(next)) return;
    expiration = setTimeout(() => {
      moments = moments.filter(item => item.expiresAt > Date.now());
      if (viewer.open) {
        const current = viewing[currentPhoto];
        viewing = viewing.filter(photo => photo.item.expiresAt > Date.now());
        const index = viewing.indexOf(current);
        if (!viewing.length) viewer.close();
        else if (index === -1) showPhoto(Math.min(currentPhoto, viewing.length - 1));
        else {
          currentPhoto = index;
          updateViewerControls();
        }
      }
      render();
      scheduleExpiration();
    }, Math.max(0, next - now));
  }

  async function refresh() {
    const user = getUser();
    if (!user || !active || document.visibilityState !== 'visible') return;
    if (listing) return listing;
    const firstIds = new Set(moments.map(item => item.id));
    const task = (async () => {
      try {
        const response = await request('', {}, user);
        if (!response.ok) throw new Error('List unavailable');
        const data = await response.json();
        if (account !== user.uid) return;
        moments = data.filter(item => item.expiresAt > Date.now());
        render(moments.some(item => !firstIds.has(item.id)));
        scheduleExpiration();
        if (pendingNotification) {
          const id = pendingNotification;
          pendingNotification = null;
          openViewer(id);
        }
      } catch {
        // Keep the current covers and retry on the next refresh.
      }
    })();
    listing = task;
    try {
      await task;
    } finally {
      if (listing === task) listing = null;
    }
  }

  function updateViewerControls() {
    const count = viewing.length;
    const progress = inViewer('view-progress');
    if (progress.childElementCount !== count) {
      progress.replaceChildren(...Array.from({ length: count }, () => {
        const segment = document.createElement('span');
        segment.className = 'story-progress-seg';
        return segment;
      }));
      progress.style.setProperty('--moment-photo-count', String(count));
    }
    progress.setAttribute('aria-valuemax', String(count));
    progress.setAttribute('aria-valuenow', String(currentPhoto + 1));
    progress.setAttribute('aria-valuetext', `Ảnh ${currentPhoto + 1} trên ${count}`);
    for (const [index, segment] of Array.from(progress.children).entries()) {
      segment.classList.toggle('filled', index <= currentPhoto);
    }
    inViewer('prev').disabled = currentPhoto === 0;
    inViewer('next').disabled = currentPhoto === count - 1;
  }

  function refreshAuthorAvatar() {
    const moment = viewing[currentPhoto]?.item;
    if (viewer.open && moment) renderAuthorAvatar(inViewer('view-avatar'), moment);
  }

  async function showPhoto(index) {
    if (index < 0 || index >= viewing.length) return;
    cancelViewing();
    const requestId = viewerRequest;
    currentPhoto = index;
    const photo = viewing[index];
    const status = inViewer('view-status');
    viewer.querySelector('h2').textContent = photo.item.name;
    refreshAuthorAvatar();
    inViewer('view-time').textContent = expiryLabel(photo.item);
    status.textContent = photo.item.status;
    status.classList.toggle('hidden', !photo.item.status);
    inViewer('view-message').textContent = 'Đang tải ảnh…';
    updateViewerControls();
    if (photo.item.expiresAt <= Date.now()) {
      activity.reset();
      inViewer('view-message').textContent = 'Tin này đã hết hạn.';
      return;
    }
    activity.show(photo.item.id);
    try {
      const url = await getPhoto(photo, 'photo');
      if (requestId !== viewerRequest || !viewer.open || photo.item.expiresAt <= Date.now()) {
        URL.revokeObjectURL(url);
        return;
      }
      viewerUrl = url;
      viewImage.src = url;
      viewImage.alt = 'Ảnh trong tin của ' + photo.item.name;
      inViewer('view-message').textContent = '';
      markSeen(photo.item.createdAt);
    } catch (error) {
      if (requestId === viewerRequest) inViewer('view-message').textContent = error.message;
    }
  }

  function openViewer(id, number = 0) {
    const photos = allPhotos(moments.filter(item => item.expiresAt > Date.now()));
    const index = photos.findIndex(photo => photo.item.id === id && photo.number === number);
    if (index < 0) {
      notify('Tin này đã hết hạn hoặc chưa tải được.');
      return;
    }
    viewing = photos;
    if (!viewer.open) {
      activity.reset();
      viewer.showModal();
    }
    showPhoto(index);
  }

  function updateDraft() {
    const full = draft.length >= photoLimit;
    files.classList.toggle('hidden', !draft.length);
    files.replaceChildren();
    draft.forEach((item, index) => {
      const wrap = document.createElement('span');
      const image = document.createElement('img');
      const remove = document.createElement('button');
      wrap.className = 'moment-draft-photo';
      image.src = item.url;
      image.alt = 'Ảnh ' + (index + 1);
      remove.type = 'button';
      remove.textContent = '✕';
      remove.disabled = working || submitting;
      remove.setAttribute('aria-label', 'Bỏ ảnh ' + (index + 1));
      remove.addEventListener('click', () => {
        URL.revokeObjectURL(item.url);
        draft.splice(index, 1);
        updateDraft();
      });
      wrap.append(image, remove);
      files.appendChild(wrap);
    });
    inComposer('viewfinder').classList.toggle('hidden', !liveCamera.busy);
    inComposer('camera').classList.toggle('hidden', liveCamera.busy);
    inComposer('camera').textContent = draft.length ? 'Chụp thêm' : 'Mở camera';
    inComposer('camera').disabled = working || submitting || full;
    inComposer('choose').disabled = working || submitting || full;
    inComposer('native').disabled = working || submitting || full;
    if (liveCamera.live) inComposer('native').classList.add('hidden');
    inComposer('snapshot').disabled = !liveCamera.ready || working || submitting || full;
    inComposer('switch').disabled = inComposer('snapshot').disabled;
    inComposer('submit').disabled = working || submitting || !draft.length;
    inComposer('close').disabled = submitting;
    inComposer('status').disabled = submitting;
    inComposer('submit').textContent = submitting ? 'Đang đăng…' : 'Đăng tin';
  }

  function openComposer() {
    if (!getUser()) {
      requestAccount(() => {
        if (getUser()) openComposer();
        else notify('Đang kết nối tài khoản. Bạn mở lại Tin 24h nhé.');
      });
      return;
    }
    if (composer.open) return;
    draftId = crypto.randomUUID();
    inComposer('message').textContent = '';
    inComposer('native').classList.add('hidden');
    composer.showModal();
    composer.scrollTop = 0;
    updateDraft();
    liveCamera.open({ automatic: true });
  }

  async function addPhotos(produce) {
    if (working || submitting || draft.length >= photoLimit) return;
    working = true;
    const version = draftVersion;
    inComposer('message').textContent = '';
    updateDraft();
    try {
      await produce(photo => {
        if (version === draftVersion && composer.open && draft.length < photoLimit) draft.push(photo);
        else URL.revokeObjectURL(photo.url);
      });
    } catch {
      if (version === draftVersion) inComposer('message').textContent = 'Chưa đọc được ảnh. Bạn thử lại nhé.';
    } finally {
      if (version === draftVersion) {
        working = false;
        updateDraft();
      }
    }
  }

  function attachFiles(event) {
    const selected = [...event.target.files].slice(0, photoLimit - draft.length);
    event.target.value = '';
    if (!selected.length) return;
    liveCamera.stop();
    addPhotos(async append => {
      for (const file of selected) append(await readFilePhoto(file));
    });
  }

  function resetComposer() {
    draftVersion++;
    working = false;
    submitting = false;
    for (const item of draft) URL.revokeObjectURL(item.url);
    draft = [];
    inComposer('status').value = '';
    inComposer('message').textContent = '';
    liveCamera.stop();
  }

  async function publish(event) {
    event.preventDefault();
    if (!draft.length || working || submitting) return;
    const user = getUser();
    if (!user) return;
    const version = draftVersion;
    submitting = true;
    liveCamera.stop();
    const body = new FormData();
    body.set('id', draftId);
    body.set('name', (getName() || 'Bạn Food Locket').trim().slice(0, 40));
    body.set('status', inComposer('status').value.trim().slice(0, 160));
    for (const item of draft) {
      body.append('photo', item.photo, 'photo.jpg');
      body.append('thumb', item.preview, 'preview.jpg');
    }
    try {
      const response = await request('', { method: 'POST', body }, user);
      if (!response.ok) {
        const messages = {
          400: 'Ảnh hoặc status chưa hợp lệ. Bạn thử chọn ảnh khác nhé.',
          401: 'Bạn đăng nhập lại để đăng tin nhé.',
          413: 'Ảnh hơi lớn. Bạn thử chọn ảnh khác nhé.',
          429: 'Đã đạt giới hạn tin trong 24 giờ. Bạn thử lại sau nhé.',
        };
        throw new Error(messages[response.status] || 'Chưa đăng được tin. Bạn thử lại nhé.');
      }
      const moment = await response.json();
      if (version !== draftVersion || account !== user.uid) return;
      if (listing) await listing;
      if (version !== draftVersion || account !== user.uid) return;
      moments = [moment, ...moments.filter(item => item.id !== moment.id)];
      composer.close();
      render(true);
      scheduleExpiration();
      markSeen(moment.createdAt);
      playSound('published');
      notify('Đã đăng Tin 24h.', 'success');
    } catch (error) {
      if (version === draftVersion) {
        inComposer('message').textContent = error.name === 'AbortError' || error instanceof TypeError
          ? 'Mạng chưa ổn định. Bạn thử đăng lại nhé.'
          : error.message;
      }
    } finally {
      if (version === draftVersion) {
        submitting = false;
        updateDraft();
      }
    }
  }

  const liveCamera = createLiveCamera({
    video: camera,
    switchButton: inComposer('switch'),
    canOpen: () => composer.open && !working && !submitting && draft.length < photoLimit,
    useNative: () => inComposer('native-camera').click(),
    onChange: updateDraft,
    onMessage: message => { inComposer('message').textContent = message; },
    onFallback: () => inComposer('native').classList.remove('hidden'),
  });

  inSection('new').addEventListener('click', openComposer);
  inComposer('camera').addEventListener('click', () => liveCamera.open());
  inComposer('stop').addEventListener('click', liveCamera.stop);
  inComposer('snapshot').addEventListener('click', () => {
    if (!liveCamera.ready) return;
    addPhotos(async append => {
      try {
        const frame = makeCameraFrame(camera);
        const photo = await createDraftPhoto(frame, frame.width, frame.height);
        if (composer.open) playSound('shutter');
        append(photo);
      } finally {
        liveCamera.stop();
      }
    });
  });
  inComposer('choose').addEventListener('click', () => inComposer('library').click());
  inComposer('native').addEventListener('click', () => inComposer('native-camera').click());
  inComposer('library').addEventListener('change', attachFiles);
  inComposer('native-camera').addEventListener('change', attachFiles);
  inComposer('form').addEventListener('submit', publish);
  inComposer('close').addEventListener('click', () => composer.close());
  composer.addEventListener('cancel', event => { if (submitting) event.preventDefault(); });
  composer.addEventListener('close', resetComposer);
  inViewer('close').addEventListener('click', () => viewer.close());
  inViewer('prev').addEventListener('click', () => showPhoto(currentPhoto - 1));
  inViewer('next').addEventListener('click', () => showPhoto(currentPhoto + 1));
  viewer.addEventListener('close', () => {
    if (viewer.open) return;
    cancelViewing();
    activity.reset();
  });
  viewer.addEventListener('cancel', event => {
    if (!activity.commentsOpen) return;
    event.preventDefault();
    activity.closeComments();
  });
  viewer.addEventListener('keydown', event => {
    if (activity.commentsOpen) return;
    if (event.key === 'ArrowLeft') showPhoto(currentPhoto - 1);
    if (event.key === 'ArrowRight') showPhoto(currentPhoto + 1);
  });
  let swipeStart;
  const gesture = inViewer('view-gesture');
  gesture.addEventListener('touchstart', event => { swipeStart = event.changedTouches[0]; }, { passive: true });
  gesture.addEventListener('touchend', event => {
    if (!swipeStart) return;
    const touch = event.changedTouches[0];
    const distance = touch.clientX - swipeStart.clientX;
    const vertical = touch.clientY - swipeStart.clientY;
    swipeStart = null;
    if (Math.abs(distance) <= Math.max(40, Math.abs(vertical))) return;
    if (event.cancelable) event.preventDefault();
    showPhoto(currentPhoto + (distance < 0 ? 1 : -1));
  }, { passive: false });
  gesture.addEventListener('touchcancel', () => { swipeStart = null; });

  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      collageVisible = entries.some(entry => entry.isIntersecting);
      markVisibleMoments();
    });
    observer.observe(section);
  } else {
    collageVisible = true;
  }

  function checkAccount() {
    const uid = getUser()?.uid || '';
    if (account === uid) return;
    account = uid;
    listing = null;
    lastViewed = 0;
    moments = [];
    clearTimeout(expiration);
    clearCovers();
    if (composer.open) composer.close();
    if (viewer.open) viewer.close();
    activity.reset();
    render();
    if (uid) refresh();
  }

  document.addEventListener('visibilitychange', () => {
    if (active && document.visibilityState === 'visible') {
      moments = moments.filter(item => item.expiresAt > Date.now());
      render();
      refresh();
    }
  });

  render();
  poll = setInterval(refresh, refreshInterval);
  return {
    setActive(value) {
      if (active === value) return;
      active = value;
      section.classList.toggle('hidden', !active);
      clearInterval(poll);
      if (active) {
        poll = setInterval(refresh, refreshInterval);
        refresh();
      }
    },
    checkAccount,
    refreshAuthorAvatar,
    openNotification(id) {
      if (!momentId.test(id)) return;
      pendingNotification = id;
      refresh();
    },
  };
}

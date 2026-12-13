import { POST_PUSH_PUBLIC_KEY, POST_PUSH_URL } from './post-push-config.js?v=31';

const preferenceKey = 'food_locket_post_push_account';

function getPreferredAccount() {
  return localStorage.getItem(preferenceKey) || '';
}

function getApplicationServerKey() {
  const base64 = POST_PUSH_PUBLIC_KEY.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), character => character.charCodeAt(0));
}

export function createPostPushSettings({ button, testButton, status, getUser }) {
  const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const capable = Boolean(POST_PUSH_PUBLIC_KEY && supported && (!isIOS || installed));
  let registration;
  let initialization;
  let subscription;
  let busy = false;
  let setupFailed = false;
  let feedback = '';
  let displayedThrough = 0;
  let viewedThrough = 0;

  function sendViewed(force = false) {
    if (!registration?.active || (!force && displayedThrough <= viewedThrough)) return;
    registration.active.postMessage({ type: 'food-locket-feed-viewed', through: displayedThrough });
    viewedThrough = displayedThrough;
  }

  function update() {
    const user = getUser();
    const permission = supported ? Notification.permission : 'default';
    const enabled = subscription && user?.uid === getPreferredAccount() && permission === 'granted';
    button.disabled = true;
    button.textContent = 'Bật thông báo';
    testButton.hidden = !enabled;
    testButton.disabled = busy;
    if (isIOS && !installed) {
      status.textContent = 'Mở Food Locket từ Màn hình chính trên iPhone để bật thông báo.';
    } else if (!supported) {
      status.textContent = 'Thiết bị hoặc trình duyệt này chưa hỗ trợ thông báo Food Locket.';
    } else if (!POST_PUSH_PUBLIC_KEY) {
      status.textContent = 'Thông báo bài mới chưa sẵn sàng ở phiên bản này.';
    } else if (permission === 'denied') {
      button.disabled = busy;
      button.textContent = 'Kiểm tra lại quyền';
      status.textContent = isIOS
        ? 'Thông báo đang bị chặn. Mở Cài đặt → Thông báo → Food Locket, bật Cho phép thông báo rồi quay lại.'
        : 'Thông báo đang bị chặn. Hãy bật lại quyền thông báo trong cài đặt trang của trình duyệt.';
    } else if (busy || (!registration && !setupFailed)) {
      status.textContent = 'Đang kiểm tra thông báo…';
    } else if (setupFailed) {
      button.disabled = false;
      button.textContent = 'Thử lại';
      status.textContent = 'Chưa kết nối được thông báo. Bạn có thể thử lại.';
    } else if (!user) {
      status.textContent = 'Kết nối tài khoản Food Locket để bật thông báo.';
    } else {
      button.disabled = false;
      button.textContent = enabled ? 'Tắt thông báo' : 'Bật thông báo';
      status.textContent = feedback || (enabled
        ? 'Đang bật trên thiết bị này. Biểu tượng hiện số bài mới chưa xem.'
        : 'Nhận thông báo khi bạn bè đăng bài mới, kể cả lúc bạn đang đóng Food Locket.');
    }
  }

  async function initialize() {
    if (!capable) return;
    if (!initialization) {
      initialization = navigator.serviceWorker.register('./push-sw.js')
        .then(() => navigator.serviceWorker.ready)
        .then(ready => {
          registration = ready;
          setupFailed = false;
          sendViewed();
        })
        .catch(() => {
          initialization = null;
          setupFailed = true;
        });
    }
    await initialization;
  }

  async function requestChange(action, device, user) {
    const token = await user.getIdToken();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(POST_PUSH_URL + '/' + action, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + token,
        },
        body: JSON.stringify(device.toJSON()),
        signal: controller.signal,
      });
      if (action === 'test') return response.status;
      if (!response.ok) throw new Error('Notification registration failed');
    } finally {
      clearTimeout(timer);
    }
  }

  async function stop(device, user) {
    if (device) {
      await device.unsubscribe();
      if (await registration.pushManager.getSubscription()) throw new Error('Subscription still active');
    }
    subscription = null;
    localStorage.removeItem(preferenceKey);
    registration.active?.postMessage({ type: 'food-locket-reset-badge' });
    viewedThrough = 0;
    if (device && user) await requestChange('unsubscribe', device, user).catch(() => {});
  }

  async function refresh() {
    update();
    if (!capable || busy) return;
    try {
      await initialize();
      if (!registration || busy) return;
      const device = await registration.pushManager.getSubscription();
      if (busy) return;
      subscription = device;
      const user = getUser();
      const preferred = getPreferredAccount();
      if (user && preferred && user.uid !== preferred) {
        busy = true;
        try {
          await stop(subscription, user);
        } finally {
          busy = false;
        }
      }
    } catch {
      feedback = 'Chưa kiểm tra được thông báo. Bạn thử lại nhé.';
    } finally {
      update();
    }
  }

  button.addEventListener('click', async () => {
    if (!capable || busy) return;
    if (setupFailed && !registration) {
      setupFailed = false;
      await refresh();
      return;
    }
    if (Notification.permission === 'denied') {
      await refresh();
      return;
    }
    const user = getUser();
    if (!user || !registration) return;
    const disabling = subscription && user.uid === getPreferredAccount();
    busy = true;
    feedback = '';
    update();
    try {
      if (disabling) {
        await stop(subscription, user);
      } else {
        // Subscribe directly from the tap to preserve iOS user activation.
        const device = subscription || await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: getApplicationServerKey(),
        });
        try {
          if (getUser()?.uid !== user.uid) throw new Error('Account changed');
          await requestChange('subscribe', device, user);
          localStorage.setItem(preferenceKey, user.uid);
          subscription = device;
        } catch (error) {
          await stop(device, user).catch(() => {});
          throw error;
        }
      }
    } catch {
      feedback = disabling
        ? 'Chưa tắt được thông báo. Bạn thử lại nhé.'
        : 'Chưa bật được thông báo. Bạn có thể thử lại tại đây.';
    } finally {
      busy = false;
      await refresh();
    }
  });

  testButton.addEventListener('click', async () => {
    const user = getUser();
    if (busy || !subscription || !user || user.uid !== getPreferredAccount() ||
        Notification.permission !== 'granted') return;
    busy = true;
    update();
    try {
      const result = await requestChange('test', subscription, user);
      if (result === 204) {
        feedback = 'Đã lên lịch gửi thử. Về Màn hình chính và chờ khoảng một phút.';
      } else if (result === 429) {
        feedback = 'Đã yêu cầu gửi thử gần đây. Bạn chờ khoảng một phút rồi kiểm tra nhé.';
      } else if (result === 404) {
        feedback = 'Thiết bị chưa có đăng ký hợp lệ. Hãy tắt rồi bật lại thông báo.';
      } else {
        feedback = 'Chưa gửi được thông báo thử. Bạn có thể thử lại.';
      }
    } catch {
      feedback = 'Chưa gửi được thông báo thử. Bạn có thể thử lại.';
    } finally {
      busy = false;
      update();
    }
  });

  refresh();
  return {
    refresh,
    markFeedViewed(timestamp, force = false) {
      displayedThrough = Math.max(displayedThrough, timestamp);
      sendViewed(force);
    },
  };
}

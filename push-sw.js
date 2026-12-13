const maxUnread = 999;
const momentLifetime = 24 * 60 * 60 * 1000;
let pendingBadgeUpdate = Promise.resolve();
let database;

function openDatabase() {
  if (!database) {
    database = new Promise((resolve, reject) => {
      const request = indexedDB.open('food-locket-push', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('badge');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }).catch(error => {
      database = null;
      throw error;
    });
  }
  return database;
}

async function updateUnread(update) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('badge', 'readwrite');
    const store = transaction.objectStore('badge');
    const request = store.get('posts');
    let next;
    request.onsuccess = () => {
      next = update(request.result || { through: 0, posts: [] });
      store.put(next, 'posts');
    };
    transaction.oncomplete = () => resolve(next.posts.length);
    transaction.onabort = () => reject(transaction.error);
  });
}

async function setBadge(count) {
  try {
    if (count) await self.navigator.setAppBadge?.(count);
    else await self.navigator.clearAppBadge?.();
  } catch {
    // Notifications still work on devices that cannot set a badge.
  }
}

function queueUpdate(task) {
  const next = pendingBadgeUpdate.then(task, task);
  pendingBadgeUpdate = next.catch(() => {});
  return next;
}

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('push', event => {
  let posts = [];
  try {
    const payload = event.data?.json();
    if (Array.isArray(payload?.posts)) {
      posts = payload.posts.filter(post =>
        typeof post?.id === 'string' && post.id.length <= 128 && Number.isFinite(post.at) && post.at > 0
      );
    }
  } catch {
    // Keep the required visible notification if the payload cannot be read.
  }
  event.waitUntil(queueUpdate(async () => {
    const count = await updateUnread(current => {
      const now = Date.now();
      const unread = new Map(current.posts.filter(post => !post.moment || post.at + momentLifetime > now)
        .map(post => [post.id, post]));
      for (const post of posts) {
        const through = post.moment ? current.momentsThrough || 0 : current.through;
        if (post.test === true || (post.at > through && (!post.moment || post.at + momentLifetime > now))) {
          unread.set(post.id, post);
        }
      }
      return { ...current, posts: [...unread.values()].sort((a, b) => a.at - b.at).slice(-maxUnread) };
    }).catch(() => posts.length || null);
    const tag = posts.length ? 'food-locket-post-' + posts.at(-1).id : 'food-locket-post';
    const test = posts[0]?.test === true;
    const moment = posts[0]?.moment === true ? posts[0].id : null;
    const at = posts.reduce((newest, post) => Math.max(newest, post.at), 0);
    await Promise.all([
      self.registration.showNotification('Food Locket', {
        body: test
          ? 'Thông báo thử. Kiểm tra số đỏ trên biểu tượng Food Locket ở Màn hình chính.'
          : moment ? 'Bạn bè vừa đăng một Tin 24h.'
            : posts.length > 1 ? 'Bạn bè vừa đăng ' + posts.length + ' bài mới.' : 'Bạn bè vừa đăng bài mới.',
        icon: new URL('icon-180.png', self.registration.scope).href,
        data: { at, test, moment },
        tag,
      }),
      count === null ? Promise.resolve() : setBadge(count),
    ]);
  }));
});

self.addEventListener('message', event => {
  const type = event.data?.type;
  const reset = type === 'food-locket-reset-badge';
  const moments = type === 'food-locket-moments-viewed';
  const through = event.data?.through;
  if (!reset && ((!moments && type !== 'food-locket-feed-viewed') || !Number.isFinite(through) || through < 0)) return;
  event.waitUntil(queueUpdate(async () => {
    const count = await updateUnread(current => {
      const now = Date.now();
      const readThrough = reset ? now : moments ? current.through : Math.max(current.through, through);
      const momentsThrough = reset ? now : Math.max(current.momentsThrough || 0, moments ? through : 0);
      return {
        through: readThrough,
        momentsThrough,
        posts: reset ? [] : current.posts.filter(post => post.moment
          ? post.at > momentsThrough && post.at + momentLifetime > now
          : moments || (!post.test && post.at > readThrough)),
      };
    });
    await setBadge(count);
    const notifications = await self.registration.getNotifications();
    for (const notification of notifications) {
      if (!notification.tag.startsWith('food-locket-post')) continue;
      const data = notification.data;
      const read = moments === Boolean(data?.moment) && (data?.test || data?.at <= through);
      if (reset || read) notification.close();
    }
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const scope = self.registration.scope;
    const moment = event.notification.data?.moment;
    const message = moment
      ? { type: 'food-locket-open-moment', id: moment }
      : { type: 'food-locket-open-feed' };
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = windows.find(client => client.url.startsWith(scope));
    if (existing) {
      await existing.focus();
      existing.postMessage(message);
    } else {
      const target = new URL(scope);
      if (moment) target.searchParams.set('moment', moment);
      await self.clients.openWindow(target.href);
    }
  })());
});

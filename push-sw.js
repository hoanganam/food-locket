const maxUnread = 999;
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
      const unread = new Map(current.posts.map(post => [post.id, post]));
      for (const post of posts) {
        if (post.test === true || post.at > current.through) unread.set(post.id, post);
      }
      return { through: current.through, posts: [...unread.values()].sort((a, b) => a.at - b.at).slice(-maxUnread) };
    }).catch(() => posts.length || null);
    const tag = posts.length ? 'food-locket-post-' + posts.at(-1).id : 'food-locket-post';
    const test = posts[0]?.test === true;
    const at = posts.reduce((newest, post) => Math.max(newest, post.at), 0);
    await Promise.all([
      self.registration.showNotification('Food Locket', {
        body: test
          ? 'Thông báo thử. Kiểm tra số đỏ trên biểu tượng Food Locket ở Màn hình chính.'
          : posts.length > 1 ? 'Bạn bè vừa đăng ' + posts.length + ' bài mới.' : 'Bạn bè vừa đăng bài mới.',
        icon: new URL('icon-180.png', self.registration.scope).href,
        data: { at, test },
        tag,
      }),
      count === null ? Promise.resolve() : setBadge(count),
    ]);
  }));
});

self.addEventListener('message', event => {
  const type = event.data?.type;
  const reset = type === 'food-locket-reset-badge';
  const through = event.data?.through;
  if (!reset && (type !== 'food-locket-feed-viewed' || !Number.isFinite(through) || through < 0)) return;
  event.waitUntil(queueUpdate(async () => {
    const count = await updateUnread(current => {
      const readThrough = reset ? Date.now() : Math.max(current.through, through);
      return {
        through: readThrough,
        posts: reset ? [] : current.posts.filter(post => !post.test && post.at > readThrough),
      };
    });
    await setBadge(count);
    const notifications = await self.registration.getNotifications();
    for (const notification of notifications) {
      if (notification.tag.startsWith('food-locket-post') && (reset || notification.data?.test || notification.data?.at <= through)) {
        notification.close();
      }
    }
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const scope = self.registration.scope;
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = windows.find(client => client.url.startsWith(scope));
    if (existing) {
      await existing.focus();
      existing.postMessage({ type: 'food-locket-open-feed' });
    } else {
      await self.clients.openWindow(scope);
    }
  })());
});

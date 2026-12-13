import { DurableObject } from 'cloudflare:workers';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { generateRequestDetails } from 'web-push';
import {
  listMoments, momentIdPattern, momentLifetime, readMomentAction, readMomentActivity,
  readMomentPhoto, readMomentUpload, saveMoment, saveMomentActivity, setupMoments,
} from './moments.js';

const firebaseKeys = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
);
const minute = 60_000;
const pushTtl = 24 * 60 * 60;
const testTtl = 120;
const postBatchSize = 20;
const sendBatchSize = 30;
const momentPhotoRoute = new RegExp('^/moments/(' + momentIdPattern + ')/([0-2])/(thumb|photo)$');
const momentActivityRoute = new RegExp('^/moments/(' + momentIdPattern + ')/(activity|like|comments)$');

async function verifyAccount(request, project) {
  const token = request.headers.get('Authorization')?.match(/^Bearer ([\w.-]{1,4096})$/)?.[1];
  if (!token) return '';
  const { payload } = await jwtVerify(token, firebaseKeys, {
    issuer: 'https://securetoken.google.com/' + project,
    audience: project,
    algorithms: ['RS256'],
    requiredClaims: ['sub', 'iat', 'auth_time', 'exp'],
  });
  if (payload.firebase?.sign_in_provider !== 'password') return '';
  return typeof payload.sub === 'string' && payload.sub.length <= 128 ? payload.sub : '';
}

function validateSubscription(subscription) {
  const { endpoint, keys } = subscription || {};
  if (typeof endpoint !== 'string' || endpoint.length > 2048 ||
      typeof keys?.p256dh !== 'string' || !/^B[A-Za-z0-9_-]{86}$/.test(keys.p256dh) ||
      typeof keys?.auth !== 'string' || !/^[A-Za-z0-9_-]{22}$/.test(keys.auth)) return null;
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash ||
      url.pathname === '/') return null;
  if (!url.hostname.endsWith('.push.apple.com') &&
      !['fcm.googleapis.com', 'updates.push.services.mozilla.com'].includes(url.hostname) &&
      !url.hostname.endsWith('.notify.windows.com')) return null;
  return { endpoint: url.href, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}

async function subscriptionId(subscription) {
  const data = new TextEncoder().encode(subscription.endpoint);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (request.method === 'GET' && path === '/health') {
      return Response.json({ ok: Boolean(env.VAPID_PRIVATE_KEY && env.VAPID_PUBLIC_KEY) });
    }
    if (request.headers.get('Origin') !== env.APP_ORIGIN) {
      return new Response(null, { status: 403 });
    }
    const headers = {
      'Access-Control-Allow-Origin': env.APP_ORIGIN,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Max-Age': '600',
      'Cache-Control': 'no-store',
      Vary: 'Origin',
    };
    const reply = (status) => new Response(null, { status, headers });
    const media = momentPhotoRoute.exec(path);
    const activity = momentActivityRoute.exec(path);
    const moments = path === '/moments';
    const isPush = ['/subscribe', '/unsubscribe', '/test'].includes(path);
    if (!moments && !media && !activity && !isPush) return reply(404);
    if (request.method === 'OPTIONS') return reply(204);
    const expected = moments ? ['GET', 'POST'] : (media || activity?.[2] === 'activity') ? ['GET'] : ['POST'];
    if (!expected.includes(request.method)) return reply(405);
    if (isPush && (!env.VAPID_PRIVATE_KEY || !env.VAPID_PUBLIC_KEY)) return reply(503);
    let uid;
    try {
      uid = await verifyAccount(request, env.FIREBASE_PROJECT);
    } catch {
      return reply(401);
    }
    if (!uid) return reply(401);
    const hub = env.PUSH_HUB.getByName('food-locket');
    if (media) {
      const photo = await hub.momentPhoto(media[1], Number(media[2]), media[3] === 'thumb');
      return photo ? new Response(photo, {
        headers: { ...headers, 'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff' },
      }) : reply(404);
    }
    if (moments) {
      if (request.method === 'GET') return Response.json(await hub.moments(), { headers });
      const result = await hub.createMoment(request, uid);
      return result.moment ? Response.json(result.moment, { headers, status: result.code }) : reply(result.code);
    }
    if (activity) {
      const [, id, action] = activity;
      let result;
      if (action === 'activity') result = await hub.momentActivity(id, uid);
      else {
        const data = await readMomentAction(request, action);
        if (data.code) return reply(data.code);
        result = await hub.changeMomentActivity(id, uid, action, data);
      }
      return result.activity ? Response.json(result.activity, { headers, status: result.code }) : reply(result.code);
    }
    const length = Number(request.headers.get('Content-Length'));
    if (!request.headers.get('Content-Type')?.startsWith('application/json') ||
        !Number.isInteger(length) || length <= 0 || length > 4096) return reply(400);
    let subscription;
    try {
      subscription = validateSubscription(await request.json());
    } catch {
      return reply(400);
    }
    if (!subscription) return reply(400);
    const id = await subscriptionId(subscription);
    if (path === '/test') return reply(await hub.queueTest(id, uid, subscription.keys));
    const status = path === '/subscribe'
      ? await hub.subscribe(id, uid, subscription)
      : await hub.unsubscribe(id, uid, subscription.keys);
    return reply(status);
  },

  scheduled(_event, env, ctx) {
    ctx.waitUntil(env.PUSH_HUB.getByName('food-locket').tick());
  },
};

export class PushHub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.running = false;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS subscriptions (
        id TEXT PRIMARY KEY, uid TEXT NOT NULL, data TEXT NOT NULL, since INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS subscriptions_uid ON subscriptions(uid);
      CREATE TABLE IF NOT EXISTS deliveries (
        id INTEGER PRIMARY KEY AUTOINCREMENT, subscription_id TEXT NOT NULL
          REFERENCES subscriptions(id) ON DELETE CASCADE,
        posts TEXT NOT NULL, due INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS deliveries_due ON deliveries(due, id);
      CREATE INDEX IF NOT EXISTS deliveries_subscription ON deliveries(subscription_id);
      CREATE TABLE IF NOT EXISTS test_requests (
        subscription_id TEXT PRIMARY KEY REFERENCES subscriptions(id) ON DELETE CASCADE,
        requested_at INTEGER NOT NULL
      );
    `);
    setupMoments(this.sql);
  }

  moments() {
    return listMoments(this.sql, Date.now());
  }

  momentPhoto(id, number, isThumb) {
    return readMomentPhoto(this.sql, id, number, isThumb, Date.now());
  }

  async createMoment(request, uid) {
    const upload = await readMomentUpload(request);
    return upload.code ? upload : saveMoment(this.ctx.storage, uid, upload, Date.now());
  }

  momentActivity(id, uid) {
    return readMomentActivity(this.sql, id, uid, Date.now());
  }

  changeMomentActivity(id, uid, action, data) {
    return saveMomentActivity(this.ctx.storage, id, uid, action, data, Date.now());
  }

  subscribe(id, uid, subscription) {
    const stored = this.sql.exec('SELECT uid, data FROM subscriptions WHERE id = ?', id).toArray()[0];
    if (stored && !matchingKeys(JSON.parse(stored.data).keys, subscription.keys)) return 409;
    if (stored?.uid === uid) return 204;
    const forAccount = this.sql.exec('SELECT count(*) AS total FROM subscriptions WHERE uid = ?', uid).one().total;
    const total = this.sql.exec('SELECT count(*) AS total FROM subscriptions').one().total;
    if (forAccount >= 5 || (!stored && total >= 75)) return 429;
    const now = Date.now();
    this.ctx.storage.transactionSync(() => {
      if (stored) this.sql.exec('DELETE FROM subscriptions WHERE id = ?', id);
      if (!total) this.ctx.storage.kv.put('postCursor', { at: new Date(now).toISOString() });
      this.sql.exec('INSERT INTO subscriptions VALUES (?, ?, ?, ?)', id, uid, JSON.stringify(subscription), now);
    });
    return 204;
  }

  unsubscribe(id, uid, keys) {
    const stored = this.sql.exec('SELECT uid, data FROM subscriptions WHERE id = ?', id).toArray()[0];
    if (stored && (stored.uid === uid || matchingKeys(JSON.parse(stored.data).keys, keys))) {
      this.sql.exec('DELETE FROM subscriptions WHERE id = ?', id);
    }
    return 204;
  }

  queueTest(id, uid, keys) {
    const stored = this.sql.exec('SELECT data FROM subscriptions WHERE id = ? AND uid = ?', id, uid).toArray()[0];
    if (!stored || !matchingKeys(JSON.parse(stored.data).keys, keys)) return 404;

    const now = Date.now();
    const prior = this.sql.exec('SELECT requested_at FROM test_requests WHERE subscription_id = ?', id).toArray()[0];
    if (prior && now - prior.requested_at < 90_000) return 429;
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('INSERT OR REPLACE INTO test_requests VALUES (?, ?)', id, now);
      this.sql.exec('INSERT INTO deliveries (subscription_id, posts, due) VALUES (?, ?, ?)',
        id, JSON.stringify([{ id: 'food-locket-push-test', at: now, test: true }]), now + 6000);
    });
    return 204;
  }

  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      this.sql.exec('DELETE FROM moments WHERE expires <= ?', Date.now());
      if (!this.env.VAPID_PRIVATE_KEY || !this.env.VAPID_PUBLIC_KEY ||
          !this.sql.exec('SELECT 1 FROM subscriptions LIMIT 1').toArray().length) return;
      try {
        await this.enqueuePosts();
      } catch {
        console.warn('Firestore post polling failed');
      }
      await this.sendDeliveries();
    } finally {
      this.running = false;
    }
  }

  async enqueuePosts() {
    const storage = this.ctx.storage;
    const cursor = storage.kv.get('postCursor');
    const now = Date.now();
    const from = cursor?.at || new Date(now).toISOString();
    const values = [{ timestampValue: from }];
    if (cursor?.name) values.push({ referenceValue: cursor.name });
    const result = await fetch(
      'https://firestore.googleapis.com/v1/projects/' + this.env.FIREBASE_PROJECT + '/databases/(default)/documents:runQuery',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({ structuredQuery: {
          from: [{ collectionId: 'spots' }],
          select: { fields: [{ fieldPath: 'createdAt' }, { fieldPath: 'ownerUid' }] },
          orderBy: ['createdAt', '__name__'].map(fieldPath => ({ field: { fieldPath }, direction: 'ASCENDING' })),
          where: { fieldFilter: { field: { fieldPath: 'createdAt' }, op: 'LESS_THAN_OR_EQUAL',
            value: { timestampValue: new Date(now).toISOString() } } },
          startAt: { before: !cursor?.name, values },
          limit: postBatchSize,
        } }),
      }
    );
    if (!result.ok) throw new Error('Firestore query failed');
    const rows = (await result.json()).filter(row => row.document?.fields?.createdAt?.timestampValue);
    if (!rows.length) return;
    const last = rows.at(-1).document;
    const posts = rows.map(({ document }) => ({
      id: document.name.split('/').at(-1),
      at: Date.parse(document.fields.createdAt.timestampValue),
      owner: document.fields.ownerUid?.stringValue || '',
    })).filter(post => post.id.length <= 128 && Number.isFinite(post.at) && post.at >= now - pushTtl * 1000);
    const recipients = this.sql.exec('SELECT id, uid, since FROM subscriptions').toArray();
    storage.transactionSync(() => {
      const stored = storage.kv.get('postCursor');
      if (stored?.at !== cursor?.at || stored?.name !== cursor?.name) return;
      for (const recipient of recipients) {
        const unread = posts.filter(post => post.owner !== recipient.uid && post.at >= recipient.since)
          .map(({ id, at }) => ({ id, at }));
        if (unread.length) {
          this.sql.exec('INSERT INTO deliveries (subscription_id, posts, due) VALUES (?, ?, ?)',
            recipient.id, JSON.stringify(unread), now);
        }
      }
      storage.kv.put('postCursor', { at: last.fields.createdAt.timestampValue, name: last.name });
    });
  }

  async sendDeliveries() {
    const now = Date.now();
    const jobs = this.sql.exec(`
      SELECT d.id, d.attempts, d.posts, d.subscription_id FROM deliveries d
      WHERE d.due <= ? ORDER BY d.due, d.id LIMIT ?
    `, now, sendBatchSize).toArray();
    for (let i = 0; i < jobs.length; i += 6) {
      await Promise.all(jobs.slice(i, i + 6).map(job => this.send(job, now)));
    }
  }

  async send(job, now) {
    const current = this.sql.exec(`
      SELECT s.data FROM deliveries d JOIN subscriptions s ON s.id = d.subscription_id
      WHERE d.id = ?
    `, job.id).toArray()[0];
    if (!current) return;
    const subscription = JSON.parse(current.data);
    const posts = JSON.parse(job.posts).filter(post => post.at >= now - (post.test ? testTtl : pushTtl) * 1000);
    const test = posts[0]?.test === true;
    const moment = posts[0]?.moment === true;
    const ttl = moment ? Math.max(1, Math.floor((posts[0].at + momentLifetime - now) / 1000)) : pushTtl;
    if (!posts.length) {
      this.sql.exec('DELETE FROM deliveries WHERE id = ?', job.id);
      return;
    }
    let status = 503;
    try {
      const request = generateRequestDetails(subscription, JSON.stringify({ posts }), {
        TTL: test ? testTtl : ttl,
        vapidDetails: {
          subject: this.env.VAPID_SUBJECT,
          publicKey: this.env.VAPID_PUBLIC_KEY,
          privateKey: this.env.VAPID_PRIVATE_KEY,
        },
      });
      const response = await fetch(request.endpoint, {
        method: 'POST',
        headers: request.headers,
        body: request.body,
        redirect: 'manual',
        signal: AbortSignal.timeout(5000),
      });
      status = response.status;
      await response.body?.cancel();
    } catch {
      // Retry network failures without logging endpoints or tokens.
    }
    if (status === 404 || status === 410) {
      this.sql.exec(`DELETE FROM subscriptions WHERE id =
        (SELECT subscription_id FROM deliveries WHERE id = ?)`, job.id);
    } else if (status === 429 || status >= 500) {
      this.sql.exec('UPDATE deliveries SET attempts = attempts + 1, due = ? WHERE id = ?',
        now + Math.min(60, 2 ** job.attempts) * minute, job.id);
    } else {
      if (status >= 300) console.warn('Push service rejected a delivery', status);
      this.sql.exec('DELETE FROM deliveries WHERE id = ?', job.id);
    }
  }
}

function matchingKeys(first, second) {
  return first.auth === second.auth && first.p256dh === second.p256dh;
}

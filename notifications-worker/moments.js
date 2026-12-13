const maxUploadBytes = 820_000;
const maxActiveMoments = 250;
const maxMomentsPerAuthor = 20;
export const momentLifetime = 24 * 60 * 60 * 1000;
export const momentIdPattern = '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
const momentId = new RegExp('^' + momentIdPattern + '$');

export function setupMoments(sql) {
  sql.exec(`
    CREATE TABLE IF NOT EXISTS moments (
      id TEXT PRIMARY KEY, author TEXT NOT NULL, name TEXT NOT NULL, status TEXT NOT NULL,
      created INTEGER NOT NULL, expires INTEGER NOT NULL, photo_count INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS moments_expires ON moments(expires);
    CREATE INDEX IF NOT EXISTS moments_author ON moments(author, expires);
    CREATE TABLE IF NOT EXISTS moment_photos (
      moment_id TEXT NOT NULL REFERENCES moments(id) ON DELETE CASCADE,
      number INTEGER NOT NULL, photo BLOB NOT NULL, thumb BLOB NOT NULL,
      PRIMARY KEY (moment_id, number)
    );
  `);
}

function photoDimensionsAllowed(buffer, maximum) {
  const bytes = new DataView(buffer);
  if (bytes.byteLength < 16 || bytes.getUint16(0) !== 0xffd8 ||
      bytes.getUint16(bytes.byteLength - 2) !== 0xffd9) return false;

  let offset = 2;
  while (offset + 4 <= bytes.byteLength) {
    const marker = bytes.getUint16(offset);
    const length = bytes.getUint16(offset + 2);
    if (length < 2 || offset + 2 + length > bytes.byteLength) return false;
    if (marker >= 0xffc0 && marker <= 0xffc2 && length >= 8) {
      const height = bytes.getUint16(offset + 5);
      const width = bytes.getUint16(offset + 7);
      return width > 0 && width <= maximum && height > 0 && height <= maximum;
    }
    if (marker < 0xff00 || marker === 0xffda) return false;
    offset += 2 + length;
  }
  return false;
}

async function readForm(request) {
  const type = request.headers.get('Content-Type');
  if (!type?.startsWith('multipart/form-data;') || !request.body) return { code: 400 };
  const declaredLength = Number(request.headers.get('Content-Length'));
  if (declaredLength > maxUploadBytes) return { code: 413 };

  const reader = request.body.getReader();
  const buffer = new Uint8Array(maxUploadBytes);
  let offset = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.byteLength > maxUploadBytes) {
        await reader.cancel();
        return { code: 413 };
      }
      buffer.set(value, offset);
      offset += value.byteLength;
    }
    const form = await new Response(buffer.subarray(0, offset), { headers: { 'Content-Type': type } }).formData();
    return { form };
  } catch {
    return { code: 400 };
  }
}

export async function readMomentUpload(request) {
  const { form, code } = await readForm(request);
  if (!form) return { code };
  const id = form.get('id');
  const name = form.get('name');
  const status = form.get('status');
  const photos = form.getAll('photo');
  const thumbs = form.getAll('thumb');
  if (typeof id !== 'string' || !momentId.test(id) ||
      typeof name !== 'string' || !name.trim() || name.length > 40 ||
      typeof status !== 'string' || status.length > 160 ||
      !photos.length || photos.length > 3 || photos.length !== thumbs.length) return { code: 400 };

  const files = [];
  for (let i = 0; i < photos.length; i++) {
    const photo = photos[i];
    const thumb = thumbs[i];
    if (!(photo instanceof File) || !(thumb instanceof File) ||
        photo.type !== 'image/jpeg' || thumb.type !== 'image/jpeg') return { code: 400 };
    if (photo.size > 220_000 || thumb.size > 40_000) return { code: 413 };
    const [picture, preview] = await Promise.all([photo.arrayBuffer(), thumb.arrayBuffer()]);
    if (!photoDimensionsAllowed(picture, 1152) || !photoDimensionsAllowed(preview, 400)) return { code: 400 };
    files.push({ picture, preview });
  }

  return { id, name: name.trim(), status: status.trim(), files };
}

function rowToMoment(row) {
  return {
    id: row.id,
    author: row.author,
    name: row.name,
    status: row.status,
    createdAt: row.created,
    expiresAt: row.expires,
    photoCount: row.photo_count,
  };
}

export function listMoments(sql, now) {
  return sql.exec('SELECT * FROM moments WHERE expires > ? ORDER BY created DESC, id DESC', now)
    .toArray().map(rowToMoment);
}

export function readMomentPhoto(sql, id, number, isThumb, now) {
  const asset = isThumb ? 'thumb' : 'photo';
  const result = sql.exec(`
    SELECT p.${asset} AS bytes FROM moment_photos p
    JOIN moments m ON m.id = p.moment_id
    WHERE p.moment_id = ? AND p.number = ? AND m.expires > ?
  `, id, number, now).toArray()[0];
  return result?.bytes ?? null;
}

export function saveMoment(storage, uid, upload, now) {
  const sql = storage.sql;
  return storage.transactionSync(() => {
    const existing = sql.exec('SELECT * FROM moments WHERE id = ?', upload.id).toArray()[0];
    if (existing) {
      return existing.author === uid && existing.expires > now
        ? { code: 200, moment: rowToMoment(existing) }
        : { code: 409 };
    }

    const byAuthor = sql.exec('SELECT COUNT(*) AS total FROM moments WHERE author = ? AND expires > ?', uid, now).one().total;
    const total = sql.exec('SELECT COUNT(*) AS total FROM moments WHERE expires > ?', now).one().total;
    if (byAuthor >= maxMomentsPerAuthor || total >= maxActiveMoments) return { code: 429 };

    const row = { id: upload.id, author: uid, name: upload.name, status: upload.status,
      created: now, expires: now + momentLifetime, photo_count: upload.files.length };
    sql.exec('INSERT INTO moments VALUES (?, ?, ?, ?, ?, ?, ?)', row.id, row.author,
      row.name, row.status, row.created, row.expires, row.photo_count);
    upload.files.forEach(({ picture, preview }, index) => {
      sql.exec('INSERT INTO moment_photos VALUES (?, ?, ?, ?)', row.id, index, picture, preview);
    });

    const payload = JSON.stringify([{ id: row.id, at: now, moment: true }]);
    sql.exec(`
      INSERT INTO deliveries (subscription_id, posts, due)
      SELECT id, ?, ? FROM subscriptions WHERE uid <> ? AND since <= ?
    `, payload, now, uid, now);
    return { code: 201, moment: rowToMoment(row) };
  });
}

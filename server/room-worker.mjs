// This module is bundled with the editor's project validator and static files.
const MAX_DOCUMENT_BYTES = 1500000;
const ROOM_ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const ROOM_KEY = /^[a-f0-9]{64}$/;
const aliveFor = 90000;

function reply(body, status = 200) {
  return Response.json(body, {status, headers: {'cache-control':'private, no-store', 'referrer-policy':'no-referrer', 'x-content-type-options':'nosniff'}});
}
class RoomError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
async function readJson(request) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) throw new RoomError(415,'Нужен JSON.');
  const limit = MAX_DOCUMENT_BYTES + 12000;
  if (Number(request.headers.get('content-length')) > limit) throw new RoomError(413,'Общий проект занимает больше 1,5 МБ.');
  const reader = request.body?.getReader();
  if (!reader) throw new RoomError(400,'Пустой запрос.');
  const decoder = new TextDecoder();
  let size = 0, text = '';
  for (;;) {
    const {value, done} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) { await reader.cancel(); throw new RoomError(413,'Общий проект занимает больше 1,5 МБ.'); }
    text += decoder.decode(value,{stream:true});
  }
  try {
    const body = JSON.parse(text + decoder.decode());
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch { throw new RoomError(400,'Не удалось прочитать данные проекта.'); }
}
function documentText(input) {
  let value;
  try { value = JSON.stringify(validateProject({...input, id:'shared-story'})); }
  catch { throw new RoomError(422,'В проекте есть повреждённая сцена или связь.'); }
  if (new TextEncoder().encode(value).length > MAX_DOCUMENT_BYTES) throw new RoomError(413,'Общий проект занимает больше 1,5 МБ.');
  return value;
}
async function keyHash(request) {
  const key = request.headers.get('x-razvilka-key') || '';
  if (!ROOM_KEY.test(key)) throw new RoomError(404,'Приглашение недействительно или доступ закрыт.');
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key)));
  return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
}
async function roomState(db, id, hash, since, user) {
  const room = await db.prepare('SELECT owner, revision, CASE WHEN revision <> ? THEN document END AS document FROM story_rooms WHERE id = ? AND key_hash = ?').bind(since,id,hash).first();
  if (!room) throw new RoomError(404,'Приглашение недействительно или доступ закрыт.');
  const peers = await db.prepare('SELECT client, name FROM story_peers WHERE room = ? AND seen > ? ORDER BY name, client LIMIT 100').bind(id, Date.now()-aliveFor).all();
  return {revision:room.revision, owner:!!user && room.owner===user, peers:peers.results, ...(room.document ? {project:JSON.parse(room.document)} : {})};
}
async function roomsApi(request, env, url) {
  const db = env.DB, user = request.headers.get('oai-authenticated-user-id') || '';
  if (!db) throw new RoomError(503,'Общее хранилище временно недоступно.');
  const method = request.method;
  const origin = request.headers.get('origin');
  if (method !== 'GET' && origin && origin !== url.origin) throw new RoomError(403,'Откройте редактор на его сайте.');
  if (url.pathname === '/api/sharing' && method === 'GET') return reply({sharing:true,canCreate:!!user});
  if (url.pathname === '/api/rooms' && method === 'POST') {
    if (!user) throw new RoomError(401,'Для создания приглашения войдите через ChatGPT.');
    const hash = await keyHash(request), body = await readJson(request);
    if (!ROOM_ID.test(body.room)) throw new RoomError(400,'Некорректный номер комнаты.');
    const content = documentText(body.project);
    await db.prepare('INSERT INTO story_rooms (id, owner, key_hash, revision, document) VALUES (?, ?, ?, 1, ?) ON CONFLICT(id) DO NOTHING').bind(body.room,user,hash,content).run();
    const state = await roomState(db,body.room,hash,-1,user);
    if (!state.owner) throw new RoomError(403,'Создать приглашение может владелец.');
    return reply(state);
  }
  const match = /^\/api\/rooms\/([^/]+)(\/presence)?$/.exec(url.pathname);
  if (!match || !ROOM_ID.test(match[1])) throw new RoomError(404,'Комната не найдена.');
  const id = match[1], hash = await keyHash(request);
  if (match[2] && method === 'POST') {
    const body = await readJson(request);
    if (!ROOM_ID.test(body.client) || typeof body.name !== 'string' || !body.name.trim() || body.name.length>60) throw new RoomError(400,'Укажите имя до 60 символов.');
    // Check access within both mutations, including when a room is closed concurrently.
    const now = Date.now();
    const result = await db.batch([
      db.prepare('DELETE FROM story_peers WHERE room = ? AND seen <= ? AND EXISTS (SELECT 1 FROM story_rooms WHERE id = ? AND key_hash = ?)').bind(id,now-aliveFor,id,hash),
      db.prepare('INSERT INTO story_peers (room,client,name,seen) SELECT id, ?, ?, ? FROM story_rooms WHERE id = ? AND key_hash = ? ON CONFLICT(room,client) DO UPDATE SET name=excluded.name, seen=excluded.seen').bind(body.client,body.name.trim(),now,id,hash)
    ]);
    if (!result[1].meta.changes) throw new RoomError(404,'Приглашение недействительно или доступ закрыт.');
    return reply({ok:true});
  }
  if (match[2]) throw new RoomError(405,'Метод недоступен.');
  if (method === 'GET') {
    const since = Number(url.searchParams.get('since') || -1);
    return reply(await roomState(db,id,hash,Number.isSafeInteger(since)?since:-1,user));
  }
  if (method === 'PUT') {
    const body = await readJson(request);
    if (!Number.isSafeInteger(body.revision) || body.revision < 1) throw new RoomError(400,'Неизвестная версия проекта.');
    const value = documentText(body.project);
    const changed = await db.prepare('UPDATE story_rooms SET document = ?, revision = revision + 1 WHERE id = ? AND key_hash = ? AND revision = ?').bind(value,id,hash,body.revision).run();
    if (!changed.meta.changes) return reply(await roomState(db,id,hash,-1,user),409);
    return reply({revision:body.revision+1});
  }
  if (method === 'DELETE') {
    if (!user) throw new RoomError(401,'Войдите как владелец проекта.');
    const result = await db.prepare('DELETE FROM story_rooms WHERE id = ? AND key_hash = ? AND owner = ?').bind(id,hash,user).run();
    if (!result.meta.changes) throw new RoomError(403,'Закрыть доступ может только владелец.');
    return reply({closed:true});
  }
  throw new RoomError(405,'Метод недоступен.');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      try { return await roomsApi(request,env,url); }
      catch (error) {
        if (error instanceof RoomError) return reply({error:error.message},error.status);
        return reply({error:'Хранилище временно недоступно. Изменения остаются в браузере.'},503);
      }
    }
    const asset = siteAssets.get(url.pathname==='/'?'/index.html':url.pathname);
    if (!asset || !['HEAD','GET'].includes(request.method)) return new Response('Not found',{status:404});
    const [mime,content,binary] = asset;
    const body = request.method==='HEAD'?null:binary?Uint8Array.from(atob(content),ch=>ch.charCodeAt(0)):content;
    return new Response(body,{headers:{'content-type':mime,'cache-control':mime.startsWith('text/html')?'no-cache':'public, max-age=0, must-revalidate','referrer-policy':'no-referrer','x-content-type-options':'nosniff'}});
  }
};

const peerSessions = new Map();
let peerJoining = null;
const peerStoryLimit = 1500000;

function peerDocument(input) {
  const project = roomDocument(input);
  if (peerText.encode(JSON.stringify(project)).length > peerStoryLimit) throw new ShareRequestError(413,'Для сеанса проект должен занимать до 1,5 МБ.');
  return project;
}
function hostLineage(id) {
  const key = 'razvilka.host-id.' + id;
  const fresh = requestKey().slice(0,32);
  try {
    const saved = localStorage.getItem(key);
    if (/^[a-f0-9]{32}$/.test(saved)) return saved;
    localStorage.setItem(key,fresh);
  } catch {}
  return fresh;
}
function peerJournalKey(id) { return 'razvilka.host-pending.'+id; }
function peerBaseKey(id) { return 'razvilka.guest-base.'+id; }
function clearPeerFragment() {
  if (!location.hash.startsWith('#peer=')) return;
  try { const page=new URL(location.href); page.hash=''; history.replaceState(null,'',page.href); } catch {}
}
// A guest may receive an acknowledgement while the host still has a scene
// form open. Keep the acknowledged revision until the host has integrated it.
function restorePeerJournals(onlyId) {
  for (const local of [...studio.projects]) {
    if (onlyId && onlyId!==local.id) continue;
    try {
      const journal = JSON.parse(localStorage.getItem(peerJournalKey(local.id)));
      if (!journal) continue;
      const remote = peerDocument(journal.project);
      const merged = mergeRoomProjects(peerDocument(journal.base),roomDocument(local),remote);
      if (merged.conflicts.length) {
        studio.projects.push({...remote,id:uid(),title:remote.title+' · версия сеанса'});
      } else {
        Object.assign(local,merged.project,{id:local.id});
      }
      persist(false,local.id);
      if (storageOK) localStorage.removeItem(peerJournalKey(local.id));
    } catch {}
  }
}
function rememberPeerRevision(id,link) {
  const session = peerSessions.get(id);
  if (!session || !storageOK) return;
  try {
    if (!link.owner) localStorage.setItem(peerBaseKey(id),JSON.stringify(link.base));
    else if (session.revision === link.revision) localStorage.removeItem(peerJournalKey(id));
  } catch {}
}
function peerRoster(session) {
  return [{client:roomClient,name:getNickname()}, ...Array.from(session.members.values(), member=>({client:member.id,name:member.name}))];
}
function peerRefreshStatus(session) {
  if (session.closed) return;
  queueRoom(session.id);
  for (const member of session.members.values()) {
    try { member.wire.send({kind:'changed'}); } catch { member.wire.close(); }
  }
}
function hostPeerRequest(session, member, action, body) {
  if (session.closed) throw new ShareRequestError(410,'Ведущий завершил сеанс.');
  const state = full => ({revision:session.revision,owner:!member,peers:peerRoster(session),...(full?{project:session.document}:{})});
  switch (action) {
    case 'read': return state(body.since !== session.revision);
    case 'presence': {
      if (typeof body.name !== 'string') throw new ShareRequestError(400,'Укажи имя.');
      const name = body.name.trim().slice(0,60) || 'Соавтор';
      if (member && member.name !== name) { member.name = name; peerRefreshStatus(session); }
      if (!member && session.hostName !== name) { session.hostName = name; peerRefreshStatus(session); }
      return {ok:true};
    }
    case 'write': {
      if (body.revision !== session.revision) throw new ShareRequestError(409,'Есть новые правки.',state(true));
      const next = peerDocument(body.project);
      if (!sameVersion(next,session.document)) {
        if (member) {
          try { localStorage.setItem(peerJournalKey(session.id),JSON.stringify({base:session.link.base,project:next})); }
          catch { throw new ShareRequestError(507,'На устройстве ведущего нет места для сохранения. Твои правки остались в этом браузере.'); }
        }
        session.document = next; session.revision++;
        peerRefreshStatus(session);
      }
      return {revision:session.revision};
    }
    default: throw new ShareRequestError(400,'Неизвестная команда сеанса.');
  }
}
function directRequest(link,action,body) {
  const session = peerSessions.get(link.localId);
  if (!session || session.closed) throw new ShareRequestError(410,'Сеанс завершён.');
  if (link.owner) return hostPeerRequest(session,null,action,body);
  const seq = ++session.seq;
  return new Promise((resolve,reject) => {
    const timer = setTimeout(()=>{
      if (session.requests.delete(seq)) reject(new Error('Ведущий пока не ответил.'));
    },12000);
    session.requests.set(seq,{resolve,reject,timer});
    try { session.wire.send({kind:'request',seq,action,body}); }
    catch(error) { clearTimeout(timer); session.requests.delete(seq); reject(error); }
  });
}
function refreshPeerDialog() {
  updateSharingUI();
  if (dialog.open && byId('peer-panel')) showPeerPanel();
}
function newHostSession(localCopy) {
  let local = project();
  const doc = peerDocument(local);
  if (localCopy) {
    local = {...structuredClone(doc),id:uid(),title:local.title+' · локальная копия'};
    studio.projects.push(local); activateProject(local.id);
  }
  const base = roomDocument(local), id = local.id;
  const link = {direct:true, localId:id, owner:true, room:uid(), revision:1, base};
  const session = {id,link,lineage:hostLineage(id),revision:1,document:base,members:new Map(),pending:null,notice:'',closed:false};
  peerSessions.set(id,session);
  return session;
}
function cancelPeerPair(pair) {
  if (!pair) return;
  pair.cancelled = true;
  clearTimeout(pair.timer);
  pair.wire?.close();
}
const peerNetworkHelp = 'Прямое соединение не установлено. Проверьте, что вкладка ведущего открыта. Если сеть блокирует связь, попробуйте другую сеть или общий VPN.';
function armPeerTimeout(pair) {
  clearTimeout(pair.timer);
  pair.timer = setTimeout(()=>pair.wire.close(peerNetworkHelp),32000);
}
function makeHostWire(session,pair) {
  const wire = openPeerWire(true,{
    open() {
      clearTimeout(pair.timer);
      session.pending = null;
      pair.name = 'Соавтор';
      session.members.set(pair.id,pair);
      session.notice = '';
      try { wire.send({kind:'welcome',lineage:session.lineage,project:session.document,revision:session.revision}); }
      catch { wire.close('Не удалось передать проект.'); return; }
      peerRefreshStatus(session); refreshPeerDialog();
    },
    message(message) {
      if (!session.members.has(pair.id) || message?.kind!=='request' || !Number.isSafeInteger(message.seq)) return;
      let output;
      try { output={kind:'reply',seq:message.seq,result:hostPeerRequest(session,pair,message.action,message.body||{})}; }
      catch(error) { output={kind:'reply',seq:message.seq,error:error.message,status:error.status||422,body:error.body}; }
      wire.send(output);
    },
    close(reason) {
      clearTimeout(pair.timer);
      if (session.pending===pair) session.pending=null;
      session.members.delete(pair.id);
      if (pair.cancelled || session.closed) return;
      session.notice = reason || 'Соавтор отключился. Можно отправить новое приглашение.';
      peerRefreshStatus(session); refreshPeerDialog();
    }
  });
  return wire;
}
async function hostPeer(localCopy=false) {
  let session = peerSessions.get(studio.active), pair;
  try {
    if (typeof RTCPeerConnection !== 'function') throw new Error('В этом браузере нет прямого соединения. Открой редактор в Chrome, Edge, Firefox или Safari.');
    if (roomLink()?.direct && !session?.link.owner) return;
    if (!session || session.closed) session=newHostSession(localCopy);
    if (session.pending) return showPeerPanel();
    pair={id:requestKey().slice(0,24),offer:'',replySet:false};
    session.pending=pair; session.notice='';
    showPeerPanel();
    pair.wire=makeHostWire(session,pair);
    const offer=await pair.wire.pc.createOffer();
    const code=await gatherPeerSignal(pair.wire.pc,offer,pair.id);
    if (session.pending!==pair || session.closed) return;
    pair.offer=code;
    refreshPeerDialog();
  } catch(error) {
    if (session && !session.closed && (!pair || session.pending===pair)) {
      if (pair) { cancelPeerPair(pair); session.pending=null; }
      session.notice=error.message; refreshPeerDialog();
    } else if (!pair) toast(error.message);
  }
}
async function applyPeerAnswer(value) {
  const session=peerSessions.get(studio.active), pair=session?.pending;
  if (!pair?.offer || pair.applying || pair.replySet) return;
  pair.applying=true;
  try {
    const answer=await unpackPeerSignal(value,'answer');
    if (answer.id!==pair.id) throw new Error('Этот ответ относится к другому приглашению.');
    if (session.pending!==pair) return;
    await pair.wire.pc.setRemoteDescription(answer.description);
    if (session.pending!==pair) return;
    pair.replySet=true; armPeerTimeout(pair); refreshPeerDialog();
  } catch(error) { if (session.pending===pair) peerFormError(error.message); }
  finally { pair.applying=false; }
}
function attachGuest(pair,message) {
  if (!/^[a-f0-9]{32}$/.test(message.lineage) || !Number.isSafeInteger(message.revision) || message.revision<1) throw new Error('Повреждённое приглашение.');
  const document=peerDocument(message.project), id='peer-'+message.lineage;
  const previous=peerSessions.get(id);
  if (previous && !previous.closed) throw new Error('Этот проект уже подключён в этой вкладке.');
  if (previous) { clearTimeout(roomRuntime.get(id)?.timer); roomRuntime.delete(id); }
  let local=studio.projects.find(p=>p.id===id);
  let base=document;
  if (local) {
    try { base=peerDocument(JSON.parse(localStorage.getItem(peerBaseKey(id)))); }
    catch {
      if (!sameVersion(roomDocument(local),document)) {
        studio.projects.push({...structuredClone(local),id:uid(),title:local.title+' · до подключения'});
        Object.assign(local,structuredClone(document),{id});
      }
    }
  } else {
    local={...structuredClone(document),id}; studio.projects.push(local);
  }
  const link={direct:true,owner:false,localId:id,client:pair.id,room:pair.id,revision:0,base};
  const session={id,link,wire:pair.wire,requests:new Map(),seq:0,closed:false};
  peerSessions.set(id,session); pair.session=session; peerJoining=null;
  clearTimeout(pair.timer); clearPeerFragment();
  activateProject(id);
  integrateRoom(id,link,{revision:message.revision,project:document,owner:false});
  updateSharingUI(); queueRoom(id); toast('Вы на связи. Правки идут напрямую.');
}
function markGuestOffline(session,reason) {
  session.closed=true;
  for (const pending of session.requests.values()) { clearTimeout(pending.timer); pending.reject(new Error('Сеанс завершён.')); }
  session.requests.clear();
  const r=runtimeFor(session.id);
  clearTimeout(r.timer); r.stopped=true; r.peers=[];
  r.notice=reason || 'Ведущий отключился. На устройстве осталась твоя копия.';
  if (studio.active===session.id) { refreshPeerDialog(); toast(r.notice); }
}
function guestMessage(pair,message) {
  if (!pair.session) {
    if (message?.kind!=='welcome' || peerJoining!==pair) throw new Error();
    attachGuest(pair,message); return;
  }
  const session=pair.session;
  if (message?.kind==='changed') { queueRoom(session.id,80); return; }
  if (message?.kind==='ended') { session.endReason='Ведущий завершил сеанс. Твоя копия сохранена в браузере.'; pair.wire.close(); return; }
  if (message?.kind!=='reply') return;
  const pending=session.requests.get(message.seq);
  if (!pending) return;
  session.requests.delete(message.seq); clearTimeout(pending.timer);
  if (message.error) pending.reject(new ShareRequestError(message.status,String(message.error),message.body));
  else pending.resolve(message.result);
}
async function joinPeer(value) {
  if (peerJoining) return showPeerPanel();
  let pair;
  try {
    if (typeof RTCPeerConnection!=='function') throw new Error('Открой приглашение в браузере с поддержкой WebRTC.');
    const offer=await unpackPeerSignal(value,'offer');
    if (peerJoining || !dialog.open || !byId('peer-join-form')) return;
    if ([...peerSessions.values()].some(s=>s.pending?.id===offer.id)) throw new Error('Это твоё приглашение. Открой его на устройстве соавтора.');
    pair={id:offer.id,answer:''};
    peerJoining=pair; showPeerPanel();
    pair.wire=openPeerWire(false,{
      open() { armPeerTimeout(pair); },
      message:message=>guestMessage(pair,message),
      close(reason) {
        clearTimeout(pair.timer);
        if (pair.session) { if (!pair.session.closed) markGuestOffline(pair.session,pair.session.endReason||reason); return; }
        if (peerJoining!==pair || pair.cancelled) return;
        pair.error=reason || peerNetworkHelp; refreshPeerDialog();
      }
    });
    await pair.wire.pc.setRemoteDescription(offer.description);
    const answer=await pair.wire.pc.createAnswer();
    const code=await gatherPeerSignal(pair.wire.pc,answer,pair.id);
    if (peerJoining!==pair || pair.error) return;
    pair.answer=code; refreshPeerDialog();
  } catch(error) {
    if (pair && peerJoining===pair) { cancelPeerPair(pair); pair.error=error.message; refreshPeerDialog(); }
    else if (!pair) peerFormError(error.message);
  }
}
function stopPeer(id) {
  const session=peerSessions.get(id);
  if (!session) return;
  session.closed=true;
  if (session.link.owner) {
    cancelPeerPair(session.pending);
    for (const member of [...session.members.values()]) {
      try { member.wire.send({kind:'ended'}); } catch {}
      member.wire.close();
    }
    // Apply acknowledged guest edits before dropping the room reference.
    const local=studio.projects.find(p=>p.id===id);
    if (local && session.link.revision<session.revision) restorePeerJournals(id);
  } else {
    for (const pending of session.requests.values()) { clearTimeout(pending.timer); pending.reject(new Error('Сеанс завершён.')); }
    session.requests.clear(); session.wire.close();
  }
  clearTimeout(roomRuntime.get(id)?.timer); roomRuntime.delete(id); peerSessions.delete(id);
  persist(false,id); closeModal(); renderAll(); toast('Сеанс закрыт. Проект остался в этом браузере.');
}

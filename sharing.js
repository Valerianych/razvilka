const onlineEditor = 'https://razvilka-story-studio.valerka-rar.chatgpt.site/';
const roomClient = uid();
const roomRuntime = new Map();
const roomHttp = ['http:','https:'].includes(location.protocol);
const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
let shareGeneration=0, invitationBusy=false, shareSetup=null;
function roomLink(id=studio.active) {
  const peer=peerSessions.get(id);
  if(peer)return peer.link;
  return studio.rooms && Object.hasOwn(studio.rooms,id) ? studio.rooms[id] : null;
}
function runtimeFor(id) {
  if(!roomRuntime.has(id))roomRuntime.set(id,{timer:0,busy:false,again:false,peers:[],pulse:0,backoff:0,retryAt:0,notice:'',phase:'ready',waiting:null,conflict:null,stopped:false});
  return roomRuntime.get(id);
}
function getNickname() {
  try {return localStorage.getItem('razvilka.author') || 'Соавтор '+roomClient.slice(0,4);}
  catch {return 'Соавтор '+roomClient.slice(0,4);}
}
function requestKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');
}
function editLink(link) {return location.origin+location.pathname+'#room='+link.room+'.'+link.key;}
function roomPath(link) {return '/api/rooms/'+encodeURIComponent(link.room);}
class ShareRequestError extends Error {
  constructor(status,message,body) {super(message);this.status=status;this.body=body;}
}
async function shareFetch(path,link=null,method='GET',body) {
  const headers={'Accept':'application/json'};
  if(link)headers['X-Razvilka-Key']=link.key;
  if(body)headers['Content-Type']='application/json';
  const response=await fetch(path,{method,headers,cache:'no-store',credentials:'same-origin',referrerPolicy:'no-referrer',signal:AbortSignal.timeout?.(15000),...(body?{body:JSON.stringify(body)}:{})});
  if(!(response.headers.get('content-type')||'').includes('application/json'))throw new ShareRequestError(response.status,'Этот адрес открывает локальную версию редактора.');
  const result=await response.json();
  if(!response.ok)throw new ShareRequestError(response.status,result.error||'Общая версия изменилась.',result);
  return result;
}
function roomIsEditing(id) {
  if(studio.active!==id)return false;
  return !!dragging||!!connectorDrag||!!pendingInsert&&!menu.hidden ||
    (dialog.open&&!dialog.classList.contains('sharing-modal')) ||
    !!document.activeElement?.matches('[data-edit],.inline-title');
}
function roomStatus(link,r) {
  if(link.direct&&r.stopped)return 'Сеанс завершён';
  if(r.conflict)return 'Обсудить правки';
  if(r.stopped)return 'Доступ закрыт';
  if(r.phase==='local')return 'Правки на устройстве';
  if(r.phase==='waiting')return 'Есть обновление';
  if(r.phase==='pending')return 'Сохраняем вместе…';
  if(link.direct)return link.owner?(r.peers.length>1?'Ведущий · '+r.peers.length:'Ты ведущий'):'На связи';
  return r.peers.length?'В проекте · '+r.peers.length:'Общий проект';
}
function updateSharingUI() {
  const button=byId('share-button'), link=roomLink();
  if(!button)return;
  const r=link?runtimeFor(studio.active):null, label=link?roomStatus(link,r):'Пригласить';
  const caption=button.querySelector('.share-label');
  if(caption.textContent!==label)caption.textContent=label;
  button.classList.toggle('shared',!!link);
  button.classList.toggle('attention',!!(r&&(r.conflict||r.stopped||r.phase==='local')));
  button.setAttribute('aria-label',link?'Совместная работа · '+label:'Пригласить соавтора');
  const panel=byId('sharing-panel')||byId('peer-panel');
  if(!link||!panel||panel.dataset.id!==studio.active)return;
  const status=panel.querySelector('.room-status');
  if(status)status.textContent=r.notice||(r.phase==='pending'?'Отправляем изменения…':link.direct&&link.owner&&r.peers.length<2?'Ожидаем соавтора':'Изменения синхронизированы');
  const issue=panel.querySelector('[data-action="room-resolve"]');
  if(issue)issue.hidden=!r.conflict;
  const list=panel.querySelector('.room-peers');
  if(list){
    const peers=r.peers.filter(p=>p.client!==(link.client||roomClient));
    list.innerHTML=[{name:getNickname()+' (ты)'},...peers].map(p=>'<li>'+icon('user',14)+esc(p.name)+'</li>').join('');
  }
}
function queueRoom(id,delay=0) {
  const link=roomLink(id);
  if(!link||!roomHttp&&!link.direct)return;
  const r=runtimeFor(id);
  if(r.stopped||r.conflict)return;
  clearTimeout(r.timer);
  r.timer=setTimeout(()=>syncRoom(id),delay);
}
// A tab can be reloaded while another tab has saved its own local replica.
// Retain the unacknowledged edits with their original base for reconciliation.
function saveRoomDraft(id) {
  const link=roomLink(id), p=studio.projects.find(item=>item.id===id);
  if(link?.direct)return;
  try{
    const key='razvilka.pending.'+id;
    const draft=link&&p?roomDocument(p):null;
    if(!draft||sameVersion(draft,link.base))sessionStorage.removeItem(key);
    else sessionStorage.setItem(key,JSON.stringify({room:link.room,revision:link.revision,base:link.base,project:draft}));
  }catch{}
}
function restoreRoomDrafts() {
  for(let i=0;i<studio.projects.length;i++){
    const p=studio.projects[i],link=roomLink(p.id);
    if(!link)continue;
    try{
      const saved=JSON.parse(sessionStorage.getItem('razvilka.pending.'+p.id));
      if(!saved||saved.room!==link.room)continue;
      const draft=roomDocument(saved.project), base=roomDocument(saved.base);
      const merged=mergeRoomProjects(base,draft,roomDocument(p));
      studio.projects[i]={...(merged.conflicts.length?draft:merged.project),id:p.id};
      if(merged.conflicts.length||saved.revision>link.revision){link.base=base;link.revision=saved.revision;}
    }catch{}
  }
}
function roomEdited() {
  const id=studio.active, link=roomLink(id);
  if(!link||!roomHttp&&!link.direct)return;
  saveRoomDraft(id);
  const r=runtimeFor(id);
  if(!r.stopped&&!r.conflict){r.phase='pending';r.retryAt=0;queueRoom(id,800);}
  updateSharingUI();
}
function invalidateRemoteUndo(id) {
  if(studio.active!==id)return;
  past=[];future=[];fieldSnapshot=null;
}
function saveRevision(id,link,state,document) {
  link.base=document;link.revision=state.revision;
  if(typeof state.owner==='boolean')link.owner=state.owner;
  saveRoomDraft(id);persist(false,id);
  if(link.direct)rememberPeerRevision(id,link);
}
function integrateRoom(id,link,state,decisions={}) {
  const r=runtimeFor(id);
  const pos=studio.projects.findIndex(p=>p.id===id);
  if(pos<0||state.revision<=link.revision)return;
  const theirs=roomDocument(state.project), mine=roomDocument(studio.projects[pos]);
  if(roomIsEditing(id)&&!sameVersion(theirs,mine)){
    r.waiting=state;r.phase='waiting';r.notice='Получены правки соавтора. Они появятся, когда ты закончишь редактирование.';
    return;
  }
  r.waiting=null;
  const merged=mergeRoomProjects(link.base,mine,theirs,decisions);
  if(merged.conflicts.length){
    r.conflict={state,items:merged.conflicts};r.phase='local';r.notice='Одно место изменилось у обоих авторов. Выбери версию для общей истории.';
    if(studio.active===id)toast('Есть два варианта правки. Открой «Обсудить правки».');
    return;
  }
  r.conflict=null;
  const changed=!sameVersion(mine,merged.project);
  if(changed){
    studio.projects[pos]={...merged.project,id};
    invalidateRemoteUndo(id);
  }
  saveRevision(id,link,state,theirs);
  r.phase=sameVersion(merged.project,theirs)?'ready':'pending';r.notice='';
  if(changed&&studio.active===id)renderAll();
  if(r.phase==='pending')r.again=true;
}
function roomRequest(link,action,body) {
  if(link.direct)return directRequest(link,action,body);
  const path=roomPath(link);
  if(action==='write')return shareFetch(path,link,'PUT',body);
  if(action==='presence')return shareFetch(path+'/presence',link,'POST',body);
  return shareFetch(path+'?since='+body.since,link);
}
async function syncRoom(id) {
  const r=runtimeFor(id), link=roomLink(id);
  if(!link||r.stopped||r.conflict||!roomHttp&&!link.direct)return;
  if(r.busy){r.again=true;return;}
  if(r.retryAt>Date.now()){queueRoom(id,r.retryAt-Date.now());return;}
  const alive=()=>roomLink(id)===link&&roomRuntime.get(id)===r&&!r.stopped;
  r.busy=true;r.again=false;
  try {
    if(r.waiting){
      if(roomIsEditing(id))return;
      integrateRoom(id,link,r.waiting);
      if(r.conflict||r.waiting)return;
    }
    const p=studio.projects.find(item=>item.id===id);
    if(!p)return;
    const sent=roomDocument(p), dirty=!sameVersion(sent,link.base);
    if(dirty){
      r.phase='pending';updateSharingUI();
      let state;
      try{state=await roomRequest(link,'write',{revision:link.revision,project:sent});}
      catch(e){
        if(e.status!==409||!e.body?.project)throw e;
        if(alive())integrateRoom(id,link,e.body);
        return;
      }
      if(!alive())return;
      saveRevision(id,link,state,sent);
      const current=studio.projects.find(item=>item.id===id);
      if(current&&!sameVersion(sent,roomDocument(current)))r.again=true;
    }
    if(!alive())return;
    const name=getNickname();
    if(studio.active===id&&(r.renamePending||!document.hidden&&(r.pulseName!==name||!link.direct&&Date.now()-r.pulse>30000))){
      await roomRequest(link,'presence',{client:roomClient,name});
      if(!alive())return;
      r.pulse=Date.now();r.pulseName=name;r.renamePending=name!==getNickname();
    }
    const latest=await roomRequest(link,'read',{since:link.revision});
    if(!alive())return;
    r.peers=latest.peers||[];link.owner=latest.owner;r.notice='';r.phase=r.again?'pending':'ready';
    if(latest.project)integrateRoom(id,link,latest);
    r.backoff=0;r.retryAt=0;
  } catch(e) {
    if(!alive())return;
    if(e.status===404){r.stopped=true;r.notice='Доступ по ссылке закрыт. В этом браузере осталась твоя копия.';}
    else{
      r.phase='local';r.backoff=Math.min(60,(r.backoff||2)*2);r.retryAt=Date.now()+r.backoff*1000;
      r.notice=link.direct||[413,422].includes(e.status)?e.message:'Связь с хранилищем прервалась. Продолжай писать, повторим синхронизацию автоматически.';
    }
  } finally {
    r.busy=false;
    if(studio.active===id)updateSharingUI();
    if(alive()&&link.direct&&r.waiting&&!r.conflict)queueRoom(id,1200);
    else if(alive()&&r.again&&!r.waiting&&!r.conflict)queueRoom(id,200);
    else if(alive()&&r.retryAt>Date.now()&&studio.active===id&&!document.hidden)queueRoom(id,r.retryAt-Date.now());
  }
}
function openSharing() {
  ++shareGeneration;
  if(peerJoining||peerSessions.has(studio.active))return showPeerPanel();
  if(roomLink()){showRoomPanel();queueRoom(studio.active);return;}
  showPeerChoices();
}
async function openCloudSharing() {
  const id=studio.active, link=roomLink(id), generation=++shareGeneration;
  if(link){showRoomPanel();queueRoom(id);return;}
  if(!roomHttp){showOfflineSharing();return;}
  modal('Совместная работа','<div class="modal-body" id="share-loading">Подключаем хранилище…</div>','sharing-modal');
  try{
    const info=await shareFetch('/api/sharing');
    if(studio.active!==id||generation!==shareGeneration||!byId('share-loading')||!dialog.open)return;
    if(!info.sharing){showOfflineSharing();return;}
    const action=info.canCreate?'<button class="btn primary" data-action="room-create">'+icon('link',15)+'Создать ссылку</button>':'<a class="btn primary" href="/signin-with-chatgpt?return_to=%2F%3Fsharing%3D1" target="_top">Войти через ChatGPT</a>';
    modal('Пригласить соавтора','<div id="sharing-setup" class="modal-body"><p class="room-project">'+icon('book',16)+esc(project().title)+'</p><p>Создай общую копию этого проекта. Все, у кого есть ссылка, смогут менять сцены, диалоги и лор. Ваши правки будут видны друг другу.</p>'+(!info.canCreate?'<p class="entry-help">Для создания ссылки войди через ChatGPT. Соавтор сможет присоединиться по приглашению.</p>':'')+'<p class="room-status" role="status"></p></div><div class="form-footer"><button class="btn subtle" data-action="close">Закрыть</button>'+action+'</div>','sharing-modal');
  }catch(e){
    if(studio.active!==id||generation!==shareGeneration||!byId('share-loading')||!dialog.open)return;
    if(e instanceof ShareRequestError&&[200,404,405].includes(e.status)){showOfflineSharing();return;}
    modal('Совместная работа','<div class="modal-body"><p>Сейчас не удалось связаться с хранилищем. Проект сохранён в этом браузере.</p></div><div class="form-footer"><button class="btn primary" data-action="room-cloud">Повторить</button></div>','sharing-modal');
  }
}
function showOfflineSharing() {
  modal('Общая копия в облаке','<div class="modal-body"><p>Для облачной копии открой проект через меню «Файл» в онлайн-редакторе.</p></div><div class="form-footer"><button class="btn subtle" data-action="export">Скачать проект</button><a class="btn primary" href="'+onlineEditor+'" target="_blank" rel="noopener noreferrer">Открыть редактор</a></div>','sharing-modal');
}
async function createSharedRoom(button) {
  const id=studio.active;
  if(roomLink(id)||button.disabled)return;
  button.disabled=true;
  const message=byId('sharing-setup')?.querySelector('.room-status');
  if(message)message.textContent='Создаём общее пространство…';
  const initial=roomDocument(project());
  if(!shareSetup||shareSetup.id!==id)shareSetup={id,room:crypto.randomUUID(),key:requestKey(),initial};
  const draft=shareSetup;
  try{
    const state=await shareFetch('/api/rooms',draft,'POST',{room:draft.room,project:draft.initial});
    const link={room:draft.room,key:draft.key,owner:state.owner,revision:state.revision,base:roomDocument(state.project)};
    studio.rooms[id]=link;shareSetup=null;saveRoomDraft(id);persist(false,id);queueRoom(id);
    if(studio.active===id){showRoomPanel();toast('Приглашение готово');}
  } catch(e) {
    if(message)message.textContent=e.message||'Не удалось создать приглашение.';
    button.disabled=false;
  }
}
function showRoomPanel() {
  const id=studio.active, link=roomLink(id);
  if(!link)return;
  const r=runtimeFor(id);
  const controls=r.stopped?'': '<label class="field"><span>Ссылка для редактирования</span><input class="invite-url" readonly value="'+esc(editLink(link))+'"></label><button class="btn primary" data-action="room-copy">'+icon('link',15)+'Скопировать ссылку</button>';
  const disconnect=link.owner&&!r.stopped?'Закрыть общий доступ':'Оставить локальную копию';
  const peerOptions='<details class="peer-cloud"><summary>Сеанс на своём устройстве</summary><div class="peer-choices">'+
    peerChoice('peer-host-copy','user','Стать ведущим с копией проекта','Создай отдельную локальную копию этой истории для прямого соединения.')+
    peerChoice('peer-join','link','Подключиться к ведущему','Открой приглашение в другой проект.')+'</div></details>';
  modal('Совместная работа','<div id="sharing-panel" class="modal-body" data-id="'+idAttr(id)+'"><p class="room-project">'+icon('book',16)+esc(project().title)+'</p>'+controls+'<p class="room-status" role="status"></p><button class="btn subtle" data-action="room-resolve" hidden>Разобрать правки</button><label class="field room-name"><span>Твоё имя для соавторов</span><input id="room-name" maxlength="60" value="'+esc(getNickname())+'"></label><h3>Сейчас в проекте</h3><ul class="room-peers"></ul>'+peerOptions+'</div><div class="form-footer"><button class="text-action" data-action="room-leave">'+disconnect+'</button><span class="footer-spacer"></span><button class="btn subtle" data-action="close">Готово</button></div>','sharing-modal starts-modal');
  updateSharingUI();
}
async function copyInvitation() {
  const field=dialog.querySelector('.invite-url');
  if(!field)return;
  try {await navigator.clipboard.writeText(field.value);toast(field.dataset.kind==='code'?'Код скопирован':'Приглашение скопировано');}
  catch {field.focus();field.select();toast('Текст выделен для копирования');}
}
function saveNickname(input) {
  const name=input.value.trim().slice(0,60)||getNickname();
  input.value=name;
  try{localStorage.setItem('razvilka.author',name);}catch{}
  runtimeFor(studio.active).renamePending=true;queueRoom(studio.active);updateSharingUI();
}
function detachRoom(id) {
  clearTimeout(roomRuntime.get(id)?.timer);roomRuntime.delete(id);delete studio.rooms[id];
  saveRoomDraft(id);persist(false,id);closeModal();updateSharingUI();toast('Локальная копия сохранена');
}
function leaveRoom() {
  const id=studio.active, link=roomLink(id), r=runtimeFor(id);
  if(!link)return;
  if(!link.owner||r.stopped){detachRoom(id);return;}
  confirmChange('Закрыть общий доступ?','Ссылка перестанет работать для всех. Общая копия будет удалена из хранилища. На устройствах останутся сохранённые версии.',async()=>{
    try{await shareFetch(roomPath(link),link,'DELETE');detachRoom(id);}
    catch(e){toast(e.message||'Не удалось закрыть доступ');}
  },'Закрыть доступ');
}
function resolveRoomDialog() {
  const id=studio.active,r=runtimeFor(id), current=r.conflict;
  if(!current)return;
  const mine=roomDocument(project()),remote=current.state.project;
  const rows=current.items.map((item,i)=>'<fieldset class="room-conflict"><legend>'+esc(conflictLabel(item.path,mine,remote))+'</legend>'+[['mine','Моя версия',item.mine],['theirs','Общая версия',item.theirs]].map(([key,title,value])=>'<label><input type="radio" name="pick'+i+'" value="'+key+'" required><span><b>'+title+'</b><span>'+esc(conflictText(value))+'</span></span></label>').join('')+'</fieldset>').join('');
  modal('Совместить правки','<form id="room-conflicts"><div class="modal-body"><p>Выбери вариант для каждого расхождения. Остальные изменения объединятся автоматически.</p>'+rows+'</div>'+formFooter('Применить')+'</form>','sharing-modal starts-modal');
  modalContext={localId:id,conflict:current};
}
function acceptRoomChoices(form,ctx) {
  const r=runtimeFor(ctx.localId);
  if(ctx.conflict!==r.conflict||!roomLink(ctx.localId))return;
  const picks=Object.create(null), data=new FormData(form);
  ctx.conflict.items.forEach((v,i)=>{picks[v.key]=data.get('pick'+i);});
  closeModal();
  integrateRoom(ctx.localId,roomLink(ctx.localId),ctx.conflict.state,picks);
  updateSharingUI();queueRoom(ctx.localId);
}
async function joinInvitation() {
  const match=/^#room=([a-f0-9-]+)\.([a-f0-9]{64})$/.exec(location.hash);
  if(!match||!idPattern.test(match[1])||invitationBusy||!roomHttp)return;
  invitationBusy=true;
  const address={room:match[1],key:match[2]}, existing=Object.entries(studio.rooms).find(([,v])=>v.room===address.room&&v.key===address.key);
  try{
    if(existing){activateProject(existing[0]);queueRoom(existing[0]);}
    else{
      const data=await shareFetch(roomPath(address),address);
      const base=roomDocument(data.project), p={...structuredClone(base),id:uid()};
      studio.projects.push(p);studio.rooms[p.id]={...address,owner:data.owner,revision:data.revision,base};
      activateProject(p.id);queueRoom(p.id);toast('Ты в общем проекте');
    }
    if(storageOK)history.replaceState(null,'',location.pathname+location.search);
  } catch(e){
    modal('Приглашение в проект','<div class="modal-body"><p>'+esc(e.status===404?e.message:'Не удалось открыть общий проект. Проверь подключение и попробуй снова.')+'</p></div><div class="form-footer"><button class="btn subtle" data-action="close">Закрыть</button><button class="btn primary" data-action="room-join">Повторить</button></div>','sharing-modal');
  } finally {invitationBusy=false;updateSharingUI();}
}
function initializeSharing() {
  const handleInvitation=()=>{
    if(location.hash.startsWith('#peer='))showPeerJoin(location.hash.slice(6));
    else if(roomHttp&&location.hash.startsWith('#room='))joinInvitation();
  };
  window.addEventListener('hashchange',handleInvitation);
  const resume=()=>{
    for(const p of studio.projects){
      const link=roomLink(p.id);
      if(!link||p.id!==studio.active&&sameVersion(roomDocument(p),link.base))continue;
      runtimeFor(p.id).retryAt=0;queueRoom(p.id);
    }
  };
  window.addEventListener('online',resume);
  function flush() {
    const link=roomLink(), r=roomRuntime.get(studio.active);
    if(!link||!link.direct&&!roomHttp||r?.conflict||r?.waiting||r?.stopped)return;
    if(link.direct){syncRoom(studio.active);return;}
    const current=roomDocument(project());if(sameVersion(current,link.base))return;
    const body=JSON.stringify({revision:link.revision,project:current});
    if(new Blob([body]).size>60000){queueRoom(studio.active);return;}
    // The revision check makes a duplicate final write harmless.
    fetch(roomPath(link),{method:'PUT',body,keepalive:true,credentials:'same-origin',referrerPolicy:'no-referrer',
      headers:{'Content-Type':'application/json','X-Razvilka-Key':link.key}}).catch(()=>{});
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden)flush();else resume();});
  window.addEventListener('pagehide',flush);
  document.addEventListener('focusout',()=>{if(roomRuntime.get(studio.active)?.waiting)queueRoom(studio.active,100);});
  if(roomHttp)setInterval(()=>{if(!document.hidden&&roomLink()&&!roomLink().direct)queueRoom(studio.active);},4000);
  if(location.hash.startsWith('#room=')||location.hash.startsWith('#peer='))handleInvitation();
  else if(roomHttp&&new URLSearchParams(location.search).get('sharing')==='1'){
    const url=new URL(location.href);url.searchParams.delete('sharing');history.replaceState(null,'',url.pathname+url.search+url.hash);openCloudSharing();
  } else resume();
}

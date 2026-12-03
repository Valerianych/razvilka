function peerChoice(action,glyph,title,text) {
  return '<button type="button" class="peer-choice" data-action="'+action+'">'+icon(glyph,20)+'<span><strong>'+title+'</strong><small>'+text+'</small></span></button>';
}
function showPeerChoices() {
  const choices=peerChoice('peer-host','user','Стать ведущим','Открой проект на своём устройстве и пригласи соавторов на время сеанса.')+
    peerChoice('peer-join','link','Подключиться к ведущему','Вставь приглашение, которое тебе прислали.');
  const cloud=roomHttp?'<div class="peer-cloud">'+peerChoice('room-cloud','book','Общая копия в облаке','Для работы в разное время. Проект хранится в Sites.')+'</div>':'';
  modal('Совместная работа','<div class="modal-body"><p class="room-project">'+icon('book',16)+esc(project().title)+'</p><div class="peer-choices">'+choices+'</div>'+cloud+'</div>','sharing-modal');
}
function peerFormError(message) {
  const box=dialog.querySelector('.peer-error');
  if (box && dialog.open) box.textContent=message;
  else toast(message);
}
function peerInput(label,name,value='') {
  return '<label class="field peer-code"><span>'+label+'</span><textarea rows="2" name="'+name+'" required spellcheck="false" autocapitalize="off" autocomplete="off" maxlength="96000">'+esc(value)+'</textarea></label>';
}
function showPeerJoin(value='') {
  if (peerJoining) return showPeerPanel();
  modal('Подключиться к ведущему','<form id="peer-join-form"><div class="modal-body"><p>По приглашению браузер подготовит ответный код. Отправь его ведущему, чтобы открыть общую историю.</p>'+
    peerInput('Приглашение от ведущего','offer',value)+'<p class="peer-error" role="alert"></p></div>'+formFooter('Создать ответный код')+'</form>','sharing-modal');
}
function peerClipboard(label,value,button,kind) {
  return '<div class="peer-copy"><label class="field"><span>'+label+'</span><input readonly class="invite-url" data-kind="'+kind+'" value="'+esc(value)+'"></label><button class="btn primary" data-action="room-copy">'+icon('link',15)+button+'</button></div>';
}
function peerGuestSetup(pair) {
  let content;
  if (pair.error) content='<p class="peer-error" role="alert">'+esc(pair.error)+'</p><button class="btn primary" data-action="peer-retry-join">Ввести новое приглашение</button>';
  else if (!pair.answer) content='<p role="status">Браузер готовит ответный код…</p>';
  else content=peerClipboard('Ответный код для ведущего',pair.answer,'Скопировать ответ','code')+
    '<p>Отправь код ведущему и оставь эту вкладку открытой. Когда ведущий примет ответ, здесь откроется проект.</p>';
  modal('Подключение к ведущему','<div class="modal-body" id="peer-panel">'+content+'</div><div class="form-footer"><button class="text-action" data-action="peer-cancel-join">Отменить подключение</button></div>','sharing-modal');
}
function hostPairControls(pair) {
  if (!pair) return '<button class="btn primary" data-action="peer-host">'+icon('user',15)+'Пригласить соавтора</button>';
  if (!pair.offer) return '<p role="status">Браузер готовит приглашение…</p>';
  if (pair.replySet) return '<p role="status">Ответ принят. Соединяем устройства…</p>';
  const value=roomHttp?location.origin+location.pathname+'#peer='+pair.offer:pair.offer;
  return peerClipboard('Приглашение для одного соавтора',value,'Скопировать приглашение',roomHttp?'link':'code')+
    '<p>'+(roomHttp?'Отправь ссылку соавтору.':'Отправь код соавтору. У себя в редакторе он выберет «Подключиться к ведущему».')+' Когда придёт ответ, вставь его сюда.</p>'+
    '<form id="peer-answer-form">'+peerInput('Ответный код от соавтора','answer')+'<p class="peer-error" role="alert"></p><button type="submit" class="btn subtle">Принять ответ</button></form>';
}
function showPeerPanel() {
  if (peerJoining) return peerGuestSetup(peerJoining);
  const id=studio.active, session=peerSessions.get(id);
  if (!session) return showPeerChoices();
  const host=session.link.owner, ended=session.closed;
  const title=ended?'Сеанс завершён':host?'Ты ведущий':'Сеанс с ведущим';
  let content='<p class="room-project">'+icon('book',16)+esc(project().title)+'</p>';
  if (session.notice) content+='<p class="peer-notice" role="status">'+esc(session.notice)+'</p>';
  if (!ended && host) {
    content+='<p>Держи эту вкладку открытой, пока вы пишете вместе.</p>'+hostPairControls(session.pending);
    if (session.pending) content+='<button type="button" class="text-action peer-reset" data-action="peer-reset-invite">Отменить приглашение</button>';
  }
  content+='<p class="room-status" role="status"></p><button class="btn subtle" data-action="room-resolve" hidden>Разобрать правки</button>';
  if (!ended) content+='<label class="field room-name"><span>Твоё имя в сеансе</span><input id="room-name" maxlength="60" value="'+esc(getNickname())+'"></label><h3>Сейчас в сеансе</h3><ul class="room-peers"></ul>';
  if (ended) content+='<button class="btn primary" data-action="peer-join">Ввести новое приглашение</button>';
  const leaveLabel=ended?'Вернуться к своей копии':host?'Завершить сеанс':'Отключиться';
  modal(title,'<div class="modal-body" id="peer-panel" data-id="'+idAttr(id)+'">'+content+'</div><div class="form-footer"><button class="text-action" data-action="peer-stop">'+leaveLabel+'</button><span class="footer-spacer"></span><button class="btn subtle" data-action="close">Готово</button></div>','sharing-modal starts-modal');
  updateSharingUI();
}
function resetPeerInvite() {
  const session=peerSessions.get(studio.active);
  if (!session?.pending) return;
  cancelPeerPair(session.pending); session.pending=null; session.notice=''; showPeerPanel();
}
function cancelPeerJoin(retry) {
  const pair=peerJoining; peerJoining=null; cancelPeerPair(pair);
  clearPeerFragment();
  if (retry) showPeerJoin(); else closeModal();
}
function endPeerFromPanel() {
  const id=studio.active, session=peerSessions.get(id);
  if (!session) return;
  if (session.link.owner && session.members.size) {
    confirmChange('Завершить сеанс?','Соавторы отключатся. У каждого останется сохранённая копия истории.',()=>stopPeer(id),'Завершить сеанс');
  } else stopPeer(id);
}

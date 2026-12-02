// Chapter starts are ordinary story transitions. Their stable edge IDs keep
// conditions, undo, and exported projects in sync when a beginning is edited.
function chapterStarts(p,index) {
  const order=new Map(p.chapters.map((c,i)=>[c.id,i]));
  const chapters=new Map(p.chapters.map(c=>[c.id,{id:c.id,origins:new Map(),arrivals:new Map(),branches:new Map()}]));
  for(const edge of p.edges){
    const source=index.nodes.get(edge.from), dest=index.nodes.get(edge.to);
    if(order.get(source.chapter)>=order.get(dest.chapter))continue;
    const chapter=chapters.get(dest.chapter);
    if(!chapter.origins.has(source.id))chapter.origins.set(source.id,{source,edges:[],targets:new Map()});
    const origin=chapter.origins.get(source.id);
    origin.edges.push(edge);origin.targets.set(dest.id,dest);
    if(!chapter.arrivals.has(dest.id))chapter.arrivals.set(dest.id,new Set());
    chapter.arrivals.get(dest.id).add(source.id);
  }
  return {order,chapters,index};
}

function priorEndings(p,chapterId) {
  const ci=p.chapters.findIndex(c=>c.id===chapterId);
  const prior=new Set((ci<0?p.chapters:p.chapters.slice(0,ci)).map(c=>c.id));
  return p.nodes.filter(n=>n.type==='ending'&&prior.has(n.chapter));
}

function branchFrom(chapter,sourceId) {
  if(!chapter.branches.has(sourceId)){
    chapter.branches.set(sourceId,searchStoryRoutes(project(),overview.starts.index,sourceId,{intoChapter:chapter.id}));
  }
  return chapter.branches.get(sourceId);
}

function afterOrigin(n) {
  const kind={ending:'финала',choice:'выбора',dialogue:'диалога',scene:'сцены'}[n.type];
  return 'После '+kind+' «'+n.title+'»';
}

function chapterTypeName(n,outgoing) {
  if(n.type!=='ending')return NODE_TYPES[n.type].name;
  const p=project(), order=p.chapters.findIndex(c=>c.id===n.chapter);
  return outgoing.some(e=>p.chapters.findIndex(c=>c.id===nodeById(e.to).chapter)>order)?'Финал главы':'Финал';
}

function readerOrigin(path,chapterId) {
  const p=project(), order=p.chapters.findIndex(c=>c.id===chapterId);
  for(let i=path.length-2;i>=0;i--){
    const n=nodeById(path[i].node);
    if(n.chapter!==chapterId)return p.chapters.findIndex(c=>c.id===n.chapter)<order?n:null;
  }
  return null;
}

function chapterOriginColor(n) {
  return BAND_COLORS[(n.no-1)%BAND_COLORS.length];
}

function entryCaption({source,targets}) {
  const names=[...targets.values()].map(n=>n.title||'Без названия').join(' · ');
  return 'Глава '+(overview.starts.order.get(source.chapter)+1)+' · '+(targets.size>1?'Начала':'Начало')+' — '+names;
}

function refreshEntryNames(n) {
  const chapter=overview.starts?.chapters.get(n.chapter);
  if(!chapter?.arrivals.has(n.id))return;
  for(const chip of byId('chapter-starts').querySelectorAll('.origin-choice')){
    const origin=chapter.origins.get(chip.dataset.id);
    if(origin?.targets.has(n.id))chip.querySelector('small').textContent=entryCaption(origin);
  }
}

function renderChapterStrip() {
  const host=byId('chapter-starts'), starts=overview.starts;
  const chapter=ui.page==='map'&&starts?.chapters.get(ui.chapter);
  const visible=chapter&&(chapter.origins.size||priorEndings(project(),chapter.id).length);
  host.hidden=!visible;
  if(!visible){host.replaceChildren();return;}
  const active=overview.originByChapter.get(chapter.id);
  const chips=[...chapter.origins.values()].map(origin=>{
    const {source}=origin;
    return `<button class="origin-choice" data-action="focus-origin" data-chapter="${idAttr(chapter.id)}" data-id="${idAttr(source.id)}" aria-pressed="${source.id===active}" style="--origin-color:${chapterOriginColor(source)}"><span>${icon(NODE_TYPES[source.type].icon,14)}${esc(afterOrigin(source))}</span><small>${esc(entryCaption(origin))}</small></button>`;
  }).join('');
  const reset=chips?`<button class="all-origins" data-action="all-origins" aria-pressed="${!active}">Все ветки</button>`:'';
  host.innerHTML=`<div class="origin-heading">${icon('branch',16)}<strong>Начала главы</strong></div><div class="origin-scroll" role="group" aria-label="Ветки по исходам предыдущих глав">${reset}${chips}</div><button class="manage-origins" data-action="manage-origins" data-chapter="${idAttr(chapter.id)}">${icon(chips?'sliders':'plus',15)}${chips?'Настроить начала':'Продолжить финалы'}</button>`;
  if(overview.entryFocus?.limited||overview.entryFocus?.nodes.size===0){
    host.insertAdjacentHTML('beforeend',`<span class="origin-status" role="status">${overview.entryFocus.limited?'Проверена часть возможных путей':'Условия закрывают вход в эту главу'}</span>`);
  }
}

function focusChapterOrigin(chapterId,sourceId) {
  const chapter=overview.starts?.chapters.get(chapterId), origin=chapter?.origins.get(sourceId);
  if(!origin)return;
  const branch=branchFrom(chapter,sourceId);
  const entry=origin.edges.find(e=>branch.edges.has(e.id))||origin.edges[0];
  const switched=ui.chapter!==chapterId||ui.page!=='map';
  overview.originByChapter.set(chapterId,sourceId);
  ui.chapter=chapterId;ui.selected=entry.to;ui.page='map';ui.tool='pointer';ui.source=null;
  renderAll(switched);
  revealNode(nodeById(entry.to),true);
  const chip=byId('chapter-starts').querySelector('[data-action="focus-origin"][aria-pressed="true"]');
  chip?.scrollIntoView({block:'nearest',inline:'nearest'});chip?.focus({preventScroll:true});
}

function sceneOrigins(n) {
  const {index,chapters}=overview.starts, chapter=chapters.get(n.chapter);
  if(!chapter.origins.size)return '';
  // Only test origins upstream of the selected card. A local cycle may revisit it.
  const seen=new Set([n.id]), pending=[n.id], candidates=new Set();
  for(let i=0;i<pending.length;i++){
    const id=pending[i];
    for(const source of chapter.arrivals.get(id)||[])candidates.add(source);
    for(const edge of index.incoming.get(id)){
      if(seen.has(edge.from)||index.nodes.get(edge.from).chapter!==n.chapter)continue;
      seen.add(edge.from);pending.push(edge.from);
    }
  }
  const sources=[...candidates].filter(id=>branchFrom(chapter,id).nodes.has(n.id));
  if(!sources.length)return '';
  const heading=sources.length>1?'Общая сцена для веток':'Ветка главы';
  return `<section class="scene-origins"><strong>${heading}</strong>${sources.map(id=>{
    const {source}=chapter.origins.get(id);
    return `<button data-action="jump" data-id="${idAttr(id)}" title="Открыть исходную сцену" style="--origin-color:${chapterOriginColor(source)}">${icon(source.type==='ending'?'ending':'scene',14)}<span>${esc(afterOrigin(source))} <small>Глава ${overview.starts.order.get(source.chapter)+1}</small></span></button>`;
  }).join('')}</section>`;
}

function entryFields(chapterId,initialSource='',onlySource=false) {
  const p=project(), chapter=overview.starts?.chapters.get(chapterId);
  const sources=new Map(priorEndings(p,chapterId).map(n=>[n.id,n]));
  for(const origin of chapter?.origins.values()||[])sources.set(origin.source.id,origin.source);
  if(!sources.size)return '';
  const targets=p.nodes.filter(n=>n.chapter===chapterId);
  const byChapter=new Map();
  for(const source of sources.values()){
    if(onlySource&&source.id!==initialSource)continue;
    if(!byChapter.has(source.chapter))byChapter.set(source.chapter,[]);
    byChapter.get(source.chapter).push(source);
  }
  const groups=p.chapters.filter(c=>byChapter.has(c.id)).reverse().map((c,i)=>{
    const group=byChapter.get(c.id);
    const open=i===0||group.some(n=>n.id===initialSource||chapter?.origins.has(n.id));
    const rows=group.map(source=>{
      const links=chapter?.origins.get(source.id)?.edges||[];
      return (links.length?links:[null]).map(edge=>{
        const newScene=!edge&&source.id===initialSource;
        const options=targets.map(n=>`<option value="node:${idAttr(n.id)}" ${edge?.to===n.id?'selected':''}>#${pad(n.no)} · ${esc(n.title)}</option>`).join('');
        const kind=source.type==='ending'?'Финал':NODE_TYPES[source.type].name;
        return `<div class="entry-row" data-source="${idAttr(source.id)}" data-edge="${idAttr(edge?.id||'')}"><label><span class="entry-caption">${icon(NODE_TYPES[source.type].icon,15)}${kind} «${esc(source.title)}» <small>#${pad(source.no)}</small></span>${edge?.label?`<small class="entry-transition">${esc(edge.label)}</small>`:''}<select class="entry-target"><option value="">${edge?'Отвязать эту сцену':'Без продолжения в этой главе'}</option><option value="new" ${newScene?'selected':''}>Создать отдельную сцену</option>${options}</select></label><label class="field entry-name" ${newScene?'':'hidden'}><span>Первая сцена ветки</span><input maxlength="240" placeholder="${esc('После «'+source.title+'»')}"></label></div>`;
      }).join('');
    }).join('');
    return `<details class="entry-group" ${open?'open':''}><summary>${esc(chapterName(c.id))}</summary>${rows}</details>`;
  }).join('');
  return `<div class="entry-fields">${groups}</div>`;
}

function openChapterStarts(id,source='') {
  const c=chapterById(id);if(!c)return;
  const help=source?'Выбери первую сцену после этого финала.':'Выбери для каждого финала свою первую сцену. Если пути сходятся сразу, укажи одну сцену у обоих.';
  modal('Начала главы',`<form id="starts-form"><div class="modal-body"><p class="writer-location">${icon('layers',15)}${esc(chapterName(id))}</p><p class="entry-help">${help}</p>${entryFields(id,source,!!source)}</div>${formFooter('Сохранить начала')}</form>`,'starts-modal');
  modalContext={chapter:id,source};
}

function entryChanges(form) {
  const changes=[];
  for(const row of form.querySelectorAll('.entry-row')){
    const value=row.querySelector('select').value;
    const edge=row.dataset.edge?project().edges.find(e=>e.id===row.dataset.edge):null;
    if(value===(edge?'node:'+edge.to:''))continue;
    changes.push({source:row.dataset.source,edge,value,title:row.querySelector('input').value.trim()});
  }
  return changes;
}

function createEntryScene(p,c,title) {
  const nodes=p.nodes.filter(n=>n.chapter===c.id);
  const y=nodes.reduce((bottom,n)=>Math.max(bottom,n.y+desktopShape(n).h+76),0);
  const n=makeNode(p,c.id,'scene',title,{x:nodes.length?Math.min(...nodes.map(n=>n.x)):0,y});
  if(nodes.some(s=>s.mobile))n.mobile={x:0,y:Math.max(y,...nodes.filter(s=>s.mobile).map(s=>s.mobile.y+172))};
  p.nodes.push(n);if(!c.start)c.start=n.id;
  return n;
}

function applyEntryChanges(p,c,changes) {
  for(const {source,edge,value,title} of changes){
    if(!value){p.edges=p.edges.filter(e=>e!==edge);continue;}
    const dest=value==='new'?createEntryScene(p,c,title||'После «'+nodeById(source).title+'»'):nodeById(value.slice(5));
    if(!dest||dest.chapter!==c.id)continue;
    if(edge){edge.to=dest.id;delete edge.ports;}
    else p.edges.push(makeEdge(source,dest.id));
  }
}

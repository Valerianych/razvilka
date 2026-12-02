const NODE_W = 214;
const NODE_H = { scene:105, choice:109, dialogue:105, ending:105 };
const narrowMap = window.matchMedia('(max-width:620px)');
const desktopShape = n => ({w:NODE_W,h:n.art === 'radio' ? 177 : NODE_H[n.type]});
const shape = n => narrowMap.matches ? {w:220,h:n.art==='radio'?104:76} : desktopShape(n);
const narrowPositions = new Map(), topPorts = new Set(), narrowLabelOffsets=new Map();
const pointFor = n => narrowMap.matches ? n.mobile || narrowPositions.get(n.id) || n : n;
function nodeBounds(n) {
  const {x,y}=pointFor(n);
  return {x,y,...shape(n)};
}
function edgeCaption(e) {return e.label||(e.rules?.length?'Условие':'');}
function edgeCaptionMarkup(e) {
  return '<span>'+escapeHtml(edgeCaption(e))+'</span>'+(e.rules?.length?' '+icon('sliders',12):'');
}
function narrowLabelGaps(edges) {
  const gaps=new Map();
  if(!edges.length)return gaps;
  const probe=document.createElement('div');
  probe.className='label-measure';probe.inert=true;
  probe.innerHTML=edges.map(e=>`<button class="edge-label">${edgeCaptionMarkup(e)}</button>`).join('');
  document.body.append(probe);
  edges.forEach((e,i)=>{
    const used=gaps.get(e.to)||0, height=probe.children[i].offsetHeight;
    narrowLabelOffsets.set(e.id,34+used+height/2);
    gaps.set(e.to,used+height+6);
  });
  probe.remove();
  return gaps;
}
function prepareNarrowMap(nodes) {
  narrowPositions.clear(); topPorts.clear(); narrowLabelOffsets.clear();
  if(!narrowMap.matches || !nodes.length)return;
  const bySource=new Map(), local=new Map(nodes.map(n=>[n.id,n]));
  const edges=project().edges.filter(e=>local.has(e.from)&&local.has(e.to));
  for(const edge of edges){if(!bySource.has(edge.from))bySource.set(edge.from,[]);bySource.get(edge.from).push(edge.to);}
  const labelGaps=narrowLabelGaps(edges.filter(e=>!local.get(e.to).mobile&&!e.ports?.narrow&&edgeCaption(e)));
  const start=chapterById(nodes[0].chapter).start;
  const stack=[...nodes.map(n=>({id:n.id,depth:0,top:true})).reverse(),{id:start,depth:0,top:true}];
  let y=0;
  while(stack.length){
    const {id,depth,top}=stack.pop(), n=local.get(id);
    if(!n||narrowPositions.has(id))continue;
    if(narrowPositions.size)y+=labelGaps.has(id)?68+labelGaps.get(id):33;
    narrowPositions.set(id,{x:depth*48,y});
    if(top)topPorts.add(id);
    y+=shape(n).h;
    const children=bySource.get(id)||[], fork=children.length>1;
    for(let i=children.length-1;i>=0;i--)stack.push({id:children[i],depth:Math.min(2,depth+Number(fork)),top:!fork});
  }
}
const typedStyle = n => `--node-color:${NODE_TYPES[n.type].color}`;
const idAttr = value => escapeHtml(value);
const mapPane = () => document.getElementById('map-pane');
const stage = () => document.getElementById('world');
const boxFor = n => document.getElementById('card-' + n.id);
let dragging = null, mapResize = null, lastPaneSize = null, spaceDown = false;
let edgeLabelBoxes = [], edgeLabelScale=1;
function iconButton(action, glyph, label, extra = '') {
  return `<button type="button" class="icon-button" data-action="${action}" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}" ${extra}>${icon(glyph,17)}</button>`;
}
function typeTag(type,caption=NODE_TYPES[type].name) {
  const info = NODE_TYPES[type];
  return `<span class="type-tag" style="--node-color:${info.color}">${icon(info.icon,13)}${caption}</span>`;
}
function graphBounds(nodes = chapterNodes()) {
  if (!nodes.length) return { x:0, y:0, w:500, h:320 };
  const ids=new Set(nodes.map(n=>n.id));
  const boxes=nodes.map(nodeBounds).concat(edgeLabelBoxes.filter(b=>ids.has(b.from)&&ids.has(b.to)));
  const x=Math.min(...boxes.map(b=>b.x)), y=Math.min(...boxes.map(b=>b.y));
  return {x,y,w:Math.max(...boxes.map(b=>b.x+b.w))-x,h:Math.max(...boxes.map(b=>b.y+b.h))-y};
}
function fitGraph(initial = false,nodes = chapterNodes()) {
  const pane = mapPane(); if (!pane) return;
  const w = pane.clientWidth, h = pane.clientHeight;
  const top = narrowMap.matches ? 60 : 39, bottom = narrowMap.matches ? 43 : 50, side = w > 660 ? 36 : 18;
  const minScale = initial && narrowMap.matches ? .88 : .2;
  const fit = b => Math.max(minScale, Math.min(initial ? 1.08 : 1.22, (w-side*2)/b.w, (h-top-bottom)/b.h));
  let b=graphBounds(nodes);
  camera.scale=fit(b);
  // A different zoom changes the room beside each fixed-size connection handle.
  for(let pass=0;pass<4&&edgeLabelBoxes.length&&edgeLabelScale!==camera.scale;pass++){
    drawEdges();
    b=graphBounds(nodes);
    if(pass<3)camera.scale=Math.min(camera.scale,fit(b));
  }
  camera.x = (w - b.w * camera.scale)/2 - b.x*camera.scale;
  camera.y = top + Math.max(0,(h-top-bottom-b.h*camera.scale)/2) - b.y*camera.scale;
  applyCamera();
}
function applyCamera() {
  const world = stage(), pane = mapPane(); if (!world || !pane) return;
  world.style.transform = `translate(${camera.x}px,${camera.y}px) scale(${camera.scale})`;
  pane.style.backgroundPosition = `${camera.x}px ${camera.y}px`;
  const dotSpace = 22 * camera.scale;
  pane.style.backgroundSize = `${dotSpace}px ${dotSpace}px`;
  pane.style.setProperty('--handle-inverse',1/camera.scale);
  if(edgeLabelBoxes.length&&edgeLabelScale!==camera.scale)drawEdges();
  const zoom = document.getElementById('zoom-value');
  if (zoom) zoom.textContent = Math.round(camera.scale * 100) + '%';
  drawMinimap();
}
function zoomBy(factor, point) {
  const pane = mapPane(); if (!pane) return;
  const pivot = point || { x:pane.clientWidth/2, y:pane.clientHeight/2 };
  const next = Math.max(.17,Math.min(2.3,camera.scale*factor));
  camera.x = pivot.x - (pivot.x-camera.x)*next/camera.scale;
  camera.y = pivot.y - (pivot.y-camera.y)*next/camera.scale;
  camera.scale = next; applyCamera();
}
function revealNode(n,readable=false) {
  const pane = mapPane(); if (!pane) return;
  if(readable && camera.scale<.75){
    const pos=pointFor(n), b=shape(n);
    camera.scale=.94;camera.x=pane.clientWidth/2-(pos.x+b.w/2)*camera.scale;camera.y=pane.clientHeight/2-(pos.y+b.h/2)*camera.scale;
    applyCamera();return;
  }
  const b = shape(n), pos=pointFor(n), x = pos.x*camera.scale+camera.x, y = pos.y*camera.scale+camera.y;
  if (x < 10 || y < 10 || x+b.w*camera.scale > pane.clientWidth-10 || y+b.h*camera.scale > pane.clientHeight-25) {
    camera.x = pane.clientWidth/2 - (pos.x+b.w/2)*camera.scale;
    camera.y = pane.clientHeight/2 - (pos.y+b.h/2)*camera.scale;
    applyCamera();
  }
}
function cardMarkup(n) {
  const selected = n.id === ui.selected, b = shape(n), pos=pointFor(n);
  const outgoing = project().edges.filter(e=>e.from===n.id), outputs=outgoing.length;
  const exits=outgoing.map(e=>nodeById(e.to)).filter(target=>target.chapter!==n.chapter);
  const chapterBadge=exits.length===1?'Глава '+(project().chapters.findIndex(c=>c.id===exits[0].chapter)+1):'В другие главы';
  const footer = n.type === 'choice' ? `<button class="card-variants" data-action="edit-choice" data-id="${idAttr(n.id)}" title="Написать или изменить варианты выбора">${icon('branch',13)}Варианты${outputs?' · '+outputs:''}${icon('edit',11)}</button>`
    : n.type === 'dialogue' && n.lines.length ? icon('bubbles',13) + lineCount(n.lines.length)
    : n.type === 'ending' ? icon('ending',13) + (outputs?'Есть продолжение':'Конец ветки') : '';
  const origins=overview.starts.chapters.get(n.chapter).arrivals.get(n.id);
  const firstOrigin=origins&&nodeById(origins.values().next().value);
  const start=origins?.size>1?'Общее начало · '+countWords(origins.size,['ветка','ветки','веток']):firstOrigin?afterOrigin(firstOrigin):chapterById(ui.chapter)?.start===n.id?'Начало':'';
  const branch=overview.entryFocus;
  const route=branch?(branch.nodes.has(n.id)?' origin-on':branch.limited?'':' origin-off'):overview.memory?(overview.memory.visited.has(n.id)?' chapter-on-path':' chapter-off-path'):loreCardClass(n.id);
  const next=(n.type==='scene'||n.type==='dialogue')?`<div class="scene-next-actions"><button data-action="next-scene" data-id="${idAttr(n.id)}" aria-label="Добавить следующую сцену">${icon('plus',12)}Сцена</button><button data-action="new-choice" data-id="${idAttr(n.id)}" aria-label="Добавить выбор после сцены">${icon('branch',12)}Выбор</button></div>`:'';
  return `<article id="card-${idAttr(n.id)}" class="node-card node-${n.type}${selected ? ' selected' : ''}${n.art ? ' illustrated' : ''}${topPorts.has(n.id)?' top-port':''}${route}" style="left:${pos.x}px;top:${pos.y}px;width:${b.w}px;height:${b.h}px;${typedStyle(n)}" data-node="${idAttr(n.id)}" role="button" tabindex="0" aria-label="${escapeHtml(NODE_TYPES[n.type].name+' '+n.title)}" aria-pressed="${selected}">
    ${start?`<div class="start-label${origins?' origin-label':''}" ${origins?'title="'+esc([...origins].map(id=>afterOrigin(nodeById(id))).join(' · '))+'"':''} style="--label-color:${origins?.size===1?chapterOriginColor(firstOrigin):'#d5c7e9'}">${icon(origins?'branch':'play',12)}<span>${esc(start)}</span></div>`:''}
    ${n.art === 'radio' ? '<div class="node-art" role="img" aria-label="Старый приёмник в лесной сторожке"></div>' : ''}
    <div class="node-content"><div class="node-meta">${typeTag(n.type,chapterTypeName(n,outgoing))}<span class="node-number">${needsContinuation(n,outputs)?'<span class="pending-mark" title="Без продолжения" aria-label="Без продолжения">'+icon('edit',12)+'</span>':''}${n.important?'<span class="important-mark" title="Ключевой момент" aria-label="Ключевой момент">'+icon('spark',12)+'</span>':''}#${pad(n.no)}</span></div>
    <h3>${escapeHtml(n.title || 'Без названия')}</h3>
    ${footer ? '<div class="node-detail">'+footer+'</div>' : '<p class="node-summary">'+escapeHtml(n.description)+'</p>'}${next}</div>
    ${exits.length?`<button class="chapter-exit" data-action="other-chapters" data-id="${idAttr(n.id)}" title="Перейти к продолжению в другой главе">${icon('layers',11)}${chapterBadge}${icon('arrow',11)}</button>`:''}
    ${handleMarkup(n)}
  </article>`;
}
function renderMap() {
  const nodes = chapterNodes();
  prepareNarrowMap(nodes);
  const origin=nodeById(overview.originByChapter.get(ui.chapter));
  document.getElementById('workspace').innerHTML = `<section class="map-pane" id="map-pane" aria-label="Интерактивная карта сюжета" tabindex="0" style="--origin-color:${origin?chapterOriginColor(origin):'#c7b4ff'}">
    <div id="world" class="world"><svg id="edges" class="edge-layer" aria-hidden="true"></svg><div id="edge-labels"></div><div id="nodes">${nodes.map(cardMarkup).join('')}</div><svg class="edge-layer ghost-layer" aria-hidden="true"><path id="connector-preview"/></svg></div>
    <div class="canvas-tools floating" role="toolbar" aria-label="Инструменты карты">
      ${iconButton('tool','pointer','Выделение (V)','data-tool="pointer"') }
      ${iconButton('tool','hand','Перемещение карты (H)','data-tool="hand"')}
      <span class="tool-divider"></span>${iconButton('tool','link','Связать узлы (C)','data-tool="link"')}
    </div>
    <div id="link-note" class="link-note" hidden></div>
    ${nodes.length?'<span class="canvas-hint">Нажмите стрелку у узла, чтобы добавить ветку. Потяните, чтобы соединить.</span>':''}
    <button id="show-inspector" class="show-inspector floating icon-button" data-action="show-inspector" title="Открыть детали узла" aria-label="Открыть детали узла">${icon('panel',16)}<span>Детали</span></button>
    ${!nodes.length ? '<div class="empty-map"><div class="empty-symbol">'+icon('map',30)+'</div><h3>С чего начнётся глава?</h3><div class="first-actions"><button class="btn primary" data-action="first-scene">'+icon('scene',16)+'Написать сцену</button><button class="btn subtle" data-action="new-choice">'+icon('choice',16)+'Начать с выбора</button></div></div>' : ''}
    <div class="camera-controls floating">${iconButton('zoom-out','minus','Уменьшить масштаб')}<button id="zoom-value" class="zoom-number" data-action="actual-size" title="Масштаб 100%">100%</button>${iconButton('zoom-in','plus','Увеличить масштаб')}<span class="tool-divider"></span>${iconButton('fit','fit','Показать всю карту (F)')}</div>
    ${overview.entryFocus?'':overview.memory?`<div class="chapter-route-note floating"><button data-action="all-chapters">${icon('eye',14)}Ветка на шкале</button>${iconButton('clear-chapter-route','x','Снять выделение ветки')}</div>`:overview.loreId?`<div class="chapter-route-note floating"><button data-action="all-chapters">${icon('book',14)}${esc(project().lore.find(l=>l.id===overview.loreId).title)}</button>${iconButton('clear-lore-focus','x','Снять подсветку лора')}</div>`:''}
    ${nodes.length ? '<button id="minimap" class="minimap" data-action="minimap" title="Перейти в эту область карты" aria-label="Мини-карта. Перейти в эту область"><svg id="mini-svg" aria-hidden="true"></svg></button>' : ''}
    </section><aside id="inspector" class="inspector" aria-label="Детали узла"></aside>`;
  drawEdges(); renderInspector(); syncMapTools(); applyCamera();
  const pane = mapPane();
  pane.addEventListener('pointerdown',beginMapDrag);
  pane.addEventListener('pointermove',moveMapDrag);
  pane.addEventListener('pointerup',endMapDrag);
  pane.addEventListener('pointercancel',cancelMapDrag);
  pane.addEventListener('wheel',wheelMap,{passive:false});
  pane.addEventListener('lostpointercapture',e=>{if(e.target===pane&&connectorDrag?.pointer===e.pointerId&&!pane.hasPointerCapture(e.pointerId))cancelConnector();});
  pane.addEventListener('dblclick',e=>{
    if(ui.tool!=='pointer'||e.target.closest('button,input,[data-action]'))return;
    const card=e.target.closest('.node-card');
    if(card){renameOnCard(nodeById(card.dataset.node));return;}
    if(e.target===pane)openPalette(null,'right',worldPoint(e.clientX,e.clientY),e.clientX,e.clientY);
  });
  mapResize?.disconnect();
  lastPaneSize = {pane,w:pane.clientWidth,h:pane.clientHeight};
  mapResize = new ResizeObserver(() => {
    if (!pane.isConnected || !lastPaneSize || !pane.clientWidth) return;
    const w=pane.clientWidth, h=pane.clientHeight;
    camera.x+=(w-lastPaneSize.w)/2; camera.y+=(h-lastPaneSize.h)/2;
    lastPaneSize={pane,w,h}; applyCamera();
  });
  mapResize.observe(pane);
}
function wire(n1,n2,edge) {
  const pair=edge?.ports?.[narrowMap.matches?'narrow':'wide'];
  if(pair)return bezierWire(anchorPoint(n1,pair[0]),anchorPoint(n2,pair[1]),pair[0],pair[1]);
  const a=shape(n1), b=shape(n2);
  if(narrowMap.matches) {
    const from=pointFor(n1),to=pointFor(n2),x=from.x+22,y=from.y+a.h;
    const offset=to.y>=y?narrowLabelOffsets.get(edge?.id):null;
    if(topPorts.has(n2.id)){
      const tx=to.x+22,ty=to.y,mid=(y+ty)/2;
      return {d:`M ${x} ${y} C ${x} ${mid}, ${tx} ${mid}, ${tx} ${ty}`,labelX:offset?to.x+b.w/2:(x+tx)/2+45,labelY:offset?to.y-offset:mid,anchorX:(x+tx)/2,anchorY:mid};
    }
    const tx=to.x,ty=to.y+b.h/2,turn=ty>=y?8:-8,side=tx>=x?8:-8;
    const labelY=to.y-(offset||12), anchorY=Math.max(Math.min(y,ty-turn),Math.min(labelY,Math.max(y,ty-turn)));
    return {d:`M ${x} ${y} V ${ty-turn} Q ${x} ${ty} ${x+side} ${ty} H ${tx}`,labelX:tx+(offset?b.w/2:48),labelY,anchorX:x,anchorY};
  }
  const x1=n1.x+a.w, y1=n1.y+a.h/2, x2=n2.x, y2=n2.y+b.h/2;
  if (x2-x1 < 30) {
    const lift=Math.min(n1.y,n2.y)-32;
    return { d:`M ${x1} ${y1} C ${x1+40} ${y1}, ${x1+40} ${lift}, ${x1} ${lift} H ${x2} C ${x2-40} ${lift}, ${x2-40} ${y2}, ${x2} ${y2}`, labelX:(x1+x2)/2, labelY:lift };
  }
  const dx=x2-x1, bend=dx*.54;
  return { d:`M ${x1} ${y1} C ${x1+bend} ${y1}, ${x2-bend} ${y2}, ${x2} ${y2}`, labelX:(x1+x2)/2, labelY:(y1+y2)/2 };
}

// If a badge touches a card or another badge, find the closest free position
// along either axis. Coordinates and measurements stay in unscaled map units.
function nearestFreeCoordinate(value,spans) {
  spans.sort((a,b)=>a[0]-b[0]);
  for(let i=0;i<spans.length;){
    const start=spans[i][0];
    let end=spans[i++][1];
    while(i<spans.length&&spans[i][0]<end)end=Math.max(end,spans[i++][1]);
    if(start<value&&value<end)return value-start<=end-value?start:end;
  }
  return value;
}
function placeEdgeLabels(anchors,buttons,cards,grip) {
  edgeLabelScale=camera.scale;
  if(!anchors.length){edgeLabelBoxes=[];return '';}
  const sizes=Array.from(buttons,b=>({w:b.offsetWidth,h:b.offsetHeight}));
  const leaders=[];
  const occupied=[...cards];
  for(const b of cards){
    const midX=b.x+b.w/2, midY=b.y+b.h/2;
    for(const [x,y] of [[b.x-grip-1,midY-grip/2],[b.x+b.w+1,midY-grip/2],[midX-grip/2,b.y-grip-1],[midX-grip/2,b.y+b.h+1]]){
      occupied.push({x,y,w:grip,h:grip});
    }
  }
  edgeLabelBoxes=anchors.map(({x,y,wireX,wireY,edge,color},i)=>{
    const {w,h}=sizes[i], halfW=w/2+4, halfH=h/2+4;
    const across=[], down=[];
    let blocked=false;
    for(const box of occupied){
      const left=box.x-halfW, right=box.x+box.w+halfW, top=box.y-halfH, bottom=box.y+box.h+halfH;
      const inX=left<x&&x<right, inY=top<y&&y<bottom;
      if(inX&&inY)blocked=true;
      if(inX)down.push([top,bottom]);
      if(inY)across.push([left,right]);
    }
    let cx=x,cy=y;
    if(blocked){
      const freeX=nearestFreeCoordinate(x,across), freeY=nearestFreeCoordinate(y,down);
      if(Math.abs(freeX-x)<Math.abs(freeY-y))cx=freeX;else cy=freeY;
      buttons[i].style.left=cx+'px';buttons[i].style.top=cy+'px';
    }
    if(Math.abs(wireX-cx)>w/2||Math.abs(wireY-cy)>h/2)
      leaders.push(`<path class="label-leader" d="M ${wireX} ${wireY} L ${cx} ${cy}" stroke="${color}"/>`);
    const box={x:cx-w/2,y:cy-h/2,w,h,from:edge.from,to:edge.to};
    occupied.push(box);
    return box;
  });
  return leaders.join('');
}

function drawEdges() {
  const layer=document.getElementById('edges'), labelLayer=document.getElementById('edge-labels'); if (!layer) return;
  const focusedId=labelLayer.contains(document.activeElement)?document.activeElement.dataset.id:null;
  // Connection handles have a fixed screen size as the map zooms.
  const grip=25/camera.scale+2;
  const markers=Object.entries(NODE_TYPES).map(([type,t])=>`<marker id="tip-${type}" viewBox="0 0 8 8" refX="7.6" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0 L8 4 L0 8 L2 4Z" fill="${t.color}"/></marker>`).join('');
  const routeTip=`<marker id="tip-route" viewBox="0 0 8 8" refX="7.6" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0 L8 4 L0 8 L2 4Z" fill="${overview.entryFocus?'var(--origin-color)':'#97e4c5'}"/></marker>`;
  const boxes=new Map(chapterNodes().map(n=>[n.id,nodeBounds(n)]));
  const paths=[`<defs>${markers}${routeTip}</defs>`], labels=[], anchors=[];
  for (const e of chapterEdges()) {
    const a=nodeById(e.from), b=nodeById(e.to), g=wire(a,b,e);
    const branch=overview.entryFocus;
    const onPath=branch?branch.edges.has(e.id):overview.memory?.chosen.has(e.id);
    const faded=!onPath&&(branch?!branch.limited:overview.memory);
    const type=a.type==='choice'?b.type:a.type, color=onPath?(branch?'var(--origin-color)':'#97e4c5'):NODE_TYPES[type].color;
    const conditional=!!e.rules?.length, caption=edgeCaption(e);
    const hint=escapeHtml((e.label||'Переход к «'+b.title+'»')+'\nИзменить подпись и условия перехода');
    paths.push(`<path class="wire-line" d="${g.d}" stroke="${color}" stroke-width="${onPath?3:1.7}" fill="none" opacity="${faded?.3:.9}" ${faded?'stroke-dasharray="5 3"':''} marker-end="url(#tip-${onPath?'route':type})"/><path class="wire-hit" d="${g.d}" data-action="edit-edge" data-id="${idAttr(e.id)}"><title>${hint}</title></path>`);
    if(!caption)continue;
    const start=boxes.get(a.id), end=boxes.get(b.id);
    const left=Math.min(start.x+start.w,end.x+end.w), right=Math.max(start.x,end.x);
    const room=2*Math.min(g.labelX-left,right-g.labelX)-10;
    const besideCard=[start,end].some(box=>g.labelY>=box.y-10&&g.labelY<=box.y+box.h+10);
    const besideGrip=[start,end].some(box=>Math.abs(g.labelY-box.y-box.h/2)<grip/2+4);
    const betweenGrips=room-2*(grip+1);
    const available=besideGrip&&betweenGrips>=78?betweenGrips:room;
    const width=!narrowMap.matches&&besideCard&&available>=78?Math.min(220,available):220;
    anchors.push({x:g.labelX,y:g.labelY,wireX:g.anchorX??g.labelX,wireY:g.anchorY??g.labelY,edge:e,color});
    labels.push(`<button type="button" class="edge-label${faded?' chapter-off-path':''}" style="left:${g.labelX}px;top:${g.labelY}px;--label-width:${width}px;--node-color:${color}" data-action="edit-edge" data-id="${idAttr(e.id)}" title="${hint}" aria-label="${escapeHtml(caption+'. Изменить переход'+(conditional?' с условиями':''))}">${edgeCaptionMarkup(e)}</button>`);
  }
  labelLayer.innerHTML=labels.join('');
  const leaders=placeEdgeLabels(anchors,labelLayer.children,[...boxes.values()],grip);
  layer.innerHTML=paths.join('')+leaders;
  if(focusedId)[...labelLayer.children].find(button=>button.dataset.id===focusedId)?.focus({preventScroll:true});
}
let miniView=null;
function drawMinimap() {
  const svg=document.getElementById('mini-svg'), pane=mapPane(); if (!svg||!pane) return;
  const b=graphBounds(), padX=b.w*.09, padY=b.h*.15;
  const box={x:b.x-padX,y:b.y-padY,w:b.w+2*padX,h:b.h+2*padY};
  const ratio=svg.clientWidth/(svg.clientHeight||1);
  if (box.w/box.h > ratio) { const h=box.w/ratio; box.y-=(h-box.h)/2; box.h=h; }
  else { const w=box.h*ratio; box.x-=(w-box.w)/2; box.w=w; }
  svg.setAttribute('viewBox',[box.x,box.y,box.w,box.h].join(' ')); miniView=box;
  const wires=chapterEdges().map(e=>`<path d="${wire(nodeById(e.from),nodeById(e.to),e).d}" stroke="#666170" stroke-width="6" fill="none"/>`);
  const shapes=chapterNodes().map(n=>`<rect x="${pointFor(n).x}" y="${pointFor(n).y}" width="${shape(n).w}" height="${shape(n).h}" rx="10" fill="${NODE_TYPES[n.type].color}" opacity="${n.id===ui.selected ? '.87' : '.47'}"/>`);
  const x=Math.max(box.x+4,-camera.x/camera.scale), y=Math.max(box.y+4,-camera.y/camera.scale);
  const r=Math.min(box.x+box.w-4,(pane.clientWidth-camera.x)/camera.scale), bot=Math.min(box.y+box.h-4,(pane.clientHeight-camera.y)/camera.scale);
  const viewport=r>x&&bot>y ? `<rect x="${x}" y="${y}" width="${r-x}" height="${bot-y}" rx="12" fill="#b7a4e9" fill-opacity=".035" stroke="#81748f" stroke-width="1" vector-effect="non-scaling-stroke"/>` : '';
  svg.innerHTML=wires.join('')+shapes.join('')+viewport;
}
function navigateMinimap(e) {
  const pane=mapPane(), svg=document.getElementById('mini-svg'); if (!pane||!svg||!miniView) return;
  const rect=svg.getBoundingClientRect();
  if (!e.detail || !rect.width) { fitGraph(); return; }
  const x=miniView.x+(e.clientX-rect.left)/rect.width*miniView.w, y=miniView.y+(e.clientY-rect.top)/rect.height*miniView.h;
  camera.x=pane.clientWidth/2-x*camera.scale; camera.y=pane.clientHeight/2-y*camera.scale; applyCamera();
}
function syncMapTools() {
  const pane=mapPane(); if (!pane) return;
  pane.dataset.tool=ui.tool;
  pane.querySelectorAll('[data-tool]').forEach(b => {b.classList.toggle('active',b.dataset.tool===ui.tool); b.setAttribute('aria-pressed',String(b.dataset.tool===ui.tool));});
  const note=document.getElementById('link-note'); note.hidden=ui.tool!=='link';
  note.innerHTML=(ui.source ? 'Выберите узел назначения' : 'Выберите исходный узел')+'<button data-action="cancel-link" aria-label="Отменить">'+icon('x',13)+'</button>';
  pane.querySelectorAll('.node-card').forEach(el=>el.classList.toggle('link-source',el.dataset.node===ui.source));
}
function setMapTool(tool,source=null) { ui.tool=tool; ui.source=source; syncMapTools(); }
function chooseMapNode(id) {
  if (ui.tool==='link') {
    if (!ui.source) { setMapTool('link',id); return; }
    if (ui.source===id) { toast('Выберите другой узел для перехода'); return; }
    const source=nodeById(ui.source); setMapTool('pointer'); connectNow(source,nodeById(id)); return;
  }
  selectNode(id);
}
function selectNode(id,reveal=false) {
  const n=nodeById(id); if (!n) return;
  const switched=ui.page!=='map'||ui.chapter!==n.chapter;
  ui.page='map'; ui.chapter=n.chapter; ui.selected=id; ui.inspector=innerWidth>=1000;
  if (switched) { renderAll(true); } else {
    mapPane()?.querySelectorAll('.node-card').forEach(el=>{const active=el.dataset.node===id; el.classList.toggle('selected',active); el.setAttribute('aria-pressed',String(active));});
    renderInspector(); drawMinimap();
  }
  if (reveal) requestAnimationFrame(()=>revealNode(n,true));
}
function beginMapDrag(e) {
  const handle=e.target.closest('.node-handle');
  if(handle){beginConnector(e,handle);return;}
  if (dragging || connectorDrag || e.button>1 || e.target.closest('button,input,[data-action],.empty-map') || e.isPrimary===false) return;
  const card=e.target.closest('[data-node]'), hand=ui.tool==='hand'||e.button===1||spaceDown;
  if (card && ui.tool==='link' && !hand) { chooseMapNode(card.dataset.node); return; }
  const n=card&&!hand ? nodeById(card.dataset.node) : null;
  const pos=n?pointFor(n):null;
  dragging={id:e.pointerId,sx:e.clientX,sy:e.clientY,cx:camera.x,cy:camera.y,n,nx:pos?.x,ny:pos?.y,oldMobile:n?.mobile,moved:false,snapshot:null};
  (card||e.currentTarget).setPointerCapture(e.pointerId);
  e.preventDefault();
}
function moveMapDrag(e) {
  if(connectorDrag){moveConnector(e);return;}
  const d=dragging; if (!d||d.id!==e.pointerId) return;
  const dx=e.clientX-d.sx,dy=e.clientY-d.sy;
  if (!d.moved && Math.hypot(dx,dy)<4) return;
  if (!d.moved && d.n) d.snapshot=JSON.stringify(project());
  d.moved=true; mapPane().classList.add('dragging');
  if (!d.n) {camera.x=d.cx+dx; camera.y=d.cy+dy; applyCamera();return;}
  const pos={x:Math.round(d.nx+dx/camera.scale),y:Math.round(d.ny+dy/camera.scale)};
  if(narrowMap.matches)d.n.mobile=pos;else Object.assign(d.n,pos);
  const card=boxFor(d.n); card.style.left=pos.x+'px'; card.style.top=pos.y+'px'; drawEdges(); drawMinimap();
}
function endMapDrag(e) {
  if(connectorDrag){finishConnector(e);return;}
  const d=dragging; if (!d||d.id!==e.pointerId) return;
  dragging=null; mapPane()?.classList.remove('dragging');
  if (d.n && d.moved) { remember(d.snapshot); persist(); }
  if (d.n && !d.moved) chooseMapNode(d.n.id);
}
function cancelMapDrag(e) {
  if(connectorDrag?.pointer===e.pointerId){cancelConnector();return;}
  const d=dragging; if (!d||d.id!==e.pointerId) return;
  if (d.n && d.moved) { if(narrowMap.matches)d.n.mobile=d.oldMobile;else Object.assign(d.n,{x:d.nx,y:d.ny}); const el=boxFor(d.n); el.style.left=d.nx+'px'; el.style.top=d.ny+'px'; drawEdges(); drawMinimap(); }
  dragging=null; mapPane()?.classList.remove('dragging');
}
function wheelMap(e) {
  if (e.target.closest('.floating,.minimap')) return;
  e.preventDefault();
  const r=mapPane().getBoundingClientRect();
  if (e.ctrlKey || e.metaKey || (!e.shiftKey && e.deltaX===0 && (e.deltaMode!==0 || Math.abs(e.deltaY)>=45))) {
    zoomBy(Math.exp(-Math.max(-200,Math.min(200,e.deltaY))*.0025),{x:e.clientX-r.left,y:e.clientY-r.top});
  } else {camera.x-=e.shiftKey ? e.deltaY : e.deltaX; camera.y-=e.shiftKey ? 0 : e.deltaY; applyCamera();}
}
function freeSpot(source,point) {
  const nodes=chapterNodes(), base=point || (source ? {x:source.x+NODE_W+115, y:source.y} : {x:0,y:0});
  let y=base.y;
  while (nodes.some(n=>base.x<n.x+desktopShape(n).w+24&&base.x+NODE_W+24>n.x&&y<n.y+desktopShape(n).h+26&&y+130>n.y)) y+=142;
  return { x:Math.round(base.x),y:Math.round(y) };
}

const STORAGE_KEY = 'razvilka.studio.v1';
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[ch]));
const pad = n => String(n).padStart(2, '0');
function countWords(n, forms) {
  const lastTwo = n % 100, last = n % 10;
  const i = lastTwo >= 11 && lastTwo <= 14 ? 2 : last === 1 ? 0 : last >= 2 && last <= 4 ? 1 : 2;
  return n + ' ' + forms[i];
}
const nodeCount = n => countWords(n, ['узел','узла','узлов']);
const edgeCount = n => countWords(n, ['связь','связи','связей']);
const lineCount = n => countWords(n, ['реплика','реплики','реплик']);
const sceneCount = n => countWords(n, ['сцена','сцены','сцен']);
const needsContinuation = (node,hasExit) => node.type!=='ending' && !hasExit;
function unfinishedScenes(p) {
  const sources=new Set(p.edges.map(e=>e.from));
  return p.nodes.filter(n=>needsContinuation(n,sources.has(n.id)));
}

// Explicit links always identify a record. An unambiguous speaker name also
// locates that character's dialogue, including in projects made before this view.
function loreOccurrences(p) {
  const byLore=new Map(p.lore.map(item=>[item.id,[]])), byNode=new Map(), speakers=new Map();
  const key=name=>name.trim().toLocaleLowerCase('ru').replace(/ё/g,'е');
  for(const item of p.lore) {
    if(item.kind!=='person')continue;
    const name=key(item.title);
    if(name)speakers.set(name,speakers.has(name)?null:item.id);
  }
  for(const n of p.nodes) {
    const ids=new Set(n.lore);
    for(const line of n.lines) {
      const id=speakers.get(key(line.speaker));
      if(id)ids.add(id);
    }
    byNode.set(n.id,ids);
    for(const id of ids)byLore.get(id)?.push(n);
  }
  return {byLore,byNode};
}
function blankProject(title, genre = '') {
  return { id: uid(), title, genre, artwork: false, chapters: [{ id: uid(), title: 'Начало', start: null }], nodes: [], edges: [], lore: [] };
}
function firstContactExample() {
  const chapter = 'prologue';
  const base = { chapter, art: '', lore: [], lines: [] };
  return validateProject({
    id: 'quiet-air', title: 'Тихий эфир', genre: 'Мистический триллер', artwork: true,
    chapters: [{ id: chapter, title: 'Первый контакт', start: 'signal' }],
    nodes: [
      { ...base, id:'signal', no:1, type:'scene', title:'Ночной сигнал', x:0, y:112, art:'radio', lore:['mira','receiver'], description:'Мира настраивает старый приёмник в лесной сторожке. Сквозь помехи незнакомый голос произносит её имя.' },
      { ...base, id:'response', no:2, type:'choice', important:true, title:'Откликнуться на зов?', x:296, y:145, description:'Мира держит руку над переключателем. Ещё можно выйти на улицу или просто выключить радио.' },
      { ...base, id:'voice', no:3, type:'dialogue', title:'Голос в эфире', x:638, y:0, lore:['mira','receiver'], description:'Собеседник знает слишком много.', lines:[{id:'first-line',speaker:'Голос',text:'Мира, ты всё ещё видишь свет на вышке?'},{id:'second-line',speaker:'Мира',text:'Кто вы? Откуда вы знаете моё имя?'}] },
      { ...base, id:'tower', no:4, type:'scene', title:'Тропа к вышке', x:638, y:151, description:'Между соснами мерцает огонёк. Мира идёт к старой радиовышке.', lore:['tower-lore','mira'] },
      { ...base, id:'dawn', no:5, type:'ending', title:'До рассвета', x:638, y:302, description:'Приёмник умолкает. До самого утра в сторожке слышен только ветер.', lore:['receiver'] }
    ],
    edges:[{id:'e-signal',from:'signal',to:'response',label:''},{id:'e-voice',from:'response',to:'voice',label:'Ответить'},{id:'e-tower',from:'response',to:'tower',label:'Пойти к вышке'},{id:'e-dawn',from:'response',to:'dawn',label:'Выключить'}],
    lore:[
      {id:'mira',kind:'person',title:'Мира',description:'Звукорежиссёр. Приехала разобрать вещи деда и узнала в ночном эфире интонации давно забытого голоса.'},
      {id:'receiver',kind:'object',title:'Приёмник',description:'Старый коротковолновый приёмник в деревянном корпусе. На шкале частот карандашом отмечено одно деление.'},
      {id:'tower-lore',kind:'location',title:'Радиовышка',description:'Ретранслятор за лесной просекой. Электричество отключили много лет назад, но по ночам на вершине вспыхивает свет.'}
    ]
  });
}
function seedProject() {
  const p=firstContactExample(), station='station-chapter';
  p.chapters.push({id:station,title:'За дверью станции',start:'station-door'});
  const voice=p.nodes.find(n=>n.id==='voice'), tower=p.nodes.find(n=>n.id==='tower');
  voice.lines.push({id:'callsign-line',speaker:'Голос',text:'Когда дойдёшь до станции, скажи в переговорную трубку «Ласточка». Я открою.'});
  tower.description='На тропе Мира находит медный ключ на выцветшей ленте. За соснами видна дверь станции.';
  const node=(id,no,type,title,description,x,y)=>({id,no,type,title,description,x,y,chapter:station,lore:['tower-lore'],lines:[]});
  p.nodes.push(
    node('station-door',6,'choice','Дверь станции','За железной дверью слышны шаги. Рядом с замочной скважиной висит переговорная трубка.',0,146),
    node('open-air',7,'ending','По ту сторону эфира','Мира называет позывной. Дверь открывает женщина с таким же приёмником. Наконец они слышат друг друга без помех.',360,0),
    node('open-key',8,'ending','Архив смотрителя','Медный ключ подходит. Внутри Мира находит журнал смен и последнюю запись деда.',360,150),
    node('walk-away',9,'ending','Дорога домой','Мира оставляет станцию за спиной. К утру лесная дорога выводит её к посёлку.',360,300)
  );
  p.edges.push(
    {id:'voice-station',from:'voice',to:'station-door',label:'Дойти до станции'},
    {id:'trail-station',from:'tower',to:'station-door',label:'Подойти к двери'},
    {id:'say-callsign',from:'station-door',to:'open-air',label:'Назвать позывной',rules:[{kind:'edge',ref:'e-voice',seen:true}]},
    {id:'use-key',from:'station-door',to:'open-key',label:'Повернуть ключ',rules:[{kind:'edge',ref:'e-tower',seen:true}]},
    {id:'leave-station',from:'station-door',to:'walk-away',label:'Уйти домой'}
  );
  return validateProject(p);
}
function makeNode(p,chapter,type,title,position) {
  return {id:uid(),no:p.nodes.reduce((max,n)=>Math.max(max,n.no),0)+1,chapter,type,title,description:'',...position,important:false,art:'',lore:[],lines:[]};
}
function makeEdge(from,to,label='') { return {id:uid(),from,to,label,rules:[],ruleMode:'all'}; }
function readingMemory(p,path) {
  return {visited:new Set(path.map(s=>s.node)),chosen:new Set(path.map(s=>s.via).filter(Boolean)),
    nodes:new Set(p.nodes.map(n=>n.id)),edges:new Set(p.edges.map(e=>e.id))};
}
function ruleMet(rule,memory) {
  const isNode=rule.kind==='node';
  if (!(isNode?memory.nodes:memory.edges).has(rule.ref)) return false;
  return (isNode?memory.visited:memory.chosen).has(rule.ref)===rule.seen;
}
function transitionOpen(edge,memory) {
  const rules=edge.rules||[];
  if (!rules.length) return true;
  return edge.ruleMode==='any' ? rules.some(r=>ruleMet(r,memory)) : rules.every(r=>ruleMet(r,memory));
}
function readStudio() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      const projects = data.projects.map(validateProject);
      const oldDemo=projects.find(p=>p.id==='quiet-air' && p.chapters.length===1);
      if(oldDemo && JSON.stringify(oldDemo)===JSON.stringify(firstContactExample())) projects[projects.indexOf(oldDemo)]=seedProject();
      const rooms=Object.create(null);
      for(const p of projects){
        const link=data.rooms?.[p.id];
        if(link&&typeof link.room==='string'&&typeof link.key==='string'&&Number.isSafeInteger(link.revision)&&link.base?.chapters)rooms[p.id]=link;
      }
      if (projects.length) return { version:1, projects, rooms, active:projects.some(p => p.id === data.active) ? data.active : projects[0].id };
    }
  } catch { /* A locally disabled storage area still permits in-memory editing and export. */ }
  return { version:1, projects:[seedProject()], rooms:Object.create(null), active:'quiet-air' };
}
let studio = readStudio();
const project = () => studio.projects.find(p => p.id === studio.active);
const nodeById = id => project().nodes.find(n => n.id === id);
const chapterById = id => project().chapters.find(c => c.id === id);
const ui = {
  page:project().chapters.length>1?'timeline':'map', chapter:project().chapters[0].id, selected:project().chapters[0].start,
  inspector:window.innerWidth >= 1000, tool:'pointer', source:null, search:'', kind:'all'
};
const camera = { x:0, y:0, scale:1 };
let past = [], future = [], storageOK = true;
function persist(notify=true,changedId=studio.active) {
  try {
    let output=studio;
    const raw=localStorage.getItem(STORAGE_KEY);
    if(raw){
      let disk;try{disk=JSON.parse(raw);}catch{}
      if(Array.isArray(disk?.projects)){
        // A tab editing one novel must not roll back a different novel.
        const projects=new Map(disk.projects.map(p=>[p.id,p]));
        const rooms=Object.assign(Object.create(null),disk.rooms);
        for(const p of studio.projects){
          if(p.id!==changedId&&projects.has(p.id))continue;
          projects.set(p.id,p);
          if(studio.rooms[p.id])rooms[p.id]=studio.rooms[p.id];else delete rooms[p.id];
        }
        output={...studio,projects:[...projects.values()],rooms};
      }
    }
    localStorage.setItem(STORAGE_KEY,JSON.stringify(output)); storageOK=true;
  }
  catch { storageOK = false; }
  const flag = document.getElementById('save-state');
  if (flag) {
    flag.innerHTML = (storageOK ? icon('check-circle',15) : icon('alert',15)) + '<span>' + (storageOK ? 'Сохранено' : 'Только в памяти') + '</span>';
    flag.classList.toggle('failed',!storageOK);
    flag.title = storageOK ? 'Изменения сохранены в этом браузере' : 'Хранилище недоступно. Скачайте проект в меню «Файл».';
  }
  if(notify)roomEdited();
}
function remember(snapshot = JSON.stringify(project())) {
  past.push(snapshot);
  if (past.length > 60) past.shift();
  future = [];
  refreshHistoryButtons();
}
function changeProject(edit) {
  remember();
  edit(project());
  persist();
}
function refreshHistoryButtons() {
  document.querySelectorAll('[data-action="undo"]').forEach(b => { b.disabled = !past.length; });
  document.querySelectorAll('[data-action="redo"]').forEach(b => { b.disabled = !future.length; });
}
const chapterNodes = () => project().nodes.filter(n => n.chapter === ui.chapter);
const chapterEdges = () => {
  const ids = new Set(chapterNodes().map(n => n.id));
  return project().edges.filter(e => ids.has(e.from) && ids.has(e.to));
};

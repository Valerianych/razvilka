const NODE_TYPES = {
  scene: { name: 'Сцена', color: '#b6a2f3', icon: 'scene' },
  choice: { name: 'Выбор', color: '#dfb37b', icon: 'choice' },
  dialogue: { name: 'Диалог', color: '#80caba', icon: 'dialogue' },
  ending: { name: 'Финал', color: '#e49ba8', icon: 'ending' }
};
const LORE_KINDS = {
  person: { name: 'Персонаж', plural: 'Персонажи', icon: 'user' },
  location: { name: 'Локация', plural: 'Локации', icon: 'pin' },
  object: { name: 'Предмет', plural: 'Предметы', icon: 'box' },
  event: { name: 'Событие', plural: 'События', icon: 'spark' }
};
const uid = () => globalThis.crypto?.randomUUID?.() || 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2);
const SIDES = ['right','bottom','left','top'];

function validateProject(input) {
  if (!input || typeof input.title !== 'string' || !Array.isArray(input.chapters) || !input.chapters.length
      || !Array.isArray(input.nodes) || !Array.isArray(input.edges) || !Array.isArray(input.lore)) throw new Error('Нужен файл проекта Развилки.');
  const unique = list => {
    if (list.some(item => !item || typeof item.id !== 'string' || !item.id) || new Set(list.map(item => item.id)).size !== list.length) throw new Error('В файле повреждены идентификаторы записей.');
  };
  [input.chapters, input.nodes, input.edges, input.lore].forEach(unique);
  const string = value => typeof value === 'string' ? value : '';
  const safe = {
    id: string(input.id) || uid(), title: input.title.trim() || 'Без названия', genre: string(input.genre), artwork: input.artwork === true,
    chapters: input.chapters.map(c => ({ id:c.id, title:string(c.title) || 'Глава', start:string(c.start) || null })),
    lore: input.lore.map(l => ({ id:l.id, kind:Object.hasOwn(LORE_KINDS,l.kind) ? l.kind : 'event', title:string(l.title) || 'Запись', description:string(l.description) }))
  };
  const chapterIds = new Set(safe.chapters.map(c => c.id)), loreIds = new Set(safe.lore.map(l => l.id));
  safe.nodes = input.nodes.map((n,i) => {
    if (!chapterIds.has(n.chapter) || !Object.hasOwn(NODE_TYPES,n.type) || !Number.isFinite(n.x) || !Number.isFinite(n.y)) throw new Error('В файле есть повреждённый узел.');
    const lines = Array.isArray(n.lines) ? n.lines : [];
    unique(lines);
    return { id:n.id, no:Number.isSafeInteger(n.no) && n.no > 0 ? n.no : i+1, chapter:n.chapter, type:n.type,
      title:string(n.title) || 'Без названия', description:string(n.description), x:n.x, y:n.y, art:n.art === 'radio' ? 'radio' : '',
      important:n.important === true,
      mobile:Number.isFinite(n.mobile?.x) && Number.isFinite(n.mobile?.y) ? {x:n.mobile.x,y:n.mobile.y} : null,
      lore:Array.isArray(n.lore) ? [...new Set(n.lore.filter(id => loreIds.has(id)))] : [],
      lines:lines.map(l => ({ id:l.id, speaker:string(l.speaker), text:string(l.text) })) };
  });
  const nodeChapters=new Map(), firstNode=new Map();
  for(const n of safe.nodes){nodeChapters.set(n.id,n.chapter);if(!firstNode.has(n.chapter))firstNode.set(n.chapter,n.id);}
  safe.edges = input.edges.map(e => {
    if (!nodeChapters.has(e.from) || !nodeChapters.has(e.to)) throw new Error('В файле есть связь с отсутствующим узлом.');
    const rules=Array.isArray(e.rules)?e.rules.map(r=>({
      kind:r?.kind==='node'?'node':'edge',ref:string(r?.ref),seen:r?.seen!==false
    })):[];
    const edge={id:e.id,from:e.from,to:e.to,label:string(e.label),rules,ruleMode:e.ruleMode==='any'?'any':'all'};
    if(e.ports) {
      const ports={};
      for(const layout of ['wide','narrow']){
        const pair=e.ports[layout];
        if(Array.isArray(pair)&&pair.length===2&&pair.every(side=>SIDES.includes(side)))ports[layout]=pair;
      }
      if(Object.keys(ports).length)edge.ports=ports;
    }
    return edge;
  });
  safe.chapters.forEach(c => {if(nodeChapters.get(c.start)!==c.id)c.start=firstNode.get(c.id)||null;});
  return safe;
}

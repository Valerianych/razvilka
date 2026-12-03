function roomDocument(p) {
  return validateProject({...p,id:'shared-story'});
}
const sameVersion = (left,right) => JSON.stringify(left) === JSON.stringify(right);

function mergeRoomText(base, local, remote) {
  function edit(next) {
    let first=0, end=base.length, tail=next.length;
    while(first<end && first<tail && base[first]===next[first])first++;
    while(end>first && tail>first && base[end-1]===next[tail-1]){end--;tail--;}
    return {first,end,value:next.slice(first,tail)};
  }
  const [a,b]=[edit(local),edit(remote)].sort((x,y)=>x.first-y.first);
  if(a.first===b.first || a.end>b.first)return undefined;
  return base.slice(0,a.first)+a.value+base.slice(a.end,b.first)+b.value+base.slice(b.end);
}

// Each browser compares its local draft with the exact revision it last saw.
// Stable IDs let separate scenes, edges and dialogue lines merge independently.
function mergeRoomProjects(base, local, remote, decisions={}) {
  const graphKey=JSON.stringify(['$graph']);
  if(Object.hasOwn(decisions,graphKey))return {project:roomDocument(decisions[graphKey]==='mine'?local:remote),conflicts:[]};
  const conflicts=[];
  function conflict(path, mine, theirs) {
    const key=JSON.stringify(path);
    if(!Object.hasOwn(decisions,key))conflicts.push({key,path,mine,theirs});
    return decisions[key]==='mine'?mine:theirs;
  }
  function field(path,b,l,r) {
    if(sameVersion(l,r)||sameVersion(l,b))return r;
    if(sameVersion(r,b))return l;
    if(l===undefined || r===undefined || b===undefined)return conflict(path,l,r);
    const key=path.at(-1);
    if(Array.isArray(b)&&Array.isArray(l)&&Array.isArray(r)){
      if(path.length===1||key==='lines'){
        const maps=[b,l,r].map(items=>new Map(items.map(item=>[item.id,item])));
        const order=new Set([...maps[2].keys(),...maps[1].keys()]);
        const merged=[];
        for(const id of order){
          const value=field([...path,id],...maps.map(m=>m.get(id)));
          if(value!==undefined)merged.push(value);
        }
        return merged;
      }
      if(key==='lore'){
        const before=new Set(b), mine=new Set(l), theirs=new Set(r);
        return [...new Set([...r,...l])].filter(id=>!before.has(id)||mine.has(id)&&theirs.has(id));
      }
    } else if(b && l && r && [b,l,r].every(x=>typeof x==='object'&&!Array.isArray(x))){
      const result=Object.create(null);
      for(const name of new Set([...Object.keys(r),...Object.keys(l),...Object.keys(b)])){
        const value=field([...path,name],b[name],l[name],r[name]);
        if(value!==undefined)result[name]=value;
      }
      return result;
    } else if(['title','genre','description','label','speaker','text'].includes(key) && [b,l,r].every(v=>typeof v==='string')){
      const combined=mergeRoomText(b,l,r);
      if(combined!==undefined)return combined;
    }
    return conflict(path,l,r);
  }
  let merged=field([],base,local,remote);
  try {
    merged=roomDocument(merged);
  } catch {
    // Deleting a scene while a collaborator connects a new edge to it spans
    // multiple records. Offer two complete, valid graphs in this case.
    conflicts.length=0;
    merged=conflict(['$graph'],local,remote);
  }
  const used=new Set();
  let next=merged.nodes.reduce((max,n)=>Math.max(max,n.no),0);
  for(const node of merged.nodes){
    if(used.has(node.no))node.no=++next;
    used.add(node.no);
  }
  return {project:merged,conflicts};
}
function conflictLabel(path, local, remote) {
  const sections={nodes:'Сцена',edges:'Переход',lore:'Лор',chapters:'Глава'};
  const names={title:'Название',text:'Реплика',speaker:'Кто говорит',description:'Описание',label:'Подпись',start:'Начало главы',type:'Тип',rules:'Условия',ruleMode:'Сочетание условий',lore:'Связанный лор',from:'Откуда',to:'Куда',lines:'Реплики',x:'Положение по горизонтали',y:'Положение по вертикали',genre:'Жанр',mobile:'Положение на телефоне'};
  if(path[0]==='$graph')return 'Сцены и связи проекта';
  if(path.length<2)return names[path[0]]||'Проект';
  const [group,id]=path;
  const item=[...(local[group]||[]),...(remote[group]||[])].find(v=>v.id===id);
  const title=item?.title||item?.label||sections[group]||'Запись';
  return title+(path.length>2?' · '+(names[path.at(-1)]||names[path[2]]||'Запись'):'');
}
function conflictText(value) {
  if(value===undefined)return 'Удалено';
  if(value===null)return 'Не задано';
  if(typeof value==='object'){
    if(value.chapters&&value.nodes)return value.title+' · '+nodeCount(value.nodes.length)+' · '+edgeCount(value.edges.length);
    return value.title||value.text||value.label||JSON.stringify(value);
  }
  return String(value)||'Пустое поле';
}

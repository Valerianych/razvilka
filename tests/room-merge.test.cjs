const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const client=fs.existsSync(path.join(root,'dist','format.js'))?path.join(root,'dist'):root;
const scope=vm.createContext({crypto:require('node:crypto').webcrypto});
for(const name of ['format.js','room-merge.js'])vm.runInContext(fs.readFileSync(path.join(client,name),'utf8'),scope);
const base=scope.roomDocument({id:'story',title:'Проект',chapters:[{id:'one',title:'Первая',start:'a'}],nodes:[
  {id:'a',chapter:'one',no:1,type:'scene',title:'Встреча',x:0,y:0,description:'Мира вышла к мосту.'}
],edges:[],lore:[]});

test('separate edits to one scene survive a stale revision',()=>{
  const a=structuredClone(base), b=structuredClone(base);
  a.nodes[0].title='Письмо';b.nodes[0].description='Утро';
  const merged=scope.mergeRoomProjects(base,a,b);
  assert.equal(merged.conflicts.length,0);
  assert.equal(merged.project.nodes[0].title,'Письмо');
  assert.equal(merged.project.nodes[0].description,'Утро');
});
test('text merges disjoint ranges and exposes overlapping edits for explicit resolution',()=>{
  const a=structuredClone(base), b=structuredClone(base);
  a.nodes[0].description='Утром Мира вышла к мосту.';
  b.nodes[0].description='Мира вышла к реке.';
  assert.equal(scope.mergeRoomProjects(base,a,b).project.nodes[0].description,'Утром Мира вышла к реке.');
  a.nodes[0].title='Побег';b.nodes[0].title='Арест';
  const first=scope.mergeRoomProjects(base,a,b);
  assert.equal(first.conflicts.length,1);
  const picked=scope.mergeRoomProjects(base,a,b,{[first.conflicts[0].key]:'mine'});
  assert.equal(picked.conflicts.length,0);assert.equal(picked.project.nodes[0].title,'Побег');
});
test('simultaneous new scenes keep their IDs and receive distinct display numbers',()=>{
  const a=structuredClone(base),b=structuredClone(base);
  a.nodes.push({...a.nodes[0],id:'left',no:2});b.nodes.push({...b.nodes[0],id:'right',no:2});
  const merged=scope.mergeRoomProjects(base,a,b).project;
  assert.equal(merged.nodes.length,3);assert.equal(new Set(merged.nodes.map(n=>n.no)).size,3);
  assert.equal(a.nodes[1].no,2);assert.equal(b.nodes[1].no,2);
});
test('deleting a scene while someone connects it keeps both valid graphs available',()=>{
  const a=structuredClone(base),b=structuredClone(base);
  a.nodes=[];a.chapters[0].start=null;
  b.nodes.push({...b.nodes[0],id:'b',no:2});b.edges.push({id:'e',from:'a',to:'b',label:''});
  const merged=scope.mergeRoomProjects(base,a,b);
  assert.equal(merged.conflicts[0].path[0],'$graph');
  assert.equal(scope.mergeRoomProjects(base,a,b,{[merged.conflicts[0].key]:'theirs'}).project.edges.length,1);
});

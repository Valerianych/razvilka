import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const client=fs.existsSync(path.join(root,'dist','index.html'))?path.join(root,'dist'):root;
const read=file=>fs.readFileSync(path.join(client,file),'utf8').replace(/\r\n/g,'\n');
const html=read('index.html');
const tags=/  <script src="([^"?]+)(?:\?[^"]*)?" defer><\/script>\n/g;
const scripts=[...html.matchAll(tags)].map(m=>m[1]);
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.webp':'image/webp','.svg':'image/svg+xml'};
const images=fs.readdirSync(path.join(client,'assets')).map(name=>'assets/'+name);
function dataURL(file) {
  return 'data:'+mime[path.extname(file)]+';base64,'+fs.readFileSync(path.join(client,file)).toString('base64');
}
if(process.argv[2]==='--offline'){
  if(!process.argv[3])throw new Error('Provide an output HTML path.');
  const css=read('style.css').replace(/url\("(assets\/[^"]+)"\)/g,(_,file)=>'url("'+dataURL(file)+'")');
  const blocks=scripts.map(file=>'<script>\n'+read(file).replaceAll('</script','<\\/script')+'\n</script>').join('\n');
  const output=html.replace(/  <link rel="stylesheet" href="style\.css[^"]*">/,()=>'<style>\n'+css+'\n</style>')
    .replace(/(src|href)="(assets\/[^"]+)"/g,(_,attr,file)=>attr+'="'+dataURL(file)+'"')
    .replace(tags,'').replace('</body>',()=>blocks+'\n</body>');
  fs.writeFileSync(path.resolve(process.argv[3]),output);
} else {
  const entries=['index.html','style.css',...scripts,...images].map(file=>{
    const ext=path.extname(file), binary=ext==='.webp';
    return ['/'+file,[mime[ext],binary?fs.readFileSync(path.join(client,file)).toString('base64'):read(file),binary]];
  });
  const dir=path.join(root,'dist','server');
  fs.mkdirSync(dir,{recursive:true});
  const api=fs.readFileSync(path.join(root,'server','room-worker.mjs'),'utf8');
  fs.writeFileSync(path.join(dir,'index.js'),'const siteAssets=new Map('+JSON.stringify(entries)+');\n'+read('format.js')+'\n'+api);
}

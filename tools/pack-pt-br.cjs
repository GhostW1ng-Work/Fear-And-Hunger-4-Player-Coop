'use strict';
// Build a text-only localization from the credited Portuguese translation.
const fs=require('fs'),path=require('path'),zlib=require('zlib');
const input=process.argv[2];
const files={};
function page(p){
 const list=[];
 for(const c of p.list){
  const {code,indent,parameters:a}=c;
  if([101,102,105,320,324,325,401,402,405].includes(code)){
   const parameters=code===101?[a[0],a[1],a[2],a[3]]:code===105?[]:code===102?[a[0]]:a.slice(0,2);
   list.push({code,indent,parameters});
  }else list.push({code,indent});
 }
 return {list};
}
function record(r){
 if(!r)return null;
 if(r.pages)return {id:r.id,pages:r.pages.map(page)};
 if(r.list)return Object.assign({id:r.id},page(r));
 const out={id:r.id};
 for(const key of ['name','nickname','description','profile','message1','message2','message3','message4'])
  if(r[key])out[key]=r[key];
 return out;
}
for(const name of fs.readdirSync(input)){
 if(!/^(Map\d+|Actors|Armors|Classes|CommonEvents|Enemies|Items|Skills|States|System|Troops|Weapons)\.json$/.test(name))continue;
 const obj=JSON.parse(fs.readFileSync(path.join(input,name),'utf8').replace(/^\uFEFF/,''));
 if(name==='System.json'){
  const {terms,currencyUnit,elements,armorTypes,weaponTypes,equipTypes,skillTypes}=obj;
  files[name]={terms,currencyUnit,elements,armorTypes,weaponTypes,equipTypes,skillTypes};
 }else files[name]=obj.events?{displayName:obj.displayName,events:obj.events.map(record)}:obj.map(record);
}
if(Object.keys(files).filter(n=>/^Map\d+\.json$/.test(n)).length!==179)throw Error('Expected 179 maps');
fs.writeFileSync(path.join(__dirname,'../extras/termina-pt-br.json'),JSON.stringify({
 author:'JPpraVC, Yogui, A772267, Sombra, @besouronarrando.bsky.social',
 source:'https://www.nexusmods.com/fearandhunger2termina/mods/88',
 version:'1.0',text:zlib.gzipSync(JSON.stringify(files)).toString('base64')}));



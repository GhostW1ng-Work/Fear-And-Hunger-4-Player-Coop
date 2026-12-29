const fs=require('fs'),path=require('path'),assert=require('assert')
const src=fs.readFileSync(path.join(process.argv[2]||path.resolve(__dirname,'../plugins'),'LocalCoop_Net.js'),'utf8')
function cut(a,b){
 const start=src.indexOf(a),end=src.indexOf(b,start)
 assert(start>=0&&end>start)
 return src.slice(start,end)
}
const reject=new Function('window','Net','coop','banner','msg',cut('function rejectJoin(', 'function helloProblem(')+'\nrejectJoin(msg)')
for(const [lang,expected] of [['fr','fr'],['el','el'],['en','en'],['ru',null],['../xx',null],['__proto__',null],['it',null]]){
 let chosen=null
 const net={active:false}
 reject({$coopGamePacks:{en:'',fr:'builtin',el:'custom'},$coopGameLang:'it'},net,{setGameLanguage:l=>{chosen=l}},()=>{},{lang,reason:'Different game language: test'})
 assert.equal(chosen,expected)
 if(lang==='ru')assert.match(net.rejected,/not translated/)
}
const run=new Function('Net','STEP_MS','runFrame',cut('function framesWaiting()', 'const _SceneManager_updateMain')+'\ncatchUpFrames()')
for(const [delay,expected] of [['auto',2],[18,13]]){
 const n={role:'join',active:true,delay:18,ping:80,config:{delay},frames:{},frame:0}
 for(let i=0;i<13;i++)n.frames[i]=true
 for(let i=0;i<60;i++)run(n,1000/60,()=>{delete n.frames[n.frame++]})
 assert.equal(Object.keys(n.frames).length,expected)
}
console.log('Game language selection and automatic vs manual buffer recovery passed')

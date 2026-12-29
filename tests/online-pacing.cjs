const fs=require('fs'),assert=require('assert')
function simulate(root,rtt,ping,jitter,manual='auto',pause=0,clientFPS=60){
const code=fs.readFileSync(root+'/LocalCoop_Net.js','utf8')
function cut(start,end){const a=code.indexOf(start),b=code.indexOf(end,a);assert(a>=0&&b>a,start);return code.slice(a,b)}
let t=1,q=[[],[]],traces=[[],[]],seed=314,stalls=0
function pc(i){
const N={role:i?'join':'host',active:true,frame:0,frames:{},delay:3,ping,pings:[ping],peers:[{player:2,inSession:true,pings:[ping]}],clockAcc:0,clockLast:0,config:{delay:manual},inputs:{},nextBuild:0,players:[1,2],lost:{},waitSince:{},late:{},stalledLog:{},pendingEvents:[],ownHashes:{}}
function send(socket,msg){
let queue=q[1-i]
let at=t+rtt/2+jitter*((seed=seed*16807%2147483647)/2147483647-.5)
queue.push([Math.max(at,queue.length?queue[queue.length-1][0]:0),msg])
}
let src=`const SceneManager={renderScene(){},requestUpdate(){}},coop={actions:[]},prof={};
function updateLobby(){} function myReadySeq(){return 1} function myBattleReady(){return 1} function localBits(){return Net.frame%7}
function netStep(pkt){if(pkt.f!==Net.frame)throw Error('order');trace.push(pkt.a.join(','));sendLocalInput();Net.frame++}
`+cut('const DEFAULT_DELAY','const COLOR_NET')+cut('function sendInput(', '// ---- quien')+cut('function worstPing','// un cuadro de juego')+cut('function runFrame()', '// cada escena nueva')+cut('function hostStoreInput(', 'function hostAfterStep(')+`
if(typeof resetPacing==='function')resetPacing()
Net.delay=targetDelay()
for(let f=0;f<Net.delay;f++)sendInput(f,0)
return {N:Net,step:()=>SceneManager.updateMain(),receive:m=>m.t==='fr'?Net.frames[m.f]=m:hostStoreInput(m.f,2,m.b,m.rs,m.br)}`
return new Function('Net','send','performance','trace','battleLog',src)(N,send,{now:()=>t},traces[i],()=>stalls++)
}
let pcs=[pc(0),pc(1)],next=[1,1],start
for(;t<=30000;t++){
if(t===20000)start=pcs[0].N.frame
pcs.forEach((p,i)=>{
if(i&&t>=5000&&t<5000+pause)return
while(q[i].length&&q[i][0][0]<=t)p.receive(q[i].shift()[1])
if(next[i]<=t){p.step();next[i]=Math.max(t-1,next[i])+1000/(i?clientFPS:75)}
})
}
let n=Math.min(...traces.map(a=>a.length))
assert.deepStrictEqual(traces[0].slice(0,n),traces[1].slice(0,n))
if(manual!=='auto')assert.equal(pcs[1].N.delay,manual)
return [(pcs[0].N.frame-start)/10,pcs[1].N.delay,stalls,pcs[0].N.frame-pcs[1].N.frame]
}
for(const args of [[10,10,0],[120,15,10],[120,120,65],[65,65,45,'auto',1500],[45,45,10,5],[130,130,45,'auto',0,40],[180,50,20],[80,80,10,'auto',15000]]){
let after=simulate(process.argv[2]||require('path').join(__dirname,'../plugins'),...args)
console.log(args.join('/'),after.join(' '))
assert(after[0]>=59&&after[0]<=61)
assert(Math.abs(after[3])<=20)
if(!args[4])assert.equal(after[2],0)
}


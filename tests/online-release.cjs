const vm=require('vm'),fs=require('fs'),assert=require('assert')
const dir=require('path').join(process.env.TERMINA_GAME,'js')+'/'
let core=fs.readFileSync(dir+'rpg_core.js','utf8')
for(const root of [process.argv[2]+'/www/js/plugins/']){
const keys=[];const c={console,PluginManager:{parameters(){return {}}},Input:{keyMapper:{},_currentState:{},clear(){this._currentState={}}},navigator:{},document:{addEventListener(){}},addEventListener(name,fn){if(name==='keydown')keys.push(fn)},setInterval(){},setTimeout(){},location:{href:'file:///game/index.html'},performance}
c.window=c
const plugins=['LookOutsideOnline','LocalCoop_FearHunger','LocalCoop_Net','LocalCoop_QuickSave']
c.process={mainModule:{filename:require('path').resolve(root,'../../index.html')}}
c.require=name=>{
if(name==='fs')return {existsSync:fs.existsSync}
if(name==='path'||name==='zlib')return require(name)
return {}
}
c.XMLHttpRequest=function(){}
c.$plugins=[]
c.PluginManager.setup=list=>assert.deepStrictEqual(Array.from(list,p=>p.name),plugins)
for(let name of ['rpg_core','rpg_objects','rpg_managers','rpg_windows','rpg_sprites','rpg_scenes']){
for(let [,key] of fs.readFileSync(dir+name+'.js','utf8').matchAll(/^function (\w+)\(/gm))if(!c[key])c[key]=function(){}
}
vm.createContext(c)
vm.runInContext(core.match(/Input\._onKeyUp = function[\s\S]*?\n};/)[0],c)
function run(file){let code=fs.readFileSync((root)+file+'.js','utf8');vm.runInContext(code,c,{filename:file,timeout:2000})}
run('../main')
run('../main')
assert.equal(c.$coopHasRu,false)
c.ConfigManager.applyData=function(){}
c.ConfigManager.makeData=()=>({})
c.Bitmap.prototype.radialgradientFillRect=function(){}
c.Bitmap.prototype.radialgradientFillRect2=function(){}
let directPads=0
c.Input._updateGamepadState=()=>directPads++
c.Input._onKeyDown=function(){}
c.Scene_Map.prototype.update=function(){}
c.DataManager.extractSaveContents=function(){}
run('LookOutsideOnline')
const p=c.CoopLocal;assert.equal(p.version,'1.9.15')
for(let [k,v] of Object.entries({shared:0,p1:2,p2:3,p3:4,p4:5})){p.setCamera(k);assert.equal(p.mode(),v)}
p.setCamera('split')
if(root!=='original/')assert.equal(p.mode(),5)
c.Input._currentState.down=true
p.injectAction(2,'up',false)
console.log(root,'P1 down after P2 release:',!!c.Input._currentState.down)
assert.equal(!!c.Input._currentState.down,true)
c.$gamePlayer2={}
c.Input._currentState.down=true
p.injectAction(2,'up',false)
assert.equal(c.Input._currentState.down,true)
c.$gamePlayer2=null
c.Input._onKeyUp({keyCode:0})
assert(!c.Input._currentState.down)
const updateSeats=c.Scene_Map.prototype.update
run('LocalCoop_FearHunger')
run('LocalCoop_Net')
assert.equal(typeof c.CoopNet.open,'function')
run('LocalCoop_QuickSave')
assert.equal(typeof c.SceneManager.updateMain,'function')
const rows=fs.readFileSync(require('path').join(__dirname,'online-languages.txt'),'utf8').trim().split(/\r?\n/).map(x=>x.split('|'))
for(const row of rows){
 c.ConfigManager.applyData({coopSettings:{uiLanguage:row[0]}})
 assert.equal(c.ConfigManager.makeData().coopSettings.uiLanguage,row[0])
 for(let i=2;i<row.length;i++)assert.equal(p.menuText(rows[0][i]),row[i],row[0]+' '+rows[0][i])
 assert.equal(p.menuText('< On >'),'< '+row[13]+' >')
}
c.ConfigManager.applyData({coopSettings:{language:'ru'}})
assert.equal(p.menuText('Language'),'Язык')
assert.equal(Object.keys(c.$coopLanguages).length,24)
console.log('24 menu languages verified')
c.ConfigManager.applyData({coopSettings:{localCoop:true,gamepads:true,autoRejoin:true}})
for(const k of ['localCoop','gamepads','p3Keys','autoRejoin'])assert.equal(p.setting(k),undefined)
const scene=c.SceneManager._scene=new c.Scene_Map()
scene.coopUpdateParked=()=>{}
let restores=0,joins=0
scene.coopRestoreSession=()=>restores++
scene.coopBeginJoin=()=>joins++
c.$gameParty={leader:()=>({})}
c.$gameSystem={_coopSession:{players:[2,3,4]}}
c.DataManager.extractSaveContents({})
for(const [keyCode,code] of [[88,'KeyX'],[85,'KeyU'],[96,'Numpad0'],[13,'Enter']])keys[0]({keyCode,code})
c.Input._updateGamepadState({index:1,buttons:Array(10).fill({pressed:true})})
updateSeats.call(scene)
assert.equal(directPads,1)
assert.equal(joins,0)
assert.equal(restores,0)
c.CoopNet.active=true
c.CoopNet.players=[1,2]
p.forceRestore([2],{2:4})
updateSeats.call(scene)
assert.equal(restores,1)
let remote=0
p.setPadCapture(()=>remote++)
c.Input._updateGamepadState({index:1})
assert.equal(remote,1)
assert.equal(directPads,1)
console.log('Local join, old save, host restore and controller routing verified')
}



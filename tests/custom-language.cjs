const fs=require('fs'),vm=require('vm'),path=require('path'),os=require('os'),assert=require('assert')
const src=process.argv[2]?path.resolve(process.argv[2],'www/js'):path.resolve(__dirname,'../extras')
const root=fs.mkdtempSync(path.join(os.tmpdir(),'coop-custom-'))
function save(f,o){
 const file=path.join(root,f)
 fs.mkdirSync(path.dirname(file),{recursive:true})
 fs.writeFileSync(file,JSON.stringify(o))
}
const base={gameTitle:'Fear & Hunger 2: TERMINA',switches:[null],variables:[null],terms:{commands:Array(19).fill('New Game')}}
function boot(){
 const c={console,process:{mainModule:{filename:path.join(root,'index.html')}},require:n=>n.endsWith('coop_languages.js')?require(path.join(src,'coop_languages.js')):require(n),navigator:{language:'en'},XMLHttpRequest:function(){},PluginManager:{setup(){}},$plugins:[]}
 c.window=c;c.XMLHttpRequest.prototype.open=(m,u)=>u
 vm.runInNewContext(fs.readFileSync(path.join(src,'main.js'),'utf8'),c)
 return c
}
try{
 save('data/System.json',base)
 save('data/Items.json',[null,{id:1,name:'Map',price:2}])
 base.terms.commands[18]='Νέο παιχνίδι'
 const dir='translations/el-termina/'
 save(dir+'data/System.json',base)
 save(dir+'data/Items.json',[null,{id:1,name:'Χάρτης',price:100}])
 save(dir+'language.json',{name:'Ελληνικά'})
 save('translations/bg-fh1/data/System.json',base)
 fs.writeFileSync(path.join(root,'coop_lang.txt'),'el')
 const c=boot()
 assert.equal(c.$coopGameLang,'el')
 assert.equal(c.$coopCustom.el.name,'Ελληνικά')
 assert(!c.$coopGamePacks.bg)
 const read=n=>JSON.parse(fs.readFileSync(path.join(root,c.$coopLangDir,'data',n+'.json'),'utf8'))
 assert.equal(read('System').terms.commands[18],'Νέο παιχνίδι')
 assert.deepStrictEqual(read('Items')[1],{id:1,name:'Χάρτης',price:2})
 assert.equal(boot().$coopPackId,c.$coopPackId)
 base.terms.commands[18]='Δοκιμή'
 save(dir+'data/System.json',base)
 assert.notEqual(boot().$coopPackId,c.$coopPackId)
 fs.renameSync(path.join(root,dir),path.join(root,'disabled'))
 assert.equal(boot().$coopGameLang,'en')
 console.log('Custom name, game filter, partial translation, updates and removal passed')
}finally{fs.rmSync(root,{recursive:true,force:true})}

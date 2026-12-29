'use strict';
const fs=require('fs'),assert=require('assert'),path=require('path'),os=require('os');
const manager=require(process.argv[2] ? path.resolve(process.argv[2],'www/js/coop_languages.js') : '../extras/coop_languages.js');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'coop-text-'));
for(const dir of ['data','lang','translated'])fs.mkdirSync(path.join(root,dir));
function save(dir,name,data){
    fs.writeFileSync(path.join(root,dir,name+'.json'),JSON.stringify(data));
}
function scene(text,script){
    const list=[];
    for(const line of text){
        list.push({code:101,indent:0,parameters:['',0,0,2]},{code:401,indent:0,parameters:[line]});
    }
    list.push({code:355,indent:0,parameters:[script]});
    return {events:[null,{id:1,pages:[{list}]}]};
}
try{
    for(const folder of ['data','translated'])save(folder,'System',{variables:[null],switches:[null],gameTitle:folder});
    save('data','Map001',scene(['One'],'original'));
    save('translated','Map001',scene(['Un','Deux'],'foreign'));
    save('translated','Items',[null,{id:1,name:'Objet',price:1}]);
    save('data','Items',[null,{id:1,name:'Item',price:100}]);
    const source=path.join(root,'translated');
    const result=manager.importData(root,'termina','fr',source);
    assert.strictEqual(result.lines,2);
    const read=name=>JSON.parse(fs.readFileSync(path.join(root,'lang/fr-termina/data',name+'.json'),'utf8'));
    assert.strictEqual(read('System').gameTitle,'data');
    assert.deepStrictEqual(read('Map001'),scene(['Un','Deux'],'original'));
    assert.deepStrictEqual(read('Items')[1],{id:1,name:'Objet',price:100});
    assert.throws(()=>manager.importData(root,'termina','fr',source),/Already installed/);
    assert.throws(()=>manager.importData(root,'termina','../fr',source),/Invalid language/);
    save('translated','System',{variables:[],switches:[]});
    assert.throws(()=>manager.importData(root,'termina','de',source),/Wrong game/);
    assert.throws(()=>manager.installRange(root,'termina','ko',Buffer.from('bad')),/checksum/);
    assert.deepStrictEqual(fs.readdirSync(path.join(root,'lang')),['fr-termina']);
    console.log('Text import, unchanged commands, checksums and version checks passed');
}finally{
    fs.rmSync(root,{recursive:true,force:true});
}

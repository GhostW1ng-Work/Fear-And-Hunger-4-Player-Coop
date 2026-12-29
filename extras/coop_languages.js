'use strict';
const fs=require('fs'), path=require('path'), crypto=require('crypto');
function readZip(b,visit){
    const u=i=>b.readUInt16LE(i), d=i=>b.readUInt32LE(i);
    let end=b.lastIndexOf(Buffer.from('504b0506','hex'));
    if(end<0) throw Error('Invalid ZIP');
    let p=d(end+16);
    for(let i=0;i<u(end+10);i++){
        if(d(p)!==0x02014b50) throw Error('Invalid directory');
        const name=b.toString('utf8',p+46,p+46+u(p+28)).replace(/\\/g,'/');
        const h=d(p+42), start=h+30+u(h+26)+u(h+28);
        visit(name,()=>{
            const data=b.slice(start,start+d(p+20));
            return (u(p+10)===0?data:require('zlib').inflateRawSync(data)).toString('utf8').replace(/^\uFEFF/,'');
        });
        p+=46+u(p+28)+u(p+30)+u(p+32);
    }
}
const catalog = {
    "termina": {
        "ja": [
            "https://github.com/Golbeza-T/Fear-and-Hunger-2-JPMOD/releases/download/Fear-and-Hunger-2-JPMOD/FaH2.Japanese.MOD.-.20261113.-.v0991.zip",
            "ca8fef3bc8588e79dcaf45f68779c92bf2ffd1cc8f8821e8b8c86f0ce9246ac7",
            193
        ]
    },
    "fh1": {
        "ja": [
            "https://raw.githubusercontent.com/yktwhowaswho/fear-and-hunger-japanese-translation-fm/eec35621a9cb8d5c3a796d40c7305b2517e64c38/Fear%20%26%20Hunger_JP_v1.0.zip",
            "d4e0ccccf49462e960a93443ccc0f3354dddc5eed84a585faa2b3d47ca0b554a",
            183
        ],
        "ar": [
            "https://raw.githubusercontent.com/whoismelv1/Fear-and-Hunger-Arabic-Translation/9b2584a6e35a0d68815efe994dc3223aa0cc019a/Fear%20Hunger%20Arabic%20By%20Melv.zip",
            "5458b23ca561c5939eb18009d8b1965767e4e9ba997b709af00a68db0ec33b1f",
            183
        ],
        "ca": [
            "https://codeload.github.com/ksois/FyH-Catalan/zip/758e87c38deb93a88d648edc1ad92b35b23ef440",
            "8285780de18bc64700edadceeccce53accadf26aac2f039693839ac623ac80cb",
            163
        ]
    }
};

function install(base,game,code,bytes){
    const spec=catalog[game][code];
    if(crypto.createHash('sha256').update(bytes).digest('hex')!==spec[1]) throw Error('Unexpected archive checksum');
    const root=path.join(base,'lang'), dest=path.join(root,code+'-'+game);
    if(fs.existsSync(dest)) throw Error('Folder already exists: '+dest);
    const mine=JSON.parse(fs.readFileSync(path.join(base,'data','System.json'),'utf8').replace(/^\uFEFF/,''));
    const tmp=fs.mkdtempSync(path.join(root,'.download-')), data=path.join(tmp,'data');
    const written=[];
    try{
        fs.mkdirSync(data);
        readZip(bytes,(name,read)=>{
            const m=/\/data\/([A-Za-z0-9_]+\.json)$/.exec(name);
            if(!m) return;
            let raw=read();
            // v0.991 has one malformed continuation at the end of a message.
            if(game==='termina' && code==='ja' && m[1]==='Map002.json')
                raw=raw.replace('"parameters":[},{"code":0','"parameters":[""]},{"code":0');
            // Some translations localized resource IDs inside event commands.
            if(code==='ar'){
                const assets={'افتح3':'Open3','افتح2':'Open2','طفل_شيطان':'demon_child',
                    'زواج_اللحم1':'marriage_of_flesh1','زواج_اللحم2':'marriage_of_flesh2',
                    'مرتزق_ثوب_الغول':'mercenary_ghouldress','مرتزق_ثوب_الحارس':'mercenary_guarddress',
                    'ثوب_الكاهن':'priestdress'};
                raw=raw.replace(new RegExp('"('+Object.keys(assets).join('|')+')"','g'),
                    (full,key)=>JSON.stringify(assets[key]));
            }
            if(code==='ja' && game==='termina'){
                const sprites={'傭兵':'mercenary','傭兵3':'mercenary3','ナイト3':'knight3',
                    'キャプテン3':'captain3','アウトランダー3':'outlander3','プリーストドレス2':'priestdress2'};
                raw=raw.replace(/setCharacterImage\(\\"([^"\\]+)\\"/g,(full,key)=>
                    Object.prototype.hasOwnProperty.call(sprites,key)?full.replace(key,sprites[key]):full);
            }
            const obj=JSON.parse(raw);
            if(m[1]==='System.json'){
                if(obj.variables.length!==mine.variables.length ||
                   (obj.switches.length!==mine.switches.length &&
                    !(code==='ja' && game==='fh1' && obj.switches.length===3641 && mine.switches.length===3601)))
                    throw Error('Incompatible game version');
                obj.gameTitle=mine.gameTitle;
                raw=JSON.stringify(obj);
            }
            const file=path.join(data,m[1]);
            fs.writeFileSync(file,raw,{flag:'wx'});
            written.push(file);
        });
        if(written.length!==spec[2] || !fs.existsSync(path.join(data,'System.json'))) throw Error('Incomplete translation');
        fs.renameSync(tmp,dest);
    }catch(err){
        written.forEach(f=>fs.unlinkSync(f));
        if(fs.existsSync(data)) fs.rmdirSync(data);
        fs.rmdirSync(tmp);
        throw err;
    }
}
// Older NW.js builds may block cross-origin requests from file URLs.
function retry(url,redirects,range){
    return new Promise((resolve,reject)=>{
        const headers={'User-Agent':'Fear-Hunger-Coop'};
        if(range)headers.Range=range;
        const req=require('https').get(url,{headers},res=>{
            res.on('error',reject);
            res.on('aborted',()=>reject(Error('Interrupted download')));
            const next=res.headers.location;
            if(res.statusCode!==(range?206:200)){
                res.removeAllListeners("aborted");
                res.removeAllListeners("error");
                res.on("error",()=>{});
                res.destroy();
                if(redirects && next && /^https:\/\//i.test(next) && res.statusCode>=300 && res.statusCode<400)
                    return resolve(retry(next,redirects-1,range));
                return reject(Error('Translation HTTP '+res.statusCode));
            }
            let size=0;
            const chunks=[];
            res.on('data',chunk=>{
                size+=chunk.length;
                if(size>40000000){reject(Error('Archive too large'));res.destroy();return;}
                chunks.push(chunk);
            });
            res.on('end',()=>resolve(Buffer.concat(chunks)));
        });
        req.setTimeout(60000,()=>{req.abort();reject(Error('Download timed out'));});
        req.on('error',reject);
    });
}
function download(base,game,code,XHR,done,progress){
    if(game==="fh1" && code==="es")return spanish(base,url=>retry(url,2),progress).then(result=>done(null,result),done);
    const spec=catalog[game][code];
    if(spec[3])return retry(spec[0],4,spec[3]).then(b=>installRange(base,game,code,b)).then(result=>done(null,result),done);
    const xhr=new XHR();
    xhr.open('GET',catalog[game][code][0],true);
    xhr.timeout=180000;
    xhr.responseType='arraybuffer';
    xhr.onerror=()=>retry(catalog[game][code][0],4)
        .then(bytes=>install(base,game,code,bytes)).then(()=>done(null),done);
    xhr.ontimeout=xhr.onabort=()=>done(Error('GitHub download failed'));
    xhr.onprogress=e=>{if(e.loaded>40000000) xhr.abort();};
    xhr.onload=()=>{
        try{
            if(xhr.status!==200) throw Error('HTTP '+xhr.status);
            install(base,game,code,Buffer.from(new Uint8Array(xhr.response)));
        }catch(e){done(e);return;}
        done(null);
    };
    xhr.send();
}

// External packs provide text only. Retain the player's event logic, resources and IDs.
const sources={
    termina:{es:47,'pt-br':88,fr:59,it:118,th:104,id:287,
        uk:'https://steamcommunity.com/sharedfiles/filedetails/?id=3008614282',
        ko:'https://222dragon.blogspot.com/2023/08/fear-191.html',
        tr:'https://sinnerclownceviri.net/konu/fear-hunger-2-termina-tuerkce-yama-emre.7569/',
        ar:'https://dedtype.com/localization-fear-and-hunger-2',
        vi:'https://canhcutteam.com/games/fear-hunger-2-termina/'},
    fh1:{'pt-br':143,fr:32,uk:43,th:17,
        it:'https://macuapo.itch.io/fear-hunger-traduzione-in-italiano',
        ko:'https://gall.dcinside.com/mgallery/board/view/?id=happypaintings&no=858',
        tr:'https://sinnerclownceviri.net/konu/fear-hunger-tuerkce-yama-swat.6196/'}
};
for(const game of Object.keys(sources)){
    for(const code of Object.keys(sources[game])){
        const id=sources[game][code];
        if(typeof id==='number') sources[game][code]='https://www.nexusmods.com/'+
            (game==='fh1'?'fearandhunger':'fearandhunger2termina')+'/mods/'+id;
    }
}
function mergeText(file,original,translated,stats){
    function text(a,b,key){
        if(typeof a[key]==='string' && typeof b[key]==='string' && b[key].trim() && a[key]!==b[key]){
            a[key]=b[key]; stats.fields++;
        }
    }
    function messages(page,other){
        if(!page || !other || !Array.isArray(other.list))return;
        const pick=list=>list.filter(c=>[101,102,105,320,324,325,402].indexOf(c.code)>=0);
        let a=pick(page.list), b=pick(other.list);
        // A translator can split one long speech into several text windows.
        // Match uninterrupted runs only, keeping all intervening game commands intact.
        function runs(list){
            const blocks=[];
            for(let i=0;i<list.length;i++){
                const first=list[i];
                if(first.code!==101)continue;
                const start=i, windows=[];
                do{
                    const lines=[];
                    while(list[i+1] && list[i+1].code===401)lines.push(list[++i].parameters[0]);
                    windows.push(lines);
                    if(!list[i+1] || list[i+1].code!==101 || list[i+1].indent!==first.indent ||
                       JSON.stringify(list[i+1].parameters)!==JSON.stringify(first.parameters))break;
                    i++;
                }while(true);
                blocks.push({start,end:i,windows,first});
            }
            return blocks;
        }
        if(a.length!==b.length){
            const left=runs(page.list),right=runs(other.list);
            const signature=list=>list.filter(c=>c.code!==401).map(c=>c.code+'-'+c.indent)
                .filter((v,i,all)=>!v.startsWith('101-') || all[i-1]!==v).join(',');
            if(left.length===right.length && signature(page.list)===signature(other.list) &&
               left.every((l,i)=>l.first.indent===right[i].first.indent &&
                   right[i].windows.every(w=>w.length && w.every(t=>typeof t==='string')))){
                for(let i=left.length-1;i>=0;i--){
                    const l=left[i],r=right[i];
                    if(l.windows.length===r.windows.length)continue;
                    const replacement=[];
                    r.windows.forEach(lines=>{
                        replacement.push({code:101,indent:l.first.indent,parameters:l.first.parameters.slice()});
                        lines.forEach(line=>replacement.push({code:401,indent:l.first.indent,parameters:[line]}));
                    });
                    page.list.splice(l.start,l.end-l.start+1,...replacement);
                }
                a=pick(page.list);
            }
        }


        if(a.length!==b.length || a.some((c,i)=>c.code!==b[i].code || c.indent!==b[i].indent)){
            stats.skipped++;return;
        }
        let index=0;
        // Only replace lines belonging to a matched Show Text or Scrolling Text.
        const groups=[];
        for(let i=0;i<other.list.length;i++){
            const c=other.list[i];
            if(c.code!==101 && c.code!==105)continue;
            const lines=[];
            while(other.list[i+1] && other.list[i+1].code===c.code+300)
                lines.push(other.list[++i].parameters[0]);
            groups.push(lines);
        }
        for(let i=0;i<a.length;i++){
            const x=a[i].parameters,y=b[i].parameters;
            if(a[i].code===102 && Array.isArray(y[0]) && x[0].length===y[0].length){
                x[0].forEach((v,k)=>text(x[0],y[0],k));
            }else if([320,324,325,402].indexOf(a[i].code)>=0 && x[0]===y[0])text(x,y,1);
        }
        const result=[];
        for(let i=0;i<page.list.length;i++){
            const c=page.list[i];
            result.push(c);
            if(c.code!==101 && c.code!==105)continue;
            const lines=groups[index++];
            if(!lines.length || !lines.every(s=>typeof s==='string') || !page.list[i+1] || page.list[i+1].code!==c.code+300)continue;
            while(page.list[i+1] && page.list[i+1].code===c.code+300)i++;
            lines.forEach(s=>result.push({code:c.code+300,indent:c.indent,parameters:[s]}));
            stats.lines+=lines.length;
        }
        page.list=result;
    }
    if(file==='System.json'){
        for(const key of ['currencyUnit'])text(original,translated,key);
        function terms(a,b){
            if(!a || !b || typeof b!=='object')return;
            Object.keys(a).forEach(k=>{
                if(typeof a[k]==='string')text(a,b,k);
                else terms(a[k],b[k]);
            });
        }
        for(const key of ['terms','elements','weaponTypes','armorTypes','equipTypes','skillTypes'])terms(original[key],translated[key]);
    }else{
        if(original.events)text(original,translated,'displayName');
        const records=original.events||original, other=translated.events||translated;
        if(!Array.isArray(records)||!Array.isArray(other))return;
        records.forEach((obj,i)=>{
            const src=other[i];
            if(!obj || !src || obj.id!==src.id)return;
            if(obj.pages && src.pages)obj.pages.forEach((p,n)=>messages(p,src.pages[n]));
            else if(obj.list)messages(obj,src);
            else for(const key of ['name','nickname','description','profile','message1','message2','message3','message4'])text(obj,src,key);
        });
    }
}
const parse=file=>JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
function importData(base,game,code,folder,cache){
    if(cache && !/^[0-9a-f]{24}$/.test(cache))throw Error('Invalid cache');
    if(!/^[a-z]{2,3}(-[a-z]{2})?$/.test(code) || ['en','ru'].includes(code))throw Error('Invalid language');
    const root=path.join(base,'lang'), dest=path.join(root,cache?'custom-'+game+'-'+code+'-'+cache:code+'-'+game);
    if(fs.existsSync(dest))throw Error('Already installed: '+dest);
    if(path.resolve(folder)===path.resolve(base,'data'))throw Error('Select the translation folder, not your game data.');
    const local=path.join(base,'data'), mine=parse(path.join(local,'System.json')), theirs=parse(path.join(folder,'System.json'));
    if(mine.variables.length!==theirs.variables.length || mine.switches.length!==theirs.switches.length)throw Error('Wrong game or version');
    const tmp=fs.mkdtempSync(path.join(root,'.import-')),data=path.join(tmp,'data');
    const stats={lines:0,fields:0,skipped:0,maps:0};
    fs.mkdirSync(data);
    try{
        for(const name of fs.readdirSync(local)){
            if(!/^(Map\d+|Actors|Armors|Classes|CommonEvents|Enemies|Items|Skills|States|System|Troops|Weapons)\.json$/.test(name))continue;
            const source=path.join(folder,name);
            if(!fs.existsSync(source))continue;
            if(fs.statSync(source).size>40000000)throw Error('Oversized file: '+name);
            const obj=parse(path.join(local,name));
            mergeText(name,obj,parse(source),stats);
            if(/^Map/.test(name))stats.maps++;
            fs.writeFileSync(path.join(data,name),JSON.stringify(obj));
        }
        if(!cache && (!stats.maps || !stats.lines))throw Error('No compatible map dialogue. Select System.json in the translated data folder.');
        fs.renameSync(tmp,dest);
        return stats;
    }catch(e){
        for(const f of fs.readdirSync(data))fs.unlinkSync(path.join(data,f));
        fs.rmdirSync(data);fs.rmdirSync(tmp);throw e;
    }
}


catalog.fh1.es=['https://raw.githubusercontent.com/Nahu995/Fear-Hunger-Proyecto-de-Traduccion/222155d080f4fb9405f00eccc62fa56cd5c60649/www/data/'];
const esHashes={
    "Actors.json": "efcd975881192b448ddaae8b12ae13812da61422c78cb4cfb56668f31467bd0b",
    "Armors.json": "2db383cd841065943c25087f8cfd84f092b8b9f403c25bf2bf1e85102d632408",
    "Classes.json": "2a972223ac8d4c00413527c6fbadc4b29decd1cab3b7c68dcddce7f2786bc9b3",
    "CommonEvents.json": "b9b06ce450f87060e5facffe3d60e9e911a995d60a9747128e59643df0369f34",
    "Enemies.json": "81a857cb5db1593f7ed307050357e62c8d33320599c0df8ee1d7ec52f5a1e042",
    "Items.json": "fd92441791ade610e8e5b19dd1ec4907b3e251c3770d0e7414155c5e8f95c083",
    "Map001.json": "c8d1ddc4a02956aafe3db24e81db8d041fff6d9bb0ac1b1298b09bd94e575814",
    "Map002.json": "f65c3f6d65e59ad12aa523dfe33827ed1675a6931796a41bef4472ec4b5860c6",
    "Map003.json": "efddea08b875bf5a0636b8685c15cec4ab7ba530354d4f177f62fff18c590916",
    "Map004.json": "7eb2f6b26aa01ba511241d5c6394ecf3478fe4483229d8a3f614829bed87e566",
    "Map005.json": "63638db05003bf3842bcd1865d227da8150abe8b45e5adf83fe9a45499950299",
    "Map006.json": "79f9c44765cfbb5e1aeee4b7121a078dae81ca8cf71e40242e33a3832b8a38e8",
    "Map007.json": "d914c7fd25ebd12b313ec662c4d01a6a709c49e9b2785f49057e0ab9171c3568",
    "Map008.json": "168a95f009a720a9714b77f206cdfcf2df7c3e487bf4eabaefa8f9ea7c313be0",
    "Map009.json": "dd9cef4a7dffa2f7cfbe4639136c93c13427caaa7396aeffec033f33c9269d30",
    "Map010.json": "03859131d48f4b13f20c0f6014e00ccf951a7efd55f97c564db0ee5174b840ef",
    "Map011.json": "9263717ae88ed70ecfe708f3b03c63f1b76141c0ee7d5803527e1f552f3f9704",
    "Map012.json": "fd01f489401d5c186dd2245aacc42d006105213a83c32bc761e2e75c3015c081",
    "Map013.json": "115dbf075f6f0a3490c46eb5da218aea9fd4d901b763a668c41a377c75ca0ab3",
    "Map014.json": "0d4500a4a7b5ba8f2667b7b8d8c323b210e4d9eb13c835a344c1ff60ee505389",
    "Map015.json": "f20b1df6b98a0b4399fd2b53c9dbf5504e1641ecad4f6e801ce8ca2b2100eedf",
    "Map016.json": "1ea8c35148cd3848786a3d8d2fe8eafca3d208b57b7330af01803b8d52be9dd5",
    "Map017.json": "18e0d548736bea0859d543879283cae50723f37238aed729760de59a2abaf195",
    "Map018.json": "d83b1e4e6ae4beb4055840ead7f717c2a1fe44e3d808dd7e760d3ab4e2a5042c",
    "Map019.json": "8df5c4b4cea18ecd106de367ebb4c1c50d7001f975e1efbe4820ef39ee9aa9cf",
    "Map020.json": "3d99564af402b041630290018d7d2c88e9af1e81b717ba691e0f644aedf01f35",
    "Map021.json": "6559046bcea576ab081c5b8257625199744966f54a43d3316f49cee6245a015c",
    "Map022.json": "35498eaf19817079cb6f6db587c4e64fbd0b1e547b7488de77d1310bf6803e83",
    "Map023.json": "12a9ec80a2685ce04cd637afeaf33b83fe744f133fd6e31a1821569cfbbbdcbc",
    "Map024.json": "f69abca1dac9a7a8da12741c5d3b11b7e79496de91e8d357c601f2e528ebf7c7",
    "Map025.json": "e2bd0b39787bcdc735ca39f925b3a05df8cb4653488920b8c45b374ff5d72a95",
    "Map026.json": "3afd6df08194553c8cc2bf977c7e0cad1b8da440a69e6cd9d9e8bb737c9cc1e3",
    "Map027.json": "0a999be029189797748d7fb5a8ef3b1cd6bc2e491d864bcc738b90460e9f23fd",
    "Map028.json": "f20b1df6b98a0b4399fd2b53c9dbf5504e1641ecad4f6e801ce8ca2b2100eedf",
    "Map029.json": "e703ee140478706e63c5b2a788a7f1da677cb9a12043e28ff96aa9f020cc1eb3",
    "Map030.json": "3c2a52b3dd1316c19901e10ae448fa96e853075d4c4997f1f523c30431b6e04b",
    "Map031.json": "21f9d3f301a26f78f0951eb4ef5efa94d968e33194c11b31ebafeca4faa8a6fc",
    "Map032.json": "6b48638bc7dda78a602eba669598198e3af08cc39d4065138ceb4b1e7920ca45",
    "Map037.json": "8d77f368a688245a09aee08427514cc1e07963cdc7f87527bed85672def51742",
    "Map038.json": "f5f15e572e5ce16f2f00645f3fde35e17badb4b644d6d5df679a20c94cc2e345",
    "Map039.json": "c42deb846550ecb0548b6da6828a349039790eb4001e1b583ecba435eb491fc2",
    "Map040.json": "e3d5cc6743a549136a00079c57759a656d2ea67ceccca714e4bb38b22e920c87",
    "Map044.json": "035907eec3dba30728260dbe76de873d25bde4d6ee0795958ca1b066cab54275",
    "Map045.json": "7947781e7c6abda96c511bf35d422122637b16ed29e3412babed167036cf8e25",
    "Map046.json": "b2876e5bd71322f419ca0a3fd385f9f98f93c5189285d338009bfbc30f6060f8",
    "Map050.json": "f20b1df6b98a0b4399fd2b53c9dbf5504e1641ecad4f6e801ce8ca2b2100eedf",
    "Map051.json": "5b482a6a202105400bcb6ae20b542412e8c831e358cb00ce499a54f733f80000",
    "Map053.json": "832cce5c83dd760049edf77e5c4acdb457939011c695209891c4280ba8a78981",
    "Map054.json": "4a1f1d31b2653d6a7aa8e9f346e5edfe37d31e0b2a1d0a9631420f973797e61a",
    "Map059.json": "36bfa45c711d16790b7a5743a87299f13ff322c2f488d6a113f85bad178ca25a",
    "Map060.json": "eb02f74cf34fafbbac00705530b092c1883f545c9a4cec853dbb6ac9e7cfaee6",
    "Map061.json": "25ca02156fba22e7036ad1d2148948b026464699342098d5212483b5d192da6d",
    "Map062.json": "89e1b2203fd60eed626e5a01e60a3021e6076c8c546633134aa9bf575629cb67",
    "Map063.json": "ef2b1b3f8aec974d4acf2d205f94dee800f8dbc9b66fe6bb75904e4409efdbac",
    "Map064.json": "94399b87eda5b82949b34bf32d9197dce7973ee5b0181cf3d113b6a4ab3ac39c",
    "Map065.json": "39f906368a93e6454320e0d69417c8595f1a2d7d0b4d3563bcf11d3007f342b7",
    "Map066.json": "44d437b5ac6beb3f073947335bfa7093588f0322afec8fff9bc52bb73603bcb0",
    "Map067.json": "5bbbefcb6d4c03892a8cda3d25b1367514a64d763353b350d5996bc03caae79d",
    "Map068.json": "7a0075ecc489755408ff6f6de3bf76eac1a608349ed8497ff00242f440560b71",
    "Map071.json": "22219565fe0282b19f6ada119b1e691d150e4a4254018471de6d2edce5e92a5e",
    "Map072.json": "a9622804e90021c4cf732c1417eb44b30959988b3f375ac030ca030468987190",
    "Map073.json": "0f4ee400d2cedd728f18438a4e600823cb1d6d28692d2353c3ac08c9ddc9821f",
    "Map074.json": "f7deb206c1d78f329bf201890155217c024b4bd651f1c6892ca92f8dfb57788e",
    "Map075.json": "20400756b7b1067ce0d2100f35ee2a8301836a2a63cae8f604f56aa97fe20fb6",
    "Map076.json": "d40744cdec0d0b7a47fd95de6f5c838d1727844c09f0c1bf244de1c156f98ad3",
    "Map077.json": "04fd94b100fbac023a386dbaa4f33520644650db0d8c55f0dbdd4e09812ce6a6",
    "Map078.json": "96c3f8ff9c517d343338a5604fa8b49e1e0f3e35b02032cd9e3e4b577f5159c9",
    "Map079.json": "73f131e06b4a107deaeff1f011bbdd95f64debdb9f50bfa274d0fb1a21ba46d8",
    "Map080.json": "cda72799467fcfa686f5ce25d5003ec19d9d3115655df0c05672a1832d01b3a6",
    "Map081.json": "65f304477026c78c73565d075b957ab1365f047f6e8ca65c70cf7e3879009e4b",
    "Map082.json": "a6bb5217327a22b2222093996837cda0c2843cc3046edb4402b6e67074d4ab9b",
    "Map083.json": "3b247d597b1591765d74e2dc814f4dd279f639fe3c37ae4b5484867b4f0d6c32",
    "Map084.json": "f7e4b122f815a40583dcee8cb9d2c47b45d2c0e46106a41d22e377b1e48f2301",
    "Map085.json": "7200b78a987b18f57e29e08b872ac0d753c8d51ade7e0e446d5de6534fae32b0",
    "Map086.json": "a29d54d8e4696406325587e2ad8ad97798d601cb445abdc057a4e5af3d566c52",
    "Map087.json": "12eb0449a373d1e32f2c04865c13a32384ed359a4253f0784813bebdccf02cf1",
    "Map088.json": "0893f869ba68e4f65ed129dd2b0b0e94ed6e2045357c0535deeb90814ec1a3a5",
    "Map089.json": "bdb1cfd0a52850b405e63bf92725190998a62e5f51b5596d13990328b735e8c5",
    "Map090.json": "56879e72c559b332f0fa25a7604e82587ad26d7038f7ef043944dd46193be359",
    "Map091.json": "aea883b1addfb5799dc3d8552d580acb175c1a084d15d1514dd441f0b30d6f90",
    "Map092.json": "2348e7db289e9d173de15196038839c92201b625a2f18ccf89481012363a1aa2",
    "Map093.json": "102be876659e9d8af62234903ccb61be276695997d2cb2446599a24ce2bcabd9",
    "Map094.json": "30058a1e7980518e8d42da273a2645b2d8d6a699f2857ff384954d8a6a78f8be",
    "Map095.json": "057a604d11564218f26e084f0f39c4c0ec3e1fc7af14560ef3086c756823c8a1",
    "Map096.json": "68838df9aa5b28ef30664b3eb33ba5791a5d8f39ea72d4740472f980621f6b1b",
    "Map097.json": "6d62cd26ec14ff72820dec6adce9b3794e8ddbbf3301ad4d25031221ef40a305",
    "Map098.json": "c8ceb4d413afe5dce82a47b460871a2084009e12b9600210eaff92f8ae2162c5",
    "Map099.json": "9d1fa36eaa13f50306dff30792b07c862eafc9221fde5dc6479ed871675a6e34",
    "Map100.json": "f5a9f855f70f807c3d7289dd740858275e298e2b11e0e050e7af07b0e81e2ec1",
    "Map101.json": "e06b99561d301794a99ab62198a0aae4e2e7f7729058cf0370de2d9bd9f5f5d9",
    "Map102.json": "ca8e983ed4390773c09edf90d575e5e0a54404ba718834fc34c999531ff87bd6",
    "Map103.json": "61a9ccd60b8bb60a4f3bffca3c7580cad6169a32551df824646e27f6c4845fa1",
    "Map104.json": "68bf669e482ac9c2d2ce3fe76d7a59b7c4341fd63226502dc6e0990e616f678e",
    "Map105.json": "3f73499afd0f2541035b9958da6326d0801f1156c1795db640de2e4664e3a466",
    "Map106.json": "86870ee71ad95f80b1d7ab2f3a031d0a5e98a42274176505c1270b7dc208d980",
    "Map107.json": "ae41ef47fc84280457c5c5b0b797bf64b39b97d99158c284a93eb0cdc2c54c9e",
    "Map108.json": "cade6311116c0ee34bfda38352d3d6509c4fe9130bf2479dc1c4f196d17f98fb",
    "Map109.json": "9ebaae1c09eaa4e219a49a4ded59d95a6c1fcfa045d70d53adb59a3bdc02b37f",
    "Map110.json": "b164e8bdb11b2bdbbfddea786a405d18dc5a031539fb60f381f310de2153f48b",
    "Map111.json": "8dc74187ef8078e31d3685d61602811ba19959223f8941967b9daad99bdcf734",
    "Map112.json": "75ba29f3ed9b12ed1c177efda0af2f4d1fde12e6ad7d40f133f62abf971d0064",
    "Map113.json": "6a8ece6431b4af78df8d13224ecbb67d8d71b3fc840bfe68a0e058092e7414c2",
    "Map114.json": "02b2fb91598d1c2bbc7389c5457db346a5d3e6e40bdc84322c62a41c67f3cdef",
    "Map115.json": "da195bf9093c05a5c56ab30eecec4e663e9e4c27d51c88c629db96573e321cad",
    "Map116.json": "99301b74ac0166bbe7255c3ea5787a908c3a48447ab42b75733271d3ea4b3bdc",
    "Map117.json": "5b1e1b8380894d8a46bbeab3178fa5d3cb70c4f8089496337f5dd5b09cf25685",
    "Map118.json": "77ca5467db2f1ba8c68f76eef6436a3d13082d34c620f9d2fbd7838df5184e19",
    "Map119.json": "c14d058126e6f830327040b3c0c27af60bfd3b52678c4f50302863a08d1db968",
    "Map120.json": "d0673d4225bf3b7d820d50098b4042bf1b9e0cd14b0672ad2467998248f99aeb",
    "Map121.json": "b2ea292ee8d91b77ddc03c2594377e695d899e8060103cee2c75bc29df9d6d70",
    "Map122.json": "b6a08b62b66499a3146a1c7d988e941b8a112711949b3b7c2c60beca3b0ec866",
    "Map123.json": "2d35814194f7775b5c5b1bef4f06fa1025c7be4c25dc0af11b97af9986e9ec1f",
    "Map124.json": "f4cb4efed8e175797f7252bda071475292bf007040229c97a9bb1b4424a17dbf",
    "Map125.json": "e853779c93ccc8e7f4b03560f2f0905a57002be3a028cbdf66c5d92868a8603e",
    "Map126.json": "54542eeb710115789553ba2915a0859a060509d900f52badad8ca1e819b565ca",
    "Map127.json": "9af2e176bdd0c87418d367f85a424fb33bd984979d581882cb1bfe6a8592047f",
    "Map128.json": "2b16283f3fa442fb008f3b53cf8da4e82e7932b4a3db3f4574087a6aa0cd23e0",
    "Map129.json": "c59fd062f9dd24387c8f9e4f611f8ba7942eb4530e414a82cb128d277db4db90",
    "Map130.json": "64b3eff98d532dee5fabdb1b2eac5155c95a4c7b0c81212f9388955cdef47026",
    "Map131.json": "743244a95183af7555a88b3a158f8dda8763cfd6baf479f3bd73d9b589714aa3",
    "Map132.json": "f4250c1165aff7dadaf0c686560fb989545cd802e8875dc1d323d1119ce2e70a",
    "Map133.json": "b844aa6b81fd164f192f3c791da484cc24af55f0ed14658d714985c9069c2556",
    "Map134.json": "9ba8734565c67ce66c612c74aa18cabaf0c88c0ace4374a2865e72dbc275d07e",
    "Map135.json": "2387bbbd6a250b965fc6060c73ed010b4a889e9d568a6fa6f70af6ec04cb05b4",
    "Map136.json": "1cb1f6a1da2fb670671e6f7960cf355aea48fd62d821d79448cb36ef706ea549",
    "Map137.json": "be0edade21b1a200a6d4849faf54b4a4b80b7c24232e5f38ca85a7c23415ef5f",
    "Map138.json": "ed4529eaa24b7d7c414dba00c72568e46315713ada0cf0dda88f5cba7fa01297",
    "Map139.json": "41b4789fe9d6a8ff35b1e12047010cd493c173ecbc04f27d95f8bb4999cc6c3f",
    "Map140.json": "4144769f8d67ff4414ba5ad8b4fbb7f898361d87417b76cc61502765e4136e88",
    "Map141.json": "7ba8be513098cbbd35805d9244f9ce4e521e150f40423cfa4db2511f70892c18",
    "Map142.json": "b67e5e71af7ef48be07c865ab68f71f83c882e9ffb64a2c4caed67970ce3dbd8",
    "Map143.json": "5296359e21ba8b4952395b5488cc38afbe6bdbbf88499becbbfd2cd9d6ef0e92",
    "Map144.json": "22fd883c332c1ffa7cda85fdef72a33435785548326274a56f8454f451e5620d",
    "Map145.json": "96d673160d615b0229f907fed821b45194dd7e55e4c01a2e127fbb8df26aaf9f",
    "Map146.json": "fe3f162419a0681611c9c9ccc94a292933327057226bb8bad3c18c5e25535957",
    "Map147.json": "9ba55eee3e60d745846d72baf9d252d66e175d27e754d6c1064c7e425ab4a33e",
    "Map148.json": "61e4841fe8ee040e5a2fdf246dba47bd448d3354c948c5008a49682d64b3111d",
    "Map149.json": "340a75f2de84f79612463c5e578be31672883130c19119e6d89a2715fd74811b",
    "Map150.json": "cb7ad2f7f865e2795ee9cb7ba6d9ae43cff2af74c1b18f0bf314106f20aebf00",
    "Map151.json": "5330b30662f34cae2b9e45bf2515f97b0ba145dce42ca9e43fe3961cb0226e15",
    "Map152.json": "3ba94f74fc5a32cdd6b1a724391bd117a9fb9ce9af719cd51b8635870b8ae399",
    "Map153.json": "077555cd7bbdbe6b0a2363fa9ba3554a731532b7c81c3b0245836996b72a1853",
    "Map154.json": "29a9b90c373c6d686913424eaa8875815cba574ad6fd92cec27c17511f1bccfb",
    "Map155.json": "d54cd0a32967aabb1680e9d41540f9944978d065d8d302be6678fa5421918a91",
    "Map156.json": "41049ae54eb2986f461b22b14ecab31cb6f0b24eb291633e80d335f82147c76d",
    "Map157.json": "e0483eef3f5093ba29c2cee0e6870531bec583e85abc60bb879f6d8de63e9ad5",
    "Map158.json": "555d885ec5bf035e251ffc7ba1c711bdc1b925b8e5243160f849439dbc72ecfe",
    "Map159.json": "29e01a742b879619d668f1e72fb858a54f955ab0367f00d8251231e2c6f19b4f",
    "Map160.json": "995ee228d00304c2c4cf6a92e47bded7100f3563ad043d064a1a2d31feb0e351",
    "Map161.json": "8bc08d49147514a01ebb200d7e7e89920e5347fd0e6ea3fb90e4fc182be5ad16",
    "Map162.json": "b874cbbcb1b30f270ea08ae54845614fed6e6b130b959828d4f87782de7e8745",
    "Map163.json": "01332b30872ae8cdeb60f6bb8dda16c1841490b2d913d683951e8c28848f274c",
    "Map164.json": "f493fe8cf84d6db46add96b94ee0484274255deb4e6f6c1976a15c500c9b90a8",
    "Map165.json": "96bfdb0acbab3a6f9c4dc4af563893f29236666fcdaf269a47565112cdef25e1",
    "Map166.json": "0bb894b70c73ab7e7ea1e5839dee76c51b9a633606e189cc2011cfe25a6202b7",
    "Map167.json": "eba299dfcc8d53ef1879f9e3f45c1cab1885a1792ca5c9d3a141fca4b0eed2d7",
    "Map168.json": "4fccd776277ed6ec62a38e78b3a6a53d69c0d567366722a4da0d7e6a2aa1ae13",
    "Map169.json": "149ca1ebdba9ba04fedc66c9cc6e99a9a5df93fea53b778039fdd41ea65e6683",
    "Map170.json": "f20b1df6b98a0b4399fd2b53c9dbf5504e1641ecad4f6e801ce8ca2b2100eedf",
    "Map171.json": "4565d191e7e28a691d943db6a42caf3ab53dc9d7ca0a09d8b311d2a74478e80e",
    "Map172.json": "9b5cdc4392933402f50a1cafa6f7f01e3b45d16a2f9c5051a1ff5aabed02917f",
    "Map173.json": "d86d89c10754ed4637bc189322b77840ab2ad20750d8127c808ec64bcc2a703e",
    "Map174.json": "bf79052fcb9b98ef787d6420cfec275c11168fe41d0b7a9c4ad4b0586cab86d4",
    "Map175.json": "f27a616bcccc043406c1825e19539229a74262dfa80797a0e70c69de517fe852",
    "Map176.json": "ba297426b44737e9f948c1abc699397ccdce9c9f5a2a29d762988c19d1a2cf13",
    "Map177.json": "8d312526ecb90ca0a46153ffa44738c5a071fffe1cf13920b80dcea309d1a6f2",
    "Map178.json": "1dcc056ac9174474014fbea514005b61df0748c53d87fc523b6cc5aee3a7df6a",
    "Map179.json": "2a8be17c15ac7722fd2f28e44bfc3d06721feca3cec1c75ca18a5612e6dd6c42",
    "Map180.json": "e35a2ead43e8d2827311613f70c604c4d04b19623fae59201f85b3291bb420fa",
    "Map181.json": "f2790b8daf9055792da875e3ba24314ad39154416651e847d8397ca3b2cf0ea5",
    "Map182.json": "3c9102803cdeb7d44cc99758317df970700ac12a859d10fc4d60029627172186",
    "Map183.json": "48ea5cec5a7e77bff6931820146d003d9fce662b9c1b980f101e1b2e58c5da41",
    "Map184.json": "cdb92f63afadfc567c266216f412774a8630ab01099e9a96c68c1dc828efb95d",
    "Map185.json": "542ebed9d3c51e1976bc1ce9802d92b5a3ef1f24fa2d35bf8665cd1fcdcf6f97",
    "Map186.json": "f8bfe69f22b13bb96dbdd0dbbc47241af02520b1750b17560b56121ddf1d6f0d",
    "Skills.json": "33229dac039e10e38ed0d7706a6c938159caf2e9bcde2a4c26b8fe46873113ee",
    "States.json": "af0d2d163310c29b438b9fb7dbcfba9cabc559c7712997758940271bffcdc81b",
    "System.json": "52934f3696d9b37a4893ee4d35bfcfbe417b45dfe29a992ee1823ae951b18737",
    "Troops.json": "c9a95c07a6b03999bc4241e5057eaea8a050108e29a37a1ec784c44d1393b297",
    "Weapons.json": "c94cd1e516a56b7abe10f6d27e4eeee0e77b5e1bae43425f43eeec2bf6619d5a"
};
async function spanish(base,fetchFile,progress){
    const dir=fs.mkdtempSync(path.join(base,'lang','.es-'));
    const queue=Object.keys(esHashes),total=queue.length;
    let error,completed=0;
    async function worker(){
        while(queue.length && !error){
            const name=queue.shift();
            try{
                let bytes;
                try { bytes=await fetchFile(catalog.fh1.es[0]+name); }
                catch(e) { bytes=await fetchFile(catalog.fh1.es[0]+name); }
                if(crypto.createHash('sha256').update(bytes).digest('hex')!==esHashes[name])throw Error('Unexpected checksum: '+name);
                fs.writeFileSync(path.join(dir,name),bytes);
                completed++;
                if(progress && completed%10===0)progress(completed,total);
            }catch(e){error=e;}
        }
    }
    try{
        await Promise.all([worker(),worker(),worker(),worker()]);
        if(error)throw error;
        return importData(base,'fh1','es',dir);
    }finally{
        for(const f of fs.readdirSync(dir))fs.unlinkSync(path.join(dir,f));
        fs.rmdirSync(dir);
    }
}
module.exports={catalog,install,download,importData,sources,spanish};

catalog.fh1['pt-br']=['https://github.com/vitornsc7/fear-and-hunger-enhanced-ptbr/releases/download/1.2.0/Fear.Hunger.Melhorado.PT-BR.1.2.0.zip',
    '16b5e726346f29f6d56e516daffe814e36240ca8485cd1e5d2d544ee8d5e84fc',183,'bytes=126177813-132168000'];
catalog.termina.ko=['https://drive.usercontent.google.com/download?id=1tTs4vYsKAdfiAZRNjFKWTHiDXqqrQsM7&export=download&confirm=t',
    '44d8b727ac4d2c63192a8e6e735e597bc57e379b9e609d9121abb91ad88937a2',193,'bytes=5276469-12258040'];
// Pinned contiguous data entries. Do not fetch the rest of these large archives.
function installRange(base,game,code,b){
    const spec=catalog[game][code];
    if(crypto.createHash('sha256').update(b).digest('hex')!==spec[1])throw Error('Unexpected translation checksum');
    const dir=fs.mkdtempSync(path.join(base,'lang','.data-'));
    let n=0;
    try{
        for(let p=0;p+30<=b.length && b.readUInt32LE(p)===0x04034b50;){
            const end=p+30+b.readUInt16LE(p+26),start=end+b.readUInt16LE(p+28);
            const name=b.toString('utf8',p+30,end),method=b.readUInt16LE(p+8);
            p=start+b.readUInt32LE(p+18);
            const match=/\/data\/(\w+\.json)$/.exec(name);
            if(!match)continue;
            if(method!==8 || p>b.length)throw Error('Unsupported ZIP entry');
            const data=require('zlib').inflateRawSync(b.slice(start,p));
            fs.writeFileSync(path.join(dir,match[1]),data,{flag:'wx'});
            n++;
        }
        if(n!==spec[2])throw Error('Missing translation files: '+n);
        return importData(base,game,code,dir);
    }finally{
        for(const f of fs.readdirSync(dir))fs.unlinkSync(path.join(dir,f));
        fs.rmdirSync(dir);
    }
}
module.exports.installRange=installRange;


function localizeData(name,obj,lookup){
    const control=/(\\(?:[a-z]+(?:\[[^\]\r\n]*\])?|[{}.!|><^$\\])|[\r\n]+)/ig;
    function render(s){
        if(typeof s!=='string' || !/[a-z]/i.test(s))return s;
        return s.split(control).map((part,i)=>{
            if(i%2 || !/[a-z]/i.test(part))return part;
            return part.replace(/\S(?:.*\S)?/,t=>lookup(t)||t);
        }).join('');
    }
    function field(o,k){if(typeof o[k]==='string')o[k]=render(o[k]);}
    function page(p){
        const list=p.list,out=[];
        for(let i=0;i<list.length;i++){
            const c=list[i],args=c.parameters;
            if(c.code===401 || c.code===405){
                const lines=[args[0]];
                while(list[i+1] && list[i+1].code===c.code)lines.push(list[++i].parameters[0]);
                if(lines.some(s=>typeof s!=='string')){out.push(c);continue;}
                const input=lines.join(' ');
                const text=render(input);
                if(input===text){for(const s of lines)out.push({code:c.code,indent:c.indent,parameters:[s]});continue;}
                const width=Math.min(54,Math.max(42,...lines.map(s=>s.length)));
                let line='';
                function push(){out.push({code:c.code,indent:c.indent,parameters:[line]});line='';}
                for(const word of text.split(' ')){
                    if(line && line.length+1+word.length>width)push();
                    line+=(line?' ':'')+word;
                }
                push();continue;
            }
            if(c.code===102)args[0]=args[0].map(render);
            if(c.code===402 || c.code===325)field(args,1);
            out.push(c);
        }
        p.list=out;
    }
    if(name==='System.json'){
        function scan(x){if(x && typeof x==='object')Object.keys(x).forEach(k=>typeof x[k]==='string'?field(x,k):scan(x[k]));}
        for(const k of ['terms','elements','armorTypes','weaponTypes','skillTypes','equipTypes'])scan(obj[k]);
        field(obj,'currencyUnit');return;
    }
    if(obj.events)field(obj,'displayName');
    for(const row of obj.events||obj){
        if(!row)continue;
        if(row.pages)row.pages.forEach(page);
        else if(row.list)page(row);
        else for(const k of ['name','nickname','profile','description','message1','message2','message3','message4']){
            if(k==='name' && name==='Actors.json')continue;
            field(row,k);
        }
    }
}
const textDatabase=/^(Map\d+|Actors|Armors|Classes|CommonEvents|Enemies|Items|Skills|States|System|Troops|Weapons)\.json$/;

const locales=['es','pt-br','fr','de'];
const textKey=s=>crypto.createHash('sha256').update(s).digest('hex').slice(0,20);
function findBuiltin(base,game,packs){
    const available={};
    if(game==='termina')for(const code of ['th','id']){
        if(!packs[code] && localArchive(base,code)){available[code]='fan';packs[code]='builtin';}
    }
    if(game==='termina')for(const code of locales){
        if(!packs[code] && fs.existsSync(path.join(base,'js','termina-'+code+'.json'))){
            available[code]=code==='pt-br' || localArchive(base,code) ? 'fan' : 'mt';
            packs[code]='builtin';
        }
    }
    return available;
}
function activate(base,code,mine){
    if(locales.indexOf(code)<0 && !['th','id'].includes(code))throw Error('Unknown language');
    const archive=localArchive(base,code);
    if(archive)return installLocalArchive(base,code,archive);
    const bytes=fs.readFileSync(path.join(base,'js','termina-'+code+'.json'));
    const dict=JSON.parse(bytes.toString('utf8'));
    const fan=code==='pt-br' && dict.text ? JSON.parse(require('zlib').gunzipSync(Buffer.from(dict.text,'base64')).toString('utf8')) : null;
    const stats={lines:0,fields:0,skipped:0};
    const root=path.join(base,'lang'),source=path.join(base,'data');
    const digest=crypto.createHash('sha256').update(bytes).update('v1'+mine.versionId);
    const names=fs.readdirSync(source).filter(n=>textDatabase.test(n)).sort();
    for(const name of names){
        const stat=fs.statSync(path.join(source,name));
        digest.update(name+':'+stat.size+':'+stat.mtime.getTime());
    }
    const cache=(fan?'fan-':'auto-')+code+'-'+digest.digest('hex').slice(0,16);
    const dest=path.join(root,cache);
    if(fs.existsSync(path.join(dest,'data','System.json')))return 'lang/'+cache;
    const tmp=fs.mkdtempSync(path.join(root,'.localize-')),out=path.join(tmp,'data');
    fs.mkdirSync(out);
    const known=new Map();
    function lookup(s){
        if(!known.has(s))known.set(s,dict[textKey(s)]||s);
        return known.get(s);
    }
    try{
        for(const name of names){
            const obj=parse(path.join(source,name));
            if(fan){
                if(!fan[name])continue;
                mergeText(name,obj,fan[name],stats);
            }else localizeData(name,obj,lookup);
            fs.writeFileSync(path.join(out,name),JSON.stringify(obj));
        }
        fs.renameSync(tmp,dest);
        return 'lang/'+cache;
    }catch(error){
        for(const name of fs.readdirSync(out))fs.unlinkSync(path.join(out,name));
        fs.rmdirSync(out);fs.rmdirSync(tmp);throw error;
    }
}
module.exports.findBuiltin=findBuiltin;
module.exports.activate=activate;


// Optional original Nexus files supplied by the player. Never rehost these archives.
const nexusFiles={
    th:['FUNGER2 MOD THAI FULL-104-3-2-2-1757584566.rar','dfd48c7febf0e7ae78bbba8bd7db056813a9dade35f3e46f835671967d3bae00'],
    id:['Fear And Hunger 2 Termina Bahasa Indonesia Mod 287 1 2026-10-02T07-03Z U84Ab4OVD.zip','2070fe9bd38dfb1081bb9318926ddf790ebfdde739a6b0e32f35a9153f6a9005'],
    es:['Fear and Hunger 2 Termina Traduccion Es-ES Fix-47-1-5-0-1716127312.rar','f8269b3434ad8958a9947949b361a233032e65052704f830227ec289618f54d7'],
    fr:['termina fr v1.5-59-1-5-1746482259.zip','de8e1b4c320f32aa627cf9da6005ab83c514106d991d6d6f04f5b307a2010fb4']
};
function localArchive(base,code){
    if(!nexusFiles[code])return null;
    for(const dir of [path.dirname(base),path.join(base,'lang')]){
        const file=path.join(dir,nexusFiles[code][0]);
        if(fs.existsSync(file))return file;
    }
    return null;
}
function installLocalArchive(base,code,file){
    const digest=crypto.createHash('sha256'),fd=fs.openSync(file,'r'),block=Buffer.alloc(1048576);
    try{
        let n;
        while((n=fs.readSync(fd,block,0,block.length,null))>0)digest.update(block.slice(0,n));
    }finally{fs.closeSync(fd);}
    if(digest.digest('hex')!==nexusFiles[code][1])throw Error('Unexpected Nexus archive. Check the version or move it out of the game folder.');
    const tmp=fs.mkdtempSync(path.join(base,'lang','.nexus-'));
    try{
        const tar=process.platform==='win32'?path.join(process.env.SystemRoot,'System32','tar.exe'):'/usr/bin/tar';
        require('child_process').execFileSync(tar,['-xf',file,'-C',tmp,'--strip-components','2','www/data/*.json'],{windowsHide:true,timeout:90000});
        importData(base,'termina',code,tmp);
        return 'lang/'+code+'-termina';
    }finally{
        for(const name of fs.readdirSync(tmp))if(/^\w+\.json$/.test(name))fs.unlinkSync(path.join(tmp,name));
        fs.rmdirSync(tmp);
    }
}


// User-supplied text sources are separate from ready-to-load packs under lang/.
function findTranslations(base,game,mine,packs){
    const root=path.join(base,'translations'), found=Object.create(null);
    if(!fs.existsSync(root))return found;
    for(const dir of fs.readdirSync(root).sort()){
        const match=/^([a-z]{2,3}(?:-[a-z]{2})?)-(termina|fh1)$/.exec(dir);
        if(!match || match[2]!==game || ['en','ru'].includes(match[1]))continue;
        const code=match[1], pack=path.join(root,dir);
        try{
            let data=path.join(pack,'data');
            if(!fs.existsSync(data))data=path.join(pack,'www','data');
            const system=parse(path.join(data,'System.json'));
            if(system.variables.length!==mine.variables.length || system.switches.length!==mine.switches.length)continue;
            const info=path.join(pack,'language.json');
            const label=fs.existsSync(info)?parse(info).name:'';
            const name=typeof label==='string'?label.replace(/[\x00-\x1f\\<>]/g,'').trim().slice(0,32):'';
            found[code]={name,data};
            packs[code]='custom';
        }catch(e){console.warn('Skipped translation',dir,e.message);}
    }
    return found;
}
function activateTranslation(base,game,code,source){
    const hash=crypto.createHash('sha256').update('text-v1');
    for(const dir of [path.join(base,'data'),source.data]){
        for(const name of fs.readdirSync(dir).filter(n=>textDatabase.test(n)).sort()){
            const file=path.join(dir,name);
            if(fs.statSync(file).size>40000000)throw Error('Oversized file: '+name);
            hash.update(name).update(fs.readFileSync(file));
        }
    }
    const id=hash.digest('hex').slice(0,24);
    const rel='lang/custom-'+game+'-'+code+'-'+id;
    if(!fs.existsSync(path.join(base,rel,'data','System.json')))
        importData(base,game,code,source.data,id);
    return rel;
}
module.exports.findTranslations=findTranslations;
module.exports.activateTranslation=activateTranslation;


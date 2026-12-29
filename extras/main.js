//=============================================================================
// main.js
//=============================================================================
// Co-op loader. Optional data packs are isolated from the original game.
(function() {
    var fs = null, path = null, base = '';
    try {
        fs = require('fs');
        path = require('path');
        base = path.dirname(process.mainModule.filename);
    } catch (e) {
        fs = null;
    }
    var json = function(p) { return JSON.parse(String(fs.readFileSync(p, 'utf8')).replace(/^﻿/, '')); };

    var labels = {"en":"English","ru":"Русский","es":"Español","pt-br":"Português (Brasil)","fr":"Français","de":"Deutsch","it":"Italiano","uk":"Українська","pl":"Polski","tr":"Türkçe","zh-cn":"简体中文","zh-tw":"繁體中文","ja":"日本語","ko":"한국어","th":"ไทย","id":"Bahasa Indonesia","vi":"Tiếng Việt","ar":"العربية","cs":"Čeština","hu":"Magyar","nl":"Nederlands","ro":"Română","sv":"Svenska","fi":"Suomi"};
    window.$coopDownloads = {};
    var builtin = window.$coopBuiltin = {};
    var custom = window.$coopCustom = Object.create(null);
    var packs = Object.create(null);
    packs.en = '';
    var lang = 'en', chosen = '';
    if (fs && fs.existsSync(path.join(base,'data','System.json'))) {
        try {
            var mine = json(path.join(base, 'data', 'System.json'));
            var game = /termina/i.test(mine.gameTitle) ? 'termina' : 'fh1';
            if (!fs.existsSync(path.join(base,'lang'))) fs.mkdirSync(path.join(base,'lang'));
            try {
                var manager = require(path.join(base,'js','coop_languages.js'));
                window.$coopDownloads = manager.catalog[game];
                window.$coopSources = manager.sources[game];
                window.$coopImport = function(code,file) { return manager.importData(base,game,code,path.dirname(file)); };
                window.$coopDownload = function(code,done,progress) { manager.download(base,game,code,XMLHttpRequest,done,progress); };
            } catch (err) { console.warn('Offline language selection',err.message); }
            fs.readdirSync(path.join(base, 'lang')).sort().forEach(function(dir) {
                var code = dir.toLowerCase().replace(/-(termina|fh1)$/, '');
                if ((code !== 'ca' && !Object.prototype.hasOwnProperty.call(labels, code)) || code === 'en' || packs[code]) return;
                if (dir.toLowerCase() !== code && dir.toLowerCase() !== code + '-' + game) return;
                try {
                    var folder = path.join(base, 'lang', dir);
                    var data = path.join(folder,'data');
                    if (!fs.existsSync(data)) data = path.join(folder,'www','data');
                    var theirs = json(path.join(data,'System.json'));
                    var jp = dir === 'ja-fh1' && theirs.switches.length === 3641 && mine.switches.length === 3601;
                    if ((!jp && theirs.switches.length !== mine.switches.length) || theirs.variables.length !== mine.variables.length) return;
                    if (theirs.gameTitle !== mine.gameTitle && (dir.toLowerCase() === code || !mine.versionId || theirs.versionId !== mine.versionId)) return;
                    packs[code] = 'lang/' + dir + (path.basename(path.dirname(data)) === 'www' ? '/www' : '');
                } catch (e) { console.warn('Skipped language folder', dir); }
            });
            if (manager && manager.findTranslations) custom = window.$coopCustom = manager.findTranslations(base,game,mine,packs);
            if (manager && manager.findBuiltin) builtin = window.$coopBuiltin = manager.findBuiltin(base,game,packs);
            if (fs.existsSync(path.join(base,'coop_lang.txt'))) chosen = String(fs.readFileSync(path.join(base,'coop_lang.txt'),'utf8')).trim();
            if (!chosen && /^ru/i.test(navigator.language || '') && packs.ru) chosen = 'ru';
            if (Object.prototype.hasOwnProperty.call(packs,chosen)) lang = chosen;
        } catch (e) { console.warn('Language scan failed', e.message); }
    }
    if (custom[lang]) {
        try { packs[lang] = manager.activateTranslation(base,game,lang,custom[lang]); }
        catch (error) { window.alert('Translation: ' + error.message); lang = 'en'; }
    } else if (builtin[lang]) {
        try { packs[lang] = manager.activate(base,lang,mine); }
        catch (error) { window.alert('Language pack: ' + error.message); lang = 'en'; }
    }
    var ruRel = packs[lang];
    if (lang === 'th' && typeof document !== 'undefined' && document.head) {
        var style=document.createElement('style');
        var font=path.join(base,ruRel,'fonts','THSarabunNew.ttf');
        var src=fs.existsSync(font)?"url('"+ruRel+"/fonts/THSarabunNew.ttf'),":'';
        style.textContent="@font-face{font-family:GameFont;src:"+src+"local('Leelawadee UI'),local('Tahoma');unicode-range:U+0E00-0E7F}";
        document.head.appendChild(style);
    }
    window.$coopGameLang = lang;
    window.$coopLanguages = labels;
    window.$coopGamePacks = packs;
    window.$coopLangDir = ruRel;
    window.$coopHasRu = !!packs.ru;
    window.$coopRuDir = packs.ru || '';

    // (NW.js can keep what is changed in XMLHttpRequest and the media elements across a restart of
    // the game: what to use is kept on them and looked at on every load)
    var files = null;
    window.$coopPackId = '';
    if (lang !== 'en' && lang !== 'ru') {
        // Read only JSON and localized encrypted pictures. Never execute fan pack scripts.
        files = Object.create(null);
        var hash = require('crypto').createHash('sha256');
        fs.readdirSync(path.join(base,ruRel,'data')).sort().forEach(function(name) {
            if (!/^[a-z0-9_]+\.json$/i.test(name)) return;
            try {
                var raw = fs.readFileSync(path.join(base,ruRel,'data',name),'utf8');
                JSON.parse(raw.replace(/^\uFEFF/,''));
                files['data/'+name] = true;
                hash.update(name).update('\0').update(raw).update('\0');
            } catch (e) { console.warn('Invalid translation, using base file',name); }
        });
        if (/^(es|fr|pt-br|it|th|id)$/.test(lang) && game === 'termina') {
            var pictures = path.join(base,ruRel,'img');
            function indexArt(folder,rel) {
                fs.readdirSync(folder).forEach(function(name) {
                    var file=path.join(folder,name), info=fs.lstatSync(file);
                    if (info.isDirectory()) indexArt(file,rel+name+'/');
                    else if (info.isFile() && /\.rpgmvp$/i.test(name)) files[rel+name]=true;
                });
            }
            if (fs.existsSync(pictures)) indexArt(pictures,'img/');
        }
        window.$coopPackId = hash.digest('hex');
    }
    if (lang === 'ru') {
        var ruDir = path.join(base, ruRel);
        files = {};
        (function walk(dir, rel) {
            fs.readdirSync(dir).forEach(function(n) {
                var p = path.join(dir, n), r = rel ? rel + '/' + n : n;
                if (fs.statSync(p).isDirectory()) walk(p, r);
                else files[r] = true;
            });
        })(ruDir, '');
        var ruHash = require('crypto').createHash('sha256');
        Object.keys(files).sort().forEach(function(key) {
            if (/^(data|js)\/.*\.(js|json)$/i.test(key))
                ruHash.update(key).update('\0').update(fs.readFileSync(path.join(ruDir,key))).update('\0');
        });
        window.$coopPackId = ruHash.digest('hex');
        // the engine files it changed (already loaded: loaded again, before anything is made with them)
        Object.keys(files).filter(function(f) { return /^js\/rpg_\w+\.js$/.test(f); }).forEach(function(f) {
            try {
                (0, eval)(fs.readFileSync(path.join(ruDir, f), 'utf8'));
            } catch (e) {
                console.error('main.js: ' + ruRel + '/' + f, e);
            }
        });
        // its plugin list (its texts in the plugin parameters, its own plugins)
        if (files['js/plugins.js']) {
            try {
                window.$plugins = new Function(fs.readFileSync(path.join(ruDir, 'js', 'plugins.js'), 'utf8') + '\nreturn $plugins;')();
            } catch (e) {
                console.error('main.js: ' + ruRel + '/js/plugins.js', e);
            }
        }
        // its plugins (and its versions of game plugins)
        var loadScript = PluginManager.loadScript;
        PluginManager.loadScript = function(name) {
            var keep = this._path;
            if (files['js/plugins/' + name]) this._path = ruRel + '/js/plugins/';
            try {
                loadScript.call(this, name);
            } finally {
                this._path = keep;
            }
        };
    }
    // a file of the game that the translation has: its own
    var ruUrl = function(list, prefix, url) {
        if (!list || typeof url !== 'string' || /^[a-z][a-z0-9+.-]*:/i.test(url)) return url;
        var rel = url.replace(/^\.\//, '').split('?')[0];
        var key = rel;
        try {
            key = decodeURIComponent(rel);
        } catch (e) {
            key = rel;
        }
        return list[key] ? prefix + '/' + rel : url;
    };
    // data and encrypted pictures come with XMLHttpRequest; videos: <video src>, <source src> (PIXI)
    var xhr = XMLHttpRequest.prototype;
    xhr.__coopRuFiles = files;
    xhr.__coopRuDir = ruRel;
    if (!xhr.__coopRuOpen) {
        xhr.__coopRuOpen = true;
        var open = xhr.open;
        xhr.open = function(method, url) {
            var args = Array.prototype.slice.call(arguments);
            args[1] = ruUrl(this.__coopRuFiles, this.__coopRuDir, url);
            return open.apply(this, args);
        };
    }
    [window.HTMLMediaElement, window.HTMLSourceElement].forEach(function(cls) {
        if (!cls) return;
        cls.prototype.__coopRuFiles = files;
        cls.prototype.__coopRuDir = ruRel;
        if (cls.prototype.__coopRuSrc) return;
        var d = Object.getOwnPropertyDescriptor(cls.prototype, 'src');
        if (!d || !d.set) return;
        cls.prototype.__coopRuSrc = true;
        Object.defineProperty(cls.prototype, 'src', {
            get: d.get,
            set: function(v) { d.set.call(this, ruUrl(this.__coopRuFiles, this.__coopRuDir, v)); },
            configurable: true
        });
    });

    // ---- the co-op plugins, after the game's ones
    // (con la traduccion su lista de plugins sustituye a la del juego: tambien el guardado rapido F6 / F7)
    var coop = ['LookOutsideOnline', 'LocalCoop_FearHunger', 'LocalCoop_Net', 'LocalCoop_QuickSave'];
    var pluginDir = fs ? path.join(base, 'js', 'plugins') : '';
    coop.forEach(function(name) {
        var listed = $plugins.some(function(p) { return p.name === name; });
        var present = !fs || fs.existsSync(path.join(pluginDir, name + '.js'));
        if (!listed && present) $plugins.push({ name: name, status: true, description: 'Online Co-op', parameters: {} });
    });
})();

PluginManager.setup($plugins);

window.onload = function() {
    SceneManager.run(Scene_Boot);
};

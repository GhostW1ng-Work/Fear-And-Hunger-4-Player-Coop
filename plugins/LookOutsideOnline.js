/*:
 * @target MV MZ
 * @plugindesc v1.9.15 Fear & Hunger Online Co-op. One player per PC.
 * @author TheTiranix and Shestakov Nikolay
 * @help Load before LocalCoop_FearHunger and LocalCoop_Net.
 * Use Host online or Join online on the title screen.
 */

(() => {

    // Si alguien carga este archivo a mano antes de que arranque el juego, no hacer nada
    // (el plugin se carga solo desde plugins.js).
    if (typeof PluginManager === 'undefined' || typeof Input === 'undefined') return;

    const PLUGIN_NAME = 'LookOutsideOnline';
    const COOP_VERSION = '1.9.15';
    const params = PluginManager.parameters(PLUGIN_NAME) || {};
    const IS_MZ = (typeof Utils !== 'undefined') && Utils.RPGMAKER_NAME === 'MZ';

    const MAX_PLAYERS = Math.max(2, Math.min(4, Number(params.MaxPlayers || 4) || 4));
    // Estos ajustes empiezan con los parametros del plugin y se pueden cambiar en el juego
    // (Opciones > Co-op); se guardan con la configuracion (config.rpgsave). Ver applyCoopSettings.
    const P2_ACTOR_MODE = String(params.P2ActorMode || 'auto');
    const P2_ACTOR_CHOICES = String(params.P2ActorChoices || '')
        .split(',').map(s => Number(s.trim())).filter(n => n > 0);
    const LIGHT_NAMES = String(params.LightPictureNames || 'Darkness')
        .split(',').map(s => s.trim()).filter(s => s.length > 0);
    const JOIN_TEXT = String(params.JoinText || 'Player %1 has joined');
    const PLAYER_ONLY_EVENTS = String(params.PlayerOnlyEvents === undefined
        ? 'arrow_check,arrow_player,backstab_check,backstab,bleeding,blood' : params.PlayerOnlyEvents)
        .split(',').map(t => t.trim()).filter(t => t.length > 0);

    const CAM_SHARED = 0;
    const CAM_P1 = 2;
    const CAM_P2 = 3;
    const CAM_P3 = 4;
    const CAM_P4 = 5;
    const CAM_NAMES = ['Shared camera', null, 'Player 1 camera', 'Player 2 camera', 'Player 3 camera', 'Player 4 camera'];
    const CAM_BY_NAME = { shared: CAM_SHARED, p1: CAM_P1, p2: CAM_P2, p3: CAM_P3, p4: CAM_P4 };
    // orden al pulsar G
    const CAM_ORDER = [CAM_SHARED, CAM_P1, CAM_P2, CAM_P3, CAM_P4];

    const COLOR_P1 = '#4aa3ff';
    const COLOR_P2 = '#ff6a5c';
    const COLOR_P3 = '#5fd35f';
    const COLOR_P4 = '#f2c94c';
    const PLAYER_COLORS = [null, COLOR_P1, COLOR_P2, COLOR_P3, COLOR_P4];

    const P2_FIXED_SPEED = Number(params.P2MoveSpeed || 0);
    const P2_RUN_BONUS = (params.P2DashBonus === undefined || params.P2DashBonus === '') ? 1 : Number(params.P2DashBonus);

    const KEY_CAMERA = 71; // G

    window.$gamePlayer2 = null;
    window.$gamePlayer3 = null;
    window.$gamePlayer4 = null;

    let cameraMode = CAM_BY_NAME[String(params.DefaultCameraMode || 'shared')];
    if (cameraMode === undefined) cameraMode = CAM_SHARED;

    const CoopState = {
        selecting: 0,       // jugador (2-4) con el menu de seleccion de personaje abierto
        lastOwner: 0,
        restore: null,      // jugadores a volver a unir tras cargar partida (ver AUTO_REJOIN)
        starting: 0,        // jugador que esta activando un evento en este momento
        menuOwner: 0,       // jugador que abrio el menu (solo responden sus teclas)
        parked: {},         // jugador -> { actorId, any }: sin personaje por ahora, vuelve solo
        storyTook: {},      // jugador -> actorId: la historia se lo llevo para siempre (boda, sacrificio...)
        askPlayer: 0,       // jugador al que se le pregunta ahora (elige el la respuesta)
        lastActor: {},      // jugador -> ultimo personaje que llevo (al volver lo prefiere)
        takes: [],          // jugadores a los que el anfitrion quito el personaje (se aplica en el mapa)
        away: {},           // jugador -> true: no esta (mando desconectado...): su personaje va con la IA
        awayTo: {}          // jugador ausente -> quien manda su personaje en el combate (en vez de la IA)
    };

    // otro plugin (el juego en red) puede decir que un jugador esta ocupado (en su menu): no se mueve
    let externalBusy = null;
    function busyElsewhere(n) {
        return !!externalBusy && externalBusy(n);
    }
    // ... y que un jugador no esta en el mapa para los eventos (lucha en un combate aparte):
    // los enemigos no lo persiguen ni lo tocan
    let externalHidden = null;
    function hiddenFromEvents(n) {
        if (externalHidden && externalHidden(n)) return true;
        // (el personaje de un jugador muerto no despierta a los enemigos ni toca sucesos)
        const p = typeof coopPlayer === 'function' ? coopPlayer(n) : null;
        const a = p && p.actor ? p.actor() : null;
        return !!a && a.isDead();
    }

    function newPlayerKeys() {
        return { left: false, right: false, up: false, down: false, shift: false, ok: false, join: false, menu: false };
    }

    // estado de las teclas de P2, P3 y P4 en el mapa
    const playerInput = { 2: newPlayerKeys(), 3: newPlayerKeys(), 4: newPlayerKeys() };

    // =========================================================================
    // UTILIDADES
    // =========================================================================

    function gameTitle() {
        return (typeof $dataSystem !== 'undefined' && $dataSystem && $dataSystem.gameTitle) || '';
    }

    function isLookOutside() {
        return /look\s*outside/i.test(gameTitle());
    }

    function coopMode() {
        if (P2_ACTOR_MODE === 'clone' || P2_ACTOR_MODE === 'select') return P2_ACTOR_MODE;
        return isLookOutside() ? 'clone' : 'select';
    }

    function rectArgs(x, y, w, h) {
        return IS_MZ ? [new Rectangle(x, y, w, h)] : [x, y, w, h];
    }

    function mainFont() {
        return withCyrillic((typeof $gameSystem !== 'undefined' && $gameSystem && $gameSystem.mainFontFace)
            ? $gameSystem.mainFontFace() : 'sans-serif');
    }

    // =========================================================================
    // IDIOMA DEL MOD (Opciones > Co-op: Language)
    // =========================================================================
    // Los textos del mod se escriben en ingles y se traducen al mostrarlos (carteles, menus del
    // co-op, ajustes) o al crear los mensajes del mod (preguntas, escenas). En la partida en red el
    // idioma es el del anfitrion (los mensajes tienen que durar lo mismo en todos los PC).
    // EXACT: frases enteras; PATTERNS: frases con nombres / numeros ($1...: lo capturado, traducido
    // si es una frase conocida); FRAGMENTS: trozos sueltos dentro de otros textos.
    const I18N_RU_EXACT = {
        // ajustes
        'Co-op menus only. Untranslated text uses English.': 'Язык меню кооператива. Для недостающих надписей используется английский.',
        '← → Choose. OK to apply, download ↓ or import. Save and restart.': 'Сохраните игру и перезапустите. На всех ПК нужен одинаковый перевод.',
        'Language': 'Язык', 'English': 'English', 'Русский': 'Русский',
        'Language of the co-op mod (its menus, messages and scenes). Online: the host\'s.': 'Язык мода (меню, надписи и сцены). Онлайн — язык хоста.',
        'Local co-op': 'Локальный кооператив', 'Camera': 'Камера',
        'Gamepads for P2-P4': 'Геймпады для P2–P4',
        'P3 keyboard': 'Клавиатура P3', 'Rejoin after loading': 'Возвращаться после загрузки', 'When P2-P4 die': 'Когда умирают P2–P4',
        "Keep players' characters": 'Не отнимать персонажей', 'Cheats': 'Читы', 'Cheat: immortal party': 'Чит: бессмертный отряд',
        'Cheat: keep limbs': 'Чит: не терять конечности', 'Cheat: one-hit kills': 'Чит: убийство с одного удара', 'Cheat: open locks': 'Чит: открывать замки',
        'Check for updates': 'Проверять обновления', 'Revive with soul stones': 'Воскрешение камнем душ', 'Revived with': 'Воскресает с',
        'Mind cost of reviving': 'Цена воскрешения (рассудок)', "Played characters' NPCs": 'NPC персонажей игроков', 'PvP (Termina)': 'PvP (Termina)',
        'PvP damage': 'Урон в PvP', 'Hero dies (not by a player)': 'Смерть героя (не от игрока)',
        'On': 'Вкл', 'Off': 'Выкл', 'Auto': 'Авто', 'Shared': 'Общий',
        'On (Start joins)': 'Вкл (Start — войти)', 'Off (P1 only)': 'Выкл (только P1)',
        'Numpad + IJKL': 'Numpad + IJKL', 'Numpad': 'Numpad', 'IJKL': 'IJKL', 'The party goes on': 'Отряд продолжает', 'Game over': 'Конец игры',
        'Off (story decides)': 'Выкл (решает сюжет)', 'Off (death is for good)': 'Выкл (смерть навсегда)', 'Hidden': 'Скрыты', 'Shown': 'Видны',
        'None': 'Нет', 'On - not to the death': 'Вкл — не насмерть', 'On - to the death': 'Вкл — насмерть',
        'The next one takes over': 'Героем становится следующий',
        "Players' own skill branches": 'Свои ветки навыков игроков', 'Open': 'Открыты', 'Closed (as in the game)': 'Закрыты (как в игре)',
        "Termina, Hexen: the skill branch of each contestant a player plays is open, like the protagonist's (companions' branches open only when they die, as in the game).":
            'Termina, Хексен: ветка навыков участника, которым играет игрок, открыта, как у героя (ветки спутников — только после их смерти, как в игре).',
        'Off: arrows, Enter, numpad and gamepads are normal keys for P1 (nobody joins). The network game still works.':
            'Выкл: стрелки, Enter, Numpad и геймпады — обычные клавиши P1 (никто не входит). Сетевая игра всё равно работает.',
        'Press G to change camera': 'Нажмите G, чтобы сменить камеру',
        'On: Start on a free gamepad joins the next player. Off: gamepads always control P1.': 'Вкл: Start на свободном геймпаде добавляет следующего игрока. Выкл: геймпады всегда управляют P1.',
        'Keys P3 can use on the keyboard.': 'Клавиши P3 на клавиатуре.',
        'On: players that were playing come back by themselves when a save is loaded.': 'Вкл: после загрузки сохранения игроки возвращаются сами.',
        'The party goes on: only the death of P1 ends the game; the others wait for their character (or play a free one).':
            'Отряд продолжает: игру заканчивает только смерть P1; остальные ждут своего персонажа (или берут свободного).',
        'On: if the story removes the character of P2-P4 from the party, it stays (solo parts of the story still apply).':
            'Вкл: если сюжет убирает персонажа P2–P4 из отряда, он остаётся (одиночные части сюжета всё равно работают).',
        'On: F6 / F7 save and load anywhere (quick save plugin), the cheats in the Co-op menu (e.g. a soul stone) and the three below.':
            'Вкл: F6 / F7 — сохранение и загрузка где угодно, читы в меню Co-op (например, камень душ) и три настройки ниже.',
        'Needs Cheats On. The party never goes below 1 HP and nothing kills it outright.': 'Нужны включённые читы. Здоровье отряда не падает ниже 1, и ничто не убивает сразу.',
        'Needs Cheats On. Arms, legs and head are never cut off.': 'Нужны включённые читы. Руки, ноги и голова не отрубаются.',
        'Needs Cheats On. Any damage the party deals kills the enemy (or the enemy part) at once.': 'Нужны включённые читы. Любой урон отряда сразу убивает врага (или часть врага).',
        'Needs Cheats On. Doors, chests and cells that ask for a key or a lockpick open as if you had it.': 'Нужны включённые читы. Двери, сундуки и камеры, которым нужен ключ или отмычка, открываются, как будто он есть.',
        'Once when the game starts: tells you if a newer version of the co-op mod is on GitHub.': 'Один раз при запуске: сообщает, если на GitHub есть новая версия мода.',
        'Off: a dead character stays dead (no body to revive); their player waits until the host gives them a free character (Co-op menu) or a new companion joins.':
            'Выкл: погибший остаётся мёртвым (тела нет); его игрок ждёт, пока хост не даст ему свободного персонажа (меню Co-op) или не придёт новый спутник.',
        'HP and mind of a character brought back from the dead with a soul stone.': 'Здоровье и рассудок персонажа, возвращённого камнем душ.',
        'Whoever uses the soul stone on a body loses this much of their max mind.': 'Кто использует камень душ на теле, теряет столько от своего рассудка.',
        'Hidden: a character a player plays is not also standing around as an NPC (waiting, in a cell...). Shown: they are, as in the game.':
            'Скрыты: персонаж, которым играет игрок, не стоит ещё и как NPC (ждёт, в камере...). Видны: как в игре.',
        'OK next to another player: attack them (no consent needed). Each of you fights the other one, with your own turns. Not to the death: whoever drops to 0 HP is left with 1 and the fight ends.':
            'OK рядом с другим игроком — напасть (согласия не нужно). Каждый дерётся с другим своими ходами. Не насмерть: кто дошёл до 0, остаётся с 1, бой кончается.',
        'Damage in PvP fights. A fight already lasts about as long as a fight against that contestant in the game.': 'Урон в PvP. Бой и так длится примерно как бой с этим участником в игре.',
        'If the protagonist dies (a monster, a trap...): the next player alive (or a companion who can be the protagonist) takes over. Game over: as in the game.':
            'Если герой погибает (монстр, ловушка...): героем становится следующий живой игрок (или спутник, который может быть героем). Конец игры — как в игре.',
        // menu Co-op
        'Co-op': 'Кооп', 'Co-op settings...': 'Настройки кооператива...', 'Receiving the world from the host...': 'Получаем мир от хоста...', 'Yes': 'Да', 'No': 'Нет',
        'Player {n}: they want to sacrifice {name}. Do you agree?': 'Игрок {n}: {name} хотят принести в жертву. Вы согласны?',
        'Player {n}: the marriage of flesh - {name} and {hero} become one forever. Do you agree?': 'Игрок {n}: брак плоти — {name} и {hero} навсегда станут одним целым. Вы согласны?',
        'Player {n}: {name} would be given away and leave the party for good. Do you agree?': 'Игрок {n}: {name} отдадут, и он(а) навсегда покинет отряд. Вы согласны?', 'Cheat: party: -': 'Чит: отряд: -',
        'Cheat: use a ritual circle here (sacrifices...)  (after the menu)': 'Чит: ритуальный круг здесь (жертвы...)  (после меню)',
        'Close the menu: the marriage begins': 'Закройте меню: начнётся брак', 'Close the menu: the ritual circle opens': 'Закройте меню: откроется ритуальный круг',
        'The protagonist stays': 'Главный герой остаётся', 'Choose someone else': 'Выберите другого',
        'Remove someone first (same cheat)': 'Сначала уберите кого-нибудь (тот же чит)',
        'Level 9: ending A (the girl in the party) / B': 'Уровень 9: концовка A (девочка в отряде) / B', 'Level 10: ending A': 'Уровень 10: концовка A',
        'Next plane: endings C / D': 'Следующий план: концовки C / D', 'The void: ending C': 'Пустота: концовка C', 'Fortress: ending S': 'Крепость: концовка S', 'Network game...': 'Сетевая игра...',
        'Host online': 'Создать сетевую игру', 'Join online': 'Войти в сетевую игру',
        'Online co-op settings and language.': 'Настройки сетевой игры и языка.',
        'Open co-op settings.': 'Открыть настройки кооператива.',
        'Play over the local network, each player on their own PC.': 'Игра по локальной сети, каждый игрок на своём ПК.', 'Who controls each character in combat': 'Кто управляет каждым персонажем в бою',
        'Left / Right or OK: change    Cancel: back    (P2-P4 main: away / take it;  "Pn plays it": for who waits)':
            'Влево/Вправо, OK: сменить   Отмена: назад   (P2–P4: отошёл / забрать; «Pn играет» — ожидающему)',
        'Cheat: restore HP, mind and hunger': 'Чит: восстановить здоровье, рассудок и голод', 'Cheat: cure everything bad (addiction, infections, poison...)': 'Чит: вылечить всё плохое (зависимость, инфекции, яд...)', 'You sit by the candles for a while. Your mind is clear again.': 'Вы сидите у свечей какое-то время. Рассудок снова ясен.','Cheat: get torches and fire': 'Чит: факелы и огонь', 'Cheat: phase walk through walls (ON)': 'Чит: фазовый сдвиг, сквозь стены (ВКЛ)', 'Cheat: phase walk through walls (OFF)': 'Чит: фазовый сдвиг, сквозь стены (ВЫКЛ)', 'Phase walk: ON': 'Фазовый сдвиг: ВКЛ', 'Phase walk: OFF': 'Фазовый сдвиг: ВЫКЛ', 'Players walk through walls': 'Игроки проходят сквозь стены',
        'Cheat: kill all contestants not in the party': 'Чит: убить всех участников не в отряде', 'Cheat: teleport to the tower door': 'Чит: телепорт к двери башни',
        'PARTY': 'ОТРЯД', 'G: camera': 'G: камера', 'measuring...': 'измеряю...',
        // menu de red
        'Mode': 'Режим', 'Games found': 'Найденные игры', "Host's IP": 'IP хоста', 'Port': 'Порт', 'Password': 'Пароль', 'Bring character': 'Свой персонаж',
        'Input delay': 'Задержка ввода', 'Battles': 'Бои', 'Revive (soul stones)': 'Воскрешение (камни душ)', 'Ping on screen': 'Пинг на экране',
        'Host (I am P1)': 'Хост (я — P1)', 'Join a host': 'Подключиться к хосту', '(not available here)': '(здесь недоступно)', 'Searching...': 'Поиск...',
        'None found  (OK: search again)': 'Ничего не найдено  (OK: искать снова)', '(none)': '(нет)', 'None (a companion)': 'Нет (спутник)',
        "(the host's)": '(как у хоста)', 'Separate (experimental)': 'Отдельные (экспериментально)', 'Together': 'Вместе', 'Auto (by ping)': 'Авто (по пингу)',
        'Close the game (stop hosting)': 'Закрыть игру (перестать быть хостом)', 'Disconnect': 'Отключиться', 'Open the game for other players': 'Открыть игру для других',
        'Connect to the host': 'Подключиться к хосту', 'Waiting for players to connect...': 'Ждём подключения игроков...', 'Load your game first, then start': 'Сначала загрузите игру, потом начинайте',
        'Ready! (OK: not ready)': 'Готов! (OK: не готов)', "I'm ready": 'Я готов', 'Play over the network, each player on their own PC.': 'Игра по сети, каждый на своём ПК.',
        "Host: load your game and open it.  Join: type the host's IP and connect.": 'Хост: загрузите игру и откройте её.  Подключение: введите IP хоста и подключитесь.',
        'Left / Right changes the mode, OK on a line to change it.': 'Влево / Вправо меняют режим, OK на строке — изменить её.',
        'Connected: nobody yet': 'Подключены: пока никто', 'Players can join or come back during the game.': 'Игроки могут войти или вернуться во время игры.',
        'Starts by itself when everybody is ready.': 'Начнётся само, когда все будут готовы.',
        'LAN: tell them this IP. Internet: VPN IP or public IP (docs/NETPLAY.md).': 'LAN: скажите этот IP. Интернет: IP VPN или внешний IP (NETPLAY.ru.md).',
        'The host starts the game; you will see their world.': 'Игру начинает хост; вы увидите его мир.', 'Press "I\'m ready" - the game starts when everybody is.': 'Нажмите «Я готов» — игра начнётся, когда будут готовы все.',
        // carteles
        'Cheats are off': 'Читы выключены', 'Options > Co-op > Co-op settings > Cheats': 'Опции > Кооп > Настройки кооператива > Читы', 'Only the host saves': 'Сохраняет только хост', 'F6 / F7 are not installed': 'F6 / F7 не установлены', 'Run install.bat of the mod again': 'Запустите install.bat мода ещё раз', 'Not now': 'Не сейчас', 'Close the menu / finish the talk or scene first': 'Сначала закройте меню / закончите разговор или сцену',
        'Only the host loads': 'Загружает только хост', "F6 / F7 work on the host's PC": 'F6 / F7 работают на ПК хоста', 'No saving until the battle ends': 'Сохранение — после боя',
        'No quick save yet': 'Быстрого сохранения ещё нет', 'Press Shift+F6 first': 'Сначала нажмите Shift+F6', 'Quick save': 'Быстрое сохранение', 'Quick save failed': 'Быстрое сохранение не удалось',
        'The host is loading a save': 'Хост загружает сохранение', 'The game comes back by itself': 'Игра вернётся сама', 'P1 left': 'P1 вышел', 'The host plays the protagonist now': 'Теперь героем управляет хост',
        'You have no character now': 'Сейчас у вас нет персонажа', 'Nobody leaves, sleeps or saves until the battle ends': 'Никто не уходит, не спит и не сохраняется до конца боя',
        'Joining the battle...': 'Вход в бой...', 'At the next turn': 'Со следующего хода', 'Stand next to them and press OK to join': 'Встаньте рядом и нажмите OK, чтобы помочь',
        'Fixing it at the next quiet moment...': 'Исправим в ближайший спокойный момент...', 'Network game stopped': 'Сетевая игра остановлена',
        'Joining at the next quiet moment...': 'Войдёт в ближайший спокойный момент...', 'Start cancelled': 'Старт отменён', 'Not everybody is ready': 'Не все готовы',
        'The network game is full': 'Сетевая игра заполнена', 'Waiting for the host to start...': 'Ждём, пока хост начнёт...', 'The host did not let you in': 'Хост вас не пустил',
        'For everybody': 'Для всех', 'Details in www/coop_net_error.log': 'Подробности в www/coop_net_error.log', 'All players have joined': 'Все игроки вошли',
        'No characters available': 'Нет свободных персонажей',
        'Check the P2ActorChoices parameter': 'Проверьте параметр P2ActorChoices', 'The party is full': 'Отряд полон', 'The story removed them from the party': 'Сюжет убрал его из отряда',
        'The fight is over': 'Бой окончен', 'The head is easy to hit now': 'Теперь легко попасть в голову', 'Hits much weaker': 'Бьёт гораздо слабее',
        'You are the protagonist now': 'Теперь вы главный герой', 'Only one may leave': 'Уйти может только один', 'against everyone': 'против всех',
        'Gamepad connected': 'Геймпад подключён',
        // escenas y preguntas
        'The stone slab does not move. Something ancient is watching you all...': 'Каменная плита не сдвигается. Что-то древнее наблюдает за вами всеми...',
        'Only one may leave Termina. Only the last one standing.': 'Покинуть Термину может только один. Только последний выживший.',
        'Fight': 'Драться', 'Commit suicide': 'Покончить с собой', 'Attack': 'Напасть', 'Attack everyone': 'Напасть на всех', 'Leave': 'Уйти', 'Yes': 'Да', 'No': 'Нет',
        // lo que dicen en la puerta (ver docs/DOOR_LINES.md)
        "Forgive me, but I just want to survive.": 'Простите меня, но я просто хочу выжить.',
        "...I won't fight anymore. Farewell, everyone...": '...Я больше не буду сражаться. Прощайте, ребята...',
        "I didn't come back to this cursed town to die here.": 'Я вернулась в этот проклятый город не для того, чтобы умереть здесь.',
        'I just want to end this... All of this nightmare...': 'Я просто хочу покончить с этим... Со всем этим кошмаром...',
        'I want to go on living. Without regrets about the past.': 'Я хочу жить дальше. Без сожалений о прошлом.',
        "Elise, I'm coming to you.": 'Элиза, я иду к тебе.',
        "Well, it seems I have no other choice. I'm so, so sorry.": 'Что ж, видимо, другого выбора у меня нет. Я очень, очень сожалею.',
        "I won't kill any of you. I've had enough.": 'Я никого из вас убивать не буду. С меня хватит.',
        'The tower calls for the strongest. Come, then.': 'Башня зовёт сильнейшего. Что ж, подходите.',
        'So be it. My path ends here, by my own hand.': 'Да будет так. Мой путь кончается здесь, моей же рукой.',
        "Fine. Let's get this over with.": 'Ладно. Давайте покончим с этим.',
        "...I don't want to kill anyone anymore.": '...Я больше не хочу никого убивать.',
        'Someone has to make it out and tell this story.': 'Кто-то должен выбраться и рассказать эту историю.',
        "I'd rather kill myself than become a murderer.": 'Лучше я покончу с собой, чем стану убийцей.',
        "I'm sorry... I have to try.": 'Прости... Я должна попытаться.',
        "I don't want to hurt anyone.": 'Я не хочу никому причинять боль.',
        'Only one leaves. It will be me.': 'Уйдёт только один. Это буду я.',
        'If I have to fight for my life, so be it.': 'Если я вынужден сражаться за свою жизнь, так и быть.',
        "I don't want to hurt anyone. I will leave of my own will.": 'Я не хочу никому причинять боль. Я уйду добровольно.',
        'The Sulfur God can have me.': 'Пусть Серный бог забирает меня.',
        "I didn't come this far to walk away with nothing.": 'Я не для того прошёл весь этот путь, чтобы уйти ни с чем.',
        "It ends with you, Per'kele.": 'На тебе всё и закончится, Перкеле.',
        "I'll break this circle, even if it kills me.": 'Я разорву этот круг, даже если это меня убьёт.',
        "I won't fight you. Let it end here.": 'Я не стану с вами драться. Пусть всё кончится здесь.',
        // final "The Fourth Festival" (el texto del autor del co-op, ver docs/ENDING_FOURTH_FESTIVAL.md)
        'Cheat: play the ending The Fourth Festival': 'Чит: показать концовку The Fourth Festival',
        // figuras de barro (liberar a los concursantes)
        'A small figure of sulfur. It looks like {name}...': 'Маленькая фигурка из серы. В ней угадывается {name}...',
        'Something moves inside the sulfur. The moon is looking at you through its eyes.': 'Внутри серы что-то шевелится. Луна смотрит на вас её глазами.',
        'Touch it': 'Прикоснуться',
        'The sulfur figure crumbles to yellow dust. {name} is free.': 'Фигурка из серы рассыпается жёлтой пылью. {name} — свободен(на).',
        'Every contestant is free. The tower is waiting for all of you.': 'Все участники свободны. Башня ждёт вас всех.',
        'The stone slab trembles under your hands.': 'Каменная плита дрожит под вашими руками.',
        'No one is left for the festival to claim. Every contestant is free.': 'Фестивалю больше некого забрать. Все участники свободны.',
        'The door of the tower opens for all of you.': 'Дверь башни открывается для всех вас.',
        'Cheat: free all contestants': 'Чит: освободить всех участников',
        'The game restarts in this language...': 'Игра перезапускается на этом языке...', 'Game language: ': 'Язык игры: ',
        'After a restart of the game (save first)': 'После перезапуска игры (сначала сохранитесь)',
        "Language of the co-op mod (its menus, messages and scenes) - and of the whole game, if the Russian translation is installed (after a restart). Online: the host's.":
            'Язык мода (меню, сообщения, сцены) — и всей игры, если установлен русский перевод (после перезапуска). По сети — как у хоста.', 'Dead': 'Мёртв(а)',
        // en lo alto de la torre, todos juntos (el texto del autor del co-op: docs/PERKELE_TOGETHER.md)
        'Ah, you are finally here. For the first time in the history of the festival, the winner is not alone.': 'А, вот вы наконец и здесь. Впервые в истории фестиваля победитель оказывается не один.',
        'By the rules of the festival, there can be only one winner.': 'По правилам фестиваля победитель должен быть только один.',
        'The most worthy one. The one who will keep walking the path of Chaos.': 'Достойнейший. Тот, кто продолжит идти по пути Хаоса.',
        'Take his place': 'Занять его место', 'Break the circle': 'Разорвать круг',
        'Then attack. Let us see what your unity is worth.': 'Тогда нападайте. Посмотрим, чего стоит ваше единство.',
        'I see there are still some sensible ones among you.': 'Вижу, в ваших рядах ещё остались здравомыслящие.',
        'All that is left is to decide which of you is the most worthy.': 'Вам осталось лишь решить, кто из вас самый достойный.',
        'I will have to perform one more ritual, then. Farewell, foolish little creature.': 'Придётся проводить ещё один ритуал. Прощай, глупое маленькое существо.',
        'Impressive...': 'Впечатляет...',
        'But my death changes nothing. The festival will return.': 'Но моя смерть ничего не изменит. Фестиваль вернётся.',
        'I will join you.': 'Я присоединюсь к вам.',
        'No more festivals.': 'Больше никаких фестивалей.',
        'The Broken Circle': 'Разорванный круг',
        'Side against side': 'Сторона против стороны', 'Only one may take his place': 'Его место может занять только один',
        'Cheat: play the ending The Broken Circle': 'Чит: показать концовку The Broken Circle',
        ' and ': ' и ', 'The Fourth Festival': 'Четвёртый фестиваль', 'Ending': 'Концовка',
        'The winner of the third festival never climbed the tower.': 'Победитель третьего фестиваля так и не поднялся на башню.',
        'The fate of all the contestants will remain unknown.': 'Судьба всех участников останется неизвестной.',
        'But soon, in Prehevil, the fourth festival': 'Но вскоре в Прехевиле начнётся четвёртый фестиваль',
        'of Termina will begin.': 'Термина.'
    };
    // [regex, plantilla]: $1.. = lo capturado (traducido si es una frase de EXACT)
    const I18N_RU_PATTERNS = [
        [/^(.+)'s body$/, 'Тело: $1'], [/^A (.+) could bring them back$/, '$1 может вернуть его'], [/^No (.+)$/, 'Нет: $1'],
        [/^(.+) is back from the dead$/, '$1 снова среди живых'], [/^(.+) paid with their mind$/, '$1 заплатил(а) рассудком'],
        [/^(\d+) contestants are dead$/, 'Погибло участников: $1'], [/^Contestants left: (\d+)$/, 'Осталось участников: $1'],
        [/^Contestants left: (\d+) \(the tower opens at 1, alone in the party\)$/, 'Осталось участников: $1 (башня откроется при 1, когда в отряде никого)'],
        [/^(.+)'s torch died down$/, 'Факел погас: $1'],
        [/^(.+) is free$/, '$1 — свободен(на)'], [/^Freed contestants: (\d+)\/(\d+)$/, 'Освобождено участников: $1/$2'],
        [/^Freed contestants: (\d+)\/(\d+), too late for (\d+)$/, 'Освобождено участников: $1/$2, поздно для: $3'],
        [/^Cheat: teleport to the sulfur figure of (.+)$/, 'Чит: телепорт к фигурке из серы ($1)'],
        [/^Cheat: party: < (.+) > \(in party: OK removes\)$/, 'Чит: отряд: < $1 > (в отряде: OK убирает)'],
        [/^Cheat: party: < (.+) > \(OK adds\)$/, 'Чит: отряд: < $1 > (OK добавляет)'],
        [/^Cheat: marriage of flesh with < (.+) >  \(after the menu\)$/, 'Чит: брак плоти с < $1 >  (после меню)'],
        [/^Cheat: teleport: < (.+) >$/, 'Чит: телепорт: < $1 >'],
        [/^Cheat: teleport to the sulfur figure: < (.+) >$/, 'Чит: телепорт к фигурке из серы: < $1 >'],
        [/^Cheat: teleport to the character: < (.+) >$/, 'Чит: телепорт к персонажу: < $1 >'],
        [/^(.+) is in the party$/, '$1 в отряде'], [/^(.+) is not on any map now$/, '$1 сейчас нет ни на одной карте'],
        [/^Place (\d+) of (\d+) - OK again for the next$/, 'Место $1 из $2 — ещё раз OK — следующее'],
        [/^Cheat: teleport to the sulfur figure: < (.+) > \(free\)$/, 'Чит: телепорт к фигурке из серы: < $1 > (свободен)'],
        [/^Cheat: teleport to the sulfur figure: < (.+) > \(turned\)$/, 'Чит: телепорт к фигурке из серы: < $1 > (превратился)'],
        [/^P(\d+) attacks P(\d+)!$/, 'P$1 нападает на P$2!'], [/^P(\d+) attacks everyone!$/, 'P$1 нападает на всех!'],
        [/^(.+) vs (.+) - from behind: (.+) loses the first turn$/, '$1 против $2 — сзади: $3 пропускает первый ход'],
        [/^(.+) - to the death$/, '$1 — насмерть'], [/^(.+) ends their own life$/, '$1 обрывает свою жизнь'], [/^(.+) ends their own life\.$/, '$1 обрывает свою жизнь.'],
        [/^(.+) walks on alone$/, '$1 идёт дальше один'], [/^(.+) joins the fight$/, '$1 вступает в бой'], [/^helping P(\d+)$/, 'помогает P$1'],
        [/^(.+) is down$/, '$1 выбыл(а)'], [/^(\d+) sides still fighting$/, 'Ещё дерутся сторон: $1'], [/^(.+): (.+) cut off!$/, '$1: $2 — отрублено!'],
        [/^(.+) runs away$/, '$1 убегает'], [/^You killed (.+) - you play P1: (.+)$/, 'Вы убили: $1 — теперь вы P1: $2'],
        [/^(.+) is dead$/, '$1 мёртв(а)'], [/^(.+) is the protagonist now\. You are P(\d+): wait for a character, or a soul stone$/, 'Теперь герой — $1. Вы — P$2: ждите персонажа или камень душ'],
        [/^(.+) is the protagonist now$/, 'Теперь главный герой — $1'], [/^(.+) killed (.+)$/, '$1 убил(а): $2'],
        [/^P(\d+), take P1's controls - (.+)'s player takes P(\d+)'s$/, 'P$1, возьмите управление P1; игрок за $2 — управление P$3'],
        [/^(.+) died - (.+) takes over$/, '$1 погиб(ла) — героем становится $2'], [/^(.+) takes over$/, 'Героем становится $1'],
        [/^Network error: (.*)$/, 'Ошибка сети: $1'],
        [/^Different game language: host (.+), you (.+)$/, 'Разный язык игры: у хоста $1, у вас $2'],
        [/^The host plays the game in Russian, your copy of the game is not translated: install the full archive of the mod$/, 'У хоста игра на русском, а ваша копия игры не переведена (меню мода — это ещё не перевод): установите мод из полного архива'], [/^(.+) fighting$/, 'Дерутся: $1'], [/^(.+) fighting here$/, 'Здесь дерутся: $1'], [/^Slot (\d+)$/, 'Слот $1'],
        [/^Slot (\d+)  -  Shift\+F7 to load it$/, 'Слот $1  —  Shift+F7 — загрузить'],
        [/^P(\d+) disconnected$/, 'P$1 отключился'], [/^P(\d+) plays their character until the battle ends$/, 'P$1 ведёт его персонажа до конца боя'],
        [/^Their character follows the party until they come back$/, 'Его персонаж идёт с отрядом, пока он не вернётся'],
        [/^Watching P(\d+)'s battle$/, 'Вы смотрите бой P$1'], [/^P(\d+) joins the battle$/, 'P$1 вступает в бой'], [/^P(\d+) is in a battle$/, 'P$1 в бою'],
        [/^PCs out of sync \((.+)\)$/, 'ПК разошлись ($1)'], [/^Network game: you are P(\d+)$/, 'Сетевая игра: вы — P$1'], [/^Players: (.+)$/, 'Игроки: $1'],
        [/^(.+) joined$/, 'Вошли: $1'], [/^Back in sync$/, 'Снова синхронно'],
        [/^P(\d+) connected$/, 'P$1 подключился'], [/^(.+)  -  Options > Co-op > Network game to start$/, '$1  —  Опции > Кооп > Сетевая игра, чтобы начать'],
        [/^Everybody is ready - starting in (\d+)\.\.\.$/, 'Все готовы — старт через $1...'], [/^A player could not join \((.+)\)$/, 'Игрок не смог войти ($1)'],
        [/^P(\d+) is ready$/, 'P$1 готов'], [/^P(\d+) is not ready$/, 'P$1 не готов'], [/^(\d+)\/(\d+) ready$/, 'Готовы: $1/$2'],
        [/^Network: cannot open port (.+)$/, 'Сеть: не открыть порт $1'], [/^Connected to the host as P(\d+)$/, 'Подключено к хосту как P$1'],
        [/^PvP: on - to the death$/, 'PvP: вкл — насмерть'], [/^PvP: on - not to the death$/, 'PvP: вкл — не насмерть'], [/^PvP: off$/, 'PvP: выкл'],
        [/^Revive with soul stones: off - death is for good$/, 'Воскрешение камнем душ: выкл — смерть навсегда'], [/^Revive with soul stones: on$/, 'Воскрешение камнем душ: вкл'],
        [/^Played characters' NPCs: shown$/, 'NPC персонажей игроков: видны'], [/^Played characters' NPCs: hidden$/, 'NPC персонажей игроков: скрыты'],
        [/^Cheats on$/, 'Читы включены'], [/^Cheats off$/, 'Читы выключены'], [/^Online game open  -  your IP: (.+)$/, 'Сетевая игра открыта  —  ваш IP: $1'],
        [/^Player (\d+) is away$/, 'Игрок $1 отошёл'], [/^(.+) plays (.+)  -  any button to come back$/, '$1 ведёт: $2  —  любая кнопка, чтобы вернуться'],
        [/^Player (\d+) is back$/, 'Игрок $1 вернулся'], [/^Player (\d+)$/, 'Игрок $1'],
        [/^Player (\d+) is waiting for (.+)$/, 'Игрок $1 ждёт: $2'], [/^(.+) left the party for good$/, '$1 навсегда покидает отряд'], [/^Player (\d+) said no$/, 'Игрок $1 отказался'],
        [/^Player (\d+) takes the next free character  -  (.+) to choose now$/, 'Игрок $1 возьмёт следующего свободного персонажа  —  $2: выбрать сейчас'],
        [/^Comes back with them  -  (.+) to play someone else now$/, 'Вернётся вместе с ним  —  $1: играть за другого сейчас'], [/^Player (\d+) is now (.+)$/, 'Игрок $1 теперь: $2'], [/^(.+) stays with Player (\d+)$/, '$1 остаётся у игрока $2'],
        [/^Make room and press (.+) again$/, 'Освободите место и снова нажмите $1'], [/^(.+)  -  Press G to change camera$/, '$1  —  G — сменить камеру'],
        [/^Co-op restored: (.+)$/, 'Кооператив восстановлен: $1'], [/^P1 took (.+) from Player (\d+)$/, 'P1 забрал $1 у игрока $2'],
        [/^Co-op mod v(.+) is available$/, 'Доступна версия мода v$1'], [/^You have v(.+?)  -  (.+)$/, 'У вас v$1  —  $2'],
        [/^Cheat: get 1 (.+)$/, 'Чит: получить 1 $1'], [/^P(\d+) is in their menu\.\.\.$/, 'P$1 в своём меню...'],
        [/^Attack (.+) \(P(\d+)\)\? To the death\.$/, 'Напасть на $1 (P$2)? Насмерть.'], [/^Attack (.+) \(P(\d+)\)\?$/, 'Напасть на $1 (P$2)?'],
        [/^A fight between players, to the death\. Join it\?$/, 'Драка между игроками, насмерть. Вмешаться?'], [/^A fight between players\. Join it\?$/, 'Драка между игроками. Вмешаться?'],
        [/^Help P(\d+) \((.+)\)$/, 'Помочь P$1 ($2)'], [/^Help P(\d+)$/, 'Помочь P$1'], [/^P(\d+) - (.+)\. What will you do\?$/, 'P$1 — $2. Что ты сделаешь?'], [/^P(\d+) - (.+)\. What will you say\?$/, 'P$1 — $2. Что ты скажешь?'],
        [/^Use the (.+) to bring (.+) back\?$/, 'Использовать $1, чтобы вернуть: $2?'],
        [/^(.+): "(.+)"$/, '$1: «$2»'],
        [/^< (.+) >$/, '< $1 >'], [/^< P(\d+) >$/, '< P$1 >'], [/^P(\d+) plays it \(was waiting\)$/, 'P$1 играет им (ждал)'],
        [/^You are the host \(P1\)\. Your IP: (.+)  port (\d+)$/, 'Вы хост (P1). Ваш IP: $1  порт $2'], [/^Lobby: (.+)$/, 'Лобби: $1'],
        [/^Joining (.+) - connected as P(.+)$/, 'Подключение к $1 — вы P$2'], [/^Joining (.+) - connecting\.\.\.$/, 'Подключение к $1 — соединяемся...'],
        [/^In the network game as P(\d+)\.$/, 'В сетевой игре как P$1.'], [/^Playing \((.+)\)$/, 'Играем ($1)'], [/^Playing as P(\d+)$/, 'Играете за P$1'],
        [/^Not let in: (.+)$/, 'Не пустили: $1'], [/^Connecting to (.+)\.\.\.$/, 'Подключение к $1...'],
        [/^Start now \((\d+)\/(\d+) ready - starts by itself when all are\)$/, 'Начать ($1/$2 готовы — начнётся само, когда готовы все)'],
        [/^(\d+) frames$/, '$1 кадр.'], [/^Slot (\d+): (.+) \(Lv (\d+)\)$/, 'Слот $1: $2 (ур. $3)']
    ];
    const I18N_RU_FRAGMENTS = [
        ['  (now ', '  (сейчас '], ['  (more in Co-op settings)', '  (подробнее в настройках кооператива)'], [' (host)', ' (хост)'], [' - ready', ' — готов'],
        [' - waiting', ' — ждёт'], ['immortal', 'бессмертие'], ['one-hit', 'с одного удара'], ['limbs', 'конечности'], ['  (dead)', '  (мёртв)'], [', password', ', пароль'],
        [' vs ', ' против ']
    ];

    function trRu(text) {
        if (typeof text !== 'string' || !text) return text;
        const lead = /^\s*/.exec(text)[0];
        const core = text.slice(lead.length);
        if (Object.prototype.hasOwnProperty.call(I18N_RU_EXACT, core)) return lead + I18N_RU_EXACT[core];
        for (const pair of I18N_RU_PATTERNS) {
            const m = pair[0].exec(core);
            if (!m) continue;
            return lead + pair[1].replace(/\$(\d)/g, (x, i) => {
                const g = m[Number(i)] || '';
                return g && g.length < core.length ? trRu(g) : g;
            });
        }
        let out = core;
        I18N_RU_FRAGMENTS.forEach(f => { if (out.indexOf(f[0]) >= 0) out = out.split(f[0]).join(f[1]); });
        return lead + out;
    }
    // El juego traducido (www/lang/..., ver main.js) tiene en ruso los nombres de objetos, estados,
    // enemigos, personajes...: lo que el mod busca por su nombre lo busca por el nombre en ingles (los
    // archivos de la propia www/data, que no cambian).
    const englishDb = {};
    function englishName(kind, obj) {
        if (!obj) return '';
        if (!window.$coopGameLang || window.$coopGameLang === 'en') return obj.name || '';
        if (englishDb[kind] === undefined) {
            englishDb[kind] = null;
            try {
                const fs = require('fs'), path = require('path');
                const file = path.join(path.dirname(process.mainModule.filename), 'data', kind + '.json');
                englishDb[kind] = JSON.parse(String(fs.readFileSync(file, 'utf8')).replace(/^\uFEFF/, ''));
            } catch (e) {
                englishDb[kind] = null;
            }
        }
        const en = englishDb[kind] && englishDb[kind][obj.id];
        return (en && en.name) || obj.name || '';
    }

    function coopLanguage() {
        try {
            return coopSettings.language || 'en';
        } catch (e) {
            return 'en'; // (aun cargando el plugin)
        }
    }
    const uiNames = window.$coopLanguages || {"en":"English","ru":"Русский","es":"Español","pt-br":"Português (Brasil)","fr":"Français","de":"Deutsch","it":"Italiano","uk":"Українська","pl":"Polski","tr":"Türkçe","zh-cn":"简体中文","zh-tw":"繁體中文","ja":"日本語","ko":"한국어","th":"ไทย","id":"Bahasa Indonesia","vi":"Tiếng Việt","ar":"العربية","cs":"Čeština","hu":"Magyar","nl":"Nederlands","ro":"Română","sv":"Svenska","fi":"Suomi"};
    const menuKeys = ["Language","Game language","Co-op","Co-op settings...","Network game...","Host online","Join online","Auto (by ping)","Camera","Shared","Cheats","On","Off","Yes","No","Check for updates","Mode","Games found","Host's IP","Port","Password","Bring character","Input delay","Battles","Ping on screen","Open the game for other players","Connect to the host","Disconnect","I'm ready","Waiting for players to connect...","Host (I am P1)","Join a host","Searching...","Together","Attack","Leave","Game over","Close the game (stop hosting)","When P2-P4 die","Keep players' characters"];
    const menuData = {
  "es": [
    "Idioma",
    "Idioma del juego",
    "Cooperativo",
    "Ajustes de cooperativo...",
    "Partida en red...",
    "Crear partida",
    "Unirse en línea",
    "Auto (según ping)",
    "Cámara",
    "Compartida",
    "Trucos",
    "Sí",
    "No",
    "Sí",
    "No",
    "Buscar actualizaciones",
    "Modo",
    "Partidas",
    "IP del anfitrión",
    "Puerto",
    "Contraseña",
    "Traer personaje",
    "Retardo de entrada",
    "Combates",
    "Mostrar ping",
    "Abrir partida para otros jugadores",
    "Conectar al anfitrión",
    "Desconectar",
    "Estoy listo",
    "Esperando a otros jugadores...",
    "Anfitrión (P1)",
    "Unirse",
    "Buscando...",
    "Juntos",
    "Atacar",
    "Salir",
    "Fin de partida",
    "Cerrar partida",
    "Al morir P2-P4",
    "Conservar personajes"
  ],
  "pt-br": [
    "Idioma",
    "Idioma do jogo",
    "Cooperativo",
    "Opções do cooperativo...",
    "Jogo em rede...",
    "Criar partida",
    "Entrar online",
    "Auto (pelo ping)",
    "Câmera",
    "Compartilhada",
    "Trapaças",
    "Sim",
    "Não",
    "Sim",
    "Não",
    "Verificar atualizações",
    "Modo",
    "Partidas",
    "IP do anfitrião",
    "Porta",
    "Senha",
    "Trazer personagem",
    "Atraso de entrada",
    "Batalhas",
    "Mostrar ping",
    "Abrir partida para outros jogadores",
    "Conectar ao anfitrião",
    "Desconectar",
    "Estou pronto",
    "Aguardando jogadores...",
    "Anfitrião (P1)",
    "Entrar",
    "Buscando...",
    "Juntos",
    "Atacar",
    "Sair",
    "Fim de jogo",
    "Fechar partida",
    "Quando P2-P4 morrem",
    "Manter personagens"
  ],
  "fr": [
    "Langue",
    "Langue du jeu",
    "Coop",
    "Options de coop...",
    "Partie en réseau...",
    "Héberger en ligne",
    "Rejoindre en ligne",
    "Auto (ping)",
    "Caméra",
    "Commune",
    "Triches",
    "Activé",
    "Désactivé",
    "Oui",
    "Non",
    "Chercher des mises à jour",
    "Mode",
    "Parties trouvées",
    "IP de l’hôte",
    "Port",
    "Mot de passe",
    "Importer un perso",
    "Délai des touches",
    "Combats",
    "Afficher le ping",
    "Ouvrir la partie aux autres joueurs",
    "Se connecter à l’hôte",
    "Déconnexion",
    "Je suis prêt",
    "En attente de joueurs...",
    "Hôte (P1)",
    "Rejoindre",
    "Recherche...",
    "Ensemble",
    "Attaquer",
    "Quitter",
    "Fin de partie",
    "Fermer la partie",
    "Mort de P2-P4",
    "Garder les personnages"
  ],
  "de": [
    "Sprache",
    "Spielsprache",
    "Koop",
    "Koop-Einstellungen...",
    "Netzwerkspiel...",
    "Spiel hosten",
    "Online beitreten",
    "Auto (Ping)",
    "Kamera",
    "Gemeinsam",
    "Cheats",
    "An",
    "Aus",
    "Ja",
    "Nein",
    "Nach Updates suchen",
    "Modus",
    "Spiele",
    "Host-IP",
    "Port",
    "Passwort",
    "Figur mitnehmen",
    "Eingabeverzug",
    "Kämpfe",
    "Ping anzeigen",
    "Spiel für andere öffnen",
    "Mit Host verbinden",
    "Trennen",
    "Bereit",
    "Warte auf Spieler...",
    "Host (P1)",
    "Beitreten",
    "Suche...",
    "Gemeinsam",
    "Angreifen",
    "Gehen",
    "Spiel vorbei",
    "Spiel schließen",
    "Tod von P2-P4",
    "Figuren behalten"
  ],
  "it": [
    "Lingua",
    "Lingua di gioco",
    "Co-op",
    "Impostazioni co-op...",
    "Partita in rete...",
    "Ospita online",
    "Unisciti online",
    "Auto (ping)",
    "Telecamera",
    "Condivisa",
    "Trucchi",
    "Sì",
    "No",
    "Sì",
    "No",
    "Cerca aggiornamenti",
    "Modalità",
    "Partite trovate",
    "IP host",
    "Porta",
    "Password",
    "Porta personaggio",
    "Ritardo input",
    "Battaglie",
    "Mostra ping",
    "Apri la partita ad altri giocatori",
    "Connettiti all’host",
    "Disconnetti",
    "Sono pronto",
    "In attesa di giocatori...",
    "Host (P1)",
    "Unisciti",
    "Ricerca...",
    "Insieme",
    "Attacca",
    "Esci",
    "Fine partita",
    "Chiudi la partita",
    "Morte di P2-P4",
    "Mantieni personaggi"
  ],
  "uk": [
    "Мова",
    "Мова гри",
    "Кооператив",
    "Налаштування кооперативу...",
    "Мережева гра...",
    "Створити гру",
    "Приєднатися",
    "Авто (за пінгом)",
    "Камера",
    "Спільна",
    "Чити",
    "Увімк.",
    "Вимк.",
    "Так",
    "Ні",
    "Перевірити оновлення",
    "Режим",
    "Знайдені ігри",
    "IP хоста",
    "Порт",
    "Пароль",
    "Взяти персонажа",
    "Затримка вводу",
    "Бої",
    "Показувати пінг",
    "Відкрити гру для інших",
    "З’єднатися з хостом",
    "Від’єднатися",
    "Я готовий",
    "Очікування гравців...",
    "Хост (P1)",
    "Приєднатися",
    "Пошук...",
    "Разом",
    "Атакувати",
    "Вийти",
    "Кінець гри",
    "Закрити гру",
    "Загибель P2-P4",
    "Зберігати персонажів"
  ],
  "pl": [
    "Język",
    "Język gry",
    "Kooperacja",
    "Opcje kooperacji...",
    "Gra sieciowa...",
    "Utwórz grę",
    "Dołącz online",
    "Auto (ping)",
    "Kamera",
    "Wspólna",
    "Kody",
    "Wł.",
    "Wył.",
    "Tak",
    "Nie",
    "Sprawdź aktualizacje",
    "Tryb",
    "Znalezione gry",
    "IP hosta",
    "Port",
    "Hasło",
    "Wczytaj postać",
    "Opóźnienie wejścia",
    "Walki",
    "Pokazuj ping",
    "Otwórz grę dla innych graczy",
    "Połącz z hostem",
    "Rozłącz",
    "Gotowe",
    "Oczekiwanie na graczy...",
    "Host (P1)",
    "Dołącz",
    "Szukanie...",
    "Razem",
    "Atakuj",
    "Wyjdź",
    "Koniec gry",
    "Zamknij grę",
    "Śmierć P2-P4",
    "Zachowaj postacie"
  ],
  "tr": [
    "Dil",
    "Oyun dili",
    "Ortak oyun",
    "Ortak oyun ayarları...",
    "Ağ oyunu...",
    "Oyun kur",
    "Oyuna katıl",
    "Otomatik (ping)",
    "Kamera",
    "Ortak",
    "Hileler",
    "Açık",
    "Kapalı",
    "Evet",
    "Hayır",
    "Güncellemeleri denetle",
    "Mod",
    "Bulunan oyunlar",
    "Sunucu IP’si",
    "Port",
    "Şifre",
    "Karakter getir",
    "Girdi gecikmesi",
    "Savaşlar",
    "Ping göster",
    "Oyunu diğer oyunculara aç",
    "Sunucuya bağlan",
    "Bağlantıyı kes",
    "Hazırım",
    "Oyuncular bekleniyor...",
    "Sunucu (P1)",
    "Katıl",
    "Aranıyor...",
    "Birlikte",
    "Saldır",
    "Ayrıl",
    "Oyun bitti",
    "Oyunu kapat",
    "P2-P4 ölünce",
    "Karakterleri koru"
  ],
  "zh-cn": [
    "语言",
    "游戏语言",
    "合作模式",
    "合作设置...",
    "网络游戏...",
    "创建房间",
    "加入房间",
    "自动（延迟）",
    "镜头",
    "共享",
    "作弊",
    "开",
    "关",
    "是",
    "否",
    "检查更新",
    "模式",
    "找到的房间",
    "主机 IP",
    "端口",
    "密码",
    "导入角色",
    "输入延迟",
    "战斗",
    "显示延迟",
    "向其他玩家开放游戏",
    "连接主机",
    "断开连接",
    "我准备好了",
    "等待玩家加入...",
    "主机 (P1)",
    "加入游戏",
    "搜索中...",
    "一起",
    "攻击",
    "离开",
    "游戏结束",
    "关闭房间",
    "P2-P4 死亡时",
    "保留玩家角色"
  ],
  "zh-tw": [
    "語言",
    "遊戲語言",
    "合作模式",
    "合作設定...",
    "網路遊戲...",
    "建立房間",
    "加入房間",
    "自動（延遲）",
    "鏡頭",
    "共用",
    "作弊",
    "開",
    "關",
    "是",
    "否",
    "檢查更新",
    "模式",
    "找到的房間",
    "主機 IP",
    "連接埠",
    "密碼",
    "匯入角色",
    "輸入延遲",
    "戰鬥",
    "顯示延遲",
    "開放其他玩家加入",
    "連線至主機",
    "中斷連線",
    "我準備好了",
    "等待玩家加入...",
    "主機 (P1)",
    "加入遊戲",
    "搜尋中...",
    "一起",
    "攻擊",
    "離開",
    "遊戲結束",
    "關閉房間",
    "P2-P4 死亡時",
    "保留玩家角色"
  ],
  "ja": [
    "言語",
    "ゲーム言語",
    "協力プレイ",
    "協力プレイ設定...",
    "ネットワーク対戦・協力...",
    "部屋を作る",
    "部屋に参加",
    "自動（Ping）",
    "カメラ",
    "共有",
    "チート",
    "オン",
    "オフ",
    "はい",
    "いいえ",
    "更新を確認",
    "モード",
    "見つかった部屋",
    "ホストのIP",
    "ポート",
    "パスワード",
    "キャラ持ち込み",
    "入力遅延",
    "戦闘",
    "Pingを表示",
    "部屋を公開する",
    "ホストに接続",
    "切断",
    "準備完了",
    "参加者を待っています...",
    "ホスト (P1)",
    "参加する",
    "検索中...",
    "一緒に戦う",
    "攻撃",
    "離れる",
    "ゲームオーバー",
    "部屋を閉じる",
    "P2-P4が死亡した時",
    "キャラを維持"
  ],
  "ko": [
    "언어",
    "게임 언어",
    "협동",
    "협동 설정...",
    "네트워크 게임...",
    "방 만들기",
    "게임 참가",
    "자동 (핑)",
    "카메라",
    "공유",
    "치트",
    "켜기",
    "끄기",
    "예",
    "아니요",
    "업데이트 확인",
    "모드",
    "찾은 게임",
    "호스트 IP",
    "포트",
    "비밀번호",
    "캐릭터 가져오기",
    "입력 지연",
    "전투",
    "핑 표시",
    "다른 플레이어에게 공개",
    "호스트에 연결",
    "연결 해제",
    "준비 완료",
    "참가자 대기 중...",
    "호스트 (P1)",
    "참가",
    "검색 중...",
    "함께",
    "공격",
    "나가기",
    "게임 종료",
    "방 닫기",
    "P2-P4 사망 시",
    "캐릭터 유지"
  ],
  "th": [
    "ภาษา",
    "ภาษาเกม",
    "ร่วมเล่น",
    "ตั้งค่าร่วมเล่น...",
    "เกมเครือข่าย...",
    "สร้างห้อง",
    "เข้าร่วมออนไลน์",
    "อัตโนมัติ (ปิง)",
    "กล้อง",
    "ใช้ร่วมกัน",
    "สูตรโกง",
    "เปิด",
    "ปิด",
    "ใช่",
    "ไม่",
    "ตรวจหาอัปเดต",
    "โหมด",
    "เกมที่พบ",
    "IP โฮสต์",
    "พอร์ต",
    "รหัสผ่าน",
    "นำตัวละครมา",
    "หน่วงการควบคุม",
    "การต่อสู้",
    "แสดงปิง",
    "เปิดให้ผู้เล่นอื่นเข้าร่วม",
    "เชื่อมต่อกับโฮสต์",
    "ตัดการเชื่อมต่อ",
    "พร้อมแล้ว",
    "รอผู้เล่น...",
    "โฮสต์ (P1)",
    "เข้าร่วม",
    "กำลังค้นหา...",
    "ด้วยกัน",
    "โจมตี",
    "ออก",
    "จบเกม",
    "ปิดห้อง",
    "เมื่อ P2-P4 ตาย",
    "เก็บตัวละครไว้"
  ],
  "id": [
    "Bahasa",
    "Bahasa game",
    "Kooperatif",
    "Pengaturan kooperatif...",
    "Game jaringan...",
    "Buat sesi",
    "Gabung daring",
    "Otomatis (ping)",
    "Kamera",
    "Bersama",
    "Curang",
    "Aktif",
    "Nonaktif",
    "Ya",
    "Tidak",
    "Periksa pembaruan",
    "Mode",
    "Game ditemukan",
    "IP host",
    "Port",
    "Kata sandi",
    "Bawa karakter",
    "Jeda input",
    "Pertarungan",
    "Tampilkan ping",
    "Buka game untuk pemain lain",
    "Hubungkan ke host",
    "Putuskan",
    "Saya siap",
    "Menunggu pemain...",
    "Host (P1)",
    "Gabung",
    "Mencari...",
    "Bersama",
    "Serang",
    "Keluar",
    "Permainan berakhir",
    "Tutup sesi",
    "Saat P2-P4 mati",
    "Pertahankan karakter"
  ],
  "vi": [
    "Ngôn ngữ",
    "Ngôn ngữ trò chơi",
    "Chơi chung",
    "Cài đặt chơi chung...",
    "Chơi qua mạng...",
    "Tạo phòng",
    "Vào phòng",
    "Tự động (ping)",
    "Camera",
    "Chung",
    "Gian lận",
    "Bật",
    "Tắt",
    "Có",
    "Không",
    "Kiểm tra cập nhật",
    "Chế độ",
    "Phòng đã tìm thấy",
    "IP chủ phòng",
    "Cổng",
    "Mật khẩu",
    "Mang nhân vật",
    "Độ trễ đầu vào",
    "Chiến đấu",
    "Hiện ping",
    "Mở phòng cho người chơi khác",
    "Kết nối với chủ phòng",
    "Ngắt kết nối",
    "Tôi đã sẵn sàng",
    "Đang chờ người chơi...",
    "Chủ phòng (P1)",
    "Tham gia",
    "Đang tìm...",
    "Cùng nhau",
    "Tấn công",
    "Rời đi",
    "Kết thúc",
    "Đóng phòng",
    "Khi P2-P4 chết",
    "Giữ nhân vật"
  ],
  "ar": [
    "اللغة",
    "لغة اللعبة",
    "اللعب التعاوني",
    "إعدادات التعاون...",
    "اللعب عبر الشبكة...",
    "استضافة لعبة",
    "الانضمام للعبة",
    "تلقائي (زمن الاتصال)",
    "الكاميرا",
    "مشتركة",
    "الغش",
    "تشغيل",
    "إيقاف",
    "نعم",
    "لا",
    "التحقق من التحديثات",
    "الوضع",
    "الألعاب المتاحة",
    "عنوان المضيف",
    "المنفذ",
    "كلمة المرور",
    "جلب شخصية",
    "تأخير الإدخال",
    "المعارك",
    "إظهار زمن الاتصال",
    "فتح اللعبة للاعبين آخرين",
    "الاتصال بالمضيف",
    "قطع الاتصال",
    "أنا جاهز",
    "انتظار اللاعبين...",
    "المضيف (P1)",
    "انضمام",
    "جار البحث...",
    "معًا",
    "هجوم",
    "مغادرة",
    "انتهت اللعبة",
    "إنهاء الاستضافة",
    "عند موت P2-P4",
    "الاحتفاظ بالشخصيات"
  ],
  "cs": [
    "Jazyk",
    "Jazyk hry",
    "Kooperace",
    "Nastavení kooperace...",
    "Síťová hra...",
    "Založit hru",
    "Připojit se",
    "Auto (ping)",
    "Kamera",
    "Společná",
    "Cheaty",
    "Zap.",
    "Vyp.",
    "Ano",
    "Ne",
    "Zkontrolovat aktualizace",
    "Režim",
    "Nalezené hry",
    "IP hostitele",
    "Port",
    "Heslo",
    "Přinést postavu",
    "Zpoždění vstupu",
    "Souboje",
    "Zobrazit ping",
    "Otevřít hru pro ostatní",
    "Připojit k hostiteli",
    "Odpojit",
    "Připraven",
    "Čekání na hráče...",
    "Hostitel (P1)",
    "Připojit se",
    "Hledání...",
    "Společně",
    "Zaútočit",
    "Odejít",
    "Konec hry",
    "Zavřít hru",
    "Smrt P2-P4",
    "Zachovat postavy"
  ],
  "hu": [
    "Nyelv",
    "Játék nyelve",
    "Kooperatív",
    "Kooperatív beállítások...",
    "Hálózati játék...",
    "Játék indítása",
    "Csatlakozás",
    "Automatikus (ping)",
    "Kamera",
    "Közös",
    "Csalások",
    "Be",
    "Ki",
    "Igen",
    "Nem",
    "Frissítések keresése",
    "Mód",
    "Talált játékok",
    "Gazda IP-címe",
    "Port",
    "Jelszó",
    "Karakter betöltése",
    "Bemeneti késés",
    "Harcok",
    "Ping kijelzése",
    "Játék megnyitása másoknak",
    "Kapcsolódás a gazdához",
    "Kilépés",
    "Készen állok",
    "Várakozás játékosokra...",
    "Gazda (P1)",
    "Csatlakozás",
    "Keresés...",
    "Együtt",
    "Támadás",
    "Távozás",
    "Játék vége",
    "Játék bezárása",
    "P2-P4 halálakor",
    "Karakterek megtartása"
  ],
  "nl": [
    "Taal",
    "Speltaal",
    "Coöp",
    "Coöp-instellingen...",
    "Netwerkspel...",
    "Spel hosten",
    "Online meedoen",
    "Auto (ping)",
    "Camera",
    "Gedeeld",
    "Cheats",
    "Aan",
    "Uit",
    "Ja",
    "Nee",
    "Updates zoeken",
    "Modus",
    "Spellen gevonden",
    "IP van host",
    "Poort",
    "Wachtwoord",
    "Personage meenemen",
    "Invoervertraging",
    "Gevechten",
    "Ping tonen",
    "Spel openen voor anderen",
    "Verbinden met host",
    "Verbinding verbreken",
    "Ik ben klaar",
    "Wachten op spelers...",
    "Host (P1)",
    "Meedoen",
    "Zoeken...",
    "Samen",
    "Aanvallen",
    "Vertrekken",
    "Spel afgelopen",
    "Spel sluiten",
    "Dood van P2-P4",
    "Personages behouden"
  ],
  "ro": [
    "Limbă",
    "Limba jocului",
    "Cooperare",
    "Setări cooperare...",
    "Joc în rețea...",
    "Găzduiește",
    "Alătură-te",
    "Automat (ping)",
    "Cameră",
    "Comună",
    "Trucuri",
    "Activat",
    "Dezactivat",
    "Da",
    "Nu",
    "Caută actualizări",
    "Mod",
    "Jocuri găsite",
    "IP gazdă",
    "Port",
    "Parolă",
    "Adu personaj",
    "Întârziere comenzi",
    "Lupte",
    "Arată ping",
    "Deschide jocul altor jucători",
    "Conectare la gazdă",
    "Deconectare",
    "Sunt gata",
    "Se așteaptă jucători...",
    "Gazdă (P1)",
    "Participă",
    "Se caută...",
    "Împreună",
    "Atacă",
    "Pleacă",
    "Sfârșitul jocului",
    "Închide jocul",
    "La moartea P2-P4",
    "Păstrează personajele"
  ],
  "sv": [
    "Språk",
    "Spelspråk",
    "Samarbete",
    "Samarbetsinställningar...",
    "Nätverksspel...",
    "Skapa spel",
    "Anslut online",
    "Auto (ping)",
    "Kamera",
    "Delad",
    "Fusk",
    "På",
    "Av",
    "Ja",
    "Nej",
    "Sök efter uppdateringar",
    "Läge",
    "Hittade spel",
    "Värdens IP",
    "Port",
    "Lösenord",
    "Ta med figur",
    "Inmatningsfördröjning",
    "Strider",
    "Visa ping",
    "Öppna spelet för andra",
    "Anslut till värden",
    "Koppla från",
    "Jag är redo",
    "Väntar på spelare...",
    "Värd (P1)",
    "Anslut",
    "Söker...",
    "Tillsammans",
    "Anfall",
    "Lämna",
    "Spelet slut",
    "Stäng spelet",
    "När P2-P4 dör",
    "Behåll figurer"
  ],
  "fi": [
    "Kieli",
    "Pelin kieli",
    "Yhteispeli",
    "Yhteispelin asetukset...",
    "Verkkopeli...",
    "Luo peli",
    "Liity peliin",
    "Auto (viive)",
    "Kamera",
    "Yhteinen",
    "Huijaukset",
    "Päällä",
    "Pois",
    "Kyllä",
    "Ei",
    "Tarkista päivitykset",
    "Tila",
    "Löydetyt pelit",
    "Isännän IP",
    "Portti",
    "Salasana",
    "Tuo hahmo",
    "Syöttöviive",
    "Taistelut",
    "Näytä viive",
    "Avaa peli muille pelaajille",
    "Yhdistä isäntään",
    "Katkaise yhteys",
    "Olen valmis",
    "Odotetaan pelaajia...",
    "Isäntä (P1)",
    "Liity",
    "Haetaan...",
    "Yhdessä",
    "Hyökkää",
    "Poistu",
    "Peli päättyi",
    "Sulje peli",
    "P2-P4 kuolevat",
    "Säilytä hahmot"
  ]
};
    const gamePacks = window.$coopGamePacks || {en:''};
    const uiCodes = Object.keys(uiNames);
    const downloads = window.$coopDownloads || {};
    const sources = window.$coopSources || {};
    const builtins = window.$coopBuiltin || {};
    const customNames = window.$coopCustom || {};
    const gameCodes = uiCodes.concat(['ca'],Object.keys(customNames).filter(k => k !== 'ca' && uiCodes.indexOf(k) < 0)).filter(k => Object.prototype.hasOwnProperty.call(gamePacks,k) || downloads[k] || (window.$coopImport && k !== "ru" && k !== "ca"));
    const gameName = k => (customNames[k] && customNames[k].name) || (k === 'ca' ? 'Català' : uiNames[k]) || k.toUpperCase();
    const needsDownload = k => downloads[k] && !gamePacks[k];
    const needsImport = k => k !== "en" && !downloads[k] && !gamePacks[k];
    let downloading = false;
    // Draw Arabic runs together so the canvas can shape and reorder connected letters.
    if (window.$coopGameLang === 'ar') {
        const drawChar = Window_Base.prototype.processNormalCharacter;
        Window_Base.prototype.processNormalCharacter = function(state) {
            const run = /^[^\x1b\n\r\f]+/.exec(state.text.slice(state.index));
            if (!run || !/[؀-ۿ]/.test(run[0])) return drawChar.call(this,state);
            state.index += run[0].length;
            const w = this.textWidth(run[0]);
            this.contents.drawText(run[0],state.x,state.y,w + 4,state.height);
            state.x += w;
        };
    }
    function menuText(text) {
        if (typeof text !== 'string') return text;
        const id = coopSettings.uiLanguage;
        if (id === 'ru' && text.indexOf('← → Choose.') === 0) return '← → Выбор. ОК применить. MT — автоперевод. Сохранитесь и перезапустите игру.';
        if (id === 'ru') return text === 'Game language' ? 'Язык игры' : trRu(text);
        if (!menuData[id]) return text;
        const key = text.trim().replace(/^< (.+) >$/, '$1');
        const i = menuKeys.indexOf(key);
        return i < 0 ? text : text.replace(key, menuData[id][i]);
    }
    function tr(text) {
        return coopLanguage() === 'ru' ? trRu(text) : text;
    }

    // la letra del juego puede no tener cirilico (Termina: Cardo): esas letras con Crimson Text, si el
    // juego la trae (si no, la del sistema)
    const CYRILLIC_FONT = 'CoopCyrillic';
    let cyrillicFont = false;
    (function() {
        let file = '';
        try {
            const fs = require('fs'), path = require('path');
            const base = path.join(path.dirname(process.mainModule.filename), 'fonts');
            if (fs.existsSync(path.join(base, 'CrimsonText-Regular.ttf'))) file = 'CrimsonText-Regular.ttf';
        } catch (e) {
            file = '';
        }
        if (!file || typeof Graphics === 'undefined' || !Graphics.loadFont) return;
        try {
            Graphics.loadFont(CYRILLIC_FONT, 'fonts/' + file);
            cyrillicFont = true;
        } catch (e) {
            cyrillicFont = false;
        }
    })();
    function withCyrillic(face) {
        return cyrillicFont && face && face.indexOf(CYRILLIC_FONT) < 0 ? face + ', ' + CYRILLIC_FONT : face;
    }

    function getRenderer() {
        if (Graphics.app && Graphics.app.renderer) return Graphics.app.renderer;
        if (Graphics._renderer && Graphics._renderer.gl) return Graphics._renderer;
        return null;
    }

    function pixiIs5() {
        return typeof PIXI !== 'undefined' && String(PIXI.VERSION).charAt(0) >= '5';
    }

    function makeRenderTexture(w, h) {
        return pixiIs5()
            ? PIXI.RenderTexture.create({ width: w, height: h })
            : PIXI.RenderTexture.create(w, h);
    }

    // Modo de mezcla "DST_IN" (resultado = destino x alfa del origen) para unir huecos de luz.
    // Pixi 5 lo trae; en Pixi 4 (RPG Maker MV) se registra uno propio.
    const CUSTOM_DST_IN = 40;
    function dstInMode() {
        const r = getRenderer();
        if (!r || !r.gl) return null;
        if (pixiIs5()) {
            return (PIXI.BLEND_MODES && PIXI.BLEND_MODES.DST_IN !== undefined) ? PIXI.BLEND_MODES.DST_IN : null;
        }
        const table = PIXI.utils && PIXI.utils.premultiplyBlendMode;
        if (!r.state || !r.state.blendModes || !table) return null;
        if (!r.state.blendModes[CUSTOM_DST_IN]) {
            r.state.blendModes[CUSTOM_DST_IN] = [r.gl.ZERO, r.gl.SRC_ALPHA];
            table[0][CUSTOM_DST_IN] = CUSTOM_DST_IN;
            table[1][CUSTOM_DST_IN] = CUSTOM_DST_IN;
        }
        return CUSTOM_DST_IN;
    }

    function canUnionLights() {
        return dstInMode() !== null;
    }

    function inScene(klass) {
        return typeof klass !== 'undefined' && SceneManager._scene instanceof klass;
    }

    function messageBusy() {
        return typeof $gameMessage !== 'undefined' && $gameMessage && $gameMessage.isBusy();
    }

    // =========================================================================
    // JUGADORES
    // n = 1 -> $gamePlayer ; n = 2/3/4 -> $gamePlayer2 / $gamePlayer3 / $gamePlayer4
    // =========================================================================

    function coopPlayer(n) {
        if (n === 1) return $gamePlayer;
        if (n < 2 || n > MAX_PLAYERS) return null;
        return window['$gamePlayer' + n] || null;
    }

    function setCoopPlayer(n, player) {
        window['$gamePlayer' + n] = player;
    }

    // P2..P4 activos (cada uno solo existe si existe el anterior)
    function extraPlayers() {
        const list = [];
        for (let n = 2; n <= MAX_PLAYERS; n++) {
            const p = coopPlayer(n);
            if (p) list.push(p);
        }
        return list;
    }

    function allPlayers() {
        return [$gamePlayer].concat(extraPlayers());
    }

    function playerCount() {
        return 1 + extraPlayers().length;
    }

    function colorOf(n) {
        return PLAYER_COLORS[n] || COLOR_P2;
    }

    // Hay co-op si hay al menos un jugador extra (no tiene por que ser P2: el anfitrion
    // puede quitarle el personaje a P2 y que P3 siga jugando)
    function coopOn() {
        for (let n = 2; n <= MAX_PLAYERS; n++) {
            if (window['$gamePlayer' + n]) return true;
        }
        return false;
    }

    function coopActive() {
        return coopOn() || CoopState.selecting > 0;
    }

    // =========================================================================
    // DUENO DE CADA PERSONAJE EN BATALLA
    // 2 jugadores: posiciones 1,3,5 -> P1 ; 2,4 -> P2
    // 3 jugadores: posiciones 1,4 -> P1 ; 2,5 -> P2 ; 3 -> P3
    // 4 jugadores: posiciones 1,5 -> P1 ; 2 -> P2 ; 3 -> P3 ; 4 -> P4
    // =========================================================================

    // Personaje principal de un jugador (el que lleva por el mapa): 0 = no es de nadie
    // (con toda la partida: en un combate aparte members() son solo los que luchan)
    function mainOwnerOf(actor) {
        const members = $gameParty.allMembers();
        if (members[0] === actor) return 1;
        for (let n = 2; n <= MAX_PLAYERS; n++) {
            const p = coopPlayer(n);
            if (p && actor && p._coopActorId === actor.actorId()) return n;
        }
        return 0;
    }

    // Reparto que eligio el anfitrion en el menu "Co-op": actorId -> jugador (0 = IA)
    function assignedOwnerOf(actor) {
        const table = $gameSystem && $gameSystem._coopOwners;
        if (!table || !actor) return undefined;
        const owner = table[actor.actorId()];
        if (owner === 0) return 0;
        return (owner >= 1 && coopPlayer(owner)) ? owner : undefined;
    }

    // Quien controla al personaje en combate: el suyo para cada jugador, los demas segun el
    // reparto del anfitrion y, si no lo hay, por turnos (2 jugadores: 1,3,5 -> P1 ; 2,4 -> P2)
    function battleOwnerOf(actor) {
        const idx = $gameParty.allMembers().indexOf(actor);
        if (idx < 0) return 1;
        const main = mainOwnerOf(actor);
        if (main) return takeoverOf(main) || main;
        const assigned = assignedOwnerOf(actor);
        if (assigned !== undefined) return assigned || 1;
        const owners = [1].concat(extraPlayers().map(p => p.coopIndex()));
        return owners[idx % owners.length];
    }

    // quien lleva el personaje de un jugador ausente (0 = la IA); si ese tambien se fue, el siguiente
    function takeoverOf(n) {
        let t = CoopState.away[n] ? CoopState.awayTo[n] || 0 : 0;
        for (let i = 0; i < 4 && t && CoopState.away[t]; i++) t = CoopState.awayTo[t] || 0;
        return t && !CoopState.away[t] ? t : 0;
    }

    // Jugador ausente: su personaje lucha con la IA y en el mapa sigue a P1.
    // Se activa si su mando se desconecta o desde el menu "Co-op"; se quita con cualquier tecla suya.
    // takeover: el jugador que manda su personaje en el combate (si no, la IA)
    function setPlayerAway(n, on, takeover) {
        const p = coopPlayer(n);
        if (n < 2 || !p || !!CoopState.away[n] === on) return;
        if (on) {
            CoopState.away[n] = true;
            if (takeover && takeover !== n) CoopState.awayTo[n] = takeover;
            // su menu abierto pasa a P1 (si no, nadie podria cerrarlo)
            if (CoopState.menuOwner === n) CoopState.menuOwner = 1;
            const actor = p.actor();
            const who = takeoverOf(n) ? 'P' + takeoverOf(n) : 'AI';
            CoopUI.banner('Player ' + n + ' is away', who + ' plays ' + (actor ? actor.name() : 'the character') + '  -  any button to come back', colorOf(n), 200);
        } else {
            delete CoopState.away[n];
            delete CoopState.awayTo[n];
            CoopUI.banner('Player ' + n + ' is back', '', colorOf(n), 110);
        }
    }

    function isAiControlled(actor) {
        const main = mainOwnerOf(actor);
        if (main >= 2) return coopOn() && !!CoopState.away[main] && !takeoverOf(main);
        return coopOn() && !mainOwnerOf(actor) && assignedOwnerOf(actor) === 0;
    }

    // =========================================================================
    // DIALOGOS: las opciones las elige el jugador que activo el evento
    // =========================================================================

    // Cada evento recuerda que jugador lo activo (1 = P1, autoejecutables, etc.)
    const _Game_Event_start = Game_Event.prototype.start;
    Game_Event.prototype.start = function() {
        _Game_Event_start.call(this);
        if (this._starting) this._coopStarter = CoopState.starting || 1;
    };

    function startEventAs(n, event) {
        const before = CoopState.starting;
        CoopState.starting = n;
        try {
            event.start();
        } finally {
            CoopState.starting = before;
        }
    }

    function messageInputActive() {
        const scene = SceneManager._scene;
        if (!scene) return false;
        const mw = scene._messageWindow;
        const windows = [
            mw && mw._choiceWindow, mw && mw._numberWindow, mw && mw._itemWindow,        // MV
            scene._choiceListWindow, scene._numberInputWindow, scene._eventItemWindow    // MZ
        ];
        return windows.some(w => w && w.active);
    }

    // Jugador (2-4) que elige la respuesta ahora mismo, o 0
    function choiceOwner() {
        if (!coopOn() || !inScene(Scene_Map) || !$gameMap.isEventRunning()) return 0;
        if (!messageInputActive()) return 0;
        if (CoopState.askPlayer >= 2 && coopPlayer(CoopState.askPlayer)) return CoopState.askPlayer;
        const n = $gameMap._interpreter._coopStarter || 0;
        return (n >= 2 && coopPlayer(n)) ? n : 0;
    }

    // ---- EL EVENTO "VE" AL JUGADOR QUE LO ACTIVO ----------------------------------
    // En los eventos, "el jugador" (personaje -1) pasa por Game_Interpreter.character: leer su
    // posicion o direccion, condiciones de hacia donde mira, rutas de movimiento, animaciones
    // y globos. Si el evento lo activo P2-P4, ese personaje es el suyo. El interprete recuerda
    // quien lo activo al empezar (eventos paralelos y automaticos: P1).

    const _Game_Interpreter_clear = Game_Interpreter.prototype.clear;
    Game_Interpreter.prototype.clear = function() {
        _Game_Interpreter_clear.call(this);
        this._coopStarter = 0;
    };

    const _Game_Interpreter_setupChild = Game_Interpreter.prototype.setupChild;
    Game_Interpreter.prototype.setupChild = function(list, eventId) {
        _Game_Interpreter_setupChild.call(this, list, eventId);
        if (this._childInterpreter) this._childInterpreter._coopStarter = this._coopStarter;
    };

    const _Game_Map_setupStartingMapEvent = Game_Map.prototype.setupStartingMapEvent;
    Game_Map.prototype.setupStartingMapEvent = function() {
        const event = this.events().find(ev => ev.isStarting());
        const started = _Game_Map_setupStartingMapEvent.call(this);
        if (started && event) this._interpreter._coopStarter = event._coopStarter || 1;
        return started;
    };

    // Eventos comunes que lanza un objeto usado desde el menu de P2-P4
    const _Game_Temp_reserveCommonEvent = Game_Temp.prototype.reserveCommonEvent;
    Game_Temp.prototype.reserveCommonEvent = function(commonEventId) {
        _Game_Temp_reserveCommonEvent.call(this, commonEventId);
        this._coopReservedBy = CoopState.menuOwner >= 1 ? CoopState.menuOwner : 0;
    };

    const _Game_Interpreter_setupReservedCommonEvent = Game_Interpreter.prototype.setupReservedCommonEvent;
    Game_Interpreter.prototype.setupReservedCommonEvent = function() {
        const by = $gameTemp._coopReservedBy || 0;
        const started = _Game_Interpreter_setupReservedCommonEvent.call(this);
        if (started) {
            this._coopStarter = by;
            $gameTemp._coopReservedBy = 0;
        }
        return started;
    };

    const _Game_Interpreter_character = Game_Interpreter.prototype.character;
    Game_Interpreter.prototype.character = function(param) {
        if (param < 0 && this._coopStarter >= 2 && !$gameParty.inBattle()) {
            const p = coopPlayer(this._coopStarter);
            if (p) return p;
        }
        return _Game_Interpreter_character.call(this, param);
    };

    // Quien tiene el control del teclado en este momento: 0 = nadie en particular
    function coopInputOwner() {
        if (CoopState.selecting) return CoopState.selecting;
        if (!coopOn()) return 0;
        if (inScene(Scene_Battle) && BattleManager.isInputting()) {
            const actor = BattleManager.actor();
            return actor ? battleOwnerOf(actor) : 1;
        }
        if (CoopState.menuOwner && !inScene(Scene_Map) && !inScene(Scene_Battle)) return CoopState.menuOwner;
        return choiceOwner();
    }

    // =========================================================================
    // CONTROLES
    // =========================================================================

    Input.keyMapper[87] = 'up';       // W
    Input.keyMapper[83] = 'down';     // S
    Input.keyMapper[65] = 'left';     // A
    Input.keyMapper[68] = 'right';    // D

    // Only network packets produce virtual buttons for guests.
    const PAD_NAMES = { up: 'Up', down: 'Down', left: 'Left', right: 'Right', ok: 'A', cancel: 'B', shift: 'X' };

    function padCode(n, action) {
        return 'Pad' + n + PAD_NAMES[action];
    }

    // Mientras hay co-op, las teclas de P2..P4 llegan a RPG Maker con un keyCode "virtual"
    // propio de cada jugador, asi nunca se confunden con las de P1 ni entre ellas.
    const KEY_ACTIONS = ['up', 'down', 'left', 'right', 'ok', 'cancel', 'shift'];
    const ACTION_BUTTON = { up: 'up', down: 'down', left: 'left', right: 'right', ok: 'ok', cancel: 'escape' };
    const CODE_TO_KEY = {};
    const PLAYER_KEY_MAP = { 2: {}, 3: {}, 4: {} };
    const VIRTUAL_OK = [];
    const KEY_HELP = {};
    const JOIN_KEY_NAME = {};

    function rebuildKeyTables() {
        Object.keys(CODE_TO_KEY).forEach(code => delete CODE_TO_KEY[code]);
        VIRTUAL_OK.length = 0;
        for (let n = 2; n <= MAX_PLAYERS; n++) {
            PLAYER_KEY_MAP[n] = {};
            KEY_ACTIONS.forEach((action, i) => {
                const vk = 1000 + n * 10 + i;
                CODE_TO_KEY[padCode(n, action)] = { player: n, action: action, vk: vk };
                if (ACTION_BUTTON[action]) PLAYER_KEY_MAP[n][vk] = ACTION_BUTTON[action];
                if (action === 'ok') VIRTUAL_OK.push(vk);
            });
        }

        for (let n = 2; n <= MAX_PLAYERS; n++) {
            KEY_HELP[n] = 'Arrows / WASD: move    Enter / A: select    Esc / B: cancel';
            JOIN_KEY_NAME[n] = 'OK';
        }
    }
    rebuildKeyTables();

    function coopKeyOf(e) {
        if (!e.__net) return null;
        return CODE_TO_KEY[e.code] || null;
    }

    function virtualEvent(e, k) {
        return {
            keyCode: k.vk, code: e.code, key: e.key, location: e.location, repeat: e.repeat,
            ctrlKey: e.ctrlKey, altKey: e.altKey, shiftKey: e.shiftKey, metaKey: e.metaKey,
            preventDefault: function() {}
        };
    }

    // Devuelve el mapa de teclas valido para cada contexto (sin tocar el original)
    function buildMapper(base, owner) {
        if (owner >= 2) return Object.assign({}, PLAYER_KEY_MAP[owner]);
        const m = Object.assign({}, base);
        delete m[37]; delete m[38]; delete m[39]; delete m[40];
        // P1 siempre tiene WASD (algunos juegos reescriben el mapa de teclas, p.ej. YEP_KeyboardConfig)
        m[87] = 'up'; m[65] = 'left'; m[83] = 'down'; m[68] = 'right';
        if (owner === 1 || (inScene(Scene_Map) && !messageBusy())) {
            delete m[13];
        } else {
            // dialogos y menus: el Aceptar de cualquier jugador avanza (como el Enter del mod original)
            for (const vk of VIRTUAL_OK) m[vk] = 'ok';
        }
        return m;
    }

    function withMapper(input, fn) {
        const base = input.keyMapper;
        if (!coopActive()) {
            fn();
            return;
        }
        input.keyMapper = buildMapper(base, coopInputOwner());
        try {
            fn();
        } finally {
            input.keyMapper = base;
        }
    }

    function isMapIdle() {
        return inScene(Scene_Map) && $gamePlayer && !$gameMap.isEventRunning() &&
            !messageBusy() && !CoopState.selecting && !!$gameParty.leader();
    }

    const _Input_onKeyDown = Input._onKeyDown;
    Input._onKeyDown = function(event) {
        // X en el mapa antes de que P2 se una = unirse (no abre el menu)
        const k = coopKeyOf(event);
        if (k && coopActive()) {
            event.preventDefault();
            const ev = virtualEvent(event, k);
            withMapper(this, () => _Input_onKeyDown.call(this, ev));
            return;
        }
        // Aceptar de P3 antes de que haya co-op: no debe abrir el menu de P1 (Numpad 0 = cancelar)
        if (k && k.player === 3 && k.action === 'ok' && isMapIdle()) return;
        withMapper(this, () => _Input_onKeyDown.call(this, event));
    };

    const _Input_onKeyUp = Input._onKeyUp;
    Input._onKeyUp = function(event) {
        const k = coopKeyOf(event);
        const active = coopActive();
        // las teclas de P2/P3 no sueltan las de P1 (p.ej. Shift derecho vs. Shift izquierdo)
        if (!k || !active) _Input_onKeyUp.call(this, event);
        if (k || active) {
            // soltar la tecla en todos los contextos para que nunca quede "pegada"
            const ev = k ? virtualEvent(event, k) : event;
            const base = this.keyMapper;
            for (let owner = 0; owner <= MAX_PLAYERS; owner++) {
                this.keyMapper = buildMapper(base, owner);
                try {
                    _Input_onKeyUp.call(this, ev);
                } finally {
                    this.keyMapper = base;
                }
            }
        }
    };

    const _Input_update = Input.update;
    Input.update = function() {
        if (coopActive()) {
            const owner = coopInputOwner();
            if (owner !== CoopState.lastOwner) {
                CoopState.lastOwner = owner;
                this.clear();
            }
        } else {
            CoopState.lastOwner = 0;
        }
        _Input_update.call(this);
    };

    // =========================================================================
    // TECLAS DE P2/P3 Y CAMARA
    // =========================================================================

    function coopKeyDown(e) {
        const onMap = inScene(Scene_Map);

        if (e.keyCode === KEY_CAMERA && !e.repeat && coopOn()) {
            CoopView.cycleCamera();
        }

        const k = coopKeyOf(e);
        if (!k) return;
        if (CoopState.away[k.player]) {
            // la tecla con la que vuelve no cuenta para nada mas (no habla con quien tenga delante)
            setPlayerAway(k.player, false);
            return;
        }
        const keys = playerInput[k.player];
        if (k.action === 'ok') {
            if (onMap) {
                keys.ok = true;
                if ((k.player >= 3 || coopOn()) && !coopPlayer(k.player)) keys.join = true;
            }
        } else if (k.action === 'cancel') {
            // Cancelar en el mapa = abrir el menu propio (ver MENUS DE CADA JUGADOR)
            if (onMap && coopPlayer(k.player) && isMapIdle()) keys.menu = true;
        } else {
            keys[k.action] = true;
        }
    }

    function coopKeyUp(e) {

        const k = coopKeyOf(e);
        if (!k) return;
        const keys = playerInput[k.player];
        if (k.action === 'ok') {
            keys.ok = false;
            if (k.player >= 3 || coopOn()) keys.join = false;
        } else if (k.action === 'cancel') {
            keys.menu = false;
        } else {
            keys[k.action] = false;
        }
    }

    window.addEventListener('keydown', coopKeyDown);
    window.addEventListener('keyup', coopKeyUp);

    // =========================================================================
    // CONTROLES: MANDOS
    // Network input and controller state.
    function fakeKeyEvent(code) {
        return { code: code, keyCode: -1, key: '', location: 0, repeat: false, preventDefault: function() {} };
    }

    function padList(nav) {
        return (nav && nav.getGamepads && nav.getGamepads()) || [];
    }

    function connectedPads() {
        return padList(navigator);
    }

    Input._pollGamepads = function() {
        const pads = connectedPads();
        for (let i = 0; i < pads.length; i++) {
            const gamepad = pads[i];
            if (gamepad && gamepad.connected) this._updateGamepadState(gamepad);
        }
    };

    const P1_NET_BUTTON = { up: 'up', down: 'down', left: 'left', right: 'right', ok: 'ok', cancel: 'escape', shift: 'shift' };

    const _Input_updateGamepadState = Input._updateGamepadState;
    // el modo en red (LocalCoop_Net) se queda los mandos para mandarlos por la red
    let padCapture = null;

    Input._updateGamepadState = function(gamepad) {
        if (padCapture) {
            padCapture(gamepad);
            return;
        }
        _Input_updateGamepadState.call(this, gamepad);
    };

    // Persist assignments for network snapshots.
    // SESION GUARDADA (AutoRejoin): quien jugaba y con que mando
    // =========================================================================

    function saveCoopSession() {
        if (typeof $gameSystem === 'undefined' || !$gameSystem) return;
        const actors = {};
        extraPlayers().forEach(p => { actors[p.coopIndex()] = p._coopActorId; });
        Object.keys(CoopState.parked).forEach(n => { if (CoopState.parked[n].actorId) actors[n] = CoopState.parked[n].actorId; });
        $gameSystem._coopSession = { players: extraPlayers().map(p => p.coopIndex()).concat(Object.keys(CoopState.parked).map(Number)), actors: actors };
    }

    // =========================================================================
    // CARTELES (union de P2, camara, etc.)
    // =========================================================================

    function drawBox(bitmap, w, h, color, alpha) {
        bitmap.fillRect(0, 0, w, h, 'rgba(0,0,0,' + (alpha === undefined ? 0.80 : alpha) + ')');
        bitmap.fillRect(0, 0, 6, h, color);
        bitmap.fillRect(0, 0, w, 2, color);
        bitmap.fillRect(0, h - 2, w, 2, color);
    }

    function Sprite_CoopBanner() {
        this.initialize.apply(this, arguments);
    }

    Sprite_CoopBanner.prototype = Object.create(Sprite.prototype);
    Sprite_CoopBanner.prototype.constructor = Sprite_CoopBanner;

    Sprite_CoopBanner.prototype.initialize = function(title, sub, color, duration) {
        Sprite.prototype.initialize.call(this);
        const w = Math.min(Graphics.width - 40, 560);
        const h = sub ? 92 : 62;
        const bitmap = new Bitmap(w, h);
        drawBox(bitmap, w, h, color);
        bitmap.fontFace = mainFont();
        bitmap.textColor = '#ffffff';
        bitmap.outlineColor = 'rgba(0,0,0,0.9)';
        bitmap.outlineWidth = 4;
        bitmap.fontSize = 30;
        bitmap.drawText(title, 18, sub ? 6 : 0, w - 30, sub ? 50 : h, 'center');
        if (sub) {
            bitmap.fontSize = 20;
            bitmap.textColor = '#d8d8d8';
            bitmap.drawText(sub, 18, 50, w - 30, 34, 'center');
        }
        this.bitmap = bitmap;
        this.anchor.x = 0.5;
        this.anchor.y = 0;
        this.x = Graphics.width / 2;
        this._bannerH = h;
        this._targetY = 20;
        this._life = 0;
        this._duration = duration || 160;
        this.y = -h;
    };

    Sprite_CoopBanner.prototype.update = function() {
        Sprite.prototype.update.call(this);
        this._life++;
        const slide = 18;
        const fade = 30;
        if (this._life <= slide) {
            const t = this._life / slide;
            this.y = -this._bannerH + (this._targetY + this._bannerH) * (1 - Math.pow(1 - t, 3));
        } else {
            this.y = this._targetY;
        }
        if (this._life > this._duration - fade) {
            this.opacity = Math.max(0, 255 * (this._duration - this._life) / fade);
        }
        if (this._life >= this._duration) {
            if (this.parent) this.parent.removeChild(this);
            if (this.bitmap && this.bitmap.destroy) this.bitmap.destroy();
            this.bitmap = null;
        }
    };

    const CoopUI = {
        banner(title, sub, color, duration) {
            const scene = SceneManager._scene;
            if (!scene) return;
            // un solo cartel a la vez: reemplaza al anterior
            if (scene._coopBanner && scene._coopBanner.parent) {
                scene._coopBanner.parent.removeChild(scene._coopBanner);
                if (scene._coopBanner.destroy) scene._coopBanner.destroy();
            }
            scene._coopBanner = new Sprite_CoopBanner(tr(title), tr(sub), color || COLOR_P2, duration);
            scene.addChild(scene._coopBanner);
        }
    };

    // =========================================================================
    // CARTEL PERMANENTE DE TURNO EN BATALLA
    // =========================================================================

    function Sprite_CoopTurn() {
        this.initialize.apply(this, arguments);
    }

    Sprite_CoopTurn.prototype = Object.create(Sprite.prototype);
    Sprite_CoopTurn.prototype.constructor = Sprite_CoopTurn;

    Sprite_CoopTurn.prototype.initialize = function(y) {
        Sprite.prototype.initialize.call(this);
        this._w = 250;
        this._h = 30;
        this.bitmap = new Bitmap(this._w, this._h);
        this.anchor.x = 0.5;
        this.x = Graphics.width / 2;
        this.y = y === undefined ? 4 : y;
        this._key = '';
        this._pulse = 0;
        this.opacity = 0;
    };

    Sprite_CoopTurn.prototype.currentInfo = function() {
        if (!coopOn()) return null;
        if (inScene(Scene_Battle) && BattleManager.isInputting()) {
            const actor = BattleManager.actor();
            const owner = actor ? battleOwnerOf(actor) : 1;
            return { owner: owner, text: 'P' + owner + ' TURN - ' + (actor ? actor.name() : 'Party') };
        }
        // menus: de quien es el menu abierto
        if (CoopState.menuOwner && inScene(Scene_MenuBase)) {
            const n = CoopState.menuOwner;
            const p = coopPlayer(n);
            const actor = n === 1 ? $gameParty.leader() : (p && p.actor());
            return { owner: n, text: 'P' + n + ' MENU' + (actor ? ' - ' + actor.name() : '') };
        }
        // en el mapa: quien elige la respuesta del dialogo
        const n = choiceOwner();
        if (!n) return null;
        const actor = coopPlayer(n).actor();
        return { owner: n, text: 'P' + n + ' CHOOSES' + (actor ? ' - ' + actor.name() : '') };
    };

    Sprite_CoopTurn.prototype.redraw = function(info) {
        const bmp = this.bitmap;
        bmp.clear();
        drawBox(bmp, this._w, this._h, colorOf(info.owner), 0.45);
        bmp.fontFace = mainFont();
        bmp.outlineColor = 'rgba(0,0,0,0.8)';
        bmp.outlineWidth = 3;
        bmp.textColor = '#ffffff';
        bmp.fontSize = 18;
        bmp.drawText(info.text, 10, 0, this._w - 16, this._h, 'center');
    };

    Sprite_CoopTurn.prototype.update = function() {
        Sprite.prototype.update.call(this);
        const info = this.currentInfo();
        if (!info) {
            this._key = '';
            this.opacity = Math.max(0, this.opacity - 40);
            return;
        }
        const key = info.owner + ':' + info.text;
        if (key !== this._key) {
            this._key = key;
            this._pulse = 0;
            this.redraw(info);
        }
        this._pulse++;
        this.opacity = Math.min(215, this.opacity + 40);
    };

    const _Scene_Battle_createAllWindows = Scene_Battle.prototype.createAllWindows;
    Scene_Battle.prototype.createAllWindows = function() {
        _Scene_Battle_createAllWindows.call(this);
        this._coopTurnSprite = new Sprite_CoopTurn();
        this.addChild(this._coopTurnSprite);
    };

    const _Scene_Map_createAllWindows = Scene_Map.prototype.createAllWindows;
    Scene_Map.prototype.createAllWindows = function() {
        _Scene_Map_createAllWindows.call(this);
        this._coopTurnSprite = new Sprite_CoopTurn();
        this.addChild(this._coopTurnSprite);
    };

    // =========================================================================
    // CAPACIDAD DEL GRUPO Y 5.o INTEGRANTE (SOLO LOOK OUTSIDE)
    // =========================================================================

    const _Game_Party_maxBattleMembers = Game_Party.prototype.maxBattleMembers;
    Game_Party.prototype.maxBattleMembers = function() {
        if ($gameSystem && $gameSystem._unlockedFifthMember) {
            return 5;
        }
        return _Game_Party_maxBattleMembers ? _Game_Party_maxBattleMembers.call(this) : 4;
    };

    function partyCapacity() {
        return ($gameSystem && $gameSystem._unlockedFifthMember) ? 5 : $gameParty.maxBattleMembers();
    }

    Game_Party.prototype.isFull = function() {
        return this._actors.length >= partyCapacity();
    };

    const _Game_Party_addActor = Game_Party.prototype.addActor;
    Game_Party.prototype.addActor = function(actorId) {
        if (!this._actors.includes(actorId)) {
            if (this._actors.length < partyCapacity()) {
                this._actors.push(actorId);
                $gamePlayer.refresh();
                $gameMap.requestRefresh();
            }
        }
    };

    const _Window_MenuCommand_addOriginalCommands = Window_MenuCommand.prototype.addOriginalCommands;
    Window_MenuCommand.prototype.addOriginalCommands = function() {
        _Window_MenuCommand_addOriginalCommands.call(this);

        if (!isLookOutside()) return;
        if (this._list.some(cmd => cmd.symbol === 'godOfKnowledge')) return;

        const isUnlocked = ($gameSystem && $gameSystem._unlockedFifthMember);
        const text = isUnlocked ? "5° Miembro Activado" : "Dios Conocimiento ($1000)";
        this.addCommand(text, 'godOfKnowledge', !isUnlocked);
    };

    const _Scene_Menu_createCommandWindow = Scene_Menu.prototype.createCommandWindow;
    Scene_Menu.prototype.createCommandWindow = function() {
        _Scene_Menu_createCommandWindow.call(this);
        this._commandWindow.setHandler('coopAssign', () => SceneManager.push(Scene_CoopAssign));
        this._commandWindow.setHandler('godOfKnowledge', this.commandGodOfKnowledge.bind(this));
    };

    Scene_Menu.prototype.commandGodOfKnowledge = function() {
        if ($gameSystem._unlockedFifthMember) {
            this._commandWindow.activate();
            return;
        }

        const COST = 1000;

        if ($gameParty.gold() >= COST) {
            $gameParty.loseGold(COST);
            $gameSystem._unlockedFifthMember = true;

            $gameMessage.add("\\clDios del Conocimiento:\\cl");
            $gameMessage.add("Has pagado $1000 de oro al Dios del Conocimiento.");
            $gameMessage.add("Ahora tu grupo puede llevar hasta 5 miembros en combate.");

            if (typeof SoundManager !== 'undefined') {
                SoundManager.playShop();
            }
        } else {
            $gameMessage.add("\\clDios del Conocimiento:\\cl");
            $gameMessage.add("No tienes suficiente dinero ($1000 de oro).");
            $gameMessage.add("Vuelve cuando tengas el tributo necesario.");

            if (typeof SoundManager !== 'undefined') {
                SoundManager.playBuzzer();
            }
        }

        this.popScene();
        if (SceneManager._scene instanceof Scene_Map) {
            SceneManager._scene._messageWindow.startMessage();
        }
    };

    // =========================================================================
    // OCULTAR FOLLOWERS
    // =========================================================================

    // Con co-op, los seguidores del juego muestran solo a los personajes que no lleva ningun
    // jugador (los de P2-P4 ya tienen su propio personaje en el mapa). Asi un personaje que el
    // anfitrion "se queda" vuelve a ir detras de P1 como cualquier acompanante.
    if (typeof Game_Follower !== 'undefined') {
        const _Game_Follower_actor = Game_Follower.prototype.actor;
        Game_Follower.prototype.actor = function() {
            if (!coopOn()) return _Game_Follower_actor.call(this);
            const list = $gameParty.battleMembers().filter((a, i) => i === 0 || !mainOwnerOf(a));
            return list[this._memberIndex];
        };
    } else if (typeof Game_Player !== 'undefined' && Game_Player.prototype.showFollowers) {
        const _Game_Player_showFollowers = Game_Player.prototype.showFollowers;
        Game_Player.prototype.showFollowers = function() {
            if (coopOn()) return false;
            return _Game_Player_showFollowers.call(this);
        };
    }

    // =========================================================================
    // PERSONAJE DE P2
    // =========================================================================

    // Look Outside: P2 usa el actor 1/2 (el que no sea P1) copiando el aspecto de P1
    // (no usa $gameParty.leader() a proposito: eso instancia actores y se llamaria a si mismo
    //  mientras se construye uno nuevo)
    function isP2Actor(actor) {
        if (!actor || typeof $gameParty === 'undefined' || !$gameParty || !$dataSystem) return false;
        if (coopMode() !== 'clone') return false;
        const leaderId = $gameParty._actors[0];
        if (!leaderId) return false;
        const p2Id = (leaderId === 2) ? 1 : 2;
        return actor._actorId === p2Id;
    }

    // P2 siempre ocupa el 2.o lugar del grupo y P3 el 3.o (ver battleOwnerOf)
    function moveToSlot(actorId, slot) {
        const arr = $gameParty._actors;
        const i = arr.indexOf(actorId);
        if (i < 0) return;
        arr.splice(i, 1);
        arr.splice(Math.min(slot, arr.length), 0, actorId);
        $gamePlayer.refresh();
        $gameMap.requestRefresh();
    }

    function setupPersistentP2Actor() {
        const p1 = $gameParty.leader();
        if (!p1) return null;

        const p2ActorId = (p1.actorId() === 2) ? 1 : 2;
        const p2 = $gameActors.actor(p2ActorId);

        if (!$gameParty._actors.includes(p2ActorId)) {
            p2.setCharacterImage(p1.characterName(), p1.characterIndex());
            p2.setFaceImage(p1.faceName(), p1.faceIndex());
            p2.setBattlerImage(p1.battlerName());
            p2.changeClass(p1._classId, false);
            p2._equipLocks = [];

            const p1Equips = p1.equips();
            for (let i = 0; i < p1Equips.length; i++) {
                if (p1Equips[i]) {
                    p2.changeEquip(i, p1Equips[i]);
                }
            }

            p2._skills = [];
            const p1Skills = p1.skills();
            for (let i = 0; i < p1Skills.length; i++) {
                p2.learnSkill(p1Skills[i].id);
            }

            p2.changeExp(p1.currentExp(), false);
            p2._hp = p1.hp;
            p2._mp = p1.mp;
            p2.setName(p1.name() + " (P2)");

            $gameParty.addActor(p2ActorId);
        }

        if (p2) {
            p2._equipLocks = [];
        }
        moveToSlot(p2ActorId, 1);
        return p2;
    }

    // Juegos con varios personajes (Fear & Hunger): P2/P3 eligen uno
    function setupSelectedActor(actorId, n) {
        const actor = $gameActors.actor(actorId);
        if (!actor) return null;
        if (!$gameParty._actors.includes(actorId)) {
            $gameParty.addActor(actorId);
            if (!$gameParty._actors.includes(actorId)) return null; // grupo lleno
        }
        moveToSlot(actorId, n - 1);
        return actor;
    }

    // Lista para el selector. Usa los datos de la base sin crear actores nuevos en la partida.
    // Fear & Hunger 2: Termina - los 7 personajes con "SELECT" propio en el juego
    const TERMINA_PLAYABLE = [1, 3, 4, 5, 13, 14, 15];
    // Fear & Hunger 1 - Mercenario, Caballero, Sacerdote oscuro, Forastero y los companeros que se
    // pueden reclutar (Le'garde, Moonless, Nas'hrah); sin monstruos ni actores de prueba
    const FEARHUNGER1_PLAYABLE = [1, 3, 4, 5, 6, 7, 14];

    function defaultActorChoices() {
        const title = gameTitle();
        if (/termina/i.test(title)) return TERMINA_PLAYABLE;
        if (/fear\s*(&|and)\s*hunger/i.test(title)) return FEARHUNGER1_PLAYABLE;
        return [];
    }

    // n = jugador que elige: no puede elegir a los personajes de los jugadores anteriores
    function selectableActors(n) {
        const taken = [$gameParty._actors[0]].concat(extraPlayers().map(p => p._coopActorId));
        const choices = P2_ACTOR_CHOICES.length > 0 ? P2_ACTOR_CHOICES : defaultActorChoices();
        const ids = choices.length > 0
            ? choices
            : $dataActors.map((a, i) => (a && a.name && a.characterName) ? i : 0).filter(i => i > 0);
        return ids
            .filter(id => !taken.includes(id) && $dataActors[id])
            .map(id => {
                const data = $dataActors[id];
                const live = $gameActors._data[id];
                const classId = live ? live._classId : data.classId;
                return {
                    id: id,
                    name: live ? live.name() : data.name,
                    characterName: live ? live.characterName() : data.characterName,
                    characterIndex: live ? live.characterIndex() : data.characterIndex,
                    className: $dataClasses[classId] ? $dataClasses[classId].name : '',
                    level: live ? live.level : data.initialLevel,
                    inParty: $gameParty._actors.includes(id)
                };
            });
    }

    // Equipamiento sin restricciones para el P2 clonado (Look Outside)
    const _Game_Actor_canEquip = Game_Actor.prototype.canEquip;
    Game_Actor.prototype.canEquip = function(item) {
        if (isP2Actor(this)) return true;
        return _Game_Actor_canEquip ? _Game_Actor_canEquip.call(this, item) : true;
    };

    const _Game_Actor_isWeaponProficient = Game_Actor.prototype.isWeaponProficient;
    Game_Actor.prototype.isWeaponProficient = function(wtypeId) {
        if (isP2Actor(this)) return true;
        return _Game_Actor_isWeaponProficient ? _Game_Actor_isWeaponProficient.call(this, wtypeId) : true;
    };

    const _Game_Actor_isArmorProficient = Game_Actor.prototype.isArmorProficient;
    Game_Actor.prototype.isArmorProficient = function(atypeId) {
        if (isP2Actor(this)) return true;
        return _Game_Actor_isArmorProficient ? _Game_Actor_isArmorProficient.call(this, atypeId) : true;
    };

    const _Game_Actor_isEquipChangeOk = Game_Actor.prototype.isEquipChangeOk;
    Game_Actor.prototype.isEquipChangeOk = function(slotId) {
        if (isP2Actor(this)) return true;
        return _Game_Actor_isEquipChangeOk ? _Game_Actor_isEquipChangeOk.call(this, slotId) : true;
    };

    const _Game_Actor_equipSlots = Game_Actor.prototype.equipSlots;
    Game_Actor.prototype.equipSlots = function() {
        if (isP2Actor(this)) {
            const p1 = $gameActors._data[$gameParty._actors[0]];
            if (p1 && p1 !== this) return p1.equipSlots();
        }
        return _Game_Actor_equipSlots.call(this);
    };

    const _Window_EquipItem_includes = Window_EquipItem.prototype.includes;
    Window_EquipItem.prototype.includes = function(item) {
        if (this._actor && isP2Actor(this._actor)) {
            if (item === null) return true;
            if (this._slotId < 0) return false;
            const equipSlots = this._actor.equipSlots();
            return item.etypeId === equipSlots[this._slotId];
        }
        return _Window_EquipItem_includes.call(this, item);
    };

    const _Window_EquipItem_isEnabled = Window_EquipItem.prototype.isEnabled;
    Window_EquipItem.prototype.isEnabled = function(item) {
        if (this._actor && isP2Actor(this._actor)) return true;
        return _Window_EquipItem_isEnabled ? _Window_EquipItem_isEnabled.call(this, item) : true;
    };

    // =========================================================================
    // MENU DE SELECCION DE PERSONAJE PARA P2
    // =========================================================================

    function Window_CoopTitle() {
        this.initialize.apply(this, arguments);
    }

    Window_CoopTitle.prototype = Object.create(Window_Base.prototype);
    Window_CoopTitle.prototype.constructor = Window_CoopTitle;

    Window_CoopTitle.prototype.initialize = function(x, y, w, h, n) {
        this._coopPlayer = n || 2;
        Window_Base.prototype.initialize.apply(this, rectArgs(x, y, w, h));
        this.refresh();
    };

    Window_CoopTitle.prototype.refresh = function() {
        this.contents.clear();
        const w = this.contents.width;
        const n = this._coopPlayer;
        this.contents.fontSize = 26;
        this.contents.textColor = colorOf(n);
        this.contents.drawText('PLAYER ' + n + ' - Choose your character', 0, 0, w, 36, 'center');
        this.contents.fontSize = 18;
        this.contents.textColor = '#cfcfcf';
        this.contents.drawText(KEY_HELP[n] || '', 0, 38, w, 26, 'center');
    };

    function Window_CoopActorSelect() {
        this.initialize.apply(this, arguments);
    }

    Window_CoopActorSelect.prototype = Object.create(Window_Selectable.prototype);
    Window_CoopActorSelect.prototype.constructor = Window_CoopActorSelect;
    Window_CoopActorSelect.prototype._coopActors = [];

    Window_CoopActorSelect.prototype.initialize = function(x, y, w, h, actors) {
        this._coopActors = actors;
        this._coopBitmaps = actors.map(a => ImageManager.loadCharacter(a.characterName));
        this._coopPending = true;
        Window_Selectable.prototype.initialize.apply(this, rectArgs(x, y, w, h));
        this.refresh();
        this.select(0);
        this.activate();
    };

    // los sprites cargan en segundo plano: redibuja cuando esten listos
    Window_CoopActorSelect.prototype.update = function() {
        Window_Selectable.prototype.update.call(this);
        if (this._coopPending && this._coopBitmaps.every(b => b.isReady())) {
            this._coopPending = false;
            this.refresh();
        }
    };

    Window_CoopActorSelect.prototype.maxItems = function() {
        return this._coopActors.length;
    };

    Window_CoopActorSelect.prototype.itemHeight = function() {
        return 64;
    };

    Window_CoopActorSelect.prototype.actor = function() {
        return this._coopActors[this.index()] || null;
    };

    Window_CoopActorSelect.prototype.drawItem = function(index) {
        const actor = this._coopActors[index];
        if (!actor) return;
        const rect = this.itemRect(index);
        const pad = this.itemPadding ? this.itemPadding() : this.textPadding();
        const x = rect.x + pad;
        this.drawCharacter(actor.characterName, actor.characterIndex, x + 24, rect.y + 56);
        this.drawText(actor.name, x + 64, rect.y + 14, rect.width - 64 - pad * 2 - 200, 'left');
        this.drawText((actor.className ? actor.className + '  ' : '') + 'Lv' + actor.level +
            (actor.inParty ? '  (in party)' : ''), rect.x + rect.width - pad - 260, rect.y + 14, 260, 'right');
    };

    // =========================================================================
    // GAME_COOPPLAYER (P2 y P3)
    // =========================================================================

    function Game_CoopPlayer() {
        this.initialize.apply(this, arguments);
    }

    Game_CoopPlayer.prototype = Object.create(Game_Character.prototype);
    Game_CoopPlayer.prototype.constructor = Game_CoopPlayer;

    Game_CoopPlayer.prototype.initialize = function(index, actorId) {
        Game_Character.prototype.initialize.call(this);
        this._coopIndex = index;
        this._coopActorId = actorId;
        this.setPriorityType(1);
        this._moveSpeed = 4;
    };

    Game_CoopPlayer.prototype.coopIndex = function() {
        return this._coopIndex;
    };

    Game_CoopPlayer.prototype.actor = function() {
        return this._coopActorId ? $gameActors.actor(this._coopActorId) : null;
    };

    Game_CoopPlayer.prototype.keys = function() {
        return playerInput[this._coopIndex];
    };

    // Velocidad base: la de P1 (si el juego acelera/frena a P1, P2/P3 acompanan) o la fija del parametro
    Game_CoopPlayer.prototype.moveSpeed = function() {
        if (P2_FIXED_SPEED > 0) return P2_FIXED_SPEED;
        return $gamePlayer ? $gamePlayer._moveSpeed : this._moveSpeed;
    };

    Game_CoopPlayer.prototype.isDashing = function() {
        if (!this.keys().shift) return false;
        return coopHooks.every(h => !h.canDash || h.canDash(this));
    };

    Game_CoopPlayer.prototype.realMoveSpeed = function() {
        if (this.isDashing()) {
            return this.moveSpeed() + P2_RUN_BONUS;
        }
        return this.moveSpeed();
    };

    Game_CoopPlayer.prototype.distancePerFrame = function() {
        return Math.pow(2, this.realMoveSpeed()) / 256;
    };

    // P2/P3 no se mueven durante dialogos, eventos ni menus de seleccion
    Game_CoopPlayer.prototype.canMoveCoop = function() {
        // (muerto: se queda donde cayo hasta que el juego lo saque del grupo y deje su cuerpo)
        const actor = this.actor();
        if (actor && actor.isDead()) return false;
        return !$gameMap.isEventRunning() && !messageBusy() && !CoopState.selecting && !busyElsewhere(this.coopIndex());
    };

    Game_CoopPlayer.prototype.syncActorImage = function() {
        const actor = this.actor();
        if (!actor) return;
        if (this._characterName !== actor.characterName() || this._characterIndex !== actor.characterIndex()) {
            this.setImage(actor.characterName(), actor.characterIndex());
        }
    };

    Game_CoopPlayer.prototype.update = function() {
        this.syncActorImage();
        // si el juego oculta al protagonista (escenas), tambien a P2-P4
        if (this.isTransparent() !== $gamePlayer.isTransparent()) this.setTransparent($gamePlayer.isTransparent());
        Game_Character.prototype.update.call(this);

        if (!this.isMoving() && !this.isMoveRouteForcing()) {
            if (CoopState.away[this._coopIndex]) {
                this.followLeader();
            } else if (this.canMoveCoop()) {
                // (venia siguiendo a P1 a traves de todo: si se quedo dentro de una pared, sale)
                if (this._through) this.endCutsceneFollow();
                this.updateMoveCoop();
            } else {
                this.updateCutsceneFollow();
            }
        }

        if (!CoopState.away[this._coopIndex]) this.triggerInteractionCoop();
    };

    // Va detras de P1 (P2 a 1 casilla, P3 a 2...), atravesando todo para no quedarse atascado
    Game_CoopPlayer.prototype.followLeader = function() {
        const gap = this._coopIndex - 1;
        const dx = Math.abs($gameMap.deltaX(this.x, $gamePlayer.x));
        const dy = Math.abs($gameMap.deltaY(this.y, $gamePlayer.y));
        if (Math.max(dx, dy) <= gap) return;
        this._through = true;
        this.moveTowardCharacter($gamePlayer);
    };

    // Cuando una escena mueve al protagonista (ruta de movimiento), P2-P4 lo siguen como
    // acompanantes, atravesando todo para no estorbar ni quedarse atascados. Solo si de verdad lo
    // lleva a otra casilla: si la ruta solo le gira (abrir un barril, mirar a un enemigo), no.
    const CUTSCENE_FOLLOW_TILES = 3;

    // el evento que se esta ejecutando (o el comun al que llama) aun tiene un "Trasladar jugador"
    function eventWillTransfer() {
        for (let it = $gameMap._interpreter, d = 0; it && it._list && d < 5; it = it._childInterpreter, d++) {
            for (let i = Math.max(0, it._index); i < it._list.length; i++) if (it._list[i].code === 201) return true;
        }
        return false;
    }
    Game_CoopPlayer.prototype.updateCutsceneFollow = function() {
        if (!$gameMap.isEventRunning() || !$gamePlayer.isMoveRouteForcing()) {
            this._coopRouteFrom = null;
            if (this._coopFollowing || this._through) this.endCutsceneFollow();
            return;
        }
        // (por mapa: al pasar a otro mapa P1 aparece en otra casilla sin haber "andado")
        const from = this._coopRouteFrom;
        if (!from || from[2] !== $gameMap.mapId()) {
            this._coopRouteFrom = [$gamePlayer.x, $gamePlayer.y, $gameMap.mapId()];
            this._coopFollowing = false;
            return;
        }
        // (un paso o dos - entrar por una puerta, un empujon - no: P2-P4 siguen a lo suyo; solo
        // si la escena se lleva a P1 lejos)
        // (ni si la escena acaba llevando a todos a otro sitio: puertas, pasillos)
        if (!this._coopFollowing && eventWillTransfer()) return;
        if (!this._coopFollowing && Math.max(Math.abs($gameMap.deltaX($gamePlayer.x, from[0])), Math.abs($gameMap.deltaY($gamePlayer.y, from[1]))) < CUTSCENE_FOLLOW_TILES) return;
        this._coopFollowing = true;
        this.followLeader();
    };

    // al terminar de seguirle (o si la escena se corta, p.ej. un combate aparte, o vuelve un
    // jugador que se habia ido) puede haberse quedado dentro de una pared: entonces se pone junto a P1
    Game_CoopPlayer.prototype.endCutsceneFollow = function() {
        this._coopFollowing = false;
        this._through = false;
        const free = [2, 4, 6, 8].some(d => this.canPass(this.x, this.y, d));
        if (!free) this.locate($gamePlayer.x, $gamePlayer.y);
    };

    Game_CoopPlayer.prototype.updateMoveCoop = function() {
        const keys = this.keys();
        let horz = 0;
        let vert = 0;

        if (keys.left) horz = 4;
        if (keys.right) horz = 6;
        if (keys.up) vert = 8;
        if (keys.down) vert = 2;

        if (horz !== 0 && vert !== 0) {
            this.moveDiagonally(horz, vert);
        } else if (horz !== 0) {
            this.moveStraight(horz);
        } else if (vert !== 0) {
            this.moveStraight(vert);
        }
    };

    Game_CoopPlayer.prototype.moveStraight = function(d) {
        Game_Character.prototype.moveStraight.call(this, d);
        if (this.isMovementSucceeded()) {
            this.checkEventTriggerHere([1, 2]);
        }
    };

    // (VE_DiagonalMovement: P2-P4 andan en diagonal con su imagen diagonal, como el protagonista)
    Game_CoopPlayer.prototype.isDiagonalEnabled = function() {
        return !!$gamePlayer && typeof $gamePlayer.isDiagonalEnabled === 'function' && $gamePlayer.isDiagonalEnabled();
    };

    Game_CoopPlayer.prototype.moveDiagonally = function(horz, vert) {
        Game_Character.prototype.moveDiagonally.call(this, horz, vert);
        if (this.isMovementSucceeded()) {
            this.checkEventTriggerHere([1, 2]);
        }
    };

    // Igual que Game_Player.startMapEvent: en su propia casilla solo cuentan los eventos por
    // debajo / por encima del personaje, y delante solo los que estan a su mismo nivel
    Game_CoopPlayer.prototype.startMapEventCoop = function(x, y, triggers, normal) {
        if ($gameMap.isEventRunning() || hiddenFromEvents(this._coopIndex)) return;
        for (const event of $gameMap.eventsXy(x, y)) {
            if (event.isTriggerIn(triggers) && event.isNormalPriority() === normal) {
                startEventAs(this._coopIndex, event);
            }
        }
    };

    Game_CoopPlayer.prototype.checkEventTriggerHere = function(triggers) {
        this.startMapEventCoop(this.x, this.y, triggers, false);
    };

    // delante; a traves de un mostrador, la casilla siguiente (como Game_Player)
    Game_CoopPlayer.prototype.checkEventTriggerThere = function(triggers) {
        const d = this.direction();
        const x2 = $gameMap.roundXWithDirection(this.x, d);
        const y2 = $gameMap.roundYWithDirection(this.y, d);
        this.startMapEventCoop(x2, y2, triggers, true);
        if (!$gameMap.isAnyEventStarting() && $gameMap.isCounter(x2, y2)) {
            this.startMapEventCoop($gameMap.roundXWithDirection(x2, d), $gameMap.roundYWithDirection(y2, d), triggers, true);
        }
    };

    // chocar contra un evento "al tocar" lo activa (como Game_Player)
    Game_CoopPlayer.prototype.checkEventTriggerTouch = function(x, y) {
        this.startMapEventCoop(x, y, [1, 2], true);
    };

    Game_CoopPlayer.prototype.triggerInteractionCoop = function() {
        const keys = this.keys();
        if (!keys.ok) return;

        keys.ok = false;
        if (!this.canMoveCoop()) return;

        this.checkEventTriggerHere([0]);

        if (!$gameMap.isAnyEventStarting()) {
            this.checkEventTriggerThere([0, 1, 2]);
        }
    };

    window.Game_CoopPlayer = Game_CoopPlayer;

    // =========================================================================
    // ENEMIGOS: REACCIONAN AL JUGADOR MAS CERCANO
    // =========================================================================

    const _Game_Event_update = Game_Event.prototype.update;

    // Sistemas del protagonista (disparo, puñalada, rastro de sangre): siempre ven a P1
    // (o al tirador durante un disparo de P2-P4, ver LocalCoop_FearHunger)
    Game_Event.prototype.coopIsPlayerOnly = function() {
        if (this._coopPlayerOnly === undefined) {
            const data = this.event();
            this._coopPlayerOnly = !!data && PLAYER_ONLY_EVENTS.indexOf(data.name) >= 0;
        }
        return this._coopPlayerOnly;
    };

    Game_Event.prototype.update = function() {
        let realX = null;
        let realY = null;
        let nearest = null;

        if (coopOn() && !this.coopIsPlayerOnly()) {
            let best = hiddenFromEvents(1) ? Infinity : $gameMap.distance(this.x, this.y, $gamePlayer.x, $gamePlayer.y);
            for (const p of extraPlayers()) {
                if (hiddenFromEvents(p.coopIndex())) continue;
                const d = $gameMap.distance(this.x, this.y, p.x, p.y);
                if (d < best) {
                    best = d;
                    nearest = p;
                }
            }

            if (nearest) {
                realX = $gamePlayer._x;
                realY = $gamePlayer._y;

                $gamePlayer._x = nearest.x;
                $gamePlayer._y = nearest.y;
            }
        }

        // si el evento "toca al jugador" ahora, en realidad toca al mas cercano
        const startingBefore = CoopState.starting;
        if (realX !== null) CoopState.starting = nearest.coopIndex();
        try {
            _Game_Event_update.call(this);
        } finally {
            CoopState.starting = startingBefore;
            if (realX !== null && realY !== null) {
                $gamePlayer._x = realX;
                $gamePlayer._y = realY;
            }
        }
    };

    const _Game_Event_checkEventTriggerTouch = Game_Event.prototype.checkEventTriggerTouch;

    Game_Event.prototype.checkEventTriggerTouch = function(x, y) {
        _Game_Event_checkEventTriggerTouch.call(this, x, y);

        for (const p of extraPlayers()) {
            if ($gameMap.isEventRunning()) break;
            if (hiddenFromEvents(p.coopIndex())) continue;
            if (this._trigger === 1 || this._trigger === 2) {
                if (p.x === x && p.y === y) {
                    if (!this.isJumping() && this.isNormalPriority()) {
                        startEventAs(p.coopIndex(), this);
                    }
                }
            }
        }
    };

    // Los eventos cerca de P2/P3 tambien se actualizan aunque esten lejos de la camara de P1
    const _Game_CharacterBase_isNearTheScreen = Game_CharacterBase.prototype.isNearTheScreen;
    Game_CharacterBase.prototype.isNearTheScreen = function() {
        if (_Game_CharacterBase_isNearTheScreen.call(this)) return true;
        if (!coopOn()) return false;
        if (this instanceof Game_CoopPlayer) return true;
        const tw = $gameMap.tileWidth();
        const th = $gameMap.tileHeight();
        return extraPlayers().some(p => {
            const dx = Math.abs(this._realX - p._realX) * tw;
            const dy = Math.abs(this._realY - p._realY) * th;
            return dx <= Graphics.width && dy <= Graphics.height;
        });
    };

    // =========================================================================
    // CAMARA
    // =========================================================================

    // Centra la vista (de vpW x vpH pixeles) en un personaje respetando los bordes del mapa
    function cameraFor(target, vpW, vpH) {
        const tilesX = vpW / $gameMap.tileWidth();
        const tilesY = vpH / $gameMap.tileHeight();
        let x = target._realX - (tilesX - 1) / 2;
        let y = target._realY - (tilesY - 1) / 2;

        if (!$gameMap.isLoopHorizontal()) {
            const endX = $gameMap.width() - tilesX;
            x = endX < 0 ? endX / 2 : Math.max(0, Math.min(x, endX));
        }
        if (!$gameMap.isLoopVertical()) {
            const endY = $gameMap.height() - tilesY;
            y = endY < 0 ? endY / 2 : Math.max(0, Math.min(y, endY));
        }
        return { x: x, y: y };
    }

    function applyCamera(cam) {
        $gameMap._displayX = $gameMap.isLoopHorizontal() ? cam.x.mod($gameMap.width()) : cam.x;
        $gameMap._displayY = $gameMap.isLoopVertical() ? cam.y.mod($gameMap.height()) : cam.y;
        $gameMap._parallaxX = cam.x;
        $gameMap._parallaxY = cam.y;
    }

    // Jugador al que sigue una camara individual (CAM_P1 -> 1, CAM_P2 -> 2, CAM_P3 -> 3)
    function cameraPlayerIndex(mode) {
        return mode - CAM_P1 + 1;
    }

    function isPlayerCamera(mode) {
        return mode >= CAM_P2 && mode <= CAM_P4;
    }

    // Una escena que desplaza la camara ("Desplazar mapa") la controla hasta que termina:
    // el mod no la recentra y se ve con camara compartida.
    const eventCamera = { on: false };

    const _Game_Player_updateScroll = Game_Player.prototype.updateScroll;

    Game_Player.prototype.updateScroll = function(lastScrolledX, lastScrolledY) {
        if (!coopOn()) {
            _Game_Player_updateScroll.call(this, lastScrolledX, lastScrolledY);
            return;
        }
        if ($gameMap.isEventRunning()) {
            if ($gameMap.isScrolling()) eventCamera.on = true;
            if (eventCamera.on) return;
        } else {
            eventCamera.on = false;
        }
        if ($gameMap.isScrolling()) return;

        const W = Graphics.width;
        const H = Graphics.height;
        let target = $gamePlayer;
        const mode = cameraMode;

        if (mode === CAM_SHARED) {
            const players = allPlayers();
            target = {
                _realX: players.reduce((s, p) => s + p._realX, 0) / players.length,
                _realY: players.reduce((s, p) => s + p._realY, 0) / players.length
            };
        } else if (isPlayerCamera(mode)) {
            target = coopPlayer(cameraPlayerIndex(mode)) || $gamePlayer;
        }

        applyCamera(cameraFor(target, W, H));
    };

    const _Game_Player_canMove = Game_Player.prototype.canMove;
    Game_Player.prototype.canMove = function() {
        if (CoopState.selecting || busyElsewhere(1)) return false;
        return _Game_Player_canMove.call(this);
    };

    const _Game_Map_update = Game_Map.prototype.update;
    Game_Map.prototype.update = function(sceneActive) {
        if (CoopState.selecting) return; // el mapa se congela mientras P2/P3 eligen personaje
        _Game_Map_update.call(this, sceneActive);
    };

    // =========================================================================
    // CAMARA Y LUZ
    // =========================================================================

    const coopHooks = [];

    const CoopView = {
        // Para plugins de juego concreto (ver LocalCoop_FearHunger.js). Un gancho puede definir:
        //   canDash(jugador) -> false para impedir el sprint de P2/P3 (p.ej. con un arma equipada)
        //   lightSources(spriteset) -> fuentes de luz extra (ver coopLightSources)
        registerHook(h) { coopHooks.push(h); },
        hooks: coopHooks,
        // ajustes de un plugin de juego (Opciones > Co-op), antes de "Check for updates";
        // rule: true = cambia el juego (en red, el del anfitrion)
        addSettings(rows, rule) {
            rows.forEach(row => {
                if (SETTINGS_ROWS.some(r => r.key === row.key)) return;
                // (row.after: justo detras de esa fila, p.ej. con los otros trucos)
                const after = row.after ? SETTINGS_ROWS.findIndex(r => r.key === row.after) : -1;
                SETTINGS_ROWS.splice(after >= 0 ? after + 1 : SETTINGS_ROWS.length - 1, 0, row);
                if (coopSettings[row.key] === undefined) coopSettings[row.key] = row.values[row.default || 0];
                if (rule && RULE_KEYS.indexOf(row.key) < 0) RULE_KEYS.push(row.key);
            });
        },
        setting(key) { return coopSettings[key]; },
        // el texto en el idioma del mod (ver IDIOMA DEL MOD)
        tr(text) { return tr(text); },
        language() { return coopLanguage(); },
        menuText: menuText,
        // el nombre en ingles de un objeto de la base de datos (kind: 'Items', 'States', 'Enemies'...)
        englishName(kind, obj) { return englishName(kind, obj); },
        // un jugador en espera: { actorId, any } (o null)
        parked(n) { return CoopState.parked[n] || null; },
        // la proxima eleccion la responde este jugador (0 = como siempre)
        setAskPlayer(n) { CoopState.askPlayer = n || 0; },
        askPlayer() { return CoopState.askPlayer; },
        // el idioma del juego (y del mod): como al cambiar "Language" en los ajustes
        setGameLanguage(value) {
            if (!setGameLanguage(value)) return false;
            coopSettings.gameLanguage = value;
            return true;
        },
        i18nTable() { return I18N_RU_EXACT; }, // (para pruebas: que quepa)
        // un truco encendido (y los trucos permitidos)
        cheat(key) { return coopSettings.cheats !== false && !!coopSettings[key]; },
        // cambia un ajuste del co-op y lo guarda (p.ej. desde el menu de red)
        setSetting(key, value) {
            coopSettings[key] = value;
            applyCoopSettings(key);
            ConfigManager.save();
        },
        // jugadores que esperan a su personaje (muerto, fuera del grupo...): { n: actorId }
        waiting() {
            const out = {};
            Object.keys(CoopState.parked).forEach(n => { if (!coopPlayer(Number(n))) out[n] = CoopState.parked[n].actorId || 0; });
            return out;
        },
        ruleKeys() { return RULE_KEYS.slice(); },
        // filas extra al final del menu "Co-op": { name() -> texto, run() } (p.ej. trucos)
        addAssignAction(action) { assignActions.push(action); },
        maxPlayers: MAX_PLAYERS,
        player(n) { return coopPlayer(n); },
        version: COOP_VERSION,
        isOn() { return coopOn(); },
        player2() { return $gamePlayer2; },
        players() { return extraPlayers(); },
        allPlayers() { return allPlayers(); },
        keys(n) { return playerInput[n] || null; },
        actorOf(player) { return player && player.actor ? player.actor() : null; },
        p2ActorId() { return $gamePlayer2 ? $gamePlayer2._coopActorId || 0 : 0; },
        p2Actor() { return this.actorOf($gamePlayer2); },
        cycleCamera() {
            let i = Math.max(0, CAM_ORDER.indexOf(cameraMode));
            do {
                i = (i + 1) % CAM_ORDER.length;
                cameraMode = CAM_ORDER[i];
            } while (isPlayerCamera(cameraMode) && !coopPlayer(cameraPlayerIndex(cameraMode)));
            if (typeof SoundManager !== 'undefined') SoundManager.playCursor();
            CoopUI.banner(CAM_NAMES[cameraMode], 'Press G to change camera', '#bbbbbb', 90);
        },
        banner(title, sub, color, duration) {
            CoopUI.banner(title, sub, color, duration);
        },
        // ---- para el modo en red (LocalCoop_Net) ----
        actions: KEY_ACTIONS,
        // pulsa / suelta una accion (up, down, left, right, ok, cancel, shift) del jugador n:
        // P1 directamente en Input (sin pasar por el mapa de teclas, que cambia segun haya co-op o no:
        // sin otros jugadores W/S no mueven y X uniria a P2), P2-P4 como su mando
        injectAction(n, action, down) {
            let ev;
            if (n === 1) {
                const name = P1_NET_BUTTON[action];
                // en el turno de otro (combate, elegir respuesta...) P1 no cuenta, como su teclado
                if (!name || (coopActive() && coopInputOwner() >= 2)) return;
                Input._currentState[name] = !!down;
                return;
            } else {
                ev = fakeKeyEvent(padCode(n, action));
                ev.__net = true;
            }
            if (down) {
                Input._onKeyDown(ev);
                coopKeyDown(ev);
            } else {
                Input._onKeyUp(ev);
                coopKeyUp(ev);
            }
        },
        setPadCapture(fn) {
            padCapture = fn || null;
        },
        // al empezar una partida en red: estos jugadores entran solos al cargar el mapa
        // actors: { jugador: actorId } = el personaje de cada uno (si esta en el grupo)
        forceRestore(players, actors) {
            if (!window.CoopNet || !window.CoopNet.active) return;
            CoopState.restore = { players: players.slice(), pads: {}, actors: Object.assign({}, actors || {}) };
        },
        setAway(n, on, takeover) {
            setPlayerAway(n, !!on, takeover);
        },
        menuOwner() {
            return CoopState.menuOwner;
        },
        setMenuOwner(n) {
            CoopState.menuOwner = n;
        },
        setBusy(fn) {
            externalBusy = fn || null;
        },
        isAway(n) {
            return !!CoopState.away[n];
        },
        setHidden(fn) {
            externalHidden = fn || null;
        },
        battleOwnerOf(actor) {
            return battleOwnerOf(actor);
        },
        // de quien son ahora las teclas (combate: el dueno del personaje que elige)
        inputOwner() {
            return coopInputOwner();
        },
        lastActor(n) {
            return CoopState.lastActor[n] || 0;
        },
        // quita a un jugador: su personaje vuelve a ser un seguidor normal (solo en el mapa)
        removePlayer(n) {
            const scene = SceneManager._scene;
            if (!(scene instanceof Scene_Map) || !coopPlayer(n)) return false;
            delete CoopState.away[n];
            delete CoopState.awayTo[n];
            scene.coopRemovePlayer(n);
            return true;
        },
        awayPlayers() {
            return Object.keys(CoopState.away).map(Number).filter(n => CoopState.away[n]);
        },
        // suelta todas las teclas de todos los jugadores (al cargar el mundo de otro PC)
        clearInputs() {
            for (let n = 2; n <= MAX_PLAYERS; n++) Object.assign(playerInput[n], newPlayerKeys());
            Input.clear();
        },
        // texto extra para la linea de F10 (estado de la red)
        setNetStatus(fn) {
            perf.netStatus = fn || null;
        },
        setCamera(name) {
            if (CAM_BY_NAME[name] !== undefined) cameraMode = CAM_BY_NAME[name];
        },
        mode() {
            return cameraMode;
        },
        cameraSetting() {
            return cameraMode;
        }
    };
    window.CoopLocal = CoopView;

    // ---- textos de las ventanas del co-op en el idioma del mod --------------------------------
    function isCoopWindow(w) {
        return !!(w && w.constructor && /^Window_Coop/.test(w.constructor.name));
    }
    const _Window_Base_drawText_tr = Window_Base.prototype.drawText;
    Window_Base.prototype.drawText = function(text) {
        if (isCoopWindow(this) && typeof text === 'string') arguments[0] = menuText(text);
        return _Window_Base_drawText_tr.apply(this, arguments);
    };
    const _Window_Base_drawTextEx_tr = Window_Base.prototype.drawTextEx;
    Window_Base.prototype.drawTextEx = function(text) {
        if (isCoopWindow(this) && typeof text === 'string') arguments[0] = menuText(text);
        return _Window_Base_drawTextEx_tr.apply(this, arguments);
    };
    // las entradas del co-op en el menu, en Opciones (y su categoria) y en el titulo, y sus ayudas
    const COOP_MENU_NAMES = ['Co-op', 'Co-op settings...', 'Network game...', 'Host online', 'Join online'];
    const COOP_MENU_HELPS = ['Online co-op settings and language.', 'Open co-op settings.',
        'Play over the local network, each player on their own PC.'];
    [window.Window_MenuCommand, window.Window_Options, window.Window_OptionsCategory, window.Window_TitleCommand].forEach(cls => {
        if (!cls || !cls.prototype.commandName) return;
        const orig = cls.prototype.commandName;
        cls.prototype.commandName = function(index) {
            const name = orig.call(this, index);
            return COOP_MENU_NAMES.indexOf(name) >= 0 ? menuText(name) : name;
        };
    });
    const _Window_Help_setText_tr = Window_Help.prototype.setText;
    Window_Help.prototype.setText = function(text) {
        return _Window_Help_setText_tr.call(this, COOP_MENU_HELPS.indexOf(text) >= 0 ? menuText(text) : text);
    };
    // la letra de las ventanas: con cirilico (despues de todos los plugins: algunos la cambian)
    const _Scene_Boot_start_cyr = Scene_Boot.prototype.start;
    Scene_Boot.prototype.start = function() {
        if (cyrillicFont) {
            Object.keys(window).forEach(k => {
                const cls = window[k];
                if (!/^Window_/.test(k) || !cls || !cls.prototype || cls.prototype._coopCyr) return;
                if (!Object.prototype.hasOwnProperty.call(cls.prototype, 'standardFontFace')) return;
                const orig = cls.prototype.standardFontFace;
                cls.prototype.standardFontFace = function() { return withCyrillic(orig.call(this)); };
                cls.prototype._coopCyr = true;
            });
        }
        _Scene_Boot_start_cyr.apply(this, arguments);
    };

    // ---- registro de fallos ------------------------------------------------------------
    // Cuando el juego se rompe ("Game has encountered a bug") se apunta en www/coop_crash.log que
    // paso y donde (escena, mapa, suceso y su linea, quien juega en este PC): sin captura de pantalla.
    function crashReport(e) {
        const lines = [];
        try {
            const sc = SceneManager._scene;
            lines.push(new Date().toISOString() + '  mod v' + COOP_VERSION + '  ' + gameTitle());
            lines.push('scene: ' + (sc ? sc.constructor.name : '-') + (typeof $gameMap !== 'undefined' && $gameMap ? '  map ' + $gameMap.mapId() : ''));
            const net = window.CoopNet;
            if (net && net.active) lines.push('network: ' + net.role + ', this PC P' + net.player + ' (seat ' + net.seat + '), frame ' + net.frame);
            const interps = [];
            if (typeof $gameMap !== 'undefined' && $gameMap && $gameMap._interpreter) interps.push(['map', $gameMap._interpreter]);
            if (typeof $gameTroop !== 'undefined' && $gameTroop && $gameTroop._interpreter) interps.push(['troop', $gameTroop._interpreter]);
            interps.forEach(pair => {
                let it = pair[1];
                let depth = 0;
                while (it && it.isRunning() && depth < 5) {
                    const cmd = it._list && it._list[it._index];
                    lines.push(pair[0] + (depth ? ' (child ' + depth + ')' : '') + ': event ' + it._eventId + ' line ' + it._index +
                        (cmd ? ' code ' + cmd.code + ' ' + JSON.stringify(cmd.parameters).slice(0, 160) : ''));
                    it = it._childInterpreter;
                    depth++;
                }
            });
            if (typeof $gameParty !== 'undefined' && $gameParty) lines.push('party: ' + $gameParty._actors.join(','));
        } catch (err) {
            lines.push('(while describing: ' + err.message + ')');
        }
        lines.push(String((e && (e.stack || e.message)) || e));
        lines.push('');
        try {
            const fs = require('fs');
            const path = require('path');
            const base = path.dirname(process.mainModule.filename);
            const file = path.join(base, 'coop_crash.log');
            let old = '';
            try { old = fs.readFileSync(file, 'utf8'); } catch (err) { old = ''; }
            if (old.length > 100000) old = old.slice(-50000);
            fs.writeFileSync(file, old + lines.join('\n') + '\n');
        } catch (err) {
            // (sin disco: en el navegador)
        }
    }
    const _SceneManager_catchException = SceneManager.catchException;
    SceneManager.catchException = function(e) {
        crashReport(e);
        return _SceneManager_catchException.apply(this, arguments);
    };
    const _SceneManager_onError = SceneManager.onError;
    SceneManager.onError = function(e) {
        crashReport(e && e.error ? e.error : e);
        return _SceneManager_onError.apply(this, arguments);
    };

    // Fuentes de luz del jugador: { sprite, pos(jugador) -> [x, y] en pantalla }.
    //  - Imagenes por nombre (Look Outside: "Darkness"). No se filtra por posicion: el juego a veces
    //    las deja desfasadas unos cuadros, y entonces dejarian de reconocerse y taparian todo.
    //  - Las que aporten los ganchos (h.lightSources(spriteset)), p.ej. el circulo de vision de Termina.
    Spriteset_Map.prototype.coopLightSources = function() {
        const list = [];
        if (this._pictureContainer && LIGHT_NAMES.length > 0) {
            for (const s of this._pictureContainer.children) {
                if (!s.picture) continue;
                const pic = s.picture();
                if (pic && LIGHT_NAMES.indexOf(pic.name()) >= 0) {
                    list.push({ sprite: s, pos: p => [p.screenX(), p.screenY()] });
                }
            }
        }
        coopHooks.forEach(h => {
            if (h.lightSources) h.lightSources(this).forEach(d => list.push(d));
        });
        return list;
    };

    // ---- LUZ COMPARTIDA: une el hueco de luz de todos los jugadores -----------

    // Si el juego quita la imagen de luz (p.ej. Termina apaga y vuelve a poner el circulo de vision
    // en una escena) se crea otra nueva: la copia de la vieja se quedaba encima, congelada, con
    // el hueco donde estaban los jugadores entonces, y tapaba la vista hasta cambiar de mapa.
    Spriteset_Map.prototype.coopDropStaleLights = function(sources) {
        if (!this._coopLit) return;
        this._coopLit = this._coopLit.filter(l => {
            if (sources.some(d => d.sprite === l)) return true;
            const st = l._coopLight;
            if (st) {
                if (st.out && st.out.parent) st.out.parent.removeChild(st.out);
                if (st.rt) st.rt.destroy(true);
                l._coopLight = null;
            }
            l.renderable = true;
            return false;
        });
    };

    Spriteset_Map.prototype.coopSharedLights = function() {
        const sources = this.coopLightSources();
        this.coopDropStaleLights(sources);
        const r = getRenderer();
        const W = Graphics.width;
        const H = Graphics.height;
        const players = allPlayers();
        this._coopLit = this._coopLit || [];

        for (const d of sources) {
            const l = d.sprite;
            if (this._coopLit.indexOf(l) < 0) this._coopLit.push(l);
            if (!canUnionLights() || !l.visible || !l.texture || !l.texture.valid) {
                l.renderable = true;
                if (l._coopLight) l._coopLight.out.visible = false;
                continue;
            }
            let st = l._coopLight;
            if (!st) {
                st = l._coopLight = {
                    rt: makeRenderTexture(W, H),
                    sprites: [],
                    out: null
                };
                st.out = new PIXI.Sprite(st.rt);
                if (l.parent) l.parent.addChildAt(st.out, l.parent.children.indexOf(l));
            }
            if (st.rt.width !== W || st.rt.height !== H) st.rt.resize(W, H);
            if (!st.out.parent && l.parent) l.parent.addChildAt(st.out, l.parent.children.indexOf(l));

            // el 1.o se copia tal cual; cada uno de los demas multiplica el alfa (DST_IN) y abre su hueco
            while (st.sprites.length < players.length) {
                const s = new PIXI.Sprite(l.texture);
                if (st.sprites.length > 0) s.blendMode = dstInMode();
                st.sprites.push(s);
            }

            // (el 1.o, el mas cercano al centro de la pantalla: su imagen la cubre entera. Si era P1 y
            // estaba lejos - en red cada PC mira a su personaje - parte de la pantalla quedaba sin nada)
            const order = players.map(p => ({ p: p, at: d.pos(p) }))
                .sort((a, b) => Math.hypot(a.at[0] - W / 2, a.at[1] - H / 2) - Math.hypot(b.at[0] - W / 2, b.at[1] - H / 2));
            order.forEach((o, i) => {
                const s = st.sprites[i];
                s.texture = l.texture;
                s.anchor.set(l.anchor.x, l.anchor.y);
                s.scale.set(l.scale.x, l.scale.y);
                s.position.set(o.at[0], o.at[1]);
                r.render(s, st.rt, i === 0);
            });

            st.out.visible = true;
            st.out.alpha = l.alpha;
            st.out.blendMode = l.blendMode;
            st.out.z = l.z; // dentro del tilemap se ordena por z
            l.renderable = false;
        }
    };

    Spriteset_Map.prototype.coopLightsOff = function() {
        for (const s of (this._coopLit || [])) {
            if (s._coopLight) {
                s.renderable = true;
                s._coopLight.out.visible = false;
            }
        }
    };

    const _Spriteset_Map_update = Spriteset_Map.prototype.update;
    Spriteset_Map.prototype.update = function() {
        _Spriteset_Map_update.call(this);

        if (!coopOn()) {
            this.coopLightsOff();
            return;
        }

        this.coopSharedLights();
    };

    const _Spriteset_Map_destroy = Spriteset_Map.prototype.destroy;
    Spriteset_Map.prototype.destroy = function(options) {
        for (const s of (this._coopLit || [])) {
            if (s._coopLight && s._coopLight.rt) {
                s._coopLight.rt.destroy(true);
                s._coopLight = null;
            }
        }
        _Spriteset_Map_destroy.call(this, options);
    };

    // ---- MEDIDOR DE RENDIMIENTO (F10) ------------------------------------------
    // Cuanto tarda cada parte por cuadro (media de ~1 s), para saber que hay que aligerar.
    const KEY_PERF = 121; // F10
    const perf = { on: false, sum: {}, renders: 0, start: 0, sprite: null, lines: '' };

    function perfNow() {
        return perf.on ? performance.now() : 0;
    }

    function perfAdd(key, t0) {
        if (perf.on) perf.sum[key] = (perf.sum[key] || 0) + (performance.now() - t0);
    }

    function perfReport() {
        const t = performance.now();
        const frames = Math.max(1, perf.renders);
        const ms = key => ((perf.sum[key] || 0) / frames).toFixed(1);
        const fps = perf.start ? Math.round(frames * 1000 / (t - perf.start)) : 0;
        perf.lines = 'FPS ' + fps + '   frame CPU ' + ms('update') + ' ms   main ' + ms('main') + (perf.netStatus ? '   ' + perf.netStatus() : '');
        perf.sum = {};
        perf.renders = 0;
        perf.start = t;
    }

    function perfDraw() {
        const scene = SceneManager._scene;
        if (!perf.on || !scene) return;
        if (!perf.sprite) {
            perf.sprite = new Sprite(new Bitmap(Graphics.width, 24));
            perf.sprite.y = Graphics.height - 24;
            perf.drawn = '';
        }
        if (perf.sprite.parent !== scene) scene.addChild(perf.sprite);
        if (perf.drawn !== perf.lines) {
            const bmp = perf.sprite.bitmap;
            bmp.clear();
            bmp.fillRect(0, 0, bmp.width, bmp.height, 'rgba(0,0,0,0.7)');
            bmp.fontSize = 14;
            bmp.textColor = '#ffffff';
            bmp.drawText(perf.lines || 'measuring...', 6, 0, bmp.width - 12, 24, 'left');
            perf.drawn = perf.lines;
        }
    }

    window.addEventListener('keydown', e => {
        if (e.keyCode !== KEY_PERF || e.repeat) return;
        perf.on = !perf.on;
        perf.sum = {};
        perf.renders = 0;
        perf.start = performance.now();
        perf.lines = '';
        if (!perf.on && perf.sprite && perf.sprite.parent) perf.sprite.parent.removeChild(perf.sprite);
    });

    const _SceneManager_updateMain = SceneManager.updateMain;
    SceneManager.updateMain = function() {
        const t0 = perfNow();
        _SceneManager_updateMain.call(this);
        perfAdd('update', t0);
    };

    const _Graphics_render = Graphics.render;
    Graphics.render = function(stage) {
        if (perf.on && this._skipCount <= 0) {
            perf.renders++;
            if (performance.now() - perf.start > 1000) perfReport();
            perfDraw();
        }
        const tMain = perfNow();
        _Graphics_render.call(this, stage);
        perfAdd('main', tMain);
    };

    // =========================================================================
    // SPRITES DE P2/P3
    // =========================================================================

    Spriteset_Map.prototype.coopAddPlayerSprite = function(player) {
        if (!this._tilemap) return;
        const sprite = new Sprite_Character(player);
        this._characterSprites.push(sprite);
        this._tilemap.addChild(sprite);
    };

    const _Spriteset_Map_createCharacters = Spriteset_Map.prototype.createCharacters;

    Spriteset_Map.prototype.createCharacters = function() {
        _Spriteset_Map_createCharacters.call(this);
        extraPlayers().forEach(p => this.coopAddPlayerSprite(p));
    };

    // =========================================================================
    // SCENE MAP: UNION DE P2/P3/P4
    // =========================================================================

    const _Scene_Map_update = Scene_Map.prototype.update;

    Scene_Map.prototype.update = function() {
        _Scene_Map_update.call(this);

        if (CoopState.restore && !CoopState.selecting && $gameParty.leader()) {
            this.coopRestoreSession();
        }
        if (CoopState.takes.length > 0) this.coopApplyTakes();

        for (let n = 2; n <= MAX_PLAYERS; n++) {
            const keys = playerInput[n];
            if (keys.join && window.CoopNet && window.CoopNet.active && window.CoopNet.players.indexOf(n) >= 0 && !coopPlayer(n) && isMapIdle()) {
                keys.join = false;
                this.coopBeginJoin(n);
            }
        }
        if (coopOn() && !CoopState.selecting) this.coopUpdatePlayerMenus();

        if (coopOn() && !CoopState.selecting) {
            this.coopFollowPartySlots();
            extraPlayers().forEach(p => p.update());
        }
        if (!CoopState.selecting) this.coopUpdateParked();
    };

    // Cada jugador conserva su personaje aunque el juego reordene el grupo (Termina lo reordena
    // al reclutar, con "PartyREARRANGE"): al terminar cada evento, el personaje de P2 vuelve al
    // 2.o puesto, el de P3 al 3.o, etc. El personaje es de su jugador: si la historia lo saca del
    // grupo, el jugador "espera" y vuelve solo cuando ese personaje vuelve (p.ej. las partes en
    // solitario con "temporary_party_remove/back"); no pasa a llevar a otro. Si quiere jugar ya
    // con otro, pulsa su tecla de unirse.
    Scene_Map.prototype.coopFollowPartySlots = function() {
        if ($gameMap.isEventRunning()) return; // los eventos cambian el grupo en varios pasos
        const actors = $gameParty._actors;
        const leaderId = actors[0];
        const players = [];
        for (let n = 2; n <= MAX_PLAYERS; n++) {
            if (coopPlayer(n)) players.push(n);
        }
        const taken = [leaderId];
        const assign = {};
        // 1) cada uno se queda con su personaje si sigue en el grupo (y no es el lider)
        for (const n of players) {
            const id = coopPlayer(n)._coopActorId;
            if (actors.indexOf(id) > 0 && taken.indexOf(id) < 0) {
                assign[n] = id;
                taken.push(id);
            }
        }
        // 2) quien lo perdio espera a su personaje (no toma a otro)
        for (let i = players.length - 1; i >= 0; i--) {
            const n = players[i];
            if (assign[n]) continue;
            const id = coopPlayer(n)._coopActorId;
            const actor = $gameActors.actor(id);
            // (la historia se lo llevo para siempre: toma al primer personaje libre; si no lo hay, espera)
            const took = CoopState.storyTook[n] === id;
            CoopState.parked[n] = { actorId: id, any: took };
            this.coopRemovePlayer(n, true);
            if (took) {
                CoopUI.banner((actor ? actor.name() : 'The character') + ' left the party for good',
                    'Player ' + n + ' takes the next free character  -  ' + JOIN_KEY_NAME[n] + ' to choose now', colorOf(n), 240);
            } else {
                CoopUI.banner('Player ' + n + ' is waiting for ' + (actor ? actor.name() : 'their character'),
                    'Comes back with them  -  ' + JOIN_KEY_NAME[n] + ' to play someone else now', colorOf(n), 220);
            }
        }
        CoopState.storyTook = {};
        // 4) orden del grupo: lider, personajes de P2..P4, y el resto como estaba
        const order = [leaderId];
        for (const n of players) {
            if (assign[n]) order.push(assign[n]);
        }
        const next = order.concat(actors.filter(a => order.indexOf(a) < 0));
        if (next.join(',') !== actors.join(',')) {
            $gameParty._actors = next;
            $gamePlayer.refresh();
            $gameMap.requestRefresh();
        }
        for (const n of players) {
            const p = coopPlayer(n);
            if (p && assign[n] && p._coopActorId !== assign[n]) {
                p._coopActorId = assign[n];
                CoopUI.banner('Player ' + n + ' is now ' + $gameActors.actor(assign[n]).name(), '', colorOf(n), 110);
            }
        }
    };

    // La historia no le quita el personaje a P2-P4: "Cambiar miembros del grupo: quitar" de un
    // evento no se aplica a un personaje que lleva un jugador (si no, se quedaria sin nada que
    // hacer). Salvo en las partes en solitario (evento comun "temporary_party_remove" de Termina):
    // ahi se va y su jugador espera hasta "temporary_party_back".
    let soloPartLists = null;
    function isSoloPartList(list) {
        if (!soloPartLists) {
            soloPartLists = (typeof $dataCommonEvents !== 'undefined' && $dataCommonEvents ? $dataCommonEvents : [])
                .filter(ce => ce && /temporary_party_remove/i.test(ce.name)).map(ce => ce.list);
        }
        return soloPartLists.indexOf(list) >= 0;
    }

    function playerOfActor(actorId) {
        for (let n = 2; n <= MAX_PLAYERS; n++) {
            const p = coopPlayer(n);
            if (p && p._coopActorId === actorId) return n;
        }
        return 0;
    }

    const _Game_Interpreter_command129 = Game_Interpreter.prototype.command129;
    Game_Interpreter.prototype.command129 = function() {
        const actorId = this._params[0];
        const n = this._params[1] === 1 && coopOn() && coopSettings.keepCharacters ? playerOfActor(actorId) : 0;
        const dead = $gameActors.actor(actorId) && $gameActors.actor(actorId).isDead(); // (el juego quita a los muertos)
        const inParty = $gameParty._actors.indexOf(actorId) >= 0;
        // (lo que el juego le quita a proposito: la boda, un sacrificio, un intercambio, una escena del
        // final... - el plugin del juego lo dice: CoopLocal.storyTakesActor)
        const takes = n && !dead && inParty && typeof CoopView.storyTakesActor === 'function' && CoopView.storyTakesActor(this, actorId);
        if (takes) CoopState.storyTook[n] = actorId;
        if (n && !dead && !takes && !isSoloPartList(this._list) && inParty) {
            const actor = $gameActors.actor(actorId);
            CoopUI.banner((actor ? actor.name() : 'The character') + ' stays with Player ' + n, 'The story removed them from the party', colorOf(n), 160);
            return true;
        }
        return _Game_Interpreter_command129.call(this);
    };

    // Jugadores en espera: vuelven cuando su personaje vuelve al grupo (y esta libre)
    Scene_Map.prototype.coopUpdateParked = function() {
        if (!isMapIdle()) return;
        for (let n = 2; n <= MAX_PLAYERS; n++) {
            const parked = CoopState.parked[n];
            if (!parked) continue;
            if (coopPlayer(n)) {
                delete CoopState.parked[n];
                continue;
            }
            const actors = $gameParty._actors;
            const used = [actors[0]].concat(extraPlayers().map(p => p._coopActorId));
            const free = actors.filter(a => used.indexOf(a) < 0);
            // sin personaje guardado (partidas viejas): el primero libre, como antes
            const id = parked.actorId ? (free.indexOf(parked.actorId) >= 0 ? parked.actorId : (parked.any ? free[0] : 0)) : free[0];
            if (!id) continue;
            delete CoopState.parked[n];
            this.spawnPlayer(n, id, true);
            if (coopPlayer(n)) {
                CoopUI.banner('Player ' + n + ' is back', $gameActors.actor(id).name(), colorOf(n), 140);
            }
            return;
        }
    };

    Scene_Map.prototype.coopRemovePlayer = function(n) {
        if (n < 2) return; // (P1 es el protagonista: no se quita)
        const p = coopPlayer(n);
        if (!p) return;
        CoopState.lastActor[n] = p._coopActorId;
        setCoopPlayer(n, null);
        $gamePlayer.refresh(); // su personaje pasa a los seguidores
        if (this._spriteset) {
            const list = this._spriteset._characterSprites;
            for (let i = list.length - 1; i >= 0; i--) {
                if (list[i]._character === p) {
                    if (list[i].parent) list[i].parent.removeChild(list[i]);
                    list.splice(i, 1);
                }
            }
        }
        if (isPlayerCamera(cameraMode) && cameraPlayerIndex(cameraMode) === n) cameraMode = CAM_SHARED;
        Object.assign(playerInput[n], newPlayerKeys());
        delete CoopState.away[n];
        delete CoopState.awayTo[n];
        CoopState.lastOwner = 0;
        Input.clear();
        saveCoopSession();
    };

    // Compatibilidad con el nombre del mod original
    Scene_Map.prototype.coopRemovePlayer2 = function() {
        this.coopRemovePlayer(2);
    };

    Scene_Map.prototype.coopBeginJoin = function(n) {
        if (!window.CoopNet || !window.CoopNet.active || window.CoopNet.players.indexOf(n) < 0) return;
        delete CoopState.parked[n];
        if (n === 2 && coopMode() === 'clone') {
            this.spawnPlayer(2, 0);
            return;
        }

        // Si el grupo tiene un personaje libre (preferiblemente el que llevaba), lo controla
        // directamente. Si no, se le pregunta a que personaje quiere sumar al grupo.
        const free = freeMembers();
        if (free.length > 0) {
            const last = CoopState.lastActor[n];
            this.spawnPlayer(n, free.indexOf(last) >= 0 ? last : free[0]);
            return;
        }
        this.coopOpenSelect(n);
    };

    // Miembros del grupo que no son el lider ni el personaje de ningun jugador
    function freeMembers() {
        const used = [$gameParty._actors[0]].concat(extraPlayers().map(p => p._coopActorId));
        return $gameParty.members().map(a => a.actorId()).filter(id => used.indexOf(id) < 0);
    }

    Scene_Map.prototype.coopOpenSelect = function(n) {
        const actors = selectableActors(n);
        if (actors.length === 0) {
            CoopUI.banner('No characters available', 'Check the P2ActorChoices parameter', '#ffaa44', 140);
            return;
        }
        const w = Math.min(Graphics.boxWidth - 40, 560);
        const rows = Math.min(actors.length, 6);
        const listH = rows * 64 + 36;
        const titleH = 92;
        const total = titleH + listH;
        const x = Math.floor((Graphics.boxWidth - w) / 2);
        const y = Math.max(10, Math.floor((Graphics.boxHeight - total) / 2));

        this._coopTitle = new Window_CoopTitle(x, y, w, titleH, n);
        this._coopSelect = new Window_CoopActorSelect(x, y + titleH, w, listH, actors);
        this._coopSelect.setHandler('ok', this.coopOnSelectOk.bind(this));
        this._coopSelect.setHandler('cancel', this.coopCloseSelect.bind(this));
        this.addWindow(this._coopTitle);
        this.addWindow(this._coopSelect);

        CoopState.selecting = n;
        Input.clear();
        playerInput[n].ok = false;
    };

    Scene_Map.prototype.coopCloseSelect = function() {
        const n = CoopState.selecting;
        if (this._coopSelect) {
            this._windowLayer.removeChild(this._coopSelect);
            this._windowLayer.removeChild(this._coopTitle);
            this._coopSelect = null;
            this._coopTitle = null;
        }
        CoopState.selecting = 0;
        Input.clear();
        if (playerInput[n]) {
            playerInput[n].join = false;
            playerInput[n].ok = false;
        }
    };

    Scene_Map.prototype.coopOnSelectOk = function() {
        const n = CoopState.selecting;
        const actor = this._coopSelect.actor();
        this.coopCloseSelect();
        if (actor) this.spawnPlayer(n, actor.id);
    };

    // quiet = sin sonido ni cartel (al volver a unir jugadores tras cargar partida)
    Scene_Map.prototype.spawnPlayer = function(n, actorId, quiet) {
        const actor = (n === 2 && coopMode() === 'clone') ? setupPersistentP2Actor() : setupSelectedActor(actorId, n);

        if (!actor) {
            if (quiet) return;
            CoopUI.banner('The party is full', 'Make room and press ' + JOIN_KEY_NAME[n] + ' again', '#ffaa44', 140);
            if (typeof SoundManager !== 'undefined') SoundManager.playBuzzer();
            return;
        }

        const player = new Game_CoopPlayer(n, actor.actorId());
        setCoopPlayer(n, player);
        playerInput[n].ok = false; // la tecla con la que se unio no cuenta como "interactuar"
        player.locate($gamePlayer.x, $gamePlayer.y);
        player.setImage(actor.characterName(), actor.characterIndex());

        if (this._spriteset) this._spriteset.coopAddPlayerSprite(player);
        $gamePlayer.refresh(); // su personaje deja de ser un seguidor
        saveCoopSession();
        if (quiet) return;

        if (typeof SoundManager !== 'undefined') {
            SoundManager.playOk();
        }
        CoopUI.banner(JOIN_TEXT.replace('%1', n), actor.name() + '  -  Press G to change camera', colorOf(n), 200);
    };

    // Compatibilidad con el nombre del mod original
    Scene_Map.prototype.spawnPlayer2 = function(actorId) {
        this.spawnPlayer(2, actorId);
    };

    // Tras cargar partida: vuelven los jugadores que estaban (si su puesto en el grupo sigue ocupado)
    // y cada uno recupera su mando si esta conectado.
    Scene_Map.prototype.coopRestoreSession = function() {
        const saved = CoopState.restore;
        CoopState.restore = null;
        const ids = saved.players || [];
        const mine = saved.actors || {};
        const joined = [];
        for (let n = 2; n <= MAX_PLAYERS; n++) {
            if (ids.indexOf(n) < 0) continue;
            const free = freeMembers();
            const own = mine[n];
            if (own && free.indexOf(own) < 0 && coopMode() !== 'clone') {
                // su personaje no esta en el grupo ahora: espera a que vuelva
                CoopState.parked[n] = { actorId: own };
                continue;
            }
            const id = own || free[0] || 0;
            if (!id && !(n === 2 && coopMode() === 'clone')) break;
            this.spawnPlayer(n, id, true);
            if (!coopPlayer(n)) continue;
            joined.push(n);
        }
        if (joined.length === 0) return;
        CoopUI.banner('Co-op restored: ' + joined.map(n => 'P' + n).join(', '),
            'Press G to change camera', COLOR_P2, 200);
    };

    const _Scene_Map_onMapLoaded = Scene_Map.prototype.onMapLoaded;

    Scene_Map.prototype.onMapLoaded = function() {
        _Scene_Map_onMapLoaded.call(this);

        for (const p of extraPlayers()) {
            p.locate($gamePlayer.x, $gamePlayer.y);
            p.straighten();
            p.setTransparent($gamePlayer.isTransparent());

            const actor = p.actor() || $gameParty.members()[p.coopIndex() - 1];
            if (actor) {
                p.setImage(actor.characterName(), actor.characterIndex());
            }
        }
    };

    // Al cargar o empezar partida, P2..P4 se reinician; al cargar, AutoRejoin los vuelve a unir
    function resetCoop() {
        for (let n = 2; n <= MAX_PLAYERS; n++) {
            setCoopPlayer(n, null);
            Object.assign(playerInput[n], newPlayerKeys());
        }
        CoopState.selecting = 0;
        CoopState.lastOwner = 0;
        CoopState.restore = null;
        CoopState.menuOwner = 0;
        CoopState.parked = {};
        CoopState.away = {};
        CoopState.awayTo = {};
        CoopState.lastActor = {};
        CoopState.takes = [];
    }

    const _DataManager_setupNewGame = DataManager.setupNewGame;
    DataManager.setupNewGame = function() {
        resetCoop();
        _DataManager_setupNewGame.call(this);
    };

    const _DataManager_extractSaveContents = DataManager.extractSaveContents;
    DataManager.extractSaveContents = function(contents) {
        resetCoop();
        _DataManager_extractSaveContents.call(this, contents);
    };

    // =========================================================================
    // MENUS DE CADA JUGADOR
    // Cancelar en el mapa abre el menu del juego para ese jugador: solo responden sus
    // teclas, Habilidades/Equipo/Estado van directo a su personaje y no puede cambiar
    // a otro, y Opciones/Salir/Guardar/Formacion quedan solo para P1.
    // =========================================================================

    const P1_ONLY_COMMANDS = ['formation', 'options', 'save', 'load', 'gameEnd', 'debug', 'coopAssign'];

    function menuActorOf(n) {
        const p = coopPlayer(n);
        return n >= 2 && p ? p.actor() : null;
    }

    Scene_Map.prototype.coopCallMenuFor = function(n) {
        const actor = menuActorOf(n);
        if (actor) $gameParty.setMenuActor(actor);
        CoopState.menuOwner = n;
        this.callMenu();
    };

    Scene_Map.prototype.coopUpdatePlayerMenus = function() {
        for (let n = 2; n <= MAX_PLAYERS; n++) {
            const keys = playerInput[n];
            if (!keys.menu) continue;
            if (!coopPlayer(n) || busyElsewhere(n)) {
                keys.menu = false;
                continue;
            }
            if (!isMapIdle() || !$gameSystem.isMenuEnabled() || SceneManager.isSceneChanging() || $gamePlayer.isMoving()) continue;
            keys.menu = false;
            this.coopCallMenuFor(n);
            return;
        }
    };

    // El menu de P1 (X / Esc) tambien es solo suyo mientras hay co-op
    const _Scene_Map_callMenu = Scene_Map.prototype.callMenu;
    Scene_Map.prototype.callMenu = function() {
        if (!CoopState.menuOwner && coopOn()) CoopState.menuOwner = 1;
        _Scene_Map_callMenu.call(this);
    };

    // De vuelta en el mapa (o si un evento abre el menu) el menu no es de nadie en particular
    const _Scene_Map_start = Scene_Map.prototype.start;
    Scene_Map.prototype.start = function() {
        CoopState.menuOwner = 0;
        _Scene_Map_start.call(this);
    };

    const _Window_MenuCommand_makeCommandList = Window_MenuCommand.prototype.makeCommandList;
    Window_MenuCommand.prototype.makeCommandList = function() {
        _Window_MenuCommand_makeCommandList.call(this);
        if (CoopState.menuOwner >= 2) {
            this._list = this._list.filter(cmd => P1_ONLY_COMMANDS.indexOf(cmd.symbol) < 0);
        } else if ((coopOn() || Object.keys(CoopState.parked).length > 0 || (window.CoopNet && window.CoopNet.active)) &&
            !this._list.some(cmd => cmd.symbol === 'coopAssign')) {
            // "Co-op" (reparto de personajes) antes de Opciones / Salir
            const command = { name: 'Co-op', symbol: 'coopAssign', enabled: true, ext: null };
            const at = this._list.findIndex(cmd => cmd.symbol === 'options' || cmd.symbol === 'gameEnd');
            if (at >= 0) this._list.splice(at, 0, command);
            else this._list.push(command);
        }
    };

    // Personajes que P2-P4 llevan en su menu (Habilidades / Equipo / Estado): el suyo y los
    // companeros que manejan en combate (los que el anfitrion les dio en "Co-op" o les tocan
    // por turno). P1 los ve a todos.
    function menuActorsOf(n) {
        const main = menuActorOf(n);
        if (!main) return null;
        return [main].concat($gameParty.members().filter(a => a !== main && !mainOwnerOf(a) && battleOwnerOf(a) === n));
    }

    // Habilidades / Equipo / Estado: directo a su personaje si solo lleva uno; si no, elige entre los suyos
    const _Scene_Menu_commandPersonal = Scene_Menu.prototype.commandPersonal;
    Scene_Menu.prototype.commandPersonal = function() {
        const list = menuActorsOf(CoopState.menuOwner);
        if (list && list.length === 1) {
            $gameParty.setMenuActor(list[0]);
            this.onPersonalOk();
            return;
        }
        _Scene_Menu_commandPersonal.call(this);
        if (list) this._statusWindow.select(Math.max(0, $gameParty.members().indexOf(list[0])));
    };

    const _Window_MenuStatus_isCurrentItemEnabled = Window_MenuStatus.prototype.isCurrentItemEnabled;
    Window_MenuStatus.prototype.isCurrentItemEnabled = function() {
        const list = !this._formationMode && menuActorsOf(CoopState.menuOwner);
        if (list) return list.indexOf($gameParty.members()[this.index()]) >= 0;
        return _Window_MenuStatus_isCurrentItemEnabled.call(this);
    };

    // En Habilidades/Equipo/Estado no se puede pasar al personaje de otro (Q/W, flechas del raton):
    // solo entre los suyos
    function stepMenuActor(scene, step) {
        const list = menuActorsOf(CoopState.menuOwner);
        if (!list) return false;
        const at = Math.max(0, list.indexOf($gameParty.menuActor()));
        $gameParty.setMenuActor(list[(at + step + list.length) % list.length]);
        scene.updateActor();
        scene.onActorChange();
        return true;
    }

    const _Scene_MenuBase_nextActor = Scene_MenuBase.prototype.nextActor;
    Scene_MenuBase.prototype.nextActor = function() {
        if (!stepMenuActor(this, 1)) _Scene_MenuBase_nextActor.call(this);
    };

    const _Scene_MenuBase_previousActor = Scene_MenuBase.prototype.previousActor;
    Scene_MenuBase.prototype.previousActor = function() {
        if (!stepMenuActor(this, -1)) _Scene_MenuBase_previousActor.call(this);
    };

    // cartel abajo: "P3 MENU - Marina"
    const _Scene_MenuBase_create = Scene_MenuBase.prototype.create;
    Scene_MenuBase.prototype.create = function() {
        _Scene_MenuBase_create.call(this);
        if (coopOn() && CoopState.menuOwner) {
            this._coopTurnSprite = new Sprite_CoopTurn(Graphics.height - 34);
            this.addChild(this._coopTurnSprite);
        }
    };

    // =========================================================================
    // REPARTO DE PERSONAJES (menu "Co-op" de P1)
    // El anfitrion elige quien controla en combate a los personajes que no son el principal
    // de ningun jugador: P1..P4 o la IA (combate automatico de RPG Maker).
    // =========================================================================

    // IA: RPG Maker elige la accion del personaje y no se le pide nada a nadie
    const _Scene_Battle_update = Scene_Battle.prototype.update;
    Scene_Battle.prototype.update = function() {
        const actor = coopOn() && BattleManager.isInputting() ? BattleManager.actor() : null;
        if (actor && isAiControlled(actor)) {
            actor.makeAutoBattleActions();
            BattleManager.selectNextCommand();
        }
        _Scene_Battle_update.call(this);
    };

    const _Game_Actor_isAutoBattle = Game_Actor.prototype.isAutoBattle;
    Game_Actor.prototype.isAutoBattle = function() {
        if (isAiControlled(this)) return true;
        return _Game_Actor_isAutoBattle.call(this);
    };

    const assignActions = [];

    function Window_CoopAssignHelp() {
        this.initialize.apply(this, arguments);
    }

    Window_CoopAssignHelp.prototype = Object.create(Window_Base.prototype);
    Window_CoopAssignHelp.prototype.constructor = Window_CoopAssignHelp;

    Window_CoopAssignHelp.prototype.initialize = function(x, y, w, h) {
        Window_Base.prototype.initialize.apply(this, rectArgs(x, y, w, h));
        const cw = this.contents.width;
        this.contents.fontSize = 24;
        this.drawText('Who controls each character in combat', 0, 0, cw, 'center');
        this.contents.fontSize = 18;
        this.changeTextColor('#cfcfcf');
        this.drawText('Left / Right or OK: change    Cancel: back    (P2-P4 main: away / take it;  "Pn plays it": for who waits)', 0, 36, cw, 'center');
        this.resetTextColor();
    };

    function Window_CoopAssign() {
        this.initialize.apply(this, arguments);
    }

    Window_CoopAssign.prototype = Object.create(Window_Selectable.prototype);
    Window_CoopAssign.prototype.constructor = Window_CoopAssign;

    Window_CoopAssign.prototype.initialize = function(x, y, w, h) {
        this._takes = {}; // jugador -> true: el anfitrion se queda su personaje al salir del menu
        Window_Selectable.prototype.initialize.apply(this, rectArgs(x, y, w, h));
        this.refresh();
        this.select(0);
        this.activate();
    };

    function visibleActions() {
        return assignActions.filter(a => (!a.cheat || coopSettings.cheats !== false) && (!a.visible || a.visible()));
    }

    Window_CoopAssign.prototype.maxItems = function() {
        return $gameParty.members().length + visibleActions().length;
    };

    Window_CoopAssign.prototype.actionAt = function(index) {
        return visibleActions()[index - $gameParty.members().length] || null;
    };

    // jugadores que esperan a su personaje (muerto, fuera del grupo...) y no estan jugando
    function waitingPlayers() {
        const list = [];
        for (let n = 2; n <= MAX_PLAYERS; n++) {
            if (CoopState.parked[n] && !coopPlayer(n)) list.push(n);
        }
        return list;
    }

    // jugador en espera al que se le dio este personaje (0 = nadie)
    function givenTo(actor) {
        return waitingPlayers().find(n => CoopState.parked[n].actorId === actor.actorId() && CoopState.parked[n].own !== actor.actorId()) || 0;
    }

    Window_CoopAssign.prototype.itemHeight = function() {
        return 48;
    };

    Window_CoopAssign.prototype.actorAt = function(index) {
        return $gameParty.members()[index] || null;
    };

    function ownerLabel(owner) {
        return owner === 0 ? 'AI' : 'P' + owner;
    }

    Window_CoopAssign.prototype.drawItem = function(index) {
        const action = this.actionAt(index);
        if (action) {
            const r = this.itemRect(index);
            this.changeTextColor('#e0c070');
            this.drawText(action.name(), r.x, r.y + Math.floor((r.height - this.lineHeight()) / 2), r.width, 'center');
            this.resetTextColor();
            return;
        }
        const actor = this.actorAt(index);
        if (!actor) return;
        const given = mainOwnerOf(actor) ? 0 : givenTo(actor);
        if (given) {
            const r = this.itemRect(index);
            const pd = this.itemPadding ? this.itemPadding() : this.textPadding();
            const yy = r.y + Math.floor((r.height - this.lineHeight()) / 2);
            this.changeTextColor(colorOf(given));
            this.drawText('< P' + given + ' >', r.x + pd, yy, 90, 'center');
            this.resetTextColor();
            this.drawText(actor.name(), r.x + pd + 110, yy, r.width - pd * 2 - 330, 'left');
            this.changeTextColor('#9a9a9a');
            this.drawText('P' + given + ' plays it (was waiting)', r.x + r.width - pd - 220, yy, 220, 'right');
            this.resetTextColor();
            return;
        }
        const rect = this.itemRect(index);
        const pad = this.itemPadding ? this.itemPadding() : this.textPadding();
        const y = rect.y + Math.floor((rect.height - this.lineHeight()) / 2);
        const main = mainOwnerOf(actor);
        const away = main >= 2 && !!CoopState.away[main];
        const take = main >= 2 && !!this._takes[main];
        const owner = take ? 1 : (isAiControlled(actor) ? 0 : (main || battleOwnerOf(actor)));
        this.changeTextColor(owner === 0 ? '#bbbbbb' : colorOf(owner));
        this.drawText(main === 1 ? ownerLabel(owner) : '< ' + ownerLabel(owner) + ' >', rect.x + pad, y, 90, 'center');
        this.resetTextColor();
        this.drawText(actor.name(), rect.x + pad + 110, y, rect.width - pad * 2 - 330, 'left');
        this.changeTextColor('#9a9a9a');
        const note = main === 1 ? 'leader (P1)' : (main ? (take ? 'taken from P' + main + ' (P' + main + ' leaves)'
            : (away ? 'P' + main + ' away - AI plays' : 'main character of P' + main)) : 'extra character');
        this.drawText(note, rect.x + rect.width - pad - 220, y, 220, 'right');
        this.resetTextColor();
    };

    // P1, P2... de los jugadores que hay ahora, y despues la IA
    function ownerChoices() {
        const list = [];
        list.push(1);
        extraPlayers().forEach(p => list.push(p.coopIndex()));
        list.push(0);
        return list;
    }

    Window_CoopAssign.prototype.changeOwner = function(step) {
        const actor = this.actorAt(this.index());
        const main = actor ? mainOwnerOf(actor) : 0;
        if (!actor || main === 1) {
            SoundManager.playBuzzer();
            return;
        }
        if (main >= 2) {
            // P3 -> IA (P3 ausente) -> P1 se lo queda (P3 sale al cerrar el menu) -> P3
            if (this._takes[main]) {
                delete this._takes[main];
            } else if (CoopState.away[main]) {
                setPlayerAway(main, false);
                this._takes[main] = true;
            } else {
                setPlayerAway(main, true);
            }
            SoundManager.playCursor();
            this.redrawItem(this.index());
            return;
        }
        // ... P1, P2 (en combate), la IA y, para quien espera a su personaje, "Pn lo juega" (-n)
        const waiting = waitingPlayers();
        const choices = ownerChoices().concat(waiting.map(n => -n));
        const given = givenTo(actor);
        const current = given ? -given : (isAiControlled(actor) ? 0 : battleOwnerOf(actor));
        const i = Math.max(0, choices.indexOf(current));
        const next = choices[(i + step + choices.length) % choices.length];
        if (given) {
            const park = CoopState.parked[given];
            park.actorId = park.own;
        }
        if (next < 0) {
            const park = CoopState.parked[-next];
            if (park.own === undefined) park.own = park.actorId;
            park.actorId = actor.actorId(); // al volver al mapa entra con este (ver coopUpdateParked)
        } else {
            $gameSystem._coopOwners = $gameSystem._coopOwners || {};
            $gameSystem._coopOwners[actor.actorId()] = next;
        }
        SoundManager.playCursor();
        this.refresh();
    };

    Window_CoopAssign.prototype.isOkEnabled = function() {
        return true;
    };

    Window_CoopAssign.prototype.processOk = function() {
        const action = this.actionAt(this.index());
        if (action) {
            action.run();
            this.refresh();
            return;
        }
        this.changeOwner(1);
    };

    // (una fila con change(paso): izquierda/derecha cambian lo que hace, p.ej. a quien ir)
    function changeAction(win, step) {
        const action = win.actionAt(win.index());
        if (!action) {
            win.changeOwner(step);
        } else if (action.change) {
            action.change(step);
            SoundManager.playCursor();
            win.redrawItem(win.index());
        }
    }
    Window_CoopAssign.prototype.cursorRight = function() {
        changeAction(this, 1);
    };

    Window_CoopAssign.prototype.cursorLeft = function() {
        changeAction(this, -1);
    };

    function Scene_CoopAssign() {
        this.initialize.apply(this, arguments);
    }

    Scene_CoopAssign.prototype = Object.create(Scene_MenuBase.prototype);
    Scene_CoopAssign.prototype.constructor = Scene_CoopAssign;

    Scene_CoopAssign.prototype.create = function() {
        Scene_MenuBase.prototype.create.call(this);
        const w = Graphics.boxWidth;
        const helpH = 96;
        this._coopHelp = new Window_CoopAssignHelp(0, 0, w, helpH);
        this.addWindow(this._coopHelp);
        this._coopList = new Window_CoopAssign(0, helpH, w, Graphics.boxHeight - helpH);
        this._coopList.setHandler('cancel', this.popScene.bind(this));
        this.addWindow(this._coopList);
    };

    Scene_CoopAssign.prototype.terminate = function() {
        Scene_MenuBase.prototype.terminate.call(this);
        Object.keys(this._coopList._takes).forEach(n => CoopState.takes.push(Number(n)));
    };

    // De vuelta en el mapa: el jugador sale y su personaje queda para P1, como un acompanante mas
    Scene_Map.prototype.coopApplyTakes = function() {
        while (CoopState.takes.length > 0) {
            const n = CoopState.takes.shift();
            const p = coopPlayer(n);
            if (!p) continue;
            const actor = p.actor();
            this.coopRemovePlayer(n);
            if (actor) {
                $gameSystem._coopOwners = $gameSystem._coopOwners || {};
                $gameSystem._coopOwners[actor.actorId()] = 1;
            }
            $gamePlayer.followers().synchronize($gamePlayer.x, $gamePlayer.y, $gamePlayer.direction());
            CoopUI.banner('P1 took ' + (actor ? actor.name() : 'the character') + ' from Player ' + n,
                'P' + n, colorOf(n), 220);
        }
    };

    window.Scene_CoopAssign = Scene_CoopAssign;
    window.Window_CoopAssign = Window_CoopAssign;

    // =========================================================================
    // AJUSTES DEL CO-OP (Opciones > Co-op)
    // Cambian en el juego lo que antes solo se podia tocar en plugins.js. Se guardan con
    // la configuracion del juego (como el volumen) y valen para todas las partidas.
    // =========================================================================

    const SETTINGS_ROWS = [
        { key: 'camera', name: 'Camera', values: ['shared', 'p1'], labels: ['Shared', 'P1'], help: 'Press G to change camera' },
        { key: 'deathRule', name: 'When P2-P4 die', values: ['goOn', 'gameover'], labels: ['The party goes on', 'Game over'],
            help: 'The party goes on: only the death of P1 ends the game; the others wait for their character (or play a free one).' },
        { key: 'keepCharacters', name: "Keep players' characters", values: [true, false], labels: ['On', 'Off (story decides)'],
            help: "On: if the story removes the character of P2-P4 from the party, it stays (solo parts of the story still apply)." },
        { key: 'cheats', name: 'Cheats', values: [true, false], labels: ['On', 'Off'],
            help: 'On: F6 / F7 save and load anywhere (quick save plugin), the cheats in the Co-op menu (e.g. a soul stone) and the three below.' },
        { key: 'cheatGod', name: '  Cheat: immortal party', values: [false, true], labels: ['Off', 'On'],
            help: 'Needs Cheats On. The party never goes below 1 HP and nothing kills it outright.' },
        { key: 'cheatLimbs', name: '  Cheat: keep limbs', values: [false, true], labels: ['Off', 'On'],
            help: 'Needs Cheats On. Arms, legs and head are never cut off.' },
        { key: 'cheatOneShot', name: '  Cheat: one-hit kills', values: [false, true], labels: ['Off', 'On'],
            help: 'Needs Cheats On. Any damage the party deals kills the enemy (or the enemy part) at once.' },
        { key: 'uiLanguage', name: 'Language', values: uiCodes, labels: uiCodes.map(k => uiNames[k]),
            help: 'Co-op menus only. Untranslated text uses English.' },
        { key: 'gameLanguage', name: 'Game language', values: gameCodes, labels: gameCodes.map(k => gameName(k) + (builtins[k] === 'mt' ? ' (MT)' : needsDownload(k) ? ' ↓' : needsImport(k) ? ' [Import]' : '')),
            help: '← → Choose. OK to apply. MT = machine translation. Save and restart.' },
        { key: 'updateCheck', name: 'Check for updates', values: [true, false], labels: ['On', 'Off'],
            help: 'Once when the game starts: tells you if a newer version of the co-op mod is on GitHub.' }
    ];

    const coopSettings = {
        camera: params.DefaultCameraMode === 'p1' ? 'p1' : 'shared',
        keepCharacters: true,
        deathRule: 'goOn',
        cheats: true,
        cheatGod: false,
        cheatLimbs: false,
        cheatOneShot: false,
        updateCheck: true,
        uiLanguage: uiCodes.indexOf(window.$coopGameLang) >= 0 ? window.$coopGameLang : 'en',
        gameLanguage: window.$coopGameLang || 'en',
        language: window.$coopGameLang === 'ru' ? 'ru' : 'en'
    };

    // ajustes que cambian el juego: en la partida en red son los del anfitrion en todos los PC
    const RULE_KEYS = ['keepCharacters', 'deathRule', 'cheats', 'cheatGod', 'cheatLimbs', 'cheatOneShot', 'language'];

    function applyCoopSettings(changedKey) {
        const st = coopSettings;
        if (!changedKey || changedKey === 'camera') {
            if (!changedKey && isPlayerCamera(cameraMode)) return;
            cameraMode = CAM_BY_NAME[st.camera];
        }
    }

    const _ConfigManager_makeData = ConfigManager.makeData;
    ConfigManager.makeData = function() {
        const config = _ConfigManager_makeData.call(this);
        config.coopSettings = Object.assign({}, coopSettings);
        return config;
    };

    const _ConfigManager_applyData = ConfigManager.applyData;
    ConfigManager.applyData = function(config) {
        _ConfigManager_applyData.call(this, config);
        const saved = config && config.coopSettings;
        if (saved) {
            for (const row of SETTINGS_ROWS) {
                if (row.values.indexOf(saved[row.key]) >= 0) coopSettings[row.key] = saved[row.key];
            }
        }
        if (saved && !saved.uiLanguage && saved.language === 'ru') coopSettings.uiLanguage = 'ru';
        coopSettings.gameLanguage = window.$coopGameLang || 'en';
        coopSettings.language = window.CoopNet && window.CoopNet.active && saved && saved.language
            ? saved.language : coopSettings.uiLanguage === 'ru' ? 'ru' : 'en';
        applyCoopSettings();
    };

    // ---- EL JUEGO EN RUSO ---------------------------------------------------------------
    // La traduccion de savannstm va en www/lang/ru; main.js la usa si www/coop_lang.txt dice "ru".
    // Cambiar "Language" la elige para la proxima vez: en el titulo el juego se reinicia ya; en la
    // partida, al reiniciarlo (que guarde antes).
    function setGameLanguage(value) {
        if (gameCodes.indexOf(value) < 0 || gameCodes.length < 2 || needsDownload(value) || needsImport(value)) return false;
        try {
            const fs = require('fs'), path = require('path');
            fs.writeFileSync(path.join(path.dirname(process.mainModule.filename), 'coop_lang.txt'), value);
        } catch (e) {
            window.alert(e.message);
            return false;
        }
        if (value === window.$coopGameLang) return true;
        CoopUI.banner(gameName(value), tr('After a restart of the game (save first)'), '#bbbbbb', 150);
        return true;
    }

    // ---- NUEVA VERSION DEL MOD -------------------------------------------------------
    // Una vez al arrancar se mira en GitHub cual es la ultima version publicada; si es mas
    // nueva que esta, se avisa en la pantalla de titulo. Sin conexion no pasa nada.

    const RELEASES_API = 'https://api.github.com/repos/GhostW1ng-Work/Fear-And-Hunger-4-Player-Coop/releases/latest';
    const RELEASES_PAGE = 'github.com/GhostW1ng-Work/Fear-And-Hunger-4-Player-Coop/releases';
    const update = { checked: false, newer: null, shown: false };

    // a mas nueva que b ("1.10.0" > "1.9.2")
    function versionNewer(a, b) {
        const pa = String(a).split('.').map(n => parseInt(n, 10) || 0);
        const pb = String(b).split('.').map(n => parseInt(n, 10) || 0);
        for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
            const d = (pa[i] || 0) - (pb[i] || 0);
            if (d !== 0) return d > 0;
        }
        return false;
    }

    // con XMLHttpRequest del navegador (Chromium y los certificados de Windows): el modulo https
    // del Node de NW.js 0.29 es de 2018 y puede no fiarse de los certificados de hoy
    function checkForUpdate() {
        if (update.checked || !coopSettings.updateCheck || typeof XMLHttpRequest === 'undefined') return;
        update.checked = true;
        try {
            const xhr = new XMLHttpRequest();
            xhr.open('GET', RELEASES_API);
            xhr.timeout = 8000;
            xhr.onload = () => {
                if (xhr.status !== 200) return;
                try {
                    const tag = String(JSON.parse(xhr.responseText).tag_name || '').replace(/^v/i, '');
                    if (tag && versionNewer(tag, COOP_VERSION)) update.newer = tag;
                } catch (e) {
                    // respuesta rara: nada
                }
            };
            xhr.send();
        } catch (e) {
            // sin red: nada
        }
    }

    function showUpdateNotice() {
        if (!update.newer || update.shown) return;
        update.shown = true;
        CoopUI.banner('Co-op mod v' + update.newer + ' is available', 'You have v' + COOP_VERSION + '  -  ' + RELEASES_PAGE, '#7fb3ff', 600);
    }

    // la configuracion (con este ajuste) ya esta leida al empezar Scene_Boot
    const _Scene_Boot_start = Scene_Boot.prototype.start;
    Scene_Boot.prototype.start = function() {
        _Scene_Boot_start.call(this);
        checkForUpdate();
    };

    // el aviso sale en el titulo (o en el mapa si no hubo titulo); la respuesta puede llegar
    // ya en el. Por Scene_Base: algunos plugins de titulo (UPP_TitlePlus) reemplazan su update.
    const _Scene_Base_update = Scene_Base.prototype.update;
    Scene_Base.prototype.update = function() {
        _Scene_Base_update.call(this);
        // (no en las escenas antes del titulo, p.ej. Scene_PretitleMap de Termina: el aviso se perderia)
        if (update.newer && !update.shown && (this instanceof Scene_Title || this.constructor === Scene_Map)) showUpdateNotice();
    };

    CoopView.versionNewer = versionNewer;

    function Window_CoopText() {
        this.initialize.apply(this, arguments);
    }

    Window_CoopText.prototype = Object.create(Window_Base.prototype);
    Window_CoopText.prototype.constructor = Window_CoopText;

    Window_CoopText.prototype.initialize = function(x, y, w, h) {
        Window_Base.prototype.initialize.apply(this, rectArgs(x, y, w, h));
        this._coopText = '';
    };

    Window_CoopText.prototype.setText = function(title, text) {
        const key = title + '|' + text;
        if (key === this._coopText) return;
        this._coopText = key;
        const cw = this.contents.width;
        this.contents.clear();
        this.contents.fontSize = 22;
        this.drawText(title, 0, 0, cw, 'left');
        this.contents.fontSize = 18;
        this.changeTextColor('#cfcfcf');
        // (largo: en dos lineas, partido por palabras, en vez de apretarlo)
        const words = menuText(String(text || '')).split(' ');
        const lines = [''];
        words.forEach(wd => {
            const cur = lines[lines.length - 1];
            const next = cur ? cur + ' ' + wd : wd;
            if (cur && this.textWidth(next) > cw && lines.length < 2) lines.push(wd);
            else lines[lines.length - 1] = next;
        });
        lines.forEach((line, i) => _Window_Base_drawText_tr.call(this, line, 0, 30 + i * 22, cw, 'left'));
        this.resetTextColor();
    };

    function Window_CoopSettings() {
        this.initialize.apply(this, arguments);
    }

    Window_CoopSettings.prototype = Object.create(Window_Selectable.prototype);
    Window_CoopSettings.prototype.constructor = Window_CoopSettings;

    Window_CoopSettings.prototype.initialize = function(x, y, w, h, helpWindow) {
        this._coopHelp = helpWindow;
        Window_Selectable.prototype.initialize.apply(this, rectArgs(x, y, w, h));
        this.refresh();
        this.select(0);
        this.activate();
    };

    Window_CoopSettings.prototype.maxItems = function() {
        return SETTINGS_ROWS.length;
    };

    Window_CoopSettings.prototype.drawItem = function(index) {
        const row = SETTINGS_ROWS[index];
        const rect = this.itemRect(index);
        const pad = this.itemPadding ? this.itemPadding() : this.textPadding();
        const value = coopSettings[row.key];
        const label = row.labels[Math.max(0, row.values.indexOf(value))];
        this.resetTextColor();
        this.drawText(row.name, rect.x + pad, rect.y, rect.width / 2, 'left');
        this.changeTextColor(COLOR_P1);
        this.drawText('< ' + label + ' >', rect.x + rect.width / 2, rect.y, rect.width / 2 - pad, 'right');
        this.resetTextColor();
    };

    Window_CoopSettings.prototype.changeValue = function(step) {
        const row = SETTINGS_ROWS[this.index()];
        if (!row) return;
        const i = Math.max(0, row.values.indexOf(coopSettings[row.key]));
        coopSettings[row.key] = row.values[(i + step + row.values.length) % row.values.length];
        applyCoopSettings(row.key);
        if (row.key === 'gameLanguage') this.updateHelp();
        if (row.key === 'uiLanguage') {
            if (!(window.CoopNet && window.CoopNet.active)) coopSettings.language = coopSettings.uiLanguage === 'ru' ? 'ru' : 'en';
            this.refresh();
            this.updateHelp();
        }
        SoundManager.playCursor();
        this.redrawItem(this.index());
    };

    Window_CoopSettings.prototype.processOk = function() {
        const row = SETTINGS_ROWS[this.index()];
        if (row && row.key === 'gameLanguage') {
            const code = coopSettings.gameLanguage;
            if (downloading) return SoundManager.playBuzzer();
            if (!needsDownload(code) && !needsImport(code)) return setGameLanguage(code);
            if (window.CoopNet && window.CoopNet.active) return window.alert('Disconnect before downloading translations.');
            const finish = (err,stats) => {
                downloading = false;
                if (err) return window.alert(gameName(code) + ': ' + err.message);
                gamePacks[code] = true;
                row.labels[row.values.indexOf(code)] = gameName(code);
                this.refresh();
                if (coopSettings.gameLanguage === code) setGameLanguage(code);
                if (stats) window.alert(gameName(code) + ' — ' + stats.maps + ' maps, ' + stats.lines + ' lines. Skipped event pages: ' + stats.skipped + '. Save and restart.');
            };
            if (needsImport(code)) {
                const url = sources[code];
                if (url && window.confirm(gameName(code) + ' — Open the translation project?\n' + url + '\nOK: open page. Cancel: select an extracted translation.')) {
                    try {
                        const shell = window.nw && window.nw.Shell || require('nw.gui').Shell;
                        shell.openExternal(url);
                    } catch (e) { window.alert(url); }
                    return;
                }
                if (!window.confirm('Select System.json in the extracted translation’s data folder. Use a separate folder, not the original game. Only matching text is imported.')) return;
                const picker = document.createElement('input');
                picker.type = 'file';
                picker.accept = '.json';
                picker.onchange = () => {
                    const selected = picker.files[0];
                    if (!selected) return;
                    if (selected.name.toLowerCase() !== 'system.json') return window.alert('Select System.json');
                    if (window.CoopNet && window.CoopNet.active) return;
                    try { finish(null,window.$coopImport(code,selected.path || picker.value)); }
                    catch(e) { finish(e); }
                };
                picker.click();
                return;
            }
            if (!window.confirm(gameName(code) + ' — Download game text?\n' + downloads[code][0])) return;
            downloading = true;
            CoopUI.banner(gameName(code), 'Downloading…', '#bbbbbb', 180);
            try {
                window.$coopDownload(code,finish,(n,total)=>CoopUI.banner(gameName(code), n+' / '+total, '#bbbbbb', 180));
            } catch (e) { finish(e); }
            return;
        }
        this.changeValue(1);
    };

    Window_CoopSettings.prototype.cursorRight = function() {
        this.changeValue(1);
    };

    Window_CoopSettings.prototype.cursorLeft = function() {
        this.changeValue(-1);
    };

    Window_CoopSettings.prototype.updateHelp = function() {
        const row = SETTINGS_ROWS[this.index()];
        if (this._coopHelp && row) this._coopHelp.setText(row.name, row.help);
    };

    Window_CoopSettings.prototype.select = function(index) {
        Window_Selectable.prototype.select.call(this, index);
        this.updateHelp();
    };

    function Scene_CoopSettings() {
        this.initialize.apply(this, arguments);
    }

    Scene_CoopSettings.prototype = Object.create(Scene_MenuBase.prototype);
    Scene_CoopSettings.prototype.constructor = Scene_CoopSettings;

    Scene_CoopSettings.prototype.create = function() {
        Scene_MenuBase.prototype.create.call(this);
        const w = Graphics.boxWidth;
        const helpH = 118;
        this._coopHelp = new Window_CoopText(0, 0, w, helpH);
        this.addWindow(this._coopHelp);
        this._coopList = new Window_CoopSettings(0, helpH, w, Graphics.boxHeight - helpH, this._coopHelp);
        this._coopList.setHandler('cancel', this.popScene.bind(this));
        this.addWindow(this._coopList);
        this._coopList.updateHelp();
    };

    Scene_CoopSettings.prototype.terminate = function() {
        Scene_MenuBase.prototype.terminate.call(this);
        ConfigManager.save();
    };

    window.Scene_CoopSettings = Scene_CoopSettings;

    // Entrada en Opciones: con YEP_OptionsCore, una categoria "Co-op"; sin el, una linea mas
    const COOP_OPTION_HELP = 'Online co-op settings and language.';
    if (typeof Yanfly !== 'undefined' && Yanfly.Param && Array.isArray(Yanfly.Param.OptionsCategories)) {
        const code = text => JSON.stringify(text);
        Yanfly.Param.OptionsCategories.push({
            Name: 'Co-op',
            HelpDesc: code(COOP_OPTION_HELP),
            OptionsList: [{
                Name: 'Co-op settings...',
                Symbol: 'coopSettings',
                HelpDesc: code('Open co-op settings.'),
                ShowHide: code('show = true;'),
                Enable: code('enabled = true;'),
                Ext: code('ext = 0;'),
                MakeCommandCode: code('this.addCommand(name, symbol, enabled, ext);'),
                DrawItemCode: code('this.drawOptionsName(index);'),
                ProcessOkCode: code('SoundManager.playOk(); SceneManager.push(Scene_CoopSettings);'),
                CursorRightCode: code(''),
                CursorLeftCode: code(''),
                DefaultConfigCode: code(''),
                SaveConfigCode: code(''),
                LoadConfigCode: code('')
            }]
        });
    } else {
        const _Window_Options_makeCommandList = Window_Options.prototype.makeCommandList;
        Window_Options.prototype.makeCommandList = function() {
            _Window_Options_makeCommandList.call(this);
            this.addCommand('Co-op settings...', 'coopSettings');
        };
        const _Window_Options_statusText = Window_Options.prototype.statusText;
        Window_Options.prototype.statusText = function(index) {
            if (this.commandSymbol(index) === 'coopSettings') return '';
            return _Window_Options_statusText.call(this, index);
        };
        const _Window_Options_processOk = Window_Options.prototype.processOk;
        Window_Options.prototype.processOk = function() {
            if (this.commandSymbol(this.index()) === 'coopSettings') {
                SoundManager.playOk();
                SceneManager.push(Scene_CoopSettings);
                return;
            }
            _Window_Options_processOk.call(this);
        };
        ['cursorRight', 'cursorLeft'].forEach(name => {
            const orig = Window_Options.prototype[name];
            Window_Options.prototype[name] = function(wrap) {
                if (this.commandSymbol(this.index()) === 'coopSettings') return;
                orig.call(this, wrap);
            };
        });
    }

    // =========================================================================
    // GAME OVER CONDICIONAL
    // =========================================================================

    // "When P2-P4 die: Game over" (como el mod original): si muere el personaje de cualquier
    // jugador, se pierde. "The party goes on": las reglas del juego (pierde P1, el lider).
    const _Game_Party_isAllDead = Game_Party.prototype.isAllDead;

    Game_Party.prototype.isAllDead = function() {
        if (coopOn() && coopSettings.deathRule === 'gameover') {
            const members = $gameParty.members();

            if (members.length > 1) {
                return members.slice(0, playerCount()).some(m => m.isDead());
            }
        }

        return _Game_Party_isAllDead.call(this);
    };

    // ---- TRUCOS (Opciones > Co-op > Co-op settings; en la partida en red, los del anfitrion) ----
    function cheatOn(key) {
        return coopSettings.cheats !== false && !!coopSettings[key];
    }

    // estados de miembros cortados (Fear & Hunger: "Arm cut", "Leg cut", "Headless"...)
    const LIMB_STATE = /^(arm cut|leg cut|headless|arm_leg_cut)/i;

    function isPartyActor(battler) {
        return battler && battler.isActor && battler.isActor() && $gameParty && $gameParty._actors.indexOf(battler.actorId()) >= 0;
    }

    const _Game_Battler_addState = Game_Battler.prototype.addState;
    Game_Battler.prototype.addState = function(stateId) {
        if (isPartyActor(this)) {
            const st = $dataStates[stateId];
            if (cheatOn('cheatLimbs') && st && LIMB_STATE.test(englishName('States', st))) return;
            if (cheatOn('cheatGod') && (stateId === this.deathStateId() || (st && /^headless/i.test(englishName('States', st))))) {
                if (this._hp <= 0) this._hp = 1;
                return;
            }
        }
        _Game_Battler_addState.call(this, stateId);
    };

    const _Game_BattlerBase_setHp = Game_BattlerBase.prototype.setHp;
    Game_BattlerBase.prototype.setHp = function(hp) {
        if (hp < 1 && cheatOn('cheatGod') && isPartyActor(this)) hp = 1;
        _Game_BattlerBase_setHp.call(this, hp);
    };

    const _Game_Action_makeDamageValue = Game_Action.prototype.makeDamageValue;
    Game_Action.prototype.makeDamageValue = function(target, critical) {
        const value = _Game_Action_makeDamageValue.call(this, target, critical);
        if (cheatOn('cheatOneShot') && value > 0 && target && target.isEnemy() && this.subject() && this.subject().isActor() && this.isHpEffect()) {
            return Math.max(value, target.hp);
        }
        return value;
    };

    // Un combate perdido sin que muera P1 (en red, un combate aparte de otros jugadores): no es el
    // fin, se vuelve al mapa y los muertos quedan como muertos (el juego los saca del grupo)
    const _BattleManager_processDefeat = BattleManager.processDefeat;
    BattleManager.processDefeat = function() {
        const leader = $gameParty._actors.length ? $gameActors.actor($gameParty._actors[0]) : null;
        // (en red tambien si el otro jugador ya no tiene personaje en el mapa)
        const coopGame = coopOn() || Object.keys(CoopState.parked).length > 0 || (window.CoopNet && window.CoopNet.active);
        if (coopGame && coopSettings.deathRule !== 'gameover' && leader && leader.isAlive() && !this._canLose) {
            this._canLose = true;
            this._coopNoRevive = true;
        }
        _BattleManager_processDefeat.call(this);
    };

    const _Game_Party_reviveBattleMembers = Game_Party.prototype.reviveBattleMembers;
    Game_Party.prototype.reviveBattleMembers = function() {
        if (BattleManager._coopNoRevive) {
            BattleManager._coopNoRevive = false;
            return;
        }
        _Game_Party_reviveBattleMembers.call(this);
    };

})();

# Fear & Hunger Online Co-op v1.9.15

[Русский](README.ru.md) · [Network guide](docs/NETPLAY.md) · [Releases](https://github.com/GhostW1ng-Work/Fear-And-Hunger-4-Player-Coop/releases)

Explore Prehevil or descend into the dungeons with **2–4 players online**. Each player controls a character, talks to NPCs, opens a personal menu and takes their own turns in combat. While a friend reads a book or searches a chest, you can keep exploring.

**Local co-op and split screen have been removed in v1.9.14.** Each player needs a separate PC and a copy of the same game. Play over LAN or the internet. Online play is experimental.

## What you can do together

- **Join a game in progress.** Take control of a free party member or bring the protagonist from your own save, with their level, skills and equipped gear. The host needs a free party slot for a new character.
- **Fight together or split up.** Join a friend’s fight by walking up to it, or take on different enemies at the same time. Separate battles are experimental.
- **Manage your own light and stamina.** Each player carries a torch and has a separate stamina reserve.
- **Bring friends back.** Use a soul stone at a fallen player’s body. Dead players can spectate battles. The host can allow another player to take over when the protagonist dies.
- **Challenge another player in Termina.** Enable PvP for body-part targeting, severed limbs and lethal fights. Defeat the protagonist in a lethal duel to take their place.
- **Set the rules.** The host chooses death, revival, PvP and cheat settings. Each player can change their own camera with G.

## How to start

1. Back up your saves and www/js/main.js. If you use another mod that replaces main.js, check compatibility before installing.
2. For the GitHub release, extract the ZIP and run **install.bat**. You can drag the folder containing Game.exe onto install.bat. For the Nexus release, extract the ZIP beside Game.exe and merge www. Use only one installation method. Install the same build on every PC.
3. Choose **Host online** on the title screen and load a save. Friends choose **Join online**, select the host or enter their address, then press **I'm ready**.
4. Use **Options > Co-op > Network game** to change connection settings. Leave **Input delay** on **Auto** for adaptive timing. F10 shows network statistics. See docs/NETPLAY.md for LAN, VPN and connection help.

Use the same game version, active plugins, game language and translation files on every PC. Play with people you trust. The host shares game state with guests. Quick save uses slot 99 and can overwrite an existing save there.

## Languages

When the game languages differ, an installed host language is selected for your next launch. Save, restart and reconnect. If the language is missing or your translations differ, install the same pack as the host.

[Install or create a translation without editing code](docs/ADD_LANGUAGE.md)

**English and Russian** are the original co-op interface languages. This release adds **40 menu labels in each of 22 more languages**.

- Spanish, Brazilian Portuguese, French, German, Italian, Ukrainian, Polish and Turkish
- Simplified Chinese, Traditional Chinese, Japanese, Korean, Thai, Indonesian, Vietnamese and Arabic
- Czech, Hungarian, Dutch, Romanian, Swedish and Finnish

Choose **Language** in Co-op settings for your own menus. Some help text, dialogue and messages still appear in English. Font support varies by system.

**Game language** covers game dialogue, maps, common events and item text. Both games use your original English files and include Russian (savannstm for Termina and khoohatt for FH1). Termina includes Brazilian Portuguese game text from JPpraVC and team. For Spanish, French, Thai or Indonesian, place the unchanged original Nexus archive beside Game.exe before launching. Keep its original filename. Select the language in Game language, press OK and restart. The mod checks and imports Spanish Es-ES Fix 1.5.0 (Tsu and Vishra), French v1.5 (Venezzio), Thai 3.2.2 (Alexmercureal) and Bahasa Indonesia Mod 287 (furutaxxx) on Windows using tar.exe. These archives are distributed by their authors. Without them, Spanish and French use the built-in machine translations (MT). German uses MT only. Some graphics and plugin text remain in English. Termina offers Japanese (Golbeza-T) and Korean (222dragon). FH1 offers Spanish (DEAN and Nahu995), Brazilian Portuguese (vitornsc7), Japanese (yktwhowaswho), Arabic (whoismelv1) and Catalan (ksois). Select with Left/Right, press OK and confirm downloads marked ↓. Save and restart. Everyone needs the same game language and files. Options marked [Import] require a separate translation. Extract it outside the game and select its data/System.json. If prompted, OK opens the project page and Cancel proceeds to file selection. Only matched text is imported. Graphics, plugin text and some lines can stay in English. Font support varies.

## Termina spoilers — new paths and endings

- **The Fourth Festival.** At the tower door, each player decides whether to fight or end the festival. If everyone agrees to end it, a new ending opens.
- **Sulfur idols.** Defeat a contestant’s moonscorched form at their idol before they transform. Plan your route carefully. Some contestants turn on day one.
- **The Broken Circle.** Once every contestant is saved or dead, climb the tower together. Each player answers Per'kele’s offer. The new ending follows the survivors on the train and shows how each player’s story ends.

## Updating and removing the mod

**Update** by repeating your chosen installation method on every PC. The old coop_view.html is unused. You can remove it from www if you installed an earlier version.

**Uninstall** by restoring your backed-up www/js/main.js and removing the four mod files from www/js/plugins. Their names are LookOutsideOnline.js, LocalCoop_FearHunger.js, LocalCoop_Net.js and LocalCoop_QuickSave.js. For the GitHub installer, use `./install.ps1 -GamePath "C:\Games\Termina" -Uninstall` in PowerShell from the extracted mod folder, changing the path to your game.

## Credits and translation projects

Based on [rpgmaker-local-coop](https://github.com/TheTiranix/rpgmaker-local-coop) by **TheTiranix**. Expanded by **Shestakov Nikolay**. MIT license. The new partial interface translations were generated with AI assistance for this build. Corrections from native speakers are welcome.

Additional translation projects and credits are listed below. Only the languages listed under Game language above are supported directly.

### Fear & Hunger 2: Termina

- [Russian](https://github.com/deimos-translations/fh2-termina-translation) — savannstm / Epic Deimos Translations
- [Spanish](https://www.nexusmods.com/fearandhunger2termina/mods/47) — Tsu (SirTsuyoshi) and Vishra (text), Afri and Eutanasio (images)
- [Brazilian Portuguese](https://www.nexusmods.com/fearandhunger2termina/mods/88) — JPpraVC, Yogui, Sombra, A772267 and @besouronarrando.bsky.social. [Separate partial translation](https://github.com/joscarmargo/Fear-and-Hunger-2-Termina---Traducao-PT-BR-em-andamento) by joscarmargo
- [French](https://www.nexusmods.com/fearandhunger2termina/mods/59) — Venezzio (translation), Zera, Torr, Honanachi_, Kalidor, Shelly and Luma (review)
- [Italian](https://www.nexusmods.com/fearandhunger2termina/mods/118) — Saikamo (partial beta)
- [Ukrainian](https://steamcommunity.com/sharedfiles/filedetails/?id=3008614282) — Animal? (Steam guide)
- [Japanese](https://github.com/Golbeza-T/Fear-and-Hunger-2-JPMOD/releases) — Golbeza-T
- [Korean](https://gall.dcinside.com/mgallery/board/view/?id=happypaintings&no=2088) — ㅇㅇ (DC Inside post)
- [Turkish](https://sinnerclownceviri.net/konu/fear-hunger-2-termina-tuerkce-yama-emre.7569/) — Emre / SinnerClown
- [Thai](https://www.nexusmods.com/fearandhunger2termina/mods/104) — Alex (Alexmercureal)
- [Indonesian](https://www.nexusmods.com/fearandhunger2termina/mods/287) — furutaxxx (AI-assisted)
- [Vietnamese](https://canhcutteam.com/games/fear-hunger-2-termina/) — Cánh Cụt Team
- [Arabic](https://dedtype.com/localization-fear-and-hunger-2) — dedtype
- [Polish](https://steamcommunity.com/sharedfiles/filedetails/?id=3365847504) — gejwin (Steam guide, availability uncertain)

### Fear & Hunger 1

- Russian — khoohatt
- [Spanish](https://steamcommunity.com/sharedfiles/filedetails/?id=3133495066) — Dean, guide by Pennus Voluminosus
- [Brazilian Portuguese](https://www.nexusmods.com/fearandhunger/mods/143) — Contos do Abismo
- [French](https://www.nexusmods.com/fearandhunger/mods/32) — Futboy and Kiirozakura
- [Italian](https://macuapo.itch.io/fear-hunger-traduzione-in-italiano) — Macuapo
- [Ukrainian](https://www.nexusmods.com/fearandhunger/mods/43) — AyOhBee
- [Japanese](https://steamcommunity.com/sharedfiles/filedetails/?id=3641885174) — yktwhowaswho (project repository)
- [Korean](https://gall.dcinside.com/mgallery/board/view/?id=happypaintings&no=858) — 미물왕 (DC Inside post)
- [Turkish](https://sinnerclownceviri.net/konu/fear-hunger-tuerkce-yama-swat.6196/) — swat / SinnerClown
- [Thai](https://www.nexusmods.com/fearandhunger/mods/17) — Alex (Alexmercureal)
- [Polish](https://steamcommunity.com/sharedfiles/filedetails/?id=3051445503) — St0nek (Steam guide, availability uncertain)

## Links

- [Discord](https://discord.gg/7JTs84Qt6w) — find players, get help and report bugs
- [GitHub](https://github.com/GhostW1ng-Work/Fear-And-Hunger-4-Player-Coop) — source, releases and documentation
- [Boosty](https://boosty.to/flyingfrogs) — support the mod

## Building from source

Run `./tools/make_release.ps1` or `./tools/make_nexus.ps1` from PowerShell. Both packages go into dist. The GitHub release includes the installer. The Nexus release has a ready-to-merge www folder. Build inputs include the credited Russian packages in extras/lang/ru-termina and extras/lang/ru-fh1. See LANGUAGES.md for bundled and optional translations.

[Changelog](CHANGELOG.md) · [License](LICENSE) · [Translation guide](LANGUAGES.md)

[Gameplay, PvP and endings guide (spoilers)](docs/GAMEPLAY.md)


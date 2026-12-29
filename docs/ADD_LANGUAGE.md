# Add a game translation

The game folder contains Game.exe. In Steam, open the game's Properties → Installed Files → Browse. Close the game before installing. Game language and co-op menu language are separate settings.

## Install a translation

1. Extract the translation outside the game. Find the data folder containing System.json, Items.json and map files such as Map001.json.
2. Create www/translations in the game folder. Inside it, create a folder for the language and game, for example it-termina for Italian in Termina or it-fh1 for the first game.
3. Copy the translation's data folder into it. Leave the original www/data and www/js untouched. No third-party scripts or installers are needed for this method.
4. Start the game. In Options → Co-op → Co-op settings → Game language, choose the language with Left/Right, press OK and restart. Save first if you are in a game.
5. Everyone in an online session needs the same game version, language and translation data.

For Saikamo's Italian beta, extract the data folder from the 7z archive. The result should look like this.

    Game.exe
    www/
      translations/
        it-termina/
          language.json
          data/
            System.json
            Items.json
            CommonEvents.json
            Map001.json
            ...

The loader also accepts it-termina/www/data. Remove extra folders such as the archive's title from the path.

## Create a new language

Use two or three lowercase Latin letters, optionally followed by a hyphen and a two-letter lowercase region. Examples include el-termina for Greek and pt-br-termina for Brazilian Portuguese. Use -fh1 for the first game. The codes en and ru are reserved.

To set a custom display name, put a UTF-8 file named language.json beside data. For Greek, use the following example.

    {
      "name": "Ελληνικά",
      "author": "Translator name"
    }

The menu uses name or falls back to a known language name or code. The author field records the translator's credit in the file. No JavaScript edits are needed.

* To test your first translation, copy System.json from the game's www/data into your translation's data folder. Change only terms.commands[18] (New Game). Add Items.json and translate the first item's name. Check both changes and switch back to English.
* Use complete JSON files from the same game version. Translate dialogue, choices, names, descriptions and messages. Preserve record IDs, event order, commands, RPG Maker control codes and placeholders such as %1 and %2. Escape backslashes in JSON, for example "\\C[2]".
* Keep the lengths of switches and variables in System.json unchanged. Save valid UTF-8 JSON. Check permissions before distributing any original game data or another translator's work.

## Compatibility

The mod copies matching text into a local cache. Missing files and incompatible event pages keep their original text. This method does not load external plugins, pictures, fonts or videos. Some interface labels may remain in English. MT marks machine translation. The arrow ↓ means download. You can use the folder method for languages marked [Import] too.

Windows users can place the original Termina archives for Es-ES Fix 1.5.0, FR v1.5, FUNGER2 MOD THAI FULL 3.2.2 or Bahasa Indonesia Mod 287 (1) beside Game.exe or in www/lang. Keep the original filenames. Select the language and restart. The loader checks each archive's checksum before extraction. If your filename or version differs, use the data folder method above. See [translation projects and credits](../LANGUAGES.md).

## Update, remove or troubleshoot

* A pack in www/translations takes priority over the same language in an installed pack. Replace your translated data and restart. Changes rebuild the cache automatically.
* To remove it, switch to English, press OK, close the game and move the language folder outside www/translations. Any previous built-in version becomes available again.
* If the language is missing, check the folder code, game suffix, System.json and language.json syntax. For online mismatch errors, compare game versions and translation files on every PC.

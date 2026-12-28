# Changelog

Notable changes to Game Log Tracker for Android (called Game Log Tracker DS Launcher before v1.3.6), newest first.

## v1.5.6 (coming soon)

### Added
- The Play log says so when Usage Access is off and your time isn't being counted.

### Fixed
- Time wasn't counted while a game covered both screens (DS, 3DS and some ports), or on single-screen devices, if Android paused or closed the app in the background. It's now filled in when you come back, and ports you played in the last 10 days are checked once for missing time.
- Switch and Switch 2 games with no cartridge picture had their box art cut off on the cartridge. The whole cover now shows.

## v1.5.5

### Added
- Switch 2 games have their own start-up screen and sound, and a red cartridge when no cartridge picture is found. Switch 2 ports get the start-up screen too.

## v1.5.4

### Added
- Games that are on RetroAchievements but have no achievements yet (they show 0/? in their profile) now have Now Playing and Mark as beaten, like games that aren't on RetroAchievements. A game you mark beaten shows as Beaten in your Library, on the Beaten tab and on Game of the Month cards. If RetroAchievements adds a set for it later, its own beat takes over and yours shows as a note in the profile.
- A Game of the Month pick that isn't on RetroAchievements now matches your copy of the game when RetroAchievements lists it with no achievements, so its card shows In progress or Beaten.
- Alpine for Switch 2. Pick it in Launcher Settings or with the emulator button next to Play. Time played in it is counted for each game and shows in the Play log.

### Fixed
- In Tiles, the page could move to other games when the Library updated while you were scrolled down. It now stays where you are.
- In hardcore view, a game you beat or mastered through a port said "In progress" in the Library's List view. It now says Beaten (casual) or Mastered (casual), like the tiles do.
- Time played in an Android port didn't show in the game's profile for Switch 2, PC, PlayStation 4 and 5, Xbox One and Xbox Series games, which only counted the sessions you add to the Play log. Playtime is now both together, the Play log shows the ports' time on its own line, and sorting the Library by playtime counts it too.
- Adding an older session to the Play log no longer changes when a game was last played if you've played its port since.
- With a game, port or app open on the top screen, tapping a text box (like Hours and Minutes in the Play log) didn't bring up a keyboard, and the app could stop responding. The app's own keys now open on the bottom screen, and the controller stays with the game.
- With the controller, typing in Hours and Minutes could empty the box. Those boxes now show only numbers.
- Time in a port with RetroAchievements wasn't counted for games that aren't on RetroAchievements, like the PC version of Final Fantasy VII.
- With achievements, beaten achievements or Game Details open full screen, the scroll bar of the game's profile behind it could show at the right edge, even when there was nothing to scroll.

## v1.5.3

### Added
- WatermelonU for Wii U. If you also have Cemu, Cemu stays your default; pick WatermelonU in Launcher Settings or with the emulator button next to Play. Its buttons show on the Controls card once you choose its folder there.
- Help has a new chapter, Games from Your PC: how to share your ROMs folder on Windows, a Mac or a NAS, connect the app to it, copy a game over when you want to play it, and what to do when it doesn't connect.
- PC Shared Folder has a Change a system folder button, to correct a folder that was matched to the wrong system or marked as not a system folder.
- Nintendo Switch 2 is now one of the systems a folder can be matched to, on your PC and on your device. Switch 2 ports can get their ROM from your PC too: open the ROM button beside the port and press Get from PC.
- For Switch and Switch 2 ports, the ROM button shows where your .nsp, .xci or .nup file is, instead of making a second copy of it.

### Fixed
- On Android 13 and up, Wii U games didn't start in Cemu when the file or folder name had an extra dot, like "New Super Mario Bros. U.wua", or the ending was in capitals, like ".WUA".
- With cloud sync, games that aren't on RetroAchievements (Switch games, for example) could show no box art on your other devices, when the cover came from one device's own files. Each device now finds its own.
- Some games showed a made-up cartridge with their small icon on it, because the picture sources write the name differently, like "KickMaster" for Kick Master. They now get their real cartridge, and box art, descriptions and ratings are found the same way.

### Changed
- The Game Library and Backlog now start in Tile View with cartridges and discs, instead of a list. If you picked a view before, it stays. To change it, use Game Library View and Tile Display in the menu, under Display.

## v1.5.2

### Added
- Default ROM for a game: when you have more than one ROM of the same game (another region or version, a patched version, or a copy in another ROM folder), hold Play in its profile and use Change the default ROM to choose the one Play always starts. Let the app choose puts it back.

### Fixed
- With a regular and a patched version of the same game (a "Level 1" version, say), Play could start the patched one. It now starts the regular one unless you choose otherwise.

### Changed
- Holding Play now also lists the game's ROMs that have a different file name, such as other regions and patched versions, not only copies with the same name. ROM hacks are separate games, so they aren't listed.

## v1.5.1

### Fixed
- Pressing Home during a game ended it: the fan art came up and, on AYN consoles, the emulator was closed. The game now stays paused behind the home screen, and Resume or Play takes you back to where you were. It's only closed when you start a different game. If Game Log Tracker is your home app and you have two screens, the game just stays on the top screen.
- Games whose file name ends in .xiso.iso (Xbox) or .nkit.iso (GameCube and Wii) weren't recognised, so Get from PC didn't show for them and a copy on your device said "Not located on this device".
- Pictures looked up for games not on RetroAchievements while another game was running didn't show up.
- If your username had been typed with different capitals, your playtime at the moment you beat a game could be left behind under the old name. It's now moved over when the app starts.

### Changed
- PC Shared Folder in Launcher Settings: Refresh PC list is now the first option, with when the list was last updated right under it, and your PC password is shown as you type it instead of as dots.
- The app starts with much less to read: it no longer goes through all your saved data before your games show, and finding your most recent data is quicker.
- Easier on the battery and storage while you play: playtime is saved once a minute and when the game closes instead of every few seconds, and RetroAchievements' own playtime is asked for every 5 minutes instead of every minute, then once more when the game closes.
- Game profiles no longer pause while your frontend's description or the list of supported ROMs is read, and looking for a game's pictures in your media folders is quicker.
- Moving through a long Library with the controller responds quicker.
- Coming back to the app only redraws the Library when it's the tab you're on.
- Leaving or coming back to the app no longer makes Google Drive Sync go through all your data when nothing has changed.
- Saved lookups the app no longer uses are cleared away, so it takes up less space on your device.
- The app download is about 4 MB smaller.

## v1.5.0

### Added
- Dim Bottom Screen While Playing, under Display (off unless you switch it on, two-screen devices only). While a game runs, the bottom screen dims after 30 seconds without a touch to save battery; tap it to wake it (that tap doesn't press anything). It stays bright while a guide, manual or walkthrough is open.

### Fixed
- Games not on RetroAchievements could be added to the Backlog more than once. Add Game now shows a game you already have as "in Backlog" or "in Library" for the console picked, and it can't be added again (the same game can still be added on another console). The Ports tab, Game of the Month cards and "Also on" in Game Details won't add a second copy either.
- Neo Geo AES and Neo Geo MVS games showed as separate consoles; they're now all under Neo Geo on the console bar and in Arrange Consoles.
- The Arrange Consoles heading and Done button were hidden behind the clock and battery line at the top of the screen.
- After closing and opening the lid, the bottom screen could be cut off on the right until the app was closed.

### Changed
- Tapping the Achievements card at the top of a game profile opens the achievements list full screen.
- View Achievements and View Beaten Achievements open full screen instead of as a drop-down.
- Switching between Game Library, Backlog and Beaten is quicker: the tabs you're not looking at are kept ready in the background while the app is idle (never while a game is running).
- While a game runs, new unlocks are looked for every 30 seconds instead of 15 when no game profile is open, to save battery. With a game profile open it's still every 5 seconds.
- The floating cartridge or disc on the top screen turns for 20 seconds and then rests, instead of moving the whole time, to save battery.
- The screens are only kept on while a game runs. In the menus your device's own screen timeout applies, so the app no longer keeps the device awake when you leave it.
- Full-screen sections of a game profile are titled "Achievements" and "Beaten Achievements" instead of "View Achievements" and "View Beaten Achievements".

## v1.4.9

### Fixed
- The Hotkeys list showed "Key 82" or "Key 110" for shortcuts on the Menu or Mode button; it now names them.
- The Library and Last Played could freeze for a few seconds at a time while the app was still reading your ROM folders.

### Changed
- The cartridge, disc and boot screen sounds are back to their full loudness from before v1.4.8. Only the start-up static stays quieter, a quarter below its old level.
- RetroAchievements pictures (game icons, badges, box art and title screens) are kept on your device after the first time they're shown, so lists, profiles and achievement pages show them straight away, even with no connection, and use less data. The top screen uses the same pictures. Profile pictures are checked again once a day.
- Google Drive Sync is much lighter: it no longer reads all your saved data every few minutes, only when something that syncs has changed. This removes the slowdowns it could cause, especially after closing a game.
- The app starts faster: less saved data is read before the first screen shows, and achievement lists for games you haven't played lately load when you open their profile.
- Only the list you're looking at (Library, Backlog or Beaten) is redrawn when your games update; the others catch up when you open their tab.
- In the Library, games whose playtime hasn't been looked up yet show "—" instead of a loading bar that never finished. Their playtime appears when you open the game or sort by Playtime.
- Game profiles open faster. The top of the profile (cover, title, progress, playtime and Play) shows straight away and the sections below fill in a moment later. Resting the controller on a game for a moment also gets its profile ready, so it opens almost at once when you press the button.
- Big tile lists and the Beaten tab open and scroll more smoothly, since games that are off screen aren't drawn until you scroll near them. Fast scrolling no longer shows blank patches.
- The app starts faster: guides, manuals and the Controls card are loaded just after the first screen appears instead of before it.

## v1.4.8

### Added
- Console boot screens. When a game starts, a short burst of static on the top screen is followed by a start-up screen for the game's console, with its logo and its own start-up sound: the Game Boy logo drops onto a green screen, a disc spins for CD systems, the SNES gets its four coloured dots, arcade games show INSERT COIN, and so on. Every system has one. The emulator opens as soon as it ends. Android ports start the same way, with the card of the console the game came from and a PORT tag (PC ports get a Windows card). It follows the Game Start Animation switch under Display.
- A BIOS line under Play for RetroArch games whose core can't start without a BIOS: PlayStation (Beetle PSX, SwanStation), Sega CD, Saturn (Beetle Saturn), PC Engine CD, Famicom Disk System, Atari Lynx, 3DO and Neo Geo (FinalBurn Neo). It looks in RetroArch's system folder beside your saves folder and in any folder called bios near the top of your storage or beside your ROM folders, and also says when a file is there but isn't a known good copy. When no such folder is found, nothing shows.
- Hotkeys on the Controls card. A Hotkeys button beside Options shows the emulator's shortcuts over the drawing: Close Emulator, Save State, Load State, Rewind, Fast Forward and FPS Toggle, then any others that have a button, starting with the hold button when the emulator uses one ("Hold Select, then press"). It shows for Joey64 and PPSSPP.

### Fixed
- PlayStation games in DuckStation failed with "Failed to open CD image": the rewritten DuckStation no longer opens the address apps hand it, so the game is now passed the way DuckStation writes its own game folders (/android_content/...), from its system folder (such as Roms/psx). Older DuckStation versions keep the old way.
- The Hotkeys list showed "Key 4" for a shortcut on the Back button; it now says Back.

### Changed
- While a game runs and a game profile is open, new unlocks are looked for every 5 seconds instead of 15.
- The start-up static no longer has GAME STARTING written behind it, and on the top screen it's a short half-second burst before the boot screen.
- The cartridge, NES cartridge, disc and arcade cabinet now all take 2 seconds to go in when a game starts (the arcade cabinet's was almost 3).
- The start-up sounds are a third quieter, and the static is half as loud again.

## v1.4.7

### Changed
- The Controls card and its Help topic say "your handheld" in place of "Thor", since the app works on other handhelds too. The card's bottom list is now "Unused buttons on your handheld". The buttons are still drawn as the Thor's.

## v1.4.6

### Added
- Controls for each game. Beside Play, a picture of the console's own controller opens a drawing of it with a line from each button to the button on your handheld that presses it in the game's emulator. It says Current Controls when the emulator's own settings were read, so buttons you changed show up, and Default Controls when they couldn't be. A gold ring marks a button changed for that game only, and your handheld's unused buttons are listed at the bottom. There are drawings for 35 controllers, from the NES to the Switch. Wii games have tabs for the Nunchuk, the Classic Controller and the Wii Remote, upright or sideways, and open on the one the emulator is set to. Arcade games have none, since every cabinet was different.
- RetroArch, Joey64, PPSSPP and Azahar are found by themselves for Controls. Dolphin, Eden, Cemu and Vita3K share their folder in Android's folder picker: choose it once from the card. Options on the card shows which folder was read, lets you choose another one or disconnect it, and can swap A/B and X/Y on the card.
- Neo Geo has a console of its own on the console bar. RetroAchievements lists these games under Arcade, so before they were mixed in with every other arcade game. The tab starts right after Arcade, and you can move it like any other.
- Neo Geo games show a Neo Geo cartridge in Cart view, and have a Controls card.
- Help has a new Controls topic.

### Changed
- Play now names the emulator the game starts in, such as "Play in DuckStation". The arrow on its end chooses another emulator for that game, in place of the controller button that did this before.
- A new arcade cabinet in Cart view: a bartop with a lit sign, a curved glass screen showing a screenshot of the game, whole, with black round it as on an old monitor (the cover when there is no screenshot), six coloured buttons and a coin door. It fills a tile better than the tall cabinet did. The sign, the screen and the coin slots still light up on the top screen when a game starts, now with the cabinet in the middle of the screen.
- The Neo Geo cartridge's label is 40% bigger, so the game's art can be made out.

## v1.4.5

### Added
- A new menu. It fills the screen, with its sections on the left (Launcher Settings, Display, RetroAchievements, Controller, Data and Sync, Social, Help and About) and the one you pick on the right. L1 and R1 step through them and the right stick scrolls. On two screens it opens on the top screen, or on the bottom one while a game is running. On a phone the sections are a list, and each one opens from there.
- Launcher Settings in the menu lists the setup pages and shows whether each is all set. Pick one to go straight to it.
- About has a Credits and licences page with every source the app uses and the licences of its open-source parts.
- Setup now checks your RetroAchievements login. Press Next on the Accounts page and it says who you're connected as, or whether it's the username or the Web API key that's wrong. A login that works is saved right away, even if you leave setup before the end.
- Without a RetroAchievements account connected, the tabs now show with a note on how to connect one and a button that opens Launcher Settings on the Accounts page. The same note shows if RetroAchievements doesn't accept your login. Apps works without an account.
- Help has two new topics under Troubleshooting: "A game won't start", with what to check in order, and "BIOS files".
- New emulator choices in Launcher Settings (Choose Default Emulator per System): X1 BOX for Xbox, X360 Mobile for Xbox 360, Cidemu for Wii U and ARMSX1 for PlayStation. Your current defaults don't change; pick one to use it.
- If you have both the 64-bit and 32-bit RetroArch, each system can use either one: the Emulators page in Launcher Settings lists the cores of both. Before, only a single game could use the other one.
- Paste your keys in setup. The paste button beside the RetroAchievements and SteamGridDB key boxes fills in the key you copied, and the on-screen keys have one too (L2 on a controller).

### Changed
- Display Options is now Display. Game view is called Game Library View, and Tile View Options is called Tile Display, greyed out unless Tiles is picked. Clock/Battery Display and Game Start Animation can still be switched off.
- The console bar always shows logos. Names show while you arrange your consoles.
- The floating cartridge, the new port dot and smooth motion are always on and no longer have settings. To stop the motion, turn on Remove animations in Android's accessibility settings.
- Social, Data, Help and About open inside the menu instead of in their own windows, on the same screen as the menu. Help shows one chapter at a time, and its search is there too.
- Clearer messages under Play when a game can't start: RetroArch isn't installed, the game's file was moved or deleted, or the SD card or USB drive with your ROMs isn't connected. If the RetroArch core looks like it's missing, a note says how to download it, and the game still tries to open.
- Resume on Last Played now shows why a game couldn't start. Before, it only opened the game's profile.

### Fixed
- The Emulators page in Launcher Settings only lists systems you have ROMs for. Before, right after adding a ROM folder, it could list every folder, even empty ones. Saves, memory cards, patches and cover images left in a system's folder no longer count as games.
- N64 games set to RetroArch now use the Mupen64Plus-Next core RetroArch has on Android (gles3). Before, the app asked for one that isn't there, so the game couldn't open. If you had picked it, you don't need to change anything.
- Kronos is no longer offered for Saturn, since RetroArch doesn't have that core on Android. Games set to it use Beetle Saturn instead.
- A game that fails to open is no longer counted as played. With the start-up animation or Tracker on top screen on, it could still move to the top of Recently played, or from the Backlog to the Library.
- A game you play now goes to the top of the Library's recently played games as soon as you start it, the same as on Last Played. Before, a game with no achievements unlocked yet could stay where it was, even after a refresh.

## v1.4.4

### Added
- PlayStation 4 and Xbox One games now have the Play log, like PS5, Xbox Series X|S, Switch 2 and PC: add each session's date and time by hand, and the total becomes the game's playtime.

## v1.4.3

### Added
- Remove a game from Recently played, for one opened by mistake: hold its card (or hold the confirm button on it with a controller) and choose Remove. It stays off the list, and off the Last played card, until you play it again. Its progress and playtime stay, and nothing changes on RetroAchievements.

### Fixed
- Cloud sync no longer asks which copy to keep every time the app opens. Closing the app while it was syncing made it mistake its own upload for a change from another device.
- With a controller, pressing down from the last-played game at the top of Last Played moves to Recently played again, instead of scrolling the page.

## v1.4.2

### Added
- New emulator choices in Launcher Settings (Choose Default Emulator per System): Azahar RF for 3DS, Peanuts Native, Kenji-NX, Citron and Eden Duo for Switch, MAME4droid for Arcade and Neo Geo, Redream for Dreamcast, and Yaba Sanshiro 2 for Saturn. Your current defaults don't change; pick one to use it. Peanuts Native only plays games you've already built in Peanuts Native.
- Save Manager works with Azahar RF, the same way as Azahar.

### Changed
- The app starts faster: your ROM list shows straight away instead of waiting for your ROM folders to be checked, which now happens in the background. ROMs added or removed while the app was closed show up a few seconds later.
- Help and the ROM patcher load the first time you use them, so they don't slow down starting the app.
- The app's fonts are now built in instead of downloaded each time, so it starts faster and shows the right fonts straight away even without internet.
- Achievement lists, Social, Add Game results, club cards and Recent unlocks load their pictures as you scroll, so long lists scroll more smoothly.
- New ports and port changes show up the morning they're added: the app looks for the updated ports list the first time it's opened after the daily check, and whenever you open the Ports tab or a game's ports (only downloading it when something changed).

## v1.4.1

### Added
- Crash reports. If the app closes unexpectedly, Last Played asks next time whether to send a report so it can be fixed (Send report or Don't send). Turn on Always Send Crash Reports in Launcher Settings (Your Data) to send them without asking, and safe mode has a Send crash report button too. A report has the error, the app version, the device model and Android version, and which screen was open, never your username, keys, emails or game files.
- When a port with RetroAchievements comes out for one of your games, its profile shows a NEW line under Play for a week, with See port to open Android Ports Available (which has a NEW pill too). It goes away once you've opened the section. The game also gets a small gold dot in Library and Backlog (tile, cart and list view) until you open it; New port dot in Display Options turns the dots off.
- The Ports tab marks ports added in the last week with a gold New badge, and a Sort button switches between A–Z, Newest (most recently added), Updated (newest Android build) and Popular (most downloaded, refreshed daily).
- After an update, the menu has a "What's new in vX" link for a week (until you tap it) that opens this changelog. About has a What's new link too.
- Set up ROM for ports. The ROM button beside a port's Play opens a drop-down. It unzips your ROM (or turns a .chd back into the disc files) into a Roms for Ports folder in your GameLogTracker folder, or in Downloads if other apps can't reach that folder. For the most popular ports it also checks it's the exact version the port needs, and if it isn't, Pick another ROM lets you choose a different file. The button has a gold dot until the ROM is set up, then shows a tick. Opening it again shows where the file is and lets you remove the copy, which also happens when the port is uninstalled.
- Moving from the web app: its About now has Move to the Android app, which saves your data to Downloads and downloads this app. Once the app is set up, Last Played offers to bring that data over. Your RetroAchievements key stays the one you entered here.

### Changed
- If Usage Access can't be turned on because Android says "Controlled by Restricted Setting" (Android 13 and newer, for apps installed from a downloaded APK), Launcher Settings now says so, gives the steps, and has an Open app settings button for Allow restricted settings. The Help guide has the same tip.
- Faster throughout the app, most of all with a big library: changing console on the console bar, the Library list, the Beaten tab and Game of the Month all draw much quicker. Only the list on screen is drawn when you change console; the others catch up when you open their tab.
- The Beaten tab's covers load as you scroll.

## v1.4.0

### Added
- A new Ports tab lists every Android port (native recompilations and reimplementations of games). All Ports and Ports Installed show how many there are, and the RA and ROM buttons narrow either list to ports with RetroAchievements, ports of games whose ROM is on your device, or both. Search by game, port or console (like Switch 2 or N64) and press Enter. Download installs a port, ▶ opens the game's profile and starts the port from there, and Game profile opens the profile without starting it. The ↑ button turns teal when a newer version is out. Tap a port's name to open its GitHub page. Your installed ports are at the end of All Ports.
- The ports list is checked every day (it was weekly), so new ports show up sooner. Ports with no Android build to download in their recent releases are left out of the Ports tab unless you have them installed.
- Ports show whether they have RetroAchievements, on the Ports tab and in a game's Android Ports Available section. Ports can only unlock achievements in casual, so in hardcore view the profile says new unlocks won't count toward hardcore.
- Installing a port adds its game to your Backlog if you don't have it yet: as the RetroAchievements game when it's on RetroAchievements, otherwise as a game on the port's system (PC, Xbox, PlayStation and so on) with its cover and details. Playing the port moves the game to your Library, the same as Play does.
- Time played in a port without RetroAchievements is added to the game's playtime. Ports with RetroAchievements report their time to RetroAchievements, like an emulator.
- While a port is running, Last Played says "Currently playing · Android port", and unlocks made in a port have a PORT tag in Recent unlocks.
- In hardcore view, a game you beat or mastered through a port shows as Beaten (casual) or Mastered (casual) in teal. It doesn't count toward your hardcore totals.
- Which ports you've played is saved in backups and cloud sync.

### Changed
- A port now belongs to one system's version of a game, the way RetroAchievements has a set for each. An N64 port shows in your N64 game's profile, and in the profile for another version (like Ocarina of Time 3D) it shows under "Port of the N64 version".
- Installed ports no longer show on the Apps tab. Play them from their game's profile or the Ports tab, so their playtime and achievements are tracked.
- The Help guide covers the Ports tab, ports and playtime, and has new pictures of the current look (Library, Backlog, Beaten, Ports, Apps, Display Options, Data, ROM Hacks and Launcher Settings).
- On the GotM tab, L1 and R1 switch to the previous and next club.
- The Data window opens full screen, with shorter descriptions.

### Fixed
- In Launcher Settings on two-screen devices, tapping a text box on the top screen could leave the bottom screen blank, or need a second tap before the keyboard came up. Tapping a box now opens the on-screen keys on the bottom screen straight away, with a Use Android keyboard button for Android's own keyboard.
- In Launcher Settings, the controller couldn't always move down to the PC password, and the page didn't scroll to show it. Opening the PC section now scrolls so its fields are on screen, and the page follows the controller.
- The Turn off button for cloud sync in the Data window was hard to read (dark text on a dark background).

## v1.3.9

### Added
- Launcher Settings has a controller keyboard. On two-screen devices, pressing B on a text box opens a keyboard on the bottom screen that you work with the D-pad: B types, A deletes, X adds a space and Y switches to capitals. Tapping a box still brings up Android's keyboard.

### Changed
- The text box the controller is on now has a clear gold outline, in Launcher Settings and across the tracker.
- Sega Saturn games now use Beetle Saturn as the default RetroArch core, with YabaSanshiro and Kronos as choices.
- Arcade games are recognised from more of their short arcade names (like 18wheelr for 18 Wheeler).
- Get from PC now finds a game you added to your PC after the app last looked, checking only that console's folders so it stays quick.

### Fixed
- In Launcher Settings, Up and Down took two presses to move off a text box. They now move in one press.
- Tapping the tracker while a game was running took the controller away from the game.

## v1.3.8

### Added
- Get from PC: copy a game that isn't on your device straight from a shared folder on your PC, Mac or NAS over Wi-Fi. Set up the PC once in Launcher Settings (PC Shared Folder), and a game's profile shows Get from PC whenever your PC has that game. Copies show their progress, speed and time left in place of Play, and free space is checked first. Multi-disc games bring all their discs, .cue games their track files, and zipped games are copied as they are.
- Launcher Settings has a new look. Each page is a short list of settings that each show how they stand (All Set, Needs access, Not set) and open when picked. On two-screen devices the settings are on the top screen and the bottom screen explains whichever setting is highlighted, with typing done on the bottom screen. On one-screen devices, ? opens the explanation in place. L and R change pages.
- Launcher Settings opens on a Welcome page, then Your Data: File Access, Usage Access, Back Up Saves Automatically, Google Drive Sync and Home App. Google Drive Sync can be signed into, switched to another account or turned off there, as well as in the Data window.
- Tracker Screen and Game Screen in Launcher Settings choose which screen the tracker and the games go on (tracker on the bottom and games on top by default). One Screen Only replaces them with Use Screen.

### Changed
- Arranging consoles has a new full-screen list. Hold a console on the console bar to open Arrange Consoles, then drag a console up or down by its handle (or hold it for a moment first) and tap the pencil to rename it. With a controller, hold B on a console to open it, press B to pick a console up, move it with Up and Down, press B again to put it down, and Y renames it. The list has every console in your Library and Backlog in one order, so both tabs always match and a console that is only in one of them keeps its place when a game for it is added to the other. This replaces the small row of tabs that was hard to drag.
- Choose Default Emulator per System shows one tidy row per system, with the emulator's full name (like "RetroArch 64-bit · Genesis Plus GX"). Pick a row to choose from that system's emulators, with the recommended one marked.
- NAOMI, NAOMI 2 and Atomiswave games are found in their own folders (naomi, naomi2, atomiswave) and play on Flycast, standalone or as the RetroArch core. Flycast needs the boards' BIOS files (naomi.zip, naomi2.zip, awbios.zip) in its data folder.
- PC games are under one PC console on the console bar, whether they were added as PC, PC (Microsoft Windows), Windows or DOS. Each game keeps its own platform for playing and art.
- Joey64 is now the default N64 emulator, with Mupen64Plus AE as the second choice.
- Tracker on top screen has moved from Display Options to Tracker Screen in Launcher Settings.
- Closing the emulator after a game is now automatic wherever the console allows it, so the setting is gone.
- Review scores are found for more games whose names have a part before a colon, like 999: Nine Hours, Nine Persons, Nine Doors.

### Fixed
- "Game Log Tracker isn't responding" when coming back to the tracker from another app (like Discord) while a game was running.
- After closing Launcher Settings, the top screen could keep showing the game that was on show before.
- While playing, a game's Beaten or Mastered badge now appears within a minute of earning it on Last Played, the Library and the profile. It could stay on In progress until the next unlock, since RetroAchievements gives out the award a few seconds after the achievement. The game is also checked once more after it closes. The live update now runs every 15 seconds for everything.

## v1.3.7

### Added
- Save Manager now also backs up RetroArch's auto save state (the state RetroArch saves when a game closes and loads when it starts), alongside the in-game save: automatically when a game closes, with Back up, and on Google Drive with cloud sync on. Share, Import and Go back to old save include it too. Other save states are never touched.
- Save Manager now works with PPSSPP (PSP) and with ARMSX2, ARMSX2 Nightly and NetherSX2 (PS2). Choose PPSSPP's memory stick folder, or the PS2 emulator's memcards folder. PS2 saves need folder memory cards, which keep each game's saves apart (set in the emulator's memory card settings). Games are recognised by the ID inside the game file, so ISO, BIN/CUE, CSO, CHD and PBP files all work.
- The ROM check under Play now covers PlayStation, PS2 and PSP discs (ISO, BIN/CUE, CSO and CHD), not just cartridge and arcade games. Finding a renamed or patched copy of a game by its file works for these discs too.
- Neo Geo games in a `neogeo` ROM folder are now found, with their short arcade names (like neobombe.zip) matched to the game's title.
- Manuals for many more games. When Games Database has no manual, ScreenScraper is checked too, which adds systems like the Game Boy Advance. ScreenScraper is searched by your ROM's file name, which finds games whose names it spells differently. Look for Alternative Manual also lists ScreenScraper's copies of the manual for other regions.
- Manuals ES-DE has already scraped open straight from your ES-DE media, with no download and no second copy.
- Games Database manuals for Wii, Wii U, WonderSwan and WonderSwan Color, Neo Geo AES, DOS, Acorn Archimedes, BBC Micro and Electron, Casio Loopy, Commodore CDTV and Plus/4, Interton VC 4000 and Magnavox Odyssey.

### Changed
- New emulators, and fixes for emulators that stop starting, now reach you without an app update. Once a day the app checks for updated emulator and console setups and uses them the next time it opens.
- The ROM check under Play is quicker and works offline. The app keeps RetroAchievements' list of supported ROMs on your device, refreshed daily, instead of asking RetroAchievements for each game.
- Help now shows the latest guide: a little after the app opens it fetches the newest version of the guide from the web and keeps it, so guide updates reach you without an app update. Without internet, the guide built into the app is used.
- If a manual found on Games Database won't download, ScreenScraper's copy is tried before showing an error.

### Fixed
- Close App now closes the top screen as well. Before, the app kept running in the background and the top screen stayed open.
- A box art you chose from one device's own files (like ES-DE media on the Thor) no longer shows a broken picture on another device after a backup or cloud sync. That device shows its usual cover instead, and your choice is kept for the device it came from.
- Manuals that kept saying "Could not get the manual right now" download again. One failed answer from Games Database was being reused for a whole day; now it tries again each time, and big manuals have longer to download.

## v1.3.6

### Changed
- The app is now called Game Log Tracker, the same as the web app (it was Game Log Tracker DS Launcher). Updating works as before and keeps everything.
- Smoother screens: tabs and lists slide in from the side you moved to, a game's profile zooms in as the page behind it zooms away (and back out when you close it), other windows fade in and out, and the page glides instead of jumping as you move with the controller. Turn it off with Display Options, Motion, Reduced.
- The console bar has L and R at its ends, showing the shoulder buttons that change console. They light up when pressed, and you can tap them too.

### Added
- Save Manager, the last section of a game's profile, for in-game saves in RetroArch, WatermelonDS, melonDS, Joey64 and Azahar (3DS):
  - Back up a game's save to GameLogTracker/Backup saves, and to Google Drive with cloud sync on. The backup before it is kept as a previous backup.
  - Share a save with a friend, or import one from Google Drive, this device, the previous backup or a shared file.
  - Go back to old save undoes an import.
  - Saves are backed up automatically each time you close a game, if they changed (on by default; Launcher settings).
- melonDS can now be used for Nintendo DS games.
- ARMSX2 Nightly can now be used for PS2 games. It installs next to the regular ARMSX2, and you can choose either one.
- Close emulators after a game (Launcher settings, AYN consoles only, off by default): when you leave a game for the launcher or the home screen, the emulator is closed instead of staying paused in the background, so the next game starts fresh and the save is finished before it's backed up.
- Safe mode: hold Start and Select for three seconds, or it opens by itself if the app closes unexpectedly three times in a row. From there you can start the launcher again, choose another home app, open Launcher settings or App info, or get help on Discord.

### Fixed
- If the tracker's page stops unexpectedly, the app now reopens it instead of closing.
- A game's profile opened with the controller now starts at the top, with the cover in view and Play selected, instead of scrolled down to Play.

## v1.3.5

### Added
- Search achievements: a magnifying glass next to Reorder on a game's achievements and beaten achievements. Type a word and press Search (or Start on the controller keyboard) to show only the achievements whose name or description matches. The X closes the search and brings back the full list.

## v1.3.4

### Changed
- Quicker loading of the app in general.
- Reviews of the Game on Other Consoles starts closed and loads 5 consoles at a time with See more, so Game Details opens faster.
- Playtimes are looked up a few seconds after the app opens, so Last Played loads first and RetroAchievements isn't asked for everything at once.
- Older games' playtimes are looked up when you open the game or sort the Library by playtime, instead of all at once when the app opens.
- While you play, new unlocks are checked every 15 seconds and only the latest ones are asked for, so each check is quicker.

### Fixed
- The Social page no longer runs into RetroAchievements' rate limit right after opening the app. People you follow are refreshed a few at a time in the background, and less often when they haven't played lately.
- The "RetroAchievements is busy, retrying…" popup no longer appears. When RetroAchievements is busy, the app now waits and tries again quietly in the background.
- Fewer RetroAchievements busy delays. Playtimes for your library are loaded more gently, and games are no longer looked up again on every load when nothing has changed. A lookup that fails while RetroAchievements is busy no longer wipes a game's saved playtime, and games added by hand that aren't on RetroAchievements are no longer sent to it.

## v1.3.3

### Fixed
- Games you've played but haven't earned an achievement in yet now show In progress instead of Not started, in game profiles and on the Game of the Month cards.
- ROM Hacks now unpacks 7z and rar patches on devices where it couldn't before, such as the Odin 3 on Android 15.

## v1.3.2

### Fixed
- A ROM hack patched in ROM Hacks no longer shows "Not located on this device" after you've played it. The app now remembers the patched file once the hack moves to your Library.
- Cartridge and arcade games whose ROM file name doesn't match the game's title (patched hacks, renamed files) are now found by the ROM's RetroAchievements hash, so Play works without renaming anything.
- ROM Hacks no longer gets stuck on "Unpacking…" with 7z and rar patches on some devices. If a patch can't be unpacked, it now says so and offers the patch file to download.

## v1.3.1

### Fixed
- Fewer "RetroAchievements is rate-limiting requests (HTTP 429)" errors, especially when opening several games in a row from Game of the Month. Game info is now shared between everyone through the app's server, and the current Game of the Month picks are loaded ahead of time.
- When RetroAchievements is busy, game profiles now say so and try again by themselves instead of showing an error.

## v1.3.0

### Changed
- Game of the Month has its own tab, GotM, between Beaten and Apps, instead of sitting at the bottom of Last Played. To fit six tabs on the bottom screen, "Last Played" and "Game Library" go onto two lines and the tabs sit closer together; the text only gets smaller if they still don't fit.
- RetroAchievements' Achievement of the Week moved to Last Played, between the Achievement Tracker and Recent unlocks.

### Fixed
- Long patch names in ROM Hacks now show in full instead of being cut off.

## v1.2.9

### Added
- ROM Hacks can now open patches packed in 7z and rar files, as well as zips. A ROM kept in a 7z or rar can be patched too.

### Fixed
- A ROM hack added to your Backlog after patching now shows Play in its own profile. It said "Not located on this device" because the patched file is named after the patch, not the hack. The hack now remembers its patched file.

## v1.2.8

### Added
- Last Played keeps up while you play: every 10 seconds the app checks for new unlocks. When there is one, the game's card shows the new count, percentage and bar (and BEATEN or MASTERED once you beat or master it), Recent unlocks shows it at the top, and the Achievement Tracker and your points update. The Library and Backlog tiles follow too. The game you're playing also shows its time counting up on its card.
- Game of the Month on Last Played: a tab for each club (Gin649's GotM, PRGC, RH GotX and Club Retro, plus RA AotW for RetroAchievements' Achievement of the Week, with whether you've earned it) with the games it's playing now, when each one ends, where you are with it (Backlog, In progress, Beaten or Mastered), and + Backlog for the ones you don't have yet. Picking a game opens its profile, adding it to your Backlog first if you don't have it. The club's Discord link opens in the Discord app. PRGC's games and votes come straight from its website. Games that aren't on RetroAchievements (like a PC pick) can be added too, and show In progress or Beaten as you mark them in their profile.
- ROM check under Play: for cartridge and arcade games, a note appears under Play when your ROM isn't one RetroAchievements supports (so achievements won't unlock), with the supported versions, or which of your other copies to pick instead. When RetroAchievements has patches for the game, a button takes you to ROM Hacks to look for a fix.
- Currently playing at the top of Last Played: the game you're playing (or last played) with RetroAchievements' live status for it, and a Resume button that takes you back into a running game or starts it again. While the game runs, its profile shows the same status above Play.
- Set in Development: the profile of a game with no achievements yet shows a badge when someone on RetroAchievements is making a set for it. Tap it to see who's making it, when they started and how long their claim runs.
- Social in game profiles, under ROM Hacks: the people you follow on RetroAchievements and how far they are in the game next to you, with who has beaten or mastered it and when. It only loads when you open it, so profiles open as fast as before.
- Revised sets: when RetroAchievements adds achievements to a set you've beaten or mastered, the game gets a teal asterisk in the Library (tiles, cart and list views) and on its icon in the Beaten tab and its profile says how many are new. Your award stays. Every game you've already beaten or mastered is checked once in the background, slowly, and again only when its set changes.
- Saved guides and manuals in the Data window: every guide you imported and manual you downloaded, with its size, biggest first, so the ones you no longer need can be deleted in one place.

### Changed
- Recent unlocks on Last Played shows your three newest; More shows the rest.
- Backups and cloud sync are much smaller and faster. They leave out guides you imported (they stay on each device) and lookups the app can fetch again, and the cloud copy is compressed. A typical backup goes from about 3.7 MB to 0.25 MB. Both devices need v1.2.8 to sync with each other.

### Fixed
- Game Details no longer shows the description of a different game with the same name (RoboCop for Arcade was showing Tiger's RoboCop wristwatch game). Descriptions now come from the game's own console, and arcade games are matched by their ROM file.
- The box art picker no longer offers the cover of a different game with the same name from IGDB; it only shows the game's own cover for its console.
- Arcade box art: ScreenScraper keeps many arcade games under the maker's own system (RoboCop is under Data East Classics), and those weren't being matched, so they fell back to a screenshot. They now get their real cover. A ScreenScraper outage is also no longer remembered as "no cover" for a day.
- Your playtime at the moment you beat a game, and the Achievement Tracker's year, could be split in two when your username was typed with different capitals ("Gin649" and "gin649"). They're now kept under one name, and the two copies are merged the first time the app starts.
- Box art no longer turns into a screenshot when ScreenScraper is busy or you're offline. The cover it found before is kept (arcade games were falling back to RetroAchievements' title-screen picture).

## v1.2.7

### Fixed
- While a game is running, the top of the game profile updates every 10 seconds: the achievement count, percentage and bar, the status badge, and BEATEN or MASTERED with the date as soon as you beat or master the game.

## v1.2.6

### Added
- New look across the whole app: cards, buttons, tiles and menus are raised and float off the page with soft shadows.
- New game profile layout: everything fits on one screen for a "beaten" screenshot. The cover is on the left with its review score. Beside it are the title and console, a BEATEN or MASTERED badge with the date, your achievements and playtime, then the genre, release date and publisher. Wide covers, like most SNES and N64 boxes, are shown larger with the title and status beside them.
- Game Details redesign. Full screen, the title becomes a lit marquee across the top. Then a small cover with the genre, game modes, developer, publisher and NA/EU/JP release dates; how many people have played, beaten and mastered the game on RetroAchievements; average playtime; and About, always open, with a screenshot and the manual button.
- Reviews of the Game on Other Consoles: every console the game came out on, each with its review score. The best-reviewed version says BEST, and a yellow RA badge means it has achievements there. In Library opens a version you have; + Backlog adds one you don't.
- Other games in the same series: at the bottom of Game Details, closed until you open it. Each game shows the console it first came out on and its year, with In Library or + Backlog.
- Many more consoles are recognised for RA badges, including Arcade, PC Engine, Virtual Boy, MSX, WonderSwan, Neo Geo Pocket and Amstrad CPC.

### Changed
- A game profile opens with the highlight on Play on this device.
- In tile and cart view, up and down stay in the same column.
- A long game title gets smaller to fit instead of breaking in the middle of a word.
- Marking a non-RetroAchievements game as beaten unticks Now Playing; the game stays in your Library marked Beaten.
- Launcher settings now uses your theme's colours.
- The Nintendo theme's header on the top screen is a little smaller, closer to the other themes.
- Pinching only changes how many tiles show; the page itself no longer zooms. Guides keep L2/R2 text size and manuals their zoom buttons.
- With Tracker on top screen, full-screen Game Details is shown at the same size as on the bottom screen.
- In full-screen Game Details and achievements, the D-pad moves between that screen's buttons and the right stick scrolls it.
- New Discord invite link in About, the Help guide and the README.

### Fixed
- With Tracker on top screen, the controller sometimes did nothing at all.
- In the first row of tile and cart view, left and right jumped to the search bar instead of the next game.
- Moving down from a search result's tick box on Add your game(s) works again.
- The start-up animation no longer goes behind the header.
- Highlight outlines are no longer cut off on the first row of tiles, the All button and the console buttons beside it.
- The tab bar is solid again, so games no longer show through it when scrolling.
- The BEATEN badge and achievement progress bar show their colours on the Thor.

## v1.2.5

### Added
- Help: a full instruction booklet at the bottom of the menu. It covers every controller shortcut, with a labelled photo of the Thor, and how to do everything in the app, with pictures of each screen. Search it from the box at the top (X jumps to it), change chapter with L1/R1 and text size with L2/R2. The same guide is online at https://gin649.github.io/Game-Log-Tracker-DS-Launcher/user-guide.html.
- Controller keyboard: press B on any text box, or X for a search box, and a console-style keyboard opens at the bottom of the screen in your theme's colours. D-pad to move, B to type, A to delete, X for space, Y for capitals, R2 for symbols, L1/R1 to move the cursor and Start to search. Hold B on a letter (or press and hold it on the screen) for its accents, like the é in Pokémon. Touch works too, and tapping a text box still opens Android's keyboard.
- Pick individual ROM files: a new picker that lists your ROMs folder by console. Tick as many games as you like across as many consoles as you like (L1/R1 change console), then add them all at once. Games you already have are greyed out and marked in Backlog or in Library. This replaces the Android file picker, which closed after one file.
- RA tag: when you search Any console/system, results on RetroAchievements for the chosen console get a gold RA tag and are added with their achievements straight away.

### Changed
- Add game is now Add your game(s), and fills the screen. Game title comes first, then Which console?, and Other system is now Any console/system. ROM files have their own section, Add game(s) by ROM file.
- You stay on Add your game(s) after adding a game, with your search still there. Added games are ticked and greyed out, games you already have say in Backlog or in Library, and the Search button becomes Clear search.
- Add a whole console folder: tap a folder and every game in it goes to your Backlog. No more dropdown and second Add all button.
- Back clears a search first, on Add your game(s) and in the Library, Backlog and Apps tabs.
- Pressing B on a text box brings up a keyboard every time.
- A highlighted yellow button now has a light ring and a gold glow, so it's easy to see what's selected.
- The menu on the top screen has 20% larger text and reaches the bottom of the screen.
- With Tracker on top screen, the menu on the bottom screen is drawn much larger so it's easy to read.
- The Nintendo theme uses the Pixelify Sans font, sized to read like the other themes.
- Ports list: 184 new ports, now 825 in all. The list checks itself every week, fixing ports whose GitHub pages moved and marking ones that have been taken down.
- New Discord invite link in About, the Help guide and the README.

## v1.2.4

### Added
- Tracker on top screen: a new switch in Display Options for two-screen devices. With it on, the tracker is on the top screen and the fan art, cartridge and header are on the bottom one while you browse. When you start a game or an Android port, the screens swap back so the game plays on the top screen with the tracker underneath, and when the game closes they swap again. The tracker is shown smaller on the top screen so more fits. Off by default, so nothing changes unless you turn it on.

### Changed
- Cloud sync is faster. It checks for changes a second after the app opens, and sends your changes 3 seconds after you save something, down from 10. It doesn't wait on Google sign-in every time it syncs. When a copy from your other device comes in, the app reloads straight away and then says which device it came from.

## v1.2.3

### Added
- Home app: Launcher settings has a Set as home app button, under File access and Back to tracker after a game. With the launcher as your home app, pressing Home on either screen and starting the device open it on both screens, and a game running on the top screen stays there. Close App is hidden while it's your home app, and Change home app switches back.
- More review sources: the review score now averages IGDB's critics and players, ScreenScraper, LaunchBox's community rating and, for PC games, Steam players. Every source counts the same, and a source with fewer than 5 votes is left out.
- Tap the review score to see each source's score and number of votes, with a Look up again button. A score based on only a few reviews is marked with a *.

### Changed
- Review scores are looked up for the game's own console, so a game released on more than one system gets that system's score.

### Fixed
- The bottom screen no longer turns white, as if everything were selected, when using a controller.

## v1.2.2

### Added
- Cloud sync: keep your launcher data the same on every device signed in to the same Google account. It's in the Data window, which now opens at the top with Cloud sync first. When both devices have changed, you're asked which copy to keep, and a safety backup is made first.
- Achievement tiles: a button next to Reorder switches achievements and beaten achievements to a tile view. Pinch to change how many fit in a row; at 3 per row each tile also shows its name and points. Tap a tile to see its name, unlock time and description. Tiles keep your custom order and can be dragged to reorder, and unlocked tiles have a gold frame for hardcore and teal for casual. Tile view stays on for every game until you switch back.
- Full screen: achievements, beaten achievements and Game Details have an expand button to fill the screen. The Beaten or Mastered pill shows on the right, and the List/Tiles button sits next to the Locked and Missable filters. Locked is hidden when nothing is locked. Tiles shrink a little to fit on one screen, and pinch still makes them bigger.
- Live updates while you play: the open profile checks for new achievements every 10 seconds, and Playtime keeps counting up as you play. Last Played and the Library only redraw when something has changed.
- One game per row: pinch the Library or Backlog down to a single game per row, centred. Left and right go to the previous or next game, the highlighted game's art shows on the top screen, and X starts the game straight away.
- Joey64 for N64 as a standalone emulator. Mupen64Plus AE stays the default.
- GBA DS for Game Boy Advance as a standalone emulator, with a map or HUD on the second screen.
- Xnes3D+ for NES, a new emulator I made by forking Zaxnes. It plays NES games in 3D, and the launcher can start games in it directly.
  - 3D profiles: over 100 games already have one. For instructions on getting them, send me a message on Discord (username Gin649) or ask in the community server: https://discord.gg/Ebe4EVKQFR
  - Smart 3D scanning: works out the 3D on its own for games without a profile, status bars included.
  - Controller inputs: RetroArch-style hotkeys. L2 rewinds and R2 fast-forwards, R1 saves a state and L1 loads one, and L3 and R3 together open the menu.
- More Android ports in the game profile's Android Ports Available section.

### Changed
- The Library, Backlog and Apps tabs have one condensed bar (search, Hide Beaten, then the game count), so more games fit on screen. Two games per row now fit the screen fully.
- Data window: Backups on this device has List all backups and Back up now, and Import and export is folded away until you open it. Fetch game art (fetch everything at once) is removed, so it can't use up your ScreenScraper limit; art is still fetched for each game as you browse.
- Backups on this device keep the last 3 days you used the app, not the last 3 backups.

### Fixed
- Review ratings are found for games listed with the owner's name in front, such as Disney's Darkwing Duck.
- NES and SNES games no longer show a Famicom or Super Famicom cartridge in Cart view (Little Nemo, for one). Games in your Famicom or Super Famicom folders still get Japan's cartridges.
- Playtime no longer drops to zero after a failed RetroAchievements check, and it counts for a new game from its first session.

## v1.2.1

### Added
- Cart view: in Display Options, Tile View Options can switch the Library and Backlog tiles from Art view to Cart view, which shows each game as its cartridge or disc. Pictures come from your ES-DE media, then LaunchBox, then ScreenScraper, with the US version first, then Europe's, then any other. A game with no picture gets its console's blank cartridge with its box art on it.
- Floating cartridge: the game's cartridge or disc floats on the top screen while its profile is open. It has its own switch in Display Options and is on by default. With the Start-up animation on, it goes in with a sound when you press Play, then the old TV turns on.
- Several ROM folders: Setup can hold more than one ROM folder. Each one can be an ES-DE style folder with a folder per console, or just one console's games. When a game is in more than one folder, Play uses the first in the list; hold Play to pick another copy.
- Your own launch commands: the Emulators step in Setup can add a launch command for any installed app, in ES-DE's command format, so one can be copied from ES-DE.
- Backups on this device: the Data window can back up to the device and restore from there. Backups now include the launcher's settings (emulator picks, your launch commands, play counts and picked art; never logins or keys). One is made automatically each day you use the app and the last 3 are kept. ROM folders are only restored on the same device, since folder addresses differ on another one.
- Added a licence.

### Changed
- Fan art is saved at full quality, so it is much sharper, and wide pictures are shown whole instead of cropped. Each game keeps only the picture you leave on show; tap the top screen to load all the options again. Near-identical pictures from different sites show once, as the best-quality copy.
- Box art picker: repeated covers show once, as the best-quality copy, and covers are looked up fresh each time, so new ones on the sites show up. Covers from different regions are never merged.
- Display Options: Console bar is listed before Game view.
- Last Played: the Recently played rows are always full.

### Fixed
- These standalone emulators now start games from the launcher: ARMSX2 (it said "Could not start ARMSX2"), Mupen64Plus AE (it opened without the game; the game must be in Mupen's own library, with your N64 folder added there), PPSSPP, ARMSX3, hakuX (it was never seen as installed), aPS3e, and Vita3K and Vita3K+ (which now read the game ID inside ES-DE style .psvita files).
- With a controller you can move down from the console row to the games, and up from a row of games goes to the row above instead of the search bar.
- Fetched art no longer shows up in gallery apps.

## v1.2.0

### Added
- Console logos: the console row now shows each console's logo in place of its name, and the row is taller to fit them. A console with no logo keeps its name. Display Options has a new Console bar choice to go back to names.
- Pinch to resize: in tile view, pinch anywhere on the Library or Backlog to change the tiles per row, from 2 to 6. On the Beaten tab the covers go from 2 to 10 per row, and on the Apps tab the app tiles get bigger or smaller. Spread two fingers for bigger, pinch them together for smaller. Your choice is remembered.
- Last Played has an Achievement Tracker: the points you earned and the achievements you unlocked in the last 24 hours, 3 days, week and month, and in the current year. It follows the mode you are in, casual or hardcore. The first time, it takes a moment to fill in.

### Changed
- Tiles per row is no longer in Display Options. Pinch the tiles to change it.
- Pinching on the tabs no longer zooms the whole page. Game details, guides and manuals still zoom.
- Last Played: Recent unlocks now shows your last 10.

### Fixed
- Games added by hand for Xbox Series X|S were split over two console tabs when the console's name had been saved two ways. They now share one tab.
- Box art picker: games you had opened before regional covers were added now show ScreenScraper's regional covers (USA, Europe, Japan and so on). They were stuck on a single ScreenScraper cover for up to a month. A game on a console with no ROM folder on the device gets them too.

## v1.1.9

### Changed
- The console row in the Library, Backlog and Beaten by Year is now a ring of blades. The console you are on sits in the middle with its full name, the two on each side show a short name, and the rest are slivers, so every console fits without scrolling. Tap a blade, drag the row sideways or use L1 and R1, and it wraps from the last console back to All. Holding a console still opens reorder and rename.

### Fixed
- Setup: pressing Finish now always brings you back to the launcher. On some devices the screen behind stayed on "Setup is open".

## v1.1.8

### Added
- Play on this device always opens the original game, even when a patched copy with the same name sits beside it. Hold Play (by touch or with the confirm button) to choose a patched copy made in ROM Hacks. Copies made before this version are recognised once you apply their patch again, which no longer makes a new file.
- Backlog table: the Game and Achievements headings now sort (Achievements is most points first, then least). Achievements shows the set's points as well, as in 37 / 450 pts. The System column only shows under All.
- Game details for a hack now show the hack's own write-up and screenshot when there is one: what your frontend has for the hack's ROM, or an entry under the hack's exact name on ScreenScraper or LaunchBox. The original game's are never used, and a hack with neither shows the Hack note and link as before.
- Game details: when ScreenScraper has no screenshot for a game, See more now shows the one your frontend has for it, or else LaunchBox's.

### Changed
- The Library and Backlog open and scroll faster. Covers load as they come into view, not all at once, and a list that is already on screen is no longer rebuilt after every sync.
- Searching the Library or Backlog redraws the list a moment after you stop typing, not on every letter.
- The Apps tab opens faster. App names are read in the background when the launcher starts.
- Finding a game's ROM is quicker, which speeds up the Play button, the Add from ROMs list and playtime for games RetroAchievements doesn't track. The app remembers which ROM each game matched until the next time it scans your folders.
- Backups now include the playtime counted on this device for games RetroAchievements doesn't track. Restoring one keeps whichever time is longer.
- Backups are smaller: lists that can be downloaded again are left out, and so are base ROMs remembered for the ROM patcher (pick the ROM again after restoring). Older backups still restore.
- The app looks for a new version once a day, not only when it starts, so a launcher left open still hears about updates. It never asks while a game is running.
- Coming back to the launcher and long play sessions use less of the device: rescanning your ROM folders and watching for a game closing both do less work.
- Saved data is written more safely, so a crash or power loss in the middle of a save can't leave a value missing.
- Game Library table: the headings now sort in a set order. Game goes A to Z, then Z to A, then back to the usual order with recently played on top. Award goes mastered, beaten, in progress, then the reverse. Playtime goes shortest first, then longest. Last played goes newest first, then oldest. Games with nothing to sort by (never played, no playtime yet) stay at the bottom.
- Game Library table: dates are shorter (Nov 7/26), only a game's name runs onto a second line, and the Award column is left out while Hide Beaten is on.
- ROM Hacks: applying a patch you have already applied no longer saves a second copy. The file from last time is used, a note says so, and Play patched game starts it.
- Opening an app from the Apps tab while a game is running now puts the app on the bottom screen, so it never covers the game. With no game running it opens on the screen you set for it. (Knowing a game is running needs Usage access.)
- Controller: moving up and down through your games no longer lands on a game's ✕ (remove) button, so pressing confirm opens the game. In a list, press right on a game to reach its ✕ and left to go back. In tile view the ✕, and in Apps the star, are now for touch only.
- The row of console names is easier to scroll by touch. A swipe on it now always scrolls the row, not the page, and it no longer gets slower after you have reordered the consoles.
- Setup: the Cancel button on the first page is now "Finish later", since folders you have already chosen stay chosen.
- Manual viewer: the "Open in browser viewer" button is gone. It did nothing on the device. The message now says to check your connection and open the manual again.

### Fixed
- Games RetroAchievements doesn't track (3DS, for example) now show their playtime and when they were last played in the Game Library, in both the table and tile views. They showed a dash and Never before, even after you played them from the launcher. The time is brought up to date when you come back from the game.
- Beaten games with no playtime from RetroAchievements now show Time to beat (first unlock to last), as intended. They were being estimated as if still in progress.
- Libraries with more than 500 games on RetroAchievements now load in full. Games past the first 500 were missing from the Game Library and Beaten.
- Mark as beaten fills in today's date. In the evening it could fill in tomorrow's.
- Beaten dates and release dates no longer show a day early, and a game beaten on January 1 no longer lands in the year before on Beaten.
- The Backlog no longer stays on Loading when the library can't be reached.
- ROMs added while the launcher is open are found when you come back to it, or when you refresh, without restarting the app.
- Putting the device to sleep in the middle of a game no longer stops its playtime being counted, or adds the time asleep.
- A multi-disc game keeps one playtime total whether you start it from a disc or from its playlist.
- Game and achievement names with characters such as quotes, & or < now show correctly in the lists and profiles.
- When a game you track by hand turns out to be on RetroAchievements and becomes a RetroAchievements entry, it keeps what it had: its profile shows Playtime before RetroAchievements, and a game you had already beaten gets an asterisk beside its name with the date you beat it. This was lost before.
- Moving the app's data folder can no longer put an older copy over something saved while the move was running.
- A disc patch that was cut short (the app closed in the middle of it) no longer leaves its hidden working folder, which could be several gigabytes, next to the game for good. Leftovers are removed the next time your folders are scanned.
- An IPS patch that changes the byte at one particular spot (offset 0x454F46) is now applied in full, for disc and cartridge games alike. The rest of the patch was skipped before. An IPS patch for a cartridge game whose download was cut short is refused, not applied in part.
- Getting a ROM ready for an Android port can no longer overwrite or delete the game's own file when the port's folder is also where you keep that ROM.
- The Social tab shows all of a friend's beaten games, not only those among their first 500.
- The backup file is named with today's date. In the evening it could carry tomorrow's.
- Opening ROM Hacks on a very large game (a 3DS game, for example) no longer stalls or closes the tracker. A file over 1 GB is not read in, and a message says so.
- A patched ROM is no longer reported as not matching RetroAchievements when it does. SNES ROMs with a copier header, and Famicom Disk System, Nintendo DS, Atari Lynx, Atari 7800 and PC Engine games, are now checked the way RetroAchievements checks them.
- A UPS patch that makes a disc image smaller is now applied. It was refused as damaged.
- A damaged xdelta or PPF patch for a disc game now says the patch is damaged. It could show a line of program text.
- Reading a long manual no longer uses more memory with every page. Pages you have scrolled well past are let go and drawn again when you come back.
- A manual that has moved on Games Database is looked up again. Download manual kept failing with a message about your connection.
- Fan art: adding or correcting a SteamGridDB key later now brings in more fan art for games you had already opened. A game with no fan art online is no longer asked about every time you open it.
- LaunchBox art for a console no longer disappears until the app is restarted after a brief problem on the server.
- Apps tab: after holding an app to choose its screen, the next tap on an app works. It was ignored.
- The guide reader keeps your place when you close it right after scrolling.
- A game title with & or < now shows correctly in the Game Guide panel's GameFAQs link.
- Setup: pressing Next on the emulator step before it has finished looking now saves the RetroArch you have installed. Opening Setup a day or more after it was left half done starts from your saved settings, not from what was typed back then.
- Social: a person's page no longer jumps back to the top when the rest of it loads.
- Box art picker: when IGDB can't be reached, the covers are looked up again next time. The shorter list was kept for a month.
- A TV or cast display is no longer counted as a second screen when deciding whether to fetch top-screen fan art.
- A patch zip you imported that can't be opened no longer offers a Download button that goes nowhere.
- Controller: sorting by a heading keeps the highlight on that heading. It jumped back to the tab.
- Controller: switching to Apps with L2 or R2 lands on the first app, and moving down into any grid of tiles (Last Played, tile view, Beaten, Apps) lands on the first tile at the left.
- Controller: the highlight round All and the first console is no longer cut off at the left.

### Security
- Your RetroAchievements login is only ever sent to RetroAchievements or to the app's own service. The public proxies that were tried as a last resort have been removed.
- Achievement names and descriptions are shown as plain text, so nothing written into one can run inside the app. Ones with & or < also show correctly now.

## v1.1.7

### Added
- In a game's profile, the About section now always has a See more button (it was Read more, and only on long write-ups). It opens the rest of a long write-up and shows a ScreenScraper screenshot of the game under the text. Games with a short write-up, or none, get the button too. The screenshot is only looked up the first time you tap See more, never when the profile opens.
- Android ports you have installed now tell you when a newer build is out: an Update button appears in the ports section, and it downloads and installs the new version the same way as the first install. The app looks up the newest release in the background (at most every six hours per port) and counts a build as newer when it was published after you last installed or updated the port.
- About 130 more Android ports, and the list now keeps itself up to date: new ports are added, renamed projects are followed, and projects that disappear are hidden unless you installed them, so an installed port stays in its game's profile.
- Choose your own box art. Tap the cover in a game's profile to see it full screen, then swipe left or right (or use the arrows, or left and right on the controller) to browse other covers: the one you have now, your frontend's box art, LaunchBox's front cover, ScreenScraper's covers for each region, and IGDB's cover. Press Use this one (the confirm button on the controller) to keep it; Automatic goes back to the app's own choice. It works for every game, not only RetroAchievements ones, and your choice is saved in your backup. The covers are only looked up the first time you swipe, never when a profile opens, and swiping is off while the picture is zoomed in.

### Changed
- In a game's profile, Android ports now have their own section, Android Ports Available, closed until you open it. Download, Play and Update are inside it, so they can't be tapped by mistake under the game's own Play button. The section's name shows how many ports there are and how many you have installed.

## v1.1.6

### Added
- Play log for games on PlayStation 5, Xbox Series X|S, Nintendo Switch 2 and PC, which have no emulator to count your time. In the game's profile, open Play log and add each session with the date you played and the time in hours and minutes. Edit or delete a session at any time. The total becomes the game's Playtime, and the newest session date puts the game in Last Played, so an older session doesn't push it above games you played more recently. Logging your first session ticks Now Playing for you, which moves the game from the Backlog to the Library.

### Fixed
- A game that is the next number in a series (for example Grand Theft Auto VI) no longer gets the box art or review score of the earlier game (Grand Theft Auto V). If nothing matches exactly, the app keeps the cover it already has. This fix is in the app's online service, so it applies as soon as the service is updated.

## v1.1.5

### Added
- A small arrow appears at the right of the console row (Library, Beaten and Backlog) when there are more consoles to scroll to, and goes away once you reach the end.

### Changed
- Beaten: the game icons are bigger (72 instead of 48) and sit closer together, so more of your games are visible at once.
- While a game is playing on the top screen, you can still use the bottom screen by touch (scroll a guide, tap around) and the controller stays with the game, so you no longer have to tap the top screen to get the controls back. It needs Usage access, like the top-screen game watcher, and lets go when the game closes.

### Fixed
- On the top screen, the larger Game Log Tracker logo in the Retro theme no longer overlaps the profile card.
- Opening a game that isn't on RetroAchievements no longer freezes the screen, and going back is quick again. The description is now looked up in the background and fills in when it arrives.
- A game on a system you have no ROM for (for example Dr. Mario on NES when you only have the Game Boy version) no longer takes the box art from the same title on another system. It looks only in that system's ES-DE media, then ScreenScraper, then LaunchBox.
- ScreenScraper no longer returns the same title from another system (the Game Boy Dr. Mario for the NES one). It returns nothing instead, so the next source is used.
- Opening another app such as Chrome or Files on the top screen after you start a game no longer brings the art screen back over it a few seconds later. The art still comes back when the game closes to the home screen or to your frontend.

## v1.1.4

### Added
- ScreenScraper: games are now looked up on ScreenScraper as you browse, with no ES-DE needed. It supplies the game's description, box art for games RetroAchievements doesn't list, and top-screen fan art. It comes after your own ES-DE media and before LaunchBox, and what it finds is saved on your device, so a game is only asked for once. It works through the app's own service, so there is nothing to set up. Fetch game art in the menu uses it too.

### Changed
- New Nintendo, Playstation and Xbox logos for the themes.
- The Game Log Tracker logo in the Retro theme is bigger, so it looks as large as the console logos.
- Game profile box art now comes from your ES-DE media first, then ScreenScraper, then LaunchBox, then RetroAchievements.
- Game Details description now comes from your ES-DE gamelist, then ScreenScraper, then LaunchBox, then IGDB.
- Top-screen fan art now comes from your ES-DE media first, then ScreenScraper, then SteamGridDB (with a key), then LaunchBox.

## v1.1.3

### Added
- Themes: Display Options, Theme lets you switch the look of the whole app, and the top screen, between Retro (the current look and the default), Nintendo, Playstation and Xbox. Each changes the colours, the font and the shape of buttons and cards, and the header logo becomes the console's logo. Xbox uses a true black background with the green of the Xbox logo. The logos live in the new logos folder, with the app logo.
- Start-up animation: when you press Play, old-TV static with a soft crackle and "GAME STARTING" plays for a second while the emulator opens, then goes straight into the game. On two screens it plays on the top screen, and on both screens for a game that uses both. On a single screen it covers the launcher. Turn it off in Display Options, Start-up animation.
- Playtime for games RetroAchievements doesn't have: the launcher counts how long the game is on screen and shows it as Playtime in the game's profile. It needs Usage access, the same as the top-screen game watcher.
- Games that aren't on RetroAchievements, or have no achievements, now move into the Game Library when you play them and show in Recently played, with their playtime.
- Arcade games: the cryptic ROM names (like "sfa3") are matched to their real titles, so they show Play instead of "not on this device".
- Time to beat and time to 100% for games RetroAchievements doesn't know, in Game Details, from IGDB.
- Alternative names from IGDB help match ROM files, so a game with a regional or alternate title still finds its ROM for Play.
- Social: each person in the list shows how many achievements they have in their last game. Their profile shows their points for the mode you are in (casual or hardcore) and a new "Recently beaten or mastered" list.

### Changed
- All emulators now open on the top screen, including Nintendo DS games (Watermelon DS, Azahar), so they no longer launch on the wrong screen.
- In Game Library and Backlog, All stays pinned at the left of the console row while the other consoles scroll beside it, with the first console right next to it.
- The tabs (Last Played, Game Library, Backlog, Beaten) have more room, so the controller's square no longer covers the words.
- In a game profile, Up and Down on the controller follow the left edge (Play, then Play port, and so on) instead of the buttons beside them.
- The Display menu now opens on the selected display, and you move down from there to the other settings.
- Game profile box art now comes from your ES-DE media first, then LaunchBox, then RetroAchievements. For games RA doesn't list, SteamGridDB is used only as a last resort. The picture is remembered, so a game opens with its better art straight away.
- Game Details description now comes from your ES-DE gamelist (the description ES-DE scraped), then LaunchBox, then IGDB.
- RAWG is gone completely. Review scores, the Add a game search for games RA doesn't list, backlog art and descriptions now all use IGDB, and the RAWG key box in setup is removed. Games you added earlier are kept.
- Add a game waits longer for a search and tries twice if it is slow.
- Game Details opens faster: playtime and times show straight away, and the description fills in when it arrives.
- On a single-screen device (or with the single-screen setting on), LaunchBox fan art and the miximages made from it are no longer downloaded, since only the top screen uses them.
- Social opens a person's details only when you tap them, and the recent unlocks list is shorter (5).
- Setup: the system list now shows "Scanning ROMs..." while the ROM scan is still running, instead of listing every system on a fresh install.
- The note under Download manual ("From Games Database. Saved on this device...") is gone.

### Fixed
- A game whose name ends in a minus number, like "Super Mario Bros. -2", is no longer mixed up with the plain game ("Super Mario Bros. 2"), so each gets its own description and box art from LaunchBox.
- Non-RA games with ES-DE box art showed a screenshot instead of the box art. They now use the ES-DE box art.
- A rating lookup that failed is no longer remembered, so the badge tries again instead of staying empty.

## v1.1.2

### Added
- Android ports: when a game has a native Android port, its profile offers "Download and Install the Android Port". Once installed, the same button becomes "Play installed Android port" and opens it on the top screen. The list of ports comes from two community catalogues. A port is shown only if it has an Android build and your device can run it. If a game has more than one, each is named on its button.
- Prepare ROM button beside the port button: unzips the game's ROM (and turns CHD, RVZ and other disc formats into plain files, and N64 files into .z64) and saves it to Downloads, in "Roms for Ports", ready to pick inside the port.
- Display Options, Game view: choose List View (the default) or Tile View for the Game Library and Backlog. Tile View shows the Last Played style tiles, with the three most recent first and the rest A-Z, and you can set 3, 4 or 5 tiles per row.

### Changed
- Easier navigation: the tabs, console row, search bar and column headings now stay in place while the list scrolls, and the controller moves through them more naturally.
- Console chips no longer show a name cut in half at the edge, and the console you are on is always in view, including the last one.
- Pull to refresh needs a shorter pull, starts only near the top edge, and its bar is smaller.

## v1.1.1

### Added
- New emulators: DuckStation (new) for PlayStation, Vita3K+ for PS Vita, aPS3e for PS3 and Flycast for Dreamcast.

### Changed
- Faster start-up: the Last Played tab loads its playtime first and is usable straight away. The rest of the library loads in the background, and the library list is redrawn only when you open it.

## v1.1.0

### Fixed
- Leftover cache files from earlier versions (guide archive indexes and auto-fetched cheats, one small file each) are now moved into the database file on start, so the data folder no longer fills up with them. Auto-fetched cheats are now kept in the database too.

## v1.0.9

### Added
- ARMSX3 (PS3) and XenDroid (Xbox 360) emulators, with PS3 and Xbox 360 systems.
- Dolphin CS as an emulator choice for GameCube and Wii.

### Changed
- ROM hacks no longer show the original game's description. They show "Hack" and a "Click here for details" link to the hack's page on RomHacking.net.
- A cartridge ROM you pick for the backlog is now matched to its RetroAchievements game by its file hash first, whatever the file is called, then by name. Play starts the file you picked.
- Setup, Your Emulators: the page now lists only the systems you have ROMs for, each with its installed emulators and RetroArch cores. When the app can see which cores you have installed, it lists just those. Otherwise it lists every core RetroArch has for that system, hack folders included. RetroArch counts as an emulator, and installed and not installed emulators sit in their own dropdowns.
- Setup: "Tracker size" is now "Display size". A single-screen device still gets the screens page, with a note that you are on one screen and the Display size option.
- Setup no longer asks about using existing pictures or LaunchBox art. On a dual-screen device both are turned on, and on a single-screen device both are turned off, since the art is only for the top screen. This also resets your earlier choice once, on the first start of this version.
- Exported backups no longer include your RetroAchievements and RAWG keys.
- Improved efficiency and startup time by moving game data into a database file.

### Fixed
- A game could start a different game with a similar name, such as Kirby's Dream Land for Kirby's Pinball Land. Titles now only match when the words that differ are things like a version or region. A game added from a ROM you picked also starts that exact file.
- The setup wizard no longer loses what you entered when you leave the app to look up a key and come back.
- Coming back to the app while the setup wizard was open could leave a "Setup is open" screen. It now brings the wizard back.
- The setup wizard's emulator page could hang or load slowly. It now looks for emulators in the background.
- The menu button no longer sits under the clock and battery hearts when they are on.

## v1.0.8

### Changed
- Game Library now labels its two groups. The three games you played most recently sit under a gold RECENTLY PLAYED heading, and the rest are under ALL GAMES A–Z, so they are no longer mixed together.

## v1.0.7

### Added
- Live achievement updates. While a game you started from the app is running, the open game profile checks RetroAchievements about once a minute. When you unlock something, the progress numbers and the Achievements and Beaten Achievements lists update, without reloading the rest of the profile. It only checks while the tracker is on screen, and needs Usage access.
- Reorder and rename the console tabs. Hold a tab in Game Library or Backlog to start, then drag a tab to move it, tap it to rename it, and press the teal OK button to finish. Game Library and Backlog share one order, and Beaten uses your names. Your order and names are remembered.
- Use one screen only. On a two-screen device, the Your screens step of the setup wizard has a checkbox to run the app on just the top or the bottom screen, with the tracker and the game art together. Games and apps still open on the other screen.

### Changed
- Games now move out of the Backlog when you press Play, instead of after the game closes. Games on RetroAchievements move to the Library, and games RetroAchievements doesn't list get Now Playing ticked, so they move too.
- The tabs are now in the order Last Played, Game Library, Backlog, Beaten, Apps. Beaten by Year is now called Beaten.
- On the controller, the tab buttons and the console buttons wrap around. Going past the last one returns to the first, and going back from the first goes to the last.
- The console tabs in Game Library and Backlog no longer show a game count. The count beside the heading now reads, for example, (35 games), in bold gold. Apps shows (88 Apps).
- Headings are bold, as are the years in Beaten. Hide beaten is now Hide Beaten, and Exit app is now Close App.
- The update prompt is shorter. It shows the new version and points you to GitHub or Discord for details, instead of repeating the release notes.

## v1.0.6

### Added
- Choose which fan art to use for a game. Swipe left or right on the top screen to change it. A small counter in the title bar, for example 1 / 5, shows which one you're on, and it appears briefly when you swipe or when more fan art has finished downloading. When you open a game's profile, the app now also downloads fan art from SteamGridDB and LaunchBox, even if ES-DE already has one, so you have more to pick from. Your choice is remembered.
- An Apps tab next to Backlog lists the apps installed on your device, so you can open them from the launcher. Tap the star on an app to add it to your favourites, which is what the tab shows by default. All apps shows everything, and the search box finds an app by name. On two screens, apps open on the top screen by default. Hold an app to choose the top or bottom screen for it, and your choice is remembered.
- A controller button next to Play on this device lets you choose the emulator for that one game only. For example, run one game in the 32-bit RetroArch while the rest use the 64-bit one. Pick Default to go back to the system's emulator.
- Multi-disc games now show as one entry in the backlog and library. In RetroArch the game's .m3u playlist is used. If there isn't one, the first time you play it the app offers to create the .m3u for you, or to play disc 1 only.
- Standalone emulators, such as Dolphin and DuckStation, can't read .m3u playlists, so for a multi-disc game they ask which disc to start.
- Game descriptions fall back to LaunchBox when no other source has one.

### Changed
- The Overview tab is now called Last Played, since that is what it shows.
- Start-up is faster. The app no longer searches your ES-DE media folders for every game when it opens. A game's art is looked up when you open its profile and then saved, so it isn't searched for again. Fetch game art is now the only thing that re-checks every game.
- Only one section is open at a time in a game profile. Opening ROM Hacks closes Game Guide, for example.
- Only one section is open at a time in the hamburger menu, and the section you open scrolls to the top so you can see all of it.
- Social now fills the whole bottom screen instead of a small window, so it is easier to read.
- Guide search no longer runs while you type. Type the full word, then tap the new → button beside the search box.
- Manuals no longer have a Save PDF button, since the PDF is already saved in your storage folder.

### Fixed
- A game with no ROM on the device now shows "Not located on this device" in place of Play on this device.
- In a game profile, Back now closes the open section first (achievements, guides, ROM hacks and so on). Pressing it again closes the profile.
- Picking any disc of a multi-disc game for the backlog adds the whole game once, using its .m3u playlist if there is one, instead of one entry per disc.
- Picking a ROM file for the backlog now opens the file chooser in your ROMs folder instead of the last place you browsed.
- Refreshing a game profile now keeps your place on the page, and the controller highlight stays where it was instead of jumping back to Play on this device.
- Searching for a short word in a long guide no longer freezes the app. It stops at 400 matches and only highlights the ones near the one you're on.

## v1.0.5

### Added
- NetherSX2 is now on the list of PS2 emulators.

### Changed
- The setup wizard is simpler. Daijishō has been removed as a front end choice, because its media folder is buried in the Android data folders and can't be accessed. Choose None / something else unless you have already scraped ES-DE media.
- Confirmed that N64 games launch in the Mupen64 AE RetroAchievements fork.

### Fixed
- The Android security prompt about the app being built for an older version of Android no longer appears when installing on newer devices.

## v1.0.0 - v1.0.4

### Added
- Initial release. Install the latest APK from Releases to get started.
- These first four releases contain all the changes to get it ready for public release. That includes testing to make sure it's equal to the Game Log Tracker PWA version, game launching, setup wizard testing, automatic updates, and more...

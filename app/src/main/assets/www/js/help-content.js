// The words of the Help guide. Help (help.js) shows them in the app, and the same file builds the web version
// (tools/build_help_page.py), so there is only one copy to keep up to date.
//
// Each chapter is a list of sections. A section's html can use:
//   <span class="hk">B</span>       a face button (round)        <span class="hk sh">L1</span>  a shoulder or other button
//   <div class="hp-tip">...</div>    a Tip box                    <div class="hp-note">...</div> a Note box
//   <table class="hp-keys">          a button table (first column buttons, second what they do)
//   <div data-diagram="thor"></div>  the drawing of the controller
window.HELP_GUIDE = {
  // One more each time the guide describes something the released app doesn't have yet. The app ignores a copy from the
  // website with a lower number than its own (help.js).
  rev: 5,
  title: 'Game Log Tracker',
  subtitle: 'Instruction Booklet',
  chapters: [

  // ------------------------------------------------------------------------------------------------------------
  { id: 'start', title: 'Getting Started', sections: [
    { h: 'Welcome', html: `
      <p>Game Log Tracker is a game launcher and a RetroAchievements tracker in one. It's made for two-screen
      handhelds like the AYN Thor, and it works on one-screen devices too.</p>
      <p>Instead of browsing every ROM you own, you <b>pick the games you want to play</b>. You add a game to your
      <b>Backlog</b> and press Play. Once you've played it, it moves to your <b>Game Library</b>, where your
      achievements, playtime and progress are tracked.</p>
      <p>On a two-screen device the tracker sits on the bottom screen, and the top screen shows the game's fan art, its
      cartridge or disc, and the game itself once it starts.</p>` },
    { h: 'The setup wizard', html: `
      <figure class="hp-shot"><img src="help/img/setup-folders.webp" alt="Launcher Settings on two screens: the settings on top, and the highlighted one explained below" loading="lazy" decoding="async"><figcaption>Launcher Settings on two screens: the settings on top, and the highlighted one explained below</figcaption></figure>
      <p>The first time you open the app, a short setup wizard walks you through six steps. Everything can be changed
      later from the menu under <b>Launcher Settings</b>.</p>
      <ol>
        <li><b>Welcome:</b> allow file access, so the app can find your games and their artwork.</li>
        <li><b>Your accounts:</b> your RetroAchievements username and Web API key (the key is on your RetroAchievements
        settings page, and the wizard has a button that opens it). A SteamGridDB API key is optional. Without one, the
        free LaunchBox art is used.</li>
        <li><b>Your folders:</b> pick your frontend (ES-DE, or None / something else), the ES-DE data folder if you use
        ES-DE, the app data folder, and your ROM folders.</li>
        <li><b>Your Emulators:</b> choose the emulator for each system you have ROMs for. You can also add your own
        launch commands here.</li>
        <li><b>Your screens:</b> which screen is the top screen, whether to use one screen only, and the display size
        (Compact, Normal, Large or Extra large).</li>
        <li><b>Finish:</b> a summary of your choices. Tap Finish to start the tracker.</li>
      </ol>
      <div class="hp-tip">You can skip RetroAchievements in the wizard and connect later with the <b>Connect</b> button
      in the tracker.</div>` },
    { h: 'Setting up your ROM folders', html: `
      <p>Add the folder that holds one folder per system, like <code>gba</code>, <code>snes</code> and
      <code>psx</code>. Folders named in full, like "Game Boy Advance" or "PS1", are recognised too. You can also add a
      folder that holds only one console's games and pick that console for it.</p>
      <p>Arcade games go in <code>arcade</code> and Neo Geo games in <code>neogeo</code>. Their short arcade file
      names, like <code>neobombe.zip</code>, are turned into the game's title, so they're found without renaming.</p>
      <p>You can add more than one ROM folder (internal storage and an SD card, for example). When a game is in more
      than one folder, Play uses the first folder in the list, marked <b>used first</b>. To put
      another one first, remove that folder and add it again, which moves it to the end. Your files stay where they are.</p>
      <div class="hp-tip">Hold the Play button in a game's profile to play another ROM of the game, or to change which
      one Play starts for that game.</div>` },
    { h: 'ES-DE and other frontends', html: `
      <p>If you use ES-DE, choose its data folder (the one that contains <code>downloaded_media</code>). The launcher
      then uses the box art, fan art, cartridge pictures and descriptions you already scraped there.</p>
      <p>Without ES-DE, choose <b>None / something else</b>. Art comes from LaunchBox and ScreenScraper instead, and is
      fetched game by game as you browse, so nothing has to be downloaded all at once.</p>` },
    { h: 'Connecting RetroAchievements', html: `
      <p>Your username and <b>Web API key</b> let the tracker read your achievements, points and playtime. Enter them
      in the setup, or tap <b>Open Launcher Settings</b> in the tracker. The key is on the settings page of your
      RetroAchievements account. Copy it there, then press the <b>paste button</b> at the right of the Web API key box.
      The on-screen keys have the same button (<span class="hk sh">L2</span> on a controller).</p>
      <p>Press <b>Next</b> and the setup checks your login. It says who you're connected as, or whether it's the
      username or the key that's wrong.</p>
      <div class="hp-note">Your login and API keys stay on your device. They are never included in cloud sync or in
      exported backups.</div>` },
  ]},

  // ------------------------------------------------------------------------------------------------------------
  { id: 'controls', title: 'Controls', sections: [
    { h: 'The controller', html: `
      <div data-diagram="thor"></div>
      <p>Buttons in this booklet are named by the letters <b>printed on the device</b>:</p>
      <ul>
        <li><span class="hk">B</span> is the bottom button. It confirms.</li>
        <li><span class="hk">A</span> is the right button. It goes back.</li>
        <li><span class="hk">X</span> is the top button.</li>
        <li><span class="hk">Y</span> is the left button.</li>
      </ul>
      <div class="hp-note">Android itself names these the other way round. If you'd rather confirm with
      <span class="hk">A</span>, open the menu, then <b>Controller</b>, and switch on <b>Swap A and B</b>.</div>` },
    { h: 'Everywhere', html: `
      <table class="hp-keys">
        <tr><td><span class="hk sh">D-pad</span> <span class="hk sh">Left stick</span></td><td>Move the highlight. The first press only shows where the highlight is.</td></tr>
        <tr><td><span class="hk sh">Right stick</span></td><td>Scroll quickly. The further you push, the faster it goes.</td></tr>
        <tr><td><span class="hk">B</span></td><td>Confirm: open, press or pick what is highlighted</td></tr>
        <tr><td><span class="hk">A</span></td><td>Go back: close the window, panel or menu that is open</td></tr>
        <tr><td><span class="hk sh">Select</span></td><td>Open or close the menu</td></tr>
        <tr><td><span class="hk sh">L1</span> <span class="hk sh">R1</span> in the menu</td><td>Go to the previous or next section</td></tr>
        <tr><td><span class="hk sh">Start</span> + <span class="hk sh">Select</span> (hold 3 s)</td><td>Open safe mode</td></tr>
        <tr><td><span class="hk">Y</span></td><td>Refresh (the same as pulling down)</td></tr>
        <tr><td><span class="hk">X</span></td><td>Jump to the search box of the Library, Backlog, Ports or Apps tab. In a game's profile, Play.</td></tr>
        <tr><td><span class="hk sh">L1</span> <span class="hk sh">R1</span></td><td>Previous / next console (on the GotM tab, previous / next club)</td></tr>
        <tr><td><span class="hk sh">L2</span> <span class="hk sh">R2</span></td><td>Previous / next tab</td></tr>
      </table>
      
      <div class="hp-tip">Touching the screen hides the highlight. Press any direction to bring it back.</div>` },
    { h: 'Tabs and the console bar', html: `
      <table class="hp-keys">
        <tr><td><span class="hk sh">Left</span> <span class="hk sh">Right</span> on the tab headings</td><td>Switch tab straight away</td></tr>
        <tr><td><span class="hk sh">Left</span> <span class="hk sh">Right</span> on the console bar</td><td>Change console straight away</td></tr>
        <tr><td><span class="hk">B</span> on a console</td><td>Pick it and jump to its first game</td></tr>
        <tr><td>Hold <span class="hk">B</span> on a console</td><td>Open Arrange Consoles</td></tr>
        <tr><td><span class="hk">B</span> in Arrange Consoles</td><td>Pick up the highlighted console, or put it down</td></tr>
        <tr><td><span class="hk sh">Up</span> <span class="hk sh">Down</span> with a console picked up</td><td>Move it</td></tr>
        <tr><td><span class="hk">Y</span> in Arrange Consoles</td><td>Rename the highlighted console</td></tr>
        <tr><td><span class="hk">A</span> in Arrange Consoles</td><td>Put the console down, or close when none is picked up</td></tr>
      </table>
      <p>Tabs and consoles wrap around: going past the last one brings you back to the first.</p>` },
    { h: 'Game Library and Backlog', html: `
      <table class="hp-keys">
        <tr><td><span class="hk">X</span></td><td>Search your games (opens the keyboard)</td></tr>
        <tr><td><span class="hk">B</span> on a game</td><td>Open its profile</td></tr>
        <tr><td><span class="hk">B</span> on a column heading</td><td>Sort by that column (list view)</td></tr>
        <tr><td><span class="hk">A</span> in the search box</td><td>Close the keyboard</td></tr>
      </table>
      <p>In tile view, <span class="hk sh">Up</span> and <span class="hk sh">Down</span> stay in the same column, and
      <span class="hk sh">Left</span> and <span class="hk sh">Right</span> stay on the same row of games.</p>
      <p><b>One game per row:</b> pinch the Library or Backlog down to a single game per row. Then
      <span class="hk sh">Left</span> and <span class="hk sh">Right</span> go to the previous or next game, the top screen
      shows the highlighted game, and <span class="hk">X</span> starts it straight away.</p>` },
    { h: 'In a game profile', html: `
      <table class="hp-keys">
        <tr><td><span class="hk">X</span></td><td>Play the game</td></tr>
        <tr><td>Hold <span class="hk">B</span> on Play</td><td>Choose another ROM or a patched copy of the game, or change its default ROM</td></tr>
        <tr><td><span class="hk">A</span></td><td>Leave full screen first, then close the open section, then close the profile</td></tr>
        <tr><td><span class="hk">Y</span></td><td>Refresh the profile</td></tr>
      </table>
      <p>A profile opens with the highlight on <b>Play on this device</b>. In a full-screen section (Game Details or the
      achievements), the D-pad moves between that section's own buttons and the right stick scrolls it.</p>` },
    { h: 'Reading a game guide', html: `
      <table class="hp-keys">
        <tr><td><span class="hk sh">L2</span> <span class="hk sh">R2</span></td><td>Smaller / larger text</td></tr>
        <tr><td><span class="hk">X</span></td><td>Search the guide</td></tr>
        <tr><td><span class="hk">Y</span></td><td>Hide or show the menu for a full-screen read</td></tr>
        <tr><td><span class="hk sh">Right stick</span></td><td>Scroll</td></tr>
        <tr><td><span class="hk">A</span></td><td>Close search, bookmarks or the text panel, then the guide</td></tr>
      </table>` },
    { h: 'Reading a game manual', html: `
      <table class="hp-keys">
        <tr><td><span class="hk sh">L1</span> <span class="hk sh">R1</span></td><td>Page up / page down</td></tr>
        <tr><td><span class="hk sh">L2</span> <span class="hk sh">R2</span></td><td>Zoom out / zoom in</td></tr>
        <tr><td><span class="hk">A</span></td><td>Close the manual</td></tr>
      </table>` },
    { h: 'Choosing box art', html: `
      <table class="hp-keys">
        <tr><td><span class="hk sh">Left</span> <span class="hk sh">Right</span></td><td>Browse other covers for the game</td></tr>
        <tr><td><span class="hk">B</span></td><td>Use this one</td></tr>
        <tr><td><span class="hk">A</span></td><td>Close the viewer</td></tr>
      </table>` },
    { h: 'In this Help booklet', html: `
      <p>The booklet opens in the menu, a chapter at a time, on whichever screen the menu is on.</p>
      <table class="hp-keys">
        <tr><td><span class="hk">X</span></td><td>Search the booklet</td></tr>
        <tr><td><span class="hk sh">L1</span> <span class="hk sh">R1</span></td><td>Previous / next chapter</td></tr>
        <tr><td><span class="hk sh">L2</span> <span class="hk sh">R2</span></td><td>Smaller / larger text</td></tr>
        <tr><td><span class="hk sh">D-pad</span> or right stick</td><td>Scroll</td></tr>
        <tr><td><span class="hk">A</span></td><td>Back to the chapters, or clear the search</td></tr>
      </table>` },
    { h: 'Typing with the controller', html: `
      <p>Press <span class="hk">B</span> on any text box, or <span class="hk">X</span> to jump to a search box, and a
      keyboard opens across the bottom of the screen, in the colours of your theme. Tapping a text box still brings up
      Android's own keyboard, and you can tap the keys of this one too.</p>
      <table class="hp-keys">
        <tr><td><span class="hk sh">D-pad</span></td><td>Move between keys</td></tr>
        <tr><td><span class="hk">B</span></td><td>Type the highlighted key. Hold it on a letter for its accents, like the é in Pokémon: <span class="hk sh">Left</span> <span class="hk sh">Right</span> choose one and <span class="hk">B</span> types it.</td></tr>
        <tr><td><span class="hk">A</span></td><td>Delete a letter. With the box empty, close the keyboard.</td></tr>
        <tr><td><span class="hk">X</span></td><td>Space</td></tr>
        <tr><td><span class="hk">Y</span></td><td>Capitals on or off</td></tr>
        <tr><td><span class="hk sh">R2</span></td><td>Symbols, like / : @ #, on or off</td></tr>
        <tr><td><span class="hk sh">L1</span> <span class="hk sh">R1</span></td><td>Move the cursor</td></tr>
        <tr><td><span class="hk sh">Start</span></td><td>Search, or Done</td></tr>
      </table>
      <figure class="hp-shot"><img src="help/img/pad-keyboard.webp" alt="The controller keyboard, holding B on e for its accents" loading="lazy" decoding="async"><figcaption>The controller keyboard: holding <b>B</b> on e shows é è ê ë</figcaption></figure>
      <p>Press and hold a letter on the screen for its accents too. API keys show as dots on the keyboard.
      Date boxes keep Android's own date picker.</p>
      <div class="hp-tip">After a search, <span class="hk">A</span> clears it. On Add your game(s) the Search button turns into
      <b>Clear search</b>, which does the same.</div>` },
    { h: 'Touch gestures', html: `
      <table class="hp-keys">
        <tr><td>Pull down</td><td>Refresh your data (not the whole page)</td></tr>
        <tr><td>Swipe left or right on a profile</td><td>Close the profile</td></tr>
        <tr><td>Pinch on a tab</td><td>Change how many tiles fit in a row: game tiles 2 to 6 (or 1 in the Library and
        Backlog), the Beaten tab 2 to 10, and the Apps tab</td></tr>
        <tr><td>Pinch on achievement tiles</td><td>3 to 6 tiles in a row</td></tr>
        <tr><td colspan="2">A pinch never zooms the page itself. Guides have their own text size (L2/R2) and manuals
        their own zoom buttons.</td></tr>
        <tr><td>Hold a console</td><td>Open Arrange Consoles: drag a console up or down by its handle (or hold it for
        a moment first), tap the pencil to rename it, then tap Done</td></tr>
        <tr><td>Hold a Beaten tile</td><td>Show the game's title</td></tr>
        <tr><td>Hold an app</td><td>Choose which screen the app opens on</td></tr>
        <tr><td>Tap the top screen's fan art</td><td>Load every fan art picture for the game, then swipe to browse them</td></tr>
      </table>` },
  ]},

  // ------------------------------------------------------------------------------------------------------------
  { id: 'screens', title: 'The Screens', sections: [
    { h: 'The header and your profile', html: `
      <p>The top of the tracker shows your RetroAchievements profile: your points, the achievements you've unlocked and
      how many of your started games you've beaten. These follow the mode you're in (Casual or Hardcore).</p>
      <p>On devices without an Android status bar, the clock and a battery made of hearts sit at the top. You can turn
      them off in the menu, under <b>Display</b>.</p>
      <p>On a two-screen device the header is shown on the top screen while it shows no game art. The menu opens on the
      top screen, or on the bottom one while a game is running.</p>` },
    { h: 'Last Played', html: `
      <ul>
        <li><b>Currently playing:</b> the game you're playing (or last played) with RetroAchievements' live status for
        it. <b>Resume</b> takes you back into a running game, or starts it again.</li>
        <li><b>Recently played:</b> your latest games, newest first. A game started from the launcher jumps to the
        front straight away. While you play, its card checks for new unlocks every 15 seconds (every 5 while a game profile is open), and shows BEATEN or
        MASTERED as soon as you get there. Opened a game by mistake? Hold its card (or hold the confirm button on it)
        and choose <b>Remove</b>. It stays off the list until you play it again.</li>
        <li><b>Achievement Tracker:</b> points earned and achievements unlocked in the last 24 hours, 3 days, week and
        month, and in the current year.</li>
        <li><b>Recent unlocks:</b> your three newest achievements. <b>More</b> shows the rest.</li>
        <li><b>Retro Achievement of the Week:</b> RetroAchievements' achievement of the week, with whether you've earned
        it, and its game underneath. Pick the game to open its profile (it's added to your Backlog first if you don't
        have it).</li>
      </ul>` },
    { h: 'Game Library', html: `
      <p>Every game you've played. The search box, the <b>Hide Beaten</b> button and the game count sit at the top.</p>
      <p>In <b>List View</b>, tap a column heading to sort by it, and tap again to sort the other way. The Game column
      has a third tap that goes back to the usual order (your three most recently played games, then A to Z).</p>
      <figure class="hp-shot"><img src="help/img/library-list.webp" alt="The Game Library in List View, with All chosen on the console bar" loading="lazy" decoding="async"><figcaption>The Game Library in List View, with All chosen on the console bar</figcaption></figure>
      <p>In <b>Tile View</b> the games show as cartridges and discs, or as covers. This is how the app starts out. To change
      it, use <b>Game Library View</b> and <b>Tile Display</b> in the menu's <b>Display</b> section.</p>
      <figure class="hp-shot"><img src="help/img/library-tiles.webp" alt="Tile View with Cart view: each game shows its real cartridge" loading="lazy" decoding="async"><figcaption>Tile View with Cart view: each game shows its real cartridge</figcaption></figure>` },
    { h: 'Backlog', html: `
      <figure class="hp-shot"><img src="help/img/backlog.webp" alt="The Backlog in Tile View, with Cart view" loading="lazy" decoding="async"><figcaption>The Backlog in Tile View, with Cart view</figcaption></figure>
      <p>The games you've added but haven't played yet. Use <b>+ Add game</b> to add more
      (see <a href="#hp-adding">Adding and Tracking Games</a>). Play a game and it moves to the Game Library by itself.</p>` },
    { h: 'Beaten', html: `
      <figure class="hp-shot"><img src="help/img/beaten.webp" alt="The Beaten tab: every game you beat this year" loading="lazy" decoding="async"><figcaption>The Beaten tab: every game you beat this year</figcaption></figure>
      <p>Every game you've beaten, grouped by year. Mastered games get a <b>Mastered</b> pill. Hold a cover to see the
      game's title, and pinch to fit more covers in a row.</p>
      <p>A teal <b>*</b> on a cover (and after the title in the Game Library) means the set was <b>revised</b>:
      RetroAchievements added achievements after you beat or mastered it. Your award stays, and the game's profile
      says how many are new. The app checks every game you've beaten once in the background, then again only when
      its set changes.</p>` },
    { h: 'GotM', html: `
      <p>Game of the Month clubs: a tab for each club (Gin649's GotM, PRGC, RH GotX and Club Retro) with the games
      it's playing, when each ends, and a pill for where you are with it: Backlog, In progress, Beaten or Mastered.
      Pick a game to open its profile. One you don't have shows <b>+ Backlog</b> and is added first, including picks
      that aren't on RetroAchievements (mark those Now Playing and beaten in their profile). The club's join link opens
      in the Discord app.</p>` },
    { h: 'Ports', html: `
      <figure class="hp-shot"><img src="help/img/ports.webp" alt="Ports Installed: a teal ↑ means an update is out, and RA marks ports with RetroAchievements" loading="lazy" decoding="async"><figcaption>Ports Installed: a teal ↑ means an update is out, and RA marks ports with RetroAchievements</figcaption></figure>
      <p>Every Android port the app knows about, on devices where the launcher runs. <b>All Ports</b> lists them all,
      with the ones you have installed at the end, and <b>Ports Installed</b> only the ones on your device, each with
      how many there are. At the far right, <b>RA</b> shows only ports with RetroAchievements and <b>ROM</b> only ports
      of games whose ROM is on your device for that system (some ports need the ROM to set up). They turn gold when
      on. Use either or both, with either list. Search by game, port or console (like <b>Switch 2</b> or
      <b>N64</b>), then press Enter.</p>
      <p>A port shows when it has an Android build to download, from any of its recent releases (a port whose latest
      update was for PC only still shows). The list is checked every day, so new ports appear on their own. A gold
      <b>New</b> badge before a title marks a port added in the last week.</p>
      <p>The <b>Sort</b> button changes the order each time you press it: <b>A–Z</b> by game, <b>Newest</b> (most
      recently added to the list), <b>Updated</b> (newest Android build) or <b>Popular</b> (most downloaded, counted
      every day). Installed ports stay at the end of All Ports whichever you pick.</p>
      <p>A green <b>✓</b> before a title means the port is installed, and the gold <b>RA</b> badge that it has
      RetroAchievements. <b>Download</b> installs a port. On an installed port, <b>▶</b> opens the game's profile
      and starts the port from there, so its playtime and achievements are tracked. <b>Game profile</b> opens the
      profile without starting it. The <b>↑</b> button turns teal when a newer version is out: press it to update.
      Tap a port's name to open its GitHub page and read what it is (two ports can share a name).</p>
      <p>With the controller, a row starts on its buttons. <span class="hk sh">Left</span> and
      <span class="hk sh">Right</span> move along the row (to the name for its GitHub page), and along the filters
      to <b>RA</b> and <b>ROM</b>.</p>
      <p>Ports you install don't show on the Apps tab: they're played from their game's profile or the Ports tab.</p>` },
    { h: 'Apps', html: `
      <figure class="hp-shot"><img src="help/img/apps.webp" alt="The Apps tab showing your Favourites" loading="lazy" decoding="async"><figcaption>The Apps tab showing your Favourites</figcaption></figure>
      <p>Your installed Android apps, on devices where the launcher runs. Tap the star on an app to keep it in your
      <b>Favourites</b>, which show by default. <b>All apps</b> shows everything.</p>
      <p>Apps open on the top screen when there are two. Hold an app to choose its screen, and the choice is remembered.
      While a game is running, apps open on the bottom screen instead.</p>` },
    { h: 'The console bar', html: `
      <p>The Library, Backlog and Beaten tabs share a console bar for showing one system at a time. The <b>L</b> and
      <b>R</b> at its ends are the shoulder buttons that change console; you can tap them too.</p>
      <p>Hold a console to open <b>Arrange Consoles</b>, one full-screen list of every console in your Library and
      Backlog (a console that is only in one of them says so). Drag one up
      or down to move it (the dotted handle on the left picks it up straight away) and tap the pencil to rename it.
      With a controller, <b>B</b> picks the highlighted console up and puts it down, <b>Up</b> and <b>Down</b> move
      it and <b>Y</b> renames it. Each move is saved straight away and the same order is used on both tabs, so a
      console keeps its place when its first game is added to the other tab. The Beaten tab keeps its consoles in
      order of games beaten.</p>
      <p>RetroAchievements lists Neo Geo games under Arcade, but here they get a <b>Neo Geo</b> console of their own,
      right after Arcade until you move it. Everything else about them, such as achievements and Play, still treats
      them as Arcade games.</p>` },
    { h: 'The top screen', html: `
      <figure class="hp-shot"><img src="help/img/top-screen.webp" alt="The top screen with fan art and the floating cartridge" loading="lazy" decoding="async"><figcaption>The top screen with fan art and the floating cartridge</figcaption></figure>
      <p>While you browse, the top screen shows the open game's <b>fan art</b>. Tap it to load every fan art picture
      for the game and swipe to choose one. When you leave the game, the picture on show is kept and the rest are
      deleted to save space.</p>
      <p>With a profile open, the game's <b>cartridge or disc floats</b> in the corner. When you press Play it goes in,
      an old TV switches on, the console's own boot screen plays with its start-up sound, and the game starts.
      <b>Game Start Animation</b> in the menu, under <b>Display</b>, turns that off.</p>` },
  ]},

  // ------------------------------------------------------------------------------------------------------------
  { id: 'profile', title: 'Game Profiles', sections: [
    { h: 'What a profile shows', html: `
      <figure class="hp-shot"><img src="help/img/profile.webp" alt="A game profile: the cover with its review score, and beside it the status, progress, playtime and details" loading="lazy" decoding="async"><figcaption>A game profile: everything you'd want in a screenshot fits on one screen</figcaption></figure>
      <p>Tap any game to open its profile. The cover is on the left, with its review score. Beside it are the title
      and console, the status (<b>BEATEN</b> or <b>MASTERED</b> with the date, or <b>IN PROGRESS</b>), your
      achievements and playtime, then the genre, release date and publisher. It all fits on the bottom screen, so a
      screenshot of a game you've just beaten shows the lot. A wide cover (like most SNES and N64 boxes) is shown
      larger, with the title and status beside it and the rest underneath. A long title gets smaller to fit rather
      than breaking a word. Tap <b>⟳</b> in the playtime card to check it again with
      RetroAchievements.</p>
      <p>While a game started from the launcher is running, the open profile checks for new achievements every 10
      seconds, and the playtime keeps counting up.</p>` },
    { h: 'Play on this device', html: `
      <figure class="hp-shot"><img src="help/img/profile-play.webp" alt="Play in RetroArch, the arrow to change emulator, and the Controls button" loading="lazy" decoding="async"><figcaption>Play names the emulator. The arrow changes it; the controller opens Controls.</figcaption></figure>
      <p><b>Play</b> starts the game in its emulator, on the top screen, and names the emulator it uses. If the game isn't found in
      your ROM folders, the button says <b>Not located on this device</b>. The app also tries the game's other
      regional names before it gives up. If you've set up your PC, <b>Get from PC</b> copies the game over (see
      <a href="#hp-pc">Games from Your PC</a>).</p>
      <ul>
        <li><b>More than one ROM</b> of the same game (another region or version, or a patched copy)?
        <b>Hold Play</b> to see them all. Pick one to play it just this once, or use <b>Change the default ROM</b> to
        choose the one Play always starts. <b>Let the app choose</b> puts it back. Most emulators keep saves for each ROM
        file, so another ROM usually starts without your current save. ROM hacks are games of their own, so they aren't listed.</li>
        <li>For <b>multi-disc games</b> the app asks which disc to start, or offers a playlist (.m3u) so the emulator can
        switch discs during the game.</li>
        <li>The <b>arrow</b> on the end of Play chooses another emulator for this game only. Other games keep the
        system's setting.</li>
        <li>The picture of the console's <b>controller</b> beside Play opens its controls (see Controls, below).</li>
        <li>While the game runs, its <b>Currently playing</b> status from RetroAchievements shows above Play.</li>
        <li>For RetroArch games, a <b>BIOS line</b> shows when the core needs a BIOS it can't start without and it
        isn't in RetroArch's system folder (beside your saves folder) or a folder called <b>bios</b> near the top of
        your storage or beside your ROM folders. It also says when the file is there but isn't a known good copy.
        Checked for PlayStation (Beetle PSX, SwanStation), Sega CD, Saturn (Beetle Saturn), PC Engine CD, Famicom
        Disk System, Atari Lynx, 3DO and Neo Geo (FinalBurn Neo). When no such folder is found, nothing shows.</li>
      </ul>` },
    { h: 'Controls', html: `
      <p>The controller beside Play opens a drawing of the console's own controller, with a line from each of its
      buttons to the button on your handheld that presses it in the emulator the game plays in.</p>
      <ul>
        <li><b>Current Controls</b> means the emulator's own settings were read, so any buttons you changed are
        shown. <b>Default Controls</b> means they couldn't be read, so you see the buttons the emulator starts
        with. The emulator, and the RetroArch core, are named under the title.</li>
        <li>A <b>gold ring</b> marks a button changed for this game only.</li>
        <li>Your handheld's <b>unused buttons</b> are listed at the bottom.</li>
        <li>For the <b>Wii</b>, tabs switch between the Nunchuk, the Classic Controller, the Wii Remote and the
        Remote held sideways. It opens on the one the emulator is set to.</li>
      </ul>
      <p>RetroArch, Joey64, PPSSPP and Azahar are found by themselves. <b>Dolphin</b>, <b>Eden</b>, <b>Cemu</b>,
      <b>WatermelonU</b> and <b>Vita3K</b> keep their settings where other apps can't look, but share that folder in Android's folder
      picker: press <b>Choose folder</b> on the card and pick the emulator's own folder once. Other emulators can't
      be read, so their card shows Default Controls.</p>
      <p><b>Options</b>, beside the emulator's name, says which folder was read and what was found there. It also
      lets you choose another folder or disconnect it, and swap A/B and X/Y on the card if they look the wrong way
      round. The swap only changes the card, not the emulator.</p>
      <p><b>Hotkeys</b>, beside Options, shows the emulator's shortcuts over the drawing: Close Emulator, Save
      State, Load State, Rewind, Fast Forward and FPS Toggle, then any others that have a button. When the
      emulator uses a hold button first, the panel starts with it ("Hold Select, then press"). It shows for Joey64
      and PPSSPP. RetroArch keeps its hotkeys where other apps can't read them, so it has no Hotkeys button.</p>
      <p>Arcade games have no controls card, since every cabinet was different. Neo Geo games do, as they all use
      the same four buttons.</p>` },
    { h: 'ROM check', html: `
      <p>For cartridge and arcade games, and PlayStation, PS2 and PSP discs, a note appears under Play when your ROM isn't a version RetroAchievements
      supports, which means achievements won't unlock. It lists the versions that are supported, or which of your
      other copies to pick instead (hold Play to choose it). When RetroAchievements has a patch for the game, a
      button takes you to <b>ROM Hacks</b> to fix your copy. Nothing shows when your ROM is fine.</p>
      <p>The app keeps RetroAchievements' list of supported ROMs on your device and refreshes it once a day, so the
      check is quick and works without internet. For PlayStation, PS2 and PSP, ISO, BIN/CUE, CSO and CHD files are
      all checked. The first time a CHD is checked takes a few seconds; after that it's remembered.</p>` },
    { h: 'Set in Development and revised sets', html: `
      <p>A game with no achievements yet shows a <b>Set in Development</b> badge when someone on RetroAchievements is
      making a set for it. Tap it to see who's making it, when they started and how long their claim runs.</p>
      <p>When achievements are added to a set after you've beaten or mastered it, a teal note under the title says how
      many are new. Your award stays.</p>` },
    { h: 'Android Ports Available', html: `
      <figure class="hp-shot"><img src="help/img/ports-profile.webp" alt="An installed Android port in a game profile, with its RetroAchievements line" loading="lazy" decoding="async"><figcaption>An installed Android port in a game profile, with its RetroAchievements line</figcaption></figure>
      <p>Some games have a native Android version (a recompilation or a reimplementation). When one can run on your
      device, the profile has an <b>Android Ports Available</b> section. Open it to download and play the port. When a
      newer version of an installed port is out, an <b>Update available</b> button appears. You can also find, install
      and play ports from the <b>Ports</b> tab. With Game Start Animation on, a port starts like a game: the boot
      screen of the console the game came from plays on the top screen, with a PORT tag.</p>
      <p>Each port says whether it has <b>RetroAchievements</b>. A port with RetroAchievements unlocks achievements
      in the original game's set, in casual only (RetroAchievements' rule for ports). In hardcore view the port says
      that new unlocks won't count toward hardcore.</p>
      <p>Most ports need your own copy of the game, as a plain file of the exact version they were made from. The
      <b>ROM</b> button beside a port's Play opens <b>Set up ROM</b>: it unzips your ROM (or turns a .chd back into the
      disc files) into a <b>Roms for Ports</b> folder in your GameLogTracker folder, or in Downloads when other apps can't
      reach that folder, and checks it's a version the port works with. Pick that file inside the port the first time.
      The button shows a tick once it's done; open it again to remove the copy, which also happens when the port is
      uninstalled. If it's the wrong version, use <b>Pick another ROM</b>.</p>
      <p>When a port with RetroAchievements comes out for one of your games, its profile shows a <b>NEW</b> line under
      Play for a week, with <b>See port</b> to open the section. It goes away once you've opened it. In Library and
      Backlog the game has a small gold dot (on its cover, or after its name in list view) until you open it.</p>
      <p>A port belongs to one system's version of a game, the same way RetroAchievements has a set for each. A port
      of the N64 game shows in your N64 profile. In the profile for another version (Ocarina of Time 3D, say) it shows
      under <b>Port of the N64 version</b>, and installing or playing it from there goes to the N64 game.</p>
      <p>Installing a port adds its game to your Backlog if you don't have it yet: as the RetroAchievements game when
      RetroAchievements has it, otherwise as a game on the port's system (PC, Xbox, PlayStation and so on). Playing
      the port moves the game to your Library, the same as Play does.</p>` },
    { h: 'Review score', html: `
      <p>The badge on the cover is an average review score from IGDB (critics and players), ScreenScraper, LaunchBox
      and, for PC games, Steam. Tap it to see each source's score and number of votes, with a <b>Look up again</b>
      button. A <b>*</b> means the score is based on only a few reviews.</p>` },
    { h: 'Choosing box art', html: `
      <p>Tap the cover to see it full screen. Swipe left or right (or use the arrows) to browse other covers for the
      game, then press <b>Use this one</b>. <b>Automatic</b> goes back to the app's own choice. Covers from other
      regions are listed too.</p>` },
    { h: 'Achievements', html: `
      <p><b>View Achievements</b> lists every achievement in the game, unlocked or not.</p>
      <ul>
        <li><b>Reorder</b> puts them in your own order (<b>Reset order</b> undoes it).</li>
        <li>The <b>magnifying glass</b> next to Reorder searches the list. Type a word and press <b>Search</b> (or
        <b>Start</b> on the controller keyboard) to show only the achievements whose name or description matches. The
        <b>X</b> brings back the full list. Beaten Achievements has one too.</li>
        <li>The button next to Reorder switches to <b>tiles</b>. Pinch to change how many fit in a row; at 3 per row
        each tile also shows its name and points. Tap a tile to see its name, unlock time and description. Unlocked
        tiles have a gold frame for hardcore and teal for casual.</li>
        <li>The <b>expand icon</b> on the section's bar fills the screen with it. Game Details and View Beaten
        Achievements have one too.</li>
      </ul>
      
      <figure class="hp-shot"><img src="help/img/achievements.webp" alt="Achievements in tile view, full screen" loading="lazy" decoding="async"><figcaption>Achievements in tile view, full screen</figcaption></figure>
      <p><b>View Beaten Achievements</b> shows the ones that count towards beating the game. <b>Subsets</b> lists any
      extra achievement sets for the game.</p>` },
    { h: 'Game Details', html: `
      <figure class="hp-shot"><img src="help/img/game-details.webp" alt="Game Details, full screen" loading="lazy" decoding="async"><figcaption>Game Details, full screen: the title as a marquee, then the details, reviews on other consoles and the series</figcaption></figure>
      <p>Everything about the game, top to bottom:</p>
      <ul>
        <li><b>The box art and facts:</b> genre, game modes (single player, co-op, side view…), developer, publisher, and when
        it came out in each region (NA, EU, JP).</li>
        <li><b>On RetroAchievements:</b> how many people have played it, and how many beat and mastered it.</li>
        <li><b>Average playtime:</b> other players' time to beat and to master, with your own times beside them.</li>
        <li><b>About:</b> the write-up (from ES-DE, ScreenScraper, LaunchBox or IGDB), a screenshot, and the game's
        <b>manual</b> when one can be found. Manuals open in a built-in viewer and are saved on the device.</li>
        <li><b>Reviews of the Game on Other Consoles:</b> closed until you open it, with the number of consoles on its
        bar. It loads 5 at a time; <b>See more</b> loads the next 5. Each console the game came out on has its review
        score. The best-reviewed version glows and says <b>BEST</b>, and a yellow <b>RA</b> badge means it has
        achievements on that console. <b>In Library</b> opens a version you already have; <b>+ Backlog</b> adds one
        you don't.</li>
        <li><b>Other games in the same series:</b> at the bottom, closed until you open it. Each game shows its console
        and year, with <b>In Library</b> or <b>+ Backlog</b> the same way.</li>
      </ul>
      <div class="hp-tip">Full screen, the game's title becomes a lit marquee across the top.</div>` },
    { h: 'Game Guide', html: `
      <figure class="hp-shot"><img src="help/img/guide.webp" alt="A text guide open in the reader" loading="lazy" decoding="async"><figcaption>A text guide open in the reader</figcaption></figure>
      <p>Finds text guides for the game from GameFAQs (through archive.org) and RetroAchievements' own guides. You can
      also import your own guide file (PDF, text or HTML), or find a walkthrough video on YouTube and paste its link
      to keep it with the game.</p>
      <p>The guide reader has <b>search</b>, <b>bookmarks</b>, and <b>Aa</b> for text size, font and theme. The menu
      can be hidden for a full-screen read.</p>
      <div class="hp-tip">Pick a monospace font in Aa to keep ASCII maps and tables lined up.</div>` },
    { h: 'Need Cheats? and Search YouTube', html: `
      <p><b>Need Cheats?</b> opens the game's cheats page on GameFAQs. <b>Search YouTube</b> looks the game up on
      YouTube.</p>` },
    { h: 'ROM Hacks', html: `
      <figure class="hp-shot"><img src="help/img/rom-hacks.webp" alt="The ROM Hacks section" loading="lazy" decoding="async"><figcaption>The ROM Hacks section</figcaption></figure>
      <p>Find patches for the game on RAPatches, or use your own patch file. BPS, IPS, UPS, PPF, APS and xdelta
      patches are supported, disc images included. The patched game is saved as a copy, so the original stays as it
      is. Hold Play to start a patched copy. A hack with its own entry on RetroAchievements is a separate game: add it to
      your Backlog and play it from there.</p>` },
    { h: 'Social', html: `
      <p>Under ROM Hacks, <b>Social</b> shows the people you follow on RetroAchievements and how far each is in this
      game, next to you, with a gold pill for a hardcore Beaten or Mastered and a teal one for casual, and the date.
      Friends who haven't played it are counted on one line. It only loads when you open it.</p>` },
    { h: 'Play log', html: `
      <p>For games on consoles with no emulator to count time (PlayStation 4 and 5, Xbox One, Xbox Series X|S,
      Nintendo Switch 2 and PC), open <b>Play log</b> and add each session by hand: the date played and the time in hours and minutes.
      The total becomes the game's playtime, and your newest session decides where it shows in Last Played.</p>
      <p>Don't add time you played from this app. An Android port, or a Switch 2 game played in Alpine, is counted for you
      and has its own line in the Play log.</p>` },
    { h: 'Save Manager', html: `
      <p>The last section of a game's profile looks after the game's <b>in-game save</b> (the one you make in the
      game's own menu). It works with <b>RetroArch</b>, <b>WatermelonDS</b>, <b>melonDS</b>, <b>Joey64</b>,
      <b>Azahar</b> (and Azahar RF), <b>PPSSPP</b> and <b>ARMSX2</b> (and ARMSX2 Nightly and NetherSX2). For RetroArch it also looks after the <b>auto save state</b> (the one RetroArch makes when you
      close a game with Auto Save State on, and loads when the game starts). Other save states are left alone.</p>
      <ul>
        <li><b>Back up</b> keeps a copy in GameLogTracker/Backup saves on the device, and in Google Drive when cloud sync
        is on. There's one backup per game; the one before it is kept as the <b>previous backup</b>.</li>
        <li><b>Share</b> sends the save to a friend through any app (Discord, email…).</li>
        <li><b>Import</b> puts a save into the emulator: from Google Drive (the newest is marked), this device, the
        previous backup, or a file someone shared with you. The save that was there is kept first. For RetroArch the
        save and auto save state come in together, or just the auto state if the backup has no save. A save brought
        in without an auto state moves the current auto state aside too, so the game starts from the imported save.</li>
        <li><b>Go back to old save</b> undoes the last import.</li>
        <li><b>Automatic backups:</b> each time you close a game, its save (and RetroArch's auto save state) is
        backed up if it changed. It's on by
        default and can be turned off in Launcher Settings.</li>
      </ul>
      <p>WatermelonDS and melonDS keep saves next to the game unless you chose a folder. For Joey64, choose the save
      folder you picked in Joey64. For Azahar, choose its user folder (the one with an <b>sdmc</b> folder in it);
      Save Manager reads each game's title ID from decrypted .3ds, .cci, .cxi and .cia files. For PPSSPP, choose its
      memory stick folder (the one with PSP/SAVEDATA in it). For ARMSX2, choose its memcards folder: Save Manager
      needs <b>folder memory cards</b>, which keep each game's saves apart (set it in ARMSX2's memory card settings).
      PSP and PS2 games are recognised by the ID inside the game file, so ISO, BIN/CUE, CSO, CHD and PBP files all
      work. Close the game before managing its saves.</p>
      <div class="hp-note">Emulators that keep saves in their own private app folder (Dolphin, DuckStation, Eden and
      others) can't be reached by other apps. Use the emulator's own export instead.</div>
      <div class="hp-note">RetroArch doesn't load save states in hardcore mode, so the auto save state is only used in
      softcore.</div>
      <div class="hp-note">Unlocking achievements with someone else's save goes against RetroAchievements rules.</div>` },
    { h: 'Games that are not on RetroAchievements', html: `
      <p>Games added from IGDB have a simpler profile. Tick <b>Now Playing</b> to move one to the Library, and
      <b>Mark as beaten</b> when you finish it. Beating it unticks Now Playing, and the game stays in your Library marked
      Beaten. Tick Now Playing again if you replay it. Unticking Now Playing on a game you haven't beaten moves it back
      to your Backlog. If the game is added to RetroAchievements later, use
      <b>Link to RetroAchievements</b> to connect it. Playtime before then is kept.</p>
      <p>Some games are listed on RetroAchievements but have no achievements yet (they show 0/? in their profile).
      Those get the same <b>Now Playing</b> and <b>Mark as beaten</b> switches. If RetroAchievements adds a set later,
      its own beat takes over, and the one you marked shows as a note in the profile.</p>` },
  ]},

  // ------------------------------------------------------------------------------------------------------------
  { id: 'adding', title: 'Adding and Tracking Games', sections: [
    { h: 'How games move through the app', html: `
      <ol>
        <li>Add a game to your <b>Backlog</b>.</li>
        <li>Open it and press <b>Play</b>.</li>
        <li>The game moves to your <b>Game Library</b> as soon as it starts.</li>
        <li>Beat it and it shows on the <b>Beaten</b> tab under that year.</li>
      </ol>
      <p>Games you play outside the launcher show up too, once RetroAchievements has your progress.</p>` },
    { h: 'Adding games', html: `
      <p>Go to <b>Backlog</b> and press <b>+ Add game</b>. The <b>Add your game(s)</b> screen fills the screen and has two
      ways to add games: search for them by title, or pick them from your ROM files.</p>
      <figure class="hp-shot"><img src="help/img/add-game.webp" alt="The Add your game(s) screen" loading="lazy" decoding="async"><figcaption>The Add your game(s) screen</figcaption></figure>
      <div class="hp-tip">Press <span class="hk">A</span> or the <b>✕</b> at the top right to leave without adding anything.</div>` },
    { h: 'Searching by title', html: `
      <ol>
        <li>Type the name of the game in <b>Game title</b>. Part of the name is enough: <i>chrono</i> finds every Chrono game.</li>
        <li>Under <b>Which console?</b> leave <b>Any console/system</b>, or choose one console to search only its games.</li>
        <li>Press <b>Search</b>. The results show right under the button, and the button becomes <b>Clear search</b>.</li>
      </ol>
      <p>You stay on this screen after adding a game, with your search still there, so you can add more. Each game
      you add is ticked and greyed out, and a message at the bottom says it went to your Backlog. When you're done,
      press <b>Clear search</b> (or <span class="hk">A</span>) to start a new search, or <b>✕</b> to leave.</p>
      <p><b>With Any console/system</b>, every game that matches is listed, on every console, including consoles
      RetroAchievements doesn't track. Each result has a console menu: choose the console you play it on, then press
      <b>+</b> to add it.</p>
      <figure class="hp-shot"><img src="help/img/add-game-search.webp" alt="Searching Any console/system: the RA tags mark games on RetroAchievements, and Chrono Cross has just been added" loading="lazy" decoding="async"><figcaption>Searching Any console/system: the RA tags mark games on RetroAchievements, and Chrono Cross has just been added</figcaption></figure>
      <ul>
        <li>A gold <b>RA</b> tag means the game is on RetroAchievements for the console chosen in its menu. It's added
        with its achievements, and the menu starts on that console for you.</li>
        <li>No tag means it isn't on RetroAchievements for that console. It's still added, as a game you track by hand
        (see <a href="#hp-profile">Games that are not on RetroAchievements</a>).</li>
        <li>The tag follows the menu: choose a different console and the tag shows or hides to match.</li>
      </ul>
      <p><b>With one console chosen</b>, you search RetroAchievements' own list for that console, with how many
      achievements each game has. Tick as many results as you like, then press <b>Add selected</b> to add them all at once.
      Games you already have are greyed out and marked <b>in Backlog</b> or <b>in Library</b>.</p>` },
    { h: 'Adding from your ROM files', html: `
      <p>Under <b>Add game(s) by ROM file</b>, add the games you already have in your ROMs folder. They go straight to
      your Backlog and are matched to RetroAchievements by the file itself, or by the title.</p>
      <p><b>Pick individual ROM files</b> opens a list of your ROMs:</p>
      <ol>
        <li>Your consoles are down the left, with how many games each has. Choose one, or press
        <span class="hk sh">L1</span> <span class="hk sh">R1</span> to move between them.</li>
        <li>Tap a game, or press <span class="hk">B</span> on it, to tick it. Tick as many as you like, on as many
        consoles as you like. A small gold number by a console shows how many you've ticked there.</li>
        <li>Press <b>Add to Backlog</b> at the bottom. It shows how many games you've ticked.</li>
      </ol>
      <figure class="hp-shot"><img src="help/img/add-game-pick.webp" alt="Pick ROM files: three SNES games and one NES game ticked" loading="lazy" decoding="async"><figcaption>Pick ROM files: three SNES games and one NES game ticked</figcaption></figure>
      <div class="hp-tip">Games you already have are greyed out and marked <b>in Backlog</b> or <b>in Library</b>, so nothing gets added twice.</div>
      <p><b>Add a whole console folder</b> lists your console folders with how many games each holds. Tap a folder,
      or press <span class="hk">B</span> on it, and every game in it goes to your Backlog. A message tells you how
      many were added.</p>
      <figure class="hp-shot"><img src="help/img/add-game-folder.webp" alt="Add a whole console folder: one tap adds them all" loading="lazy" decoding="async"><figcaption>Add a whole console folder: one tap adds them all</figcaption></figure>
      <div class="hp-note">A big folder takes a few seconds while each game is looked up on RetroAchievements. The
      button shows <b>Adding…</b> until it's done.</div>` },
    { h: 'Removing a game', html: `
      <p>Games you added by hand have a small <b>✕</b>. In a list it's at the end of the game's row (press
      <span class="hk sh">Right</span> on the game to reach it with the controller); on a tile it's for touch only.</p>` },
    { h: 'Casual and Hardcore', html: `
      <p>Open the menu, then <b>RetroAchievements</b>, and choose <b>Casual</b> or <b>Hardcore</b>. This
      changes which points, awards and unlocks the tracker shows. It doesn't change how your emulators run.</p>
      <p>Android ports can only unlock achievements in casual. So in hardcore view, a game you beat or mastered
      through a port still shows as <b>Beaten (casual)</b> or <b>Mastered (casual)</b> in teal, but it doesn't count
      toward your hardcore totals. Unlocks made while a port was running have a <b>PORT</b> tag in Recent unlocks.</p>` },
    { h: 'Playtime', html: `
      <p>For RetroAchievements games, playtime comes from RetroAchievements. For other games, the launcher counts the
      time the emulator is open itself. Consoles with no emulator use the Play log.</p>
      <p>Time in an Android port started from the app is counted too. A port with RetroAchievements reports its time
      to RetroAchievements, like an emulator. For a port without it, the app adds the time to the game's playtime, so
      the total is everything you've played.</p>` },
  ]},

  // ------------------------------------------------------------------------------------------------------------
  { id: 'pc', title: 'Games from Your PC', sections: [
    { h: 'How it works', html: `
      <p>Your whole collection doesn't have to fit on your device. Keep it on your PC, Mac or NAS, and copy a game over
      your home Wi-Fi when you want to play it. When a game isn't on your device but your PC has it, its profile shows
      <b>Get from PC</b> beside Play.</p>
      <p>You set this up once:</p>
      <ol>
        <li>Share your ROMs folder on the PC.</li>
        <li>Enter the PC's details in <b>Launcher Settings</b>.</li>
      </ol>
      <p>The PC needs one main folder with a folder for each system inside it, like <code>ROMs\\snes</code> and
      <code>ROMs\\psx</code>. Full names like "Super Nintendo" work too. Share the main folder, not the system folders.</p>
      <div class="hp-note">Your device and your PC have to be on the same home network, and the PC has to be on and awake
      while a game copies. The app only reads the shared folder. It never changes or deletes anything on your PC.</div>` },
    { h: 'Share the folder on Windows', html: `
      <p>These steps are for Windows 11. Windows 10 has the same settings, some under slightly different names.</p>
      <ol>
        <li><b>Share the folder.</b> Right-click your main ROMs folder and choose <b>Properties</b>. On the
        <b>Sharing</b> tab press <b>Advanced Sharing</b>, tick <b>Share this folder</b> and press <b>OK</b>. Write down
        the <b>Share name</b> shown there, such as <code>ROMs</code>.</li>
        <li><b>Make your network private.</b> Open Windows <b>Settings</b>, then <b>Network &amp; internet</b>, then
        <b>Wi-Fi</b> (or <b>Ethernet</b>) and your network's <b>properties</b>. Choose <b>Private network</b>.</li>
        <li><b>Write down the PC's address.</b> It's further down that same page, beside <b>IPv4 address</b>, and looks like
        <code>192.168.1.20</code>.</li>
        <li><b>Turn on file sharing.</b> Search Windows Settings for <b>Manage advanced sharing settings</b>. Under
        <b>Private networks</b>, turn on <b>File and printer sharing</b>. Leave <b>Password protected sharing</b> on.</li>
        <li><b>Keep the PC awake.</b> In Windows Settings, open <b>System</b>, then <b>Power</b>, and set a longer time
        before it sleeps. Or just wake the PC before you copy a game.</li>
      </ol>` },
    { h: 'Which username and password', html: `
      <p>Use the account you sign in to the PC with:</p>
      <ul>
        <li><b>Microsoft account:</b> its email address and its password. Your PIN, fingerprint or face won't work here.</li>
        <li><b>Local account:</b> its name and password. Not sure of the name? Open <b>Command Prompt</b> on the PC, type
        <code>whoami</code> and press Enter. Your username is the part after the <code>\\</code>.</li>
      </ul>
      <p>The account needs a password. Windows doesn't let an account without one open shared folders.</p>
      <div class="hp-tip">No password on your account, or you'd rather not use your own? Make a local account just for this.
      In Windows Settings, open <b>Accounts</b>, then <b>Other users</b>, then <b>Add account</b>. Give it a password. Then
      right-click your ROMs folder, choose <b>Show more options</b>, <b>Give access to</b>, <b>Specific people</b>, and add
      that account with <b>Read</b>.</div>` },
    { h: 'Share the folder on a Mac or NAS', html: `
      <p><b>On a Mac:</b></p>
      <ol>
        <li>Open <b>System Settings</b>, then <b>General</b>, then <b>Sharing</b>. Turn on <b>File Sharing</b> and press the
        <b>ⓘ</b> beside it.</li>
        <li>Under <b>Shared Folders</b> press <b>+</b> and add your main ROMs folder.</li>
        <li>Press <b>Options</b> and turn on <b>Share files and folders using SMB</b>. Under <b>Windows File Sharing</b>,
        tick your account and enter its password.</li>
        <li>Write down the Mac's address. In <b>System Settings</b>, open <b>Wi-Fi</b> and press <b>Details</b> beside your
        network.</li>
      </ol>
      <p>In the app, use your Mac account's name and password.</p>
      <p><b>On a NAS:</b> share the ROMs folder over <b>SMB</b> (version 2 or newer; some call it Windows file sharing), and
      use a NAS account that can read it.</p>` },
    { h: 'Connect the app', html: `
      <ol>
        <li>Open the menu, then <b>Launcher Settings</b>, then <b>Your Folders</b>, then <b>PC Shared Folder (Optional)</b>.</li>
        <li>Fill in the four boxes:
          <table class="hp-keys">
            <tr><td>PC address</td><td>The address you wrote down, like <code>192.168.1.20</code></td></tr>
            <tr><td>Shared folder name</td><td>The share name, like <code>ROMs</code>. If your systems are in a folder inside
            it, add that too: <code>Games/ROMs</code></td></tr>
            <tr><td>Username</td><td>Your Microsoft account email, or your local account's name</td></tr>
            <tr><td>Password</td><td>That account's password, not the PIN. It shows as you type.</td></tr>
          </table>
        </li>
        <li>Press <b>Test connection and save</b>. When it works it says <b>Connected</b>, with how many system folders and
        files it found.</li>
        <li>Folders it doesn't recognise are listed under <b>Folders not matched to a system</b>. Press <b>Pick system</b>
        for each one that holds games, and leave the rest.</li>
        <li>Picked the wrong system? Press <b>Change a system folder</b>, choose the folder, then the right system.</li>
      </ol>
      <div class="hp-note">Your PC password is locked to this device. It's never in backups or cloud sync, so each device
      needs it entered once.</div>` },
    { h: 'Get a game', html: `
      <ol>
        <li>Open the game's profile. If it isn't in the app yet, go to <b>Backlog</b>, press <b>+ Add game</b> and search
        for its title.</li>
        <li>Play says <b>Not located on this device</b>, and <b>Get from PC</b> shows beside it. Press it.</li>
        <li>Check the file, its size and your free space, then press <b>Copy to Thor</b>. If your PC has more than one
        copy, pick one. The best match is first.</li>
        <li>The progress shows in place of Play, with a <b>Cancel</b> button. When it's done, press <b>Play</b>.</li>
      </ol>
      <ul>
        <li>The game goes in its system's folder in your ROM folder, and stays there until you delete it.</li>
        <li>Games on more than one disc bring all their discs, and <code>.cue</code> and <code>.gdi</code> games their track
        files. Zipped games are copied as they are.</li>
        <li>One game copies at a time. You can close the profile while it does.</li>
        <li>For a port that needs your ROM, <b>Set up ROM</b> has a <b>Get from PC</b> button too.</li>
      </ul>
      <p>The app keeps a list of the games on your PC and updates it once a day. If you've just added a game to the PC,
      opening its profile checks again. After bigger changes, press <b>Refresh PC list</b> at the top of
      <b>PC Shared Folder</b>.</p>
      <div class="hp-tip">Short on space? Delete a game's file from your device when you've finished with it. Get from PC
      comes back, so you can copy it again any time. Keep its save files if you want to carry on later.</div>` },
    { h: 'If it doesn’t connect', html: `
      <table class="hp-keys">
        <tr><td>PC not found at that address</td><td>Check that the PC is on, awake and on the same network as your device
        (not a guest network), that the network is set to Private, and that file sharing is on. Then look at the PC's address
        again: routers sometimes give it a new one. Your router's settings can reserve one address for it.</td></tr>
        <tr><td>Wrong username or password</td><td>Use the password, not the PIN. If you always sign in with a PIN, lock
        the PC and sign in once with the password, then try again. Still refused? Type <code>MicrosoftAccount\\</code> in
        front of your email.</td></tr>
        <tr><td>That Windows account has no password</td><td>Add a password to it, or make a local account for this (see
        Which username and password, above).</td></tr>
        <tr><td>No shared folder by that name</td><td>Use the <b>Share name</b> from <b>Advanced Sharing</b>. It can be
        different from the folder's own name.</td></tr>
        <tr><td>That account isn't allowed to read the shared folder</td><td>Right-click the folder, choose <b>Show more
        options</b>, <b>Give access to</b>, <b>Specific people</b>, and add the account.</td></tr>
        <tr><td>On your PC, but the PC can’t be reached right now</td><td>Wake the PC, then press <b>Try again</b>.</td></tr>
        <tr><td>Get from PC doesn't show</td><td>Press <b>Refresh PC list</b> and check that the game's system is under
        <b>System folders found on your PC</b>. The file's name has to be close to the game's title. If a ROM of the game is
        already on your device, there's nothing to get.</td></tr>
      </table>` },
  ]},

  // ------------------------------------------------------------------------------------------------------------
  { id: 'emulators', title: 'Emulators', sections: [
    { h: 'Supported emulators', html: `
      <p>RetroArch and its cores cover most systems. These standalone emulators are supported as well:</p>
      <p class="hp-cols">Dolphin · Dolphin CS · DuckStation · ARMSX1 · PPSSPP · Mupen64Plus AE · Joey64 · Xnes3D+ · ARMSX2 · ARMSX2 Nightly ·
      NetherSX2 / AetherSX2 · WatermelonDS · melonDS · Azahar · Azahar RF · Eden · Eden Nightly · Peanuts Native · Kenji-NX · Citron · Eden Duo · Alpine · MAME4droid · Redream · Yaba Sanshiro 2 · Cemu · WatermelonU · Cidemu · Vita3K · Vita3K+ · hakuX · X1 BOX · ARMSX3 ·
      XenDroid · X360 Mobile · aPS3e · Flycast · GBA DS</p>
      <p><b>Alpine</b> (Switch 2) is only used once you pick it, here or with the arrow on the end of Play. It reads
      <b>.nup</b> and <b>.nsp</b> files, not .xci, and each game has to be prepared in Alpine once before it starts from here.</p>
      <p>The <b>Emulators</b> page in Launcher Settings only lists the systems you have ROMs for, each with the
      emulators and RetroArch cores that are installed. If both the 64-bit and 32-bit RetroArch are installed, each
      system can use either one.</p>
      <p>Once a day the app checks for updated emulator and console setups, so a newly supported emulator, or a fix
      for one that stopped starting, reaches you without an app update. It's used the next time the app opens.</p>` },
    { h: 'One emulator for one game', html: `
      <p>Press the arrow on the end of Play in a game's profile and pick an emulator. Only that game uses it.
      Choose <b>Default</b> to go back to the system's setting.</p>` },
    { h: 'Your own launch commands', html: `
      <p>For an emulator the app doesn't know, or to start a console a different way, add a launch command on
      the <b>Emulators</b> page in Launcher Settings. Commands use ES-DE's format. Tick <b>Shows both screens itself</b> for emulators that draw
      on both screens.</p>` },
    { h: 'Xnes3D+', html: `
      <p>Xnes3D+ plays NES games in 3D, and the launcher can start games in it directly. Many games have a 3D profile,
      and Smart 3D works out the 3D for games without one. For 3D profiles, ask on the community Discord.</p>` },
    { h: 'After a game closes', html: `
      <p>With <b>Usage Access</b> on, the top screen goes back to the tracker's art when you quit the
      emulator, and your playtime and progress are brought up to date. It's only used to see
      whether the emulator is still open. Turn it on in Launcher Settings, under <b>Your Data</b>.</p>
      <p>On AYN consoles (Thor, Odin), it also makes sure the emulator is closed, instead of leaving it in the background.
      The next game then starts fresh, and the save is finished before Save Manager backs it up.</p>
      <p><b>Home</b> doesn't end a game there. It stays paused behind the home screen, and <b>Resume</b> on Last Played or
      <b>Play</b> in its profile takes you back to where you were. Starting a different game closes the one you left, and
      progress that isn't saved in the game or in a save state is then lost.</p>` },
  ]},

  // ------------------------------------------------------------------------------------------------------------
  { id: 'display', title: 'The Menu and Display', sections: [
    { h: 'The menu', html: `
      <p>Press <span class="hk sh">Select</span> or tap the menu button. The sections are on the left: Launcher Settings,
      Display, RetroAchievements, Controller, Data and Sync, Social, Help and About. <span class="hk sh">L1</span> and
      <span class="hk sh">R1</span> step through them, <span class="hk sh">Right</span> goes into the one you're on and
      <span class="hk sh">Left</span> comes back. The right stick scrolls a long list.</p>
      <p>On a phone the sections are a list of their own. Tap one to open it.</p>` },
    { h: 'Display', html: `
      <figure class="hp-shot"><img src="help/img/menu-display.webp" alt="The menu, with Display open" loading="lazy" decoding="async"><figcaption>The menu, with Display open</figcaption></figure>
      <ul>
        <li><b>Theme:</b> changes the colours and fonts: <b>Retro</b> (the default), <b>Nintendo</b>, <b>Playstation</b> or
        <b>Xbox</b>.</li>
        <li><b>Text size:</b> makes all the text smaller or larger (A− and A+).</li>
        <li><b>Game Library View:</b> <b>List</b> (a sortable table) or <b>Tiles</b> (covers).</li>
        <li><b>Tile Display</b> (with Tiles only): <b>Art</b> shows the cover, <b>Cart</b> shows the game's real cartridge
        or disc. Games without a cartridge picture get one made from the console's blank shell and the cover.
        Arcade games get an arcade cabinet with a screenshot of the game on its screen, and Neo Geo games a Neo Geo cartridge.</li>
        <li><b>Clock/Battery Display:</b> the time and a battery of hearts at the top of the screen.</li>
        <li><b>Game Start Animation:</b> when a game starts, its cartridge or disc goes in, an old TV switches on, then
        the console's boot screen plays with its start-up sound (on the top screen).</li>
      </ul>
      <p>Screens slide and zoom as you move around. To stop that, turn on <b>Remove animations</b> in Android's
      accessibility settings.</p>` },
  ]},

  // ------------------------------------------------------------------------------------------------------------
  { id: 'settings', title: 'Launcher Settings', sections: [
    { h: 'Opening Launcher Settings', html: `
      <p>Open the menu and choose <b>Launcher Settings</b>. It lists the setup's pages and says whether each one is all
      set. Pick one to open it there. The setup has seven pages: Welcome, Your Data, Accounts, Your
      Folders, Emulators, Screens and Finish. Each setting shows how it stands; pick it to open or change it.</p>
      <p>On a two-screen device the settings are on one screen and the other explains the highlighted setting. On one
      screen, tap <b>?</b> next to a setting for its explanation. <b>L</b> and <b>R</b> go to the previous and next
      page.</p>
      <figure class="hp-shot"><img src="help/img/settings-keyboard.webp" alt="Typing in Launcher Settings: the keys open on the bottom screen" loading="lazy" decoding="async"><figcaption>Typing in Launcher Settings: the keys open on the bottom screen</figcaption></figure>
      <p>On two screens, typing happens on the bottom screen. Tap a text box, or press <b>B</b> on it, and keys open
      there: tap them or use the controller, then <b>Done</b>. Tapping opens a <b>Use Android keyboard</b> button too,
      for Android's own keyboard.</p>` },
    { h: 'Your Data', html: `
      <ul>
        <li><b>File Access:</b> needed to find your games and artwork.</li>
        <li><b>Usage Access:</b> lets the tracker come back after a game, closes the emulator so the next game starts
        fresh (on consoles that allow it), and backs up saves when you stop playing (see <a href="#hp-emulators">Emulators</a>).</li>
        <li><b>Back Up Saves Automatically:</b> Save Manager backs up a game's save each time you close it (see
        <a href="#hp-profile">Game Profiles</a>).</li>
        <li><b>Google Drive Sync:</b> sign in to keep your devices in step and to back up and import saves across them.
        The same setting is in the menu, under <b>Data and Sync</b>.</li>
        <li><b>Always Send Crash Reports:</b> if the app ever closes unexpectedly, Last Played asks whether to send a
        report of what went wrong. Turn this on to send them without asking. Reports never include your username, keys
        or game files.</li>
        <li><b>Home App:</b> makes the launcher open when you press Home or start the device.</li>
      </ul>
      <div class="hp-note">Safe mode is always ready: hold Start and Select for three seconds. While the launcher is your
      home app, <b>Close App</b> is hidden from the menu, since Android would only open it again.</div>
      <div class="hp-tip">Usage Access switch greyed out, saying <b>Controlled by Restricted Setting</b>? Android 13 and
      newer block it for apps installed from a downloaded APK, and the Usage Access row says so with the steps and an
      <b>Open app settings</b> button. Or open Android's <b>Settings</b>, then <b>Apps</b>, then
      <b>Game Log Tracker</b>. Tap the <b>⋮</b> menu at the top right and choose <b>Allow restricted settings</b>. Then
      turn Usage Access on. You only need to do this once. If the menu doesn't have it, try the switch once first, then
      look again.</div>` },
    { h: 'Screens and display size', html: `
      <p>On <b>Your Screens</b>: <b>One Screen Only</b> (off by default) puts the tracker and game art on one screen,
      picked with <b>Use Screen</b>. Otherwise <b>Tracker Screen</b> and <b>Game Screen</b> choose where each goes
      (the tracker on the bottom screen and games on the top screen by default). With the tracker on the top screen, the fan art, cartridge and header go on the bottom
      one while you browse, and the screens swap back while a game plays. <b>Display Size</b> sets how much fits;
      Compact fits the most.</p>` },
    { h: 'Updates', html: `
      <p>When a new version is released, the launcher offers to download and install it the next time it starts.</p>` },
  ]},

  // ------------------------------------------------------------------------------------------------------------
  { id: 'data', title: 'Data and Cloud Sync', sections: [
    { h: 'Cloud sync', html: `
      <figure class="hp-shot"><img src="help/img/menu-data.webp" alt="The menu, with Data and Sync open" loading="lazy" decoding="async"><figcaption>The menu, with Data and Sync open</figcaption></figure>
      <p>Open the menu, then <b>Data and Sync</b>. <b>Google Drive Sync</b> keeps the launcher the same on every device signed in to
      the same Google account. Your games are kept in a hidden folder in your own Google Drive that only this app can
      see.</p>
      <p>If both devices have changed, you're asked which copy to keep, and a safety backup is made first.</p>
      <div class="hp-note">Logins and API keys are never synced, and neither are settings that belong to one device,
      such as Tracker Screen.</div>` },
    { h: 'Saved guides and manuals', html: `
      <p>Guides you import and manuals you download stay on the device until you delete them. <b>Manage</b>,
      beside Saved guides and manuals, lists them all with their sizes, biggest first. Press <b>Delete</b>, then <b>Delete?</b> to remove
      one.</p>` },
    { h: 'Backups on this device', html: `
      <p>A backup is made automatically each day you use the app, and the last 3 days are kept. <b>Back up now</b>
      makes one straight away and <b>List all backups</b> lets you go back to one. Backups include the launcher's
      settings too (ROM folders, emulator picks, launch commands and picked art), but never your logins or keys.</p>
      <div class="hp-note">Backups and cloud sync leave out imported guides, downloaded manuals and anything the app
      can fetch again, so they stay small and quick. To sync, both devices need the same version of the app.</div>` },
    { h: 'Backup file', html: `
      <p><b>Download</b> saves everything the app stores to a file, to keep or move to another device.
      <b>Load a file</b> loads one. Anything already on the device with the same name is replaced.</p>` },
    { h: 'Moving from the web app', html: `
      <p>Using the web app on an Android phone or tablet? In its <b>About</b>, <b>Move to the Android app</b> saves your
      data to Downloads (as <code>GameLogTracker-move.json</code>, without your RetroAchievements key) and downloads
      this app. Install it and finish the setup, entering your Web API key there. Last Played then asks
      <b>Bring over your web app data?</b>: <b>Bring it over</b> adds your library, backlog, play logs and settings and
      removes the file from Downloads; <b>No thanks</b> leaves it alone.</p>` },
  ]},

  // ------------------------------------------------------------------------------------------------------------
  { id: 'more', title: 'Social, About and Troubleshooting', sections: [
    { h: 'Social', html: `
      <p>The people you follow on RetroAchievements, with what they're playing now. Tap someone to see their points, recent
      unlocks and the games they've beaten, with a button to their RetroAchievements page.</p>
      <p>A game's profile has its own <b>Social</b> button, under ROM Hacks: how far each person you follow is in that
      game next to you, and who has beaten or mastered it and when.</p>` },
    { h: 'About', html: `
      <p>The app's version, links to GitHub and the community Discord, an email address for questions, and
      <b>Credits and licences</b>.
      <b>What's new</b> opens the changelog, the list of changes in each version.</p>
      <p>For a week after an update, the menu also has a gold <b>What's new in vX</b> link, above Close App. It goes once
      you tap it.</p>` },
    { h: 'Play says "Not located on this device"', html: `
      <p>The game's ROM wasn't found. Check that its ROM folder is added in Launcher Settings, that the system folder
      has a recognised name (like <code>snes</code> or "Super Nintendo"), and that the file name is close to the game's
      title. Is the game on your PC? See <a href="#hp-pc">Games from Your PC</a>.</p>` },
    { h: 'A game won’t start', html: `
      <p>If there's a message under Play, start there. If the emulator closes again, stays black or stops at its own
      menu, check these in order:</p>
      <ul>
        <li><b>The emulator.</b> Try another one with the arrow on the end of Play. It changes this game only.</li>
        <li><b>The RetroArch core.</b> RetroArch needs the right core for each console. In RetroArch, choose
        <b>Load Core</b>, then <b>Download a Core</b>.</li>
        <li><b>BIOS files.</b> Some consoles need them (see below).</li>
        <li><b>The game's file.</b> Open the same game from inside the emulator. If it doesn't open there either, the
        emulator may not read that file type, or the file may be damaged. Many disc emulators can't open a zip.</li>
        <li><b>The ROM folder.</b> If it stops at the emulator's menu, choose your ROM folder again in Launcher
        Settings. Some emulators also need the folder added in their own settings.</li>
      </ul>` },
    { h: 'BIOS files', html: `
      <p>A BIOS is a console's own start-up software. Some emulators can't start games without it, mostly for disc
      consoles such as PlayStation, PlayStation 2, Saturn and Sega CD, and for some arcade boards. You supply these
      files yourself. Game Log Tracker doesn't include them.</p>
      <p>In RetroArch they go in its <b>system</b> folder, with the exact names the core asks for. Standalone emulators
      have you choose the file or folder in their own settings.</p>` },
    { h: 'The top screen doesn’t come back after a game', html: `
      <p>Turn on <b>Usage Access</b> in Launcher Settings, under <b>Your Data</b>.</p>` },
    { h: 'A game has no art', html: `
      <p>Art is fetched game by game as you open profiles. With ES-DE, check that its data folder is chosen and that
      the game was scraped there. Tap the top screen to look for more fan art.</p>` },
    { h: 'My achievements haven’t updated', html: `
      <p>Pull down or press <span class="hk">Y</span> to refresh. RetroAchievements can take a few minutes to add
      playtime.</p>` },
    { h: 'The launcher keeps closing or won’t open', html: `
      <p>Hold <b>Start</b> and <b>Select</b> for three seconds to open <b>safe mode</b>. It also opens by itself if the
      app closes unexpectedly three times in a row. From there you can start the launcher again, choose another home
      app, open Launcher Settings or Android's App info, or get help on Discord. Nothing is changed or deleted.</p>
      <p>After the app closes unexpectedly, Last Played asks whether to <b>Send report</b> so the problem can be fixed
      (safe mode has <b>Send crash report</b> too). A report has the error, the app version, the device model, the
      Android version and which screen was open. It never has your username, keys, emails or game files.</p>` },
    { h: 'Text is too small or too large', html: `
      <p>Use <b>Text size</b> in the menu, under <b>Display</b>, or <b>Display Size</b> in Launcher Settings.</p>` },
    { h: 'Getting more help', html: `
      <p>Ask in the community Discord (<a href="https://discord.gg/Ebe4EVKQFR" target="_blank" rel="noopener">discord.gg/Ebe4EVKQFR</a>)
      or email <a href="mailto:ginsretrogamehub@gmail.com">ginsretrogamehub@gmail.com</a>.</p>` },
  ]},

  ]
};

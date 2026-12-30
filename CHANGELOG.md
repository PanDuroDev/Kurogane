# Changelog

## 2.1.0 — 2026-12-30

- **The app is in Arabic too.** Choose it in Settings > Appearance > Language. Every page, menu and message is translated and reads from right to left; the video and music buttons keep their places. Names and descriptions stay in the language their site gives them.
- **A new arrangement for the pages:**
  - The first page opens with large artwork and up to four titles, which you change with the dots or a swipe. Continue watching has wide cards.
  - On a wide window, a title's page shows its episodes beside it, in a list that scrolls on its own.
  - On the watch page the video is first, then its name, Previous and Next, and the episodes.
  - On computers the player has play and the 10-second jumps in the middle, settings at the top right, and one line at the bottom.
  - The sidebar can be small, with an icon over each name, or open. Use the button by the logo, or drag its edge; the app remembers its size. On phones, the Library shows Downloads first and the lists as tiles.
- **Pages use the whole width.** The margins at the sides are about half of what they were, on computers and phones, and Settings and the account page fill a wide window with columns.
- **A title's page is easier to read.** Its score, length, season and status are on one line, with the genres under them, and a long description opens with "Show more". The same line is on the watch page and the first page's large artwork.
- **Menus of cards have one place.** On phones the menu is always at the bottom of the screen; on computers it opens beside the card, not where you pressed. The card stays sharp with its menu while the rest of the page blurs.
- **Choosing items to remove looks the same everywhere:** a bar at the bottom with Select all, the number chosen and Remove, a ring around the chosen cards, and one question before anything is removed, also for downloads and songs you added.
- **Theater mode** has its light back: the glow around the video was hidden there. The room is dark, and the frame has the video's own shape.
- **Lyrics:** a record whose lines are all squeezed into a few seconds is no longer used, as happened with "Broken Angel" by Arash. The app takes the times from another record of the same song.
- **PressPlayZ, a new provider** for movies and series. It has search, and the 20 most popular of each to browse.
- **VidMario, a new server** in PressPlayZ. It goes on from where you stopped.
- **Shahiid Anime**, a new provider: anime with Arabic subtitles or dubbing, with search, seasons, films and genres.
- **App player controls** (was App controls for YouTube episodes) are tried on the servers of the other providers too. One that doesn't answer keeps its own player.
- **Search** puts the title you typed first.
- **CNo is gone.** Its site was shut down by its host, so the app no longer lists it or searches it for English titles. CNo titles you saved stay in your lists and can be removed; opening one says CNo is no longer available.
- **For developers:** what each provider is and can do is now in one file, and [a guide](docs/adding-a-provider.md) has the steps for adding one.

## 2.0.2 — 2026-12-23

- **Ahwak TV plays inside the app again.** Its watch and player pages now receive the browser navigation headers they require, fixing the HTTP 403 error so movies and episodes load their servers again.
- **Renamed videos still open.** When Ahwak TV moves a video to a new ID, the app follows the redirect, so saved titles and watch history keep working.
- Playback stays in Kurogane: no button sends you to the provider's website.

## 2.0.1 — 2026-12-23

- **Ahwak TV works again.** The site moved to a new address, so its pages, search and videos all failed. The app now follows it there, and to later addresses under the same name. Your saved titles and history stay as they were.
- **Search in Ahwak TV** finds a title typed with ه for ة among other words, and a title the site removed now says so.
- **Providers that fail say why:** the site doesn't answer, shows a browser check, or has moved. A dropped connection or a server error gets one more try.
- **Anime and Movies & TV** still show the shelves that loaded when one of a provider's sections fails.

## 2.0.0 — 2026-12-22

- **A new symbol for Kurogane:** a disc cut into four pieces, with a K in the gaps between them. It is the app's icon everywhere, and it moves in the opening splash and when you pull to refresh.
- **Search in Browse** asks every provider you have switched on, and you can narrow the results to Anime or Movies & TV.
- **Video player on computers:**
  - Play, the 10-second jumps, next episode, volume and the time are together at the left, with settings and full screen at the right.
  - The progress line has the whole width of the video, and the settings menu opens upward.
  - Phones keep their buttons where they were.
- **Faster:** the opening splash shows sooner, and the app does much less work while a song plays, while you type in search and while you resize the window.
- **Memory on Windows:** the music island's window closes two minutes after it hides, and the app asks for less memory while it is minimized and silent.
- **New setup and uninstall windows on Windows,** in the app's own design. The symbol fills as setup goes on, and empties as the app is removed.

## 1.9.0 — 2026-12-22

- **Home is now two pages, Anime and Movies & TV.** Movies & TV holds the film and series providers, Turkish and Arabic ones included. Each page remembers the provider you chose.
- **Search stays in its section:** Anime searches anime only, and Movies & TV searches films and series only. You can switch the results to the other section.
- **Films and single-episode titles** have their own section with play, time left, watched and download.
- **Library:** Schedule is here now, each list shows how much it holds, and "Airing next" lists the next episodes from your Watchlist.
- **Phones:**
  - Text and buttons fit small screens.
  - The bottom bar is rounder, with its buttons closer to the edge.
  - Choosing items to remove is easier, in Recently played, Liked, Watch history, Favorites and Watchlist.
  - The app asks before it removes something, in a sheet from the bottom. Android's Back closes it.
- **Music island on computers:** opening and closing are smoother. On Windows it now drops in from the top of the screen and rises away when you return to the app.
- **Linux:**
  - Fullscreen no longer uses the system player's own mode, which could crash the app.
  - YouTube songs and downloaded episodes play.
  - The music island is round and in its place on GNOME and KDE. Some Wayland desktops still choose the place themselves.
  - Pages are smoother, the dock icon shows, the window resizes from its edges, and links open from the AppImage.
  - On NVIDIA cards, the app avoids a blank window at start.
  - If a video can't play because a decoder is missing, the player says what to install.

## 1.8.0 — 2026-12-22

- **Skip is more accurate, and covers more episodes:**
  - Times come from two sources instead of one, which finds many more openings and endings, One Piece included.
  - Anime3rb's logo at the start of each episode is counted, so Skip no longer comes 4 seconds early there.
  - Times made for a different version of the episode are ignored. They made Skip show at the wrong moment.
  - Recaps and previews of the next episode can be skipped too, and the button says what it skips.
  - Times are added by volunteers, so some episodes still have none.
- **Next** looks like Skip, without the picture. It shows when the story is over, and waits if a scene follows the ending.
- **Settings:**
  - One switch skips openings and endings automatically, instead of two.
  - A new switch, "Skip and Next buttons", hides both buttons.
  - Providers are grouped by kind, and there is less text to read.
- **Lyrics** are found for more songs, with Arabic spellings and YouTube titles such as "Singer - Song" understood. Timed lyrics are preferred.
- **Video player:** the picture stays clear while it is paused or loading, without a blur over it.
- **Phones:** the blue box no longer flashes over what you tap, and account labels stay on one line.

## 1.7.0 — 2026-12-22

- **TopCinema works again.** The site moved, so its pages, search and videos all failed. The app now follows it to its new address, and to later ones under the same name.
- **Search:**
  - Titles that still match stay on screen while you type, instead of the list starting over with each letter.
  - The matching letters are highlighted, in Arabic too, in the suggestions, the results and Music.
  - Providers are asked less often.
- **Video player:**
  - Settings moved to the top right, with Picture in Picture and Theater mode as switches inside. The bottom keeps sound, playback and full screen.
  - In full screen, a small button goes to the next episode at any time.
  - When an episode cannot be loaded, the message and "Try again" now show. They were hidden behind the video, which left a black screen.
- **Music island on computers:** a button shows the full lyrics in the island's right half, without changing its size. They follow the song, and a click on a line goes to it. The island remembers your choice.
- **Messages and empty pages** share one design. The app says when your device is offline, a failed episode download no longer breaks the title on phones, and a Favorites change that could not be saved now tells you.
- **Phones:** many layout fixes across the app, the video player and sign-up.
- Kurogane is now under the [MIT License](LICENSE.md).

## 1.6.3 — 2026-12-21

- **Music island on Windows 11:** what is behind the island is now blurred, with the same blur and dark grey as the anime cards' menus. Since 1.6.2 it was see-through but sharp, so the words were hard to read over other windows.
- The blur follows the island as it opens, closes and melts into the top of the screen, and bright backgrounds are dimmed a little behind the text.
- On Windows 10, or with "Transparency effects" turned off in Windows' settings, the island is solid.

## 1.6.2 — 2026-12-21

- **One melting effect everywhere:** the music island, the side menu and the phone's bottom bar now share the same effect. Each melts into the edge of the screen or window it touches, on any side.
- **Music island on Windows:** it takes the dark grey of the anime cards' menus instead of black, and is slightly see-through. On Linux it gets the new colour.
- **Phones:** as you scroll down, the bottom bar joins the bottom edge, sinks, and disappears completely. The thin strip that stayed at the bottom is gone.
- **Side menu:** it melts into the window's edge as it slides. On a short window its links scroll, while the menu itself stays in place.

## 1.6.1 — 2026-12-21

- **Phones:** the bottom bar turns into a thin glass edge as it hides, and its buttons fade without blurring. With less motion asked for, it does so without the animation.

## 1.6.0 — 2026-12-19

- **Select and Clear all** on Watch history, Favorites, Watchlist, and Music's Liked and Recently played. Select removes the items you pick, and Clear all empties the list. The app asks first, and removals reach your other devices through Sync with Google.
- **Watch history:** removing an episode also clears where you stopped, its watched mark and its Continue watching card.
- **Favorites and Watchlist:** a title you remove from one list stays in the other.
- **Recently played** in Music can be cleaned up. Before this, it had no way to remove a song.

## 1.5.0 — 2026-12-19

- **Animations** in Settings, Appearance: Follow system, Always on or Off. With Android's "Remove animations" on, the app used to turn off all its motion. Always on brings it back.
- **Glass effects** in Settings, Appearance: Auto, Full or Light. Light keeps every blur but makes the heavy ones lighter, for slower devices. Auto picks Light on phones and tablets with up to 4 GB of memory or 4 cores. Both choices stay on the device and are not synced.
- **The music island steps aside on Windows:** while another app or a game is in front on its screen, it rises until only a thin strip shows.
  - Pointing at the strip brings it down, and it opens if you stay. It rises again shortly after you leave.
  - The taskbar, Start and the app switcher don't move it.
  - It joins the top of the screen with curved corners as it moves.
- **Phones:** the bottom bar hides as you scroll down and comes back as you scroll up. The mini player moves with it.
- **Side menu** (windows too narrow for the sidebar):
  - Its button leads the top bar, after the window buttons, and the menu opens from the left.
  - It is the sidebar itself, attached to the window's edge with curved corners, with the blur of the app's other menus.
  - The window buttons stay visible above it.
- **Episodes** are listed 12 a page on title pages and beside the player, so rows come out full.
- **Back on Android** closes a menu, Now Playing or full screen before it leaves the page. Switching tabs, signing in or choosing a profile no longer add extra Back steps. On computers, Escape leaves Theater mode and full screen.
- **Browse** keeps the sort direction and the chosen season when you go back or reload. A filter the provider doesn't have is dropped instead of showing nothing.
- **Switching profiles** stops the music, clears the search and starts at Home, so nothing from the last profile shows.
- **Schedule** lists only providers with anime, and shows each title's next episode without opening it.
- **Watchlist** uses the same cards and menu as Favorites. A title with one season has no season picker.
- **Titles** from TopCinema, ArabSeed, Akwam, Ahwak TV, Qissat Eshq and CNo no longer carry the extra words their sites add.
- **Keyboard and screen readers:** Now Playing keeps focus inside it and gives it back when it closes, lyric lines work with Enter and Space, and the full screen button says whether it is on.
- **Saving from Home:** an episode card from a provider saves its series to your lists, not a title for that one episode. Ahwak TV's Home groups episodes under their series. Titles saved before still open.
- **Player:**
  - The quality you choose is shown as chosen, and qualities of the same size are told apart.
  - Picture in picture stays open when Auto Next moves to the next episode.
  - A keyboard shortcut shows the controls, and the clock shows in narrower windows.
  - An episode that fails to load says so plainly instead of showing a server error.
- **Providers:**
  - When one season of a TopCinema or ArabSeed series fails to load, the others still show.
  - A provider that keeps failing is rested for a while instead of slowing every page.
  - Leaving CNo out of search in Settings leaves it out completely.
- **Backups** can be made and imported on phones too.
- The app asks before it removes a downloaded episode or deletes a music file you added.
- On phones, the storage-full notice sits above the bottom bar.
- The provider list in Settings shows every provider even when a check fails.
- [GitHub release](https://github.com/PanDuroDev/Kurogane/releases/tag/v1.5.0)

## 1.4.1 — 2026-12-18

- **Arabic text from providers is shown.** TopCinema, Akwam, ArabSeed, Ahwak TV and Qissat Eshq keep their own titles, descriptions, genres and episode names.
  - History no longer reads "Unknown anime", and title pages show their description and genres.
  - Mixed Arabic and English titles keep their words in the right order.
- **TopCinema:**
  - Home shows 30 titles per shelf instead of up to 900, and Browse shows pages of 60, so pages open much faster.
  - Search shows each series once, named after the series, instead of one result per episode.
  - Browse with all types keeps going when one of its lists runs out. Akwam does too.
- **Servers that play in another site's player:**
  - They continue where you stopped, and no longer replace your saved place with the first seconds of the episode.
  - When one fails, the next server is tried, as with the other servers. The error has a "Try another server" button.
  - A server whose page loads but plays nothing shows a notice with "Try another server".
  - The Settings button stays on screen while they play, so you can change server at any time.
  - Auto-play next and Sleep mode work when you watch an episode to the end a second time.
  - The window halo no longer turns on for videos it can't show.
- **Music:**
  - A song that fails no longer starts the next one after you pause, or after you open an episode.
  - With Repeat all, a queue where every song fails stops after one pass instead of trying forever.
  - Tapping a radio station plays only that station. A station that is off the air stays on screen instead of switching to another one. Previous, Next, Shuffle and Repeat are off for radio everywhere.
  - Recently played in Library no longer moves the song you tap to the front while you are choosing.
  - "YouTube isn't answering" in search has a Try again button.
  - The floating lyrics on Android follow a timing change at once.
  - Listen Now asks for less when YouTube's charts don't answer.
- [GitHub release](https://github.com/PanDuroDev/Kurogane/releases/tag/v1.4.1)

## 1.4.0 — 2026-12-18

- **Qissat Eshq, a new provider:** Turkish series and movies in their own sound, with Arabic subtitles, such as all 69 episodes of "زهرة الثالوث" (Hercai).
  - It has its own Home and Browse (latest episodes, series, finished series and movies), and appears in search, favourites and history.
  - Episodes play in the app's own player, mostly in 720p and some in 1080p, and can be downloaded.
  - Its server can be slow. If a video keeps stopping, choose a lower quality in the player's settings.
- **App controls for YouTube episodes**, a switch in Settings, off at first: it hides YouTube's controls and shows the app's player instead, with its seek bar, keys, gestures, speed, quality and subtitles.
  - An episode then waits for Play, as with the other providers.
  - YouTube's ads stay, with their own buttons. If YouTube's controls can't be hidden, or an episode has a problem, YouTube's own player comes back.
  - Picture in picture, Cinematic light and the window halo don't work with it.
- [GitHub release](https://github.com/PanDuroDev/Kurogane/releases/tag/v1.4.0)

## 1.3.0 — 2026-12-17

- **YouTube, a new provider:** over 60 Turkish, Syrian, Lebanese and Egyptian series that their own channels publish whole, such as "زهرة الثالوث" (Hercai, 256 episodes), "قيامة أرطغرل" and "الهيبة". It has its own Home and Browse, and appears in search, favourites and history.
  - Episodes play in YouTube's own player, in the qualities the channel offers, often 1080p. They continue where you left off and move on to the next one. YouTube may show ads, and there are no downloads.
- **Profiles:**
  - What Guest has (history, lists, liked songs, downloads and settings) can move into a profile, when you create it or later in Account settings.
  - A recovery code, shown once when you set a password, sets a new one if you forget it. Profiles you already have can create theirs in Account settings. A profile whose password is lost can be deleted from the sign-in page.
  - Only a name is needed: email and password are optional, and you can add, change or remove them later.
  - "Stay signed in" opens a profile without its password when the app starts on this device. It is off until you choose it.
  - Guest is on the Who's watching? screen, and a button shows the password you are typing.
- **Account pages** scroll only when there is more to see, and fit phones better: a label and its field share one line, buttons in rows are smaller, and options are switches. Checkboxes look like macOS's, and like iOS's on phones. Save appears once something has changed.
- **Sync with Google**, optional, in Account settings: a profile's history, lists, liked songs and settings stay the same on your computers and Android phones, through a hidden file in your own Google Drive. The app can't see your other files. Downloads stay on each device.
  - "Continue with Google" on the page for a new account makes a profile that has what is in your Drive.
  - You can disconnect or delete the copy in Drive at any time; your devices keep their data.
  - On computers, the page Google sends you back to says whether the connection really worked.
  - The website has a [privacy policy](https://pandurodev.github.io/kurogane-web/privacy.html).
- **Backups** hold your liked songs and the texts pinned in the phone keyboard too. Older backups still import.
- **Akwam's search** finds titles of several words that its site lists on later pages, such as "زهرة الثالوث".
- **Keyboard (Android), closer to the iPhone's:** keys of one colour with iOS 26's sizes, a space bar with only the language's code, and new balloons and icons.
  - Letters and icons are as large as the iPhone's, rows are shorter on narrow phones, and Android's font size setting no longer enlarges the keys.
  - The background is lighter, more see-through glass with a stronger blur, made from the colour of the app's menus in dark mode.
  - The letters are Inter and Vazirmatn, open fonts close to Apple's.
  - **Suggestions:** the row above the letters finishes the word you are typing and offers the next one, in all 12 languages, with your lists' titles and the words you typed since the app was opened. What you type is never saved. Passwords and addresses get none.
  - **Auto-correction:** the space bar or punctuation repairs a clear slip, such as "becuase", "dont" or "الى". Delete right after it brings your word back. Accents, apostrophes and hamzas are put in for most languages; swapped, missing and neighbouring letters are repaired in English, French, Spanish, Italian, Portuguese and Indonesian. Pressing Search never changes what you typed. Hold the globe to turn it off.
  - **Emoji search** in the language of the keys and in English.
  - **Clipboard:** a text you delete no longer comes back from the phone's clipboard. Each text has its own delete button, and a pin that keeps it, first in the list, after the app closes. Android does not let apps read what is pinned in the phone's own keyboard.
  - Holding the globe opens a list of languages over it. Slide to one without letting go.
  - The clipboard and the button that hides the keyboard are above the letters when there are no suggestions.
  - Search waits until there is something to search for, capitals follow the cursor, and a held delete repeats beside the emoji too.
  - A field that was ready for typing before the keyboard had loaded opened the phone's keyboard. It now opens the app's.

## 1.2.1 — 2026-12-17

- **The app opens faster:** Home shows what it showed last time, then swaps in the new answer. If the provider doesn't answer, it stays, with a Try again button. The first start after the update still waits for the provider.
  - Latest episodes and the catalogue load side by side, and a shelf shows the titles already known to be suitable while the rest are checked.
- **Less to download:** posters and music covers are kept on the device for up to 30 days (96 MB on computers, 48 MB on phones), and title details and episode pictures for a day. The list of titles is downloaded once per start instead of five times.
- **Lighter on memory:** posters in memory are limited by size, and HLS videos keep the last 90 seconds watched, or 30 on phones. Rewinding further downloads that part again.
- **Simpler opening animation:** one pen draws the mark in a single line, and the play button follows. It is shorter than before. Pull to refresh draws the mark the same way, as far as you pull.
- **TopCinema** works again at its new address. History, favourites, the watchlist and downloads saved under its old addresses still open and keep their place.
- **Sorting on Anime3rb:** Home has Top rated and New releases again, and choosing a sort direction in Browse works.
- A poster that fails to load is tried twice, instead of without end.
- Covers of episodes downloaded from providers other than Anime3rb are saved with them.
- [GitHub release](https://github.com/PanDuroDev/Kurogane/releases/tag/v1.2.1)

## 1.2.0 — 2026-12-17

- **The app's own keyboard (Android):** text fields open a keyboard drawn after the iPhone's instead of the phone's. It has 12 languages including Arabic and English, numbers, symbols, emoji, a clipboard and typing by voice.
  - Hold a key for its other letters, hold the space bar to move the cursor, and slide from 123 to a symbol.
  - The globe switches between your last two languages. Hold it for the whole list, which can also open the phone's keyboard for any other language.
  - Typing by voice uses the phone's own speech service, and asks for the microphone the first time.
  - What you copy is listed until the app closes, and is never saved. Fields inside embedded players still use the phone's keyboard.
- **Sleep mode:** dims the video and slowly lowers its volume. After 3 episodes (1 to 5) it asks if you are still awake, and without an answer it stops and closes the app. Off until you turn it on in Settings or the player's menu.
- **Studio sound for music:** a light room echo that rings on after a pause, a skip or a stop. On by default, with a switch in Settings. Most radio stations and some songs play without it. A YouTube song that starts in YouTube's player is also downloaded for it, except with Data Saver on.
- **Softer starts and stops:** music fades on pause, play, skip and seek, and pausing a video is softer too.
- **Episode lists:**
  - Tiles look like Home's cards, say how much of a started episode is left, and dim watched ones. Phones show two wide tiles per row.
  - Episodes beside the player look like the Music page's songs.
  - A right click or long press opens a menu with Play, Mark as watched and, where the provider allows it, Download.
  - Searching by number accepts Arabic digits.
- **Openings and endings** have arrows and mouse drag, and now show for Anime3rb titles the site calls "series", such as One Piece.
- Media keys and the system's controls work the video while one is open, instead of starting a song over it.
- Muting by dragging the volume to zero keeps the last level.
- [GitHub release](https://github.com/PanDuroDev/Kurogane/releases/tag/v1.2.0)

## 1.1.0 — 2026-12-16

- **New app icon** on every platform. On Android it also follows themed icons.
- **Opening animation:** the new mark draws itself for about two seconds when the app starts. A tap or a key skips it, and it stays off when the system asks for reduced motion.
- **Pull to refresh:** pull a page down from its top to load it again, with a finger, the mouse, or a wheel or trackpad. Music keeps playing. It works on every page with content, but not in the player, Settings or account pages.
- **YouTube music without a shared daily limit:** search and charts no longer share 100 searches a day between everyone using the app. Songs show their album and cover, followed by videos.
- **Less waiting between YouTube songs:** the next song is fetched while this one plays, so it usually starts at once. With Data Saver on, it isn't fetched early.
- **Songs YouTube's player refuses** can now play on Windows, Linux and Android. YouTube still refuses some, and those are skipped. On computers the first one is skipped while the app downloads yt-dlp (24 MB on Windows, 41 MB on Linux, once).
- **Android:**
  - A YouTube song that was fetched can go on when you leave the app. One that wasn't stops or is skipped.
  - The app is larger, because it now holds yt-dlp.
- YouTube music works in countries YouTube Music doesn't cover, such as Syria.
- A song that fails late no longer disturbs the next one.
- [GitHub release](https://github.com/PanDuroDev/Kurogane/releases/tag/v1.1.0)

## 1.0.0 — 2026-12-16

- **The app is now called Kurogane.** Anime3rb stays as the name of the provider.
  - Windows and Linux: the update replaces the old app and takes its data over. A taskbar pin has to be made again.
  - Android: Kurogane installs as a new app beside the old one and starts empty. First use Settings, Backup in the old app, import that file in the new one, then remove the old app. A backup holds one profile's history, lists and settings, not downloads.
  - Links start with `kurogane://`.
- **Music outside the app (Android):** songs play on after you leave the app, with Android's media controls. YouTube songs play only while the app is open. A switch in Settings shows the island over other apps, with the line being sung.
- **Music:** shelves and Top songs use the same cards as Home. Now Playing shows the next song, and the desktop island has repeat and shuffle.
- **Updates:** one panel with formatted notes. It stays away from videos, Later hides a version for a day, and a failed check is retried quietly.
- **Cleaner layout:** phones show each bar only where it helps, the top bar turns to glass as you scroll, and the sidebar is calmer. Buttons have the app's own tooltips.
- Android files are named `Kurogane_<version>_<abi>.apk`.
- **Continue watching:** a card you remove stays removed after the app or the device restarts.
- **Saving:** watch progress, lists and settings are on disk at once, so a power cut or a closed app no longer loses the last minutes. The notice about full storage shows again.
- **Downloads:** an episode cancelled as it finishes is no longer kept. On Android, a download cut off by closing the app stops instead of carrying on unseen.
- **Privacy:**
  - Deleting a profile also deletes its episodes, songs, music files and any repair backup that names it. What earlier versions left behind is cleaned up at start.
  - Liked and recent music and the server chosen for each title belong to one profile. Every profile keeps the likes it had; with several profiles, recently played songs and chosen servers start empty.
  - Android no longer copies the app's data to the Google account. Use Settings, Backup to move to another phone.
- Backups of long histories can be imported again (up to 8 MB).
- [GitHub release](https://github.com/PanDuroDev/Kurogane/releases/tag/v1.0.0)

## 0.9.1 — 2026-12-16

- **Downloads from more providers:** episodes and movies from TopCinema, Akwam, ArabSeed and Ahwak TV can be kept for offline too. Continue watching cards that open one have Download in their menu.
- The size shown for a download is measured from the video, so it no longer grows past its total.
- **Video player:**
  - It uses the app's colours, font and menus in both themes.
  - Desktop: Up and Down change the volume, Shift+N and a button beside Play open the next episode, and a double click opens full screen, which now shows the title.
  - A bar shows the volume level as you change it, on phones too.
  - Skip and Next stay in place when the other controls hide.
- [GitHub release](https://github.com/PanDuroDev/Kurogane/releases/tag/v0.9.1)

## 0.9.0 — 2026-12-16

- **New provider, Ahwak TV:** Arabic, Turkish and foreign series, movies and anime, subtitled and dubbed.
- **ArabSeed plays better:** episodes start faster, a server that stops answering no longer stops the video, and servers that lost the video are left out.
- **Episode downloads (Anime3rb):** keep an episode or movie for offline from the watch page or a card's menu, in the free qualities the site offers. Not available on iOS.
- **Music downloads:** keep songs with their cover and lyrics where the source allows it. The new Downloads page lists songs and episodes.
- On phones, a tap shows or hides the player's controls instead of pausing, and Now Playing follows your finger.
- Smoother movement in pages, menus and shelves, and Back returns to where you left the page.
- Continue watching cards have the menu with Download, Favorites and Watchlist.
- macOS and iOS builds are paused from this release.
- [GitHub release](https://github.com/PanDuroDev/Kurogane/releases/tag/v0.9.0)

## 0.8.1 — 2026-12-15

- **Word-by-word lyrics** in Now Playing and on the desktop island, for songs that have word timing. Remixes and live versions no longer follow the original's timing.
- **Search every provider at once:** the same title from several providers is one result, and a slow or failing provider no longer blocks the rest.
- On phones, the mini player no longer covers the menu bar. Swipe it sideways to close it, or up to open Now Playing.
- Account, Who's watching?, sign-in and Settings share one design. Watch history is grouped by day, and Upcoming releases shows posters.
- Slim scroll bars that match the app, and every icon from one library.
- Create an account no longer opens filled with the signed-in profile's details.
- [GitHub release](https://github.com/PanDuroDev/Kurogane/releases/tag/v0.8.1)

## 0.8.0 — 2026-12-15

- **New Music tab:** Listen Now, Search across YouTube, anime themes, Audius and radio, and a Library with your own music files.
- A mini player and a full Now Playing view with a queue, shuffle, repeat and synced lyrics.
- **Dynamic Island on the desktop:** shows the song and the line being sung while the app is in the background.
- [GitHub release](https://github.com/PanDuroDev/Kurogane/releases/tag/v0.8.0)

## 0.7.9 — 2026-12-14

- **New platforms:** macOS 11+, Linux (AppImage, .deb and .rpm), and iPhone and iPad as an unsigned IPA.
- **New search:** the field suggests titles with posters as you type, and can search another provider without changing the one in Settings.
- Full Arabic search: diacritics, hamza and ta-marbuta spellings, and Arabic-Indic digits.
- [GitHub release](https://github.com/PanDuroDev/Kurogane/releases/tag/v0.7.9)

## 0.7.8 — 2026-12-14

- **Two new providers, Akwam and ArabSeed:** movies and series that play in the app's own player.
- More TopCinema servers play in the app's player instead of the host's page.
- A stream that drops reconnects at the same moment before another server is tried.
- CNo and TopCinema work fully in Browse, Watchlist, Favorites and Continue watching.
- [GitHub release](https://github.com/PanDuroDev/Kurogane/releases/tag/v0.7.8)

## 0.7.7 — 2026-12-14

- The watch page episode list shows 10 episodes per page again, with the same arrows as the anime page, and opens on the page of the episode you are watching. Showing a whole series at once made phones lag.
- A lighter player:
  - A playing video skips the effects that are only needed while paused or loading.
  - Cinematic light updates only when needed.
  - On phones, the buttons and the settings panel over the video use solid backgrounds instead of glass.
- [GitHub release](https://github.com/PanDuroDev/Kurogane/releases/tag/v0.7.7)

## 0.7.6 — 2026-12-14

- Fixes the watch page feeling heavy on phones, with taps lagging. On phones, Cinematic light now looks the same but costs almost nothing to draw.
- [GitHub release](https://github.com/PanDuroDev/Kurogane/releases/tag/v0.7.6)

## 0.7.5 — 2026-12-14

- Cinematic light tints the whole window again, not just the area around the player.
- Switches can be dragged as well as tapped, with the mouse or on a touch screen. While you hold one, the thumb stretches toward the side it is moving and the switch gets a soft halo. This applies to Settings and the player's Cinematic light menu.
- Smoother motion:
  - The phone navigation menu slides in and out.
  - Posters fade in instead of popping in.
  - Moving between pages fades softly.
  - Every page uses the same loading shimmer.
  - The card menu opens without a bounce.
  - All movement uses the same timing.
- Icons all come from the app's own icon set. Text symbols used as icons (check marks, the Schedule marks, the backup import "+") and the window button glyphs were replaced.
- Your account picture stays sharp when its menu is open.
- [GitHub release](https://github.com/PanDuroDev/Kurogane/releases/tag/v0.7.5)

## 0.7.4 — 2026-12-14

- Fixes Android backups: Export and Import now work with the Android file picker.
- Skip times match the right season: a "Season 2" title no longer gets season 1's opening and ending times.
- Opens faster: every screen except Home loads when you first open it, and posters load without the base64 overhead. Cards no longer blur what is behind them, which makes scrolling smoother.
- Safer pages: Anime3rb redirects are followed only over HTTPS to Anime3rb and vid3rb. On Windows and Android an embedded player can no longer replace the app window with another site.
- Shelf titles stay on one line, and "See all" no longer wraps. Top rated and New releases get a "See all".
- The "watched" button on episodes shows an empty circle until you watch an episode, then a blue tick. Hovering an episode shows a play icon.
- Every page has the same title, count and empty-state style, and search is in the top bar on every page except the player.
- On the watch page the episode list is one scrolling list. The anime page has a back button.
- Phone layout fixes:
  - Settings switches stay on the right.
  - Previous and Next on the watch page are icon buttons.
  - The anime page shows three episodes per row.
  - History keeps its play button on the row.
  - Home's spotlight buttons share one row.
- Fixes the sign-in saved-accounts card and the page outline after searching with Enter.
- [GitHub release](https://github.com/PanDuroDev/Kurogane/releases/tag/v0.7.4)

## 0.7.3 — 2026-12-14

- Fixes data loss: repairing damaged account data keeps your profiles and their data, and damaged or newer progress and library data is kept read-only instead of being overwritten.
- Locks a profile that has a password again each time the app starts.
- Shows a notice when a save fails because the device is full, and limits watch history to the newest 2000 entries per profile.
- Fixes cinema mode showing a blank grey screen. Cinematic light now shows, as a glow around the player. Cinema mode is hidden on phones.
- Makes the phone player controls smaller, with the progress bar just above them.
- Player fixes:
  - Volume is kept on the next episode.
  - Keyboard shortcuts work after clicking a player button.
  - Playback continues when you pick another episode.
  - Picture in Picture keeps playing when the window is hidden.
  - Skip times retry after a failed lookup and use the episode's own provider.
- Shows Home faster on later launches. Desktop window halo is off by default and stops while the window is maximized or minimized.
- Reports a vid3rb outage at once. Adds timeouts to Kitsu, AniZip and Nogitsu requests, and fixes TopCinema season and episode numbers.
- Merging a backup keeps this profile's settings. A failed Android update check shows an error. Opening an `anime3rb://` link brings the app forward. The uninstaller removes only its own install folder.
- [GitHub release](https://github.com/PanDuroDev/Kurogane/releases/tag/v0.7.3)

## 0.7.2 — 2026-12-14

- Fixes a bug where, after closing the app, an episode could resume at the minute you reached in the episode before it. Positions the bug already saved are no longer used.
- Replaces the WebView right-click menu on the player with a short app menu: Play/Pause, Mute, Picture in Picture, Theater Mode and Full Screen. Elsewhere it is hidden, except in text fields and on selected text.
- Opens the anime card menu where you right-click or long-press, without a Close button, and gives it and the account menu a blurred macOS look.
- Shows the player loading indicator as an Apple-style spinner.
- Restyles the season picker, Watchlist cards, the Favorites heart, History rows, the theme picker and the image file pickers.
- Fixes window dragging, rounds window-wide overlays to the window corners on Windows, and stops Who's watching? from scrolling.
- [GitHub release](https://github.com/PanDuroDev/Kurogane/releases/tag/v0.7.2)

## 0.7.1 — 2026-12-13

- Adds real anime pictures to Profile picture, taken from the posters of titles you watched or saved.
- Lets you drag Home shelves with the mouse, and stops shelves from cutting off the card shadow on hover.
- Turns the Favorite and Watchlist buttons on cards into round icon buttons, and gives anime cards a softer macOS look.
- Gives the watch page a macOS toolbar and a cleaner Episodes list without the thick bar on the current episode.
- Restyles the search field, the Browse filters and menus, the Content provider picker, the update notice, and the setup and uninstall windows.
- Matches the tablet and phone menus to the desktop sidebar, and adds a macOS-style edge to the Windows app window.
- Makes Who's watching? fill the window and cuts wordy helper text across the app.
- [GitHub release](https://github.com/PanDuroDev/Kurogane/releases/tag/v0.7.1)

## 0.7.0 — 2026-12-13

- Adds a daily Spotlight banner to Home, plus Top rated, New releases, Movies, genre collections, Your Watchlist, Your Favorites and "Because you watched" shelves. Genre and Movies shelves have See all.
- Gives the anime page a Spotlight-style header: the cover scales with the window, the action buttons span the card and Year, Season, Status and Score sit inside it.
- Falls back to the Kitsu poster when an Anime3rb cover fails to load.
- Rounds the player frame, menus and pause overlay, shows the current quality in the settings menu, hides unavailable buttons and makes the first tap on hidden phone controls only reveal them.
- Restyles Who's watching?, Watch history and Settings for macOS and iOS, and makes the desktop window buttons behave like macOS traffic lights.
- Makes the interface English only.
- [GitHub release](https://github.com/PanDuroDev/Kurogane/releases/tag/v0.7.0)

## 0.3.7 – 0.6.9

These releases are documented in their [GitHub release notes](https://github.com/PanDuroDev/Kurogane/releases).

## 0.3.6 — 2026-11-30

- Restructures the video player settings into a main view and a dedicated Quality subpage.
- Keeps Cinematic light directly accessible through an animated toggle instead of On/Off text.
- Uses the application's shared icon component and icon library for the Quality page back button.
- Preserves existing quality selection, retry, Premium, and Failed behavior.
- Publishes Windows x64 NSIS/MSI installers and per-ABI Android debug APKs for arm, arm64, x86, and x86_64.
- [GitHub release](https://github.com/PanDuroDev/Kurogane/releases/tag/v0.3.6) — includes the updater manifest and Windows updater signature files.

## 0.1.4

- Refines the video player to align its seek bar, progress gradient, hover preview, settings panel, and control behavior with Anime3rb-Skin.
- Adds more reliable seeking and duration updates, keyboard-focus recovery, and automatic cursor hiding during playback.
- Improves Skip / Next pill reveal and interaction while preserving touch-friendly mobile behavior and app-specific theater, picture-in-picture, lock, and playback-progress features.
- Provides updated Windows installers and Android debug test APKs through GitHub Actions artifacts.

## 0.1.3

- Introduces the first shared Anime3rb design foundation, including reusable design tokens and a shared icon component.
- Adds skeleton loading layouts and consistent error and empty states across the main views.
- Improves image loading placeholders and consistent poster sizing.
- Refines navigation, focus states, player controls, and scrollbar styling.
- Provides Windows installers and Android test APKs through downloadable GitHub Actions artifacts. This is an Actions build, not a published GitHub Release.

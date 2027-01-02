# Feed Friendly

Filter posts on Reddit, Bluesky, Inoreader and X with local keyword, account and regular expression rules. Each site has its own layout controls.

## Current source build 2027.1.2.2154

If the columns appear only when you open the popup, check the site's access first. In Zen, right-click Feed Friendly, select **Manage Extension → Permissions and data**, and enable only the sites where you want automatic filtering. Reload those feeds. A page with no site access cannot start the content script or retry a settings read.

The settings page and toolbar popup follow the browser’s light or dark theme. Choose **Settings → Show sites** to keep only the sites you use in the menus. Check at least one site and click **Done**. This choice stays in the current browser profile and takes effect separately from **Save changes**. It does not disable filtering or remove rules, layouts or permissions. Backups and optional sync still cover all sites.

**All sites** always includes every supported site. A hidden site’s existing regex rules still show their scope. **Edit rule** can open the matching entry for a hidden site without changing your menu choices.

In the popup, **Review hidden posts** shows recent matches. The Reddit and X feed counts can include posts that have already scrolled off the page. **Show once** reveals a post without changing your rules. **Pause in this tab** pauses filtering until you resume or reload. **More** contains export and diagnostics.

### Feed behavior

**Show newer posts first** is on by default when you use multiple columns. To keep a site's original order, choose the site in **Settings → Layout**, clear that checkbox and save. Your column count and width stay the same. The choice stays on this device during sync. Manual backups include any opt-outs, so restore those backups with this build or later.

On Reddit and Bluesky, incoming posts can sort into the first screen for up to one second after the first dated posts appear. Scrolling ends that window immediately. Returning to the top keeps the visible posts in place.

The layout sorts incoming posts together with a limited number of posts below the screen. As images load, it can change columns farther down to keep newer posts higher. Posts you are reading stay in their columns. You can still see a newer post below an older one when the site delivers it late, when a thread interrupts the feed or when dates are missing. Dates affect visual placement only. Keyboard navigation follows the site's underlying order. Single-column views keep their original order.

- **Reddit** compares incoming groups of up to 128 dated posts with earlier posts in the same Reddit section on Home, [News](https://www.reddit.com/news/), Popular, r/all, communities and custom feeds. When you scroll down at least one screen and return to the top, the layout checks the last 256 slots for complete groups it can sort below the screen. Explicit sort URLs such as New, Top and Best, searches, profiles and Old Reddit keep their original order.
- **Bluesky** compares groups of up to 30 dated posts on Home, feeds and lists. Linked replies stay with their parent. Posts without a usable date keep their place.
- **X** uses the timeline event ID on Following and Retweets. The layout can combine two groups of up to two cards per column to limit movement when X replaces posts as you scroll.
- **Inoreader** keeps your chosen reading order in magazine view. Use its built-in newest or oldest first setting.

On X Home, posts fill the shortest column as you scroll. Filtered posts give up their space, and the badge counts each hidden post once during a feed session, even when X removes it and brings it back. Single videos are centered within the post. On wide screens, Search sits beside the timeline tabs and the other sidebar panels stay hidden.

When you open a post and go Back, Feed Friendly tries to return to the same card. It also saves the card position before fullscreen playback and waits for the original column width after a slow pop-out. Scrolling or pressing a key cancels the adjustment. X controls playback and sound.

Fast scrolling can still briefly show a blank area or move posts while X loads the next group. Wheel and keyboard scrolling remain unrestricted.

Use the [signed download](https://github.com/thepick/feed-friendly/releases/latest) for regular browsing. The build instructions below reproduce the unsigned package.

## Optional Dropbox sync

The source on main includes an experimental Dropbox build for Zen and Firefox. The signed release below remains local-only. The two builds use different extension IDs and store their settings separately. Use a separate browser profile for testing.

### Build with your own Dropbox app

Use Python 3 and Node.js. Configure a Dropbox app with App Folder access and the `files.content.read` and `files.content.write` scopes. Use the same app in both browsers. Register the exact callback returned by `browser.identity.getRedirectURL()` for the Dropbox extension. You can read it in the extension's debugging console after loading the XPI. Keep the extension ID unchanged.

~~~powershell
$env:FEED_FRIENDLY_DROPBOX_APP_KEY = Read-Host 'Dropbox app key'
python sync_package.py
Remove-Item Env:FEED_FRIENDLY_DROPBOX_APP_KEY
~~~

The app key is a public client identifier embedded in the package. Never enter an app secret, access token or password as the key. The sign-in flow uses PKCE.

1. In `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and select `dist/dropbox/Feed-Friendly-Dropbox.xpi`.
2. Open **Sync**, enable Dropbox sync and sign in. Start with sample rules. Review changes before confirming the first sync. Repeat in the second test profile.
3. Check **Sync preferences** for the last confirmation and the local recovery copy. After a browser restart, reload the temporary extension if necessary and sign in again. Reconnect to the same account to sync pending edits.

### Privacy and recovery

The extension connects directly to Dropbox. It sends saved rules, account and feed filters, and optional layouts to your app folder. The sync file contains readable JSON, including daily backups. Keep it private. The extension uses the Dropbox account ID locally to prevent account mix-ups. Access tokens stay in browser session storage. No publisher server receives your settings.

- **Backup history** keeps the state before the first change of each UTC day. The default retention is 30 days. On a healthy connection, restoring a date updates the shared settings.
- **Review repair** lets you remove unreadable entries after confirmation. Readable dates remain available. Duplicate dates block cleanup. If the entire file is unreadable, use a local copy or check Dropbox version history.
- **Review local copy** works even after the sign-in expires. **Restore here and stop sync** replaces local settings and leaves Dropbox unchanged. Disconnecting clears this profile's recovery copy. If a restore replaced settings, use **Advanced → Backups → Export before last sync** to save the prior settings.

### Check Dropbox sync without a live account

For a test build, use `fixture-client` as the app key. Build using the command above, then run the following with the two browser executable paths. These tests use disposable profiles, simulated authorization and a loopback Dropbox service.

~~~powershell
python test/dropbox_roundtrip.py $zen $firefox
python test/dropbox_reliability.py $zen $firefox
python test/dropbox_recovery.py $zen $firefox
python test/dropbox_restart.py $zen $firefox
python test/dropbox_retry.py $zen
python test/dropbox_retry.py $firefox
~~~

The Dropbox adapter handles sign-in, network requests and versioned files in `src/dropbox-*.js`. The coordinator, merge rules, browser storage and settings UI live in separate `src/sync-*.js` modules and `src/sync.js`. The standard build omits these modules and Dropbox permissions.

## Skip a word in one phrase

Under **Keywords → All sites → Keyword exceptions**, enter one pair per line, for example `crane | paper crane`. The word must occur once in the longer phrase. Use single spaces. Feed Friendly ignores case and only skips that occurrence. “A paper crane beside a construction crane” still matches the second crane. Other keywords, account blocks and regex rules still apply. **Always allow** continues to show the whole post.

Exceptions travel with a settings export. Keep an export from before the update for older versions, which cannot import the new optional field. When a temporary install ends, older builds read the original settings format and retain the new regex rules. They ignore keyword exceptions and can drop them on the next save. Keep the new export for reimport.

## Install or update the signed local-only release in Zen or Firefox

Version **2027.1.2.2154** requires a Firefox 140 or newer compatible browser.

1. If upgrading, keep the existing extension installed. In Feed Friendly, go to **Open settings → Advanced → Backups → Export draft**. Keep the file private.
2. Download the signed XPI from Releases. Open the browser's Add-ons Manager, select the gear menu and choose **Install Add-on From File**. Select the XPI and review the permissions.
3. Verify your rules before importing any backup. Reload open feed tabs to use the new code. Avoid running another filter or column layout on the same feed.

The build script produces an unsigned package for local testing. Use **Load Temporary Add-on** on the browser's debugging page in a separate profile. Temporary installations unload on restart.

## Diagnostics

Open the toolbar popup, choose **More → Diagnostics** and turn on recording for the affected site. Reproduce the problem, choose **Mark issue** and export JSON before reloading. Each tab holds its own log in memory. Recording preferences apply across regular tabs on that site. Turn recording off when finished.

The scripting permission allows a packaged observer to check for the next page on modern Reddit when Reddit diagnostics are enabled. The observer checks the response to Reddit's own feed request. It makes no additional requests. The report records whether the response indicates another page, an explicit end or an inconclusive result. An end marker does not imply that no older articles exist.

## Known limits in 1957

In two live Reddit News runs, the average gap between diagnostic samples on returns to the top was 5.47 seconds, down from 17.77 seconds in the earlier 1933 run. The screen could still go blank briefly. Filtering new arrivals sometimes took longer, with maximum waits of 5.94 and 8.24 seconds versus 4.87 seconds previously. These samples used changing live feeds. Timer gaps do not measure how long a blank screen remained visible.

## Controls

- **Keywords** applies to every supported site by default. Choose **All sites** or a single site. Enter one word or phrase per line under **Block** or **Always allow**. An allowed term takes priority over a block. Large lists have separate page controls. **Test a headline** checks draft keywords for a single site without changing the feed. Use **Show rule** to jump to the matching line.
- **Accounts & feeds** handles authors and communities on Reddit, accounts on Bluesky and X, and feed names on Inoreader. X checks the original author.
- **Layout** controls columns for each site. Use modern Reddit, a Bluesky feed, Inoreader magazine view or X Home's Following or Retweets timeline. When there is room on X Home, Feed Friendly moves Search beside the tabs and hides the panels below it.
- **Advanced** contains regex rules and backups. New patterns start disabled. Test patterns before enabling them. A worker timeout leaves the post visible. Review diagnostics or retry from the warning.
- Right-click a supported post or selected text for quick rules. **Alt+Shift+F** opens settings. Use **Alt+Shift+F10** on a supported focused post for quick rules. Browser or system shortcuts may take priority.

## Local data

The add-on stores your configuration separately from the userscript. The two do not sync. Backups are plain JSON and can contain private terms and handles. Keep them private. The importer recognizes older v2–v6 combined backups. New files use the Feed Friendly identifier and are intended for this add-on. Retain the original export for rollback. Only recent matches in the current feed tab are kept in memory, up to 300. The site may recycle or remove older posts.

The manifest limits injection to www.reddit.com, old.reddit.com, bsky.app, inoreader.com, www.inoreader.com and x.com over HTTPS. A background writer validates revisions and serializes saves. If a different tab saves first, export your draft before reloading. The editor's **Undo save** reverses its most recent save until the editor reloads or another save supersedes it.

## Source and checks

Build with Python 3 and Node.js. There is no package installation. Run these commands in the extracted source directory.

```powershell
python build.py 2027.1.2.2154
node --test test/*.test.cjs
python test/ui.py
python test/ui.py --dark
python test/site_menu.py
python test/diagnostics.py
python test/sites.py
python test/inoreader_updates.py
python test/bluesky_layout.py
python test/x_home.py
python test/x_masonry.py
python test/x_grid_updates.py
python test/incremental.py
python test/offscreen.py
python test/news.py
python test/news_order.py
python test/feed_order.py
python test/export.py
python test/export.py --dark
```

Omit the version for a new Bangkok date and time. The XPI is under dist. The build checks JavaScript syntax, legacy display names, restricted network calls and the embedded Rust module digest. The optional UI test accepts a local backup filename as its sole argument for an additional import and saved-state comparison.

To compare scrolling with build 1714, run `python test/scroll.py path/to/Feed-Friendly-2027.1.1.1714.xpi 6 newsgrid newsgridfilter newsgridbulk populargrid populargridfilter populargridbulk` after building the current version. The test alternates the builds on identical synthetic feeds, checks card geometry and filtering, and records timings and same-column age reversals in `dist/scroll.jsonl`. The bulk test replaces 120 posts with placeholders and restores them on a jump to the top.

The integration tests launch their own headless Zen process with an ephemeral profile. Set FEED_BROWSER to point to another compatible Firefox executable. Only the test process enables Marionette system access to navigate to its own extension pages. Never point it at a personal profile. The site harness substitutes loopback hosts and test routes in a temporary copy and leaves the packaged XPI untouched. No fixtures, automation or personal rules are in the XPI.

The renderer and controls are in web and src/options.js. Feed adapters and layout modules are named by site. src/app.js manages the active document. src/background.js owns writes and toolbar state. src/worker-host.js and src/worker-port.js connect each feed to its isolated regex worker. The Rust source, license information and prebuilt candidate matcher are included.

## Incremental type checks

Use `python test/rolling.py` to check staged arrivals, delayed media and scroll anchors in a disposable Zen profile. For paired timing runs, pass the path to build 1952 and a pair count. `python test/scroll.py dist/Feed-Friendly-2027.1.1.1952.xpi 3 newsgridrolling newsgridrollingfilter populargridrollingbulk` checks the longer feeds. These modes compare the total number of newer cards following older ones in screen order across runs. Review frame times separately. The fixtures contain synthetic posts and use local URLs only.

The Reddit grid uses JSDoc and strict JavaScript checking. The extension still builds with Python and Node alone. TypeScript is only a development check and is never bundled. The checked scope is listed in tsconfig.json.

With TypeScript 5.9.3 available, run `tsc -p tsconfig.json` from the source directory. You can also point Node at a local TypeScript installation's lib/tsc.js and pass the same arguments. The check emits no files. The declarations in types/grid.d.ts describe the grid settings, cached slots and globals supplied by the content script bundle. The compile-only tests in test/grid-types.ts verify valid calls and require diagnostics for invalid values. Add files to the configuration as their interfaces are typed. Run the browser tests separately to check behavior and layout.


## Pattern delivery

Each private feed connection sends up to eight checks at once. Only fields used by the active rules cross the port. The background host gives each post its own 750 ms watchdog and returns individual results in order. A lost connection gets one retry per submitted post. A reported regex timeout skips that input and starts a new worker with the current rules.

While waiting for startup or the next result, the tab counts ten scheduled half-second intervals. A stalled tab can take longer to run those timers. After 30 seconds of wall time the next timer schedules expiration, giving queued replies one final event-loop turn. These bounds apply per wait, subject to browser scheduling. Peak round trip includes time in the batch and time waiting for the tab. Settings validation still uses its own local worker.

## Export hidden posts

Open the green bird and choose **More → Export hidden posts**. Choose **Current tab** or **All open feed tabs**, select **JSON** or **CSV**, and click **Download**. Leave the popup open until the download starts. Check the message for unavailable tabs. An empty list produces no file.

Use CSV to sort by rule and scan the matched text and context. JSON keeps the original text of spreadsheet-sensitive values. For each post, compare the matching field with the configured rule field. A regex set to `any` can match image alt text even when the headline looks fine. The report includes only the first rule that hid each post. Export before using **Show once** or changing rules.

Each tab contributes its current list of up to 300 recent matches. The report numbers tabs within that export and keeps duplicate appearances across tabs. It separates private and regular windows. A reload, feed change, or recycled post can remove entries. No long-term log is kept.

Files can contain private terms, authors, links, and excerpts. Keep them local. Query strings and fragments are removed from post links, which can make some article links incomplete. Long matches keep the first and last 256 UTF-16 code units and set `truncated` to true. CSV prefixes formula-like values with an apostrophe. Use **Export draft** for a restorable settings backup.

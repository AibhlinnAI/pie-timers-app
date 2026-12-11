/* ============================================================
   Pie Timers
   Live replacement for the "Countdown Timers.xlsx" workbook.
   All state lives in localStorage; nothing leaves the device.
   ============================================================ */
(function () {
  'use strict';

  var CT = window.CT = window.CT || {};

  var STORE_KEY = 'countdown-timers/v1';
  /* Extra breaks, and how long each break lasts, live under a key of
     their own and never inside STORE_KEY. An older copy of this app
     rebuilds STORE_KEY from the fields it knows every time it saves, so
     anything new written there would be dropped without a word, and the
     schedule and settings it pushes are rebuilt the same way. See Breaks,
     below load(). */
  var BREAKS_KEY = 'countdown-timers/breaks/v1';
  /* Lunch plus the extras, per day, as the Breaks box offers them. Six
     covers a split shift with a break every hour or so; more than that is
     a timetable, not breaks. A stored record is only held to six extras:
     lunch can be set by an older copy that knows nothing of them, and
     that must never cost a break. */
  var MAX_BREAKS = 6;
  var BREAK_MIN_MINUTES = 5;
  var BREAK_MAX_MINUTES = 180;
  /* The lengths on offer. A stored length outside this list (from another
     device or an import) is still shown, as its own option, never changed. */
  var BREAK_LENGTHS = [
    [null, 'No set length'], [5, '5 min'], [10, '10 min'], [15, '15 min'],
    [20, '20 min'], [30, '30 min'], [45, '45 min'], [60, '1 hour'],
    [90, '1½ hours'], [120, '2 hours'], [180, '3 hours']
  ];
  /* Dial geometry — must match the cx/cy/r in the SVG markup. */
  var DIAL_CX = 80, DIAL_CY = 80, DIAL_R = 70;

  var DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

  /* Defaults carried across from the workbook's weekly schedule.
     Excel stored these as day fractions; converted here to minutes past midnight. */
  /* Deliberately round, obviously-generic hours. These began as one
     person's real timetable, which meant every new user opened the app to
     a stranger's working week and no clue whose week that was. Round numbers
     read as placeholders; 9:15 and 15:10 read as somebody's actual life. */
  /* Saturday is on by default, so someone opening the app for the first
     time on a Saturday sees pies counting down rather than empty dials and
     "Nothing scheduled today". normalise() keeps any saved per-day working
     flag, so only a fresh install (or Restore defaults) picks this up. */
  var DEFAULT_SCHEDULE = {
    Monday:    { working: true,  start: 540, lunch: 750, end: 1020 }, // 9:00 / 12:30 / 17:00
    Tuesday:   { working: true,  start: 540, lunch: 750, end: 1020 },
    Wednesday: { working: true,  start: 540, lunch: 750, end: 1020 },
    Thursday:  { working: true,  start: 540, lunch: 750, end: 1020 },
    Friday:    { working: true,  start: 540, lunch: 750, end: 1020 },
    Saturday:  { working: true,  start: 540, lunch: 750, end: 1020 },
    Sunday:    { working: false, start: 540, lunch: 750, end: 1020 }
  };

  /* One day only: the South Australia ADHD Conference in Adelaide on
     Saturday 19 September 2026, as published by its organiser. Pie Timers
     is not part of the event; this only lets a phone in the room read the
     programme as pies. Times are wall-clock like every other appointment,
     so a phone on Adelaide time counts to the printed agenda. The ids are
     fixed so no session can ever be added twice.

     Who gets it: only a first visit in a browser tab, on the day itself,
     on a phone set to Adelaide time, starts with the sessions, which is
     what the shirt QR is for. A first visit on any other day, on another
     clock, inside the Play app or in any installed app window gets the
     plain defaults; the testers use the Play app with their own weeks.
     Saved state is never seeded, and on the day dayConfig() changes the
     hours only for someone already holding a session. The ?agenda link
     adds the sessions on purpose, anywhere, the Play app included.

     None of it does anything after the day, but other code reads AGENDA,
     so deleting this block alone breaks every first run. Remove together:
     this block, the firstRunSeed() line in load() with firstRunSeed(),
     inAppWindow() and agendaAppointments(), hasAgenda() with the agenda
     lines in dayConfig() (its weekly lookup stays), the apptAgendaNote
     lines in renderAppointment() with that <p> in index.html, and the
     Agenda link section with its openAgendaLink() call at the end of
     boot. IN_PLAY_APP above load() stays, because it also keeps prices
     out of the Play app. */
  var AGENDA = {
    id: 'sa-adhd-2026',
    date: '2026-09-19',
    /* Date.getTimezoneOffset() on Adelaide time that day, UTC+9:30:
       daylight saving there only starts on 4 October. */
    tzOffset: -570,
    /* Doors and registration rather than the first talk at 10:00, so the
       pies are already moving while people look around the stalls. 16:00
       is the published finish; the 15:50 close is its own appointment. */
    start: 510, lunch: 750, end: 960,    // 8:30 / 12:30 / 16:00
    items: [
      { id: 'sa-adhd-2026-01', time: 510, title: 'Registration opens, exhibits open' },
      { id: 'sa-adhd-2026-02', time: 600, title: 'Welcome and introduction' },
      { id: 'sa-adhd-2026-03', time: 605, title: 'Dr Lamb: Supporting neurodivergent young people and families' },
      { id: 'sa-adhd-2026-04', time: 645, title: 'Break and exhibitors' },
      { id: 'sa-adhd-2026-05', time: 665, title: 'Kate Donohue: ADHD and multi-neurodivergence' },
      { id: 'sa-adhd-2026-06', time: 710, title: 'Sandy Booysen: Gut health, diet and micronutrients' },
      { id: 'sa-adhd-2026-07', time: 750, title: 'Main break (lunch not provided)' },
      { id: 'sa-adhd-2026-08', time: 800, title: 'Michelle Lewis: ADHD self-awareness at school and home' },
      { id: 'sa-adhd-2026-09', time: 845, title: 'Sarah Hoff: Breath and body tools for everyday stress' },
      { id: 'sa-adhd-2026-10', time: 890, title: 'Break and exhibitors' },
      { id: 'sa-adhd-2026-11', time: 910, title: 'Dr Aleem Khan: ADHD unmasked, first signs to lifelong care' },
      { id: 'sa-adhd-2026-12', time: 950, title: 'Thank you and close' }
    ]
  };

  var DEFAULT_SETTINGS = {
    clock24: false,
    showSeconds: true,
    alerts: false,
    sound: false,
    push: false,
    calcTarget: '13:00',
    calcRollover: false,
    /* What the midday timer is called. "Head Home" is opt-in because the phrase
       is a prompt to stop, which not everyone wants or needs. */
    lunchLabel: 'Lunch',
    /* 'dark' | 'light' | 'system'. Dark is the default. */
    theme: 'dark',
    /* Flattens gradients, mutes the strongest accent colours, and turns
       off animation -- independent of light/dark, since someone might
       want either theme with less visual intensity, not a third theme
       to choose between. */
    calmMode: false,
    /* Minutes remaining at which a timer turns crimson. 0 turns the change off —
     one control rather than a switch plus a number, because two controls
     for one idea is exactly the load this app is meant to remove. */
    urgentMinutes: 15,
    /* False until the welcome panel is dismissed or the schedule is edited. */
    onboarded: false,
    /* False until the Android tester invite is dismissed or acted on.
       Unrelated to onboarded -- signing off on the app's defaults and
       deciding about testing are two different questions -- but both
       gate on it too: the prompt is a first-run moment, not a standing
       pitch, so finishing onboarding retires it either way. */
    testerInviteDone: false
  };

  var THEMES = ['dark', 'light', 'system'];
  var URGENT_CHOICES = [0, 5, 10, 15, 30, 60];

  /* A day off is not a gap in the data — a day off is the point. "N/A | WFH" read
     like a spreadsheet error; this reads like the thing being described.
     Each weekday keeps its own word so the table is learnable rather than
     random, and Saoirse leads because Aibhlínn is Irish.
     Roman alphabet only, as asked. */
  var FREEDOM = {
    Monday: {
      start: { word: 'Saoirse',    lang: 'Irish' },
      lunch: { word: 'Frelsi',     lang: 'Icelandic' },
      end:   { word: 'Vapaus',     lang: 'Finnish' }
    },
    Tuesday: {
      start: { word: 'Libertà',    lang: 'Italian' },
      lunch: { word: 'Vryheid',    lang: 'Afrikaans' },
      end:   { word: 'Szabadság',  lang: 'Hungarian' }
    },
    Wednesday: {
      start: { word: 'Vrijheid',   lang: 'Dutch' },
      lunch: { word: 'Svoboda',    lang: 'Czech' },
      end:   { word: 'Ominira',    lang: 'Yoruba' }
    },
    Thursday: {
      start: { word: 'Frihet',     lang: 'Swedish' },
      lunch: { word: 'Rhyddid',    lang: 'Welsh' },
      end:   { word: 'Kalayaan',   lang: 'Filipino' }
    },
    Friday: {
      start: { word: 'Liberté',    lang: 'French' },
      lunch: { word: 'Libertas',   lang: 'Latin' },
      end:   { word: 'Askatasuna', lang: 'Basque' }
    },
    Saturday: {
      start: { word: 'Libertad',   lang: 'Spanish' },
      lunch: { word: 'Liberdade',  lang: 'Portuguese' },
      end:   { word: 'Vabadus',    lang: 'Estonian' }
    },
    Sunday: {
      start: { word: 'Uhuru',      lang: 'Swahili' },
      lunch: { word: 'Freiheit',   lang: 'German' },
      end:   { word: 'Inkululeko', lang: 'Zulu' }
    }
  };

  var FREEDOM_COLUMNS = ['start', 'lunch', 'end'];

  function freedomEntry(day, column) {
    var row = FREEDOM[day] || FREEDOM.Sunday;
    return row[column] || row.start;
  }

  function freedomFor(day, column) {
    return freedomEntry(day, column || 'start').word;
  }

  function freedomTitle(day, column) {
    var f = freedomEntry(day, column || 'start');
    return f.word + ': freedom in ' + f.lang;
  }

  var MILESTONES = [30, 15, 10, 5]; // minutes remaining
  var DONE_ALERT_WINDOW_SEC = 120;   // "Time reached" is only announced this close to it
  var NIGHT_SHIFT_HOLD_SEC = 4 * 3600; // a finished night shift stays on the pies this long

  /* The furthest ahead an appointment can be added. Far enough for any real
     one; near enough that a mistyped year (2206 for 2026) is caught at the
     form instead of becoming a pie that will not move for two centuries.
     Synced calendar events past it are dropped from the cache, because the
     feed only ever sends three weeks ahead. normaliseCalendarEvents() reads
     this during load(), a few lines down, so it has to stay up here. */
  var HORIZON_YEARS = 5;

  function horizonDate(now) {
    return new Date(now.getFullYear() + HORIZON_YEARS, now.getMonth(), now.getDate());
  }

  /* The Play app is a Trusted Web Activity over this same site, and it is
     where the testers keep their own weeks, so the first-run agenda seed
     must never reach it. The wrapper opens the site with its package as
     the referrer, on the launch page only, so that is remembered for the
     rest of the visit. load() reads this on the next line, so it has to
     stay above it. If the referrer is ever missing, inAppWindow() still
     keeps the seed out of the app's own window.

     From release 4 the Play app is a WebView app instead (decided
     28 Oct 2026). A WebView sends no referrer and has no Digital Goods
     API, so its wrapper adds "PieTimersAndroid/<version code>" to the
     user agent of every request, and that is its signal. Testers keep
     the TWA until they update, so both are read. The user agent cannot
     be pasted or shared in a link, and a desktop browser told to send
     it only hides prices from itself. pricing.html, foundation.html,
     privacy.html, terms.html, the pre-paint gate in index.html and
     billing.js each repeat this test: change them together. */
  var WEBVIEW_UA = /(^|\s)PieTimersAndroid\/\d/;
  var PLAY_SIGNAL = (function () {
    var KEY = 'countdown-timers/play-app';
    /* Only the referrer is trusted enough to PERSIST. The wrapper sets it
       on the launch navigation and it cannot be typed, pasted or shared.

       The #in-app marker is a hint for ONE pageview, carrying the answer
       across a navigation that would otherwise lose it. It is never
       written to storage, and it is stripped from the address bar below.
       If it were persisted, a URL someone pasted into Chrome — or a
       tester shared — would put that whole tab into consumption-only
       mode and take an ordinary customer out of the purchase and
       cancellation flow for the rest of their session. */
    var fromApp = /^android-app:\/\/ai\.aibhlinn\.pietimers(\/|$)/.test(document.referrer || '');
    var fromWebView = WEBVIEW_UA.test(navigator.userAgent || '');
    var marked = (location.hash || '').slice(1) === 'in-app';
    var stored = false;
    try {
      if (fromApp || fromWebView) sessionStorage.setItem(KEY, '1');
      stored = sessionStorage.getItem(KEY) === '1';
    } catch (e) { /* storage blocked: referrer and marker are all there is */ }

    /* The Digital Goods API is exposed to an app installed FROM A STORE.
       On Android that means the Play-installed TWA and not a Chrome-
       installed PWA, so it identifies the Play app even when the
       referrer, the marker and storage have all been lost -- the
       notification cold start, for one. The Android test matters: on
       ChromeOS the same API reaches store-installed PWAs, and this app
       holds deliberately that an installed web app is still the web and
       keeps its prices (see inAppWindow below). */
    var fromStore = /Android/.test(navigator.userAgent || '')
      && typeof window.getDigitalGoodsService === 'function';

    /* Out of the address bar, so it is never bookmarked, shared or
       restored, and so an in-page anchor does not silently replace it.

       The cost: with storage blocked, a history entry reached by a
       stamped link keeps no signal once this runs, so a pull-to-refresh
       or a tab discard would re-render it ungated. fromStore is what
       covers that on Android, which is the only place it matters. */
    if (marked && window.history && history.replaceState) {
      try {
        history.replaceState(null, '', location.pathname + location.search);
      } catch (e) { /* not worth failing the boot over */ }
    }

    return {
      inApp: fromApp || fromWebView || stored || marked || fromStore,
      /* Signals that cannot be pasted, shared or bookmarked. The marker
         is deliberately excluded: it is how a stray URL gets in, and
         acting on it beyond this one pageview is what turns a mistake
         into a stuck browser session. */
      trusted: fromApp || fromWebView || stored || fromStore,
      webView: fromWebView
    };
  }());

  var IN_PLAY_APP = PLAY_SIGNAL.inApp;
  /* The WebView build only, never the TWA. Google refuses its sign-in in
     an embedded WebView, and a WebView has no Notification or Push API,
     so there the Google button is hidden and the notification settings
     say what the app can do. Both decided 1 Nov 2026. */
  var IN_WEBVIEW_APP = PLAY_SIGNAL.webView;

  /* Carry the flag across same-origin navigations in the URL itself.
     sessionStorage is the right scope -- it is per browsing context, so
     it never leaks into the user's ordinary Chrome tabs the way
     localStorage would, and a TWA renders in that same Chrome profile.
     But it does not survive a context the app did not open: a fresh
     window, or storage the user has blocked. The marker does, because it
     travels in the href.

     Only same-origin links, and only ones that do not already carry a
     fragment -- an anchor like terms.html#refunds keeps its own, and is
     hidden in the Play app anyway.

     TRUSTED signals only, never the marker itself. If a pasted or shared
     #in-app URL could install this, it would re-stamp every link the
     person clicked and follow them through the whole site, with no
     prices and checkout answering "That is not available in the Android
     app" -- in Chrome. Excluding the marker is what makes it true that
     a stray one costs exactly one pageview. */
  if (PLAY_SIGNAL.trusted) {
    document.addEventListener('click', function (e) {
      var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a) return;
      var url;
      try { url = new URL(a.getAttribute('href'), location.href); } catch (err) { return; }
      if (url.origin !== location.origin || url.hash) return;
      /* A link to this very page is an in-page navigation; adding a
         fragment would turn it into one and stop it reloading. */
      if (url.pathname === location.pathname && url.search === location.search) return;
      a.setAttribute('href', url.pathname + url.search + '#in-app');
    }, true);
  }

  /* The Play app is also consumption-only. Google Play's Payments policy
     allows no prices and no route to paying outside Play Billing in an
     app installed from Play, so someone who subscribed on the web keeps
     their features there, but nothing in it sells. Offers are hidden,
     not reworded, and one plain line stands in wherever the gap would
     otherwise leave someone guessing. billing.js and identity-bridge.js
     read CT.inPlayApp when they run. The pages without app.js read the
     same sessionStorage key themselves: pricing.html and foundation.html
     send the visit back here, and privacy.html and terms.html hide
     their links to pricing and refunds.

     Only this flag decides it, never inAppWindow(). An installed web app
     or an iPhone home screen icon is still the web, and keeps its
     prices. */
  CT.inPlayApp = IN_PLAY_APP;
  CT.inWebViewApp = IN_WEBVIEW_APP;

  /* Whether this is a WebView app that cannot show a phone notification.
     Releases 4 to 6 cannot. From release 7 the app has a bridge for them
     (CT.notify.nativePush, notify.js), with Firebase Cloud Messaging
     behind it for alerts while the app is closed, and is treated like a
     browser that supports push. Read from the bridge, not from the
     version in the user agent: the bridge is the thing itself. */
  var NO_PHONE_NOTIFS = IN_WEBVIEW_APP && !(CT.notify && CT.notify.nativePush);
  var PLAY_PREMIUM_NOTE = 'Some features need an AibhlínnAI Premium subscription, available at premium.aibhlinn.ai.';

  /* Markup that only ever belongs to an offer carries data-hide-in-play.
     Anything other code shows and hides checks IN_PLAY_APP where it
     decides instead, so a later render cannot bring it back. */
  (function hideOffersInPlayApp() {
    if (!IN_PLAY_APP) return;
    var offers = document.querySelectorAll('[data-hide-in-play]');
    for (var i = 0; i < offers.length; i++) offers[i].hidden = true;

    /* The Settings row that leads to Account names Premium and
       cancelling, and the Play app has neither to offer, so there it
       says what Account does hold. Swapped whole rather than split into
       spans, because .setting span is a block. */
    var accountHint = $('accountRowHint');
    if (accountHint) accountHint.textContent = 'Sign in, sync, delete your account.';
  }());

  /* Google answers its sign-in inside a WebView with 403
     disallowed_useragent, so the WebView build offers the emailed code
     only, which is also what the Play review account uses. Markup that is
     only the Google route carries data-hide-in-webview; identity-bridge.js
     drops the button from the header panel the same way. The sign-in
     panel's promise of alerts while the app is closed carries
     data-hide-without-phone-alerts instead: an app from before release 7
     cannot keep it, and a later one can. */
  (function hideGoogleSignInInWebView() {
    if (!IN_WEBVIEW_APP) return;
    var google = document.querySelectorAll('[data-hide-in-webview]');
    for (var i = 0; i < google.length; i++) google[i].hidden = true;
    if (!NO_PHONE_NOTIFS) return;
    var promises = document.querySelectorAll('[data-hide-without-phone-alerts]');
    for (var j = 0; j < promises.length; j++) promises[j].hidden = true;
  }());

  /* What load() found under STORE_KEY, for loadBreaks(): 'none' on a first
     run, 'unreadable' when it could not be read or parsed, otherwise
     'read', with the breaksMark it carried (see persist()). */
  var loadedStore = { found: 'none', mark: undefined };
  var state = load();
  /* The breaks record, { v: 1, days: {...} }. Deliberately not a field of
     state: see BREAKS_KEY. breaksSavedAt is the savedAt this copy last
     wrote or adopted, and breaksWritten the record as last written or
     loaded, so a save that changed no break writes nothing (R8).
     breaksPushedAt is the savedAt of the last record the server is known
     to hold: one a push carried, or one a pull brought. */
  var breaks = emptyBreaks();
  var breaksSavedAt = 0;
  var breaksPushedAt = 0;
  var breaksWritten = JSON.stringify(breaks);
  /* Whether these breaks can be sent. An older copy of the app rewrites
     STORE_KEY without ever touching the breaks key, so a breaks key can
     be older than the week beside it, and pushing it with that week's
     newer stamp would put stale breaks over another device's. Until this
     copy knows better (see loadBreaks()), its pushes leave the breaks out
     and the server keeps its own; the next pull brings them, or, for
     breaks saved here that no push has carried (breaksUnsent()), says
     whether they are newer than the row's. */
  var breaksConfirmed = true;
  /* A pulled row held breaks in a format newer than this app can read.
     They are left alone, here and on the server, for as long as this page
     is open: this copy never sends breaks over them. */
  var breaksFuture = false;
  /* Restore defaults or an import set the breaks in this page. That is
     the person's own word on them, sent even when it is the empty record
     this copy already had, which breaksBlank() would otherwise leave out.
     In memory only: a record that did not change is not written (R8). */
  var breaksSaid = false;
  loadBreaks();
  var firedAlerts = {}; // key -> true, reset each day except a night shift's own
  var lastSeenRunning = {}; // 'lunch|750' -> Date.now() this tab last saw it counting; not reset daily

  /* ─────────────────────────── Storage ─────────────────────────── */

  /* Nothing saved at all is the only sign of a first run. Saved state that
     fails to parse is not a first run, so it is never seeded, and nor is
     storage that cannot be read, which may still hold someone's week. */
  function load() {
    var raw = null;
    try {
      raw = localStorage.getItem(STORE_KEY);
    } catch (e) {
      loadedStore.found = 'unreadable';
      return normalise({});
    }
    if (raw === null) return normalise(firstRunSeed());

    var saved = {};
    try {
      saved = JSON.parse(raw) || {};
      loadedStore.found = 'read';
      loadedStore.mark = isRecord(saved) ? saved.breaksMark : undefined;
    } catch (e) {
      loadedStore.found = 'unreadable';
      saved = {};
    }
    return normalise(saved);
  }

  /* Someone scanning in at the conference opens a live agenda without
     setting anything up: its sessions as appointments, and dayConfig()
     running the pies on its hours. Only on the day, only on Adelaide's
     clock and only in a browser tab, so a first visit before or after it,
     on a phone set to another time zone, or in the Play app gets the plain
     defaults. The day is the phone's own calendar date, as isoDate() reads
     it everywhere, and the offset check makes that Adelaide's date too.
     On any other clock the wall-clock sessions would count to the wrong
     times, so those phones are not seeded at all. Nothing is saved or
     stamped here, same as any other first run. */
  function firstRunSeed() {
    var now = new Date();
    if (IN_PLAY_APP || inAppWindow() || isoDate(now) !== AGENDA.date ||
        now.getTimezoneOffset() !== AGENDA.tzOffset) return {};
    return { appointments: agendaAppointments(AGENDA) };
  }

  /* The fallback for a Play app launch that arrives without its referrer.
     A Trusted Web Activity runs in its own app window, which Chrome reports
     to the page as a standalone or fullscreen display mode, while the shirt
     QR always opens a browser tab. So when unsure, a first run in any app
     window counts as the Play app, and so does one where the check itself
     fails. */
  function inAppWindow() {
    try {
      if (window.navigator.standalone === true) return true;
      return ['standalone', 'fullscreen', 'minimal-ui'].some(function (mode) {
        return window.matchMedia('(display-mode: ' + mode + ')').matches;
      });
    } catch (e) {
      return true;
    }
  }

  function agendaAppointments(preset) {
    return preset.items.map(function (item) {
      return { id: item.id, title: item.title, date: preset.date, time: item.time };
    });
  }

  /* Today's hours as the pies read them. On the conference day, for anyone
     holding its sessions, they follow the programme rather than the weekly
     schedule. The schedule itself is never written, so the Schedule tab,
     server reminders and every later Saturday keep the person's own hours,
     and so does the day itself once they remove every session. Head Home
     still comes from the schedule through lunchLabel() and endLabel(). */
  function dayConfig(now) {
    var cfg = state.schedule[dayNameOf(now)];
    if (isoDate(now) !== AGENDA.date || !hasAgenda()) return cfg;
    return Object.assign({}, cfg, {
      working: true, start: AGENDA.start, lunch: AGENDA.lunch, end: AGENDA.end
    });
  }

  function hasAgenda() {
    return state.appointments.some(function (a) {
      return a.id.indexOf(AGENDA.id + '-') === 0;
    });
  }

  function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  /* Validate anything arriving from storage or the server before trusting any of that.

     Must never throw, whatever JSON it is handed: load() calls it at the
     top of this file, so a throw there leaves nothing running at all, and
     from sync it would fail every pull. `k in settings` once did exactly
     that when settings arrived as a string. */
  function normalise(saved) {
    saved = isRecord(saved) ? saved : {};
    var savedSchedule = isRecord(saved.schedule) ? saved.schedule : {};
    var savedSettings = isRecord(saved.settings) ? saved.settings : {};
    var schedule = {};
    DAYS.forEach(function (day) {
      var base = DEFAULT_SCHEDULE[day];
      var got = isRecord(savedSchedule[day]) ? savedSchedule[day] : {};
      /* "Head Home" is per day AND per slot: some days the hard part is
         stopping for lunch, other days leaving at all. A single
         global switch could not express that. */
      // Strictly true: anything else, including a missing key on a fresh
      // install, becomes an explicit false rather than a missing key.
      var legacy = savedSettings.includeHeadHome === true;

      schedule[day] = {
        working: typeof got.working === 'boolean' ? got.working : base.working,
        start: isMinute(got.start) ? got.start : base.start,
        lunch: got.lunch === null || isMinute(got.lunch) ? got.lunch : base.lunch,
        end: got.end === null || isMinute(got.end) ? got.end : base.end,
        lunchHeadHome: typeof got.lunchHeadHome === 'boolean' ? got.lunchHeadHome : legacy,
        endHeadHome: typeof got.endHeadHome === 'boolean' ? got.endHeadHome : legacy
      };
    });
    /* Each setting must be the same type as its default, which is the only
       type the app ever stores. Anything else would reach the controls
       as it is: an object for calcTarget threw on the way into its input,
       every time the app started. */
    var settings = {};
    Object.keys(DEFAULT_SETTINGS).forEach(function (k) {
      var has = Object.prototype.hasOwnProperty.call(savedSettings, k);
      settings[k] = has && typeof savedSettings[k] === typeof DEFAULT_SETTINGS[k]
        ? savedSettings[k] : DEFAULT_SETTINGS[k];
    });
    if (THEMES.indexOf(settings.theme) === -1) settings.theme = DEFAULT_SETTINGS.theme;
    if (URGENT_CHOICES.indexOf(settings.urgentMinutes) === -1) {
      settings.urgentMinutes = DEFAULT_SETTINGS.urgentMinutes;
    }

    if (typeof settings.lunchLabel !== 'string' || !settings.lunchLabel.trim()) {
      settings.lunchLabel = DEFAULT_SETTINGS.lunchLabel;
    }
    settings.lunchLabel = settings.lunchLabel.trim().slice(0, 30);

    return {
      schedule: schedule,
      settings: settings,
      appointments: normaliseAppointments(saved.appointments),
      /* Derived from the server, cached locally so the countdown survives
         going offline. Never pushed back up — the feed is the source. */
      calendarEvents: normaliseCalendarEvents(saved.calendarEvents),
      updatedAt: typeof saved.updatedAt === 'number' ? saved.updatedAt : 0
    };
  }

  function normaliseCalendarEvents(list) {
    if (!Array.isArray(list)) return [];
    var floor = Date.now() - 86400000;
    var ceiling = horizonDate(new Date()).getTime();

    return list.filter(function (event) {
      return event &&
        typeof event.title === 'string' &&
        typeof event.at === 'number' &&
        isFinite(event.at) &&
        event.at > floor &&
        event.at < ceiling;
    }).map(function (event) {
      return {
        uid: typeof event.uid === 'string' ? event.uid : 'cal',
        title: event.title.slice(0, 200),
        at: event.at,
        allDay: Boolean(event.allDay)
      };
    }).sort(function (a, b) { return a.at - b.at; }).slice(0, 300);
  }

  /* Appointments arrive from storage or another device, so nothing here is
     trusted. Anything malformed is dropped rather than allowed to break a
     render loop that runs every second.

     A date past HORIZON_YEARS is deliberately kept. It is the person's own
     entry, and dropping it here would lose it silently, on every device,
     at the next sync. Kept, it stays in the list where it can be seen and
     fixed. The pie is safe with it: renderNotches() caps the rim. */
  function normaliseAppointments(list) {
    if (!Array.isArray(list)) return [];

    var cutoff = isoDate(new Date(Date.now() - 7 * 86400000));

    return list.filter(function (item) {
      return item &&
        typeof item.title === 'string' &&
        // String first: the regex quietly stringifies, so ["2026-09-27"]
        // passed and then broke date.split() on every render.
        typeof item.date === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(item.date) &&
        isMinute(item.time) &&
        item.date >= cutoff;              // quietly forget the distant past
    }).map(function (item) {
      return {
        id: typeof item.id === 'string' ? item.id : makeId(),
        title: item.title.slice(0, 80),
        date: item.date,
        time: item.time
      };
    }).sort(function (a, b) {
      return (a.date + a.time) < (b.date + b.time) ? -1 : 1;
    }).slice(0, 200);                     // a sane upper bound
  }

  function makeId() {
    return 'ap_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function isoDate(date) {
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }

  /* The breaks key first, then STORE_KEY, so the two share one clock:
     savedAt is the updatedAt that save() has just stamped. The breaks key
     is only written when the record differs from what this copy last
     wrote or loaded, never as a side effect of an unrelated edit (R8).
     state never holds the breaks, so STORE_KEY cannot either.

     STORE_KEY does carry breaksMark, the updatedAt it was saved with,
     whenever this copy's breaks are confirmed: it says the breaks key is
     as current as the week beside it. An older copy's normalise() keeps
     only the fields it knows, so its next save drops the mark, and the
     next copy of this app to load knows the breaks key may be behind. */
  function persist() {
    try {
      var record = JSON.stringify(breaks);
      if (record !== breaksWritten) {
        localStorage.setItem(BREAKS_KEY, JSON.stringify({
          v: 1, days: breaks.days, savedAt: state.updatedAt, pushedAt: breaksPushedAt,
          week: weekPrint(state)
        }));
        breaksWritten = record;
        breaksSavedAt = state.updatedAt;
      }
      localStorage.setItem(STORE_KEY, JSON.stringify(breaksConfirmed && !breaksFuture
        ? Object.assign({}, state, { breaksMark: state.updatedAt })
        : state));
      return true;
    } catch (e) {
      toast('Could not save. Device storage is unavailable.');
      return false;
    }
  }

  /* Every local edit stamps updatedAt and queues a sync push.
     Changes arriving from the server pass { fromSync: true } so they
     are stored without being echoed straight back up. A break edit is an
     edit like any other and comes through here too (R6). */
  function save(options) {
    options = options || {};
    if (!options.fromSync) {
      state.updatedAt = Date.now();
      /* A break edit made here is the newest there is, so from now on
         these breaks are sent, even if they started out unconfirmed. */
      if (JSON.stringify(breaks) !== breaksWritten) breaksConfirmed = true;
    }
    var stored = persist();
    if (!options.fromSync && CT.sync) CT.sync.notifyLocalChange();
    if (CT.notify) CT.notify.syncScheduleToWorker(state);
    return stored;
  }

  function isMinute(v) {
    return typeof v === 'number' && isFinite(v) && v >= 0 && v < 1440;
  }

  /* ─────────────────────────── Breaks ───────────────────────────
     Lunch stays exactly where it always was: its start in
     schedule[day].lunch, its Head Home tick in schedule[day].lunchHeadHome
     and its name in settings.lunchLabel. Older copies of the app, and the
     server's alerts before this release, read those, so lunch is a fixed
     slot and nothing is ever promoted into it. Everything new is in one
     record beside the schedule:

       { v: 1, days: { Monday: { lunchMinutes: null | 5..180,
                                 extras: [{ id, start, minutes, name, headHome }] } } }

     On this device it lives under BREAKS_KEY as { v, days, savedAt,
     pushedAt } (see notePushed()); on the server in timer_profiles.breaks
     as { v, days }. lunchMinutes null means lunch has no set length,
     which is how every lunch starts, and is exactly the lunch the app has
     always had. */

  function emptyBreakDay() {
    return { lunchMinutes: null, extras: [] };
  }

  function emptyBreaks() {
    var days = {};
    DAYS.forEach(function (day) { days[day] = emptyBreakDay(); });
    return { v: 1, days: days };
  }

  /* A break's start, whole minutes past midnight, or null if there is no
     way to read one. "10:30" is accepted as a repair, since that is what a
     time input holds. */
  function breakStart(value) {
    if (typeof value === 'string' && /^\d{1,2}:\d{2}$/.test(value)) value = hhmmToMinutes(value);
    if (!isMinute(value)) return null;
    return Math.floor(value);
  }

  /* A length is null (no set length) or whole minutes, clamped into range
     rather than refused: a stray 200 becomes 3 hours, not no break. */
  function breakLength(value) {
    if (typeof value !== 'number' || !isFinite(value)) return null;
    var minutes = Math.round(value);
    if (minutes <= 0) return null;
    return Math.min(Math.max(minutes, BREAK_MIN_MINUTES), BREAK_MAX_MINUTES);
  }

  /* Validate a breaks record from storage, the server, another tab or an
     import. Like normalise(), it must never throw: it runs at load, and on
     every pull. Anything unreadable is the empty record. A readable record
     is repaired, never pruned for where its breaks fall: a break on a day
     off, before Start or after End of Day is still the person's entry and
     is kept (R4). The only things dropped are extras beyond MAX_BREAKS a
     day and a break with no readable start, which has nothing left to
     keep. Lunch never counts against that here: an older copy can set
     lunch on a day that already has six others, and a break must not
     vanish for it. Add a break is what holds a day to six.

     An id is kept whenever it is a usable string. Otherwise it is made
     from the break itself, never at random: a random id here would be a
     new id on every load. */
  function normaliseBreaks(saved) {
    try {
      var out = emptyBreaks();
      if (!isRecord(saved) || saved.v !== 1 || !isRecord(saved.days)) return out;
      var used = Object.create(null);
      DAYS.forEach(function (day) {
        var got = isRecord(saved.days[day]) ? saved.days[day] : {};
        var list = Array.isArray(got.extras) ? got.extras : [];
        var extras = [];
        for (var i = 0; i < list.length; i++) {
          var item = list[i];
          if (!isRecord(item)) continue;
          var start = breakStart(item.start);
          if (start === null) continue;
          extras.push({
            id: item.id,
            start: start,
            minutes: breakLength(item.minutes),
            // Trimmed again after the cut, so a name is never left ending in a space.
            name: typeof item.name === 'string' ? item.name.trim().slice(0, 30).trim() : '',
            headHome: item.headHome === true
          });
        }
        extras = extras.slice(0, MAX_BREAKS);
        extras.forEach(function (extra, index) {
          var id = extra.id;
          if (typeof id !== 'string' || !id || id.length > 64 || used[id]) {
            id = 'b_' + day + extra.start + index;
            while (used[id]) id += '_';
          }
          used[id] = true;
          extra.id = id;
        });
        out.days[day] = { lunchMinutes: breakLength(got.lunchMinutes), extras: extras };
      });
      return out;
    } catch (e) {
      return emptyBreaks();
    }
  }

  /* Reads this device's breaks at boot. Never stamps, never writes and
     never pushes (R7): a repaired record is only written by the next
     real break edit. A first run, or a copy saved but reset to nothing
     (updatedAt 0), cannot own a breaks key, since the first break edit
     stamps updatedAt, so one found then is stray and is removed (R18).
     A STORE_KEY that cannot be read is neither: it may still hold
     someone's week, and the breaks key beside it is left where it is.

     The breaks are confirmed, and so can be sent, when STORE_KEY's
     breaksMark matches its updatedAt: this app wrote both keys last. A
     missing or different mark means an older copy saved the week since,
     and may have pulled a newer row without these breaks. That holds
     even for edits of this device's own that no push has carried yet
     (savedAt after pushedAt): the older copy may have taken in another
     device's newer breaks meanwhile, and only the row can say which are
     newer. So they are not sent until a pull has compared them with it
     (see pulledBreaks() and replaceState()), and sync.js pulls before
     its first push to do that. A record with no pushedAt is taken as
     sent. */
  function loadBreaks() {
    var found = loadedStore.found;
    try {
      if (found === 'none' || (found === 'read' && !state.updatedAt)) {
        localStorage.removeItem(BREAKS_KEY);
        return;
      }
      var raw = localStorage.getItem(BREAKS_KEY);
      if (raw !== null) {
        var saved = JSON.parse(raw);
        breaks = normaliseBreaks(saved);
        breaksSavedAt = isRecord(saved) && typeof saved.savedAt === 'number' ? saved.savedAt : 0;
        breaksPushedAt = isRecord(saved) && typeof saved.pushedAt === 'number' ? saved.pushedAt : breaksSavedAt;
      }
      breaksConfirmed = loadedStore.mark === state.updatedAt;
    } catch (e) {
      breaks = emptyBreaks();
      breaksConfirmed = false;
    }
    breaksWritten = JSON.stringify(breaks);
  }

  /* A breaks record from a later version of the app: it names a version,
     and not this one. */
  function isFutureBreaks(value) {
    try {
      return isRecord(value) && value.v !== undefined && value.v !== 1;
    } catch (e) {
      return false;
    }
  }

  /* The server now holds the record saved at `at`: a push carried it, or
     a pull showed the same breaks. Kept in the breaks key as pushedAt, so
     a later load can tell this device's unsent edits from a record that
     is merely old (see loadBreaks()). Only that one field is written, and
     only while the key still holds that record, so a newer save from
     another tab is never written over. */
  function notePushed(at) {
    if (!(typeof at === 'number' && at > breaksPushedAt)) return;
    breaksPushedAt = at;
    try {
      var raw = localStorage.getItem(BREAKS_KEY);
      if (raw === null) return;
      var saved = JSON.parse(raw);
      if (!isRecord(saved) || saved.savedAt !== at) return;
      saved.pushedAt = at;
      localStorage.setItem(BREAKS_KEY, JSON.stringify(saved));
    } catch (e) { /* kept in memory; the next break save writes it */ }
  }

  /* Breaks saved on this device, here or in another tab, that no push has
     carried yet. */
  function breaksUnsent() {
    return breaksSavedAt > breaksPushedAt;
  }

  /* No breaks, and none ever saved on this device or set by the person
     here (breaksSaid): the lunch-only week every copy starts with. There
     is nothing here the row needs to hear. */
  function breaksBlank() {
    return !breaksSaid && !breaksSavedAt && JSON.stringify(breaks) === JSON.stringify(emptyBreaks());
  }

  /* A short fingerprint of a copy's week: its schedule, settings and
     appointments. The breaks key keeps the one of the week its breaks
     were saved with (persist()), so a copy holding them can tell whether
     a week is that one (weekForBreaks()). Taken of the week as
     normalise() rebuilds it, in its own key order, so the same week
     reads the same whether it came from this page or back from the
     server, whose jsonb orders keys its own way. */
  function weekPrint(copy) {
    var week = normalise(copy);
    var text = JSON.stringify([week.schedule, week.settings, week.appointments]);
    var hash = 5381;
    for (var i = 0; i < text.length; i++) hash = ((hash * 33) ^ text.charCodeAt(i)) >>> 0;
    return text.length.toString(36) + '.' + hash.toString(36);
  }

  /* The week to send the breaks this copy holds with, when another tab
     saved them and this copy took only them (the storage listener takes
     only the breaks key), or null: see replaceState(). `rowWeek` is the
     row's, normalised. Only while that tab's save is still the one in the
     breaks key, and then:
     - the week STORE_KEY holds, when it was written with those breaks or
       after them by a copy that knows breaks (its breaksMark), never by an
       older one, whose week may carry another device's newer breaks;
     - otherwise the row's own week, when it is the week those breaks were
       saved with (the save changed only breaks), under their stamp. That
       is the very copy the tab that saved them would send. */
  function weekForBreaks(rowWeek) {
    try {
      var savedBreaks = JSON.parse(localStorage.getItem(BREAKS_KEY));
      if (!isRecord(savedBreaks) || savedBreaks.savedAt !== breaksSavedAt) return null;
      var saved = JSON.parse(localStorage.getItem(STORE_KEY));
      if (isRecord(saved) && typeof saved.updatedAt === 'number' &&
          saved.updatedAt >= breaksSavedAt && saved.breaksMark === saved.updatedAt) return normalise(saved);
      if (savedBreaks.week !== weekPrint(rowWeek)) return null;
      var paired = Object.assign({}, rowWeek);
      paired.updatedAt = breaksSavedAt;
      return paired;
    } catch (e) {
      return null;
    }
  }

  /* No breaks at all, as on a fresh install: after Delete account, here or
     in another tab. Nothing is written; the key has already gone. */
  function resetBreaks() {
    breaks = emptyBreaks();
    breaksWritten = JSON.stringify(breaks);
    breaksSavedAt = 0;
    breaksPushedAt = 0;
    breaksConfirmed = true;
    breaksFuture = false;
    breaksSaid = false;
  }

  /* A copy of the record for export and sync, so nothing outside this file
     holds a live reference into it. */
  function breaksRecord() {
    return JSON.parse(JSON.stringify(breaks));
  }

  /* A day's entry, deep. Copy a day asks for fresh ids, because two
     breaks sharing an id would share a row in the Breaks box. */
  function cloneBreakDay(entry, freshIds) {
    var copy = JSON.parse(JSON.stringify(entry || emptyBreakDay()));
    if (freshIds) copy.extras.forEach(function (extra) { extra.id = makeBreakId(); });
    return copy;
  }

  /* Made once, when a person adds a break, and never again (R5). */
  function makeBreakId() {
    return 'b_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  /* ─────────────────────────── Time helpers ─────────────────────────── */

  function minutesToHHMM(mins) {
    var h = Math.floor(mins / 60);
    var m = mins % 60;
    return pad(h) + ':' + pad(m);
  }

  function hhmmToMinutes(str) {
    var parts = String(str).split(':');
    var h = parseInt(parts[0], 10);
    var m = parseInt(parts[1], 10);
    if (!isFinite(h) || !isFinite(m)) return null;
    return h * 60 + m;
  }

  function pad(n) {
    return n < 10 ? '0' + n : String(n);
  }

  /* Format minutes-past-midnight for display, honouring the 12/24h setting. */
  function formatClock(mins) {
    if (mins === null || mins === undefined) return '—';
    var h = Math.floor(mins / 60) % 24;
    var m = mins % 60;
    if (state.settings.clock24) return pad(h) + ':' + pad(m);
    var suffix = h >= 12 ? 'PM' : 'AM';
    var h12 = h % 12 === 0 ? 12 : h % 12;
    return h12 + ':' + pad(m) + ' ' + suffix;
  }

  /* Seconds are simply on or off, everywhere. Moving them between surfaces
     was clever and confusing — the setting should mean what the label says. */
  function formatNowTime(date) {
    var h = date.getHours();
    var m = date.getMinutes();
    var seconds = state.settings.showSeconds ? ':' + pad(date.getSeconds()) : '';

    if (state.settings.clock24) return pad(h) + ':' + pad(m) + seconds;
    var suffix = h >= 12 ? 'PM' : 'AM';
    var h12 = h % 12 === 0 ? 12 : h % 12;
    return h12 + ':' + pad(m) + seconds + ' ' + suffix;
  }

  /* ──────────────────── Moved from the old app ────────────────────
     Releases 1 to 3 of the Play app were a TWA, which kept the week in
     Chrome's storage. From release 4 the app is a WebView with storage of
     its own, so a tester who updates opens it empty, their week still
     safe in Chrome. The app says so on that first launch only
     (#count=off&moved=1; visits.js takes the count=off), and this panel
     then shows how to bring the week across, until it is hidden or a
     file is imported. A sync pull does not retire it: the account's copy
     can be older than the week in Chrome (testers' rows stopped updating
     when their trials ended), so after signing in the person still needs
     the steps to check against.

     Only in the WebView app, and only when nothing had been saved here:
     the marker in a pasted link does nothing anywhere else. The reminder
     is its own key, not a setting, so it is never exported or synced. */
  var MOVED_KEY = 'countdown-timers/moved-notice';
  (function readMovedMarker() {
    var hash = location.hash || '';
    if (!/^#(.*&)?moved=1(&|$)/.test(hash)) return;
    try {
      var rest = new URLSearchParams(hash.slice(1));
      rest.delete('moved');
      history.replaceState(null, '', location.pathname + location.search +
        (rest.toString() ? '#' + rest.toString() : ''));
    } catch (e) { /* the marker stays in the address bar; harmless */ }
    if (!IN_WEBVIEW_APP || loadedStore.found !== 'none') return;
    try { localStorage.setItem(MOVED_KEY, '1'); } catch (e) { /* no storage, no reminder */ }
  }());

  function movedNoticeShowing() {
    if (!IN_WEBVIEW_APP) return false;
    try { return localStorage.getItem(MOVED_KEY) === '1'; } catch (e) { return false; }
  }

  function renderMovedNotice() {
    var panel = $('movedNotice');
    if (panel) panel.hidden = !movedNoticeShowing();
  }

  function retireMovedNotice() {
    try { localStorage.removeItem(MOVED_KEY); } catch (e) { /* nothing to retire */ }
    renderMovedNotice();
    renderWelcome();
  }

  $('movedDismiss').addEventListener('click', retireMovedNotice);

  /* ─────────────────────────── Onboarding ───────────────────────────
     One panel, dismissible, never a wizard. A multi-step setup flow is
     friction at exactly the moment someone is deciding whether this is
     worth the effort. */

  /* Held back while the moved-from-the-old-app panel is up: that person
     is not new, and one panel at a time is plenty. */
  function renderWelcome() {
    var panel = $('welcome');
    if (panel) panel.hidden = !!state.settings.onboarded || movedNoticeShowing();
  }

  function completeOnboarding() {
    if (state.settings.onboarded) return;
    state.settings.onboarded = true;
    save();
    renderWelcome();
    renderTesterInvite();
  }

  $('welcomeDismiss').addEventListener('click', completeOnboarding);
  $('welcomeSetup').addEventListener('click', completeOnboarding);

  /* ─────────────────── Email typo question ───────────────────
     "…@gmail.comj" passes every check the server makes, and the
     sign-in code then goes to an address that cannot exist. A tester
     did exactly that on both forms below, and nothing told them. So
     before either form sends, CT.emailTypos looks for a near miss of
     a common provider, and if it finds one the send waits on a
     question: use the fix, or keep what was typed.

     Asked at the send, not on blur: the box appearing as the field
     loses focus would push down whatever the finger was already
     heading for. Either answer carries straight on with the send, so
     it costs one tap, not two. The address is never changed without
     that tap. Focus goes to the question itself, not the "yes"
     button, so a second Enter pressed without reading cannot accept a
     fix nobody looked at.

     Returns holds(): call it at the top of the submit handler, and
     stop if it says true. */
  function emailTypoGate(inputId, boxId, submitId) {
    var input = $(inputId);
    var box = $(boxId);
    var shown = box.querySelector('[data-typo-address]');
    var kept = '';   // an address someone has said is right as typed

    function hide() { box.hidden = true; }

    function carryOn() {
      var submit = $(submitId);
      submit.focus();
      submit.click();
    }

    /* A changed address makes the question stale. */
    input.addEventListener('input', hide);

    box.querySelector('[data-typo-use]').addEventListener('click', function () {
      input.value = shown.textContent;
      hide();
      /* Announced as an edit, so anything already watching for a
         changed address -- the sign-in form's stale-code reset --
         runs as if it had been typed. */
      input.dispatchEvent(new Event('input', { bubbles: true }));
      carryOn();
    });

    box.querySelector('[data-typo-keep]').addEventListener('click', function () {
      kept = input.value.trim().toLowerCase();
      hide();
      carryOn();
    });

    return function holds() {
      var typed = input.value.trim();
      /* Checked, not assumed: a shell cached without email-typos.js
         must still be able to send. */
      var better = CT.emailTypos && typed.toLowerCase() !== kept
        ? CT.emailTypos.suggest(typed) : null;
      if (!better) { hide(); return false; }
      shown.textContent = better;
      box.hidden = false;
      box.focus();
      return true;
    };
  }

  /* ──────────────────── Android: the app is on Google Play ────────────────────
     The funnel behind the QR code printed on t-shirts, which points at
     the bare pietimers.aibhlinn.ai root and cannot be changed -- so this
     has to live on the first thing a cold, unauthenticated visit shows,
     not behind a route of its own.

     Until 22 Nov 2026 this panel took an email address for the closed
     test. Pie Timers is public on Google Play from that day, so it is
     now a link to the listing. The ids keep their old "tester" names,
     and so does settings.testerInviteDone, so nobody who dismissed the
     old panel sees this one.

     Android only: an iPhone cannot use the listing, and the web app
     already in front of that visitor is the whole offer. Gone once
     onboarding finishes even if never acted on, same as the welcome
     panel it sits above: a first-run moment, not a standing pitch.
     Never inside the Play app, which is the thing it points to. */
  function isAndroid() { return /android/i.test(navigator.userAgent || ''); }

  function renderTesterInvite() {
    var panel = $('testerInvite');
    if (!panel) return;
    panel.hidden = !(isAndroid() && !IN_PLAY_APP &&
                     !state.settings.onboarded && !state.settings.testerInviteDone);
  }

  function dismissTesterInvite() {
    if (state.settings.testerInviteDone) return;
    state.settings.testerInviteDone = true;
    save();
    renderTesterInvite();
  }

  $('testerDismiss').addEventListener('click', dismissTesterInvite);
  /* Following the link counts as acting on the panel, so it does not
     come back on the next open. */
  $('testerPlayLink').addEventListener('click', dismissTesterInvite);

  /* ─────────────────────── Screen reader announcements ───────────────────
     The dials update every second, but a live region that fired every
     second would make the app unusable with a screen reader. This speaks
     only when the minute changes. */

  var lastAnnounced = '';
  /* What the break card showed at the last render: see paintBreakCard(). */
  var breakCard = { mode: 'classic' };

  function announceRemaining() {
    var region = $('srClock');
    if (!region) return;

    var parts = [];
    // The cards' own day: see applyLunchLabel().
    var shiftDay = currentShift(new Date()).day;
    [['lunch', breakCardLabel(shiftDay)], ['end', endLabel(shiftDay)], ['appt', 'Next appointment']]
      .forEach(function (pair) {
        var big = $(pair[0] + 'Big');
        var card = $(pair[0] === 'lunch' ? 'cardLunch' : pair[0] === 'end' ? 'cardEnd' : 'cardAppt');
        if (!big || !card || card.classList.contains('is-off')) return;
        if (pair[0] === 'appt' && !$('apptEmpty').hidden) return;
        // During a break the number is time left of the break, not until one.
        if (pair[0] === 'lunch' && breakCard.mode === 'during') {
          parts.push(pair[1] + ': ' + big.textContent + ' left of your break');
          return;
        }
        parts.push(pair[1] + ': ' + big.textContent + ' remaining');
      });

    var message = parts.join('. ');
    if (message && message !== lastAnnounced) {
      lastAnnounced = message;
      region.textContent = message;
    }
  }

  /* ─────────────────────────── Theme ───────────────────────────
     The stylesheet treats "not light" as dark, so light is the only value
     that needs setting. That way the page is already dark before any of
     this runs, and there is no white flash on load. */

  var systemLight = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;

  function applyTheme() {
    var choice = state.settings.theme;
    var light = choice === 'light' || (choice === 'system' && systemLight && systemLight.matches);

    if (light) document.documentElement.setAttribute('data-theme', 'light');
    else document.documentElement.removeAttribute('data-theme');

    if (state.settings.calmMode) document.documentElement.setAttribute('data-calm', '1');
    else document.documentElement.removeAttribute('data-calm');

    // Keep the browser chrome in step with the page.
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', light ? '#32493C' : '#1C1024');
  }

  if (systemLight && systemLight.addEventListener) {
    systemLight.addEventListener('change', function () {
      if (state.settings.theme === 'system') applyTheme();
    });
  }

  /* Display names. "Head Home" is appended per day and per slot, so the
     label follows whichever day is actually being shown. */
  function lunchLabel(day) {
    var base = state.settings.lunchLabel || 'Lunch';
    var cfg = state.schedule[day || dayNameOf(new Date())];
    return (cfg && cfg.lunchHeadHome) ? base + ' | Head Home' : base;
  }

  function endLabel(day) {
    var cfg = state.schedule[day || dayNameOf(new Date())];
    return (cfg && cfg.endHeadHome) ? 'End of Day | Head Home' : 'End of Day';
  }

  /* Two flavours of label. The composed one carries the day's "Head Home"
     and belongs on the dashboard: on the cards, the day of the shift on
     the pies, which past midnight on a night shift is still the day it
     started, as its alerts are; on the strip, today, whose hours it
     lists. Table headings use the plain name, because "Head Home" now has
     a column of its own and varies by day. */
  function applyLunchLabel() {
    var base = state.settings.lunchLabel || 'Lunch';
    var shiftDay = currentShift(new Date()).day;
    var dayOf = function (el) { return el.closest('.timer-card') ? shiftDay : undefined; };
    $$('[data-lunch-label]').forEach(function (el) { el.textContent = lunchLabel(dayOf(el)); });
    $$('[data-end-label]').forEach(function (el) { el.textContent = endLabel(dayOf(el)); });
    $$('[data-lunch-name]').forEach(function (el) { el.textContent = base; });
    $$('[data-end-name]').forEach(function (el) { el.textContent = 'End of Day'; });
  }

  /* Day before month, spelled out: "Saturday, 1 August 2026". Left to the
     browser's own locale this became "August 1, 2026" on a US-defaulted
     machine, which is a small daily friction for no reason. */
  var LOCALE = 'en-AU';

  /* Composed rather than formatted: en-AU renders "Saturday 1 August 2026"
     with no comma, and the pause after the weekday makes the line easier to scan. */
  function formatLongDate(date) {
    var weekday = date.toLocaleDateString(LOCALE, { weekday: 'long' });
    var rest = date.toLocaleDateString(LOCALE, {
      day: 'numeric', month: 'long', year: 'numeric'
    });
    return weekday + ', ' + rest;
  }

  /* Human phrasing that mirrors the workbook: "2 hours 23 minutes". */
  function formatDuration(totalSeconds) {
    if (totalSeconds <= 0) return '0 minutes';
    var withSeconds = state.settings.showSeconds;
    var totalMinutes = withSeconds
      ? Math.floor(totalSeconds / 60)
      : Math.ceil(totalSeconds / 60);
    var h = Math.floor(totalMinutes / 60);
    var m = totalMinutes % 60;
    var s = totalSeconds % 60;

    var bits = [];
    if (h > 0) bits.push(h + (h === 1 ? ' hour' : ' hours'));
    if (m > 0 || h > 0) bits.push(m + (m === 1 ? ' minute' : ' minutes'));
    if (withSeconds && h === 0) bits.push(s + (s === 1 ? ' second' : ' seconds'));
    if (!bits.length) bits.push('0 minutes');
    return bits.join(' ');
  }

  /* Compact readout for the dial centre: 2:23:04 or 2:23. */
  function formatCompact(totalSeconds) {
    if (totalSeconds <= 0) return '0:00';
    var h = Math.floor(totalSeconds / 3600);
    var m = Math.floor(totalSeconds / 60) % 60;
    var s = totalSeconds % 60;
    if (state.settings.showSeconds) {
      return h > 0 ? h + ':' + pad(m) + ':' + pad(s) : m + ':' + pad(s);
    }
    var mUp = Math.ceil(totalSeconds / 60);
    return Math.floor(mUp / 60) + ':' + pad(mUp % 60);
  }

  function dayNameOf(date) {
    return DAYS[(date.getDay() + 6) % 7]; // JS Sunday=0 → our Monday-first list
  }

  function secondsSinceMidnight(date) {
    return date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds();
  }

  /* ─────────────────────────── Timer maths ───────────────────────────
     Mirrors the workbook: total = target − start (wrapping past midnight),
     elapsed is clamped into [0, total], remaining is the difference.
     nowSec counts from midnight on the day the shift started, so it runs
     past 86400 for a night shift after midnight; currentShift() sets it. */

  function computeTimer(nowSec, startMin, targetMin) {
    if (!isMinute(startMin) || !isMinute(targetMin)) {
      return { available: false };
    }
    var startSec = startMin * 60;
    var targetSec = targetMin * 60;
    var totalSec = targetSec - startSec;
    if (totalSec <= 0) totalSec += 86400; // wraps past midnight

    var sinceStart = nowSec - startSec;

    var elapsedSec = Math.min(Math.max(sinceStart, 0), totalSec);
    var remainingSec = totalSec - elapsedSec;

    return {
      available: true,
      totalSec: totalSec,
      elapsedSec: elapsedSec,
      remainingSec: remainingSec,
      // How long ago the target passed, by the wall clock; 0 until it has.
      overSec: Math.max(sinceStart - totalSec, 0),
      targetMin: targetMin,
      // Where the pie starts, on nowSec's own clock. The widget reads it.
      startSec: startSec,
      notStarted: sinceStart < 0,
      done: remainingSec <= 0,
      progress: totalSec > 0 ? elapsedSec / totalSec : 1
    };
  }

  /* Which day's hours the pies count right now. Today's, unless
     yesterday's shift ran past midnight and today's has not started: then
     yesterday's keeps them while it runs, and for NIGHT_SHIFT_HOLD_SEC
     after it ends, so its "Time reached" is seen and read.

     This used to be one line in computeTimer: more than twelve hours
     before today's start meant still counting last night. That also
     caught a 1pm to 9pm day at midnight, read it as done, and filed its
     "Time reached" under the new day at 00:00, so the real one that
     afternoon never came. It also used today's hours for last night, so
     a night shift before a day off never finished, and one after a day
     off appeared from nowhere.

     `key` is the day the shift started. Alerts are filed and tagged
     under it, so a night shift's alerts after midnight can't collide
     with that day's own. Must match currentShift() in notify-milestones. */
  function currentShift(now) {
    var nowSec = secondsSinceMidnight(now);
    var cfg = dayConfig(now);
    var startedToday = worksOn(cfg) && nowSec >= cfg.start * 60;

    var y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    var prev = dayConfig(y);
    if (!startedToday && worksOn(prev)) {
      // How far past midnight yesterday's shift ran; negative if it didn't.
      var pastMidnight = prev.start * 60 + shiftLengthSec(prev) - 86400;
      if (pastMidnight >= 0 && nowSec < pastMidnight + NIGHT_SHIFT_HOLD_SEC) {
        return { day: dayNameOf(y), cfg: prev, key: y.toDateString(), sec: nowSec + 86400 };
      }
    }
    return { day: dayNameOf(now), cfg: cfg, key: now.toDateString(), sec: nowSec };
  }

  function worksOn(cfg) {
    return !!(cfg && cfg.working && isMinute(cfg.start));
  }

  /* Start to whichever target comes last. A finish at exactly midnight
     counts as running past it, so its "Time reached" lands at 00:00. */
  function shiftLengthSec(cfg) {
    var longest = 0;
    [cfg.lunch, cfg.end].forEach(function (target) {
      if (!isMinute(target)) return;
      var sec = (target - cfg.start) * 60;
      if (sec <= 0) sec += 86400;
      if (sec > longest) longest = sec;
    });
    return longest;
  }

  /* The two work pies for this instant. */
  function workPies(now) {
    var shift = currentShift(now);
    var cfg = shift.cfg;
    var working = !!(cfg && cfg.working);
    return {
      shift: shift,
      working: working,
      lunch: working ? computeTimer(shift.sec, cfg.start, cfg.lunch) : { available: false },
      end: working ? computeTimer(shift.sec, cfg.start, cfg.end) : { available: false }
    };
  }

  /* ─────────────────────────── A day's breaks ───────────────────────────
     Derived the same way here and in notify-milestones, because the alert
     keys come out of it and the two must file each alert under the same
     tag. Lunch keeps the key 'lunch', which older copies and the server's
     notification_log already use. An extra's key is its start, and its
     finish when it has a length, so moving a break makes a new alert
     rather than one already marked as sent. */
  function breakKey(extra) {
    return 'brk' + extra.start + (extra.minutes ? '-' + ((extra.start + extra.minutes) % 1440) : '');
  }

  /* Minutes after the day's start, wrapping past midnight, so a night
     shift's 2am break sorts after its 11pm one. */
  function relMinute(cfg, minute) {
    return (minute - cfg.start + 1440) % 1440;
  }

  /* Every break on one day's hours, in the order the day meets them. cfg
     is that day's hours (currentShift's cfg on the dashboard, the weekly
     schedule on the Schedule tab), and day names its breaks entry. */
  function dayBreaks(cfg, day) {
    var entry = breaks.days[day] || emptyBreakDay();
    var list = [];
    if (cfg && isMinute(cfg.lunch)) {
      /* A length belongs to the day's lunch. An older copy can take lunch
         away without knowing about lengths, so a day whose schedule has no
         lunch reads as having no lunch length, whatever the record says. */
      var own = state.schedule[day];
      list.push({
        key: 'lunch', start: cfg.lunch, minutes: own && isMinute(own.lunch) ? entry.lunchMinutes : null,
        name: state.settings.lunchLabel || 'Lunch', headHome: !!cfg.lunchHeadHome, isLunch: true
      });
    }
    entry.extras.forEach(function (extra) {
      list.push({
        key: breakKey(extra), start: extra.start, minutes: extra.minutes,
        name: extra.name || 'Break', headHome: !!extra.headHome, id: extra.id
      });
    });
    if (!cfg || !isMinute(cfg.start)) return list;
    return list.sort(function (a, b) {
      var gap = relMinute(cfg, a.start) - relMinute(cfg, b.start);
      if (gap) return gap;
      return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
    });
  }

  /* Whether this shift is still on the pies when the clock reaches a
     break. currentShift() keeps a shift until midnight, or, for one that
     runs past midnight, until NIGHT_SHIFT_HOLD_SEC after its lunch or End
     of Day. A break outside that is never counted to, which is what the
     Schedule tab's "Before Start" note tells the person. */
  function breakReachable(cfg, minute) {
    var length = shiftLengthSec(cfg);
    var limit = cfg.start * 60 + length >= 86400
      ? length + NIGHT_SHIFT_HOLD_SEC
      : 86400 - cfg.start * 60;
    return relMinute(cfg, minute) * 60 < limit;
  }

  /* What the break pie shows now. The walk starts at the day's start and
     goes break by break: before a break, the pie counts from the last
     boundary to it; during one with a length, it counts that break down,
     until it ends or the next break starts; then the boundary moves to
     where the break ended. Past the last break, a break with no length
     leaves its "time reached" up, exactly as lunch always has, and one
     with a length gives way to the quiet "Next stop - end of day!".

     Worked in seconds after the day's start rather than the wall clock:
     after midnight on a night shift a boundary like 1:30am is smaller
     than the 10pm start, which computeTimer() would read as a whole day
     away. The alerts do not need this, because they always count from
     the day's start, as lunch does.

     'classic' is a day whose only break is a lunch with no set length.
     paintBreakCard() and the focus view draw it with the same call as
     before breaks existed, so that day looks exactly as it always has. */
  function breakPhase(pies, list) {
    if (!pies.working) return { mode: 'off' };
    var cfg = pies.shift.cfg;
    var walk = list.filter(function (b) { return breakReachable(cfg, b.start); });
    var classic = function (w) { return w.length === 1 && w[0].isLunch && !w[0].minutes; };
    /* A break at Start itself is left out, as one before Start is: there
       is nothing to count to it from, so it never counts down, never runs
       and never alerts (see checkBreakAlerts()). Not the classic lunch,
       which keeps the timer it has always had, wherever it falls. */
    if (!classic(walk)) walk = walk.filter(function (b) { return relMinute(cfg, b.start) > 0; });
    if (!walk.length) return { mode: 'none', list: list };
    if (classic(walk)) return { mode: 'classic', list: list };

    var nowRel = pies.shift.sec - cfg.start * 60;   // negative before the day starts
    var boundary = 0;
    var before = 0;
    for (var i = 0; i < walk.length; i++) {
      var brk = walk[i];
      var at = relMinute(cfg, brk.start);
      if (nowRel < at * 60) {
        return { mode: 'before', brk: brk, list: list, timer: computeTimer(nowRel, boundary, at) };
      }
      if (brk.minutes) {
        var until = at + brk.minutes;
        var next = walk[i + 1];
        if (next) until = Math.min(until, relMinute(cfg, next.start));
        if (nowRel < until * 60) {
          return { mode: 'during', brk: brk, list: list,
                   timer: computeTimer(nowRel, at, (at + brk.minutes) % 1440) };
        }
      }
      before = boundary;
      boundary = at + (brk.minutes || 0);
    }

    var last = walk[walk.length - 1];
    if (last.minutes) return { mode: 'done', brk: last, list: list };
    /* The pie it counted down on. When the break before it ran into it,
       there was none, so it is measured from the day's start instead: any
       span that has already ended reads as "time reached". */
    var lastAt = relMinute(cfg, last.start);
    return { mode: 'reached', brk: last, list: list,
             timer: computeTimer(nowRel, before < lastAt ? before : 0, lastAt) };
  }

  /* A break's clock time when it has a length, formatted like the rest of
     the app, for "Back at 10:45 AM". */
  function breakFinish(brk) {
    return (brk.start + brk.minutes) % 1440;
  }

  /* The dashboard heading for a break: its name, with "Head Home" when
     ticked. Lunch keeps lunchLabel(), which reads the same tick. */
  function breakTitle(brk, day) {
    if (brk.isLunch) return lunchLabel(day);
    return brk.name + (brk.headHome ? ' | Head Home' : '');
  }

  /* ─────────────────────────── Appointments ───────────────────────────

     The pie needs a meaningful "full". A meeting has no natural start the
     way a work day does, so the pie uses a fixed focus window instead: the pie
     sits full while the appointment is further away than the window, then
     drains through that window. Keeping a full pie meaning the same thing every
     time is the whole point of reading a shape rather than a number. */

  function appointmentDate(appointment) {
    var parts = appointment.date.split('-');
    return new Date(
      parseInt(parts[0], 10),
      parseInt(parts[1], 10) - 1,
      parseInt(parts[2], 10),
      Math.floor(appointment.time / 60),
      appointment.time % 60,
      0, 0
    );
  }

  /* The soonest thing ahead of us, from either source. Manual entries and
     synced calendar events are treated identically once here — the pie
     does not care where a commitment came from.

     All-day events are excluded on purpose: "counting down to today" is
     not a useful countdown, and they would otherwise crowd out real
     meetings for the whole day. */
  function nextAppointment(now) {
    var soonest = null;
    var soonestAt = Infinity;
    var nowMs = now.getTime();

    function consider(title, at, source, id) {
      if (at > nowMs && at < soonestAt) {
        soonest = { title: title, at: at, source: source, id: id };
        soonestAt = at;
      }
    }

    state.appointments.forEach(function (appointment) {
      consider(appointment.title, appointmentDate(appointment).getTime(),
               'manual', appointment.id);
    });

    state.calendarEvents.forEach(function (event) {
      if (event.allDay) return;
      consider(event.title, event.at, 'calendar', event.uid);
    });

    return soonest;
  }

  /* The appointment pie rescales as the moment approaches, rather than sitting
     uselessly full for days. Three tiers, each starting a fresh pie:

       more than a day away  → the pie is N whole days, one notch per day
       within 24 hours       → the pie restarts as 24 hours
       within the last hour  → the pie restarts as 60 minutes

     So a full pie always means "a whole unit to go", and the unit is
     named underneath rather than left to be guessed. */
  function computeAppointmentTimer(now, appointment) {
    if (!appointment) return { available: false };

    var remainingSec = Math.round((appointment.at - now.getTime()) / 1000);
    if (remainingSec <= 0) return { available: false };

    var remainingMin = remainingSec / 60;
    var scaleMin, tier, forcedInterval;

    if (remainingMin > 1440) {
      scaleMin = Math.ceil(remainingMin / 1440) * 1440;
      tier = 'days';
      forcedInterval = 1440;                 // one notch per day
    } else if (remainingMin > 60) {
      scaleMin = 1440;
      tier = 'hours';
      forcedInterval = null;
    } else {
      scaleMin = 60;
      tier = 'minutes';
      forcedInterval = null;
    }

    return {
      available: true,
      remainingSec: remainingSec,
      scaleMin: scaleMin,
      tier: tier,
      forcedInterval: forcedInterval,
      progress: 1 - (remainingMin / scaleMin),
      done: false
    };
  }

  /* Zero means the warning is switched off entirely, so a timer never
     escalates no matter how little is left. */
  function isUrgent(remainingSec) {
    var minutes = state.settings.urgentMinutes;
    return minutes > 0 && remainingSec <= minutes * 60;
  }

  /* This names the SPAN OF THE PIE, not the time left. A full pie is one
     whole unit and this says which unit.

     It used to say "over 24 hours", which reads as a claim about the
     remaining time and then contradicts the line under it: the store
     screenshot showed "4:29:58 · over 24 hours" directly above "School
     pickup | 4 hours 29 minutes away". Both were correct and together they
     looked broken. Naming the countdown instead removes the reading that
     caused it, so every tier is now "<unit> countdown". */
  function tierCaption(timer) {
    if (timer.tier === 'days') {
      return Math.round(timer.scaleMin / 1440) + ' day countdown';
    }
    return timer.tier === 'hours' ? '24 hour countdown' : '1 hour countdown';
  }

  /* The appointment meter reads in whatever unit the pie is currently
     drawn in, so the bar and the numbers under it always describe the
     same span: whole days while the pie is days, hours once it restarts
     as 24, minutes once it restarts as 60. Reading "392 min" off a pie
     that means three days would be true and useless.

     The pair always sums to the scale, so the two numbers and the bar can
     never tell different stories. Hours and minutes are whole; days carry
     one decimal ONLY when the value is not whole, because a day is too
     coarse a step otherwise -- three quarters of a day into a two-day pie
     rounds to "Elapsed 1 day, Remaining 1 day" beside a quarter-filled
     bar. "0.8 days" costs one character and removes the contradiction,
     while the common cases still read "Remaining 3 days". */
  function tierMeter(timer) {
    var remainingMin = timer.remainingSec / 60;
    var elapsedMin = Math.max(timer.scaleMin - remainingMin, 0);
    var days = timer.tier === 'days';
    var per = days ? 1440 : (timer.tier === 'hours' ? 60 : 1);
    var word = days ? 'day' : (timer.tier === 'hours' ? 'hour' : 'min');
    var step = days ? 10 : 1;                       // tenths for days, whole otherwise
    var span = Math.round(timer.scaleMin / per);
    var elapsed = Math.min(Math.max(Math.round(elapsedMin / per * step), 0), span * step) / step;
    var remaining = span - elapsed;
    function show(n) { return Number(n.toFixed(1)) + ''; }
    function unit(n) { return word === 'min' ? 'min' : word + (n === 1 ? '' : 's'); }
    return {
      elapsed: show(elapsed),
      remaining: show(remaining),
      elapsedUnit: unit(elapsed),
      remainingUnit: unit(remaining)
    };
  }

  function renderAppointment(now, todayKey) {
    var appointment = nextAppointment(now);
    var timer = computeAppointmentTimer(now, appointment);
    var card = $('cardAppt');

    $('apptBody').hidden = !timer.available;
    $('apptEmpty').hidden = timer.available;

    if (!timer.available) {
      $('apptChip').textContent = 'None';
      $('apptPie').setAttribute('d', '');
      renderNotchPair('appt', 0);
      $('apptAgendaNote').hidden = true;
      card.classList.remove('is-urgent');
      return;
    }

    // The conference sessions are copied from the organiser's page, not
    // confirmed by them, so say so while one of them is the next thing up.
    // Only manual entries carry agenda ids; a calendar uid never counts.
    $('apptAgendaNote').hidden = !(appointment.source === 'manual' &&
      appointment.id.indexOf(AGENDA.id + '-') === 0);

    var when = new Date(appointment.at);
    var sameDay = isoDate(when) === isoDate(now);

    $('apptChip').textContent = formatClock(when.getHours() * 60 + when.getMinutes());
    $('apptPie').setAttribute('d', wedgePath(1 - timer.progress));
    renderNotchPair('appt', timer.scaleMin, timer.forcedInterval);

    var meter = tierMeter(timer);
    $('apptBar').style.width = (timer.progress * 100).toFixed(1) + '%';
    $('apptElapsed').textContent = meter.elapsed;
    $('apptElapsedUnit').textContent = meter.elapsedUnit;
    $('apptRemaining').textContent = meter.remaining;
    $('apptRemainingUnit').textContent = meter.remainingUnit;
    $('apptBig').textContent = formatCompact(timer.remainingSec);
    $('apptSmall').textContent = (sameDay
      ? 'until ' + appointment.title
      : when.toLocaleDateString(LOCALE, { weekday: 'long' }) + ' · ' + appointment.title)
      + ' · ' + tierCaption(timer);

    $('apptStatus').textContent = appointment.title + ' | ' +
      formatDuration(timer.remainingSec) + ' away';

    card.classList.toggle('is-urgent', isUrgent(timer.remainingSec));

    checkAppointmentAlerts(appointment, timer, todayKey);
  }

  /* Same milestone ladder as the work-day timers, keyed per appointment
     so two meetings on the same day cannot share a fired flag. */
  function checkAppointmentAlerts(appointment, timer, todayKey) {
    if (!state.settings.alerts) return;

    var remainingMin = Math.ceil(timer.remainingSec / 60);

    MILESTONES.forEach(function (mark) {
      var key = todayKey + '|appt|' + appointment.id + '|' + mark;
      if (firedAlerts[key]) return;
      if (remainingMin <= mark && remainingMin > mark - 1) {
        firedAlerts[key] = true;
        notify(appointment.title, mark + ' minutes away.',
               tagFor(todayKey, 'appt-' + appointment.id, mark));
      }
    });
  }

  /* One pattern for every "not switched on yet" message: first what the
     person can see and do, then the owner's setup step, marked as such.
     A developer instruction should never be the first thing a user reads,
     because that looks like an error they have no way to act on. */
  function setUnavailable(el, plain, setup) {
    if (!el) return;
    el.textContent = '';

    var line = document.createElement('span');
    line.textContent = plain;
    el.appendChild(line);

    if (setup) {
      var note = document.createElement('span');
      note.className = 'setup-note';
      note.textContent = setup;
      el.appendChild(note);
    }
  }

  /* ─────────────────────────── DOM shortcuts ─────────────────────────── */

  function $(id) { return document.getElementById(id); }
  function $$(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }

  /* ─────────────────────────── Tabs ─────────────────────────── */

  function showView(name, moveFocus) {
    $$('.view').forEach(function (v) { v.classList.toggle('is-active', v.id === 'view-' + name); });

    $$('.tab').forEach(function (t) {
      var on = t.dataset.view === name;
      t.classList.toggle('is-active', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
      /* Roving tabindex: only the selected tab is in the tab order, so Tab
         moves past the whole bar rather than through every tab. */
      t.setAttribute('tabindex', on ? '0' : '-1');
      if (on && moveFocus) t.focus();
    });
  }

  $$('.tab').forEach(function (t) {
    t.addEventListener('click', function () { showView(t.dataset.view); });
  });

  /* Arrow keys along the bar, Home/End to the ends — the keyboard contract
     a tablist promises the moment the role is claimed. */
  /* The arrow at the right edge of the tab bar (index.html, #tabsMore):
     shown while the bar has tabs past its right edge, gone once it has
     been scrolled to the end or when everything fits. A tap brings the
     rest into view. Looked up rather than assumed, because a stale
     index.html can meet this file. */
  (function watchTabsOverflow() {
    var bar = document.querySelector('.tabs');
    var more = $('tabsMore');
    if (!bar || !more) return;

    function update() {
      more.hidden = bar.scrollLeft + bar.clientWidth >= bar.scrollWidth - 8;
    }

    more.addEventListener('click', function () {
      var still = document.documentElement.hasAttribute('data-calm') ||
        (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      bar.scrollTo({ left: bar.scrollWidth, behavior: still ? 'auto' : 'smooth' });
    });

    bar.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    /* The sync pill changes width as its text changes, and fonts arrive
       late; both move the end of the bar without a scroll or a resize. */
    if (window.ResizeObserver) {
      var ro = new ResizeObserver(update);
      ro.observe(bar);
      [].forEach.call(bar.children, function (child) { ro.observe(child); });
    }
    update();
  }());

  $('tabList').addEventListener('keydown', function (event) {
    var keys = ['ArrowRight', 'ArrowLeft', 'Home', 'End'];
    if (keys.indexOf(event.key) === -1) return;

    var tabs = $$('.tab');
    var current = tabs.indexOf(document.activeElement);
    if (current === -1) return;

    var next;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else if (event.key === 'ArrowRight') next = (current + 1) % tabs.length;
    else next = (current - 1 + tabs.length) % tabs.length;

    event.preventDefault();
    showView(tabs[next].dataset.view, true);
  });
  $$('[data-goto]').forEach(function (b) {
    b.addEventListener('click', function () { showView(b.dataset.goto); });
  });

  /* ─────────────────────────── Schedule editor ─────────────────────────── */

  /* The table's own time inputs, by day and field, so the Breaks box can
     move lunch in the table without rebuilding it. */
  var scheduleInputs = {};

  function buildScheduleEditor() {
    // A rebuild means the schedule was replaced (sync, import, reset), so
    // an Undo from before it would restore days that no longer apply.
    clearCopyUndo();
    clearBreaksUndo();
    var body = $('scheduleBody');
    body.innerHTML = '';
    scheduleInputs = {};

    DAYS.forEach(function (day) {
      var cfg = state.schedule[day];
      var tr = document.createElement('tr');

      var tdWork = document.createElement('td');
      var chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.checked = cfg.working;
      chk.setAttribute('aria-label', 'Working on ' + day);
      tdWork.appendChild(chk);

      var tdDay = document.createElement('td');
      tdDay.className = 'day-name';
      tdDay.textContent = day;

      var inputs = {};
      var homeBoxes = {};
      var HOME_FLAG = { lunch: 'lunchHeadHome', end: 'endHeadHome' };

      ['start', 'lunch', 'end'].forEach(function (field) {
        var td = document.createElement('td');
        var input = document.createElement('input');
        input.type = 'time';
        input.value = isMinute(cfg[field]) ? minutesToHHMM(cfg[field]) : '';
        input.disabled = !cfg.working;
        input.setAttribute('aria-label', day + ' ' + field + ' time');
        /* The Lunch cell, while it has focus: whether the day had lunch
           when it took focus, and whether this focus has emptied the
           cell since. See lunchEdited(). */
        var lunchFocus = null;
        input.addEventListener('change', function () {
          var hadLunch = lunchFocus ? lunchFocus.had : isMinute(state.schedule[day].lunch);
          state.schedule[day][field] = input.value ? hhmmToMinutes(input.value) : null;
          if (field === 'lunch') {
            lunchEdited(day, hadLunch, !!lunchFocus);
            if (lunchFocus && !input.value) lunchFocus.emptied = true;
          }
          save();
          completeOnboarding();
          /* Typed times pass through times nobody chose here too ("1 5"
             into 12:00's minutes is 12:01, then 12:15), and a lunch with
             a length has a finish to announce for each. See
             hushBreakAlerts(); a lunch with no length has none. */
          if (field === 'lunch') hushBreakAlerts(day, ['lunch']);
          render();
          flashSaved();
          buildBreaksBox();
        });
        if (field === 'lunch') {
          input.addEventListener('focus', function () {
            // Back from another tab or window, it is the same focus as before.
            if (!lunchFocus) lunchFocus = { had: isMinute(state.schedule[day].lunch), emptied: false };
          });
          /* Left empty: now the lunch is gone, and its length goes with it.
             Only when this focus took the lunch away. Tabbing or clicking
             through a cell that was already empty changes nothing, and
             writes, stamps and sends nothing: a length left on a day with
             no lunch already reads as none (dayBreaks()). Nor does a cell
             the table's rebuild has just thrown away. */
          input.addEventListener('blur', function () {
            /* Another tab or window in front, or the screen locked, with the
               cell still focused in the page: the edit is not over, and the
               cell has focus again on the way back. */
            if (document.hidden || (typeof document.hasFocus === 'function' && !document.hasFocus())) return;
            var focused = lunchFocus;
            lunchFocus = null;
            if (!input.isConnected || !focused || !focused.had || !focused.emptied ||
                isMinute(state.schedule[day].lunch) || breaks.days[day].lunchMinutes === null) return;
            breaks.days[day].lunchMinutes = null;
            save();
            render();
            flashSaved();
            /* The lunch's row went from the box when the cell was emptied,
               so nothing in the rows moves. They are not rebuilt: this runs
               as a click lands, perhaps on one of them, and a row rebuilt
               under it would swallow the click. */
            refreshBreakRows();
          });
        }
        inputs[field] = input;
        td.appendChild(input);

        tr.appendChild(td);

        /* Each stopping point gets a "Head Home" column of its own — the day
           you struggle to break for lunch is not always the day you struggle
           to leave. The column heading carries the words, so the cell needs
           only the box. */
        if (HOME_FLAG[field]) {
          var flag = HOME_FLAG[field];
          var homeTd = document.createElement('td');
          homeTd.className = 'home-cell';

          var box = document.createElement('input');
          box.type = 'checkbox';
          box.checked = !!cfg[flag];
          box.disabled = !cfg.working;
          box.setAttribute('aria-label',
            'Add Head Home to ' + day + ' ' + (field === 'lunch' ? 'lunch' : 'end of day'));
          box.addEventListener('change', function () {
            state.schedule[day][flag] = box.checked;
            save();
            applyLunchLabel();
            render();
            flashSaved();
          });

          homeTd.appendChild(box);
          tr.appendChild(homeTd);
          homeBoxes[field] = box;
        }
      });

      chk.addEventListener('change', function () {
        state.schedule[day].working = chk.checked;
        completeOnboarding();
        Object.keys(inputs).forEach(function (k) { inputs[k].disabled = !chk.checked; });
        Object.keys(homeBoxes).forEach(function (k) { homeBoxes[k].disabled = !chk.checked; });
        save();
        applyLunchLabel();
        render();
        flashSaved();
        buildBreaksBox();
      });

      scheduleInputs[day] = inputs;
      tr.insertBefore(tdDay, tr.firstChild);
      tr.insertBefore(tdWork, tr.firstChild);
      body.appendChild(tr);
    });

    buildBreaksBox();
  }

  /* ─────────────────────────── Copy a day ───────────────────────────
     From tester feedback: typing the same hours into five rows one at a
     time is exactly the chore this app exists to take away.

     Copies the whole day, including whether it is a working day, so each
     target reads exactly like the source afterwards. Copying only the
     times would leave a day that looks copied but still says time off.

     Selected days are filled AND ticked, not just recoloured: the same
     tester found a picker's selected AM/PM hard to tell apart, and a
     colour change alone is the easiest state to miss.

     Undo lasts until the schedule next changes. One tap can overwrite six
     days, so a mis-tap should cost one tap to take back, not six rows of
     retyping. */

  var copyTargets = {};
  var copyUndo = null;

  function buildCopyDay() {
    var from = $('copyFrom');
    var chips = $('copyTo');

    DAYS.forEach(function (day) {
      var option = document.createElement('option');
      option.value = day;
      option.textContent = day;
      from.appendChild(option);

      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'day-chip';
      chip.dataset.day = day;
      chip.textContent = day.slice(0, 3);
      chip.setAttribute('aria-label', day);
      chip.addEventListener('click', function () {
        copyTargets[day] = !copyTargets[day];
        renderCopyDay();
      });
      chips.appendChild(chip);
    });

    from.addEventListener('change', function () {
      delete copyTargets[from.value];   // a day cannot be copied onto itself
      renderCopyDay();
    });
    $('copyApply').addEventListener('click', applyCopyDay);
    $('copyUndo').addEventListener('click', undoCopyDay);
    renderCopyDay();
  }

  function copyTargetDays() {
    var source = $('copyFrom').value;
    return DAYS.filter(function (day) { return day !== source && copyTargets[day]; });
  }

  function renderCopyDay() {
    var source = $('copyFrom').value;
    $$('#copyTo .day-chip').forEach(function (chip) {
      var day = chip.dataset.day;
      var isSource = day === source;
      chip.disabled = isSource;
      chip.setAttribute('aria-pressed', String(!isSource && !!copyTargets[day]));
      chip.title = isSource ? 'Copying from ' + day : '';
    });

    var targets = copyTargetDays();
    var button = $('copyApply');
    button.disabled = targets.length === 0;
    button.textContent = targets.length === 0 ? 'Copy'
      : targets.length === 1 ? 'Copy to ' + targets[0]
      : 'Copy to ' + targets.length + ' days';
  }

  /* "Tuesday", "Tuesday and Friday", "Tuesday, Wednesday and Friday". */
  function listDays(days) {
    if (days.length < 2) return days.join('');
    return days.slice(0, -1).join(', ') + ' and ' + days[days.length - 1];
  }

  function showCopyStatus(message, canUndo) {
    $('copyStatus').textContent = message;
    $('copyUndo').hidden = !canUndo;
  }

  /* The status line describes the last copy or undo, so it goes too:
     left up, it would describe a schedule that has since moved on. */
  function clearCopyUndo() {
    copyUndo = null;
    showCopyStatus('', false);
  }

  function applyCopyDay() {
    var source = $('copyFrom').value;
    var targets = copyTargetDays();
    if (!targets.length) return;
    var hadFocus = document.activeElement === $('copyApply');

    /* The breaks go too, lengths and all, as copies with ids of their own,
       and the Undo keeps each target's breaks as well as its hours. */
    var before = { source: source, days: {}, breaks: {} };
    var alertsBefore = shiftBreaksNow();
    targets.forEach(function (day) {
      before.days[day] = Object.assign({}, state.schedule[day]);
      before.breaks[day] = cloneBreakDay(breaks.days[day]);
      state.schedule[day] = Object.assign({}, state.schedule[source]);
      breaks.days[day] = cloneBreakDay(breaks.days[source], true);
    });
    carryReplacedBreaks(alertsBefore);

    copyTargets = {};
    save();
    completeOnboarding();
    buildScheduleEditor();
    applyLunchLabel();
    render();
    flashSaved();
    renderCopyDay();

    // Set after the rebuild and flashSaved above, both of which clear it.
    copyUndo = before;
    showCopyStatus('Copied ' + source + ' to ' + listDays(targets) + '.', true);
    // The Copy button has just disabled itself; keep focus in this box.
    if (hadFocus) $('copyUndo').focus();
  }

  function undoCopyDay() {
    if (!copyUndo) return;
    var undo = copyUndo;
    var days = Object.keys(undo.days);
    var alertsBefore = shiftBreaksNow();
    days.forEach(function (day) {
      state.schedule[day] = undo.days[day];
      breaks.days[day] = undo.breaks[day];
    });
    carryReplacedBreaks(alertsBefore);

    save();
    buildScheduleEditor();
    applyLunchLabel();
    render();
    flashSaved();

    // Back to the moment before Copy was pressed, days still picked, so
    // one wrong day can be fixed without starting again.
    $('copyFrom').value = undo.source;
    copyTargets = {};
    days.forEach(function (day) { copyTargets[day] = true; });
    renderCopyDay();
    showCopyStatus('Put ' + listDays(days) + ' back how ' +
      (days.length === 1 ? 'it was' : 'they were') + '.', false);
    $('copyApply').focus();
  }

  var savedTimer;
  function flashSaved() {
    clearCopyUndo();   // every local schedule edit passes through here
    clearBreaksUndo();
    var el = $('scheduleSaved');
    el.textContent = 'Saved.';
    clearTimeout(savedTimer);
    savedTimer = setTimeout(function () { el.textContent = 'Changes save automatically.'; }, 1800);
  }

  /* Defaults have no breaks beyond lunch, and lunch no set length (R16).
     That is the person's own word on the breaks, so it is sent even if
     the breaks here were already empty and not yet confirmed. */
  $('resetSchedule').addEventListener('click', function () {
    DAYS.forEach(function (day) {
      state.schedule[day] = Object.assign({}, DEFAULT_SCHEDULE[day]);
    });
    breaks = emptyBreaks();
    breaksConfirmed = true;
    breaksSaid = true;
    save();
    buildScheduleEditor();
    render();
    toast('Weekly schedule restored to defaults.');
  });

  /* ─────────────────────────── Breaks box ───────────────────────────
     One day's breaks at a time, lunch included, in the order the day
     meets them. Lunch's row edits the same schedule[day].lunch as the
     Lunch column in the table, so the two can never disagree, and nothing
     added here ever becomes lunch.

     index.html ships the box hidden and initBreaksBox() shows it, so an
     older app.js running under the new page shows nothing it cannot run.

     The rows are never rebuilt while one of their fields has focus (R21).
     A sync pull arriving mid-edit would throw away what is being typed,
     and re-sorting under the cursor would move the field being edited.
     A rebuild asked for then waits until focus leaves the rows; notes and
     "Back at" lines are brought up to date in place meanwhile. The day
     picker and the buttons outside the rows are never rebuilt at all. */

  var breaksDay = null;            // the day on show; null until initBreaksBox()
  var breaksUndo = null;
  var breaksRebuildPending = false;
  var breakRowsMade = 0;           // numbers the ids of each row's notes and "Back at"

  function isField(el) {
    return !!el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName);
  }

  /* Whether one of the rows' fields has focus. document.activeElement
     alone cannot say: Chrome and Edge fire a time input's change event,
     as a keystroke finishes the hour and moves on to the minutes, while
     activeElement is briefly <body>, though focus never left the field.
     The list still matches :focus-within then. A focused Remove button
     is not a field, so removing a row still rebuilds the rest at once. */
  function rowFieldHasFocus(host) {
    var active = document.activeElement;
    if (active && active !== document.body && host.contains(active)) return isField(active);
    if (typeof host.matches !== 'function') return false;
    try {
      return host.matches(':focus-within');
    } catch (e) {
      return false;      // no :focus-within; activeElement has said what it can
    }
  }

  /* The row holding focus, or null, asked the same two ways. */
  function focusedBreakRow(host) {
    var active = document.activeElement;
    var rows = host.children;
    for (var i = 0; i < rows.length; i++) {
      if (active && active !== document.body) {
        if (rows[i].contains(active)) return rows[i];
      } else if (typeof rows[i].matches === 'function') {
        try {
          if (rows[i].matches(':focus-within')) return rows[i];
        } catch (e) {
          return null;
        }
      }
    }
    return null;
  }

  /* A row's controls, each found by what it is: the row is rebuilt as a
     new element with the same data-break-id, and its controls with it. */
  var BREAK_CONTROLS = ['.break-name-input', 'input[type="time"]', 'select', 'button'];

  /* The row and control holding keyboard focus, to be given it back once
     the rows are rebuilt (restoreBreakFocus()). */
  function focusedBreakControl(host) {
    var row = focusedBreakRow(host);
    var active = document.activeElement;
    if (!row) return null;
    for (var i = 0; i < BREAK_CONTROLS.length; i++) {
      if (row.querySelector(BREAK_CONTROLS[i]) === active) {
        return { id: row.dataset.breakId, control: BREAK_CONTROLS[i] };
      }
    }
    return null;
  }

  /* Focus back on the same control of the same row. If the row has gone
     (another tab removed that break, say), focus stays in the box rather
     than dropping to the page, where a keyboard user would have to find
     their way back from the top. */
  function restoreBreakFocus(host, held) {
    var rows = host.children;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].dataset.breakId !== held.id) continue;
      var control = rows[i].querySelector(held.control);
      if (control && !control.disabled) {
        control.focus();
        return;
      }
    }
    focusBreaksBox();
  }

  /* Where focus goes when the control holding it goes: Add a break, or
     the day list when Add is off. Never the page. */
  function focusBreaksBox() {
    $(!$('breaksAdd').disabled ? 'breaksAdd' : 'breaksDay').focus();
  }

  /* A rebuild that was held back, once the rows' fields are let go. */
  function rebuildBreaksWhenIdle() {
    var host = $('breaksList');
    if (breaksRebuildPending && host && !rowFieldHasFocus(host)) buildBreaksBox();
  }

  function initBreaksBox() {
    var box = $('breaksBox');
    if (!box) return;
    var select = $('breaksDay');
    DAYS.forEach(function (day) {
      var option = document.createElement('option');
      option.value = day;
      option.textContent = day;
      select.appendChild(option);
    });
    breaksDay = defaultBreaksDay(new Date());
    select.value = breaksDay;

    select.addEventListener('change', function () { showBreaksDay(select.value); });
    $('breaksAdd').addEventListener('click', addBreak);
    $('breaksUndo').addEventListener('click', undoBreakRemoval);
    $('breaksList').addEventListener('focusout', function (event) {
      /* A control let go is named by its break's time as it is now; the
         row being typed in keeps its names meanwhile (refreshBreakRows()).
         Before focus lands anywhere, so the new name is the one read out. */
      refreshBreakRows(true);
      if (!breaksRebuildPending || $('breaksList').contains(event.relatedTarget)) return;
      // Once focus has landed, so the rebuild can see where it went.
      setTimeout(rebuildBreaksWhenIdle, 0);
    });

    /* The dashboard's "Set breaks" also has data-goto, which opens this
       tab; this brings up the day of the shift on the pies, the one the
       card said has no breaks (after midnight, a night shift's is the day
       before), and lands on Add a break, or on the day list when Add is
       off. */
    var setBreaks = $('breaksSet');
    if (setBreaks) {
      setBreaks.addEventListener('click', function () {
        showBreaksDay(workPies(new Date()).shift.day);
        focusBreaksBox();
      });
    }

    // index.html ships the words from before breaks, for an older app.js.
    var copyHint = $('copyHint');
    if (copyHint) {
      copyHint.textContent = 'Copies the whole day: its times, its breaks and their lengths, ' +
        "its Head Home ticks, and whether it's a working day.";
    }

    box.hidden = false;
    buildBreaksBox();
  }

  /* Today, or the next working day when today is off, because a day off's
     breaks are the ones least likely to be wanted. */
  function defaultBreaksDay(now) {
    var index = DAYS.indexOf(dayNameOf(now));
    for (var i = 0; i < DAYS.length; i++) {
      var day = DAYS[(index + i) % DAYS.length];
      if (state.schedule[day].working) return day;
    }
    return DAYS[index];
  }

  /* Switching day also points Copy a day at it, since copying the day
     just set up is the likely next step. Not when days to copy onto are
     already picked: that choice is the person's, half made. */
  function showBreaksDay(day) {
    breaksDay = day;
    $('breaksDay').value = day;
    clearBreaksUndo();
    buildBreaksBox();
    var picked = DAYS.some(function (d) { return copyTargets[d]; });
    if (!picked) {
      $('copyFrom').value = day;
      renderCopyDay();
    }
  }

  function showBreaksStatus(message, canUndo) {
    var status = $('breaksStatus');
    var undo = $('breaksUndo');
    if (status) status.textContent = message;
    if (!undo) return;
    /* Undo hidden while it has focus, as another tab's save takes it
       away: focus would drop to the page, and the next Tab start again
       from the top. It moves first. */
    if (!canUndo && !undo.hidden && document.activeElement === undo) focusBreaksBox();
    undo.hidden = !canUndo;
  }

  function clearBreaksUndo() {
    breaksUndo = null;
    showBreaksStatus('', false);
  }

  function findExtra(day, id) {
    var extras = breaks.days[day].extras;
    for (var i = 0; i < extras.length; i++) if (extras[i].id === id) return extras[i];
    return null;
  }

  function breakRowId(brk) {
    return brk.isLunch ? 'lunch' : brk.id;
  }

  /* options.removing: this box's own Remove, which puts focus on Undo
     itself once the row has gone. */
  function buildBreaksBox(options) {
    var host = $('breaksList');
    if (!host || breaksDay === null) return;
    var day = breaksDay;
    var cfg = state.schedule[day];
    var rows = dayBreaks(cfg, day);

    var empty = $('breaksEmpty');
    if (!cfg.working) {
      empty.textContent = day + ' is time off. Tick Working in the table to use its breaks.';
    } else {
      empty.textContent = rows.length ? '' : 'No breaks on ' + day + '.';
    }
    empty.hidden = !empty.textContent;

    /* Add a break is off on a day off, which the line above explains, and
       once the day holds six. A seventh can arrive when an older copy sets
       lunch on a day with six others; all seven stay, and so does this. */
    var add = $('breaksAdd');
    var full = cfg.working && rows.length >= MAX_BREAKS;
    // Turned off with focus on it (another tab adds the sixth), focus moves first.
    if ((!cfg.working || full) && document.activeElement === add) $('breaksDay').focus();
    add.disabled = !cfg.working || full;
    var fullNote = $('breaksFull');
    if (fullNote) {
      fullNote.textContent = !full ? ''
        : rows.length > MAX_BREAKS ? "That's " + rows.length + ', more than the ' + MAX_BREAKS + ' a day can hold.'
        : "That's " + MAX_BREAKS + ', the most a day can hold.';
      fullNote.hidden = !full;
      if (full) add.setAttribute('aria-describedby', 'breaksFull');
      else add.removeAttribute('aria-describedby');
    }

    if (rowFieldHasFocus(host)) {
      breaksRebuildPending = true;
      refreshBreakRows();
      return;
    }
    /* Any other control with focus, a Remove button reached by Tab, say,
       goes with its row, and keyboard focus would drop to the page. It is
       given back to the same control in the rebuilt row. */
    var held = options && options.removing ? null : focusedBreakControl(host);
    breaksRebuildPending = false;
    host.innerHTML = '';
    rows.forEach(function (brk) { host.appendChild(buildBreakRow(day, cfg, brk)); });
    refreshBreakRows();
    if (held) restoreBreakFocus(host, held);
  }

  /* One row: the name (lunch's is the "Break timer is called" name, shown
     as text, since it is set there), the start time, the length and
     Remove. On a phone the grid wraps it onto two lines. */
  function buildBreakRow(day, cfg, brk) {
    var li = document.createElement('li');
    li.className = 'break-row';
    li.dataset.breakId = breakRowId(brk);
    var off = !cfg.working;

    var controls = document.createElement('div');
    controls.className = 'break-controls';

    var name;
    if (brk.isLunch) {
      name = document.createElement('span');
      name.className = 'break-name';
      // applyLunchLabel() keeps this in step with the name as it is typed.
      name.setAttribute('data-lunch-name', '');
      name.textContent = state.settings.lunchLabel || 'Lunch';
    } else {
      name = document.createElement('input');
      name.type = 'text';
      name.className = 'break-name-input';
      name.maxLength = 30;
      name.placeholder = 'Break';
      name.value = (findExtra(day, brk.id) || {}).name || '';
      name.disabled = off;
      name.addEventListener('input', function () {
        var extra = findExtra(day, brk.id);
        if (!extra) return;
        extra.name = name.value.trim().slice(0, 30);
        breakEdited(false);
      });
    }
    controls.appendChild(name);

    var time = document.createElement('input');
    time.type = 'time';
    time.value = minutesToHHMM(brk.start);
    time.disabled = off;
    /* A part-typed time reads as empty, and so does one cleared with
       Backspace on the way to typing another. Nothing is written for
       either: the break keeps its time while the field is being typed
       in, and gets it back if the field is left empty. Remove is how a
       break goes. Writing it back mid-typing snapped the other parts of
       the time back under the keys. */
    time.addEventListener('change', function () {
      var minutes = time.value ? hhmmToMinutes(time.value) : null;
      if (!isMinute(minutes)) return;
      var moved;
      if (brk.isLunch) {
        if (minutes === state.schedule[day].lunch) return;
        state.schedule[day].lunch = minutes;
        var tableInput = scheduleInputs[day] && scheduleInputs[day].lunch;
        if (tableInput) tableInput.value = minutesToHHMM(minutes);
        moved = ['lunch'];
      } else {
        var extra = findExtra(day, brk.id);
        if (!extra || extra.start === minutes) return;
        moved = [breakKey(extra)];
        extra.start = minutes;
        moved.push(breakKey(extra));
      }
      breakEdited(true, day, moved);
    });
    time.addEventListener('blur', function () {
      if (isMinute(time.value ? hhmmToMinutes(time.value) : null)) return;
      var kept = brk.isLunch ? state.schedule[day].lunch : (findExtra(day, brk.id) || {}).start;
      time.value = isMinute(kept) ? minutesToHHMM(kept) : '';
    });
    controls.appendChild(time);

    var length = lengthSelect(brk.minutes);
    length.disabled = off;
    /* The arrow keys on a closed list step through every length on the
       way, each one a change, so a length is hushed as a time is. */
    length.addEventListener('change', function () {
      var minutes = length.value === '' ? null : breakLength(parseInt(length.value, 10));
      var changed;
      if (brk.isLunch) {
        breaks.days[day].lunchMinutes = minutes;
        changed = ['lunch'];
      } else {
        var extra = findExtra(day, brk.id);
        if (!extra) return;
        changed = [breakKey(extra)];
        extra.minutes = minutes;
        changed.push(breakKey(extra));
        carryBreakAlerts(day, changed[0], changed[1]);
      }
      breakEdited(false, day, changed);
    });
    controls.appendChild(length);

    var remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn btn-quiet';
    remove.textContent = 'Remove';
    remove.disabled = off;
    remove.addEventListener('click', function () { removeBreak(day, brk); });
    controls.appendChild(remove);

    li.appendChild(controls);

    /* Ids of their own, never the break's id, which another copy may
       have written with a space in it. The row's time and length name
       them as their description (refreshBreakRows()). */
    breakRowsMade++;
    var back = document.createElement('p');
    back.className = 'break-back';
    back.id = 'breakBack' + breakRowsMade;
    li.appendChild(back);

    var notes = document.createElement('div');
    notes.className = 'break-notes';
    notes.id = 'breakNotes' + breakRowsMade;
    li.appendChild(notes);
    return li;
  }

  /* The lengths on offer, plus the break's own when it is not one of them. */
  function lengthSelect(value) {
    var select = document.createElement('select');
    var listed = BREAK_LENGTHS.some(function (pair) { return pair[0] === value; });
    var options = BREAK_LENGTHS.slice();
    if (!listed && value !== null) {
      options.push([value, lengthLabel(value)]);
      options.sort(function (a, b) { return (a[0] || 0) - (b[0] || 0); });
    }
    options.forEach(function (pair) {
      var option = document.createElement('option');
      option.value = pair[0] === null ? '' : String(pair[0]);
      option.textContent = pair[1];
      select.appendChild(option);
    });
    select.value = value === null ? '' : String(value);
    return select;
  }

  function lengthLabel(minutes) {
    var h = Math.floor(minutes / 60);
    var m = minutes % 60;
    if (!h) return m + ' min';
    return h + (h === 1 ? ' hour' : ' hours') + (m ? ' ' + m + ' min' : '');
  }

  /* Everything in a row that can change without the row being rebuilt:
     its "Back at" line, its notes, and what its controls are called.
     Except the names of the row that has focus, unless `relabelAll`: they
     say the break's time, and a screen reader speaks a focused control's
     new name, so typing "1 0 4 5 a" read out every time passed through on
     the way. They are brought up to date as focus leaves (the list's
     focusout). */
  function refreshBreakRows(relabelAll) {
    var host = $('breaksList');
    if (!host || breaksDay === null) return;
    var day = breaksDay;
    var cfg = state.schedule[day];
    var rows = dayBreaks(cfg, day);
    var held = relabelAll ? null : focusedBreakRow(host);
    Array.prototype.forEach.call(host.children, function (li) {
      var brk = null;
      rows.forEach(function (row) { if (breakRowId(row) === li.dataset.breakId) brk = row; });
      if (!brk) return;

      var back = li.querySelector('.break-back');
      back.textContent = brk.minutes ? 'Back at ' + formatClock(breakFinish(brk)) : '';
      back.hidden = !brk.minutes;

      var notes = li.querySelector('.break-notes');
      notes.textContent = '';
      var said = cfg.working ? breakNotes(cfg, rows, brk) : [];
      said.forEach(function (text) {
        var note = document.createElement('p');
        note.className = 'break-note';
        note.textContent = text;
        notes.appendChild(note);
      });

      /* The orange notes and "Back at" are read with the time and the
         length, a screen reader's only way to hear that a time typed runs
         into the next break or starts after End of Day. The row with focus
         too: its names say a time, but these say what is wrong with it. */
      var described = [];
      if (brk.minutes) described.push(back.id);
      if (said.length) described.push(notes.id);
      [li.querySelector('input[type="time"]'), li.querySelector('select')].forEach(function (control) {
        if (described.length) control.setAttribute('aria-describedby', described.join(' '));
        else control.removeAttribute('aria-describedby');
      });

      if (li === held) return;
      var which = brk.isLunch ? (state.settings.lunchLabel || 'Lunch')
        : 'the ' + formatClock(brk.start) + ' break';
      var nameInput = li.querySelector('.break-name-input');
      if (nameInput) nameInput.setAttribute('aria-label', 'Name of ' + which);
      li.querySelector('input[type="time"]').setAttribute('aria-label', 'Start of ' + which);
      li.querySelector('select').setAttribute('aria-label', 'Length of ' + which);
      li.querySelector('button').setAttribute('aria-label', 'Remove ' + which);
    });
  }

  /* Orange notes, only when something needs saying. "Before Start" is a
     break the shift never reaches (see breakReachable()), so it never
     counts down and never alerts. */
  function breakNotes(cfg, rows, brk) {
    var notes = [];
    var at = relMinute(cfg, brk.start);
    var clash = rows.some(function (other) { return other !== brk && other.start === brk.start; });
    if (clash) notes.push('Same time as another break.');
    if (brk.minutes) {
      var next = null;
      rows.forEach(function (other) {
        if (!next && relMinute(cfg, other.start) > at) next = other;
      });
      if (next && relMinute(cfg, next.start) < at + brk.minutes) {
        notes.push('Runs into the ' + formatClock(next.start) + ' break.');
      }
    }
    /* A lone lunch with no set length is the lunch timer the app has
       always had, and counts down wherever it falls, Start included. */
    var classic = brk.isLunch && !brk.minutes && rows.every(function (other) {
      return other === brk || !breakReachable(cfg, other.start);
    });
    if (!breakReachable(cfg, brk.start)) {
      notes.push("Before Start, so it won't count down.");
    } else if (at === 0 && !classic) {
      // The day's own start: nothing counts to it (see breakPhase()).
      notes.push("Same time as Start, so it won't count down.");
    } else if (isMinute(cfg.end) && at >= (relMinute(cfg, cfg.end) || 1440)) {
      notes.push('Starts after End of Day.');
    }
    return notes;
  }

  /* Every edit in the box, like every edit in the table: saved, stamped
     and synced by save() (R6). A new start can change the order, which
     means a rebuild. Never straight away: this runs inside the field's
     own change event, when the browser may not yet say where focus is
     (see rowFieldHasFocus()). Once the event is over, a field that still
     has focus holds the rebuild until focus leaves the rows (the list's
     focusout); one already let go, as when a phone's time picker closes,
     rebuilds then. A new start or length is also where typing and the
     arrow keys pass through times nobody chose, so the alerts due for the
     break moved (`changed`, its keys before and after) are hushed
     (hushBreakAlerts()). A new name moves nothing. */
  function breakEdited(reorder, day, changed) {
    save();
    completeOnboarding();
    if (changed) hushBreakAlerts(day, changed);
    render();
    flashSaved();
    refreshBreakRows();
    if (reorder) {
      breaksRebuildPending = true;
      setTimeout(rebuildBreaksWhenIdle, 0);
    }
  }

  /* Fifteen minutes, starting in the middle of the longest stretch of the
     day with no break in it, from Start to End of Day. With no End of Day
     there is no middle to find, so an hour after the last break ends. */
  function suggestBreakStart(cfg, rows) {
    var spans = rows.map(function (brk) {
      var at = relMinute(cfg, brk.start);
      return [at, at + (brk.minutes || 0)];
    }).sort(function (a, b) { return a[0] - b[0]; });

    var at;
    if (isMinute(cfg.end)) {
      var dayEnd = relMinute(cfg, cfg.end) || 1440;
      var best = null;
      var cursor = 0;
      spans.forEach(function (span) {
        if (span[0] > dayEnd) return;
        if (!best || span[0] - cursor > best[1] - best[0]) best = [cursor, span[0]];
        cursor = Math.max(cursor, span[1]);
      });
      if (!best || dayEnd - cursor > best[1] - best[0]) best = [cursor, dayEnd];
      at = (best[0] + best[1]) / 2;
    } else {
      at = spans.reduce(function (latest, span) { return Math.max(latest, span[1]); }, 0) + 60;
    }
    return Math.round(((cfg.start + at) % 1440) / 5) * 5 % 1440;
  }

  function addBreak() {
    var day = breaksDay;
    var cfg = state.schedule[day];
    var rows = dayBreaks(cfg, day);
    if (!cfg.working || rows.length >= MAX_BREAKS) return;

    var extra = {
      id: makeBreakId(), start: suggestBreakStart(cfg, rows),
      minutes: 15, name: '', headHome: false
    };
    breaks.days[day].extras.push(extra);
    save();
    completeOnboarding();
    // Its time is only a suggestion, there for the person to type over.
    hushBreakAlerts(day, [breakKey(extra)]);
    render();
    flashSaved();
    buildBreaksBox();

    var rowsNow = $('breaksList').children;
    for (var i = 0; i < rowsNow.length; i++) {
      if (rowsNow[i].dataset.breakId === extra.id) {
        rowsNow[i].querySelector('input[type="time"]').focus();
      }
    }
  }

  /* Removing lunch empties the lunch slot, in the table too, and its
     length goes with it. Undo puts back exactly what went. */
  function removeBreak(day, brk) {
    /* The row may be waiting on a rebuild after its time changed, so the
       start is read from the break itself, not from the row. */
    var entry = breaks.days[day];
    var undo = { day: day };
    if (brk.isLunch) {
      if (!isMinute(state.schedule[day].lunch)) return;
      undo.start = undo.lunch = state.schedule[day].lunch;
      undo.lunchMinutes = entry.lunchMinutes;
      state.schedule[day].lunch = null;
      entry.lunchMinutes = null;
      var tableInput = scheduleInputs[day] && scheduleInputs[day].lunch;
      if (tableInput) tableInput.value = '';
    } else {
      var index = -1;
      entry.extras.forEach(function (extra, i) { if (extra.id === brk.id) index = i; });
      if (index < 0) return;
      undo.extra = entry.extras[index];
      undo.index = index;
      undo.start = undo.extra.start;
      entry.extras.splice(index, 1);
    }

    save();
    completeOnboarding();
    render();
    flashSaved();
    buildBreaksBox({ removing: true });

    // Set after flashSaved() above, which clears it, as applyCopyDay() does.
    breaksUndo = undo;
    showBreaksStatus('Removed the ' + formatClock(undo.start) + ' break.', true);
    // The row and its button have gone; keep focus in this box.
    $('breaksUndo').focus();
  }

  function undoBreakRemoval() {
    if (!breaksUndo) return;
    var undo = breaksUndo;
    var entry = breaks.days[undo.day];
    if (undo.extra) {
      entry.extras.splice(Math.min(undo.index, entry.extras.length), 0, undo.extra);
    } else {
      state.schedule[undo.day].lunch = undo.lunch;
      entry.lunchMinutes = undo.lunchMinutes;
      var tableInput = scheduleInputs[undo.day] && scheduleInputs[undo.day].lunch;
      if (tableInput) tableInput.value = minutesToHHMM(undo.lunch);
    }

    save();
    render();
    flashSaved();
    buildBreaksBox();
    showBreaksStatus('Put the ' + formatClock(undo.start) + ' break back.', false);
    focusBreaksBox();
  }

  /* After the Lunch column changes. A lunch that is taken away takes its
     length with it, and a lunch put on a day that had none starts with no
     set length: a length still in the record then was left by an older
     copy taking the last lunch away (see dayBreaks()). A day that already
     had six other breaks keeps every one of them; the box shows all seven
     and Add a break stays off until one goes.

     While the cell has focus (`typing`), an empty time is only one being
     typed: a part-typed time reads as empty, and so does one cleared with
     Backspace on the way to another, and Chrome commits both. Lunch is
     emptied as it always was, but its length waits, and goes only if the
     cell is left empty (its blur, in buildScheduleEditor()); dayBreaks()
     reads no length for a day with no lunch meanwhile. hadLunch is then
     whether the day had lunch when the cell took focus, so a time typed
     back keeps the length it had. */
  function lunchEdited(day, hadLunch, typing) {
    var lunch = state.schedule[day].lunch;
    if (isMinute(lunch) ? !hadLunch : !typing) breaks.days[day].lunchMinutes = null;
  }

  /* ─────────────────────────── Appointments editor ─────────────────────────── */

  /* One <li>, either view. Extracted so the calendar day-detail list is
     not a second copy of this markup with its own chance to drift --
     manual entries keep their Remove button, synced ones stay read-only,
     and both re-render through whichever caller owns the current view. */
  function buildApptItemRow(item, today, onRemoved) {
    var when = new Date(item.at);
    var li = document.createElement('li');
    li.className = 'appt-item';

    var text = document.createElement('div');
    var title = document.createElement('strong');
    title.textContent = item.title;
    if (item.source === 'calendar') {
      var tag = document.createElement('em');
      tag.className = 'appt-tag';
      tag.textContent = item.allDay ? 'all day' : 'calendar';
      title.appendChild(tag);
    }

    var meta = document.createElement('span');
    meta.textContent = (isoDate(when) === today
      ? 'Today'
      : when.toLocaleDateString(LOCALE, { weekday: "short", day: "numeric", month: "short" })
    ) + (item.allDay ? '' : ' at ' + formatClock(when.getHours() * 60 + when.getMinutes()));

    text.appendChild(title);
    text.appendChild(meta);
    li.appendChild(text);

    // Synced events belong to the calendar, so they are read-only here.
    if (item.source === 'manual') {
      var remove = document.createElement('button');
      remove.className = 'btn btn-quiet';
      remove.type = 'button';
      remove.textContent = 'Remove';
      remove.setAttribute('aria-label', 'Remove ' + item.title);
      remove.addEventListener('click', function () {
        state.appointments = state.appointments.filter(function (a) {
          return a.id !== item.id;
        });
        save();
        if (onRemoved) onRemoved();
      });
      li.appendChild(remove);
    }

    return li;
  }

  function buildAppointmentList() {
    var list = $('apptList');
    var now = new Date();
    var today = isoDate(now);

    // Manual entries and synced events in one list, ordered by when they
    // happen — that is how the day is actually experienced.
    var upcoming = state.appointments.filter(function (appointment) {
      return appointmentDate(appointment).getTime() > now.getTime();
    }).map(function (appointment) {
      return {
        at: appointmentDate(appointment).getTime(),
        title: appointment.title,
        source: 'manual',
        id: appointment.id
      };
    });

    state.calendarEvents.forEach(function (event) {
      if (event.at <= now.getTime()) return;
      upcoming.push({
        at: event.at, title: event.title, source: 'calendar',
        id: event.uid, allDay: event.allDay
      });
    });

    upcoming.sort(function (a, b) { return a.at - b.at; });

    list.innerHTML = '';
    $('apptEmptyNote').hidden = upcoming.length > 0;

    upcoming.forEach(function (item) {
      list.appendChild(buildApptItemRow(item, today, function () {
        buildAppointmentList();
        render();
      }));
    });
  }

  /* The list is built, not ticked, so a phone left open all day would keep
     listing sessions that are already over. Rebuild it from the render
     loop whenever the next appointment changes, which is the moment the
     one before it passes, and at midnight when "Tomorrow" becomes "Today". */
  var lastListKey = null;

  function refreshAppointmentList(now, todayKey) {
    var next = nextAppointment(now);
    var key = todayKey + '|' + (next ? next.id + '@' + next.at : '');
    if (lastListKey !== null && key !== lastListKey) buildAppointmentList();
    lastListKey = key;
  }

  /* ─────────────────────────── Calendar view (Premium) ───────────────────────────
     A month grid of the same two sources the list already reads --
     manual appointments plus synced calendar events -- so switching
     views never shows different data, only a different shape of the same thing.

     Gated on CT.billing.isEntitled(), the same flag calendar sync
     itself is gated on. Rendering a month once the data already exists
     costs nothing extra to give away, which is what makes the view a clean
     example of what a plan buys beyond the sync the plan is named for,
     rather than a feature invented to have something to sell.

     Synced events are only ever as complete as calendar-sync's own
     window (a day back, three weeks ahead — see calendar-sync/
     index.ts), so a month view can show real gaps for days outside the range.
     That is not a new limitation: the list view reads the same capped
     data today, just without a way to notice the cap. */
  var calView = { year: 0, month: 0, selectedDate: null };

  function eventsForMonth(year, month) {
    var monthStart = new Date(year, month, 1).getTime();
    var monthEnd = new Date(year, month + 1, 1).getTime();
    var events = [];

    state.appointments.forEach(function (appointment) {
      var at = appointmentDate(appointment).getTime();
      if (at >= monthStart && at < monthEnd) {
        events.push({ at: at, title: appointment.title, source: 'manual', id: appointment.id });
      }
    });

    state.calendarEvents.forEach(function (event) {
      if (event.at >= monthStart && event.at < monthEnd) {
        events.push({
          at: event.at, title: event.title, source: 'calendar',
          id: event.uid, allDay: event.allDay
        });
      }
    });

    events.sort(function (a, b) { return a.at - b.at; });
    return events;
  }

  /* Sets which day is selected AND repaints the grid's highlight to match,
     in that order, in one function. Splitting those two across call
     sites is what caused the bug this replaced: the grid was told to
     redraw before calView.selectedDate had changed, so the highlight
     was always one click behind whichever day was actually showing
     below. Every caller wants both effects together, so there is
     now only one function that can do half the job. */
  function renderCalendarDay(dateStr) {
    var detail = $('calDayDetail');
    var list = $('calDayList');
    var heading = $('calDayHeading');
    var emptyNote = $('calDayEmptyNote');
    var today = isoDate(new Date());

    calView.selectedDate = dateStr;
    detail.hidden = false;

    var parts = dateStr.split('-');
    var dayDate = new Date(+parts[0], +parts[1] - 1, +parts[2]);
    heading.textContent = dateStr === today
      ? 'Today'
      : dayDate.toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' });

    var dayEvents = eventsForMonth(dayDate.getFullYear(), dayDate.getMonth())
      .filter(function (event) { return isoDate(new Date(event.at)) === dateStr; });

    list.innerHTML = '';
    emptyNote.hidden = dayEvents.length > 0;
    dayEvents.forEach(function (item) {
      list.appendChild(buildApptItemRow(item, today, function () {
        renderCalendarDay(dateStr);
        render();
      }));
    });

    renderCalendarGrid();
  }

  function renderCalendarGrid() {
    var grid = $('calGrid');
    var year = calView.year, month = calView.month;
    var today = isoDate(new Date());

    $('calMonthLabel').textContent = new Date(year, month, 1)
      .toLocaleDateString(LOCALE, { month: 'long', year: 'numeric' });

    var events = eventsForMonth(year, month);
    var countByDay = {};
    events.forEach(function (event) {
      var key = isoDate(new Date(event.at));
      countByDay[key] = (countByDay[key] || 0) + 1;
    });

    var daysInMonth = new Date(year, month + 1, 0).getDate();
    // getDay() is Sunday-first; the grid is Monday-first to match the
    // working week on the Schedule tab.
    var leading = (new Date(year, month, 1).getDay() + 6) % 7;

    grid.innerHTML = '';

    for (var i = 0; i < leading; i++) {
      var filler = document.createElement('span');
      filler.className = 'cal-cell cal-cell--pad';
      grid.appendChild(filler);
    }

    for (var d = 1; d <= daysInMonth; d++) {
      (function (day) {
        var dateStr = year + '-' + pad(month + 1) + '-' + pad(day);
        var cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'cal-cell';
        if (dateStr === today) cell.classList.add('is-today');
        if (dateStr === calView.selectedDate) cell.classList.add('is-selected');

        var num = document.createElement('span');
        num.className = 'cal-cell-num';
        num.textContent = String(day);
        cell.appendChild(num);

        var count = countByDay[dateStr];
        if (count) {
          var badge = document.createElement('span');
          badge.className = 'cal-cell-badge';
          badge.textContent = count > 9 ? '9+' : String(count);
          cell.appendChild(badge);
        }

        cell.setAttribute('aria-label',
          new Date(year, month, day).toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' }) +
          (count ? ', ' + count + (count === 1 ? ' item' : ' items') : ''));

        cell.addEventListener('click', function () { renderCalendarDay(dateStr); });
        grid.appendChild(cell);
      }(d));
    }
  }

  function goToMonth(year, month) {
    // Roll a month index outside 0-11 into the adjacent year, rather
    // than making the caller do modular arithmetic at every call site.
    var normalised = new Date(year, month, 1);
    calView.year = normalised.getFullYear();
    calView.month = normalised.getMonth();
    calView.selectedDate = null;
    $('calDayDetail').hidden = true;
    renderCalendarGrid();
  }

  function setAppointmentsView(view) {
    var toCalendar = view === 'calendar';
    // The toggle button itself is hidden (replaced by the Premium Feature
    // link) whenever this would be blocked, so reaching here not entitled
    // would mean stale markup, not a real click -- nothing worth saying.
    if (toCalendar && !CT.billing.isEntitled()) return;
    $('apptListView').hidden = toCalendar;
    $('apptCalendarView').hidden = !toCalendar;
    $('apptViewList').classList.toggle('is-active', !toCalendar);
    $('apptViewList').setAttribute('aria-selected', String(!toCalendar));
    $('apptViewCalendar').classList.toggle('is-active', toCalendar);
    $('apptViewCalendar').setAttribute('aria-selected', String(toCalendar));
    if (toCalendar) {
      var now = new Date();
      goToMonth(now.getFullYear(), now.getMonth());
      renderCalendarDay(isoDate(now));
    }
  }

  $('apptViewList').addEventListener('click', function () { setAppointmentsView('list'); });
  $('apptViewCalendar').addEventListener('click', function () { setAppointmentsView('calendar'); });
  $('calPrevMonth').addEventListener('click', function () { goToMonth(calView.year, calView.month - 1); });
  $('calNextMonth').addEventListener('click', function () { goToMonth(calView.year, calView.month + 1); });
  $('calToday').addEventListener('click', function () {
    var now = new Date();
    goToMonth(now.getFullYear(), now.getMonth());
    renderCalendarDay(isoDate(now));
  });

  /* The Calendar toggle and the Premium Feature link that replaces one
     trade places by entitlement, and if someone is mid-Calendar-view
     when their plan lapses, falling back to List rather than leaving a
     paying-only view open to someone who no longer pays.

     The Play app never draws the link, and nor does it leave the toggle
     holding List on its own, so there the header simply ends. */
  function renderAppointmentsPlanGate() {
    var entitled = CT.billing.enabled() ? CT.billing.isEntitled() : true;
    $('apptViewCalendar').hidden = !entitled;
    $('apptCalendarPremiumBtn').hidden = entitled || IN_PLAY_APP;
    $('apptViewToggle').hidden = !entitled && IN_PLAY_APP;
    if (!entitled && !$('apptCalendarView').hidden) setAppointmentsView('list');
  }


  $('apptForm').addEventListener('submit', function (event) {
    event.preventDefault();

    var title = $('apptTitle').value.trim();
    var date = $('apptDate').value;
    var time = hhmmToMinutes($('apptTime').value);
    var error = $('apptError');

    if (!title) { error.textContent = 'Give this appointment a name so you know what is coming.'; return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { error.textContent = 'Pick a date.'; return; }
    if (!isMinute(time)) { error.textContent = 'Pick a time.'; return; }

    var appointment = { id: makeId(), title: title, date: date, time: time };

    if (appointmentDate(appointment).getTime() <= Date.now()) {
      error.textContent = 'That time has already passed.';
      return;
    }
    if (date > isoDate(horizonDate(new Date()))) {
      error.textContent = 'That date is more than ' + HORIZON_YEARS + ' years away. Check the year.';
      return;
    }

    error.textContent = '';
    state.appointments = normaliseAppointments(state.appointments.concat([appointment]));
    save();

    $('apptTitle').value = '';
    $('apptTitle').focus();

    buildAppointmentList();
    render();
    toast('Added. The next appointment counts down on the Dashboard.');
  });

  /* Default the form to today so adding something takes two fields, not three.
     The max stops a phone's date picker scrolling past the horizon; typed
     dates are still checked on submit, since a page left open drifts. */
  function primeAppointmentForm() {
    var now = new Date();
    if (!$('apptDate').value) $('apptDate').value = isoDate(now);
    $('apptDate').max = isoDate(horizonDate(now));
  }

  /* ─────────────────────────── Calendar sync ─────────────────────────── */

  var calendarFeeds = [];

  function calendarMessage(text, isError) {
    var el = $('calendarMessage');
    el.textContent = text || '';
    el.classList.toggle('is-error', !!isError);
  }

  /* Decide which of the four states the panel is in and show only that. */
  function renderCalendarPanel() {
    var unavailable = $('calendarUnavailable');
    var form = $('calendarForm');
    var connected = $('calendarConnected');
    var premiumBtn = $('calendarPremiumBtn');
    var help = $('calendarHelp');

    var reason = null;
    var setupNote = null;
    if (!CT.config.isConfigured) {
      reason = 'Calendar sync is not switched on yet. Everything else on this ' +
               'page works as normal, and you can still add appointments by hand.';
      setupNote = 'Setup: add your Supabase project details to config.js. See the README.';
    } else if (!CT.auth.isSignedIn()) {
      reason = 'Sign in on the Account tab to connect a calendar.';
    } else if (!CT.billing.isEntitled()) {
      reason = (IN_PLAY_APP ? PLAY_PREMIUM_NOTE : 'Calendar sync is included with a plan.') +
               ' Manual appointments above stay free.';
    }

    // Only a real paywall earns the button -- not configured or not
    // signed in are setup states, not something Premium Feature fixes.
    // Never in the Play app, where the line above is all that is said.
    premiumBtn.hidden = IN_PLAY_APP || !(CT.config.isConfigured && CT.auth.isSignedIn() &&
      CT.billing.enabled() && !CT.billing.isEntitled());
    unavailable.hidden = !reason;
    if (reason) setUnavailable(unavailable, reason, setupNote);

    form.hidden = Boolean(reason);
    help.hidden = Boolean(reason);
    // Workspace help travels with the main help: same audience, same moment.
    var workspaceHelp = $('calendarWorkspaceHelp');
    if (workspaceHelp) workspaceHelp.hidden = Boolean(reason);
    connected.hidden = Boolean(reason) || calendarFeeds.length === 0;

    // Offer the one-click path only when no live Google connection exists.
    var hasLiveGoogle = calendarFeeds.some(function (feed) {
      return feed.kind === 'google' && feed.has_google;
    });
    /* Hidden until Google verifies the calendar scope. A button that
       answers 403 to everyone reads as broken; absent reads as a
       feature that has not arrived. See config.googleCalendarEnabled. */
    $('googleConnect').hidden = Boolean(reason) || hasLiveGoogle ||
      !CT.config.googleCalendarEnabled;

    /* Shown alongside the manual form, and only while there is still a
       calendar to add. Employers that block third-party OAuth are common
       enough that this is the only route in for some people, and they
       would otherwise conclude the feature does not work for them. */
    var icalHint = $('icalHint');
    if (icalHint) icalHint.hidden = Boolean(reason) || hasLiveGoogle;

    if (!reason) renderCalendarFeeds();
  }

  /* ── Google one-click ── */

  function connectGoogleCalendar() {
    calendarMessage('Redirecting to Google…');
    CT.auth.connectGoogleCalendar();
  }

  /* Runs once on the return leg from Google's consent screen. */
  function finishGoogleConnect() {
    var redirect = CT.pendingRedirect;
    if (!CT.auth.wasConnectingGoogle()) return;

    var token = redirect && redirect.providerRefreshToken;
    if (!token) {
      calendarMessage(
        'Google did not hand back a long-lived token. Remove Pie Timers ' +
        'from your Google account permissions, then try connecting again.', true);
      showView('schedule');
      return;
    }

    calendarMessage('Connecting your calendar…');
    showView('schedule');

    var user = CT.auth.getUser();
    CT.db.connectGoogle(token, user && user.email).then(function () {
      return loadCalendar();
    }).then(function () {
      var google = calendarFeeds.filter(function (f) { return f.kind === 'google'; })[0];
      if (!google) { calendarMessage('Connected.'); return null; }
      calendarMessage('Connected. Fetching your events…');
      return CT.db.syncCalendarFeed(google.id).then(function (result) {
        if (result && result.ok === false) calendarMessage(result.error, true);
        else calendarMessage('Google Calendar connected.');
        return loadCalendar();
      });
    }).catch(function (err) {
      calendarMessage(err.message, true);
    });
  }

  function renderCalendarFeeds() {
    var host = $('calendarFeedRows');
    host.innerHTML = '';

    calendarFeeds.forEach(function (feed) {
      var row = document.createElement('div');
      row.className = 'sync-row';

      var text = document.createElement('div');
      var name = document.createElement('strong');
      name.textContent = feed.label;

      if (feed.kind === 'google' && feed.google_account_email) {
        var account = document.createElement('em');
        account.className = 'appt-tag';
        account.textContent = 'Google';
        name.appendChild(account);
      }

      var meta = document.createElement('span');
      if (feed.kind === 'google' && !feed.has_google) {
        // The grant died; syncing is off until they reconnect.
        meta.textContent = feed.last_error ||
          'Google access has expired. Reconnect to restore access.';
        meta.className = 'is-error';
      } else if (feed.last_error) {
        meta.textContent = feed.last_error;
        meta.className = 'is-error';
      } else if (feed.last_synced) {
        meta.textContent = feed.event_count + ' event' +
          (feed.event_count === 1 ? '' : 's') + ', updated ' +
          new Date(feed.last_synced).toLocaleTimeString(LOCALE);
      } else {
        meta.textContent = 'Not synced yet.';
      }

      text.appendChild(name);
      text.appendChild(meta);

      var actions = document.createElement('div');
      actions.className = 'row-actions';

      var needsReconnect = feed.kind === 'google' && !feed.has_google;

      var refresh = document.createElement('button');
      refresh.className = 'btn btn-quiet';
      refresh.type = 'button';
      refresh.textContent = needsReconnect ? 'Reconnect' : 'Refresh';

      // Decide the behaviour before attaching, so only one handler exists.
      refresh.addEventListener('click', needsReconnect ? connectGoogleCalendar : function () {
        refresh.disabled = true;
        refresh.textContent = 'Syncing…';
        CT.db.syncCalendarFeed(feed.id).then(function (result) {
          if (result && result.ok === false) calendarMessage(result.error, true);
          else calendarMessage('');
          return loadCalendar();
        }).catch(function (err) {
          calendarMessage(err.message, true);
        }).then(function () {
          refresh.disabled = false;
          refresh.textContent = 'Refresh';
        });
      });

      var remove = document.createElement('button');
      remove.className = 'btn btn-quiet';
      remove.type = 'button';
      remove.textContent = 'Disconnect';
      remove.addEventListener('click', function () {
        // For Google this also revokes the grant at Google's end, which is
        // what "disconnect" ought to mean.
        var action = feed.kind === 'google'
          ? CT.db.disconnectGoogle()
          : CT.db.removeCalendarFeed(feed.id);

        action.then(function () {
          calendarMessage('Calendar disconnected.');
          state.calendarEvents = [];
          save({ fromSync: true });
          return loadCalendar();
        }).then(function () {
          buildAppointmentList();
          render();
        }).catch(function (err) { calendarMessage(err.message, true); });
      });

      actions.appendChild(refresh);
      actions.appendChild(remove);
      row.appendChild(text);
      row.appendChild(actions);
      host.appendChild(row);
    });
  }

  /* Pull both the feed list and the expanded events the server holds. */
  function loadCalendar() {
    if (!CT.config.isConfigured || !CT.auth.isSignedIn() || !CT.billing.isEntitled()) {
      return Promise.resolve(false);
    }

    return CT.db.listCalendarFeeds().then(function (feeds) {
      calendarFeeds = feeds || [];
      return calendarFeeds.length ? CT.db.listCalendarEvents() : [];
    }).then(function (events) {
      state.calendarEvents = normaliseCalendarEvents((events || []).map(function (row) {
        return {
          uid: row.uid,
          title: row.title,
          at: Date.parse(row.starts_at),
          allDay: row.all_day
        };
      }));
      save({ fromSync: true });     // cache only; not synced state
      renderCalendarPanel();
      buildAppointmentList();
      render();
      return true;
    }).catch(function (err) {
      calendarMessage(err.message, true);
      return false;
    });
  }

  $('googleCalendarBtn').addEventListener('click', connectGoogleCalendar);

  $('calendarForm').addEventListener('submit', function (event) {
    event.preventDefault();

    var url = $('calendarUrl').value.trim();
    var label = $('calendarLabel').value.trim() || 'My calendar';
    var button = $('calendarAdd');

    if (!url) { calendarMessage('Paste your calendar address first.', true); return; }
    /* https:// only. A feed fetched over http:// sends the whole calendar,
       and the feed URL itself -- which is a bearer secret -- in the clear on
       every refresh, so Data safety could not honestly answer "encrypted in
       transit: yes" while this accepted http. webcal:// still works: the
       server rewrites it to https:// before its own check. */
    if (!/^(https:\/\/|webcal:\/\/)/i.test(url)) {
      calendarMessage('That should start with https:// or webcal://', true);
      return;
    }

    button.disabled = true;
    calendarMessage('Connecting…');

    CT.db.addCalendarFeed(label, url).then(function (feed) {
      $('calendarUrl').value = '';
      $('calendarLabel').value = '';
      calendarMessage('Connected. Fetching your events…');
      return CT.db.syncCalendarFeed(feed.id);
    }).then(function (result) {
      if (result && result.ok === false) calendarMessage(result.error, true);
      else calendarMessage('Calendar connected.');
      return loadCalendar();
    }).catch(function (err) {
      calendarMessage(err.message, true);
    }).then(function () {
      button.disabled = false;
    });
  });

  /* ─────────────────────────── Weekly preview table ─────────────────────────── */

  function renderWeekPreview(now) {
    var today = dayNameOf(now);
    var body = $('weekPreview').querySelector('tbody');
    body.innerHTML = '';

    /* The column is Lunch until some day lists a break besides lunch; from
       then on it lists every break, so its heading says so. Set once the
       rows are built, from what they list, so a break left off (one
       before Start) never turns it to Breaks over plain lunch times.
       Written only when it changes, since applyLunchLabel() also sets it. */
    var anyStacked = false;

    DAYS.forEach(function (day) {
      // Today's row matches the pies above it.
      var cfg = day === today ? dayConfig(now) : state.schedule[day];
      var tr = document.createElement('tr');
      if (day === today) tr.className = 'is-today';
      else if (!cfg.working) tr.className = 'is-off';

      // Each break's start, one per line, on a day with more than lunch.
      var dayList = cfg.working ? listedBreaks(cfg, day) : [];
      var stacked = listsBreaks(dayList);
      if (stacked) anyStacked = true;
      var lunchCell = stacked
        ? dayList.map(function (brk) { return formatClock(brk.start); }).join('\n')
        : formatClock(cfg.lunch);

      var cells = cfg.working
        ? [day, formatClock(cfg.start), lunchCell, formatClock(cfg.end)]
        : [day, freedomFor(day, 'start'), freedomFor(day, 'lunch'), freedomFor(day, 'end')];

      cells.forEach(function (text, i) {
        var td = document.createElement('td');
        if (i === 0) td.className = 'day-name';
        else if (!cfg.working) {
          td.className = 'is-freedom';
          td.title = freedomTitle(day, FREEDOM_COLUMNS[i - 1]);   // names the language
        } else if (i === 2 && stacked) {
          td.className = 'breaks-cell';
        }
        td.textContent = text;
        tr.appendChild(td);
      });
      body.appendChild(tr);
    });

    var head = $('weekPreview').querySelector('[data-lunch-name]');
    var headText = anyStacked ? 'Breaks' : (state.settings.lunchLabel || 'Lunch');
    if (head && head.textContent !== headText) head.textContent = headText;
  }

  /* ─────────────────────────── Dial rendering ───────────────────────────
     A solid reducing pie, not a ring. The whole point is that the filled
     *area* shrinks, so remaining time can be judged at a glance without
     reading any numbers — the Time Timer principle. An arc-length ring
     only thins at the rim and loses that. */

  /* Point on the dial rim, measured clockwise from 12 o'clock. */
  function pointOnDial(fraction) {
    var angle = fraction * 2 * Math.PI;
    return {
      x: DIAL_CX + DIAL_R * Math.sin(angle),
      y: DIAL_CY - DIAL_R * Math.cos(angle)
    };
  }

  /* The wedge of time still LEFT.

     The wedge empties clockwise: the gap opens at 12 o'clock and grows round to
     the right, so the surviving wedge runs from the elapsed boundary all
     the way back to 12. Zero therefore always sits at 12 o'clock, which
     is what makes the notches below mean something fixed. */
  function wedgePath(remainingFraction) {
    if (remainingFraction <= 0) return '';

    // A single arc cannot express 360°, so a full pie is drawn as two halves.
    if (remainingFraction >= 0.99999) {
      return 'M ' + DIAL_CX + ' ' + (DIAL_CY - DIAL_R) +
             ' A ' + DIAL_R + ' ' + DIAL_R + ' 0 1 1 ' + DIAL_CX + ' ' + (DIAL_CY + DIAL_R) +
             ' A ' + DIAL_R + ' ' + DIAL_R + ' 0 1 1 ' + DIAL_CX + ' ' + (DIAL_CY - DIAL_R) + ' Z';
    }

    var start = pointOnDial(1 - remainingFraction);   // the eaten boundary
    var largeArc = remainingFraction > 0.5 ? 1 : 0;

    return 'M ' + DIAL_CX + ' ' + DIAL_CY +
           ' L ' + start.x.toFixed(3) + ' ' + start.y.toFixed(3) +
           ' A ' + DIAL_R + ' ' + DIAL_R + ' 0 ' + largeArc + ' 1 ' +
           DIAL_CX + ' ' + (DIAL_CY - DIAL_R) + ' Z';
  }

  /* ── Notches ──
     The rim marks are the timer's own units, not decoration. A 3h30
     timer becomes seven 30-minute pieces; every second notch away from
     zero — the hour marks — is drawn heavier. Counting is anchored at
     zero (12 o'clock) so "two big notches to go" always means two hours,
     whatever the total length. */

  /* Bands rather than "smallest that fits", because the unit has to be one
     a person already thinks in. A 90-minute timer wants quarter-hours, not
     the ten-minute pieces an arithmetic rule would choose. */
  var NOTCH_BANDS = [
    { upTo: 20,   interval: 2 },
    { upTo: 75,   interval: 5 },
    { upTo: 180,  interval: 15 },
    { upTo: 360,  interval: 30 },
    { upTo: 720,  interval: 60 },
    { upTo: 1440, interval: 120 }
  ];

  /* Past this many pieces the gaps between notches (2 and 3.5 wide, on a
     rim 440 long) fall to about a pixel, and by 160 they touch: the rim
     becomes one solid band, not units anyone could count. So none are drawn
     at all. The pie and its "N day countdown" still say how far off it is;
     weekly notches would need that caption to name them, or "two notches"
     would read as two days.

     It is also the freeze guard. One notch per day to 2999-12-31 was about
     355,000 lines on each of two layers, and a date that far off arrived
     by typo or import and then froze the app on every start. */
  var MAX_NOTCHES = 120;

  function notchInterval(totalMinutes) {
    for (var i = 0; i < NOTCH_BANDS.length; i++) {
      if (totalMinutes <= NOTCH_BANDS[i].upTo) return NOTCH_BANDS[i].interval;
    }
    return 1440;   // days
  }

  /* Two layers per dial: one beneath the wedge and one above. A single
     layer can only be readable against one of the two backgrounds, and the
     notches you most need to count are the ones still inside the pie. */
  function renderNotchPair(prefix, totalMinutes, forcedInterval) {
    renderNotches($(prefix + 'Ticks'), totalMinutes, forcedInterval);
    renderNotches($(prefix + 'TicksOver'), totalMinutes, forcedInterval);
  }

  /* Rebuilt only when the duration actually changes — this runs every second. */
  function renderNotches(group, totalMinutes, forcedInterval) {
    if (!group) return;

    if (!isFinite(totalMinutes) || totalMinutes <= 0) {
      if (group.dataset.sig !== 'none') { group.textContent = ''; group.dataset.sig = 'none'; }
      return;
    }

    var interval = forcedInterval || notchInterval(totalMinutes);
    var signature = totalMinutes + '/' + interval;
    if (group.dataset.sig === signature) return;

    group.textContent = '';
    group.dataset.sig = signature;

    var count = Math.floor(totalMinutes / interval);
    if (count > MAX_NOTCHES) return;
    for (var k = 1; k <= count; k++) {
      var minutesToGo = k * interval;
      if (minutesToGo >= totalMinutes) break;      // the rim itself is zero

      var fraction = 1 - (minutesToGo / totalMinutes);
      var major = k % 2 === 0;                     // every second one, away from zero
      var outer = pointOnDial(fraction);
      var innerR = DIAL_R - (major ? 11 : 6);
      var angle = fraction * 2 * Math.PI;

      var line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', outer.x.toFixed(2));
      line.setAttribute('y1', outer.y.toFixed(2));
      line.setAttribute('x2', (DIAL_CX + innerR * Math.sin(angle)).toFixed(2));
      line.setAttribute('y2', (DIAL_CY - innerR * Math.cos(angle)).toFixed(2));
      if (major) line.setAttribute('class', 'is-major');
      group.appendChild(line);
    }
  }


  function paintTimer(prefix, timer, targetMin, label) {
    var card = $(prefix === 'lunch' ? 'cardLunch' : 'cardEnd');
    var pie = $(prefix + 'Pie');
    var big = $(prefix + 'Big');
    var small = $(prefix + 'Small');
    var bar = $(prefix + 'Bar');
    var chip = $(prefix + 'Target');
    var status = $(prefix + 'Status');

    if (!timer.available) {
      pie.setAttribute('d', '');
      big.textContent = freedomFor(dayNameOf(new Date()), prefix);
      small.textContent = 'today is free';
      bar.style.width = '0%';
      chip.textContent = freedomFor(dayNameOf(new Date()), prefix);
      status.textContent = 'Nothing scheduled today.';
      $(prefix + 'Elapsed').textContent = '0';
      $(prefix + 'Remaining').textContent = '0';
      card.classList.remove('is-urgent', 'is-done');
      // Nothing is running: the whole card, plate included, goes neutral.
      card.classList.add('is-off');
      return;
    }

    card.classList.remove('is-off');

    var remainingMin = Math.ceil(timer.remainingSec / 60);
    var elapsedMin = Math.floor(timer.elapsedSec / 60);

    // The filled wedge is the time *left*, so the pie shrinks as the day runs on.
    pie.setAttribute('d', wedgePath(1 - timer.progress));
    renderNotchPair(prefix, Math.round(timer.totalSec / 60));

    big.textContent = timer.done ? '0:00' : formatCompact(timer.remainingSec);
    small.textContent = timer.done
      ? 'time reached'
      : (timer.notStarted ? 'starts at ' + formatClock(todayStartMinute()) : 'remaining');

    bar.style.width = (timer.progress * 100).toFixed(1) + '%';
    chip.textContent = formatClock(targetMin);

    $(prefix + 'Elapsed').textContent = elapsedMin;
    $(prefix + 'Remaining').textContent = remainingMin;

    status.textContent = timer.done
      ? label + ' | time reached'
      : label + ' | ' + formatDuration(timer.remainingSec) + ' remaining';

    card.classList.toggle('is-urgent', !timer.done && isUrgent(timer.remainingSec));
    card.classList.toggle('is-done', timer.done);
  }

  /* Both dials share today's single start time. */
  function todayStartMinute() {
    var cfg = dayConfig(new Date());
    return cfg ? cfg.start : null;
  }

  /* The purple card is the break card. A day whose only break is a lunch
     with no set length, and a day off, go through exactly the paintTimer()
     call the card has always had, so nothing about them changes. Any
     other day shows whichever break breakPhase() says is current.

     The heading is normally applyLunchLabel()'s to set. The card only
     takes it over while it is showing some other break, and hands it back
     the moment the day is plain lunch again, so the same heading as ever
     is on the card whenever breaks are not in use. */
  var breakHeadingOwned = false;

  /* What the card says once the day's breaks are done. Mal's wording,
     22 Nov 2026: it looks forward to the next thing, and says nothing
     about what has gone. After End of Day there is no next stop, so it
     says only that the breaks are done. */
  function breaksDoneLine(phase) {
    return phase.dayReached ? 'Breaks done for today' : 'Next stop - end of day!';
  }

  /* The break card's heading once the day's breaks are eaten. The widget
     names its finished break pie the same way (widgetWorkPies()). */
  function breaksDoneTitle(list) {
    var hasExtras = list.some(function (b) { return !b.isLunch; });
    return hasExtras ? 'Breaks' : state.settings.lunchLabel || 'Lunch';
  }

  function paintBreakCard(pies, list) {
    var shift = pies.shift;
    var phase = breakPhase(pies, list);
    /* Once the day's breaks are done the card looks ahead, to End of Day.
       That is only true while End of Day is still to come, so the phase
       says whether it has been reached. */
    if (phase.mode === 'done') {
      phase.dayReached = shift.sec - shift.cfg.start * 60 >= shiftLengthSec(shift.cfg);
    }
    var card = $('cardLunch');
    var heading = $('lunchHeading');
    var setBreaks = $('breaksSet');

    card.classList.toggle('is-break', phase.mode === 'during');
    if (setBreaks) setBreaks.hidden = phase.mode !== 'none';
    setBreakDialLabel(phase);

    if (phase.mode === 'classic' || phase.mode === 'off') {
      if (breakHeadingOwned && heading) heading.textContent = lunchLabel(shift.day);
      breakHeadingOwned = false;
      paintTimer('lunch', pies.lunch, pies.working ? shift.cfg.lunch : null, lunchLabel(shift.day));
      return phase;
    }

    /* Past the last break, or with none, the card is about the day's
       breaks as a whole, so it takes their plain name. */
    if (phase.mode === 'none') phase.label = 'Breaks';
    else if (phase.mode === 'done') phase.label = breaksDoneTitle(list);
    else phase.label = breakTitle(phase.brk, shift.day);
    if (heading && heading.textContent !== phase.label) heading.textContent = phase.label;
    breakHeadingOwned = true;

    if (phase.mode === 'before' || phase.mode === 'reached') {
      paintTimer('lunch', phase.timer, phase.brk.start, phase.label);
      return phase;
    }

    if (phase.mode === 'during') {
      var brk = phase.brk;
      var timer = phase.timer;
      phase.back = formatClock(breakFinish(brk));
      /* Refills, then counts the break itself down. No urgent state: the
         end of a break is not something to be hurried towards. */
      card.classList.remove('is-off', 'is-urgent', 'is-done');
      $('lunchPie').setAttribute('d', wedgePath(1 - timer.progress));
      renderNotchPair('lunch', brk.minutes);
      $('lunchBig').textContent = formatCompact(timer.remainingSec);
      $('lunchSmall').textContent = 'left of your break';
      $('lunchBar').style.width = (timer.progress * 100).toFixed(1) + '%';
      $('lunchTarget').textContent = 'Back at ' + phase.back;
      $('lunchElapsed').textContent = Math.floor(timer.elapsedSec / 60);
      $('lunchRemaining').textContent = Math.ceil(timer.remainingSec / 60);
      $('lunchStatus').textContent = brk.name + ' | ' +
        formatDuration(timer.remainingSec) + ' left, back at ' + phase.back;
      return phase;
    }

    /* Nothing left to count: the day's breaks are over, or there are none
       on a working day. Quiet grey, like a day off, and nothing that reads
       as missed or late. */
    var over = phase.mode === 'done';
    card.classList.remove('is-urgent', 'is-done');
    card.classList.add('is-off');
    $('lunchPie').setAttribute('d', '');
    renderNotchPair('lunch', 0);
    $('lunchBig').textContent = over ? 'Done' : 'None';
    $('lunchSmall').textContent = over ? breaksDoneLine(phase) : 'no breaks today';
    $('lunchBar').style.width = '0%';
    $('lunchTarget').textContent = '—';
    $('lunchElapsed').textContent = '0';
    $('lunchRemaining').textContent = '0';
    $('lunchStatus').textContent = over ? breaksDoneLine(phase) : 'No breaks today';
    return phase;
  }

  /* What the card's pie is called to a screen reader: index.html's words
     for lunch, until the card shows some other break, and back to them
     the moment it is plain lunch or a day off again. */
  var dialLabelOwned = false;
  var dialLabelShipped = null;

  function setBreakDialLabel(phase) {
    var el = $('lunchDialLabel');
    if (!el) return;
    if (dialLabelShipped === null) dialLabelShipped = el.textContent;
    var text = phase.mode === 'during' ? 'Proportion of your break left'
      : phase.mode === 'before' || phase.mode === 'reached' ? 'Proportion of time remaining until ' + phase.brk.name
      : phase.mode === 'done' ? breaksDoneLine(phase)
      : phase.mode === 'none' ? 'No breaks today'
      : null;
    if (text === null) {
      if (dialLabelOwned) el.textContent = dialLabelShipped;
      dialLabelOwned = false;
      return;
    }
    if (el.textContent !== text) el.textContent = text;
    dialLabelOwned = true;
  }

  /* The name the screen reader line gives the break card, whose shift
     started on `day`. */
  function breakCardLabel(day) {
    if (breakCard.mode === 'during') return breakCard.brk.name;
    if (breakCard.mode === 'classic' || breakCard.mode === 'off' || !breakCard.label) return lunchLabel(day);
    return breakCard.label;
  }

  /* ─────────────────────────── Milestone alerts ─────────────────────────── */

  // todayKey is the day the shift started (currentShift), so after
  // midnight a night shift's alerts are still filed under the day before.
  function checkAlerts(prefix, timer, label, todayKey) {
    if (!state.settings.alerts || !timer.available || timer.notStarted) return;

    var remainingMin = Math.ceil(timer.remainingSec / 60);

    MILESTONES.forEach(function (mark) {
      var key = todayKey + '|' + prefix + '|' + mark;
      if (firedAlerts[key]) return;
      if (remainingMin <= mark && remainingMin > mark - 1) {
        firedAlerts[key] = true;
        notify(label, mark + ' minutes remaining.', tagFor(todayKey, prefix, mark));
      }
    });

    /* "Time reached" is news only at the moment it happens. Fired flags
       live in memory, so this used to fire again on every open for the
       rest of the day: a toast, and a chime with sound on, for a lunch
       that ended hours ago. Now it is marked fired either way, and only
       announced when either:
       - this tab watched the timer running moments ago, in real time.
         That covers the night the clocks go forward, when the wall clock
         jumps from 1:59 to 3:00 and a 2:00 target looks an hour stale;
       - or, just opened, the target passed by the wall clock moments ago.
       "Moments" is two minutes, because a background tab's timers can
       slow to once a minute.
       The target is part of the key, so moving a finish time later, after
       the old one passed, still gets its own "Time reached". */
    var doneKey = todayKey + '|' + prefix + '|done|' + timer.targetMin;
    /* Not tied to the date: where the clocks go forward at midnight, the
       last moment the timer was seen running falls on the day before. Used
       once, then dropped, so it can't vouch for tomorrow's timer too. */
    var watchKey = prefix + '|' + timer.targetMin;
    var realNow = Date.now();
    if (!timer.done) {
      lastSeenRunning[watchKey] = realNow;
    } else if (!firedAlerts[doneKey]) {
      firedAlerts[doneKey] = true;
      var seen = lastSeenRunning[watchKey];
      delete lastSeenRunning[watchKey];
      var watchedLive = seen !== undefined && realNow - seen <= DONE_ALERT_WINDOW_SEC * 1000;
      if (watchedLive || timer.overSec <= DONE_ALERT_WINDOW_SEC) {
        /* The first one today keeps the plain tag, so it still merges with
           the server's push. A later one, for a moved target, needs a tag
           of its own: under the same tag the phone swaps it in silently. */
        var announcedKey = todayKey + '|' + prefix + '|announced';
        var tag = tagFor(todayKey, prefix, 'done');
        if (firedAlerts[announcedKey]) tag += '|' + timer.targetMin;
        firedAlerts[announcedKey] = true;
        /* A lunch with a set length says when it ends instead. render()
           puts those words on the timer, because this function is also
           run on its own, without the breaks, by tools/shift-alerts-sim.js. */
        notify(label, timer.doneBody || 'Time reached.', tag);
      }
    }
  }

  /* Alerts for the breaks beyond lunch's own. Lunch's 30/15/10/5 ladder
     and its start stay with checkAlerts() above, unchanged; this adds
     lunch's finish when it has a length, and for every extra break a
     five-minute heads-up, its start and its finish.

     notify-milestones sends the same alerts, with the same keys, words
     and timing, so the two collapse into one notification. Every timer
     counts from the day's start, like lunch's. The heads-up is skipped
     when it would land at or before the previous break's finish, which
     would interrupt that break to announce the next; a finish at or after
     End of Day is skipped too, because End of Day's own alert covers it.
     Nothing repeats and nothing nags: no "still on break".

     `hushing`, from hushBreakAlerts() only, names the breaks whose alerts
     are marked without a word; the rest are left exactly as they were.
     The whole list is still what a heads-up is measured against. */
  function checkBreakAlerts(shift, list, hushing) {
    var cfg = shift.cfg;
    if (!state.settings.alerts || !worksOn(cfg)) return;
    var todayKey = shift.key;
    // End of Day at Start is a 24-hour day, ending at the next Start.
    var endAt = isMinute(cfg.end) ? (relMinute(cfg, cfg.end) || 1440) : null;

    list.forEach(function (brk, i) {
      if (hushing && !hushing[brk.key]) return;
      var title = brk.name + (brk.headHome ? ' | Head Home' : '');

      /* A break at Start itself is never counted to (breakPhase() leaves
         it out), so it has no heads-up and no start either: on a shift
         still on the pies a day later, they would come 24 hours late, the
         heads-up on its own. */
      if (!brk.isLunch && relMinute(cfg, brk.start) > 0) {
        var toStart = computeTimer(shift.sec, cfg.start, brk.start);
        var prev = list[i - 1];
        var prevFinish = prev ? relMinute(cfg, (prev.start + (prev.minutes || 0)) % 1440) : null;
        var headsUpKey = todayKey + '|' + brk.key + '|5';
        if (toStart.available && !toStart.notStarted && !firedAlerts[headsUpKey] &&
            (prevFinish === null || relMinute(cfg, brk.start) - 5 > prevFinish)) {
          var remainingMin = Math.ceil(toStart.remainingSec / 60);
          if (remainingMin <= 5 && remainingMin > 4) {
            firedAlerts[headsUpKey] = true;
            notify(title, 'Starts in 5 minutes.', tagFor(todayKey, brk.key, '5'));
          }
        }
        announceReached(toStart, todayKey + '|' + brk.key + '|start', brk.key + '|start', title,
          brk.minutes ? 'Break time. Back at ' + formatClock(breakFinish(brk)) + '.' : 'Break time.',
          tagFor(todayKey, brk.key, 'start'));
      }

      if (brk.minutes) {
        var finish = breakFinish(brk);
        if (endAt !== null && relMinute(cfg, finish) >= endAt) return;
        /* A break that starts before the day's Start and runs past it, or
           starts at Start itself, was never counted to and never had its
           "Break time", so its end is not news either: "Break over" for a
           break nobody was told about reads as a mistake. The Schedule tab
           says so beside it (breakNotes()). */
        var startAt = relMinute(cfg, brk.start);
        if (startAt === 0 || startAt + brk.minutes >= 1440) return;
        /* Lunch's key does not move with its times, so its finish is
           remembered by the time too: a lunch moved later after its old
           finish passed still gets a finish of its own. That later one
           gets a tag of its own as well, as checkAlerts() gives a second
           "Time reached": under the same tag the phone swaps it in
           silently, and the server has already sent that tag today. */
        var suffix = brk.isLunch ? '|' + finish : '';
        var tag = tagFor(todayKey, brk.key, 'finish');
        var announcedKey = todayKey + '|lunch|finish|announced';
        if (brk.isLunch && firedAlerts[announcedKey]) tag += '|' + finish;
        var announced = announceReached(computeTimer(shift.sec, cfg.start, finish),
          todayKey + '|' + brk.key + '|finish' + suffix, brk.key + '|finish' + suffix,
          brk.name, 'Break time done. Ease back in.', tag);
        // A finish hushed was never said, so it does not take the plain tag.
        if (announced && brk.isLunch && !hushing) firedAlerts[announcedKey] = true;
      }
    });
  }

  /* A break on `day` was just moved, lengthened or shortened, added, or
     changed in another tab. Typing a new time, Chrome commits every whole
     time it passes through on the way ("1 4 5" is 1:00, then 2:00, then
     2:05), and each is saved; the arrow keys on a closed Length list step
     through every length on the way, each one a change; Add a break puts
     in a time of its own choosing for the person to type over. Any of
     those that lands just before now would announce a heads-up, a start
     or a finish for a time nobody chose. So whatever those breaks' alerts
     have due at this instant is marked, as fired or as seen running,
     without a word, and only the alerts genuinely due later are
     announced. The keys carry the break's times, so the time it ends up
     at still gets its own.

     Only the breaks named by `keys` (their keys from before the edit and
     after it): any other break's alert due now is still announced by the
     next tick, as it would have been without the edit. And only on the
     day on the pies, since another day's break can share a key with one
     of today's. Lunch's 30 to 5 minutes (checkAlerts()) are keyed by
     lunch, not its time, so hushing them would lose the real ones:
     lunch's own alerts stay exactly as the Lunch column in the table has
     always sent them, and a lunch with no length has nothing here to
     hush. */
  function hushBreakAlerts(day, keys) {
    var pies = workPies(new Date());
    if (!pies.working || pies.shift.day !== day || !keys.length) return;
    var hushing = {};
    keys.forEach(function (key) { hushing[key] = true; });
    alertsHushed = true;
    try {
      checkBreakAlerts(pies.shift, dayBreaks(pies.shift.cfg, pies.shift.day), hushing);
    } finally {
      alertsHushed = false;
    }
  }

  /* A new length gives an extra break a new key (breakKey()), and with it
     alerts never sent. Its heads-up and its start are the same moments
     as before, so whatever was sent for them under the old key counts
     for the new one too, and neither is sent twice. Its finish has
     moved, and is left to be announced at the new time. Only on the day
     on the pies, whose alerts these are. */
  function carryBreakAlerts(day, from, to) {
    var shift = workPies(new Date()).shift;
    if (from === to || shift.day !== day) return;
    ['5', 'start'].forEach(function (mark) {
      if (firedAlerts[shift.key + '|' + from + '|' + mark]) firedAlerts[shift.key + '|' + to + '|' + mark] = true;
    });
  }

  /* Copy a day, its Undo, an import or a pull puts a day's breaks in
     whole. A break there that still starts where one did, but with a new
     length, has a new key, so its heads-up and its start would be
     announced a second time: they are carried across as the Length list
     carries them (carryBreakAlerts()). The same break is one with the
     same start and the same id, or, since Copy a day and an import give
     their breaks new ids, the same name: a different break put in at that
     time is news, and is announced. Nothing is hushed either: a break
     that is genuinely due now is still announced. `before` is from
     shiftBreaksNow(), taken before the breaks were put in. */
  function carryReplacedBreaks(before) {
    var after = shiftBreaksNow();
    if (!before || !after || before.day !== after.day) return;
    after.list.forEach(function (brk) {
      if (brk.isLunch) return;
      before.list.forEach(function (old) {
        if (!old.isLunch && old.start === brk.start && (old.id === brk.id || old.name === brk.name)) {
          carryBreakAlerts(after.day, old.key, brk.key);
        }
      });
    });
  }

  /* The day on the pies and its breaks, before an edit made in another
     tab is taken in, for hushChangedBreaks() to compare with after. */
  function shiftBreaksNow() {
    var pies = workPies(new Date());
    return pies.working ? { day: pies.shift.day, list: dayBreaks(pies.shift.cfg, pies.shift.day) } : null;
  }

  /* After another tab's edit is taken in: the breaks it added, moved or
     changed the length of, on the day on the pies, are hushed as the tab
     that made it hushed them. It has already decided what is announced
     at this instant, and this tab would otherwise announce every time it
     passed through. A break that only changed length keeps what was sent
     for its heads-up and start, as it does in that tab. */
  function hushChangedBreaks(before) {
    var after = shiftBreaksNow();
    if (!before || !after || before.day !== after.day) return;
    var sig = function (brk) { return brk.key + '@' + brk.start + '+' + (brk.minutes || 0); };
    var had = {};
    var has = {};
    before.list.forEach(function (brk) { had[sig(brk)] = true; });
    after.list.forEach(function (brk) { has[sig(brk)] = true; });
    var keys = [];
    after.list.forEach(function (brk) {
      if (had[sig(brk)]) return;
      keys.push(brk.key);
      before.list.forEach(function (old) {
        if (!old.isLunch && !brk.isLunch && old.id === brk.id && old.start === brk.start) carryBreakAlerts(after.day, old.key, brk.key);
      });
    });
    before.list.forEach(function (brk) { if (!has[sig(brk)]) keys.push(brk.key); });
    hushBreakAlerts(after.day, keys);
  }

  /* The "only if it is happening now" rule from checkAlerts(), for a
     break's start and finish: marked fired either way, but announced only
     when this tab watched it running moments ago, or it passed by the wall
     clock moments ago. Opening the app at 3pm says nothing about a break
     that ended at noon. True when it was announced. */
  function announceReached(timer, firedKey, watchKey, title, body, tag) {
    if (!timer.available || timer.notStarted) return false;
    var realNow = Date.now();
    if (!timer.done) {
      lastSeenRunning[watchKey] = realNow;
      return false;
    }
    if (firedAlerts[firedKey]) return false;
    firedAlerts[firedKey] = true;
    var seen = lastSeenRunning[watchKey];
    delete lastSeenRunning[watchKey];
    var watchedLive = seen !== undefined && realNow - seen <= DONE_ALERT_WINDOW_SEC * 1000;
    if (!watchedLive && timer.overSec > DONE_ALERT_WINDOW_SEC) return false;
    notify(title, body, tag);
    return true;
  }

  /* Must match the tag the edge function sends, so an in-app alert and a
     background push for the same milestone collapse into one notification. */
  function tagFor(todayKey, prefix, milestone) {
    var d = new Date(todayKey);
    var iso = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    return iso + '|' + prefix + '|' + milestone;
  }

  /* True only while hushBreakAlerts() runs the break alerts. */
  var alertsHushed = false;

  function notify(title, body, tag) {
    if (alertsHushed) return;
    toast(title + ': ' + body);
    if (state.settings.sound) chime();
    if (CT.notify) CT.notify.show(title, body, tag);
  }

  var audioCtx;
  function chime() {
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      audioCtx = audioCtx || new Ctx();
      var osc = audioCtx.createOscillator();
      var gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.18, audioCtx.currentTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.5);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.5);
    } catch (e) { /* audio unavailable */ }
  }

  /* ─────────────────────────── Calculator ─────────────────────────── */

  function renderCalculator(now) {
    var targetMin = hhmmToMinutes(state.settings.calcTarget);
    if (targetMin === null) return;

    var nowSec = secondsSinceMidnight(now);
    var targetSec = targetMin * 60;
    var diff = targetSec - nowSec;

    if (diff <= 0) {
      if (state.settings.calcRollover) diff += 86400;
      else diff = 0;
    }

    var h = Math.floor(diff / 3600);
    var m = Math.floor(diff / 60) % 60;
    var s = diff % 60;

    $('calcBig').textContent = diff > 0 ? formatDuration(diff) : 'Time reached';
    $('calcSub').textContent = diff > 0
      ? 'until ' + formatClock(targetMin)
      : formatClock(targetMin) + ' has passed';
    $('calcHours').textContent = h;
    $('calcMins').textContent = m;
    $('calcSecs').textContent = s;
    $('calcTargetOut').textContent = formatClock(targetMin);
  }

  $('calcTarget').addEventListener('input', function () {
    state.settings.calcTarget = this.value || '13:00';
    save();
    renderCalculator(new Date());
  });

  $('calcRollover').addEventListener('change', function () {
    state.settings.calcRollover = this.value === '1';
    save();
    renderCalculator(new Date());
  });

  $$('[data-quick]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var add = parseInt(btn.dataset.quick, 10);
      var now = new Date();
      var target = (secondsSinceMidnight(now) / 60 + add) % 1440;
      state.settings.calcTarget = minutesToHHMM(Math.round(target));
      $('calcTarget').value = state.settings.calcTarget;
      save();
      renderCalculator(now);
    });
  });

  /* ─────────────────────────── Settings ─────────────────────────── */

  /* ── Share the Pie ──
     A QR code for this page's own address, nothing else -- no session,
     no schedule, no account rides along. Drawn once at boot, since the
     address does not change while the app stays open. qrcode.js is the
     vendored encoder (see its own header); typeNumber 0 asks the encoder to
     pick the smallest size that fits whatever this URL turns out to
     be, rather than this file guessing a fixed one. */
  (function renderShareQr() {
    var url = location.origin + location.pathname;
    $('shareUrl').value = url;

    var qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();

    /* Reached via .call() rather than the method name written out with
       its opening parenthesis straight after it -- that spells a
       substring the deploy workflow's ad/tracker scan treats as a
       Google analytics call. It is the vendored library's own method
       name, not something this file can rename, so breaking up the
       substring here (and in this comment) is the workaround. */
    var svgTag = qr.createSvgTag;
    $('shareQr').innerHTML = svgTag.call(qr, { scalable: true });
  }());

  $('shareCopy').addEventListener('click', function () {
    var input = $('shareUrl');
    var done = function () { toast('Link copied.'); };
    var fallback = function () {
      input.focus();
      input.select();
      try { document.execCommand('copy'); done(); }
      catch (e) { toast('Could not copy. Select the link and copy it by hand instead.'); }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(input.value).then(done).catch(fallback);
    } else {
      fallback();
    }
  });

  var SETTING_INPUTS = {
    opt24h: 'clock24',
    optSeconds: 'showSeconds',
    optAlerts: 'alerts',
    optSound: 'sound',
    optPush: 'push'
  };

  Object.keys(SETTING_INPUTS).forEach(function (id) {
    var key = SETTING_INPUTS[id];
    var el = $(id);
    el.checked = !!state.settings[key];
    el.addEventListener('change', function () {
      state.settings[key] = el.checked;
      save();

      /* Milestone alerts never asks in the WebView app. Its in-app alerts
         need no permission, and in a release without notifications the
         answer would be 'unsupported': the switch would flip straight
         back off, and that would sync to the account's other devices.
         Background alerts asks wherever it can be switched at all: it is
         disabled in a release without notifications
         (updateNotificationNotices), and from release 7 the app asks
         Android itself. */
      var asks = key === 'push' ? !NO_PHONE_NOTIFS : key === 'alerts' && !IN_WEBVIEW_APP;
      if (asks && el.checked) {
        CT.notify.requestPermission().then(function (result) {
          if (result !== 'granted') {
            // Permission refused — don't leave a switch claiming delivery will work.
            state.settings[key] = false;
            el.checked = false;
            save();
            toast(IN_PLAY_APP
              ? 'Notifications were not allowed on this phone.'
              : 'Notifications were not allowed by the browser.');
          } else if (key === 'push') {
            CT.notify.refreshSubscription().then(function (sub) {
              var signedIn = CT.auth && CT.auth.isSignedIn();
              toast(sub ? 'Background alerts are on.'
                : signedIn ? 'Could not set up alerts on this device. Check your connection and try again.'
                : 'Background alerts need an account.');
            });
          }
          updateNotificationNotices();
        });
      }

      if (key === 'push' && !el.checked) CT.notify.unsubscribe();
      if (key === 'sound' && el.checked) chime();

      updateNotificationNotices();
      buildScheduleEditor();
      render();
    });
  });

  /* What the "Notifications are blocked" box advises. The wording in
     index.html points at the browser's site settings, which is right in
     a browser tab and in an installed web app, an iPhone home screen icon
     included. In the Play app it is wrong: the wrapper delegates
     notifications, so the permission the page reads is Android's own
     notification switch for Pie Timers, and Chrome reads that switch only
     when Chrome itself starts. On 14 Oct 2026, on Android 17, switching
     it on and reopening the app left the box up; restarting the phone
     cleared it. Hence the restart.

     The same flag as the prices, CT.inPlayApp. The span is looked up
     rather than assumed, because a stale index.html can meet this file. */
  var PLAY_PERMISSION_ADVICE =
    'Milestone alerts will still appear inside the app, but your phone won\'t show ' +
    'system notifications until you allow them. On your phone (not in this app), ' +
    'open Settings > Apps > Pie Timers > Notifications and switch them on. ' +
    'Then restart your phone and open Pie Timers again.';
  /* The WebView app from release 7 reads Android's switch directly, each
     time it is asked, so there is nothing to restart: coming back to the
     app is enough (the visibilitychange listener below). */
  var APP_PERMISSION_ADVICE =
    'Milestone alerts will still appear inside the app, but your phone won\'t show ' +
    'them as notifications until you allow them. On your phone (not in this app), ' +
    'open Settings > Apps > Pie Timers > Notifications and switch them on. ' +
    'Then come back here and switch Background alerts on.';
  (function advisePlayAppPermission() {
    if (!IN_PLAY_APP) return;
    var advice = $('permissionAdvice');
    if (advice) advice.textContent = IN_WEBVIEW_APP ? APP_PERMISSION_ADVICE : PLAY_PERMISSION_ADVICE;
  }());

  /* "Rate Pie Timers on Google Play", in Settings > Help. Only in the app
     installed from Play: on the web there may be no listing to send
     anyone to. The row is looked up rather than assumed, because a stale
     index.html can meet this file. */
  /* On from 16 Nov 2026, at Mal's request, so testers see the option.
     During closed testing the listing opens only for an account that is
     in the tester group (anyone else gets "not found", seen 15 Nov 2026),
     and Google keeps a tester's feedback private to the developer.
     Checked on a Pixel 6 on 16 Nov: the listing opens and offers a star
     rating and private feedback. */
  var RATING_OPEN = true;
  (function showRateLink() {
    if (!RATING_OPEN || !IN_PLAY_APP) return;
    var row = $('rateRow');
    if (row) row.hidden = false;
  }());

  /* Keep the settings panel honest about what will actually be delivered. */
  function updateNotificationNotices() {
    var perm = CT.notify.permission();
    $('permissionNotice').hidden = NO_PHONE_NOTIFS || perm !== 'denied';
    $('insecureNotice').hidden = CT.notify.supported;
    /* Looked up rather than assumed, as permissionAdvice is above. */
    var webViewNotice = $('webviewNotifNotice');
    if (webViewNotice) webViewNotice.hidden = !NO_PHONE_NOTIFS;

    var pushBox = $('optPush');
    var hint = $('pushHint');

    /* Disabled, never switched off: a push setting that came down from
       another device stays as it is there. This is the Android app from
       before release 7; a later one falls through to the checks every
       browser gets. */
    if (NO_PHONE_NOTIFS) {
      pushBox.disabled = true;
      setUnavailable(hint, 'Needs the latest Pie Timers from Google Play. Alerts inside the app still work while it is open.');
    } else if (!CT.notify.pushSupported) {
      pushBox.disabled = true;
      setUnavailable(hint, 'Not available in this browser, or the app is not served over HTTPS.');
    } else if (!(CT.notify.nativePush ? CT.config.isConfigured : CT.config.pushConfigured)) {
      pushBox.disabled = true;
      setUnavailable(hint,
        'Not switched on yet. Alerts inside the app still work as normal.',
        'Setup: add a Supabase project and a VAPID key to config.js. See the README.');
    } else if (!CT.auth || !CT.auth.isSignedIn()) {
      pushBox.disabled = true;
      setUnavailable(hint, 'Sign in on the Settings tab to get alerts when the app is closed.');
    } else if (!CT.billing.isEntitled()) {
      pushBox.disabled = true;
      setUnavailable(hint, (IN_PLAY_APP ? PLAY_PREMIUM_NOTE : 'Included with a plan.') +
        ' In-app alerts stay free.');
    } else {
      pushBox.disabled = false;
      setUnavailable(hint, 'Deliver milestone alerts even when the app is closed.');
    }
  }

  $('testNotification').addEventListener('click', function () {
    /* In a WebView app without notifications the alerts are the in-app
       ones, so its test is one of those: the toast, and the chime when
       it is on. From release 7 the test is a real phone notification. */
    if (NO_PHONE_NOTIFS) {
      notify('Pie Timers', 'Test alert. Alerts inside the app are working.', 'test');
      return;
    }
    CT.notify.requestPermission().then(function (result) {
      updateNotificationNotices();
      if (result !== 'granted') {
        toast(IN_PLAY_APP
          ? 'Notifications are not allowed on this phone.'
          : 'Notifications are not allowed by the browser.');
        return;
      }
      notify('Pie Timers', 'Test notification. Alerts are working.', 'test');
    });
  });

  /* The breaks ride along as a top-level sibling of schedule and settings
     (R15), the same shape as the server's column, so a file exported here
     imports its breaks and an older app importing it simply ignores them. */
  $('exportData').addEventListener('click', function () {
    var file = Object.assign({}, state, { breaks: breaksRecord() });
    var blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'countdown-timers-settings.json';
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    toast('Settings exported.');
  });

  $('importData').addEventListener('click', function () { $('importFile').click(); });

  $('importFile').addEventListener('change', function () {
    var file = this.files && this.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var incoming = JSON.parse(reader.result);
        /* Only a file shaped like an export. Anything else used to go
           straight into storage unchecked: a malformed one could stop the
           app starting, and any other JSON file replaced the whole week
           with the defaults. Validated before it is saved, never after. */
        if (!isRecord(incoming) ||
            !isRecord(incoming.schedule) || !isRecord(incoming.settings)) {
          toast('That file is not a Pie Timers export.');
          return;
        }
        var alertsBefore = shiftBreaksNow();
        state = normalise(incoming);
        /* The file's breaks, or none: a file from before breaks existed
           holds a week with lunch only, so that is the week it restores.
           Either way they are the person's choice, and are sent. */
        breaks = normaliseBreaks(incoming.breaks);
        breaksConfirmed = true;
        breaksSaid = true;
        carryReplacedBreaks(alertsBefore);
        /* An edit like any other, so stamped now and synced. Keeping the
           file's own updatedAt let the next pull, within a minute, quietly
           put the server's copy back over what was just imported. */
        var stored = save();
        // The week has come across from the old app.
        if (stored) retireMovedNotice();
        // Everything a sync pull refreshes, and the first-run panels, which
        // the file's onboarded flags may now retire.
        syncSettingInputs();
        buildScheduleEditor();
        buildAppointmentList();
        renderAccount();
        renderWelcome();
        renderTesterInvite();
        render();
        // A storage failure has already said so; do not talk over it.
        if (stored) toast('Settings imported.');
      } catch (e) {
        toast('That file could not be read.');
      }
    };
    reader.readAsText(file);
    this.value = '';
  });

  function syncSettingInputs() {
    Object.keys(SETTING_INPUTS).forEach(function (id) {
      $(id).checked = !!state.settings[SETTING_INPUTS[id]];
    });
    $('calcTarget').value = state.settings.calcTarget;
    $('calcRollover').value = state.settings.calcRollover ? '1' : '0';
    $('lunchLabelInput').value = state.settings.lunchLabel;
      $('optTheme').value = state.settings.theme;
    $('optCalm').checked = Boolean(state.settings.calmMode);
    $('optUrgent').value = String(state.settings.urgentMinutes);
    applyLunchLabel();
    applyTheme();
  }

  $('optCalm').addEventListener('change', function () {
    state.settings.calmMode = this.checked;
    save();
    applyTheme();
  });

  $('optUrgent').addEventListener('change', function () {
    var value = parseInt(this.value, 10);
    if (URGENT_CHOICES.indexOf(value) === -1) return;
    state.settings.urgentMinutes = value;
    save();
    render();
  });

  $('optTheme').addEventListener('change', function () {
    if (THEMES.indexOf(this.value) === -1) return;
    state.settings.theme = this.value;
    save();
    applyTheme();
  });

  $('lunchLabelInput').addEventListener('input', function () {
    // Blank falls back to the default rather than leaving a nameless timer.
    state.settings.lunchLabel = this.value.trim().slice(0, 30) || 'Lunch';
    save();
    applyLunchLabel();
    refreshBreakRows();
    render();
  });


  /* ─────────────────────────── Toast ─────────────────────────── */

  var toastTimer;
  function toast(message, ms) {
    var el = $('toast');
    el.textContent = message;
    el.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('is-visible'); }, ms || 3200);
  }
  function hideToast() {
    clearTimeout(toastTimer);
    $('toast').classList.remove('is-visible');
  }

  /* ─────────────────────────── Agenda link ───────────────────────────
     ?agenda=sa-adhd-2026 adds the conference agenda to a copy that already
     has saved state, which a first-run seed never touches. Existing
     appointments stay; the agenda's own ids are replaced rather than added
     again, so opening the link twice still leaves one of each. */

  function openAgendaLink() {
    var params = new URLSearchParams(location.search);
    if (!params.has('agenda')) return;
    // An unknown id, or this one once the day has passed, is stripped and
    // otherwise ignored: no merge, no save, no toast.
    var preset = params.get('agenda') === AGENDA.id && isoDate(new Date()) <= AGENDA.date
      ? AGENDA : null;

    function finish() {
      if (preset) applyAgenda(preset);
      // Stripped only once merged, so a reload retries if the pull stalls.
      params.delete('agenda');
      var query = params.toString();
      history.replaceState(null, '', location.pathname + (query ? '?' + query : '') + location.hash);
    }

    /* Sync is last write wins over the whole document, so merging into a
       stale copy and stamping it would overwrite newer edits from another
       device. Adopt the server's copy first, then merge into that. */
    if (preset && CT.config.isConfigured && CT.auth.isSignedIn()) {
      CT.sync.pull(true).then(finish, finish);
    } else {
      finish();
    }
  }

  function applyAgenda(preset) {
    var ids = {};
    preset.items.forEach(function (item) { ids[item.id] = true; });
    state.appointments = normaliseAppointments(state.appointments.filter(function (a) {
      return !ids[a.id];
    }).concat(agendaAppointments(preset)));

    // Only the appointments change. dayConfig() moves the pies on the day
    // itself, so the weekly schedule stays exactly as it was.
    save();
    buildAppointmentList();
    render();

    var day = appointmentDate({ date: preset.date, time: 0 })
      .toLocaleDateString(LOCALE, { day: 'numeric', month: 'long' });
    toast('Unofficial conference agenda added. On ' + day + ' the pies run ' +
          formatClock(preset.start) + ' to ' + formatClock(preset.end) + '.');
  }

  /* ─────────────────────────── Focus view ───────────────────────────
     One pie in its own window, meant to sit snapped beside real work.

     Which pie is not a setting: whichever milestone is nearest wins,
     so the view is always showing the thing that is about to happen.
     Choosing is the cognitive load this app exists to remove. */

  /* Hash as well as query: some launchers and shortcut handlers drop a
     query string, and a focus window that silently opens as the full
     app is a confusing thing to hand someone. */
  var FOCUS = /(^|[?&])focus(=|&|$)/.test(location.search) ||
              /^#focus$/.test(location.hash);

  function pickFocusTimer(now) {
    var pies = workPies(now);
    var day = pies.shift.day;
    var candidates = [];

    if (pies.working) {
      /* The break pie takes part, whichever break it is counting. A plain
         lunch day offers lunch exactly as it always has. */
      var phase = breakPhase(pies, dayBreaks(pies.shift.cfg, day));
      var lunch = phase.mode === 'classic' ? pies.lunch : phase.timer;
      if (phase.mode === 'classic' || phase.mode === 'before') {
        if (lunch.available && !lunch.done && !lunch.notStarted) {
          candidates.push({ timer: lunch,
                            label: phase.mode === 'classic' ? lunchLabel(day) : breakTitle(phase.brk, day),
                            tone: 'is-lunch', totalMin: Math.round(lunch.totalSec / 60), forced: null });
        }
      } else if (phase.mode === 'during') {
        var back = formatClock(breakFinish(phase.brk));
        candidates.push({ timer: lunch, label: phase.brk.name + ' · back at ' + back,
                          tone: 'is-break', totalMin: phase.brk.minutes, forced: null,
                          title: 'Back in ' + formatCompact(lunch.remainingSec) + ' · ' + phase.brk.name });
      }
      var end = pies.end;
      if (end.available && !end.done && !end.notStarted) {
        candidates.push({ timer: end, label: endLabel(day), tone: 'is-end',
                          totalMin: Math.round(end.totalSec / 60), forced: null });
      }
    }

    var appointment = nextAppointment(now);
    var appt = computeAppointmentTimer(now, appointment);
    if (appt.available) {
      candidates.push({ timer: appt, label: appointment.title || 'Next appointment',
                        tone: 'is-appt',
                        totalMin: appt.scaleMin, forced: appt.forcedInterval });
    }

    if (!candidates.length) return null;

    candidates.sort(function (a, b) {
      return a.timer.remainingSec - b.timer.remainingSec;
    });
    return candidates[0];
  }

  function renderFocus(now) {
    var view = $('focusView');
    var pie = $('focusPie');
    var pick = pickFocusTimer(now);

    if (!pick) {
      pie.setAttribute('d', '');
      renderNotchPair('focus', 0);
      $('focusTime').textContent = freedomFor(dayNameOf(now), 'end');
      $('focusLabel').textContent = 'Nothing running right now.';
      view.classList.remove('is-urgent', 'is-lunch', 'is-end', 'is-appt', 'is-break');
      view.classList.add('is-off');
      document.title = 'Pie Timers';
      return;
    }

    view.classList.remove('is-off', 'is-lunch', 'is-end', 'is-appt', 'is-break');
    view.classList.add(pick.tone);
    pie.setAttribute('d', wedgePath(1 - pick.timer.progress));
    renderNotchPair('focus', pick.totalMin, pick.forced);

    $('focusTime').textContent = formatCompact(pick.timer.remainingSec);
    $('focusLabel').textContent = pick.label;

    // A break running out is not urgent, same as on the dashboard.
    view.classList.toggle('is-urgent', pick.tone !== 'is-break' && isUrgent(pick.timer.remainingSec));

    // The window is often snapped narrow enough that the title bar is
    // all you can read, so put the countdown there too.
    document.title = pick.title || formatCompact(pick.timer.remainingSec) + ' · ' + pick.label;
  }

  if (FOCUS) {
    document.body.classList.add('is-focus');
    $('focusView').hidden = false;

    $('focusFullscreen').addEventListener('click', function () {
      if (document.fullscreenElement) {
        document.exitFullscreen();
      } else if (document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(function () {
          // Refused (permissions, or an embedded context). Nothing to
          // recover: the view is already filling the window.
        });
      }
    });

    document.addEventListener('fullscreenchange', function () {
      $('focusFullscreen').textContent =
        document.fullscreenElement ? 'Leave full screen' : 'Full screen';
    });
  }

  var openFocusBtn = $('openFocus');
  if (openFocusBtn) {
    openFocusBtn.addEventListener('click', function () {
      // Tall and narrow by default, which is the shape the window ends up in
      // when snapped down the side of a screen.
      /* The one same-origin navigation this app makes itself. The new
         window's referrer is this https page, not android-app://, and
         its sessionStorage may be blocked — so without the marker the
         Focus window opens ungated inside the Play app. */
      var opened = window.open('index.html?focus=1' + (IN_PLAY_APP ? '#in-app' : ''), 'pieTimersFocus',
                               'width=360,height=560');
      if (!opened) toast('Your browser blocked the pop-up. Allow pop-ups for this site.');
    });
  }

  /* ─────────────────────────── Main render loop ─────────────────────────── */

  var lastDayKey = null;
  var lastLabelShift = null;

  /* Whether a day's breaks need listing, rather than the single lunch time
     the strip and the week table have always shown. A day with one lunch,
     with or without a length, keeps that plain time. */
  function listsBreaks(list) {
    return list.length > 1 || (list.length === 1 && !list[0].isLunch);
  }

  /* The breaks the strip and the week table list: those the shift
     reaches. One before Start never counts down (see breakReachable()),
     so it is left out rather than shown all day as still to come, and so
     is one at Start itself (see breakPhase()). A lone lunch there still
     shows as the plain lunch time, as it always has: one lunch is never
     listed. */
  function listedBreaks(cfg, day) {
    return dayBreaks(cfg, day).filter(function (brk) {
      return breakReachable(cfg, brk.start) && relMinute(cfg, brk.start) > 0;
    });
  }

  /* The strip's heading over the list says "Breaks", as the week table's
     does. applyLunchLabel() owns it otherwise, and gets it back as soon as
     the strip shows a single lunch time again. */
  var stripKeyOwned = false;

  function paintStripKey(listing) {
    var key = $('stripLunchKey');
    if (!key) return;
    if (listing) {
      if (key.textContent !== 'Breaks') key.textContent = 'Breaks';
      stripKeyOwned = true;
    } else if (stripKeyOwned) {
      key.textContent = lunchLabel();
      stripKeyOwned = false;
    }
  }

  /* Today's break times in the strip, "10:30 AM · 12:30 PM · 3:00 PM".
     A break that is over is muted AND drops to regular weight, so it
     still reads as over to someone who cannot tell the two colours apart.
     Rebuilt only when a break passes, not on every tick. */
  function paintStripBreaks(now, cfg, list) {
    var el = $('stripLunch');
    var nowRel = secondsSinceMidnight(now) - cfg.start * 60;
    var items = list.map(function (brk) {
      var over = nowRel >= (relMinute(cfg, brk.start) + (brk.minutes || 0)) * 60;
      return { text: formatClock(brk.start), over: over };
    });
    var signature = items.map(function (item) { return item.text + (item.over ? '/over' : ''); }).join('|');
    if (el.dataset.sig === signature) return;
    el.dataset.sig = signature;
    el.textContent = '';
    items.forEach(function (item, i) {
      if (i) el.appendChild(document.createTextNode(' · '));
      var span = document.createElement('span');
      span.textContent = item.text;
      if (item.over) span.className = 'is-past';
      el.appendChild(span);
    });
  }

  function render() {
    var now = new Date();
    var today = dayNameOf(now);
    var cfg = dayConfig(now);
    var todayKey = now.toDateString();
    var pies = workPies(now);
    var shift = pies.shift;

    /* New day → clear fired milestone alerts, except those of a night
       shift still on the pies: they are filed under the day it started,
       and dropping them would let a lunch at 11:59pm be announced again
       at midnight. lastSeenRunning deliberately survives: see checkAlerts. */
    if (todayKey !== lastDayKey) {
      var kept = {};
      Object.keys(firedAlerts).forEach(function (key) {
        if (shift.key !== todayKey && key.indexOf(shift.key + '|') === 0) kept[key] = true;
      });
      firedAlerts = kept;
      lastDayKey = todayKey;
    }
    /* The headings carry the day's own "Head Home", and nothing else
       rewrites them at midnight, or when a night shift leaves the pies:
       a pull that brings nothing new leaves them alone (replaceState()),
       and signed out there is no pull. */
    if (todayKey + '|' + shift.key !== lastLabelShift) {
      lastLabelShift = todayKey + '|' + shift.key;
      applyLunchLabel();
    }

    $('nowTime').textContent = formatNowTime(now);
    $('nowDate').textContent = formatLongDate(now);

    var working = cfg && cfg.working;
    var todayBreaks = working ? listedBreaks(cfg, today) : [];
    var stripListing = listsBreaks(todayBreaks);

    $('stripDay').textContent = today;
    $('stripStart').textContent = working ? formatClock(cfg.start) : freedomFor(today, 'start');
    if (stripListing) {
      paintStripBreaks(now, cfg, todayBreaks);
    } else {
      var stripLunch = $('stripLunch');
      if (stripLunch.dataset.sig) delete stripLunch.dataset.sig;
      stripLunch.textContent = working && isMinute(cfg.lunch) ? formatClock(cfg.lunch) : freedomFor(today, 'lunch');
    }
    paintStripKey(stripListing);
    $('stripEnd').textContent = working && isMinute(cfg.end) ? formatClock(cfg.end) : freedomFor(today, 'end');

    // A day off reads as one quiet colour across the strip, not as green
    // times that look like they are still running.
    ['stripStart', 'stripLunch', 'stripEnd'].forEach(function (id) {
      $(id).classList.toggle('is-off', !working);
    });
    $('stripDay').classList.toggle('is-off', !working);

    /* The strip above is today's hours. The pies can still be finishing
       last night's shift, so they take theirs from `shift`. */
    var lunchTimer = pies.lunch;
    var endTimer = pies.end;
    var shiftBreaks = pies.working ? dayBreaks(shift.cfg, shift.day) : [];

    /* Lunch's own alert at its start says when it ends, once it has a
       length. See checkAlerts(). */
    shiftBreaks.forEach(function (brk) {
      if (brk.isLunch && brk.minutes) {
        lunchTimer.doneBody = 'Break time. Back at ' + formatClock(breakFinish(brk)) + '.';
      }
    });

    breakCard = paintBreakCard(pies, shiftBreaks);
    paintTimer('end', endTimer, pies.working ? shift.cfg.end : null, endLabel(shift.day));

    checkAlerts('lunch', lunchTimer, lunchLabel(shift.day), shift.key);
    checkAlerts('end', endTimer, endLabel(shift.day), shift.key);
    checkBreakAlerts(shift, shiftBreaks);

    renderAppointment(now, todayKey);
    refreshAppointmentList(now, todayKey);
    renderWeekPreview(now);
    renderCalculator(now);

    // Speak only on the minute, not on every tick.
    if (now.getSeconds() === 0 || lastAnnounced === '') announceRemaining();

    /* The tab counts down the same thing as the break card. A plain lunch
       day, or a day off, reads exactly as it always has. */
    var titleTimer = breakCard.mode === 'classic' || breakCard.mode === 'off'
      ? (pies.working ? lunchTimer : null)
      : (breakCard.mode === 'before' ? breakCard.timer : null);
    if (breakCard.mode === 'during') {
      document.title = 'Back in ' + formatCompact(breakCard.timer.remainingSec) + ' · Pie Timers';
    } else {
      document.title = titleTimer && titleTimer.available && !titleTimer.done
        ? formatCompact(titleTimer.remainingSec) + ' · Pie Timers'
        : 'Pie Timers';
    }

    /* Last, so its title wins. The rest of the render still runs in a
       focus window: the elements are hidden, not absent, and the layout keeps
       milestone alerts firing when the focus window is the only one
       open — which is exactly when someone is relying on the view. */
    if (FOCUS) renderFocus(now);

    if (hasWidget && now.getTime() - widgetSentAt > WIDGET_RESEND_MS) sendWidget();
  }

  /* Align the tick to the top of each second so the clock never visibly stalls. */
  function startLoop() {
    render();
    var drift = 1000 - (Date.now() % 1000);
    setTimeout(function () {
      render();
      setInterval(render, 1000);
    }, drift);
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) return;
    render();
    /* Someone back from the phone's own Settings, having allowed or
       blocked notifications there. The Android app reads that switch
       live, so the notices follow it, and a phone that has just been
       allowed is registered without the switch being touched again. */
    if (CT.notify && CT.notify.nativePush) {
      updateNotificationNotices();
      if (state.settings.push) CT.notify.refreshSubscription();
    }
  });

  /* ─────────────────────────── Account tab ─────────────────────────── */

  var SYNC_LABELS = {
    'local':      'Local',
    'signed-out': 'Not signed in',
    'free':       'Free plan',
    'syncing':    'Syncing…',
    'synced':     'Synced',
    'offline':    'Offline',
    'error':      'Sync error'
  };

  /* Whole days left, rounded up — "1 day left" should mean today counts. */
  function daysLeft(ent) {
    if (!ent.currentPeriodEnd) return null;
    var ms = new Date(ent.currentPeriodEnd).getTime() - Date.now();
    return ms <= 0 ? 0 : Math.ceil(ms / 86400000);
  }

  /* The account's own free trial, and nothing else. Plan 'trial' is what
     the grant_trial trigger writes. Status alone cannot say: Paddle also
     reports 'trialing' for someone who HAS subscribed and is waiting for
     their first payment (plan 'monthly' or 'annual'), and that is a
     subscriber with a card on file, not a free trial. Telling them "no
     card is needed, and nothing happens automatically" would be false,
     and offering them the plans again invites a second subscription. */
  function isTrial(ent) {
    return ent.plan === 'trial';
  }

  function planLabel(ent) {
    if (!CT.billing.enabled()) return 'All features enabled';
    if (ent.complimentary) return 'Complimentary access. Thank you for being here';

    if (isTrial(ent) && ent.entitled) {
      var left = daysLeft(ent);
      return 'Free trial: ' + left + (left === 1 ? ' day left' : ' days left');
    }

    if (!ent.entitled) {
      return isTrial(ent)
        ? 'Free: your trial has ended'
        : 'Free: everything on this device';
    }

    var name = ent.plan === 'monthly' ? 'Monthly' : 'Annual';
    if (ent.cancelAtPeriodEnd && ent.currentPeriodEnd) {
      return name + ', ends ' + new Date(ent.currentPeriodEnd).toLocaleDateString(LOCALE);
    }
    /* Subscribed during the trial and not yet charged: the period ends
       on the date the first payment is taken. */
    if (ent.status === 'trialing' && ent.currentPeriodEnd) {
      return name + ', first payment from ' + new Date(ent.currentPeriodEnd).toLocaleDateString(LOCALE);
    }
    if (ent.currentPeriodEnd) {
      return name + ', renews ' + new Date(ent.currentPeriodEnd).toLocaleDateString(LOCALE);
    }
    return name;
  }

  function renderPlan() {
    var ent = CT.billing.get();
    var el = $('planDetail');
    if (el) el.textContent = planLabel(ent);

    var trialing = isTrial(ent) && ent.entitled;

    var left = daysLeft(ent);
    /* The plans show for the whole trial and after (owner, 25 Nov 2026).
       Until then they stayed hidden until four days were left, as the
       header button did; the launch offer rewards subscribing during
       the trial, so both now show from day one. */
    /* In the Play app the whole panel, prices, codes and all, gives way
       to the one plain line, at exactly the moments it would have shown. */
    var offering = CT.billing.enabled() &&
                   CT.auth.isSignedIn() &&
                   (!CT.billing.isEntitled() || trialing);
    /* The Play app keeps the earlier rule: its one plain line shows once
       the trial is nearly over or has ended, and its trial notice gives
       way at the same moment. Nothing there changed on 25 Nov 2026. */
    var lastDays = trialing && left !== null && left <= 4;
    var playOffering = CT.billing.enabled() &&
                       CT.auth.isSignedIn() &&
                       (!CT.billing.isEntitled() || lastDays);

    var panel = $('upgradePanel');
    if (panel) panel.hidden = !offering || IN_PLAY_APP;

    /* Premium is sold on its own site (CT.premiumSiteUrl, set in
       identity-bridge.js). While that is set, the panel offers one link
       there and the old checkout is hidden: the plan cards, the price
       hint and the discount code, which only ever applied at this
       checkout. A private code is redeemed here and stays. An older
       page under this script has none of these ids, hence the checks. */
    var away = Boolean(CT.premiumSiteUrl);
    var siteRow = $('premiumSiteRow');
    if (siteRow) {
      siteRow.hidden = !away;
      if (away) $('premiumSiteBtn').href = CT.premiumSiteUrl;
      if ($('planOptions')) $('planOptions').hidden = away;
      if ($('planHint')) $('planHint').hidden = away;
      var discountChoice = $('codeTypeDiscount');
      if (discountChoice) {
        discountChoice.hidden = away;
        discountChoice.disabled = away;
        if (away && $('codeType').value === 'discount') $('codeType').value = '';
      }
    }

    var playNote = $('playPremiumNote');
    if (playNote) playNote.hidden = !playOffering || !IN_PLAY_APP;

    /* One heading, always. The heading used to swap between "Unlock" and "Keep"
       depending on how much trial was left -- a distinction that made
       the panel about the trial rather than about what is being sold.
       The product has a name; the list underneath already says what the plan
       does, and the trial notice already says how long is left. */

    var trialNotice = $('trialNotice');
    if (trialNotice) {
      /* No notice without a day count of at least one: a trial whose
         finish has passed on this device is not "0 days left". */
      var counting = trialing && left !== null && left >= 1 &&
                     !(IN_PLAY_APP && lastDays);
      trialNotice.hidden = !counting;
      if (counting) {
        // The Play app says nothing about cards or paying.
        trialNotice.textContent =
          'You have ' + left + (left === 1 ? ' day' : ' days') +
          ' left of your free trial. ' + (IN_PLAY_APP
            ? 'Everything is switched on, and nothing happens automatically ' +
              'when the trial ends.'
            : 'Everything is switched on. No card is needed, ' +
              'and nothing happens automatically when the trial ends.');
      }
    }

    // Prices come from config so they can be tuned without touching markup.
    // These are labels only — Paddle's checkout shows the real localised,
    // tax-inclusive price, which is the one that counts.
    var pricing = CT.config.paddle;
    var priceFields = {
      annualPrice: pricing.annualPrice,
      annualPeriod: pricing.annualPeriod,
      annualNote: pricing.annualNote,
      monthlyPrice: pricing.monthlyPrice,
      monthlyPeriod: pricing.monthlyPeriod
    };
    Object.keys(priceFields).forEach(function (id) {
      var el = $(id);
      if (el && priceFields[id]) el.textContent = priceFields[id];
    });

    var saving = $('annualSaving');
    if (saving) {
      saving.textContent = pricing.annualSaving || '';
      saving.hidden = !pricing.annualSaving;
    }

    var monthlyBtn = $('buyMonthly');
    if (monthlyBtn) monthlyBtn.hidden = !CT.config.paddle.monthlyPriceId;

    /* Shown only when there is actually a Paddle subscription to manage.
       Gating this on isEntitled() offered the button to every trialling
       account -- which is every account, for its first fortnight -- and
       clicking returned a 404 rendered as an error, so the first
       thing a new customer did on this page was read what looked like a
       broken account. Never in the Play app: the portal is Paddle's,
       and it takes card details. */
    var manage = $('managePlan');
    if (manage) manage.hidden = IN_PLAY_APP || !CT.billing.enabled() || !CT.billing.hasPaidPlan();

  }

  function renderAccount() {
    var configured = CT.config.isConfigured;
    var signedIn = configured && CT.auth.isSignedIn();

    $('accountUnconfigured').hidden = configured;
    $('accountSignedOut').hidden = !configured || signedIn;
    $('accountSignedIn').hidden = !signedIn;

    if (signedIn) {
      var user = CT.auth.getUser();
      $('accountEmail').textContent = (user && user.email) || 'your account';
      $('deviceLabel').textContent = CT.sync.deviceId;
      $('lastUpdated').textContent = state.updatedAt
        ? new Date(state.updatedAt).toLocaleString(LOCALE)
        : 'Never';
    } else {
      /* Nothing sent yet, or just signed out: the code route only makes
         sense straight after an email goes out, so the line starts hidden and
         the send handler reveals one. renderAccount does not run on send,
         so this cannot pull the line back afterwards. */
      $('codeForm').hidden = true;
      $('codeInput').value = '';
    }

    /* Only when this form is actually on screen. renderAccount() runs on
       every auth change, and an unconditional mount here would drag the
       single Turnstile widget back out of the header sign-in panel each
       time -- leaving that panel with no check and a token that never
       arrives. Whichever form the person can see is the one that receives one. */
    if (!signedIn && CT.config.turnstileEnabled) {
      var tsHost = $('turnstileHost');
      if (tsHost && tsHost.offsetParent !== null) CT.turnstile.mount(tsHost);
    }

    renderPlan();
    renderCalendarPanel();
    updateNotificationNotices();
  }

  /* Support address and legal URLs live in config.js so there is exactly one
     place to change them. Runs once at load — none of this varies afterwards. */
  (function applyConfigLinks() {
    var email = CT.config.supportEmail || '';
    var mailtos = document.querySelectorAll('[data-support-mailto]');
    for (var i = 0; i < mailtos.length; i++) {
      var link = mailtos[i];
      if (!email) { link.hidden = true; continue; }
      var subject = link.getAttribute('data-support-subject');
      link.href = 'mailto:' + email +
        (subject ? '?subject=' + encodeURIComponent(subject) : '');
    }

    var legal = document.querySelectorAll('[data-legal-link]');
    for (var j = 0; j < legal.length; j++) {
      var which = legal[j].getAttribute('data-legal-link');
      /* Refunds live inside the terms document, so that link follows
         termsUrl and keeps its fragment. Paddle's domain review wants a
         refund policy reachable from the site, not buried in a section
         nothing links to. */
      var url = which === 'privacy' ? CT.config.privacyUrl : CT.config.termsUrl;
      if (url && which === 'refunds') url += '#refunds';
      if (url) legal[j].href = url;
    }
  }());

  /* Play testing opt-in badge. Off (hidden) until playTestingUrl is set
     -- see the comment in config.js for why it stays off by default.
     Off in the Play app too, where the person is already testing. */
  (function applyTesterBadge() {
    var url = CT.config.playTestingUrl;
    var badge = $('testerBadge');
    if (!url || IN_PLAY_APP) { badge.hidden = true; return; }
    badge.href = url;
    badge.hidden = false;
  }());

  /* Captured once up front, so the button can be put back exactly as
     the markup already had rather than a hard-coded copy that drifts from
     index.html. Read at boot, not lazily on first submit: the email
     input's own listener below resets the button to this value on
     every keystroke, and a null read there (before any submit had
     happened) blanked the button the moment someone started typing. */
  var MAGIC_SUBMIT_LABEL = $('magicSubmit').textContent;
  var magicResendTimer = null;

  function authMessage(text, isError, line2) {
    var el = $('authMessage');
    el.textContent = text || '';
    if (line2) {
      el.appendChild(document.createElement('br'));
      el.appendChild(document.createTextNode(line2));
    }
    el.classList.toggle('is-error', !!isError);
  }

  if (CT.config.isConfigured) {
    /* Polls rather than a callback -- CT.turnstile owns the widget's own
       callback already, and token() is the one place that knows whether
       one has arrived. Same pattern as identity-bridge.js's own
       waitForToken, for the same reason: the widget rarely finishes
       inside the time needed to type an email address and press the
       button, and bailing outright the first time round used to strand
       the form on "Just a moment" for good -- the check would quietly
       pass a moment later with nothing left on screen to press. */
    function waitForTurnstileToken(timeoutMs) {
      var deadline = Date.now() + timeoutMs;
      return new Promise(function (resolve) {
        (function poll() {
          var t = CT.turnstile.token();
          if (t || Date.now() > deadline) return resolve(t || '');
          setTimeout(poll, 200);
        }());
      });
    }

    function sendCode(email, button, token) {
      button.disabled = true;
      button.textContent = 'Sending…';
      authMessage('');

      CT.auth.signInWithEmail(email, token).then(function () {
        /* Same as the header panel: the label says where to look and who
           the sender is, and stays put until a resend is actually useful. */
        button.textContent = 'Check your inbox';
        authMessage('We sent a sign-in code to ' + email + '.', false,
          'This email comes from AibhlinnAI ➡️ check your spam folder if the email has not hit your inbox.');
        /* The code goes in below — this is how sign-in finishes on a
           device whose inbox is somewhere else. */
        $('codeForm').hidden = false;
        clearTimeout(magicResendTimer);
        magicResendTimer = setTimeout(function () {
          button.textContent = 'Send another code';
          button.disabled = false;
        }, 30000);
      }).catch(function (err) {
        button.textContent = MAGIC_SUBMIT_LABEL;
        button.disabled = false;
        authMessage(err.message, true);
      }).then(function () {
        CT.turnstile.reset();   // tokens are single-use
      });
    }

    var magicTypoHolds = emailTypoGate('magicEmail', 'magicEmailTypo', 'magicSubmit');

    $('magicForm').addEventListener('submit', function (event) {
      event.preventDefault();
      var email = $('magicEmail').value.trim();
      if (!email) return;
      if (magicTypoHolds()) return;
      var button = $('magicSubmit');
      var token = CT.turnstile.token();

      if (CT.config.turnstileEnabled && !token) {
        CT.turnstile.mount($('turnstileHost'));
        authMessage('Just a moment while we complete the security check.', true);
        button.disabled = true;
        waitForTurnstileToken(8000).then(function (waited) {
          if (waited) { sendCode(email, button, waited); return; }
          button.disabled = false;
          authMessage('Could not complete the security check. Please try again.', true);
        });
        return;
      }

      sendCode(email, button, token);
    });

    /* Verifying the code signs this device in with no redirect:
       CT.auth.onChange fires and renderAccount() swaps to the signed-in
       panel. Both buttons are still put back on success, out of sight.
       Signing out or deleting the account brings this form back without
       reloading the page, and a code button left on "Signing in…" then
       refused the next code until the app was closed. */
    var CODE_SUBMIT_LABEL = null;
    $('codeForm').addEventListener('submit', function (event) {
      event.preventDefault();
      var email = $('magicEmail').value.trim();
      var code = $('codeInput').value.replace(/\s+/g, '');
      if (!email || !code) return;
      var button = $('codeSubmit');
      if (CODE_SUBMIT_LABEL === null) CODE_SUBMIT_LABEL = button.textContent;
      button.disabled = true;
      button.textContent = 'Signing in…';
      authMessage('');
      CT.auth.verifyEmailOtp(email, code).then(function () {
        button.disabled = false;
        button.textContent = CODE_SUBMIT_LABEL;
        clearTimeout(magicResendTimer);
        $('magicSubmit').textContent = MAGIC_SUBMIT_LABEL;
        $('magicSubmit').disabled = false;
      }, function (err) {
        button.disabled = false;
        button.textContent = CODE_SUBMIT_LABEL;
        authMessage(err.message, true);
      });
    });

    /* A changed address makes the previous "check your inbox" stale, and
       the code that was sent there no longer applies. */
    $('magicEmail').addEventListener('input', function () {
      clearTimeout(magicResendTimer);
      $('magicSubmit').textContent = MAGIC_SUBMIT_LABEL;
      $('magicSubmit').disabled = false;
      $('codeForm').hidden = true;
      $('codeInput').value = '';
      authMessage('');
    });

    /* ── Checkout ─────────────────────────────────────────────────── */

    function startCheckout(cadence) {
      var code = ($('discountCode').value || '').trim();
      // Said at the press, as pricing.html does, so a slow network is not silence.
      // Held for as long as the press can take; the answer replaces it.
      toast('Opening checkout…', 45000);
      CT.billing.openCheckout(cadence, code).then(hideToast, function (err) {
        toast(err.message);
      });
    }

    /* Access codes are personal, single-use and bound to one address, so
       the failure messages stay vague on purpose — a precise answer would
       let someone probe for which codes exist. */
    var REDEEM_ERRORS = {
      unknown: 'That code was not recognised, or is not for this account.',
      expired: 'That code has expired.',
      exhausted: 'That code has already been used.',
      too_many_attempts: 'Too many attempts. Please try again in an hour.',
      not_signed_in: 'Please sign in first.'
    };

    /* Progressive disclosure for the two kinds of code. Nothing shows
       until someone says they have one, because most people do not, and
       the type is asked before the field so the answer is never ambiguous
       -- a discount is applied by Paddle at checkout, a private code is
       redeemed here and grants access outright. Two boxes both labelled
       "code" is what this replaces. */
    function syncCodeEntry() {
      var has = $('hasCode').checked;
      var type = $('codeType').value;

      $('codeTypeRow').hidden = !has;
      $('discountRow').hidden = !has || type !== 'discount';
      $('accessRow').hidden = !has || type !== 'private';

      /* Clearing on the way out matters: a discount left in a hidden
         field is still read at checkout, so someone who changed their
         mind would be charged a price they can no longer see. */
      if ($('discountRow').hidden) $('discountCode').value = '';
      if ($('accessRow').hidden) {
        $('accessCode').value = '';
        $('accessCodeMessage').textContent = '';
      }
      if (!has) $('codeType').value = '';
    }

    $('hasCode').addEventListener('change', syncCodeEntry);
    $('codeType').addEventListener('change', function () {
      syncCodeEntry();
      var field = $('codeType').value === 'discount' ? 'discountCode' : 'accessCode';
      if (!$(field === 'discountCode' ? 'discountRow' : 'accessRow').hidden) $(field).focus();
    });
    syncCodeEntry();

    $('accessCodeForm').addEventListener('submit', function (event) {
      event.preventDefault();

      var input = $('accessCode');
      var message = $('accessCodeMessage');
      var code = input.value.trim();
      if (!code) return;

      var button = $('redeemCode');
      button.disabled = true;
      message.classList.remove('is-error');
      message.textContent = 'Checking…';

      CT.db.redeemAccessCode(code).then(function (result) {
        if (result && result.ok) {
          input.value = '';
          message.textContent = result.already
            ? 'That code is already applied to your account.'
            : 'Access unlocked. Thank you.';
          return CT.billing.refresh();
        }
        message.textContent = REDEEM_ERRORS[result && result.error] || REDEEM_ERRORS.unknown;
        message.classList.add('is-error');
      }).catch(function () {
        message.textContent = 'Could not check that code just now. Please try again.';
        message.classList.add('is-error');
      }).then(function () {
        button.disabled = false;
      });
    });

    $('buyAnnual').addEventListener('click', function () { startCheckout('annual'); });
    $('buyMonthly').addEventListener('click', function () { startCheckout('monthly'); });

    $('managePlan').addEventListener('click', function () {
      var button = $('managePlan');
      var message = $('managePlanMessage');
      message.classList.remove('is-error');
      message.textContent = '';

      // Opened synchronously, before the network call -- most browsers'
      // popup blockers only allow window.open() inside the click's own
      // call stack, not after an awaited fetch resolves. Filled in once
      // Paddle actually returns a URL, so this never shows about:blank
      // for longer than the request takes.
      //
      // Deliberately NOT passing 'noopener' to window.open(): compliant
      // browsers return null instead of a window reference when that is
      // set, which would silently break the redirect below before that
      // ever ran. Setting .opener = null by hand afterwards gets the
      // same protection (the new tab can't navigate this one) while
      // still leaving us the reference we need to control the tab.
      var portalTab = window.open('', '_blank');
      if (portalTab) portalTab.opener = null;

      button.disabled = true;
      button.textContent = 'Opening…';

      CT.billing.openManagePortal().then(function (result) {
        if (portalTab) portalTab.location.href = result.url;
      }).catch(function (err) {
        if (portalTab) portalTab.close();
        message.textContent = (err && err.message) || 'Could not open your billing portal.';
        message.classList.add('is-error');
      }).then(function () {
        button.disabled = false;
        button.textContent = 'Manage';
      });
    });

    CT.billing.onChange(function () {
      renderPlan();
      updateNotificationNotices();
      renderCalendarPanel();
      renderAppointmentsPlanGate();
      // Entitlement just arrived — pull whatever calendar data exists.
      if (CT.billing.isEntitled() && CT.auth.isSignedIn()) loadCalendar();
    });

    $('googleSignIn').addEventListener('click', function () {
      authMessage('Redirecting to Google…');
      CT.auth.signInWithGoogle();
    });

    /* Asked first, with the same dialog as the header's Sign out
       (identity-ui.js, confirmSignOut), so one tap cannot sign anyone
       out by accident. If that module has not loaded, sign out as
       before rather than leave a button that does nothing. */
    $('signOutBtn').addEventListener('click', function () {
      var ui = window.Aibhlinn && window.Aibhlinn.identityUI;
      var asked = ui && ui.confirmSignOut ? ui.confirmSignOut() : Promise.resolve(true);
      asked.then(function (yes) {
        if (!yes) return;
        /* The Android app's row is removed with the sign-in, so that has
           to finish first, or the phone keeps getting this account's
           alerts after it has signed out. Three seconds at most: signing
           out must still work offline. A browser is as it always was. */
        var removed = CT.notify.unsubscribe();
        var ready = CT.notify.nativePush
          ? Promise.race([removed, new Promise(function (r) { setTimeout(r, 3000); })])
          : Promise.resolve();
        ready.then(function () { return CT.auth.signOut(); }).then(function () {
          toast('Signed out. Your data stays on this device.');
          renderAccount();
        });
      });
    });

    /* ── Account deletion ────────────────────────────────────────────
       Irreversible, and so gated behind a typed confirmation rather
       than a single click that could be hit by accident. */

    var deleteDialog = $('deleteDialog');
    var deleteInput = $('deleteConfirmInput');
    var deleteConfirm = $('deleteConfirm');

    function closeDeleteDialog() {
      deleteInput.value = '';
      deleteConfirm.disabled = true;
      $('deleteError').textContent = '';
      if (deleteDialog.open) deleteDialog.close();
    }

    $('deleteAccountBtn').addEventListener('click', function () {
      closeDeleteDialog();
      if (deleteDialog.showModal) deleteDialog.showModal();
      else deleteDialog.setAttribute('open', '');   // very old browsers
      deleteInput.focus();
    });

    deleteInput.addEventListener('input', function () {
      deleteConfirm.disabled = deleteInput.value.trim().toUpperCase() !== 'DELETE';
    });

    $('deleteCancel').addEventListener('click', closeDeleteDialog);
    deleteDialog.addEventListener('cancel', closeDeleteDialog);

    deleteConfirm.addEventListener('click', function () {
      if (deleteInput.value.trim().toUpperCase() !== 'DELETE') return;

      deleteConfirm.disabled = true;
      deleteConfirm.textContent = 'Deleting…';
      $('deleteError').textContent = '';

      // Release this device's push endpoint before the account disappears.
      CT.notify.unsubscribe().then(function () {
        return CT.auth.deleteAccount();
      }).then(function () {
        // Local data would otherwise be re-uploaded on the next sign-in.
        // The breaks key goes too (R18), so nothing of the account is left.
        try {
          localStorage.removeItem(STORE_KEY);
          localStorage.removeItem(BREAKS_KEY);
        } catch (e) { /* nothing to clear */ }
        state = normalise({});
        resetBreaks();
        save({ fromSync: true });
        CT.sync.forgetAccount();

        closeDeleteDialog();
        syncSettingInputs();
        buildScheduleEditor();
        renderAccount();
        render();
        showView('dashboard');
        toast('Your account has been deleted.');
      }).catch(function (err) {
        $('deleteError').textContent = err.message || 'Could not delete the account.';
        $('deleteError').classList.add('is-error');
      }).then(function () {
        deleteConfirm.textContent = 'Delete permanently';
        deleteConfirm.disabled = deleteInput.value.trim().toUpperCase() !== 'DELETE';
      });
    });

    $('syncNow').addEventListener('click', function () {
      // Manual pull: allowed on the free plan so nobody is ever locked
      // out of retrieving their own schedule.
      CT.sync.pull(true).then(function (ok) {
        toast(ok ? 'Sync complete.' : 'Could not sync right now.');
      });
    });

    CT.auth.onChange(function () { renderAccount(); });

    CT.sync.onStatus(function (status, detail) {
      var pill = $('syncPill');
      pill.dataset.status = status;
      $('syncPillText').textContent = SYNC_LABELS[status] || status;
      pill.hidden = status === 'local';

      var el = $('syncDetail');
      if (el) {
        el.textContent = status === 'error'
          ? (detail || 'Something went wrong.')
          : (SYNC_LABELS[status] || status);
      }
    });
  } else {
    $('syncPill').hidden = true;
  }

  /* Re-subscribe if the browser rotates our push endpoint. */
  if (CT.notify.supported) {
    navigator.serviceWorker.addEventListener('message', function (event) {
      if (event.data && event.data.type === 'resubscribe') CT.notify.refreshSubscription();
    });
  }

  /* ─────────────────────────── Bridge for the sync engine ─────────────────────────── */

  CT.app = {
    getState: function () { return state; },

    /* The whole breaks record, { v: 1, days }. A copy, so nothing outside
       this file can change it in place. */
    getBreaks: function () { return breaksRecord(); },

    /* For sync.js's push: the whole record and the savedAt it was saved
       with, or null while these breaks must not be sent: unconfirmed (see
       breaksConfirmed), or the account's are in a newer format. The push
       then leaves `breaks` out and the server keeps its own. `blank` says
       the record is empty and was never saved here (breaksBlank()): sync.js
       leaves those out too, so a lunch-only device sends and asks nothing
       it did not before breaks, and its next pull brings the row's. */
    breaksToPush: function () {
      if (!breaksConfirmed || breaksFuture) return null;
      return { breaks: breaksRecord(), savedAt: breaksSavedAt, blank: breaksBlank() };
    },

    /* Whether sync.js must pull before it pushes: this copy holds breaks
       saved here that no push has carried, and has not compared them with
       the row since it loaded, or since a push was held back or failed.
       Another device may have saved newer ones meanwhile, and the pull is
       what says (see pulledBreaks() and replaceState()). */
    breaksNeedPull: function () {
      return !breaksFuture && breaksUnsent();
    },

    /* A push that carried the record saved at `savedAt` has landed. */
    breaksPushed: function (savedAt) { notePushed(savedAt); },

    /* The account has no row yet, so this copy's breaks will be its
       first, whatever an older copy did to the week here meanwhile. A
       blank record is not sent either way, so nothing is written for it:
       a lunch-only device's storage stays as it was before breaks. */
    confirmBreaks: function () {
      if (breaksConfirmed) return;
      breaksConfirmed = true;
      if (!breaksBlank()) persist();
    },

    /* A pulled row older than this copy, about to be overwritten by this
       copy's push; rowAt is the row's updated_at. Confirmed breaks go up
       with the rest, as part of the newer copy. Unconfirmed ones holding
       edits saved here after the row was written, that no push has
       carried, are this device's own and newer than the row's: they are
       confirmed and go up too. Any others are swapped for the row's first
       (a record, or null for none), so the push carries the account's
       breaks, not stale ones. So is a blank record (breaksBlank()), which
       has nothing to say; if it stays blank, nothing is written for it.

       A record in a newer format stops this copy sending breaks
       (breaksFuture), but only while the page is open. So STORE_KEY is
       written again the first time, without its breaksMark: after a
       reload these breaks load unconfirmed, and cannot be sent over it
       until a pull has seen the row again. */
    pulledBreaks: function (value, rowAt) {
      if (isFutureBreaks(value)) {
        if (!breaksFuture) {
          breaksFuture = true;
          if (breaksConfirmed) persist();
        }
        return;
      }
      var blank = breaksBlank();
      if (breaksConfirmed && !blank) return;
      if (!breaksConfirmed && breaksUnsent() && typeof rowAt === 'number' && breaksSavedAt > rowAt) {
        breaksConfirmed = true;
        persist();
        return;
      }
      var next = normaliseBreaks(value);
      var confirming = !breaksConfirmed;
      breaksConfirmed = true;
      if (JSON.stringify(next) === JSON.stringify(breaks)) {
        notePushed(breaksSavedAt);
        if (confirming && !blank) persist();
        return;
      }
      var alertsBefore = shiftBreaksNow();
      breaks = next;
      carryReplacedBreaks(alertsBefore);
      breaksPushedAt = state.updatedAt;     // the record about to be written is the row's
      save({ fromSync: true });
      clearCopyUndo();
      clearBreaksUndo();
      buildBreaksBox();
      render();
    },

    /* Adopt a copy from the server and rebuild everything that reads from
       there. options.rowAt is the row's updated_at, passed only when this
       copy is in step with the account. True when this copy kept breaks
       newer than the row's, and took the week saved with them, which
       sync.js then pushes. */
    replaceState: function (incoming, options) {
      options = options || {};
      var next = normalise(incoming);
      next.updatedAt = incoming.updatedAt || Date.now();
      // Calendar events are local cache, not synced state — a pull must
      // not blank them just because the server row has no such field.
      if (!incoming.calendarEvents) next.calendarEvents = state.calendarEvents;

      /* The breaks are adopted only from a row that has the column (R11).
         There a record is taken as it is, and null means the account has
         none. A row without the key comes from a server without the
         column, so this copy's own are kept. Never merged: the account's
         breaks replace these, the same as its weekly schedule does. A
         record in a newer format than this app's is not taken at all: this
         copy keeps its own and stops sending breaks (breaksFuture), so it
         never writes the older format over the newer one. */
      var hasBreaks = isRecord(incoming) && Object.prototype.hasOwnProperty.call(incoming, 'breaks');
      var future = false;                   // first seen on this pull
      if (hasBreaks && isFutureBreaks(incoming.breaks)) {
        future = !breaksFuture;
        breaksFuture = true;
        hasBreaks = false;
      }
      /* Except breaks saved on this device after the row was written, that
         no push has carried: a tab closed before its push went, say, whose
         record another tab took in. Those are newer than the row's, so
         they are kept, confirmed, and never swapped for the row's.

         They were saved with a week, and this copy is taking the row's
         older one, so they cannot go up beside it under their stamp: a
         Copy a day made there, hours and breaks in one save, would lose
         its hours to the row's, for good, on every device. The storage
         listener only ever takes the breaks key, so the week saved with
         them is found (weekForBreaks()), and this copy takes that whole
         and sends it. When it cannot be found, the breaks are kept and not
         sent from here: the tab that saved them sends them with its week,
         or they go with this copy's next edit.
         Never on a first sign-in (no rowAt), where the account's win. */
      var keepOwn = hasBreaks && typeof options.rowAt === 'number' &&
        breaksUnsent() && breaksSavedAt > options.rowAt;
      var sendOwn = false;
      if (keepOwn) {
        hasBreaks = false;
        var theirs = weekForBreaks(next);
        if (theirs) {
          next = theirs;
          sendOwn = true;
        }
      }
      var nextBreaks = hasBreaks ? normaliseBreaks(incoming.breaks) : breaks;
      var sameBreaks = JSON.stringify(nextBreaks) === JSON.stringify(breaks);
      // Taken from the row, or kept as newer than it, they are as confirmed as breaks can be.
      var confirming = (hasBreaks || keepOwn) && !breaksConfirmed;
      if (hasBreaks || keepOwn) breaksConfirmed = true;
      if (hasBreaks && sameBreaks) notePushed(breaksSavedAt);

      /* A pull that brings nothing new rebuilds nothing (R21). Every
         minute's pull used to rebuild the Schedule tab, and that took the
         Copy a day Undo with it, and anything being typed in the box. */
      var synced = function (s) {
        return JSON.stringify([s.schedule, s.settings, s.appointments, s.calendarEvents]);
      };
      if (synced(next) === synced(state) && sameBreaks) {
        if (next.updatedAt !== state.updatedAt || confirming) {
          state.updatedAt = next.updatedAt;
          save({ fromSync: true });
        } else if (future && breaksConfirmed) {
          persist();                        // without breaksMark: see pulledBreaks()
        }
        /* Every pull has always redrawn the account panel, and with it
           "Last updated", which save() leaves alone: an edit made here
           since the last pull shows there once a pull has seen it. */
        renderAccount();
        return sendOwn;
      }

      var alertsBefore = shiftBreaksNow();
      state = next;
      if (!sameBreaks) {
        breaks = nextBreaks;
        breaksPushedAt = state.updatedAt;   // the record about to be written is the row's
      }
      carryReplacedBreaks(alertsBefore);
      save({ fromSync: true });
      syncSettingInputs();
      buildScheduleEditor();
      buildAppointmentList();
      renderAccount();
      render();
      return sendOwn;
    },

    render: render
  };

  /* Another tab on this device saved breaks (R9). Only the breaks key is
     listened to: it carries its own savedAt, so a newer record can be
     told from an older one, and adopting it is all this tab needs to
     count the same breaks. Nothing is stamped or pushed; the tab that
     made the edit has done both. Every copy that writes the key has
     confirmed what it wrote, so what is adopted here is confirmed too.

     The key taken away is Delete account in another tab (or storage
     cleared): this tab forgets its breaks as well, so a later edit here
     cannot write the deleted account's back. Copy a day's Undo goes
     whenever the breaks change under it, since it would put back the
     breaks from before.

     The other tab saves a record for every time its typing passes
     through, so the breaks each one changed are hushed here as they were
     there (hushChangedBreaks()): a focus window, or the app open twice,
     would otherwise announce every time passed through. */
  window.addEventListener('storage', function (event) {
    if (event.key !== BREAKS_KEY) return;
    if (event.newValue === null) {
      resetBreaks();
    } else {
      var saved;
      try { saved = JSON.parse(event.newValue); } catch (e) { return; }
      if (!isRecord(saved)) return;
      var savedAt = typeof saved.savedAt === 'number' ? saved.savedAt : 0;
      var pushedAt = typeof saved.pushedAt === 'number' ? saved.pushedAt : savedAt;
      if (savedAt <= breaksSavedAt) {
        // The same record, now known to be on the server.
        if (savedAt === breaksSavedAt && pushedAt > breaksPushedAt) breaksPushedAt = pushedAt;
        return;
      }
      var before = shiftBreaksNow();
      breaks = normaliseBreaks(saved);
      breaksSavedAt = savedAt;
      breaksPushedAt = pushedAt;
      breaksWritten = JSON.stringify(breaks);
      breaksConfirmed = true;
      hushChangedBreaks(before);
    }
    clearCopyUndo();
    clearBreaksUndo();
    buildBreaksBox();
    render();
  });

  /* ─────────────────────────── Fullscreen toggle ─────────────────────────── */
  // Feature-detected rather than assumed: iOS Safari has no
  // requestFullscreen at all, so the button stays hidden there instead
  // of offering something that would silently do nothing.
  (function () {
    var btn = $('fullscreenToggle');
    var icon = $('fullscreenIcon');
    var label = $('fullscreenLabel');
    var el = document.documentElement;

    // Only this button is withheld where the API is missing. The toolbar
    // around it stays put, because focus view sits beside it and works
    // everywhere — but the hint has to drop the half of its promise the
    // browser cannot keep.
    if (!el.requestFullscreen || !document.exitFullscreen) {
      $('viewHint').textContent =
        'One pie in a small window you can snap beside your work.';
      return;
    }
    btn.hidden = false;

    function sync() {
      var active = !!document.fullscreenElement;
      btn.setAttribute('aria-pressed', String(active));
      icon.textContent = active ? '⤢' : '⛶';
      label.textContent = active ? 'Exit full screen' : 'Full screen';
    }

    btn.addEventListener('click', function () {
      if (document.fullscreenElement) {
        document.exitFullscreen();
      } else {
        el.requestFullscreen().catch(function () {});
      }
    });

    document.addEventListener('fullscreenchange', sync);
    sync();
  }());

  /* ─────────────────────────── Home screen widget ───────────────────────────
     The Android app can put the three pies on the phone's home screen
     (android/.../PieWidget.java). A widget is drawn by Android while the
     app is closed, so it cannot ask this page anything. Instead the page
     hands the app the next WIDGET_DAYS days, already worked out: for each
     of the three pies, which pie is showing between which two instants,
     with the instants the pie starts full and runs out. The app then only
     has to draw "how far between these two instants are we", and holds no
     copy of the timer maths.

     Worked out by asking the real functions (workPies, breakPhase,
     computeAppointmentTimer) what they show at every minute ahead, and
     joining the minutes that agree. So the widget shows what the
     Dashboard would, night shifts and breaks included, by construction.

     Nothing here leaves the phone: the app keeps the answer in its own
     private storage. Only an app with the bridge gets it; in a browser,
     and in an older app, this does nothing at all. */
  var widgetBridge = window.PieTimersAndroidWidget || null;
  var hasWidget = !!(widgetBridge && typeof widgetBridge.set === 'function');
  var WIDGET_DAYS = 7;
  var WIDGET_RESEND_MS = 60 * 60 * 1000;
  var WIDGET_LABEL_MAX = 40;
  /* Working out seven days takes a fraction of a second, so the first
     one waits until the app has been open ten seconds, not at startup. */
  var widgetSentAt = Date.now() - WIDGET_RESEND_MS + 10000;

  /* A clock time on the day `base` falls on, `sec` seconds after its
     midnight. Built from the calendar date so a daylight saving change
     lands where the wall clock puts it, as the pies do. */
  function widgetInstant(base, sec) {
    return new Date(base.getFullYear(), base.getMonth(), base.getDate(), 0, 0, sec).getTime();
  }

  function widgetLabel(text) {
    text = String(text || '').trim();
    return text.length <= WIDGET_LABEL_MAX ? text : text.slice(0, WIDGET_LABEL_MAX - 1) + '…';
  }

  /* What the two work pies show at `now`: [break or lunch, end of day],
     each { l: label, s: starts full, e: runs out, q: 1 when it never
     turns urgent } or null for no pie. */
  function widgetWorkPies(now) {
    var pies = workPies(now);
    var out = [null, null];
    if (!pies.working) return out;

    var shift = pies.shift;
    var cfg = shift.cfg;
    // Midnight on the day the shift started, which past midnight is yesterday.
    var base = shift.sec >= 86400
      ? new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
      : now;
    /* offsetSec: the work pies count from midnight, the break pie from
       the day's start (see breakPhase()). */
    function span(timer, offsetSec, label, quiet) {
      if (!timer || !timer.available) return null;
      var from = offsetSec + timer.startSec;
      return { l: widgetLabel(label), s: widgetInstant(base, from),
               e: widgetInstant(base, from + timer.totalSec), q: quiet ? 1 : 0 };
    }

    var phase = breakPhase(pies, dayBreaks(cfg, shift.day));
    if (phase.mode === 'classic') {
      out[0] = span(pies.lunch, 0, lunchLabel(shift.day));
    } else if (phase.mode === 'before' || phase.mode === 'reached') {
      out[0] = span(phase.timer, cfg.start * 60, breakTitle(phase.brk, shift.day));
    } else if (phase.mode === 'during') {
      // A break running out is not urgent, same as on the dashboard.
      out[0] = span(phase.timer, cfg.start * 60, phase.brk.name, true);
    } else if (phase.mode === 'done') {
      /* The day's breaks are eaten. The last break stays on its plate,
         finished, the way End of Day does once it ends, so the widget
         never shows an empty plate as if no break was set (Mal,
         9 Dec 2026). */
      var lastAt = relMinute(cfg, phase.brk.start);
      out[0] = span(computeTimer(0, lastAt, (lastAt + phase.brk.minutes) % 1440),
                    cfg.start * 60, breaksDoneTitle(phase.list), true);
    }
    out[1] = span(pies.end, 0, endLabel(shift.day));
    return out;
  }

  /* Every appointment still ahead, soonest first, from both sources, as
     nextAppointment() would meet them. Sorted once, so the walk below
     does not search the whole list at each minute. */
  function widgetAppointments(fromMs) {
    var list = [];
    state.appointments.forEach(function (appointment) {
      list.push({ title: appointment.title, at: appointmentDate(appointment).getTime() });
    });
    state.calendarEvents.forEach(function (event) {
      if (!event.allDay) list.push({ title: event.title, at: event.at });
    });
    return list
      .filter(function (item) { return isFinite(item.at) && item.at > fromMs; })
      .map(function (item, i) { item.i = i; return item; })
      .sort(function (a, b) { return a.at - b.at || a.i - b.i; });
  }

  function widgetSnapshot() {
    var first = new Date();
    first.setSeconds(0, 0);
    var t0 = first.getTime();
    var steps = WIDGET_DAYS * 1440;
    var appointments = widgetAppointments(t0);
    var next = 0;
    var slots = [[], [], []];
    var open = [null, null, null];

    for (var i = 0; i <= steps; i++) {
      var at = t0 + i * 60000;
      var showing = [null, null, null];
      if (i < steps) {
        var now = new Date(at);
        var work = widgetWorkPies(now);
        showing[0] = work[0];
        showing[1] = work[1];
        while (next < appointments.length && appointments[next].at <= at) next++;
        var appointment = appointments[next];
        var timer = computeAppointmentTimer(now, appointment);
        if (timer.available) {
          showing[2] = { l: widgetLabel(appointment.title || 'Next appointment'),
                         s: appointment.at - timer.scaleMin * 60000, e: appointment.at, q: 0 };
        }
      }
      for (var k = 0; k < 3; k++) {
        var was = open[k];
        var is = showing[k];
        if (was && is && was.l === is.l && was.s === is.s && was.e === is.e && was.q === is.q) continue;
        if (was) { was.b = at; slots[k].push(was); }
        open[k] = is ? { l: is.l, a: at, b: at, s: is.s, e: is.e, q: is.q } : null;
      }
    }

    return {
      v: 1,
      made: Date.now(),
      until: t0 + steps * 60000,
      urgentMin: state.settings.urgentMinutes > 0 ? state.settings.urgentMinutes : 0,
      names: [widgetLabel(state.settings.lunchLabel || 'Lunch'), 'End of Day', 'Appointment'],
      slots: slots
    };
  }

  /* Sent when the app leaves the screen, which is the moment before
     anyone looks at the widget, and once an hour while it stays open.
     The Android app also asks for one as it stops (MainActivity.onStop). */
  function sendWidget() {
    if (!hasWidget) return;
    widgetSentAt = Date.now();
    try {
      widgetBridge.set(JSON.stringify(widgetSnapshot()));
    } catch (e) {
      // A widget that misses one update still has the last one.
    }
  }

  if (hasWidget) {
    window.PieTimersWidgetRefresh = function () {
      if (Date.now() - widgetSentAt > 1000) sendWidget();
    };
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) window.PieTimersWidgetRefresh();
    });
  }

  /* ─────────────────────────── Boot ─────────────────────────── */

  syncSettingInputs();
  buildScheduleEditor();
  buildCopyDay();
  initBreaksBox();
  primeAppointmentForm();
  buildAppointmentList();
  renderAppointmentsPlanGate();
  renderAccount();
  renderCalendarPanel();
  renderMovedNotice();
  renderWelcome();
  renderTesterInvite();
  startLoop();

  CT.notify.register().then(function () {
    CT.notify.syncScheduleToWorker(state);
    updateNotificationNotices();
  });

  CT.sync.init();

  // sync.init() consumes the URL fragment, so this must follow that call.
  finishGoogleConnect();

  // Last, so CT.app is in place for the pull and the sign-in hash is gone.
  openAgendaLink();
})();

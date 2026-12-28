# Changelog

All notable changes to this project are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- `web/`: a stress-only tracker that runs as a web page. No install or signing, same scoring,
  data goes from Google straight to the phone. With a client secret it renews its own sign-in.
  The first days show plain readings and how many days are left until the first score.
- **Personal stress score** in the web tracker: learns from the 1–5 check-ins how much each body
  signal should count. Only used when it predicts check-ins on unseen days better than the
  standard score, can be switched off, and can be sent to the widget.
- **A more accurate stress score** in the web tracker and the widget. `SelfTest/web/accuracy.mjs`
  measures it on invented people whose stress is known.
  - Distances from the normal are added up before they become a score, so a high score is equally
    rare for one reading, a night, a day and the total.
  - At first, the usual swing leans on what is typical for people, as measured in studies. That fades
    out over the first 30 nights, then only the own readings count. "How it works" shows how far it is.
  - The normal also looks at the 60 nights or days before the latest ones, so stress that lasts for
    weeks does not disappear. Days are kept for 120 instead of 60 days.
  - A day goes from waking up to falling asleep, so check-ins after midnight count.
  - Steps are Google's own total of each day, asked for again at every sync, so steps that arrive late
    count too. The fitness age uses all 30 days of them (before: 20) and shows today's values, when it
    was updated and a sync button. Opening the page syncs after 1 minute instead of 15.
    New values show as soon as they are in, and leaving during a sync keeps them.
  - A resting pulse that Google worked out without any sleep is left out, as it is some beats higher.
    Trends calls it "Resting pulse". The home page no longer shows a second pulse for the day.
  - Raised starts at 75 points and calm at 25, which is one usual swing (before: 65 and 35). Before, about one in
    four ordinary days was called stressed, now it is one in six. An average over many days needs less.
  - Sleep counts in hours against the own usual, up to the most recommended at the own age, and swings by 1.2 h
    at first (Knutson 2007, before: about 0.7 h, a guess). Before, it counted as a share of the need with sleep
    debt, so the word could contradict the hours next to it. Sleep debt no longer changes the score.
  - Skin temperature goes by the middle of the last 30 nights, as Google does it, so one cold night or a
    heated bedroom no longer makes every night look warm. What exercise does to it is learned and taken out.
  - Exercise is left out until the pulse has settled, for longer after a hard match than after a walk.
    What Google did not log is found by pulse and movement. What exercise does to the pulse and HRV
    of the night after is learned from the own nights and taken out. The widget now asks for
    exercise at every check, so an alert no longer takes the time after a match for stress.
  - The weight of the day grows until 6 hours at rest have been measured.
  - Long high stretches are pointed out when they are rare for the person, about 1 day in 20.
- **Bedtime, drinks and big days** in the web tracker. None of them changes the stress score.
  - Bedtime: how far each night was from the usual one, and how many were within 30 minutes.
  - A log for caffeine in mg and alcohol in drinks, as Google passes on only how much was drunk, not what. After enough nights it shows
    what each does to HRV, pulse and sleep, only if chance hardly explains it. After logged alcohol there is no illness sign.
  - A match, exam, interview or other day shows the sleep in the week before, next to a goal.
  - Sitting opens to a comparison with others. The study behind it is in the research notes.
  - Checked on invented people with messy lives: drinks are compared within the same week, with weekday, bedtime and
    exercise held the same, as stressful weeks and late nights were blamed on the drink before.
  - A night that Google splits in two, after more than an hour awake, counts as one. Before, half of it could count as
    calm sitting, and the bedtime was wrong. The last 35 days are worked out again once.
  - "When it rises" names an hour only if it clearly stands out, and the fitness age a change only from 0.8 years.
  - "Copy my data" takes the logs along. Twelve more studies are listed, 40 in all.
- **Smoother to slide and scroll.** The marker on a chart is under the finger at once, before it glided up to 37 px
  behind. The heart and lungs move as drawings of their own, and the background fades through a layer of its own, so the
  rest of the page isn't painted again for them. A sliding finger changes only the parts of a chart that differ, and after
  a sync only the days from the first change on are scored again.
  - Taps that come in faster than the page can be drawn all count, but only what they lead to is drawn.
  - A finger that lands on a chart while the page still moves scrolls it like anywhere else. Before, the page could move
    twice as far as the finger, and a swipe from a chart could roll on several times too far.
  - Updates wait until the page stands still.
  - The areas to tap on the body lie where the organs are. On the fitness page they were too far right.
- **One line for the normal** in every chart: "Day by day" and Bedtime show it as the dotted line of the stress score,
  before it was a gray band, and a legend names it instead of a sentence.
  - It is called "Normal" now, on the page as well as in the verdicts, before "Your normal".
  - "Through the day" writes times as 6:00 PM - 6:45 PM, and what was logged is behind a row that opens. Exercise is called "Activity".
  - No doubled full stop after a time where the phone writes "3 p.m.".
- **Caffeine**, a card on the home page while any is left: how many mg are in the body now, how
  fast that falls, the whole day as a chart to slide along, and how much will be left at the usual bedtime.
  - A dashed green line shows from when on it is fine for sleep, and the hours after it are green too. The marker
    is the one of "Through the day" and vibrates the same way. It stays at the present until it is moved.
  - Height, weight and anything that slows caffeine down can be entered in Settings, next to birthday and
    sex. They are only used here, and only what is entered is used; the rest is a typical adult.
  - How fast it leaves is worked out as body water (Watson 1980) divided by how fast the liver breaks it
    down (786 adults, Tantcheva-Poór 1999), anchored at the 4.3 h that the two sleep limits agree on. Taking up
    a cup is spread over the first hour, as it was measured. Five more studies are listed, 45 in all.
  - Checked against what studies measured: smokers 2.9 h against 3.0 measured, the pill 1.4 times slower,
    young and old alike, and both sleep limits come back out at 8.8 and 13.2 hours. Body size alone only
    moves the half-life between about 3.5 and 5 h, while two people of the same size differ far more.
  - The drink log's advice used the bedtime of the night after, so caffeine already drunk did not count.
- **Alerts and reminders** from the widget, which looks at the score whenever iOS updates it. Alerts
  come when stress stays unusually high or an illness is likely, at most a few a day and never at
  night. Reminders show the newest score at set times. iOS keeps them, so nothing runs in between.
- **Signs of an illness** in the web tracker and the widget: when skin temperature, breathing and
  resting pulse are all up by a usual swing, they say so instead of naming stress.
- **Sitting time** in the web tracker. The day score of the tracker and the widget now only looks at
  times without movement, so chores that take few steps no longer count as stress.
- **A guide, not a rule**: a note at the bottom of the settings about how much the scores can say. Its short form
  comes up each time the app opens. Also the studies behind usual swings, signs of illness and living with scores.
- **Sources** under every formula in "How it works", or a note that it is a choice of this app. The research list says
  that the studies are peer-reviewed and where a company had a part in one, and has the sources that were missing.
- **Fitness age** no longer counts sleep within the recommended hours as too long (before: from 8 h on),
  steps stop helping where the studies level off, and it never goes below 18.
- **Fitness age** is the new name of the body age in the web tracker. It shows a trend over 12 weeks,
  and naps count as sleep.
- The web tracker and the widget load the average heart rate of each minute instead of every single
  reading. If Google refuses that, they load single readings as before.
- **Sleep debt** in the web tracker: on each day, as its own chart under Trends, and explained under
  "How it works". It is what the last 14 nights are short of the need, and opens to show each night.
  The need depends on the age: the middle of the recommended hours, which is 8 h for adults,
  instead of 7.6 h for everyone. That moves stress scores by a few points at most.
- The web tracker asks for the birthday instead of the age, so the age stays right by itself. An age
  that was saved before still counts until then. Both stay on the phone.
- **Research** on the score page of the web tracker: the 21 studies behind the formulas, what each
  one found, and a link to it at PubMed.
- The background of the web tracker follows the score of the open reading, from green when it is
  low to a soft red when it is high, without steps.
- The day chart in the web tracker vibrates at each step while a finger slides along it, also on
  iPhones (iOS 18 or later), and no longer redraws itself for every movement.
- Every tap in the web tracker vibrates, and all charts by day, night, hour or week can be slid
  along like the day chart, with a vibration at each step.
- A new icon for the web tracker, a heart of dots on white. iPhones keep the icon an app was added
  with, and each added copy has its own storage, so the check-ins and settings can be copied over.
- **Body age** in the web tracker: years above or below the real age, from cardio fitness, resting
  heart rate, steps and sleep. Method and sources in `web/personal.mjs`.
- `widget/`: a Home Screen and Lock Screen stress widget for the free app Scriptable. Setup
  guide on the web tracker's `widget.html`.
- **Stress score** (0–100, 50 = your normal) from the night and from heart rate at rest
  during the day, with a 15-minute timeline, 1–5 check-ins and a 30-day trend.
- **Ready-made `Pulse.ipa`** on every GitHub release, built by GitHub Actions, for
  installing with SideStore, AltStore or iloader without a Mac. Guide in
  [`SIDELOADING.md`](SIDELOADING.md) ([#1](https://github.com/Luraxx/pulse/issues/1)).
- The *Connect Google Health* screen shows the app's bundle ID, which the Google iOS
  client has to match.
- **Share as image**: a workout or the day summary as a 1080×1920 story card or a
  transparent sticker for your own photo, rendered on device and shared through the
  system share sheet (Instagram, Messages, Save Image). Share buttons on Today, on the
  strain page and on every workout
  ([#5](https://github.com/Luraxx/pulse/issues/5)).

### Changed

- New design for the web tracker and the Scriptable widget: dark, dotted charts, and a body that
  lights up where last night differed from your usual. Four screens (Today, Trends, Body age,
  Your score) and a check-in panel. *How it works* explains every formula with your own numbers.
- The web tracker and the widget always show skin temperature in Celsius.

### Fixed

- Web tracker and widget: when the band had not sent its data for two days or more, those days stayed
  empty for good. They are now filled in when the band syncs, up to 8 days later.
- Nights with signs of an illness no longer teach the stress score how stress feels.
- Time filters use `<` for the end. Google does not list `<=` as supported, which could
  make older days of heart rate and steps come back empty. Pages are larger and requests
  stay within the limit for unverified apps.
- Setup uses Google's Personal mode, whose sign-in does not expire every 7 days. The
  reconnect reminder only appears when Google sends an end date.
- Workout name, heart rate and calories, and the main-sleep flag, are read from the
  documented fields.
- HRV is read from the field names Google documents. Before, HRV could stay empty.
- The home-screen widget keeps working after sideloading: the App Group is taken from
  what the signing tool registered instead of a fixed name.
- The app version follows the release tag instead of a fixed 1.0.

## [0.1.0] - 2026-07-22

First public release. Everything runs on device, no server and no subscription.

### Metrics

- **Recovery score (1–99 %)** from HRV, resting heart rate, sleep performance and
  respiration, each scored against a personal 30-day baseline.
- **Strain (0–21)** from heart-rate-reserve zones on a logarithmic scale, including
  strain per workout and a daily strain target derived from recovery.
- **Sleep** with need, debt, performance, consistency, efficiency, a flowing stage
  hypnogram and a bedtime recommendation for tonight.
- **Pulse Age**, a biological age estimate anchored on VO₂max (measured by Google
  Health, or estimated through the heart-rate ratio method) mapped against
  sex- and age-specific reference norms, blended with an HRV-based age and capped
  corrections from resting HR, sleep and activity.
- **Health monitor** for resting HR, HRV, respiration, SpO₂ and skin temperature inside
  a personal baseline band, with a proactive warning when several values drift or one
  value stays off for days.
- **Journal** with behaviour factors and correlations against the next day's recovery,
  following Whoop's assessment thresholds (5 days on and 5 days off per factor,
  monthly view from 28 recovery days) and labelled solid or trend.
- **Trends** over 7, 30 and 90 days, with resolution adapting to the range: daily
  values, 7-day averages, and weekly means for the long view.

### App

- Two home-screen widgets: recovery ring (small) and a daily overview with three rings
  (medium).
- Background sync with a morning recovery notification, a bedtime reminder, health
  warnings and a heads-up before the Google connection expires.
- Customizable Today page: modules can be reordered and hidden.
- English and German, switchable in the app without a restart.
- Demo mode with 120 days of realistic sample data, no Fitbit required.

### Under the hood

- Built against the Google Health API v4, which replaces the Fitbit Web API being shut
  down in September 2026. Tolerant decoding with candidate keys and read-variant
  fallback, plus a per-metric sync log.
- Two-phase sync: daily metrics first (saved and displayed immediately), then intraday
  heart rate. Completed days are skipped on later syncs and requests are throttled to
  stay under Google's per-user rate limit.
- OAuth with PKCE, no client secret. Tokens in the keychain, all data as JSON in
  Application Support.
- Self-test suite covering the metric core, runnable without Xcode.

### Known limitations

- The Google Cloud project stays in testing mode for personal use, so the sign-in
  expires every 7 days and has to be renewed with one tap.
- Not distributed through the App Store. Build it yourself with Xcode; a free Apple ID
  works but the build expires after 7 days.
- Sleep-derived values only appear after a night wearing the band, and Pulse Age needs
  roughly 30 days before it leaves the calibrating state.
- The in-app sync log is still German only.

[Unreleased]: https://github.com/Luraxx/pulse/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/Luraxx/pulse/releases/tag/v0.1.0

# @pyreon/calendar

## 0.64.0

### Patch Changes

- Updated dependencies [[`a14f918`](https://github.com/pyreon/pyreon/commit/a14f91818febd7974a692a267b5abef4b9ebeb15)]:
  - @pyreon/core@0.64.0
  - @pyreon/ambient@0.64.0
  - @pyreon/format@0.64.0
  - @pyreon/schedule@0.64.0
  - @pyreon/time@0.64.0
  - @pyreon/reactivity@0.64.0

## 0.63.0

### Patch Changes

- Updated dependencies [[`bb909d5`](https://github.com/pyreon/pyreon/commit/bb909d5fd98e41dcfe2cfdf7b3333205b9d45b3a), [`ec87c46`](https://github.com/pyreon/pyreon/commit/ec87c46d22b0f5e96729f093e77b7942c430d80e), [`dd3c197`](https://github.com/pyreon/pyreon/commit/dd3c1974fc4cb162f91686d1ff67de21c0b84964), [`55bdc58`](https://github.com/pyreon/pyreon/commit/55bdc58e5d9b70ef207794de37d3feec28b413d0)]:
  - @pyreon/core@0.63.0
  - @pyreon/reactivity@0.63.0
  - @pyreon/ambient@0.63.0
  - @pyreon/format@0.63.0
  - @pyreon/time@0.63.0
  - @pyreon/schedule@0.63.0

## 0.62.0

### Patch Changes

- [#5831](https://github.com/pyreon/pyreon/pull/5831) [`56a79ba`](https://github.com/pyreon/pyreon/commit/56a79ba74d81c5ad7bc9466d43724eb923313ae3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The default look of the calendar on a phone and at the first hour:

  - On a touch screen, the buttons of the toolbar and the events in the "+N more" list are 44 pixels high.
  - In a month narrower than 560 pixels, "+N more" is 24 pixels high. It was lower than its own text. A week there is 16 pixels higher for it. `--pyreon-calendar-more-size` changes the height of that line.
  - In the time grid, the first hour stands under its line, not on it, and that line is drawn once.

- [#5820](https://github.com/pyreon/pyreon/pull/5820) [`23ad2a7`](https://github.com/pyreon/pyreon/commit/23ad2a7a5bca3a987801cbc9bf70ced84e0872d8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The views of the calendar follow their events:

  - An event that stays on the page shows its new title, colour, end, place and `editable` as soon as it changes, in every view and in the "+N more" list. When one more event comes beside it, it makes room.
  - The names of the days, the names of the resources and the days outside the month follow a change of the language, of the `resources` and of the month.
  - A short event ends where the next one starts, in the time grid and in the timeline, so it no longer covers it. `TimedBlock` and `TimelineBlock` have `room` for that: how much space there is until the next one.
  - One cell of the grid can always be reached with Tab: also after the calendar went to other dates, and in a time grid that starts at `dayStart`.

- Updated dependencies [[`c097b9a`](https://github.com/pyreon/pyreon/commit/c097b9a9ffb0b8d91f3c211db620b1fe9c57d60d), [`5156231`](https://github.com/pyreon/pyreon/commit/5156231678f3145b1ddd076722358c856f5814b2), [`ff06036`](https://github.com/pyreon/pyreon/commit/ff06036008bd292c8912fa1f3647405f4c91a78b), [`4c58f0f`](https://github.com/pyreon/pyreon/commit/4c58f0f32ec89a3bc9d4d1cb6bff965b3c51aa6a), [`0e1ae10`](https://github.com/pyreon/pyreon/commit/0e1ae10c091924d2caee552de6d376c817a2421e), [`fecb11d`](https://github.com/pyreon/pyreon/commit/fecb11d16a96a8cd4e48abeea345b5c9bb13a68a), [`3dee1bb`](https://github.com/pyreon/pyreon/commit/3dee1bbbd3636e9324a3955449d30aef4fda6a0a), [`1ca9170`](https://github.com/pyreon/pyreon/commit/1ca91706bf3b3a4417b562013a9fced3e4f6279a), [`4be985b`](https://github.com/pyreon/pyreon/commit/4be985b679af205e28821b1a44079c273d656e69), [`3ed0071`](https://github.com/pyreon/pyreon/commit/3ed0071ec5eecc3c367cc598218796a7b4426b11), [`9d2bb98`](https://github.com/pyreon/pyreon/commit/9d2bb9882194f68a88ca78e7389943c52b01f638), [`d0e366b`](https://github.com/pyreon/pyreon/commit/d0e366bc66244f37bb9180dcd87028584a96c103), [`882b47f`](https://github.com/pyreon/pyreon/commit/882b47f11568573473745bb2c1abcbe74dd8ba3b)]:
  - @pyreon/reactivity@0.62.0
  - @pyreon/core@0.62.0
  - @pyreon/ambient@0.62.0
  - @pyreon/format@0.62.0
  - @pyreon/schedule@0.62.0
  - @pyreon/time@0.62.0

## 0.61.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/ambient@0.61.1
  - @pyreon/format@0.61.1
  - @pyreon/schedule@0.61.1
  - @pyreon/time@0.61.1

## 0.61.0

### Patch Changes

- Updated dependencies [[`aa82c2c`](https://github.com/pyreon/pyreon/commit/aa82c2cececbb28a598e8cbaf513ad9751c3f0c5), [`cfc1c1d`](https://github.com/pyreon/pyreon/commit/cfc1c1d8896caa55872d00b2aaa2ea8b87456139), [`942fb3e`](https://github.com/pyreon/pyreon/commit/942fb3e3ce1cbc9b1c45866c00f8e4df2c0d2a37), [`aa82c2c`](https://github.com/pyreon/pyreon/commit/aa82c2cececbb28a598e8cbaf513ad9751c3f0c5), [`fd8650f`](https://github.com/pyreon/pyreon/commit/fd8650f36e8d20c47d9656149524dc677e93189e), [`546c830`](https://github.com/pyreon/pyreon/commit/546c83026f27de4d95f205b2dc6e7d026134fb17), [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb), [`1368482`](https://github.com/pyreon/pyreon/commit/13684823928a59ac1bba09e6bca6ae8e4659bfe5), [`b0dc728`](https://github.com/pyreon/pyreon/commit/b0dc728663d6f053527adef6cb18734bcd5418a6), [`4b84b79`](https://github.com/pyreon/pyreon/commit/4b84b7988bfe4ca365d9e00fd95961516f2b8f0f), [`21fbdbd`](https://github.com/pyreon/pyreon/commit/21fbdbde11f35f2156534afc7d5b72e372b77a02), [`26132a3`](https://github.com/pyreon/pyreon/commit/26132a3261aca8600cbdf20622c7ebbf7c1e6ed1), [`410133b`](https://github.com/pyreon/pyreon/commit/410133b0be6a7257647f6cbe2f6894fa7cc2d080)]:
  - @pyreon/core@0.61.0
  - @pyreon/reactivity@0.61.0
  - @pyreon/ambient@0.61.0
  - @pyreon/format@0.61.0
  - @pyreon/schedule@0.61.0
  - @pyreon/time@0.61.0

## 0.60.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/ambient@0.60.1
  - @pyreon/format@0.60.1
  - @pyreon/schedule@0.60.1
  - @pyreon/time@0.60.1

## 0.60.0

### Minor Changes

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - CSS variables are `--pyreon-<package>-…`, and one set colours every package

  `--pcal-…` is `--pyreon-calendar-…`, `--pcmd-…` is `--pyreon-command-…`, `--stagger-index`, `--stagger-interval`, `--kinetic-delay` and `--kinetic-leave-delay` are `--pyreon-kinetic-index`, `-interval`, `-delay` and `-leave-delay`. The codemod `one-name-per-concept` renames them in style sheets, strings and style objects of a project that uses the package. Class names are the same.

  Each variable falls back to one that the packages share: `--pyreon-bg`, `--pyreon-fg`, `--pyreon-muted`, `--pyreon-border`, `--pyreon-accent`, `--pyreon-accent-fg`, `--pyreon-radius` and `--pyreon-font`. Set them once on `:root` and the calendar, the command palette, flows, toasts and the blog follow. Toasts have variables of their own now (`--pyreon-toast-bg`, …).

  Upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-name-per-concept

### Patch Changes

- [#5595](https://github.com/pyreon/pyreon/pull/5595) [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Keyboard focus stays in the calendar when a change replaces the focused cell, in the month, week, day and year views and also inside a shadow root. The calendar no longer takes the focus back from a control your app focuses right after the change, or after it was unmounted.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One source for the active locale and time zone: `provideLocaleSource` and `useLocaleSource` in `@pyreon/core`.

  A `LocaleSource` is a set of optional, read-only accessors (`locale`, `timeZone`). The package that owns the locale provides it; every reader treats each field as optional and keeps its own default when it is absent, so each package still works alone and no package depends on a sibling. Owner-based on the client, request-scoped on a server.

  - `provideLocaleSource(source)` merges over the nearest outer source. An absent field is inherited.
  - The provided values are checked once, in core. Tags are canonical (`de_DE` reads as `de-DE`); a malformed tag, or one over 100 characters, reads as `en`, and an unknown or empty zone as `UTC`, with a development warning. `@pyreon/calendar` used to throw a `RangeError` on a bad tag.
  - `@pyreon/ambient`'s `provideLocale` and `provideTimeZone` are now providers of that source, and `locale()` and `timeZone()` read it, so `@pyreon/format`, `@pyreon/time` and `@pyreon/calendar` follow whichever package provides it. `provideLocale(string)` and `provideTimeZone(string)` no longer throw on a bad value.

  `@pyreon/calendar` captures the locale source when a calendar is created, so its range, week start and title follow the source even when read from an event handler, outside any component scope.

  Error messages of `@pyreon/ambient` and `@pyreon/format` cut a quoted bad value to 40 characters.

  Upgrade: manual — `provideLocale` and `provideTimeZone` no longer throw on a bad string, and an empty provided zone reads as `UTC` instead of the runtime's zone.

- Updated dependencies [[`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311)]:
  - @pyreon/core@0.60.0
  - @pyreon/reactivity@0.60.0
  - @pyreon/ambient@0.60.0
  - @pyreon/format@0.60.0
  - @pyreon/schedule@0.60.0
  - @pyreon/time@0.60.0

## 0.59.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/ambient@0.59.1
  - @pyreon/format@0.59.1
  - @pyreon/schedule@0.59.1
  - @pyreon/time@0.59.1

## 0.59.0

### Patch Changes

- Updated dependencies [[`2233d70`](https://github.com/pyreon/pyreon/commit/2233d70db0c76c3df95aa574b2b5af127b1828a8), [`2b1c211`](https://github.com/pyreon/pyreon/commit/2b1c211ea861d2b604481f5c98141753d4f9c487), [`d063383`](https://github.com/pyreon/pyreon/commit/d063383f22995a1843e2e06849c72551ec0c178b), [`7c227d3`](https://github.com/pyreon/pyreon/commit/7c227d3887d7dab7e1f9a812633212c82227067d), [`9caa5fb`](https://github.com/pyreon/pyreon/commit/9caa5fb482811a84d211d105fef28aa99c8f8afa)]:
  - @pyreon/core@0.59.0
  - @pyreon/reactivity@0.59.0
  - @pyreon/ambient@0.59.0
  - @pyreon/format@0.59.0
  - @pyreon/schedule@0.59.0
  - @pyreon/time@0.59.0

## 0.58.0

### Patch Changes

- Updated dependencies [[`fed23e9`](https://github.com/pyreon/pyreon/commit/fed23e95dc5bd61cfd691d14dd3bc975952b090a), [`9c521f4`](https://github.com/pyreon/pyreon/commit/9c521f401e478da69e20f4eefa5488cf0ec95c9f)]:
  - @pyreon/core@0.58.0
  - @pyreon/reactivity@0.58.0
  - @pyreon/ambient@0.58.0
  - @pyreon/format@0.58.0
  - @pyreon/schedule@0.58.0
  - @pyreon/time@0.58.0

## 0.57.0

### Patch Changes

- Updated dependencies [[`8bf9d50`](https://github.com/pyreon/pyreon/commit/8bf9d5031cfc09e0469ddb519db10a683b38b552), [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7), [`737de98`](https://github.com/pyreon/pyreon/commit/737de98f8041a6c8b68bf919a5fff31b29e6ccca)]:
  - @pyreon/core@0.57.0
  - @pyreon/reactivity@0.57.0
  - @pyreon/ambient@0.57.0
  - @pyreon/format@0.57.0
  - @pyreon/schedule@0.57.0
  - @pyreon/time@0.57.0

## 0.56.0

### Patch Changes

- [#4999](https://github.com/pyreon/pyreon/pull/4999) [`ec49bc6`](https://github.com/pyreon/pyreon/commit/ec49bc6f0e3369dcbbe9866e50a2ece90ffd4be7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The API reference now says `openingWindows` and `SpecialHours` in `@pyreon/schedule`, and `openingWindows` from `@pyreon/schedule/fp`, were added in 0.55.0, the first release that has them. Before, it said 0.53.0, which was the default for every entry. The manifests of `@pyreon/calendar`, `@pyreon/money`, `@pyreon/schedule` and `@pyreon/upload` now let an entry set its own `since` instead of always getting the package default (0.53.0, the version each package was first published at). The entries added since 0.55.0 (`applyDocumentAttrs` and `prepareDocumentAttrs` in `@pyreon/head`, `CommandError` and `palette.retry` in `@pyreon/command`, `preferredLocales` and `matchLocale` in `@pyreon/i18n`) now carry `since: 'next'`, which the Version PR replaces with the version being released.
- Updated dependencies [[`ca4cfb1`](https://github.com/pyreon/pyreon/commit/ca4cfb1e1ec5854e51da83699060d06c8e7e5387), [`d4fe919`](https://github.com/pyreon/pyreon/commit/d4fe919a8faf211d093eeff254258ff018c7b3b5), [`c871126`](https://github.com/pyreon/pyreon/commit/c8711268de71c4c32e8beb5f04307a22c1bb6dd6), [`ec49bc6`](https://github.com/pyreon/pyreon/commit/ec49bc6f0e3369dcbbe9866e50a2ece90ffd4be7), [`a33c82d`](https://github.com/pyreon/pyreon/commit/a33c82dfbe3cff179ee4c252f50ead3a570ac4ab), [`35dd3c5`](https://github.com/pyreon/pyreon/commit/35dd3c59a4c1532b216dcf620af43a852e887bcb), [`2d84f6e`](https://github.com/pyreon/pyreon/commit/2d84f6ed47caad2135ea527a548012b22d2448e4), [`6065c87`](https://github.com/pyreon/pyreon/commit/6065c87a5b48a670205c6496655665ae7679e91c), [`d23e1ea`](https://github.com/pyreon/pyreon/commit/d23e1ea735b56e7d266dcbbf90ccc331b0d415d9), [`381fe30`](https://github.com/pyreon/pyreon/commit/381fe3070225fcb81e42fcb90cf851bb8baecb55)]:
  - @pyreon/ambient@0.56.0
  - @pyreon/format@0.56.0
  - @pyreon/time@0.56.0
  - @pyreon/schedule@0.56.0
  - @pyreon/reactivity@0.56.0
  - @pyreon/core@0.56.0

## 0.55.0

### Minor Changes

- [#4811](https://github.com/pyreon/pyreon/pull/4811) [`3ac3403`](https://github.com/pyreon/pyreon/commit/3ac34038befc9fc9634f5264c9e5cbc58bb829b1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `businessHours` is now read through `@pyreon/schedule`'s `openingWindows`, so the time grid's shading and `constrainTo: 'businessHours'` agree with schedule's `isOpen` minute for minute. Breaking: a `BusinessCalendar` without `weekend` now closes Saturday and Sunday (schedule's default; it was no weekend), a holiday no longer cuts off the previous night's overnight window, and `specialHours` is honoured. A bare `WorkingHours` still opens every weekday it lists. Fixed on the way: a change ending exactly at closing time was refused by `constrainTo: 'businessHours'` (a rounding error in the minutes).

  Also breaking: `businessHours` used to be parsed leniently; it is now validated by `@pyreon/schedule`. A malformed value (a weekday key outside 1 to 7, a window list that is not an array, a time that is not a `PlainTime`, an empty window where `from` equals `to`, a holiday that is not a `PlainDate`, a holidays predicate that throws or does not return a boolean, a malformed `specialHours` entry) reports schedule's `[Pyreon]` error when the time grid is computed, and the grid does not render. Hours that open nothing are not an error and shade the whole grid closed: `{}`, `{ hours: {} }`, and a `specialHours` map with no entry or only empty lists (schedule's business-time functions throw "no hours" for the last; a view shows closed instead). A `BusinessCalendar` with neither `hours` nor `specialHours` shades nothing, as before.

- [#4882](https://github.com/pyreon/pyreon/pull/4882) [`88315c8`](https://github.com/pyreon/pyreon/commit/88315c8df8dc530d5974fb8862aa0da455e9caf3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<TimelineView>` is a proper WAI-ARIA grid. Each resource row has one gridcell per shown day under the day headers (a bar sits in the cell of the day it starts on), every row carries `aria-rowindex` (windowed rows too), and the grid has one tab stop with a roving tabindex: arrows by day and resource, Home/End, Ctrl+Home/End, PageUp/PageDown, Enter into a day's events (or selecting the day when it has none), Escape back. In a windowed list the tab stop moves to the nearest drawn row when its own row is scrolled away, and a focused row that scrolls out hands the focus to that cell instead of dropping it to the page. Up to 100 resources every row is drawn so a screen reader's reading cursor reaches them all; the new `windowed` prop (`true`, `false` or a threshold, also on `<Calendar>`) changes that. `businessHours` now mark the timeline as they shade the time grid (`data-business` on the cells, open hours drawn light), and the empty state is a row of the grid instead of a bare `<p>`. Fixes [#4848](https://github.com/pyreon/pyreon/issues/4848).

### Patch Changes

- [#4884](https://github.com/pyreon/pyreon/pull/4884) [`3af1ad0`](https://github.com/pyreon/pyreon/commit/3af1ad0d6cf1ac90588ddcdd8fdd1f600c4f2175) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `slotMove`: PageUp and PageDown now move in a one-day view. With a single column there was no week of columns to page through, so the keys clamped to the same day and did nothing; they now move seven slots up or down the day, kept inside the grid (the same seven steps a week view pages by).

- [#4858](https://github.com/pyreon/pyreon/pull/4858) [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package declares the supported Node.js floor: `"engines": { "node": ">=22" }`. 73 packages declared no `engines`, 13 said `>= 22` and the seven `@pyreon/compiler-*` binaries still said `>=18`. Node.js 22 is the floor of the support matrix (Node.js 22+, Bun 1.3+, browsers at Baseline 2024, iOS 17+, Android minSdk 26+), now stated on the stability page and in SECURITY.md; the new `check-support-matrix` gate keeps every package, the native platform floors and both documents in agreement, so a new package cannot ship without the field.

  Upgrade: manual — run on Node.js 22 or later (or Bun 1.3 or later); npm warns on an older Node.js

- Updated dependencies [[`e63f109`](https://github.com/pyreon/pyreon/commit/e63f109a145b96da6301323988bbab32fa10f8f0), [`9cd77ca`](https://github.com/pyreon/pyreon/commit/9cd77ca2f0e69b259d6f6775c077086e91ebf620), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`8485cd3`](https://github.com/pyreon/pyreon/commit/8485cd31118f1f6fe87ed7fa03f9164ebb022861), [`d7350a3`](https://github.com/pyreon/pyreon/commit/d7350a39ecee9a17dafd11d3c60330644e31dbb6), [`1a039d7`](https://github.com/pyreon/pyreon/commit/1a039d7348c4dd441ecd5f25594328bf75e21fdb), [`552188e`](https://github.com/pyreon/pyreon/commit/552188ec945af3a5e999c6776d338777bb0d7758), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`6a71c5f`](https://github.com/pyreon/pyreon/commit/6a71c5fba5a64a6ab32fc3fc023afabdf8977989), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`eb1234a`](https://github.com/pyreon/pyreon/commit/eb1234a28aca17f7c4f74f07db8aac00f8167e65), [`79c6ebb`](https://github.com/pyreon/pyreon/commit/79c6ebb9b2e7f753cbe751765b77a7376cb1197f), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`88315c8`](https://github.com/pyreon/pyreon/commit/88315c8df8dc530d5974fb8862aa0da455e9caf3), [`3ac3403`](https://github.com/pyreon/pyreon/commit/3ac34038befc9fc9634f5264c9e5cbc58bb829b1), [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d)]:
  - @pyreon/core@0.55.0
  - @pyreon/reactivity@0.55.0
  - @pyreon/format@0.55.0
  - @pyreon/ambient@0.55.0
  - @pyreon/schedule@0.55.0
  - @pyreon/time@0.55.0

## 0.54.0

### Minor Changes

- [#4738](https://github.com/pyreon/pyreon/pull/4738) [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New package `@pyreon/calendar` (Experimental): an event calendar. No drag, resize, agenda, year or timeline yet.

  - **Core (`@pyreon/calendar/core`, no DOM):** the event model (a date is an all-day event, a date-time is a wall clock in the event's own `timeZone` or floating, a number is an instant; the end is exclusive; `allDay(date, days?)`), `expandOccurrences` (recurrence and overrides through `@pyreon/schedule`), view windows with navigation and titles, month lanes (`layoutRow`, `layoutMonth`) and time-grid column packing (`packColumns`, `layoutDay`, `layoutTimeGrid`, pinned columns, per-day signatures) as pure functions with stable keys, a wall-clock time grid with defined behaviour on the 23 and 25 hour days, and the now line (`nowOffset`).
  - **`createCalendar`:** the view and the anchor date (values, or signals you own), the window and the title in the active locale and zone (`@pyreon/ambient`, `@pyreon/format`), the `month()` and `timeGrid()` view models with layouts memoised per week and per day (changing one event recomputes only the days it touches), the focused cell, a selection, `onRangeChange`, `onSelect`, `onEventClick`, and the grid keyboard (`gridMove` and `slotMove` are pure and exported for a date picker to share).
  - **Components (`@pyreon/calendar/components`, `@pyreon/calendar/styles.css`):** `<Calendar>`, `<MonthView>`, `<WeekView>`, `<DayView>`, `<CalendarToolbar>`: WAI-ARIA grids with one tab stop, events as labelled buttons ("Design review, Wednesday 18 November, 14:00 to 15:00"), today and selection marked, "+N more", an all-day row, opening-hours shading, a now line from the ambient clock, a live region for navigation, right to left, render slots and CSS hooks. Renders on the server and hydrates without a mismatch.

### Patch Changes

- [#4762](https://github.com/pyreon/pyreon/pull/4762) [`ed3a0da`](https://github.com/pyreon/pyreon/commit/ed3a0da1f1a63baee415e88d0e5be5852837e488) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `styles.css` closes its `@media print` block again. Two closing braces were lost in a merge, so the timeline's now line and its drag selection were styled only when printing, and any stylesheet bundled after the calendar's (for example `@pyreon/command/style.css`) was nested inside it: `vite build` failed with `Unknown at rule: @keyframes`. 0.53.0 shipped with this; upgrade to get the fix.
- Updated dependencies [[`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04), [`a4a2ebc`](https://github.com/pyreon/pyreon/commit/a4a2ebc7f014a7f93fc34431aef232f6e28b83ab), [`8d3ca8a`](https://github.com/pyreon/pyreon/commit/8d3ca8ad3216e33216bbc28ebbc750ecc052d6fa), [`e73349e`](https://github.com/pyreon/pyreon/commit/e73349e22a4da8491b27a3eebef7a4cc253a2e77), [`c7760f6`](https://github.com/pyreon/pyreon/commit/c7760f6801d1d73f52454729ebb5132fc2e62011), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`aede571`](https://github.com/pyreon/pyreon/commit/aede571eb489fa90250a2690102020718217b137), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`cfd192d`](https://github.com/pyreon/pyreon/commit/cfd192d363b5a4c0860ee31280c1a6d3a743d38a), [`4360a8e`](https://github.com/pyreon/pyreon/commit/4360a8ec022b24674e767ee0877ef6d8d5946a23), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`2610d24`](https://github.com/pyreon/pyreon/commit/2610d248313fb85ccd787af6d65e62e2aa56c8a9), [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757), [`956a521`](https://github.com/pyreon/pyreon/commit/956a5214e0208b883767aee1d91acefefe7c1557), [`5599585`](https://github.com/pyreon/pyreon/commit/559958524ecef0983eb604ce5628ed258d932b42), [`26815df`](https://github.com/pyreon/pyreon/commit/26815dfed810d848b28e09395d6ee171f3c10db4), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`1e1c9b7`](https://github.com/pyreon/pyreon/commit/1e1c9b7c54cb7c02d30e64e86da5d823cb3595e4), [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04), [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04), [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04), [`1d0d0b8`](https://github.com/pyreon/pyreon/commit/1d0d0b8afde33477e6e7191f6607fd029a79b33a), [`5f64d7e`](https://github.com/pyreon/pyreon/commit/5f64d7e1821eb6b7fed029a33d926a6315dcda09), [`511dd4a`](https://github.com/pyreon/pyreon/commit/511dd4acac8c673cafcc26dc9d4af88311300f98), [`5abcb2d`](https://github.com/pyreon/pyreon/commit/5abcb2d51816c8e114b0755cf761ba58a4ea8db5), [`96616a5`](https://github.com/pyreon/pyreon/commit/96616a57db3e85db9415f7cbd780f4a7a43e7ca9), [`0fc7458`](https://github.com/pyreon/pyreon/commit/0fc745886238a2ead837732f4eea6022fdd33781), [`cc39f71`](https://github.com/pyreon/pyreon/commit/cc39f7107e4c0283687f5ce2e10cd66d77468b18), [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c), [`38f7aaa`](https://github.com/pyreon/pyreon/commit/38f7aaa8ee7f73c168d66b4e53f24d7f85e62ee4), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`a48a7cb`](https://github.com/pyreon/pyreon/commit/a48a7cba1703ad1920a0835052dac2b50848fee6), [`bc6f40c`](https://github.com/pyreon/pyreon/commit/bc6f40ca8281e08f1a8f3e7cb988ad4092aadff8), [`03727ea`](https://github.com/pyreon/pyreon/commit/03727ea27fadbce6a5c0f93293757c90d2ac3ceb), [`1cd43b5`](https://github.com/pyreon/pyreon/commit/1cd43b5c6b6a3d71b671221ad292b12548f9b90e), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`87ccdb5`](https://github.com/pyreon/pyreon/commit/87ccdb56ca5247dcfbb1309c7875d65204549b0d), [`9018b4b`](https://github.com/pyreon/pyreon/commit/9018b4b2ef3fb50b6eacbdca9f9e553ad0efb541), [`3f1009e`](https://github.com/pyreon/pyreon/commit/3f1009eb66fbf6aac01a9b74c096d747bd6f5e6c), [`a6c4897`](https://github.com/pyreon/pyreon/commit/a6c48979002c0ab1b1066d63321e414814967862), [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`5fa21a9`](https://github.com/pyreon/pyreon/commit/5fa21a95219b8714ed9648a1790a619f6cfa8092), [`112ac72`](https://github.com/pyreon/pyreon/commit/112ac7231dd464b99ddefb7eb23b305b5151da90), [`2655fa3`](https://github.com/pyreon/pyreon/commit/2655fa3b4a29943b5c3f83dd6516eeeb3f26ec67), [`c655989`](https://github.com/pyreon/pyreon/commit/c6559893e81150811adf41052b550d58e196d43a), [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04), [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04), [`c1f21cc`](https://github.com/pyreon/pyreon/commit/c1f21cca9d17b2563fa847907e0019fc4e6425d2), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3)]:
  - @pyreon/ambient@0.54.0
  - @pyreon/core@0.54.0
  - @pyreon/reactivity@0.54.0
  - @pyreon/format@0.54.0
  - @pyreon/schedule@0.54.0
  - @pyreon/time@0.54.0

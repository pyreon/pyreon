# @pyreon/primitives

## 0.64.0

### Patch Changes

- [#5910](https://github.com/pyreon/pyreon/pull/5910) [`5ef8d65`](https://github.com/pyreon/pyreon/commit/5ef8d65a2395fca96812f4fa9e6ab738ef32bdc4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `openUrl` can open another app through its own scheme

  `useLinking().openUrl` opens `http:`, `https:`, `mailto:`, `tel:` and `sms:` URLs. One call can now name more schemes:

  ```ts
  const { openUrl } = useLinking()

  openUrl('myapp://orders/42', { schemes: ['myapp'] })
  ```

  - The names count for that call only. Write them without the colon; upper and lower case do not matter.
  - The web, iOS and Android give the same result.
  - `javascript:`, `data:`, `file:`, `content:` and `intent:` URLs are never opened, even when a call names them.
  - The type of the options is exported as `PyreonOpenUrlOptions`.

  **Native compiler**

  - A plugin can declare a method parameter that a call may leave out: `optional: true` in `methodParams`.
  - `useLinking().openUrl(url)` in one expression is now a compile error that says what to write. Before, it gave code that did not build. Keep `const linking = useLinking()` in the component and call `linking.openUrl(url)`. The hint for `<Link external>` now says so too.

- Updated dependencies [[`a14f918`](https://github.com/pyreon/pyreon/commit/a14f91818febd7974a692a267b5abef4b9ebeb15), [`5ef8d65`](https://github.com/pyreon/pyreon/commit/5ef8d65a2395fca96812f4fa9e6ab738ef32bdc4)]:
  - @pyreon/core@0.64.0
  - @pyreon/native-compiler@0.64.0
  - @pyreon/reactivity@0.64.0

## 0.63.0

### Patch Changes

- Updated dependencies [[`bb909d5`](https://github.com/pyreon/pyreon/commit/bb909d5fd98e41dcfe2cfdf7b3333205b9d45b3a), [`5058f63`](https://github.com/pyreon/pyreon/commit/5058f639e4f6b68e6039e67227a3d88701960776), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`e095a6c`](https://github.com/pyreon/pyreon/commit/e095a6c3e420b57bc3696b3e7a9cfc912caafb25), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`ec87c46`](https://github.com/pyreon/pyreon/commit/ec87c46d22b0f5e96729f093e77b7942c430d80e), [`dd3c197`](https://github.com/pyreon/pyreon/commit/dd3c1974fc4cb162f91686d1ff67de21c0b84964), [`55bdc58`](https://github.com/pyreon/pyreon/commit/55bdc58e5d9b70ef207794de37d3feec28b413d0), [`8d6f15f`](https://github.com/pyreon/pyreon/commit/8d6f15fee62202a227306e2406d484f298ef26d8)]:
  - @pyreon/core@0.63.0
  - @pyreon/native-compiler@0.63.0
  - @pyreon/reactivity@0.63.0

## 0.62.0

### Patch Changes

- [#5796](https://github.com/pyreon/pyreon/pull/5796) [`b9c0d27`](https://github.com/pyreon/pyreon/commit/b9c0d270893c2922aa5ceb6fc5bcc9fab4f3ceb7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - On the web, every prop of every primitive follows a signal: `<Button disabled={busy()}>`, `<Text color={…}>`, `<Stack gap={…}>`, `<Field placeholder={…}>`, `<Image src={…}>`, and also `id`, `class`, `style`, `data-*`, `aria-*` and `accessibility*`. The element stays, with its focus and its content. Before, most of them kept the value they had when the primitive appeared.

  A control that becomes disabled stops at once, and one that starts disabled works as soon as it no longer is: `<Button>` and `<Press>` ask `disabled` at the moment of the press.

  - A change of `level` on `<Heading>` or of `multiline` on `<Field>` draws a new element.
  - The timing, the easing and the `name` of a `<Transition>` count from the next animation. After an animation the element has the `opacity` and `transform` again that the app gave it.
  - `onPress` of a `<Button>` is called without an argument, as its type says and as on iOS and Android.
  - `<Image src={photo() ?? ''} …>` waits for its source: there is no `src` attribute until there is one. For a `<Video>` or an `<Audio>`, show the player when there is a source: `<Show when={() => clip()}>{() => <Video src={clip()!} />}</Show>`.
  - A `<Press>` that is removed during a long press no longer calls `onLongPress`.

  Upgrade: a handler that read the click event from `onPress` of a `<Button>`, against its type, gets nothing now. Use a plain `<button onClick={…}>` where you need the event.

- Updated dependencies [[`c097b9a`](https://github.com/pyreon/pyreon/commit/c097b9a9ffb0b8d91f3c211db620b1fe9c57d60d), [`5156231`](https://github.com/pyreon/pyreon/commit/5156231678f3145b1ddd076722358c856f5814b2), [`ff06036`](https://github.com/pyreon/pyreon/commit/ff06036008bd292c8912fa1f3647405f4c91a78b), [`4c58f0f`](https://github.com/pyreon/pyreon/commit/4c58f0f32ec89a3bc9d4d1cb6bff965b3c51aa6a), [`dbfa997`](https://github.com/pyreon/pyreon/commit/dbfa9970d72d336364d97f51f4edd34703d83c55), [`0e1ae10`](https://github.com/pyreon/pyreon/commit/0e1ae10c091924d2caee552de6d376c817a2421e), [`fecb11d`](https://github.com/pyreon/pyreon/commit/fecb11d16a96a8cd4e48abeea345b5c9bb13a68a), [`3dee1bb`](https://github.com/pyreon/pyreon/commit/3dee1bbbd3636e9324a3955449d30aef4fda6a0a), [`1ca9170`](https://github.com/pyreon/pyreon/commit/1ca91706bf3b3a4417b562013a9fced3e4f6279a), [`e085862`](https://github.com/pyreon/pyreon/commit/e085862cb31cfbc41e43d0a77f21bc5092ca560f), [`188a76a`](https://github.com/pyreon/pyreon/commit/188a76adcbdec8a9ae71cfc17dec57e1f47c17a4), [`c4ced1d`](https://github.com/pyreon/pyreon/commit/c4ced1d69af5341f2bf9e3b30a1aaf657f34b7ac), [`8434418`](https://github.com/pyreon/pyreon/commit/8434418b713ac4eaf717e70ac3bb96a03be0ca79), [`81b04c8`](https://github.com/pyreon/pyreon/commit/81b04c82bf6581d0da5018964aecbcd03b1634fe), [`4be985b`](https://github.com/pyreon/pyreon/commit/4be985b679af205e28821b1a44079c273d656e69), [`3ed0071`](https://github.com/pyreon/pyreon/commit/3ed0071ec5eecc3c367cc598218796a7b4426b11), [`9d2bb98`](https://github.com/pyreon/pyreon/commit/9d2bb9882194f68a88ca78e7389943c52b01f638), [`d0e366b`](https://github.com/pyreon/pyreon/commit/d0e366bc66244f37bb9180dcd87028584a96c103), [`882b47f`](https://github.com/pyreon/pyreon/commit/882b47f11568573473745bb2c1abcbe74dd8ba3b)]:
  - @pyreon/reactivity@0.62.0
  - @pyreon/core@0.62.0
  - @pyreon/native-compiler@0.62.0

## 0.61.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.61.1

## 0.61.0

### Patch Changes

- Updated dependencies [[`aa82c2c`](https://github.com/pyreon/pyreon/commit/aa82c2cececbb28a598e8cbaf513ad9751c3f0c5), [`cfc1c1d`](https://github.com/pyreon/pyreon/commit/cfc1c1d8896caa55872d00b2aaa2ea8b87456139), [`942fb3e`](https://github.com/pyreon/pyreon/commit/942fb3e3ce1cbc9b1c45866c00f8e4df2c0d2a37), [`aa82c2c`](https://github.com/pyreon/pyreon/commit/aa82c2cececbb28a598e8cbaf513ad9751c3f0c5), [`c362fe6`](https://github.com/pyreon/pyreon/commit/c362fe66f231eb99df5f86a403e313c1781a7486), [`fd8650f`](https://github.com/pyreon/pyreon/commit/fd8650f36e8d20c47d9656149524dc677e93189e), [`ebb8809`](https://github.com/pyreon/pyreon/commit/ebb88094f0c0808a625e1e7a5059936e919af5bc), [`546c830`](https://github.com/pyreon/pyreon/commit/546c83026f27de4d95f205b2dc6e7d026134fb17), [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb), [`931234b`](https://github.com/pyreon/pyreon/commit/931234b60a4a578f3ef607f91f1419c0a844d761), [`1368482`](https://github.com/pyreon/pyreon/commit/13684823928a59ac1bba09e6bca6ae8e4659bfe5), [`b0dc728`](https://github.com/pyreon/pyreon/commit/b0dc728663d6f053527adef6cb18734bcd5418a6), [`4b84b79`](https://github.com/pyreon/pyreon/commit/4b84b7988bfe4ca365d9e00fd95961516f2b8f0f), [`21fbdbd`](https://github.com/pyreon/pyreon/commit/21fbdbde11f35f2156534afc7d5b72e372b77a02), [`26132a3`](https://github.com/pyreon/pyreon/commit/26132a3261aca8600cbdf20622c7ebbf7c1e6ed1), [`410133b`](https://github.com/pyreon/pyreon/commit/410133b0be6a7257647f6cbe2f6894fa7cc2d080)]:
  - @pyreon/core@0.61.0
  - @pyreon/reactivity@0.61.0
  - @pyreon/native-compiler@0.61.0

## 0.60.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.60.1

## 0.60.0

### Minor Changes

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One name per concept: a type has one name and one package

  `ThemeMode` and `ChartThemeMode` are `ColorMode`, `ThemeModeInput` is `ColorModeInput` (both from `@pyreon/core`). `SignalLike` is `Signal`, `ValueOrSignal` is `MaybeAccessor`, and `ReactiveSource`, `ReadableSignal` and form's `Accessor` are `ReadonlySignal` (all from `@pyreon/reactivity`). `TableColumn` of `@pyreon/document` is `DocTableColumn`.

  The `signal` option of the code and rich text editors still accepts an object with only `()` and `set`.

  The codemod `one-name-per-concept` moves the imports.

  Upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-name-per-concept

### Patch Changes

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A tab of `<Tabs>` can come and go on the web: `{admin() ? <Tab value="admin" label="Admin">…</Tab> : null}` between other tabs stayed as it was on the first render.

  A tab is known by its `value`. The other tabs keep their button, focus, panel and typed text, and the arrow keys go through the tabs that are there. When the selected tab goes, no tab is selected until your `value` names one, and the first tab stays reachable by keyboard. When it comes back, its panel is new. A tab that is replaced at once by another one with the same `value` keeps its first label and content. A label that reads a signal follows it.

  Two tabs with the same `value` now count as one, as they already do on iOS and Android. There nothing changes: the tab bar is built when the app is compiled.

- Updated dependencies [[`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311)]:
  - @pyreon/core@0.60.0
  - @pyreon/reactivity@0.60.0
  - @pyreon/native-compiler@0.60.0

## 0.59.1

### Patch Changes

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useLinking().openUrl` opens the same URLs on the web, iOS and Android: `http:`, `https:`, `mailto:`, `tel:` and `sms:`. Any other scheme, such as another app's own (`myapp://…`), is refused with a warning. On Android, `openUrl` returns `false` when the system cannot open the URL, and a link in a `<WebView>` page that cannot be opened is logged.

  On Android, `usePush` receives broadcasts from the app itself on every API level, and logs a failed registration.

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The URL guard decides on the string that is written. A URL attribute (`href`, `src`, `action`, `formaction`, `data`, `poster`, `cite`, `xlink:href`) is converted to a string once, the guard decides on that string, and that string is written. `h()` and compiled templates in the browser, both server renderers, `@pyreon/head`, react-compat's resource hints, `<WebView>` when its `reloadKey` changes, and zero's `<Script>` all use the same function. A refused URL means no attribute, on the first render and on an update, in the browser as on the server. zero's `<Script>` reports a refused `src`, which includes every `data:` URL, through `onError` and loads nothing; inline code goes into its `children`. A `TrustedScriptURL` with an allowed text is written as the object it is.

  A URL constant in JSX is checked by the same guard in the browser as on the server, and a compile-time `vbscript:` URL is treated like `javascript:`.

  Event-handler attribute names are recognised in any case, so `ONLOAD` is treated like `onload`. Such a name is left out in the browser as it is on the server, with any value, and a function under it is not called (use `onClick`). A name that is not a handler, such as `once`, is still an ordinary attribute.

  A camelCase handler behind a getter (`get onClick()`) is attached as a listener and runs on the event. It is no longer called at mount.

  `protocol`, `host`, `hash` and the other parts of a link's URL are plain attributes on `<a>` and `<area>`, as the server writes them. `outerHTML` and `outerText` are not props: they replace the element itself, so no renderer writes them, from JSX or from a spread. In development the browser logs a warning that names the props for content.

  A sanitizer registered with `setSanitizer()` is used by the `innerHTML` prop in every browser.

  `@pyreon/head` writes the same attributes in the browser as on the server: `true` is an empty attribute, and `false`, `null`, `undefined` and a refused URL mean no attribute, also on a tag that already has it.

  `@pyreon/primitives` and `@pyreon/zero` need the exact `@pyreon/core` version they are released with, as `@pyreon/runtime-dom` does. Update the `@pyreon/*` packages together.

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A plain object is text, whatever its keys are. Only JSX and `h()` create a VNode.

  What they create carries a mark (`$$pyreon`), which `{ ...vnode }` keeps. Every other object renders as text on the client, on the server and in hydration. In development, the first one with the keys of a VNode logs a warning that says how to build a VNode.

  **Update all `@pyreon/*` packages together:** a 0.59.0 renderer or compat package next to a 0.59.1 core shows some JSX as text.

  What to change in your code:

  - **A VNode built by hand is a type error now.** The `VNode` type requires the mark, so `const v: VNode = { type: 'b', props: {}, children: [], key: null }` does not compile. Write `<b />` or `h('b', null)`.
  - **JSX does not survive `JSON.stringify`.** Send data and create the JSX where you render it. That includes JSX returned from a route loader, which reaches the browser as JSON; a development warning on the server names the route and the field.
  - **`structuredClone` of a VNode throws.** Clone the data instead.
  - **Island props:** elements and fragments in a prop of an `island()` still work, and now have their own encoding. A component element there, and any JSX in the props of a `serverIsland()`, becomes `null` with a development error.
  - **Store state:** a field with JSX that still holds the value of the store's setup is not sent, so the browser keeps its own. Once the server wrote the field, it is sent with `null` in the place of the JSX. Both log a development warning. Keep the data in the store and create the JSX where you render it.
  - **JSX in state is one value.** `reconcile()`, `deepPatch()`, `merge()` of `@pyreon/ui-core` and Solid's `setStore()` replace it as a whole instead of merging into it.
  - `isValidElement` of `@pyreon/react-compat` and `@pyreon/preact-compat` returns `false` for a plain object, as in React and Preact, and their `cloneElement` returns anything that is not an element as it is.
  - `isDocNode` of `@pyreon/document` accepts a parsed document tree whose nodes have a `key`.

- Updated dependencies [[`b66aad3`](https://github.com/pyreon/pyreon/commit/b66aad3cadccd89ada4f2bee2fb810742a258f3b), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219)]:
  - @pyreon/core@0.59.1

## 0.59.0

### Minor Changes

- [#5250](https://github.com/pyreon/pyreon/pull/5250) [`5496833`](https://github.com/pyreon/pyreon/commit/54968335ab2d5a4f7ba320e08433d4fba43a3bd9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An app that imports only `@pyreon/primitives` now builds `<WebView>`, `<Video>` and `<Audio>` on iOS and Android. Those primitives lower to `PyreonWebView`, `PyreonVideoPlayer` and `PyreonAudioPlayer`, which used to ship in `@pyreon/hooks`, a package such an app does not install, so the build failed with "cannot find 'PyreonWebView' in scope".

  `@pyreon/primitives` now ships those hosts itself, and each one is compiled only into an app that uses it: `native/swift-webview` and `native/kotlin-webview-host` for `<WebView>` (and the Flow, Code and RichText web views), `native/swift-audio` and `native/kotlin-audio` for `<Audio>`, `native/swift-video` and `native/kotlin-video` for `<Video>`. The `androidx.webkit` document-start opt-in moved with them. An app that renders only text and layout compiles exactly the same Swift and Kotlin files as before. `@pyreon/primitives` does not depend on `@pyreon/hooks`, so a primitives app does not compile the hooks native code (Bluetooth, location, purchases and the rest) either.

  **Breaking: `@pyreon/hooks` no longer ships these sources.** Migration:

  - An app that wires native sources BY PATH (an Xcode `project.yml` source list or a Gradle `srcDir` list, as the native examples in this repo do) must add the new `@pyreon/primitives` dirs for what it uses: `native/swift-webview` + `native/kotlin-webview-host` + `native/kotlin-webview` for `<WebView>` (and Flow, Code and RichText web views), `native/swift-audio` + `native/kotlin-audio` for `<Audio>`, `native/swift-video` + `native/kotlin-video` for `<Video>`. Drop `@pyreon/hooks/native/kotlin-webview`, which no longer exists. Without this the build fails with "cannot find 'PyreonWebView' in scope" (Swift) or "unresolved reference 'PyreonWebView'" (Kotlin).
  - Upgrade `@pyreon/hooks`, `@pyreon/primitives` and `@pyreon/native-cli` together. The Swift hosts are wired through the new `swiftOptIn`, which an older `pyreon-native` does not read, and an older `@pyreon/primitives` ships no hosts at all.
  - An app built with `pyreon-native wire` (the `create-multiplatform` scaffold) needs no change beyond the upgrade. An app that added `@pyreon/hooks` only to make a WebView, Video or Audio build can remove it.
  - The Swift and Kotlin type names (`PyreonWebView`, `PyreonVideoPlayer`, `PyreonAudioPlayer`, the `com.pyreon.runtime` package) are unchanged; only the package and directory that ship them moved.

  `@pyreon/native-cli`: a package can declare use-gated Swift with `pyreon.native.swiftOptIn` (`{ dir, whenUses, module? }`), the Swift counterpart of `kotlinOptIn`. `pyreon-native wire` and `pyreon-native check --typecheck` include such a dir only when the app source uses one of its `whenUses` names, and `check --typecheck` now resolves co-located Swift through the same walk as `wire`, so it also finds sources that a dependency brings.

### Patch Changes

- Updated dependencies [[`2233d70`](https://github.com/pyreon/pyreon/commit/2233d70db0c76c3df95aa574b2b5af127b1828a8), [`9e86e60`](https://github.com/pyreon/pyreon/commit/9e86e60c23cc3c87457a2179b3c9ddd0a4a13beb), [`f95cfd4`](https://github.com/pyreon/pyreon/commit/f95cfd47dc190b545ece2d929fd7849ac590b13d), [`664d884`](https://github.com/pyreon/pyreon/commit/664d8848fd716f1f544df4fffe9de4e2a64e03be), [`6878e9c`](https://github.com/pyreon/pyreon/commit/6878e9c9239a1d334e11ff5e0bc2577952121be0), [`2b1c211`](https://github.com/pyreon/pyreon/commit/2b1c211ea861d2b604481f5c98141753d4f9c487), [`d063383`](https://github.com/pyreon/pyreon/commit/d063383f22995a1843e2e06849c72551ec0c178b), [`7c227d3`](https://github.com/pyreon/pyreon/commit/7c227d3887d7dab7e1f9a812633212c82227067d), [`9caa5fb`](https://github.com/pyreon/pyreon/commit/9caa5fb482811a84d211d105fef28aa99c8f8afa)]:
  - @pyreon/core@0.59.0
  - @pyreon/native-compiler@0.59.0
  - @pyreon/reactivity@0.59.0

## 0.58.0

### Patch Changes

- Updated dependencies [[`4292712`](https://github.com/pyreon/pyreon/commit/42927127fe10845741932718d2985ba11ad267bf), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`63148ad`](https://github.com/pyreon/pyreon/commit/63148ad3308c847ff7796d8d093c32b481277b0f), [`4198104`](https://github.com/pyreon/pyreon/commit/4198104d9c4bed93c03394441c6cfde0a5da2d90), [`fed23e9`](https://github.com/pyreon/pyreon/commit/fed23e95dc5bd61cfd691d14dd3bc975952b090a), [`9c521f4`](https://github.com/pyreon/pyreon/commit/9c521f401e478da69e20f4eefa5488cf0ec95c9f)]:
  - @pyreon/native-compiler@0.58.0
  - @pyreon/core@0.58.0
  - @pyreon/reactivity@0.58.0

## 0.57.0

### Patch Changes

- Updated dependencies [[`8bf9d50`](https://github.com/pyreon/pyreon/commit/8bf9d5031cfc09e0469ddb519db10a683b38b552), [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7), [`26cdee8`](https://github.com/pyreon/pyreon/commit/26cdee8544127fd5d0e0db8a13c8030807a5d335), [`4392a2f`](https://github.com/pyreon/pyreon/commit/4392a2f0b58838c20db83b9cce5f1e6610252b07), [`737de98`](https://github.com/pyreon/pyreon/commit/737de98f8041a6c8b68bf919a5fff31b29e6ccca)]:
  - @pyreon/core@0.57.0
  - @pyreon/reactivity@0.57.0
  - @pyreon/native-compiler@0.57.0

## 0.56.0

### Patch Changes

- [#4957](https://github.com/pyreon/pyreon/pull/4957) [`f1f1bd7`](https://github.com/pyreon/pyreon/commit/f1f1bd739e7841592a90cf3e617c40c85e143f59) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<WebView>` downloads a `blob:` export on Android under a page Content-Security-Policy of `connect-src 'self'`, and a download that cannot be saved is never silent. The Android host used to read a `blob:` URL with `fetch` from inside the page, which that policy refuses (`blob:` is its own scheme), so the download was dropped with only a log line. The host's page script now keeps the Blob the page passes to `URL.createObjectURL` (until the page revokes it, at most 32 Blobs and 256 MB, oldest first) and reads it with `FileReader`, which no CSP directive governs; a `data:` URL is decoded by the host instead of being fetched by the page (its `#fragment` dropped first, as the Fetch standard does). A blob URL the host does not hold (minted before its script reached the page, in another frame or a worker, or evicted) still has to be fetched; under such a policy that fails and the reason says so.

  New `onDownloadError` prop (native; ignored on the web, where the browser downloads from the `<iframe>` with its own UI): every download the host allowed that then fails, on Android and iOS, calls it with `{ url, filename, message, reason }`, `reason` being `'csp'`, `'unreadable'`, `'too-large'`, `'fetch'`, `'storage'`, `'save'` or `'navigated'`. On Android that includes an `http(s)` download that fails after `DownloadManager` queued it (a 404, the network, a full disk), which the host now watches to its end. Without the prop the failure is still logged as a `[Pyreon] <WebView>` warning. `onError` is unchanged: it reports only the page's own load outcome. Dismissing the share sheet or the "save as" picker is not an error.

- [#4962](https://github.com/pyreon/pyreon/pull/4962) [`b655e66`](https://github.com/pyreon/pyreon/commit/b655e6682beba269aec68185456575de74cb6dc4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<WebView>`: `window.pyreonPostMessage` now exists before the hosted page's first script, so a page that checks for it while it starts finds it on every load ([#4958](https://github.com/pyreon/pyreon/issues/4958)).

  - Android defined it with `evaluateJavascript` from `onPageStarted`, which races the new document's scripts: some loads had no bridge at startup and the page's startup messages were lost. The host now registers it with androidx.webkit's `WebViewCompat.addDocumentStartJavaScript` before each load it starts, kept to the main frame of the load's origin as before. A message the page posts before the host has seen the page start is held and delivered once it has; a message from a page the host has replaced (for example from its `pagehide` handler) is dropped.
  - **No existing build changes.** androidx.webkit is a use-gated, degradable opt-in: `pyreon-native wire` adds the `native/kotlin-webview` sources, `androidx.webkit:webkit:1.18.0` and an R8 keep rule (through `pyreon-native.dependencies` and `pyreon-native-rules.pro`) only to an app whose source uses `<WebView>` (an import, a JSX element or a call, not a word in a comment or string), and only when its app module will have the artifact. An app module from create-multiplatform 0.54 or earlier, which does not read `pyreon-native.dependencies`, keeps building exactly as before: `wire` leaves the sources out, exits 0, and prints a warning with the lines that bring the document-start bridge in (`implementation("androidx.webkit:webkit:1.18.0")` in `dependencies { }`, `proguardFile("pyreon-native-rules.pro")` in the release build type; androidx.webkit 1.18 needs compileSdk 33 and minSdk 24, which every create-multiplatform app exceeds). Without them the bridge is defined after the page started and announced with `pyreonready`.
  - `pyreon-native wire` decides whether an opt-in capability is used from the app's code (oxc parse), not from the word appearing anywhere in `src/`. A Gradle artifact the app module declares itself now counts as present.
  - The web host defined it on the iframe's `load` event, after every script of the page. An `html` page now gets it from a script inserted at the start of its `srcdoc` (after the doctype), so the iframe's `srcdoc` attribute is no longer equal to the `html` prop. Under an app Content-Security-Policy without `'unsafe-inline'` that script is blocked like the page's own inline scripts; the bridge then arrives on load and is announced with `pyreonready`.
  - Where it can only appear after the page started, every host dispatches a `pyreonready` window event when it does. A page uses the bridge if it is a function and otherwise waits for that event. iOS, which always had the bridge at document start, dispatches it too.
  - `connectWebHost().emit` (and the host-group calls) queue messages until the bridge exists (the last 256) and send them in order on `pyreonready`, or, for a host from before that event, on the page's DOMContentLoaded / load or the next `emit`. The new `onReady(callback)` runs `callback` right after. `WEB_HOST_READY_EVENT` exports the event name.

- Updated dependencies [[`0763c38`](https://github.com/pyreon/pyreon/commit/0763c388e6ac6f4b6771203b6fa351b74c199da4), [`6f525d2`](https://github.com/pyreon/pyreon/commit/6f525d2284070642a7c76269c02b3019a60c5449), [`e64af0f`](https://github.com/pyreon/pyreon/commit/e64af0f6dc3782c0aeb7f3ce5c4b081d9e985b27), [`f8f51f1`](https://github.com/pyreon/pyreon/commit/f8f51f1669bba39bc03d9c25805693e12cfa3a96), [`8825253`](https://github.com/pyreon/pyreon/commit/88252536024077e7395434100320b85a711f1d9a), [`88aaa2e`](https://github.com/pyreon/pyreon/commit/88aaa2e1cad0d5e7d843cfa9dc2650ebf0b7dc6d), [`58f6e62`](https://github.com/pyreon/pyreon/commit/58f6e62c86b05b1723e358347855ef4d12c0343c), [`49e84f9`](https://github.com/pyreon/pyreon/commit/49e84f98ccb6e91e1fb2b876b5ea137370b42b1e), [`04e504c`](https://github.com/pyreon/pyreon/commit/04e504ce46eaec3c217dfd409e13ed835bdc1669), [`a33c82d`](https://github.com/pyreon/pyreon/commit/a33c82dfbe3cff179ee4c252f50ead3a570ac4ab), [`35dd3c5`](https://github.com/pyreon/pyreon/commit/35dd3c59a4c1532b216dcf620af43a852e887bcb), [`639ef85`](https://github.com/pyreon/pyreon/commit/639ef85dc77e559481ea44b1f91fab105e7fdabd), [`6065c87`](https://github.com/pyreon/pyreon/commit/6065c87a5b48a670205c6496655665ae7679e91c), [`f1f1bd7`](https://github.com/pyreon/pyreon/commit/f1f1bd739e7841592a90cf3e617c40c85e143f59), [`381fe30`](https://github.com/pyreon/pyreon/commit/381fe3070225fcb81e42fcb90cf851bb8baecb55)]:
  - @pyreon/native-compiler@0.56.0
  - @pyreon/reactivity@0.56.0
  - @pyreon/core@0.56.0

## 0.55.0

### Minor Changes

- [#4801](https://github.com/pyreon/pyreon/pull/4801) [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404) Thanks [@vitbokisch](https://github.com/vitbokisch)! - BREAKING: `_`-prefixed test and internal helpers are no longer exported from the public entries. Each of these packages now has an `./internal` subpath that holds them. `./internal` is not public API and carries no semver promise (see "What counts as public API" on the stability page).

  Moved exports, with their new specifier:

  - `@pyreon/primitives`: `_resetNativeModules` → `@pyreon/primitives/internal`
  - `@pyreon/solid-compat`: `_STORE_SIGNAL_CACHE` → `@pyreon/solid-compat/internal`
  - `@pyreon/vite-plugin`: `_collectImportedNames`, `_compatAliasTable`, `_computeLineStarts`, `_extractBalancedArgs`, `_getCompatTarget`, `_handleSsrRequest`, `_isPyreonWorkspaceFile`, `_isTruthyEnv`, `_isUnaliasedFrameworkImport`, `_maskComments`, `_maskCommentsAndStrings`, `_maskStringsAndComments`, `_offsetToLineCol`, `_reactiveCalleeStarts`, `_requestUrlFromTarget`, `_skipStringLiteral`, `_unaliasedImportWarning` → `@pyreon/vite-plugin/internal`
  - `@pyreon/lint`: `_workerEntry` → `@pyreon/lint/internal` (the parallel driver still finds its worker through the `./lint-worker` export)
  - `@pyreon/store`: `__clearStoreHydrationForTesting` → `@pyreon/store/internal`
  - `@pyreon/store/devtools`: `_notifyChange` → `@pyreon/store/internal`
  - `@pyreon/i18n/devtools`: `_resetDevtools` → `@pyreon/i18n/internal`
  - `@pyreon/state-tree/devtools`: `_resetDevtools` → `@pyreon/state-tree/internal`
  - `@pyreon/command`: `_resetDefaultCommands` → `@pyreon/command/internal`
  - `@pyreon/http/server`: `_resetRequestSource` → `@pyreon/http/internal`
  - `@pyreon/http/json`: `_setSourceTextSupport` → `@pyreon/http/internal`
  - `@pyreon/storage`: `_resetDBCache`, `_resetRegistry`, `_resetStorageListener` → `@pyreon/storage/internal`
  - `@pyreon/document`: `_resetRenderers` → `@pyreon/document/internal`
  - `@pyreon/hotkeys`: `_resetHotkeys` → `@pyreon/hotkeys/internal`
  - `@pyreon/toast`: `_reset`, `_toasts` → `@pyreon/toast/internal`. App code that read `_toasts()` uses the new public `toast.list()` (a reactive, read-only view of the live queue); the codemod does not rewrite `_toasts`, so the type checker points at each use. In tests, use `clearToasts`, `getToasts`, `expectToast` and `findToast` from `@pyreon/testing/toast`.
  - `@pyreon/ambient/testing`: `_fireAll`, `_tickerStats` → `@pyreon/ambient/internal`

  `@pyreon/ambient/testing` stays the supported test kit, and its two documented hooks lose the underscore: `_resetClockState` → `resetClockState` and `_resetLocaleState` → `resetLocaleState`, both still from `@pyreon/ambient/testing`. This is a clean rename with no alias: rename the imports and calls by hand (the codemod does not).

  `@pyreon/testing/toast` now reads the toast store through `@pyreon/toast/internal`; its own API is unchanged. `@pyreon/format` follows the ambient rename internally; its API is unchanged.

  `@pyreon/toast` gains `toast.list()`, a reactive read of the live toast queue (`readonly Readonly<Toast>[]`, oldest first), documented in the README and manifest.

  Upgrade: codemod internal-exports-subpath

- [#4886](https://github.com/pyreon/pyreon/pull/4886) [`990d518`](https://github.com/pyreon/pyreon/commit/990d518ae59a070d69c460f6f9fc73b1e2f19bd7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<WebView>` reports how its page loaded, can retry, and lets a full-screen web view go back in its own history ([#4827](https://github.com/pyreon/pyreon/issues/4827), [#4829](https://github.com/pyreon/pyreon/issues/4829)).

  - `onLoad` runs each time the main frame finishes loading a document (iOS `didFinish`, Android `onPageFinished`, the web `<iframe>`'s `load` event).
  - `onError(error: WebViewError)` runs when the main frame fails to load, on iOS and Android: `kind: 'load'` (offline, DNS, refused, TLS), `'http'` (a status of 400 or more; `code` is the status) or `'crash'` (the content process kept dying and the host stopped reloading it). A failed image or XHR and a cancelled navigation are not reported. The web never calls it, because a browser does not tell the parent document that an `<iframe>` failed.
  - A changed `reloadKey` loads `html` / `src` again on every target. Setting the same `src` again is not a change, so this is how a failed page is retried.
  - `backNavigation` (native) sends Android system Back into the page's history while it has one (a `BackHandler` enabled only while `canGoBack()`, so at the first page Back still pops the route or finishes the activity) and turns on iOS `allowsBackForwardNavigationGestures`. It defaults to `true` for a `grow` view and `false` otherwise.

  - A new `html`, `src` or `reloadKey` starts a new history (Android clears it when the new page commits; iOS creates a new WKWebView), so Back never returns to a page the app replaced. `onLoad` runs once per document on both platforms (not for an in-page `#hash` or `pushState` navigation), and iOS no longer reports WebKit 204 (a media URL handed to the player) as an error.
  - iOS loads `html` with `loadSimulatedRequest` at the same bundle `file://` URL instead of `loadHTMLString`. WebKit gives a document loaded from a string no history for its in-page navigations (a followed `#two` link replaced the only entry, so `canGoBack` stayed false), so the edge swipe had nothing to go back to in an `html` page. Android's `loadDataWithBaseURL` already kept that history.
  - `WebViewError` is declared in both native runtimes (an alias of `PyreonWebViewError`), so a named handler annotated with it compiles.

  `@pyreon/native-runtime-kotlin`: content that `<Tabs>` and `<Split>` keep composed while hidden no longer receives system Back. A hidden tab's web view, or its split view's handler, used to take Back from the visible tab's route stack. The hidden content gets both a detached `OnBackPressedDispatcher` and a disabled child `NavigationEventDispatcher`, because since activity-compose 1.12 `BackHandler` registers with the navigation-event dispatcher.

  Behaviour change: a `<WebView grow>` now takes Android Back and the iOS edge swipe for its page history by default. Pass `backNavigation={false}` to keep the old behaviour.

  `PyreonWebView` (Swift and Kotlin) gains the `onLoad`, `onError`, `reloadKey` and `backNavigation` parameters, all optional and after `onDownload` / `saveDownloads`, and the `PyreonWebViewError` type. On iOS a main-frame response with a status of 400 or more is reported as `kind: 'http'` and is never treated as a download.

- [#4880](https://github.com/pyreon/pyreon/pull/4880) [`d4da414`](https://github.com/pyreon/pyreon/commit/d4da41457864545b2ed5b810bfd573dd2086ef39) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<WebView>` handles downloads on iOS and Android. Before, both native hosts dropped them silently: an `<a download>` link (including the `blob:` / `data:` URL a page builds for an export), a `Content-Disposition: attachment` response and a file type the engine cannot display all did nothing.

  Two new props:

  - `onDownload={(d) => …}` receives `{ url, filename, mimeType }` (`WebViewDownload`) once the download is ready to hand to the user (a download that cannot be fetched or read is not reported). The file name comes from the link's `download` attribute, the `Content-Disposition` header or the URL, reduced to one safe path component of at most 255 UTF-8 bytes with bidi controls removed.
  - `saveDownloads` (default `true`, a literal) saves the file where the user can find it. On iOS that is a `WKDownload` followed by the share sheet (Save to Files, AirDrop, …). On Android an `http(s)` URL goes to `DownloadManager` with its notification and the page's cookies (sent only to the page's own origin; redirects are resolved first), and a `blob:` / `data:` URL is streamed from the page in chunks (up to 256 MB) and offered to the system "save as" picker. `saveDownloads={false}` reports each download as it starts and leaves it to the app.

  Downloads are scoped like the message bridge: only the main frame on the page the app loaded, after a tap or key press there (one download per gesture), and one at a time. A download from an iframe, without a gesture, or while another is in flight is refused with a `[Pyreon] <WebView>` log and does not reach `onDownload`.

  On the web the browser handles downloads in the `<iframe>` itself, and both props are ignored. The usual export snippet (`a.click(); URL.revokeObjectURL(a.href)`) works on Android too: the host starts reading a `blob:` link as it is clicked.

### Patch Changes

- [#4903](https://github.com/pyreon/pyreon/pull/4903) [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Press>` gains `onSwipeUp` and `onSwipeDown`: a vertically dominant swipe of at least 40 px/pt/dp, beside the horizontal pair. On the web the polyfill sets `touch-action` (`pan-x`, or `none` with a horizontal handler) so the browser does not take the drag as a scroll. On iOS the vertical branch rides the same high-priority `DragGesture` behind a vertical-dominance guard. On Android it is a second direction-locked detector, `detectVerticalDragGestures`. Device-proven on both platforms together with `<Gesture onRotate>` and the live pan, pinch and rotate values.

- [#4903](https://github.com/pyreon/pyreon/pull/4903) [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A primitive's inline `style` now resolves a two-element `[compact, regular]` responsive pair on the web (`style={{ padding: [8, 24] }}`), as iOS and Android already did. The pair is resolved at the 600 px size-class boundary through one shared `(min-width: 600px)` media query, and it re-resolves when the window crosses that boundary. Before this, the web wrote the array into the DOM as the invalid CSS `8,24`, and the browser dropped it, so the same source had no padding on the web and 8 or 24 on a device. An array of any other length is dropped with a `[Pyreon]` warning, the same as on the native targets. The `style` type is now `string | StyleObject`, and `StyleObject` and `StyleValue` are exported.

- [#4858](https://github.com/pyreon/pyreon/pull/4858) [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package declares the supported Node.js floor: `"engines": { "node": ">=22" }`. 73 packages declared no `engines`, 13 said `>= 22` and the seven `@pyreon/compiler-*` binaries still said `>=18`. Node.js 22 is the floor of the support matrix (Node.js 22+, Bun 1.3+, browsers at Baseline 2024, iOS 17+, Android minSdk 26+), now stated on the stability page and in SECURITY.md; the new `check-support-matrix` gate keeps every package, the native platform floors and both documents in agreement, so a new package cannot ship without the field.

  Upgrade: manual — run on Node.js 22 or later (or Bun 1.3 or later); npm warns on an older Node.js

- [#4903](https://github.com/pyreon/pyreon/pull/4903) [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Transition easing="spring" bounce={…}>`: a physical spring on every target, using the SwiftUI definition. `duration` is the spring's response and `bounce` (0 to 1, default 0) is how far it overshoots.

  - iOS emits `.spring(duration:bounce:)`.
  - Android emits `spring(dampingRatio = 1 - bounce, stiffness = (2π / response)²)`, which is the same spring.
  - The web runs a CSS `linear()` curve sampled from that spring, for as long as the spring takes to settle.

  A dynamic `bounce` is named with a warning and falls back to no overshoot.

  Also fixed: a `<Transition name="scale">` or any slide preset never imported its Compose `scaleIn` / `slideIn…` function, so the Android build failed with "Unresolved reference". The CLI now derives the import from the emit.

- Updated dependencies [[`e63f109`](https://github.com/pyreon/pyreon/commit/e63f109a145b96da6301323988bbab32fa10f8f0), [`9cd77ca`](https://github.com/pyreon/pyreon/commit/9cd77ca2f0e69b259d6f6775c077086e91ebf620), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`09a6d23`](https://github.com/pyreon/pyreon/commit/09a6d23a929c537c0c9b16500a503d84ab2cd8a2), [`8485cd3`](https://github.com/pyreon/pyreon/commit/8485cd31118f1f6fe87ed7fa03f9164ebb022861), [`d7350a3`](https://github.com/pyreon/pyreon/commit/d7350a39ecee9a17dafd11d3c60330644e31dbb6), [`552188e`](https://github.com/pyreon/pyreon/commit/552188ec945af3a5e999c6776d338777bb0d7758), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`6a71c5f`](https://github.com/pyreon/pyreon/commit/6a71c5fba5a64a6ab32fc3fc023afabdf8977989), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`eb1234a`](https://github.com/pyreon/pyreon/commit/eb1234a28aca17f7c4f74f07db8aac00f8167e65), [`79c6ebb`](https://github.com/pyreon/pyreon/commit/79c6ebb9b2e7f753cbe751765b77a7376cb1197f), [`0de9ca5`](https://github.com/pyreon/pyreon/commit/0de9ca5bfb002927562a80a73fcfd99df8e0fe3a), [`33032db`](https://github.com/pyreon/pyreon/commit/33032dbae35037120e22254d616dcab8df79bbad), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d), [`5d7fb3e`](https://github.com/pyreon/pyreon/commit/5d7fb3ed60542ac35d7eb0d7ecb5a8686cf7adc3), [`3e1ac5a`](https://github.com/pyreon/pyreon/commit/3e1ac5ac8aeed73a7e33a2bb6fe2461ad3617067), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`990d518`](https://github.com/pyreon/pyreon/commit/990d518ae59a070d69c460f6f9fc73b1e2f19bd7), [`d4da414`](https://github.com/pyreon/pyreon/commit/d4da41457864545b2ed5b810bfd573dd2086ef39)]:
  - @pyreon/core@0.55.0
  - @pyreon/reactivity@0.55.0
  - @pyreon/native-compiler@0.55.0

## 0.54.0

### Minor Changes

- [#4048](https://github.com/pyreon/pyreon/pull/4048) [`6e62c7d`](https://github.com/pyreon/pyreon/commit/6e62c7d0c5dda0f2a275c140aadc1bc4c29a9835) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Field multiline>` is a text area on the web, iOS and Android.

  Add `multiline` (and optionally `lines`, the number of visible rows, default 3) to a `<Field>` to get a multi-line text input. It lowers to `<textarea rows>` on the web, `TextField(axis: .vertical)` with `.lineLimit(lines, reservesSpace: true)` on iOS, and a `TextField` with `minLines`/`maxLines` on Android. On every target the field is exactly `lines` rows tall and scrolls past them, and Return inserts a newline. `lines` can be reactive.

  A text area has no keyboard `kind` and no `onSubmit`, so the types reject both on the multiline shape, and the native compiler warns by name if they reach it anyway. `multiline` selects a different control, so it must be a static value; a dynamic one warns and renders a single-line field.

  Fixed on Android: a plain single-line `<Field>` now passes `singleLine = true`. Material's `TextField` defaults to multi-line, so before this Return inserted a newline and long text wrapped onto more rows on Android only, while the web and iOS fields were one line.

- [#4064](https://github.com/pyreon/pyreon/pull/4064) [`1496a84`](https://github.com/pyreon/pyreon/commit/1496a84df5e8f51df9bca3decda388e0a75b427e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add the `<Canvas>` vector-drawing primitive ([#3985](https://github.com/pyreon/pyreon/issues/3985)).

  `<Canvas width height>` is a fixed-size, clipped drawing surface. Its children are the shape primitives `CanvasRect`, `CanvasCircle`, `CanvasLine`, `CanvasPath` (full SVG path data, arcs included) and `CanvasText`, with `fill` / `stroke` / `strokeWidth` taking a colour token or a `#hex` literal. Shapes are ordinary JSX children, so `<For>`, `<Show>` and signal-driven props work inside a canvas.

  On the web each shape is an absolutely positioned `<svg>` layer. On iOS the canvas is `PyreonCanvas` (a clipped `ZStack` of SwiftUI `Path`s, with a runtime SVG path parser). On Android it is `PyreonCanvas` (a clipped `Box` of Compose `Canvas` layers, using androidx's `PathParser`).

- [#4057](https://github.com/pyreon/pyreon/pull/4057) [`4d8a3e0`](https://github.com/pyreon/pyreon/commit/4d8a3e07a94000d2cff9dff642b108cfc188879d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Field kind="date" | "time" | "datetime">` picks a date, a time or both, on the web, iOS and Android.

  The value is the zone-free wall-clock string an `<input type="date" | "time" | "datetime-local">` produces: `YYYY-MM-DD`, `HH:mm` (24-hour) or `YYYY-MM-DDTHH:mm`. `''` means no value. `min` and `max` take strings in the same format and bound what can be picked.

  On the web it renders the matching `<input>`. On iOS it is a `DatePicker`; on Android, Material 3's date picker and time picker dialogs. With no value the native field shows the placeholder (or the locale's date pattern), and a clear button returns it to `''`. Material's time picker cannot disable hours, so on Android a time bound is applied when the choice is confirmed.

  A static `min` or `max` that is not in the kind's format, or is not a real date, is ignored by a browser; the compiler drops it on iOS and Android too and names it. `min` after `max` is kept and named. `onSubmit` is not allowed on a date kind, because a picker has no keyboard submit.

- [#4062](https://github.com/pyreon/pyreon/pull/4062) [`1ece4c0`](https://github.com/pyreon/pyreon/commit/1ece4c0cd31a8ed21b14ad41fe794969f2a80d18) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add the `<Gesture>` primitive and transform props ([#3985](https://github.com/pyreon/pyreon/issues/3985)).

  `<Gesture onPan onPinch onRotate>` reports continuous gestures with cumulative values (`dx`/`dy`/`x`/`y`, `scale`/`centerX`/`centerY`, `degrees`) and a `start` / `change` / `end` phase. Pan, pinch and rotate run at the same time, and nothing is reported until the pointer passes the touch slop, so a button inside the region still receives taps. It lowers to pointer events on the web, simultaneous `DragGesture` / `MagnifyGesture` / `RotateGesture` on iOS (`PyreonGesture`), and one `pointerInput` loop on Android (`PyreonGesture`).

  Every primitive now accepts `translateX`, `translateY`, `scale` and `rotate`. Values can be signal reads and update in place: CSS `transform` on the web, `.offset` / `.scaleEffect` / `.rotationEffect` on iOS, `Modifier.offset` / `.scale` / `.rotate` on Android. The order is the same on every target (rotate, then scale, then translate).

  The native compiler now honours a closure parameter's declared type when it widens signals to `Double`, so `x.set(e.dx)` in a gesture handler no longer leaves `x` an `Int`.

- [`7270e41`](https://github.com/pyreon/pyreon/commit/7270e41ba3cbb0597265129877c060f7d2a7b3d5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New `<Select>` primitive: choose one value from a list with each platform's own picker.

  ```tsx
  <Select
    value={fruit()}
    options={[{ value: 'apple', label: 'Apple' }]}
    onChange={(v) => fruit.set(v)}
    placeholder="Pick a fruit"
  />
  ```

  On the web it renders a `<select>`. On iOS it lowers to `PyreonSelect`, a menu-style `Picker`. On Android it lowers to `PyreonSelect`, a Material 3 `ExposedDropdownMenuBox`. `options` is `{ value, label, disabled? }[]`, exported as the `SelectOption` type. `value` is the chosen option's value. `''`, or any value no option has, selects nothing and shows the placeholder. A disabled option is listed but cannot be chosen, and the placeholder cannot be chosen once something is. Every user choice goes through `onChange`.

  A list typed `SelectOption[]` is passed to the native runtime unchanged. A list of your own type is mapped to `SelectOption`, which reads `disabled` only when your type declares it. A type without `value` and `label` gets a named compiler warning.

  Also fixed: a signal write is now typed by the signal. `xs.set([{ value, label }])` used to build its objects from whichever declared struct matched their fields first. In a file that also imports `@pyreon/charts`, that was the chart engine's `PolarTick`, so the assignment did not compile.

- [#4059](https://github.com/pyreon/pyreon/pull/4059) [`6e0d14c`](https://github.com/pyreon/pyreon/commit/6e0d14c14ee19339d25e3b974d90eb571694cb9e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add top-level navigation primitives: `<Tabs>` / `<Tab>` and `<Split>` ([#3983](https://github.com/pyreon/pyreon/issues/3983)).

  `<Tabs value onChange>` with literal `<Tab value label icon>` entries is a tab bar that keeps every visited tab mounted, so a tab's local state, typed text and scroll position survive switching away and back. On the web it is the WAI-ARIA tabs pattern (tablist, roving tabindex, arrow keys / Home / End) as a bottom bar below 600px and a side rail at 600px and wider. On iOS it lowers to `TabView(selection:)`, using the iOS 18 `Tab` API with `.sidebarAdaptable` where available. On Android it lowers to Material `BottomNavigation` below 600dp of window width and `NavigationRail` at 600dp and wider, the `useSizeClass()` breakpoint. A selection signal typed by a string-literal union lowers to the native enum.

  `<Split sidebar showDetail onBack>` is a list/detail layout: two panes on a wide window, one pane on a narrow one. On iOS that is `NavigationSplitView`, or on a compact width the detail pushed onto a navigation stack. Inside a `RouterProvider` it reuses the router's stack rather than nesting a second one. On Android, `BackHandler` routes the system back gesture to `onBack`.

  Both primitives are router-agnostic, like `<Link>`: the selection and the visible pane are your signals. The native tab bar is built at compile time, so a `<Tab>` produced by `<For>`, or one with a computed `value`, is dropped with a named warning.

- [#4091](https://github.com/pyreon/pyreon/pull/4091) [`2fe2c1e`](https://github.com/pyreon/pyreon/commit/2fe2c1e6bcc4dbcfe1d8d349c46e97a7353e85c5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add per-tab back stacks for tab-bar apps: `createRouter({ tabs })` with `<Tabs router={router}>` ([#4060](https://github.com/pyreon/pyreon/issues/4060)).

  `createRouter({ routes, tabs: [{ name, root }] })` keeps one stack per tab and an active tab. `push` / `replace` / `useNavigate()` act on the active tab. A path under another tab's root selects that tab and pushes onto it, a tab's root path selects it and pops it to the root, and `router.selectTab(name)` switches tabs and keeps every stack. Selecting the tab that is already active pops it to its root. `router.activeTab()` (reactive) and `router.tabStack(name)` read the state.

  `<Tabs router={router}>` from `@pyreon/primitives` binds the tab bar to the router. Put a `<RouterView />` in each `<Tab>`: it shows that tab's top entry, and `useRoute()` / `useParams()` inside it read that tab's route, so a hidden tab keeps its page, params and loader data while another tab navigates. Tapping the active tab pops it to its root.

  - **Web:** the URL is the active tab's top entry. Every history entry the router writes is stamped with its tab and that tab's stack, so Back and Forward restore both through the full navigation pipeline (guards, blockers, loaders). A reload restores the stack stamped on the current entry.
  - **iOS:** `RouterProvider` adds no stack of its own for a tab-bar router. Each tab is its own `NavigationStack` inside the `TabView` (`PyreonRouterTabs` / `PyreonTabStack`), so a push from inside a tab stays in it and the tab bar stays visible.
  - **Android:** each tab keeps its own stack (`PyreonTabStack`). The system Back pops the active tab first, then returns from another tab's root to the first tab. `PyreonTabs` gains an `onReselect` callback.
  - **Deep links** select the tab whose root prefixes the path and push it there, on all three targets.

  The native compiler lowers `tabs` (an array literal of string-literal `{ name, root }`). A `<Tab value>` that names no configured tab, a tab whose root matches no top-level literal route, and a `<RouterView />` outside a `<Tab>` are named in warnings. A signal-bound `<Tabs value onChange>` is unchanged.

  `pyreon doctor diagnose` / MCP `diagnose` explain the two router-tab warnings (`selectTab` of an unknown tab, `<Tabs router>` on a router without `tabs`).

- [#4483](https://github.com/pyreon/pyreon/pull/4483) [`a5685dc`](https://github.com/pyreon/pyreon/commit/a5685dc445f9cefb5a6f99f25061be19301f868d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - iOS output now states the cross-platform defaults instead of SwiftUI's own, so the same source looks the same on iOS as on the web and Android. This changes the generated Swift of every app:

  - `<Stack>` / `<Inline>` without `align` emit `VStack(alignment: .leading)` / `HStack(alignment: .top)` (web flex `stretch`, Compose Start / Top). Rows no longer centre and unequal columns no longer stagger.
  - `<Scroll>` puts its content in a leading-aligned stack pinned to the leading edge (a top-aligned row when horizontal).
  - Routed screens (the home route, tab roots and every `navigationDestination`) are pinned top-leading instead of centred in the screen.
  - `<Button>` with no variant or `primary` draws `.buttonStyle(.borderedProminent)` (a filled button, as on the web and Compose) instead of a text link; `ghost` is `.borderless` (tinted text, like Compose `TextButton`).
  - `<Field>` draws `.textFieldStyle(.roundedBorder)` (text, password, the `kind` ternary and multiline).

  A `<Button>` or `<Field>` whose `background` prop or `style` draws its own background or border keeps the app's look and gets no system chrome, as on the web. `<Press>` stays chrome-less. Compose output is unchanged.

- [#4052](https://github.com/pyreon/pyreon/pull/4052) [`2de6084`](https://github.com/pyreon/pyreon/commit/2de6084df506180f468f9674fa341fea50044574) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<WebView>` now hosts a whole web flow on iOS and Android: the page gets the browser chrome it would get in a browser, and the view can fill the screen.

  Browser chrome ([#3982](https://github.com/pyreon/pyreon/issues/3982)). The Android host had no `WebChromeClient`, so a hosted page's `<input type="file">` never opened a picker, `navigator.geolocation` was never answered, `alert()` / `confirm()` / `prompt()` showed nothing, and `getUserMedia` was denied. The iOS host had no `WKUIDelegate`, so the dialogs were dropped and `window.open` / `target="_blank"` did nothing. Both now answer all of them: the system file chooser (on Android the document picker, or the camera for `capture`), native dialogs titled with the page's host, a per-site prompt for location / camera / microphone followed by the runtime permission, and `http(s)` / `mailto` / `tel` / `sms` links from `window.open` / `target="_blank"` handed to the system browser instead of replacing the hosted page. Location, camera and microphone are only granted when the app declares them (Info.plist usage string, AndroidManifest permission); an undeclared one is refused, and Android logs the entry to add. The `create-multiplatform` scaffold now declares the FileProvider the camera writes through, and lists the permissions and usage strings commented out.

  Sizing ([#3956](https://github.com/pyreon/pyreon/issues/3956), item 5). An unsized `<WebView>` is now the `<iframe>` default on every target: full width and 150 high. iOS used to fill whatever a stack offered while Android was 150dp, and the web filled a sized container. The new `grow` prop takes the free main-axis space of the parent `<Stack>` / `<Inline>` (Compose `Modifier.weight(1f)`, a greedy SwiftUI frame, `flex: 1 1 150px` on the web) and fills a non-stack parent. Inside a `<Scroll>` there is no free space, so the compiler drops `grow` with a named warning. `<CodeWebView>`, `<RichTextWebView>` and `<FlowWebView>` forward `grow` too.

  Breaking for apps that relied on the old defaults: on iOS an unsized `<WebView>` in a stack is no longer stretched to fill it, and on the web the iframe no longer has `height: 100%`. Add `grow` where a web view should fill its parent.

### Patch Changes

- [#4503](https://github.com/pyreon/pyreon/pull/4503) [`1474e30`](https://github.com/pyreon/pyreon/commit/1474e30107ef30b80e6f11ccf09fe3cfb154e1bf) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Comments and the flow README no longer point at the retired `examples/native-analytics` and `examples/native-viz`; their sources now live as the native compiler's `showcase-analytics.tsx` and `showcase-viz.tsx` fixtures. No runtime change.

- [#4623](https://github.com/pyreon/pyreon/pull/4623) [`33a167a`](https://github.com/pyreon/pyreon/commit/33a167adac52e6193de8274774ae4c9c3df2e71c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Heading>` is bold on Android, as it already was on the web and iOS. PMTC lowered it to a Material 2 typography role (`h4`, `h5`, …), and most of those roles are regular weight, so every Android heading rendered regular. The Compose emit now adds `fontWeight = FontWeight.Bold` at every level. The `@pyreon/primitives` docs for `<Heading>` now name the real Android mapping (they named Material 3 roles the emit does not use).

- [#4215](https://github.com/pyreon/pyreon/pull/4215) [`d6e6abe`](https://github.com/pyreon/pyreon/commit/d6e6abed57089ca38125928ab254534915e37eaf) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native `<WebView>` hosts scope `data` and the message bridge to the page the app loaded. iOS and Android pin the origin the host's own load lands on (after redirects); the main frame stays on it (a tapped link elsewhere opens in the system browser, any other off-origin navigation is cancelled), and `data` pushes, host-group relays and `onMessage` traffic reach only the main frame of that origin, never an iframe. Android turns off file, content and file-URL universal access, its bridge requires a per-view token that only the main-frame shim holds, and a bundled `src` with a `..` segment, a scheme or a backslash is refused on both platforms (any other `src` must be `http(s)`). Behaviour change: a hosted page can no longer navigate its main frame to another origin after it loads.

- [#4563](https://github.com/pyreon/pyreon/pull/4563) [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package now declares its tier in `package.json`: `"pyreon": { "stability": "stable" | "experimental", "experimentalSubpaths"?: [...] }`. From 1.0 the semver promise covers Stable packages only; Experimental packages, and the experimental subpaths of Stable packages (every `./native-plugin`, `@pyreon/core/plain`, `@pyreon/compiler/audits` and `/plain`, `@pyreon/charts/engine`, and the `./webview` subpaths of code, flow and rich-text), may break in a minor release. Each README opens with a status line generated from the field. The policy, including the compiler-helper ABI rule and deprecations, is at https://pyreon.dev/docs/stability-and-direction.

  The `@pyreon/http` and `@pyreon/loom` READMEs no longer claim the packages are unpublished.

  **Breaking (`@pyreon/meta`):** the barrel no longer re-exports `@pyreon/document-primitives` (the `Doc*` components, `createDocumentExport`, `documentTheme`, `extractDocNode`, `DocumentPreview`) or `@pyreon/connector-document` (`extractDocumentTree`, `resolveStyles`), because both are Experimental and meta is Stable. Upgrade: install those packages and import from them directly.

  The ui-core, unistyle, rocketstyle, coolgrid and elements manifests no longer claim that the low-level `Provider` logs a dev warning; it has not warned for some time.

- [#4546](https://github.com/pyreon/pyreon/pull/4546) [`1f51f34`](https://github.com/pyreon/pyreon/commit/1f51f348da40875e51cb7e70ff91a98895ca1de4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `<Tabs>` API example and the README read their signals with a call (`value={tab()}`, `value={draft()}`), the repo's one way to read a signal in JSX. Both forms bind the same way.

- [#4105](https://github.com/pyreon/pyreon/pull/4105) [`28ec100`](https://github.com/pyreon/pyreon/commit/28ec10036dbbbd192b65c5503921d6e7fd1c5ccc) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix four web↔native parity and accessibility gaps in the new primitives.

  - `<Tabs>`: when `value` names no tab, the first tab is now tabbable. Before, every tab had `tabindex="-1"` and the tab bar could not be reached by keyboard.
  - `<CanvasText>`: its web `<svg>` layer is no longer `aria-hidden`. Screen readers now read canvas text on the web, as VoiceOver and TalkBack already do natively. Shape layers stay decorative.
  - iOS `<Field kind="date" | "time" | "datetime">`: an unpadded or short value (`"2026-2-3"`, `"26-02-03"`, `"9:30"`) now counts as "no value". `DateFormatter` accepted these even with `isLenient = false`, so iOS showed a date where the web and Android show an empty field.
  - Android `<Select>`: choosing the option that is already selected no longer calls `onChange`. A web `<select>` fires no `change` event in that case.

- [#4702](https://github.com/pyreon/pyreon/pull/4702) [`d9ca85b`](https://github.com/pyreon/pyreon/commit/d9ca85b69ffe1289c8fa4d88e2afa9be4fc766c0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Per-tab back stacks are a value the app imports, so the tab engine (stacks, history stamps, tab planning) is bundled only by apps that use tabs: about 440–480 B gzipped off the initial JS of every routed app without tabs (measured on hn-clone, ui-showcase and collab-board).

  Breaking (`@pyreon/router`): `createRouter({ tabs: [...] })` is now `createRouter({ tabs: routerTabs([...]) })`, with `routerTabs` exported from `@pyreon/router`. The tabs themselves (`{ name, root }`) and every router method (`activeTab`, `selectTab`, `tabStack`, `withTab`) are unchanged. A plain array throws at `createRouter` with the fix in the message.

  Breaking (`@pyreon/native-compiler`): PMTC lowers `tabs: routerTabs([...])` exactly as it lowered the array before; a bare array is now refused with a warning naming the fix, matching the web router.

  `@pyreon/primitives` (`<Tabs router>` dev warning), `@pyreon/compiler` (the `selectTab` diagnose fix) and the `@pyreon/router` docs show the new form.

  Upgrade: codemod router-tabs-function

- [#4477](https://github.com/pyreon/pyreon/pull/4477) [`a2e002f`](https://github.com/pyreon/pyreon/commit/a2e002f8d3964a65a9e83f4d03374bb58e0ef6bd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A keyed `<For>` row that reads a field of an item replaced under the same key is now caught before it ships.

  On the web, `<For each={todos} by={(t) => t.id}>` runs a row once per key. An update such as `todos.set(todos().map((t) => (t.id === id ? { ...t, done: !t.done } : t)))` keeps the key, so the row is kept and `{t.done ? …}`, `class={t.done ? …}` or `<Row todo={t} />` with `props.todo.done` keep showing the first value. iOS and Android redraw the row, so the same source was right on two targets and stale on the web.

  - `detectPyreonPatterns` has a new code, `for-stale-item-field`, so `pyreon check`, the MCP `validate` tool and the Reactivity Lens report it. It fires only when the file also replaces items under their key and the read field is one that update overrides. A `<For>` whose `each` is a call inside a `{() => …}` accessor is rebuilt on every list change, so it is skipped.
  - `@pyreon/lint` has the matching rule, `pyreon/no-stale-for-item-field` (error in `recommended`, accepts `exemptPaths`). There are now 134 rules.
  - The `diagnoseError` catalog (the MCP `diagnose` tool) recognises the symptom ("my <For> row does not update").
  - The fix in each message: read the live value by key through a call (`isDone(t.id)`), which stays reactive on the web and lowers to a plain lookup on native, or give the field its own signal.
  - The `@pyreon/primitives` docs example now reads `done` by id.

- Updated dependencies [[`597eff1`](https://github.com/pyreon/pyreon/commit/597eff15a534373d09bb290e8749608611b8319f), [`f8a9770`](https://github.com/pyreon/pyreon/commit/f8a97700f3fbd9c0f497824e6beb4d18ecad6f13), [`a4a2ebc`](https://github.com/pyreon/pyreon/commit/a4a2ebc7f014a7f93fc34431aef232f6e28b83ab), [`8d3ca8a`](https://github.com/pyreon/pyreon/commit/8d3ca8ad3216e33216bbc28ebbc750ecc052d6fa), [`e73349e`](https://github.com/pyreon/pyreon/commit/e73349e22a4da8491b27a3eebef7a4cc253a2e77), [`c7760f6`](https://github.com/pyreon/pyreon/commit/c7760f6801d1d73f52454729ebb5132fc2e62011), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`aede571`](https://github.com/pyreon/pyreon/commit/aede571eb489fa90250a2690102020718217b137), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`cfd192d`](https://github.com/pyreon/pyreon/commit/cfd192d363b5a4c0860ee31280c1a6d3a743d38a), [`4360a8e`](https://github.com/pyreon/pyreon/commit/4360a8ec022b24674e767ee0877ef6d8d5946a23), [`457c9ce`](https://github.com/pyreon/pyreon/commit/457c9cebd6583f88cdb309f35b1dba6ae6fc8044), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`e767651`](https://github.com/pyreon/pyreon/commit/e767651be4ddfef4e4b2a892a810ffe06e61ab2d), [`2610d24`](https://github.com/pyreon/pyreon/commit/2610d248313fb85ccd787af6d65e62e2aa56c8a9), [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`956a521`](https://github.com/pyreon/pyreon/commit/956a5214e0208b883767aee1d91acefefe7c1557), [`5599585`](https://github.com/pyreon/pyreon/commit/559958524ecef0983eb604ce5628ed258d932b42), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`6e62c7d`](https://github.com/pyreon/pyreon/commit/6e62c7d0c5dda0f2a275c140aadc1bc4c29a9835), [`b2ad72e`](https://github.com/pyreon/pyreon/commit/b2ad72e34e901aa634f5ba91867cf71ed96a823a), [`26815df`](https://github.com/pyreon/pyreon/commit/26815dfed810d848b28e09395d6ee171f3c10db4), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`1e1c9b7`](https://github.com/pyreon/pyreon/commit/1e1c9b7c54cb7c02d30e64e86da5d823cb3595e4), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`1d0d0b8`](https://github.com/pyreon/pyreon/commit/1d0d0b8afde33477e6e7191f6607fd029a79b33a), [`1cc7355`](https://github.com/pyreon/pyreon/commit/1cc7355def1b6470e1ac7961469e4608c819f79a), [`5f64d7e`](https://github.com/pyreon/pyreon/commit/5f64d7e1821eb6b7fed029a33d926a6315dcda09), [`52aa984`](https://github.com/pyreon/pyreon/commit/52aa984f840f760ea305457bed722fb3d2d3b01a), [`98eec21`](https://github.com/pyreon/pyreon/commit/98eec21e9dc2403f0f1ad186dab192c05fe84f10), [`5990b5b`](https://github.com/pyreon/pyreon/commit/5990b5b6742d467dcb28bc94bf2bc3fcea4ce6c3), [`511dd4a`](https://github.com/pyreon/pyreon/commit/511dd4acac8c673cafcc26dc9d4af88311300f98), [`5abcb2d`](https://github.com/pyreon/pyreon/commit/5abcb2d51816c8e114b0755cf761ba58a4ea8db5), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`8f9db1f`](https://github.com/pyreon/pyreon/commit/8f9db1f0a5e74a37406457f5ddfb43d4acf0287e), [`7e39941`](https://github.com/pyreon/pyreon/commit/7e39941a6fe07657c5fc010ee4d0985dc26675d9), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`a0ab9cf`](https://github.com/pyreon/pyreon/commit/a0ab9cf627a21fc83c746e0aaf1312aabe6cf0b1), [`fed16a3`](https://github.com/pyreon/pyreon/commit/fed16a317fb9050a1992207d5e14a083d91a4487), [`6e0d14c`](https://github.com/pyreon/pyreon/commit/6e0d14c14ee19339d25e3b974d90eb571694cb9e), [`1496a84`](https://github.com/pyreon/pyreon/commit/1496a84df5e8f51df9bca3decda388e0a75b427e), [`73e221c`](https://github.com/pyreon/pyreon/commit/73e221c33787842941a4e49f961aff24566ab88c), [`ad2a8de`](https://github.com/pyreon/pyreon/commit/ad2a8de7bfde34680e3f33e2b203ac62b2b04b88), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`a503e83`](https://github.com/pyreon/pyreon/commit/a503e837a25e93b61e3f2b9e1b55144c06157e22), [`4d8a3e0`](https://github.com/pyreon/pyreon/commit/4d8a3e07a94000d2cff9dff642b108cfc188879d), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`bc42b74`](https://github.com/pyreon/pyreon/commit/bc42b74a245f60028028f264f5c3968a330a2fe0), [`8661303`](https://github.com/pyreon/pyreon/commit/8661303933f408f08229cb69232f4ae87de5200c), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`7740e2f`](https://github.com/pyreon/pyreon/commit/7740e2fe6bd8b35d142075d5ebe1b8b236ae525c), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`96616a5`](https://github.com/pyreon/pyreon/commit/96616a57db3e85db9415f7cbd780f4a7a43e7ca9), [`fc12522`](https://github.com/pyreon/pyreon/commit/fc12522441c02e15db1d9670013401f3fe926593), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`5496b3f`](https://github.com/pyreon/pyreon/commit/5496b3f079f3c60750b726b9bf4f8ff02ba9b606), [`1474e30`](https://github.com/pyreon/pyreon/commit/1474e30107ef30b80e6f11ccf09fe3cfb154e1bf), [`542ec9a`](https://github.com/pyreon/pyreon/commit/542ec9a6e31be64efb8a767012deff6b36b108b1), [`9ad118e`](https://github.com/pyreon/pyreon/commit/9ad118ec46145a24d960863d3d96b4fb6392fe5a), [`6906adf`](https://github.com/pyreon/pyreon/commit/6906adf78bbac38802fdbd1829efcdc24ed25448), [`1ece4c0`](https://github.com/pyreon/pyreon/commit/1ece4c0cd31a8ed21b14ad41fe794969f2a80d18), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`769d852`](https://github.com/pyreon/pyreon/commit/769d8524cbf4d4ac9627a039d0015a831a31151e), [`33a167a`](https://github.com/pyreon/pyreon/commit/33a167adac52e6193de8274774ae4c9c3df2e71c), [`08bcee8`](https://github.com/pyreon/pyreon/commit/08bcee866ba0fbd0fbf876a1ecdf8e709a1244f3), [`b4d22e1`](https://github.com/pyreon/pyreon/commit/b4d22e1bf55775947b35e76b8f42a561a11483fd), [`6aef1c9`](https://github.com/pyreon/pyreon/commit/6aef1c91c0b8d30530cf36adaaf5ef7116ea9ad0), [`3524576`](https://github.com/pyreon/pyreon/commit/3524576b802b5365c1d1b58d02a225949d012309), [`a41c7f0`](https://github.com/pyreon/pyreon/commit/a41c7f08f9a950a4d2bbff0206e10491386d3d2a), [`310bf91`](https://github.com/pyreon/pyreon/commit/310bf91f6673d747a77e1996647673fce725d0db), [`09262fa`](https://github.com/pyreon/pyreon/commit/09262fa053d7c995f64bb26e351b7f7492f16c30), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`817d232`](https://github.com/pyreon/pyreon/commit/817d23245ea8b00b1680a8d1fc6933d919cd0a0c), [`f4e5d4a`](https://github.com/pyreon/pyreon/commit/f4e5d4af5af609bbd98e6356a3491b9386109d59), [`1a7ccdd`](https://github.com/pyreon/pyreon/commit/1a7ccdda20096710a2486f67e97025776552f3f5), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`06621cc`](https://github.com/pyreon/pyreon/commit/06621cc7fc5c1c591cafc4a2f56fbaf6a90afcea), [`adeaef9`](https://github.com/pyreon/pyreon/commit/adeaef94fdd962ccfd19558dbc91ef52b5b71cee), [`f31f903`](https://github.com/pyreon/pyreon/commit/f31f903baa6b09cbe66afa07a48202b7fcfe6c92), [`6eff04e`](https://github.com/pyreon/pyreon/commit/6eff04ee8bd5b35b2f981a6fa006dc00a15300f9), [`0902367`](https://github.com/pyreon/pyreon/commit/0902367dc7c94b66247e7e9e837f604b971644e1), [`769d852`](https://github.com/pyreon/pyreon/commit/769d8524cbf4d4ac9627a039d0015a831a31151e), [`1f751e7`](https://github.com/pyreon/pyreon/commit/1f751e77167667c463904f2cc4e12a7061743ed4), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`50fa51d`](https://github.com/pyreon/pyreon/commit/50fa51d062bd1bc260a72536ed1f49e585f78dfe), [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155), [`26a2a11`](https://github.com/pyreon/pyreon/commit/26a2a110695374f3ce00a045bc8a0d10541ad656), [`8b3214b`](https://github.com/pyreon/pyreon/commit/8b3214bb6d8392493939513870b9ff7b52ecf8b5), [`db8c255`](https://github.com/pyreon/pyreon/commit/db8c255cea867d0bd092ab377629a47c5cdaaefe), [`4cf113d`](https://github.com/pyreon/pyreon/commit/4cf113d22a660b2168b4d62968647eb0517e8b5f), [`22ca310`](https://github.com/pyreon/pyreon/commit/22ca310101833666295f7d941509b4c7467f89d0), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`d73d237`](https://github.com/pyreon/pyreon/commit/d73d2370bc1ef349722eec6cdd73db686e733547), [`634e91a`](https://github.com/pyreon/pyreon/commit/634e91ab406a374e8eb0881fdb964266320702d1), [`544a762`](https://github.com/pyreon/pyreon/commit/544a762b866a2fd526f0e20636cc4c256ab9fc15), [`d55ecbb`](https://github.com/pyreon/pyreon/commit/d55ecbb061f0599836fc4385b5d694854e47a935), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`f55f2fa`](https://github.com/pyreon/pyreon/commit/f55f2fa6b0f2591e7e26e9de1e71fc5bb0811051), [`fed16a3`](https://github.com/pyreon/pyreon/commit/fed16a317fb9050a1992207d5e14a083d91a4487), [`a9fe968`](https://github.com/pyreon/pyreon/commit/a9fe9688c142e1652513a74b293555d8ae40c1ac), [`c0df87c`](https://github.com/pyreon/pyreon/commit/c0df87ca58a9c23fcc0035cb46c3db5f9f399c46), [`760cbef`](https://github.com/pyreon/pyreon/commit/760cbefcbbd7378413f1020a1b33740c60b0ec5e), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155), [`04ccbe7`](https://github.com/pyreon/pyreon/commit/04ccbe7d34879d554e35524a03f5e2f5761775fb), [`e883da2`](https://github.com/pyreon/pyreon/commit/e883da2c5a4e37e2c886b2399c28ae31e27c5d61), [`d47fa5a`](https://github.com/pyreon/pyreon/commit/d47fa5a2ff23761f04a7f81a97bdf677ed55b9fe), [`0dd9221`](https://github.com/pyreon/pyreon/commit/0dd9221e3e30019f57832e95fe76dd067655170f), [`7270e41`](https://github.com/pyreon/pyreon/commit/7270e41ba3cbb0597265129877c060f7d2a7b3d5), [`764069d`](https://github.com/pyreon/pyreon/commit/764069d69b1e75603d5123199ea845c5c48a51f0), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`784e46a`](https://github.com/pyreon/pyreon/commit/784e46a486c2ccb16728117c392f0194b563fd66), [`6e1a7be`](https://github.com/pyreon/pyreon/commit/6e1a7be711eb7858ad5612df5c0062a2a427c194), [`a4ff7c3`](https://github.com/pyreon/pyreon/commit/a4ff7c318127f246599fcc9541163b8a9990ac14), [`eab5598`](https://github.com/pyreon/pyreon/commit/eab5598203c2973217cf815a47c7a27567e268fa), [`03b6bfa`](https://github.com/pyreon/pyreon/commit/03b6bfa460bca4b9512ea411a5eaef79033dc1b8), [`f8601a1`](https://github.com/pyreon/pyreon/commit/f8601a1910062b979ad49cfc2204cd3bfc11b011), [`6ea59b1`](https://github.com/pyreon/pyreon/commit/6ea59b115639d71b3645b267c9572185a9d52a63), [`24bbbfd`](https://github.com/pyreon/pyreon/commit/24bbbfded6d857f8c638da7d059c6eadf13bb977), [`6e0d14c`](https://github.com/pyreon/pyreon/commit/6e0d14c14ee19339d25e3b974d90eb571694cb9e), [`be9720b`](https://github.com/pyreon/pyreon/commit/be9720b4d801e8f5aac8d5c2e400c179ca129984), [`0468605`](https://github.com/pyreon/pyreon/commit/0468605d9b72eefcbdbc2dba0d2d6f86dcb19ee2), [`9bdd9e4`](https://github.com/pyreon/pyreon/commit/9bdd9e4fcc36a841cf57e0e907a925fd402013c7), [`abc4561`](https://github.com/pyreon/pyreon/commit/abc45618892cbbcf375bc856656699f7d3515af6), [`d5bc305`](https://github.com/pyreon/pyreon/commit/d5bc3050a472edddae91df05c2b6b19c06efeff4), [`bc1cc7e`](https://github.com/pyreon/pyreon/commit/bc1cc7e05362f41dea5786f9b74cc39d0188984d), [`a18904a`](https://github.com/pyreon/pyreon/commit/a18904a9fd4f1ff15f5fd17ae13c3b2ea7d5d754), [`e78e8cd`](https://github.com/pyreon/pyreon/commit/e78e8cd0756ef31ad97a00cca09fae1f05dcdc8f), [`b89ab6f`](https://github.com/pyreon/pyreon/commit/b89ab6fae4fc1bbec161f0994987375a2eabe822), [`d54e046`](https://github.com/pyreon/pyreon/commit/d54e04684f2a3f541c90a20380014547b79708c7), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`b441a1d`](https://github.com/pyreon/pyreon/commit/b441a1d2ba7013a6690cfce4dbbd5015c247f60c), [`5d3e94b`](https://github.com/pyreon/pyreon/commit/5d3e94b2c733696fef6ac0498a8b0a810901016d), [`bd75ce2`](https://github.com/pyreon/pyreon/commit/bd75ce2c2c44c44759197de1fccdc78f013c3bce), [`38ab691`](https://github.com/pyreon/pyreon/commit/38ab691ed91a14391fbe0138327d1748c246c170), [`71fe560`](https://github.com/pyreon/pyreon/commit/71fe5608b1d95b7df6f550281a278290e33a0f90), [`15434f5`](https://github.com/pyreon/pyreon/commit/15434f55159337beada1cb7526aa956abcbd2de9), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`0fc7458`](https://github.com/pyreon/pyreon/commit/0fc745886238a2ead837732f4eea6022fdd33781), [`cc39f71`](https://github.com/pyreon/pyreon/commit/cc39f7107e4c0283687f5ce2e10cd66d77468b18), [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c), [`38f7aaa`](https://github.com/pyreon/pyreon/commit/38f7aaa8ee7f73c168d66b4e53f24d7f85e62ee4), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`a48a7cb`](https://github.com/pyreon/pyreon/commit/a48a7cba1703ad1920a0835052dac2b50848fee6), [`bc6f40c`](https://github.com/pyreon/pyreon/commit/bc6f40ca8281e08f1a8f3e7cb988ad4092aadff8), [`03727ea`](https://github.com/pyreon/pyreon/commit/03727ea27fadbce6a5c0f93293757c90d2ac3ceb), [`1cd43b5`](https://github.com/pyreon/pyreon/commit/1cd43b5c6b6a3d71b671221ad292b12548f9b90e), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`87ccdb5`](https://github.com/pyreon/pyreon/commit/87ccdb56ca5247dcfbb1309c7875d65204549b0d), [`9018b4b`](https://github.com/pyreon/pyreon/commit/9018b4b2ef3fb50b6eacbdca9f9e553ad0efb541), [`3f1009e`](https://github.com/pyreon/pyreon/commit/3f1009eb66fbf6aac01a9b74c096d747bd6f5e6c), [`a6c4897`](https://github.com/pyreon/pyreon/commit/a6c48979002c0ab1b1066d63321e414814967862), [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b), [`40ad39b`](https://github.com/pyreon/pyreon/commit/40ad39b5f1d3d3ee9f30124cd78869c4013e5d71), [`2fe2c1e`](https://github.com/pyreon/pyreon/commit/2fe2c1e6bcc4dbcfe1d8d349c46e97a7353e85c5), [`d9ca85b`](https://github.com/pyreon/pyreon/commit/d9ca85b69ffe1289c8fa4d88e2afa9be4fc766c0), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`5fa21a9`](https://github.com/pyreon/pyreon/commit/5fa21a95219b8714ed9648a1790a619f6cfa8092), [`112ac72`](https://github.com/pyreon/pyreon/commit/112ac7231dd464b99ddefb7eb23b305b5151da90), [`2655fa3`](https://github.com/pyreon/pyreon/commit/2655fa3b4a29943b5c3f83dd6516eeeb3f26ec67), [`c655989`](https://github.com/pyreon/pyreon/commit/c6559893e81150811adf41052b550d58e196d43a), [`6c04b2a`](https://github.com/pyreon/pyreon/commit/6c04b2a86fd20c1837c134a40cc7fc82c5975582), [`a5685dc`](https://github.com/pyreon/pyreon/commit/a5685dc445f9cefb5a6f99f25061be19301f868d), [`c1f21cc`](https://github.com/pyreon/pyreon/commit/c1f21cca9d17b2563fa847907e0019fc4e6425d2), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`10adf79`](https://github.com/pyreon/pyreon/commit/10adf79a515a7852d357099e22ff75b6d9ba8cc8), [`2de6084`](https://github.com/pyreon/pyreon/commit/2de6084df506180f468f9674fa341fea50044574)]:
  - @pyreon/native-compiler@0.54.0
  - @pyreon/core@0.54.0
  - @pyreon/reactivity@0.54.0

## 0.53.0

### Minor Changes

- [#3865](https://github.com/pyreon/pyreon/pull/3865) [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Move the remaining stateful, timing and environment hook lowerings, router hooks, and native-module recognition to their owning package plugins. Add generic statement and pattern call recognizers, pass inference, typed arguments and lifecycle/environment declaration metadata. Direct native compiler callers must install the relevant package plugins; the native CLI discovers the separate tooling entries automatically. Runtime imports remain independent of compiler tooling.

### Patch Changes

- [#3848](https://github.com/pyreon/pyreon/pull/3848) [`c933f92`](https://github.com/pyreon/pyreon/commit/c933f92e20104aba2807e229f03b9f0530135cb3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Android `PyreonWebView` now enables `WebSettings.domStorageEnabled` by default, so `localStorage`/`sessionStorage` work in hosted pages (they threw a `TypeError` before; iOS WKWebView already had them). New `<WebView domStorage={false}>` opt-out (native only, literal value): Android leaves DOM storage disabled, iOS uses a non-persistent data store. Default emit is unchanged; a non-literal `domStorage` warns and keeps the default.

- [#3865](https://github.com/pyreon/pyreon/pull/3865) [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Complete package-owned native compilation with optional plugins for reactivity, attrs, styler, rocketstyle and kinetic-presets. Factory recognition and native rewrites live in their owning packages; generic state, JSX, theme and style operations remain shared compiler services. The CLI discovers each package independently, and the multiplatform contract gate requires a published plugin for every package that advertises native lowering.

  Programmatic native compilation must load the owning package plugins. Style factory definitions now use generic module items instead of the former styledComponents, rocketstyleComponents and attrsComponents parse-result arrays. Reactivity aliases bind to core state operations, while the kinetic factory consumes the preset package's own imported vocabulary. Mark native compiler peers optional in a11y and sync so web consumers do not install compiler tooling.

  Upgrade: update the compiler and package plugins together to the next minor release. Plugin descriptors must pin `apiVersion: 2`; API 1 (including old plugins importing the legacy runtime version constant) is rejected before compilation. Migrate style definition arrays to generic module items. The workspace fixed release group advances every optional compiler peer to the same minor.

  Discover installed runtime and peer plugin dependencies without traversing dependency development tools. Plain Mode imports activate the reactivity owner before generated signal/computed imports are compiled.

- Updated dependencies [[`c933f92`](https://github.com/pyreon/pyreon/commit/c933f92e20104aba2807e229f03b9f0530135cb3), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`62e0aad`](https://github.com/pyreon/pyreon/commit/62e0aadfc0565ba64fd59da61338fd6061c3da14), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`068310d`](https://github.com/pyreon/pyreon/commit/068310dd9bd78663945348f579a7f5fd082c6944), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`c253ae2`](https://github.com/pyreon/pyreon/commit/c253ae23978b06904768d171f3eb7e2b7114e273), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`87879d0`](https://github.com/pyreon/pyreon/commit/87879d0a04b5e221482693596cff0f7352c1e3ed), [`4b207a7`](https://github.com/pyreon/pyreon/commit/4b207a7c56938fc326b79dae1d381b7af53c8681), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`792e27e`](https://github.com/pyreon/pyreon/commit/792e27ef09c9b3dcc88c85a7ab6d969f60388848), [`0c95de5`](https://github.com/pyreon/pyreon/commit/0c95de5911873d56543a28acc0bb23e0ad5b299c), [`6df4450`](https://github.com/pyreon/pyreon/commit/6df4450bb57c834997796f8f37c59bae3e743d74), [`9fed8dc`](https://github.com/pyreon/pyreon/commit/9fed8dc5982d850bf09a0d0afa95b6d0fc7e8bae), [`1ce711d`](https://github.com/pyreon/pyreon/commit/1ce711d63e715110f614fcc423530eb13ceee43a), [`f7b64d9`](https://github.com/pyreon/pyreon/commit/f7b64d9164eb34d202e3d84b0c729a8d6918a359), [`3ec86b7`](https://github.com/pyreon/pyreon/commit/3ec86b7d4fce4c2c2c19ae233e5387d112b97a9a), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`09839d5`](https://github.com/pyreon/pyreon/commit/09839d56f631df1743319211cd2c821c2f259990), [`a110468`](https://github.com/pyreon/pyreon/commit/a1104680b3cf44b9d062ee4906b76a3ff09b2634), [`b0d6ac0`](https://github.com/pyreon/pyreon/commit/b0d6ac0c32c0b678d97144f43e750683bf1225ae), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`cf21221`](https://github.com/pyreon/pyreon/commit/cf21221e4249823a8fd04be8601168817045f6eb), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`0c95de5`](https://github.com/pyreon/pyreon/commit/0c95de5911873d56543a28acc0bb23e0ad5b299c), [`09839d5`](https://github.com/pyreon/pyreon/commit/09839d56f631df1743319211cd2c821c2f259990), [`ed1e29d`](https://github.com/pyreon/pyreon/commit/ed1e29d20c98d7c6ae2c062c10aa73174afa35c3), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`2edea31`](https://github.com/pyreon/pyreon/commit/2edea31efd113364eebbd8fcc3150d730acd44a0), [`9b84418`](https://github.com/pyreon/pyreon/commit/9b844189403ed062150edff9999d2cae7838f430), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`4843a55`](https://github.com/pyreon/pyreon/commit/4843a55073c4a743522a98f86e5c35223f13c9a4), [`3de1c68`](https://github.com/pyreon/pyreon/commit/3de1c68b460f1f83deb9988192dfa4000ffb25b0), [`ace7751`](https://github.com/pyreon/pyreon/commit/ace7751243383689888779369e45420f62960e25)]:
  - @pyreon/native-compiler@0.53.0
  - @pyreon/core@0.53.0
  - @pyreon/reactivity@0.53.0

## 0.52.0

### Minor Changes

- [#2851](https://github.com/pyreon/pyreon/pull/2851) [`1612ed1`](https://github.com/pyreon/pyreon/commit/1612ed15b80c220d049212b0f62dabccb45aa9e9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `<Audio>` — sound playback on web, iOS and Android.

  Mirrors `<Video>` in shape: same `src` dispatch (a bare name is a bundled
  asset), the same three-value `onStatusChange` vocabulary
  (`waiting`/`playing`/`paused`), and a declarative prop surface rather than a
  player-controller hook.

  **It is deliberately NON-VISUAL, which is the one place it does not mirror
  `<Video>`.** Audio has no view on the native targets — `AVAudioPlayer` and
  Media3 are objects, not views — so there is no `controls` prop. The web's
  browser-styled control bar has no cross-platform counterpart, and a prop that
  silently no-ops on two of three targets is the failure this API family
  refuses; `useScreenOrientation` omits `lock()` for exactly the same reason.
  Compose a transport from Pyreon primitives and drive it with these props.

  `volume` is **clamped** to 0..1 rather than rejected — on all three arms, and
  at emit time too, so `volume={1.7}` bakes as `1` and the generated native
  source is honest about what will actually play. An out-of-range value is a
  caller slip, and refusing to play is a worse answer than the nearest legal
  level.

  The native host is a concrete zero-size view rather than `EmptyView`: a
  modifier attached to `EmptyView` is silently inert, which is how a `<Modal>`
  sheet once shipped that never presented. The playback engine is injected on
  both targets, so the status machine and the clamp are testable with no
  AVFoundation, no Android SDK and no device.

  Adds `useAudioRecorder` alongside it — the input half of the same concept.
  `start()` resolves `false` on a denied microphone permission rather than
  throwing: that is the most likely outcome of the call and an ordinary branch
  in any UI that uses it, so callers get an `if` rather than a `try`, matching
  `useWakeLock.request()`. `stop()` resolves a URL — an object URL on the web,
  a file URL natively — because that is the one representation all three targets
  produce and every consumer can use; a zero-length capture resolves `null`
  rather than an empty URL that plays nothing. Disposal releases the microphone
  tracks, which is what turns the OS recording indicator off.

  And `useCamera` — take a photo through the SYSTEM capture UI on every target.
  It mirrors `useImagePicker` exactly, because the two differ only in which
  system flow they open: `capture()` resolves a URI or `null` and never
  rejects, since a cancel and an unavailable camera are the same outcome to a
  caller. The system UI owns the permission prompt, so there is no permission
  plumbing to get subtly different per platform.

  A CUSTOM in-app viewfinder is deliberately out of scope. An AVCaptureSession
  layer, a CameraX PreviewView and a `<video>` element are not one thing
  wearing three hats, and a surface that only half-crosses is worse than one
  that says what it covers — `useNativeModule` is the escape hatch there, as it
  is for Bluetooth GATT.

  Plus `useSpeech` and `useDeviceMotion`, the last two Tier-1 crossers.

  `useSpeech` CANCELS before each `speak()` — queueing is the platform default
  on all three, so without it a second press talks over the first instead of
  replacing it. Rate, pitch and voice are deliberately out of scope: the
  platforms disagree on ranges and on how voices are identified, so one name
  would mean three different things.

  `useDeviceMotion` has an explicit `start()` rather than listening on mount,
  because an always-on hook would be wrong on all three targets: iOS Safari
  gates the event behind a gesture-triggered prompt, and both native targets
  want start/stop so the sensor is not draining battery for a screen nobody is
  looking at. Where `requestPermission` does not exist (everything but iOS
  Safari) its ABSENCE is a grant, not a failure.

- [#3501](https://github.com/pyreon/pyreon/pull/3501) [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<WebView>` host groups. A hosted page may post the reserved `__pyreonWebViewGroup` messages (join / leave / relay) through the existing `pyreonPostMessage` channel; the host consumes them (they never reach `onMessage`) and fans a relayed string into every other hosted page of the same group via `window.__pyreonWebViewGroupMessage`. `connectWebHost()` gains `joinGroup` / `leaveGroup` / `relay` / `onRelay`, and `parseWebHostGroupMessage` is exported for hosts. The reverse bridge is now always installed on web, matching the native hosts.

- [#3019](https://github.com/pyreon/pyreon/pull/3019) [`a0c4cd7`](https://github.com/pyreon/pyreon/commit/a0c4cd7803dd244b79a8828dca36dff6c34b0b8c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<WebView>` installs the reverse message bridge BEFORE it pushes the first `data`.

  A hosted page commonly reacts to its very first `pyreondata` by sending something
  back — an echo, a ready signal, a rendered-size report. Pushing before
  `window.pyreonPostMessage` exists dropped that first response silently.

  The old order happened to work with `html` (`srcdoc`), where the page's own script
  runs before the host's load handler at all. It broke the moment a page was loaded
  from a bundled file via `src`, where the load is asynchronous and the page's first
  `send()` lands between the push and the injection. Both native runtimes install
  their message handler at WebView construction, so this also stops the web from
  being the odd target out.

- [#2826](https://github.com/pyreon/pyreon/pull/2826) [`b9c82f6`](https://github.com/pyreon/pyreon/commit/b9c82f6123f8d47481557b86b310914f5962a690) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `connectWebHost()` — the reusable guest-side glue for the `<WebView>` bridge, the other half of the WebView-host pattern that lets web-only-rich packages (charts / flow / rich-text / code / document) run 1:1 on iOS/Android by hosting the same web bundle inside a native WebView. A bundle calls `connectWebHost()` to read host-pushed props (`data()` / `onData`, fired on every `pyreondata` push) and send events back (`emit` → the host `onMessage`) — identical code on web, iOS, and Android, so it replaces the hand-rolled `window.__pyreonData` / `window.pyreonPostMessage` wiring with one tested implementation.

- [#2944](https://github.com/pyreon/pyreon/pull/2944) [`5a83e86`](https://github.com/pyreon/pyreon/commit/5a83e86c2c1848de9b318e2fd011963f2125cd4d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Ship `<Transition>` / `<TransitionGroup>` from `@pyreon/primitives` — the animation vocabulary now has an import path that resolves on every target

  PMTC has lowered `<Transition>` and `<TransitionGroup>` to real platform
  animation since M2.7/M2.8 — SwiftUI `.transition(…)` + `.animation(_:value:)`,
  Compose `AnimatedVisibility(enter =, exit =)` — with preset mapping, asymmetric
  enter/leave timing and device proof. But `@pyreon/primitives` exported neither
  name, and the only runtime export lived in `@pyreon/runtime-dom`, which the
  compiler correctly flags web-only. So the one import that worked on web warned
  on native, and the import native accepted did not exist: a fully built
  capability with no reachable door.

  `@pyreon/primitives` now exports both, with a self-contained web
  implementation built on `h()` + `renderEffect` alone (no `@pyreon/runtime-dom`
  dependency — the package keeps its two peer deps, which is what lets it be the
  multiplatform vocabulary).

  The prop contract mirrors the native emitters exactly: `show`, `name`
  (`fade` / `scale-in` / `slide-up|down|left|right`, camelCase and kebab-case
  both accepted), `duration`, `easing`, and the asymmetric
  `enterDuration` / `leaveDuration` / `enterEasing` / `leaveEasing` overrides that
  fall back to the symmetric value. Direction is the direction of travel, so a
  slide-up rises into place from below — matching `.move(edge: .bottom)` and
  `slideInVertically { it }`.

  On web the hidden state is `display:none` on the wrapper rather than an unmount,
  so an animation wrapper never gates its children out of SSR and a hidden
  `<Transition>` contributes no flex `gap`. Only transition LONGHANDS are ever
  assigned, so a consumer's own `transition-delay` survives.

  The native emit is unchanged and asserted byte-identical to the bare-tag form.
  The web-only warnings for `@pyreon/kinetic` and `@pyreon/runtime-dom` now name
  `@pyreon/primitives` as the import that actually crosses, instead of naming a
  tag whose only import was broken.

### Patch Changes

- [#3602](https://github.com/pyreon/pyreon/pull/3602) [`2ac084f`](https://github.com/pyreon/pyreon/commit/2ac084f5c3c762902e38004b3787f806d155d338) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The repo's contributor rules moved from `.claude/rules/` to `.agents/rules/`, and the agent instructions from `CLAUDE.md` to `AGENTS.md`, so they work with any coding agent. Tools that read those files now look in the new places: the MCP `get_anti_patterns` and `get_browser_smoke_status` tools, the lint rule `pyreon/require-browser-smoke-test`, and the `pyreon doctor` doc-claims gate. Messages and comments that pointed at the old paths are updated.

  The six `@pyreon/native-*` packages no longer describe themselves on npm as "PRIVATE / EXPERIMENTAL" or "Not published"; they are published, and their descriptions now say what each one is.

  `@pyreon/mcp`: `get_content_collection` and `get_content_entry` were registered and callable but missing from the manifest, so `mcp_overview` and the API reference did not list them. They are listed now, and `check-mcp-docs` fails when a registered tool and the manifest disagree in either direction.

- [#3677](https://github.com/pyreon/pyreon/pull/3677) [`c12635c`](https://github.com/pyreon/pyreon/commit/c12635c3a9c423ac7b860293b0397583970235dd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Audio>` is now a member of the compiler's canonical primitive set. It was lowered on both targets but missing from `CANONICAL_PRIMITIVES`, so an `<Audio>` the emitter could not read (a non-literal `src`) fell through to generic emit with no warning, while the same `<Video>` warned. A new test checks that the set matches `@pyreon/primitives`' exports, and the per-primitive typecheck suite now compiles `<Audio>` and `<Video>` too (it had pinned the count at 15).

  Docs: the primitive count, which had drifted to 15, 16 and 18 in different places while the package exports 17, is corrected everywhere and now checked by `check-doc-claims`. The primitives manifest fixes `<Scroll>`'s prop name (`axis`, not `direction`) and the `<Link>`, `<Layer>` and `<Modal>` descriptions, and notes that `justify`/`wrap` and `<Link external>` are ignored on iOS and Android. The `prefer-canonical-primitive` lint message no longer quotes a count.

- [#3709](https://github.com/pyreon/pyreon/pull/3709) [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/charts` no longer carries an ECharts-compatibility layer. It is Pyreon's own engine only: `<Chart>` with mark children, the family components, `/svg` and `/engine`.

  - The chart engine drops every `Series` / `ChartSpec` field and helper that only an ECharts option could set: the ECharts bar layout and nice-domain algorithm, label placement and rich text, emphasis/select/blur states, extra and secondary x axes, axis-line / tick / minor-tick / split-area options, grid insets, inverse axes, pictorial symbol layout and the `lines` series. None of them was reachable from `<Chart>`; the generated native engines shrink by the same amount.
  - `<FunnelChart echarts>` is removed; `funnel` covers sorting and alignment.
  - `<GaugeChart dial>` takes a spec built with the new `gaugeDial({ data, … })`, every part defaulted. On iOS and Android `dial` now warns and draws the half-circle track.
  - `visualMap` on `<HeatmapChart>`, `<CalendarChart>` and `<MapChart>` takes a spec built with the new `visualMap({ domain, … })`, which also lowers to native.
  - `<CandlestickChart zoom>` takes a `CandlestickZoom` whose fields are all optional (`inside`, `slider`, `window`, `lock`, `minSpan`, `maxSpan`).
  - `ChartHandle` loses the timeline (`step`, `playing`, `timelineChange`, `timelinePlayChange`), which only an option chart had; the native `PyreonChartHandle` follows.
  - `tweenCmds` passes `clip` / `unclip` through instead of dropping them.

  The native compiler drops the `<OptionChart>` and `<ChartWebView>` lowering. `pyreon/no-web-only-import-in-portable` no longer flags `@pyreon/charts`, which draws natively.

- [#3174](https://github.com/pyreon/pyreon/pull/3174) [`ea669a1`](https://github.com/pyreon/pyreon/commit/ea669a11028d7067e80b8c59bb2f5d35d5cbda1b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Update third-party dependencies to their latest compatible releases,
  extending [#3174](https://github.com/pyreon/pyreon/issues/3174)'s sweep to every package.json the first pass hadn't reached
  (that pass touched only the root manifest, so nothing there tripped the
  Changeset gate — this one edits per-package manifests directly and does).

  Runtime dependencies that reach consumers: `oxc-parser`/`oxc-transform`
  0.147 → 0.148 (`@pyreon/compiler`, `@pyreon/native-compiler`, `@pyreon/lint`
  — `@oxc-project/types` alongside it), `magic-string` 1.2.2 → 1.2.3
  (`@pyreon/compiler`), the CodeMirror 6 family — `@codemirror/search` and
  `@codemirror/state` 6.7.1 → 6.7.2, `@codemirror/legacy-modes` 6.5.3 → 6.5.4
  (`@pyreon/code`), TipTap 3.30.3 → 3.31.2 (`@pyreon/rich-text`), TanStack Query
  5.102.2 → 5.102.8 across `@tanstack/query-core` and its persist/devtools
  companions (`@pyreon/query`, and the shared root override so `@pyreon/http`
  agrees), `@tanstack/table-core` 9.1.2 → 9.2.4 (`@pyreon/table`), the
  pragmatic-drag-and-drop family (`@pyreon/dnd`) — core 3.0.0 → 3.1.0,
  auto-scroll 3.1.0 → 3.2.0, hitbox 2.1.0 → 2.2.0, all in-range within the
  v3 major this repo already adopted.

  Dev-only comparison/tooling bumps across the touched packages: `rolldown`,
  `react-hook-form`, `hotkeys-js`, `axios`, `ky`, `i18next`, `xstate`, `joi`,
  `typia`, `nuqs`, `@tanstack/react-virtual`, `@tanstack/react-table`,
  `@tanstack/react-query`, `motion`, and `mobx-state-tree` 7.4.0 → 8.0.0 — a
  real major, but its own peer range for `mobx` moved `^6.3.0` → `^7.0.0`,
  which matches what this repo already declares (`^7.0.3`); the OLD pin was
  the one silently out of range.

  `happy-dom` deduped to ONE resolved version repo-wide — three stale copies
  (20.11.6/20.12.0/20.13.2) were co-installed before this pass across the ~17
  packages that each pin it independently. The unification target is
  **20.11.6, not the newest 20.13.2** — bumping past 20.11.6 breaks
  `@pyreon/styler`'s `memory-growth.test.ts` deterministically (5/5 local
  runs, plus a CI failure on `test (fundamentals+ui-system+zero)`), a pure
  `environment: 'happy-dom'` test whose eviction-cycle counting depends on
  CSSOM/`cssRules` behavior that changed somewhere between those versions —
  confirmed by isolating the version with an exact pin, not by assumption; 3/3
  clean at 20.11.6, 5/5 failing at 20.13.2. Verified pre-existing on `main`
  (3/3 passes there, at 20.11.6) so this is the same "routine bump, unvetted
  runtime behavior change" shape as the `@tanstack/virtual-core` finding
  below, just caught before push instead of by CI. The one other consumer
  pinning past 20.11.6 — `@happy-dom/global-registrator` in
  `examples/benchmark`, whose own 20.13.2 release requires `happy-dom
  ^20.13.2` as a peer — is reverted to `^20.11.6` alongside it, so the whole
  graph resolves to one version again.

  `examples/benchmark`'s framework competitors were refreshed too so the
  "fastest framework" comparisons stay honest against current releases: Vue +
  `@vue/server-renderer` + `@vue/compiler-dom` 3.5.41 → 3.5.42, Svelte 5.56.10
  → 5.57.0, and Octane 0.1.46 → 0.2.2 (its peer `@octanejs/vite-plugin`
  0.1.46 → 0.1.52 alongside it) — a real minor jump, verified with a clean
  production build before committing to it. Octane 0.2.2 replaces the
  `forBlock` fast-path flag the row-list bench's own doc comment describes
  un-handicapping with a new `fastKeyedForBlock` path; the bench impl still
  reaches it (confirmed by compiling `octane.tsrx` through `octane/compiler`
  0.2.2 and reading the emitted flags), so the comparison stays fair, but
  every previously-published Pyreon-vs-Octane number in
  `.agents/guides/benchmarks/README.md` was measured against 0.1.46 and
  needs re-verification against 0.2.2 before being cited again — flagged
  there, not restated as fact here.

  Held deliberately, each for a stated reason found by actually reading the
  dependency rather than assuming: TypeScript stays capped `<7.0.0` (removes
  the classic Compiler API `@pyreon/compiler`/`@pyreon/mcp`/`@pyreon/cli` are
  built on). `vitest`/`@vitest/browser`/`@vitest/browser-playwright`/
  `@vitest/coverage-v8` stay on 4.1.11 as one locked unit (5.0.0 just went GA
  and changes `clearMocks` to default `true`, tightens `coverage.include`/
  `exclude` matching, and removes several import entrypoints — exactly the
  class of change this repo's `Coverage (Full)` gate has already rotted on
  three times; a real migration, not a version bump). `@changesets/cli`
  2.31.1 → 3.0.1 and `@changesets/changelog-github` 0.7.0 → 1.0.0 stay put:
  1.0.0 ships `"type": "module"` with no CJS export, and this repo's own
  `.changeset/resilient-changelog.cjs` does `require('@changesets/changelog-
  github')` — bumping it would break `changeset version` at release time with
  `ERR_REQUIRE_ESM`, verified by reading the published package's `exports`
  map, not assumed. The root `uuid` override stays at `11.1.1` for the same
  reason, one level removed: it force-pins a transitive dep of `exceljs`
  (`^8.3.0`, itself already outside its own declared range on purpose), and
  `uuid` 12.0.0 dropped CommonJS support entirely — `exceljs`'s own bundled
  code does `require('uuid')`, verified directly in its installed `dist/`, so
  the same ESM-only trap applies one hop further down the graph.

  One more found by actually running the browser test tier, not just typecheck
  and the node/happy-dom suite: `@tanstack/virtual-core` was bumped 3.17.4 →
  3.17.8 in this branch's first pass (a routine-looking override edit, not
  vetted as carefully as the deps above), and it broke
  `@pyreon/virtual`'s real-Chromium `repositions a STAYING row below when row 0
  is remeasured taller` test deterministically (3/3 local runs, plus 3/3 CI
  retries) — bisected down to virtual-core's own 3.17.7 "synchronous
  notification for scroll compensation" change, not to anything else in this
  branch (ruled out `@tanstack/react-virtual`, unrelated — not imported by this
  code path at all; ruled out the `oxc-parser`/`magic-string`/`rolldown`
  bumps too, by reverting each in isolation and rebuilding). Reverted back to
  3.17.4, matching what's currently on `main`, and NOT bumped further.

  This surfaced something that predates this PR: `@pyreon/virtual`'s own
  `package.json` has declared `@tanstack/virtual-core: "^3.17.7"` since an
  earlier fix (commit 973c4e323, "the root overrides pinned
  @tanstack/virtual-core to 3.17.4 while three packages declared ^3.17.7, so
  the installed version did not satisfy its own consumers' declared range")
  — but the root override was only ever bumped to 3.17.4 there, not to
  3.17.7+, so the exact mismatch that fix describes is still live on `main`
  today: the declared floor and the resolved version disagree, silently,
  because the currently-resolved 3.17.4 happens to still pass. Bumping the
  override to actually satisfy the package's own declared range (3.17.7,
  confirmed — not just 3.17.8) is what surfaces the real compatibility break
  in `use-virtualizer.ts`'s remeasurement handling. Left as-is here rather
  than fixed, because closing it needs either updating the wrapper for
  virtual-core's new synchronous-notification timing or re-adjudicating the
  test's assumptions against it — real source-level work, not a version
  bump. Tracked as a known gap, not silently left broken: someone picking
  this up should treat `bun run test:browser` in `@pyreon/virtual` as the
  regression gate, not just `bun run test`, which does not exercise this
  path at all (confirmed: the full node/happy-dom suite passes 1805/1805
  regardless of which virtual-core version is resolved).

- [#2704](https://github.com/pyreon/pyreon/pull/2704) [`1d74edc`](https://github.com/pyreon/pyreon/commit/1d74edc1b85c22714b9ee4b86e8fa9228be2ca93) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Update external dependencies to latest across the workspace: tanstack query/virtual patches, tiptap 3.29.2, codemirror view 6.43.8, shiki 4.4.2, elkjs 0.12, yjs 13.6.32, MCP SDK 1.30, oxc 0.143, magic-string 1.1.0, pragmatic-drag-and-drop 2.0.2, and tooling (vite 8.2.0, playwright 1.62.1 — both previously held back by upstream bugs now fixed). `@pyreon/testing` widens its `@testing-library/jest-dom` peer to `^6.0.0 || ^7.0.0` (v7 verified). TypeScript stays capped `<7.0.0` (TS7 removed the classic Compiler API); `@tanstack/table-core` stays on v8 (v9 is a structural API rewrite that would break `@pyreon/table`'s public options surface — tracked as its own migration).

- [#3557](https://github.com/pyreon/pyreon/pull/3557) [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Stop publishing the build's bundle-analysis report.

  `vl_rolldown_build` writes an HTML treemap per entry into `lib/analysis/`, and
  54 packages published it: every install downloaded a build report (258 KB for
  `@pyreon/charts`) that is not part of the package. Their `files` now exclude
  `lib/analysis`, as ten packages already did. `pyreon doctor`'s distribution
  gate enforces it twice: a `vl_rolldown_build` package that publishes `lib`
  must exclude the report, and the live `npm pack --dry-run` probe fails if the
  tarball carries one.

- [#3579](https://github.com/pyreon/pyreon/pull/3579) [`411a373`](https://github.com/pyreon/pyreon/commit/411a3735a340bae20370de806eb3650b153b05ce) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A changed `html` now reloads a web-hosted page, as it already did on iOS and Android. The web `<WebView>` and the `FlowWebView`, code and rich-text wrappers each read `html` once at setup, so a reactive swap kept the first page running forever. The new document gets the reverse bridge and the current `data` on load, the same as the first one.
- Updated dependencies [[`2ac084f`](https://github.com/pyreon/pyreon/commit/2ac084f5c3c762902e38004b3787f806d155d338), [`d5f19b9`](https://github.com/pyreon/pyreon/commit/d5f19b9700962305b1cc4fd0e5da603ec884e759), [`8563e97`](https://github.com/pyreon/pyreon/commit/8563e97ee5fd91daa6d74547c712ae6b71cffb47), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`9045709`](https://github.com/pyreon/pyreon/commit/9045709020995c37692eb2a9a6ecd65f6b8c6e30), [`57b94ed`](https://github.com/pyreon/pyreon/commit/57b94ed8cd4b2aa9d5bd16e52d39edcdb7056c62), [`1c70f68`](https://github.com/pyreon/pyreon/commit/1c70f68b69a7e9f60eb7d565bf8797a155353743), [`99a1888`](https://github.com/pyreon/pyreon/commit/99a188821c005c4750c3daf98fd2d0863a0e3b58), [`e56abb6`](https://github.com/pyreon/pyreon/commit/e56abb6b44873164473b085e0e64838e7d9e7012), [`9f02726`](https://github.com/pyreon/pyreon/commit/9f0272677bd083fb50998335257e31e44766e85d), [`cc455e8`](https://github.com/pyreon/pyreon/commit/cc455e84d9ed7d682d963d44b25cd3c4bb89c7c8), [`6a7c0f1`](https://github.com/pyreon/pyreon/commit/6a7c0f1bb21f285fce47fe67492ce9a14c20fd6a), [`cf50c79`](https://github.com/pyreon/pyreon/commit/cf50c79668fa46510df17f76906520c53d6e0e4a), [`f2194d5`](https://github.com/pyreon/pyreon/commit/f2194d544ca7fc10dcc64b2aeb1c97dc923eabfe), [`e6b70a5`](https://github.com/pyreon/pyreon/commit/e6b70a5c80ed7c9f338a6a750296ebe89e9dd9c2), [`cbd6459`](https://github.com/pyreon/pyreon/commit/cbd6459970423b7f7d94883685ae7c753895f1d9), [`ea4e50a`](https://github.com/pyreon/pyreon/commit/ea4e50ab7d97d84f2bd5518ea747280c34805611), [`c8c47f7`](https://github.com/pyreon/pyreon/commit/c8c47f7c1b1853c4fde3247d5d7618cab03b6c4f), [`d114ff8`](https://github.com/pyreon/pyreon/commit/d114ff8c83ac98acb0c421d0ee3217e43d4d713b), [`50d9324`](https://github.com/pyreon/pyreon/commit/50d93245d8e28ba0a3c8217bd83a50d3dd6719d3), [`317367a`](https://github.com/pyreon/pyreon/commit/317367a9ade57b9aefd036441ebb397c8e3d1dc2), [`5c5e246`](https://github.com/pyreon/pyreon/commit/5c5e246832453a94e5ce112d11c9109d800d2889), [`384cb23`](https://github.com/pyreon/pyreon/commit/384cb23669ef897b74206c9441b8982a71729367), [`4f75a72`](https://github.com/pyreon/pyreon/commit/4f75a72ebbc4223a88d9ffc2ce950d962aa973a4), [`773f9df`](https://github.com/pyreon/pyreon/commit/773f9dfaafaed05a06b252b1f83a0f7d970dbb8d), [`3dba9dc`](https://github.com/pyreon/pyreon/commit/3dba9dceec5dc96c34686b70604b6d79939655a2), [`d98b60d`](https://github.com/pyreon/pyreon/commit/d98b60d48ec42e1cf4cc6f22e20262000384676a), [`e44dcc7`](https://github.com/pyreon/pyreon/commit/e44dcc7124a5617f95ddb69786be262a35280d5f), [`768f104`](https://github.com/pyreon/pyreon/commit/768f104018ced7568dde1c99990a21c273e924ec), [`87b581a`](https://github.com/pyreon/pyreon/commit/87b581a6a28433116c9a6c8364fbb8e3cab15760), [`9593fbc`](https://github.com/pyreon/pyreon/commit/9593fbc44375cc00f57865790a798bd53e479551), [`24c4019`](https://github.com/pyreon/pyreon/commit/24c4019d3e2527bf063d65d62bf574b00965d1e4), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`d0e57b2`](https://github.com/pyreon/pyreon/commit/d0e57b27ccbf9b4b90521235186a003f3d6bc3ca), [`fabd888`](https://github.com/pyreon/pyreon/commit/fabd888ac865155a5af687f1706bf918c6419f19), [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832), [`5438e9a`](https://github.com/pyreon/pyreon/commit/5438e9a7496e4c6e5dac43bc03ab90459d147a59), [`5af143d`](https://github.com/pyreon/pyreon/commit/5af143d746be81a4a0d688243f123d532c455553), [`2bef24d`](https://github.com/pyreon/pyreon/commit/2bef24df3d5c86d709509906d4d1e831357b41c6), [`f4e9268`](https://github.com/pyreon/pyreon/commit/f4e9268a750318ceb5f7d2dc40c185a53e6b5299), [`c26fcef`](https://github.com/pyreon/pyreon/commit/c26fcef861ec794ca7f0e0b2163d84f7b58c0866), [`127e5d6`](https://github.com/pyreon/pyreon/commit/127e5d65cd2a3cea8457a1bd6f397b75c0ad4597), [`50caf2d`](https://github.com/pyreon/pyreon/commit/50caf2d3f97fefa7afa6105e38c7f5940c427b5d), [`c7feb0b`](https://github.com/pyreon/pyreon/commit/c7feb0b726ea78ef7b6a4d3a17e8ae85df471a67)]:
  - @pyreon/core@0.52.0
  - @pyreon/reactivity@0.52.0

## 0.51.0

### Minor Changes

- Add `useNativeModule` / `defineNativeModule` — the FFI escape hatch for user-defined native modules. (7417fdb)

  Platform services were previously recognised by hard-coded hook name inside the PMTC compiler, so adding any capability the framework did not ship (Bluetooth, ARKit, a payments or analytics SDK) required a framework PR. `<NativeIOS>` / `<NativeAndroid>` did not help: they compile their children through the normal canonical-primitive path, so they BRANCH between platforms rather than hosting raw platform code.

  `useNativeModule<T>('Name')` lowers to an instance of a class the app provides — `Name()` on iOS, `Name(context)` on Android — and passes member calls through verbatim, so the platform compiler type-checks the surface. `await mod.method()` composes with the existing async lowering with no extra machinery. On web the same call resolves the implementation registered by `defineNativeModule`, so one source still runs on all three targets; `hasNativeModule` feature-gates without throwing.

  The module name must be a string literal at the call site and a valid identifier (it is emitted verbatim as a native type name); anything else is a named compiler warning and the declaration is skipped rather than mis-emitted.

  Device-proven on iOS (XCUITest asserts a value produced by an app-provided `DeviceInfo` Swift class) with the Android half asserted in the Compose instrumented test.

- `<Press>` gains the swipe vocabulary: `onSwipeLeft` / `onSwipeRight` fire on a horizontally-dominant ≥40px pointer delta. On web a pointer-delta polyfill (a swipe suppresses the same gesture's click, so one gesture is never both a swipe and a press); via PMTC, iOS lowers to a simultaneous `DragGesture` (taps still fire `onPress`) and Android to `pointerInput { detectHorizontalDragGestures }` (direction-locked — taps and vertical scrolls pass through). (9154c8a)
- `<Video src autoPlay? loop? muted? controls? onStatusChange?>` — the canonical video-playback primitive. Web `<video>` (playsinline, media events → `onStatusChange`); iOS `PyreonVideoPlayer` (AVKit `VideoPlayer` over `AVPlayer`, KVO `timeControlStatus` → the same `waiting`/`playing`/`paused` vocabulary); Android `PyreonVideoPlayer` (Media3 ExoPlayer in an `AndroidView`, `Player.Listener`). The create-multiplatform Android template gains the media3 artifacts — and the okhttp artifact the runtime srcDir has required since the networking arc (absent from the template, masked because scaffolds install the runtime from npm, which lagged the workspace; the next release would have shipped scaffolded Android apps uncompilable). (5ca9b4c)

### Patch Changes

- Tests for the two modules that landed under-covered today and turned `Coverage (Full)` red on every main run. (3c79989)

  `<Video>` (the canonical media primitive) shipped at 8.33% statements, dragging `@pyreon/primitives` to 96.78% against its 99% gate. It now has happy-dom coverage for the whole contract: src dispatch (bare name → bundled asset, absolute URL and path-style pass through untouched), the autoplay/loop/muted defaults, unconditional `playsinline`, dimension resolution, and the three-media-event → `onStatusChange` mapping where `pause` → `'paused'` is the rename most likely to be got wrong. 96.78% → 99.73%.

  `hydration-plan.ts` (row-plan replay hydration) shipped at 72.57% statements / 59.34% branches. The new tests target its BAIL contract, which is where a fast path's correctness actually lives — every row shape outside the supported grammar must be refused rather than half-understood — plus `tplAdoptVerify`. 72.57% → 78%.

- `@pyreon/loom`: the phantom detector now recognizes the DefinitelyTyped (19ee507)
  pattern (a declared `@types/x` twin satisfies a type-only import of `x`,
  scoped names included), the lexical scanner requires the import KEYWORD to
  sit in code (a `from '…'` inside a string — rule messages, fix catalogs,
  generated examples — never scans as an import), subtrees with their own
  package.json are separate units, and a root `loom.ignore` (reason
  REQUIRED) downgrades findings to info with the reason attached — never a
  silent drop.

  The other packages: devDependency range alignment only (same-major sync
  surfaced by `loom scan`); no runtime change.

- Every package manifest now declares its MULTIPLATFORM story as data: (4e53471)
  `multiplatform: { tier: 'shared' | 'service-backend' | 'web-only', rationale }`
  (a discriminated union — `web-only` REQUIRES the rationale sentence). The
  assignments transcribe the classification the multiplatform docs and the PMTC
  compiler's own `WEB_ONLY_PACKAGES` registry already maintain, and the new
  `check-multiplatform-tier` gate (validate-fast family) holds the contract:
  a manifest without a tier, a published package with neither manifest nor
  explicit exemption, a `web-only` without a rationale, or a stale generated
  tier table all fail CI — so a new package can never again silently default
  to web-only while the ecosystem advertises "one codebase, three targets".

  No runtime change in any package: manifests are docs-pipeline inputs and are
  stripped from published tarballs; every generated surface (llms, MCP
  api-reference, reference pages) is byte-identical.

- Updated dependencies:
  - @pyreon/reactivity@0.51.0
  - @pyreon/core@0.51.0

## 0.50.0

### Patch Changes

- Updated dependencies [[`f3f5d3b`](https://github.com/pyreon/pyreon/commit/f3f5d3b70d2bd19b23b802ea21ad8ba9d5e416a7)]:
  - @pyreon/core@0.50.0
  - @pyreon/reactivity@0.50.0

## 0.49.0

### Patch Changes

- Updated dependencies [[`41049d8`](https://github.com/pyreon/pyreon/commit/41049d897a1804d92ac0f599a48493e9a7a0fa85), [`d935083`](https://github.com/pyreon/pyreon/commit/d935083033edd2c0e74c8fa71e46d9dfcdb661e7)]:
  - @pyreon/core@0.49.0
  - @pyreon/reactivity@0.49.0

## 0.48.0

### Patch Changes

- Updated dependencies [[`a333656`](https://github.com/pyreon/pyreon/commit/a333656ac79c7a43163b0a07f593aa71a59e124d), [`3f1120a`](https://github.com/pyreon/pyreon/commit/3f1120aaa5ee69b85f5de56681a655ba30bf0f67), [`9b5cb93`](https://github.com/pyreon/pyreon/commit/9b5cb9312fc46ddeaede34df600e63ef4ce16023), [`1fa3347`](https://github.com/pyreon/pyreon/commit/1fa33473514e64ebc07e3e75ad818fe1a9f89245)]:
  - @pyreon/reactivity@0.48.0
  - @pyreon/core@0.48.0

## 0.47.0

### Patch Changes

- Updated dependencies [[`9799d6b`](https://github.com/pyreon/pyreon/commit/9799d6bfa1c3f99fa38f4375eebd330c2df0a715)]:
  - @pyreon/core@0.47.0
  - @pyreon/reactivity@0.47.0

## 0.46.0

### Patch Changes

- [#2280](https://github.com/pyreon/pyreon/pull/2280) [`ac1e2f4`](https://github.com/pyreon/pyreon/commit/ac1e2f445468139132b32f1e27f0f21f2d0d3a08) Thanks [@vitbokisch](https://github.com/vitbokisch)! - docs(primitives): document `init`/`resetPrimitivesConfig` and name the full escape-hatch trio in the manifest. Adds the router-agnostic runtime-config entry (`init({ navigate })` upgrades `<Link>` from a full-reload `<a href>` to SPA navigation; `resetPrimitivesConfig` clears it for tests) — a real footgun that was undocumented. Also renames the escape-hatch entry `Web` → `Web / NativeIOS / NativeAndroid` so all three components are discoverable by name, with a source-verified summary (`<NativeIOS>`/`<NativeAndroid>` return null on web; PMTC emits their children only on the native target). Regenerates the MCP api-reference + docs-site reference page.

- Updated dependencies [[`75a49be`](https://github.com/pyreon/pyreon/commit/75a49befac42202c8237911aa4b111efbbfb1a61), [`cc5250d`](https://github.com/pyreon/pyreon/commit/cc5250d4022638286a0bf89facffb5a585fe2a18), [`19c1ce1`](https://github.com/pyreon/pyreon/commit/19c1ce12a54305ac875d1b19682ecf084addc607), [`f67f3fe`](https://github.com/pyreon/pyreon/commit/f67f3fe451f0aeeb74a024501d30f593ce50b7ff), [`d93e7d3`](https://github.com/pyreon/pyreon/commit/d93e7d3f9a4d679b25a3fc646d99673c2fe276c5), [`3124522`](https://github.com/pyreon/pyreon/commit/31245225c087922575846fa644f93523ff6e1435)]:
  - @pyreon/reactivity@0.46.0
  - @pyreon/core@0.46.0

## 0.45.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.45.0
  - @pyreon/reactivity@0.45.0

## 0.44.0

### Patch Changes

- Updated dependencies [[`d859370`](https://github.com/pyreon/pyreon/commit/d8593704b0941ef0e51a427147ebce2a385ecae3)]:
  - @pyreon/reactivity@0.44.0
  - @pyreon/core@0.44.0

## 0.43.1

## 0.43.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.43.0
  - @pyreon/reactivity@0.43.0

## 0.42.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.42.0
  - @pyreon/reactivity@0.42.0

## 0.41.2

## 0.41.1

## 0.41.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.41.0
  - @pyreon/reactivity@0.41.0

## 0.40.0

### Patch Changes

- Updated dependencies [[`c184330`](https://github.com/pyreon/pyreon/commit/c184330594a7726c4f1f1095cc3a785cfe9ef3f7), [`ed364d2`](https://github.com/pyreon/pyreon/commit/ed364d2a34f4b74df94c02f3c2e630b96a4f2e7f)]:
  - @pyreon/reactivity@0.40.0
  - @pyreon/core@0.40.0

## 0.39.0

### Patch Changes

- Updated dependencies [[`fa95aba`](https://github.com/pyreon/pyreon/commit/fa95aba3aebc24d0178093cd89870b8807beca72), [`794fb27`](https://github.com/pyreon/pyreon/commit/794fb27e6fa67e71608b603cd627cf4eff61a102), [`f7083e5`](https://github.com/pyreon/pyreon/commit/f7083e5a56768fb67e097ec9bc6ee6d1bc6e0d09), [`c82687c`](https://github.com/pyreon/pyreon/commit/c82687c07a2b2ba976787dea74bc891f72a1165a)]:
  - @pyreon/reactivity@0.39.0
  - @pyreon/core@0.39.0

## 0.38.0

### Patch Changes

- Updated dependencies [[`cfa422f`](https://github.com/pyreon/pyreon/commit/cfa422fdb6985e50c74e06cf0f4c1318213d6303), [`0376a3d`](https://github.com/pyreon/pyreon/commit/0376a3ddc75dd1fbee582e7cabe98beb01d60073), [`6ee46e7`](https://github.com/pyreon/pyreon/commit/6ee46e7dca1cb01aacaa7c61ef5dbbcf12b30668)]:
  - @pyreon/reactivity@0.38.0
  - @pyreon/core@0.38.0

## 0.37.1

## 0.37.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.37.0
  - @pyreon/reactivity@0.37.0

## 0.36.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.36.0
  - @pyreon/reactivity@0.36.0

## 0.35.0

### Minor Changes

- [#1809](https://github.com/pyreon/pyreon/pull/1809) [`4ae20c2`](https://github.com/pyreon/pyreon/commit/4ae20c27a7da9d39395b54f05c8f4fce983cf3b6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `accessibilityRole` to the cross-platform `AccessibilityProps` vocabulary — a constrained, cleanly-mapping semantic-role enum (`'button' | 'image' | 'header'`) that lowers to the native a11y model on every target: web `role` (`button`/`img`/`heading`), iOS accessibility traits (`.isButton`/`.isImage`/`.isHeader`), and Android Compose `Role.Button`/`Role.Image` / `heading()`. Write the role once; each platform emits its idiom. (The PMTC Swift/Kotlin emit + stubs are in the private `@pyreon/native-compiler`.)

- [#1758](https://github.com/pyreon/pyreon/pull/1758) [`901dd41`](https://github.com/pyreon/pyreon/commit/901dd41924b1ba768fadc794dab63514da84ce24) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add a cross-platform accessibility vocabulary (`AccessibilityProps`) to every
  canonical primitive: `accessibilityLabel` and `accessibilityHidden`. These are
  platform-NEUTRAL a11y props — write them once and each target lowers them to
  its native a11y model (`accessibilityLabel` → web `aria-label` / iOS
  `.accessibilityLabel` / Android `semantics { contentDescription }`;
  `accessibilityHidden` → web `aria-hidden="true"` / iOS `.accessibilityHidden` /
  Android `semantics { invisibleToUser }`).

  **Web lowering ships now** (via `collectPassthroughAttrs`): a raw
  `aria-label`/`aria-hidden` still wins as the explicit web override, and
  `accessibilityHidden` emits the string `"true"` (never presence-only `""`,
  which assistive tech ignores). The iOS/Android PMTC emit is a tracked
  follow-up — until it lands, native targets render without the a11y attribute
  (graceful, no crash). Prefer these over raw `aria-*` (web-only) so the same
  component is accessible on every target.

- [#1824](https://github.com/pyreon/pyreon/pull/1824) [`e58e897`](https://github.com/pyreon/pyreon/commit/e58e89735a5700796048b918628e546b347d99a7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The web `<Toggle>` now renders `<input type="checkbox" role="switch">` instead of a bare checkbox. It keeps the checkbox's universal keyboard + form behavior (Space toggles, `checked` drives `aria-checked`) but assistive tech now announces it as an on/off **switch** — matching the iOS `Toggle` / Android `Switch` it lowers to on native targets, so the same `<Toggle>` is announced consistently on every platform. The W3C Switch pattern explicitly endorses `input[type=checkbox][role=switch]`. No interaction or API change; web-only (the native PMTC emit is unaffected).

### Patch Changes

- [#1664](https://github.com/pyreon/pyreon/pull/1664) [`c7c27e8`](https://github.com/pyreon/pyreon/commit/c7c27e8b14aae2852ffcb3ab513b560b06a2ce3a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add the missing MIT `LICENSE` file. `@pyreon/primitives` is published with `LICENSE` in its `files` array but the file itself was absent from the package, so the published tarball shipped without a license. Adds the standard MIT license (identical to its sibling `@pyreon/core` packages) — no code change.

- [#1634](https://github.com/pyreon/pyreon/pull/1634) [`243ed9a`](https://github.com/pyreon/pyreon/commit/243ed9a1876867dbf67d61c0879a6738c81808a8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/primitives` now has a manifest, so the 15 canonical multiplatform primitives (Stack/Inline/Layer/Scroll/Spacer/Text/Heading/Image/Icon/Button/Press/Link/Field/Toggle/Modal) plus `<WebView>` and the `<Web>`/`<NativeIOS>`/`<NativeAndroid>` escape hatches are queryable via the MCP `get_api` tool (and appear in `llms.txt` / `llms-full.txt`). Each entry documents the real props, the per-target mapping (DOM / SwiftUI / Compose), and the native gotchas (e.g. `<Inline>` is a non-wrapping `Row` on Android, `onPress`/`onChangeText` canonical handlers). This is the AI-facing primitive reference for building multiplatform apps one-shot; pair it with `get_pattern({ name: "multiplatform" })`.

- Updated dependencies [[`1f29c4b`](https://github.com/pyreon/pyreon/commit/1f29c4b9791e6ad96901ca0e2b90e5335b803895), [`02b77ae`](https://github.com/pyreon/pyreon/commit/02b77aed6b4383554b3458e408b462098fc3e708), [`35d440a`](https://github.com/pyreon/pyreon/commit/35d440a44d92ac913cf19f3f8e21b4603458a165)]:
  - @pyreon/core@0.35.0
  - @pyreon/reactivity@0.35.0

## 0.34.0

### Minor Changes

- [#1583](https://github.com/pyreon/pyreon/pull/1583) [`e81506f`](https://github.com/pyreon/pyreon/commit/e81506ff3ad55054a3b7ad3e2c1c379a1c5143cc) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add the escape-hatch primitives `<Web>` / `<NativeIOS>` / `<NativeAndroid>` — Layer-4 per-platform branch selection for multiplatform apps. Exactly one branch renders per target: on web, `<Web>` renders its children and `<NativeIOS>`/`<NativeAndroid>` render nothing; the PMTC compiler mirrors this on native (iOS emits the `<NativeIOS>` branch, Android the `<NativeAndroid>` branch, each dropping the others). This lets one source carry a platform-specific subtree — e.g. a web-only-rich chart behind `<Web>` and a native equivalent behind `<NativeIOS>`/`<NativeAndroid>` — and is the foundation for the heavy-viz multiplatform story (the planned `<WebView>` embed builds on it). Verified end-to-end: a scaffolded app using all three builds on both an Android emulator and an iOS Simulator, and the web runtime renders the matching branch only.

- [#1603](https://github.com/pyreon/pyreon/pull/1603) [`1c2bf3b`](https://github.com/pyreon/pyreon/commit/1c2bf3b8cf8ab68f6fb4af1a6ceca6c34ce902ef) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(native): `<WebView data={signal}>` live-data bridge

  `<WebView>` gains a `data` prop — reactive data pushed into the hosted page as `window.__pyreonData` (a `pyreondata` event fires on change), so a chart/flow hosted in a WebView follows signals **without reloading**. On web the iframe's `contentWindow.__pyreonData` is set directly (same-origin / srcdoc); on native (via PMTC) the value is JSON-encoded and pushed via `evaluateJavaScript` / `evaluateJavascript`.

- [#1584](https://github.com/pyreon/pyreon/pull/1584) [`6176e46`](https://github.com/pyreon/pyreon/commit/6176e46996a4e946f8324535d661b2c9f5598b2b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add the `<WebView>` primitive — the native host that embeds web content inside a native shell, the unlock for using web-only-rich viz (`@pyreon/charts` / `@pyreon/flow` / heavy tables) in a multiplatform analytical app. `<WebView html="…" />` (inline HTML) or `<WebView src="…" />` (a local bundled asset — policy-safe — or a remote URL) compiles to a `WKWebView` on iOS (`PyreonWebView` in `@pyreon/native-runtime-swift`), an Android `WebView` via `AndroidView` (`PyreonWebView` in `@pyreon/native-runtime-kotlin`), and an `<iframe>` on web. Proven end-to-end: a `.tsx` using `<WebView html="…SVG chart…">` builds, installs, launches, and runs on both an iOS Simulator and an Android emulator. v1 requires a static `html`/`src` string (a dynamic value warns + emits an empty host); the reactive signal bridge is the planned follow-up. Pairs with the `<Web>`/`<NativeIOS>`/`<NativeAndroid>` escape hatches to render charts inline on web and via a hosted webview on native, from one source.

- [#1610](https://github.com/pyreon/pyreon/pull/1610) [`3e79430`](https://github.com/pyreon/pyreon/commit/3e7943046b11777123e45ea777ba134daee8a0a6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(primitives): `<WebView onMessage>` reverse bridge — the hosted page sends strings back to the host via the unified `window.pyreonPostMessage("…")` API, delivered to the `onMessage` callback. On web the parent defines `window.pyreonPostMessage` on the iframe (same-origin / `srcdoc`); on iOS it's a `WKScriptMessageHandler` and on Android a main-thread-marshalled `@JavascriptInterface` (PMTC-emitted). Enables webview-hosted viz (charts / flow) to drive native signals — e.g. a tapped chart bar updating a native selection.

### Patch Changes

- [#1601](https://github.com/pyreon/pyreon/pull/1601) [`66d44c5`](https://github.com/pyreon/pyreon/commit/66d44c58920bf81848e9ba858c413a88727a3c65) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Internal: remove provably-unreachable defensive branches + harden test coverage
  (no behavior change).

  `SizedMap.set`'s eviction and `Cell.listen`'s promote-to-Set both guarded a
  value that the surrounding invariant guarantees is always defined
  (`maxEntries >= 1` ⇒ non-empty map on evict; the promote branch only runs when
  a single listener exists). Replaced the dead `!== undefined` / truthy guards
  with a documented type assertion (the codebase's sanctioned pattern for
  provably-safe paths), eliminating uncoverable branches. SizedMap → 100% branch
  coverage; reactivity branch coverage improved. Added selector tests for the
  3rd-subscriber and selection-leaves-a-multi-subscriber-key paths.

  `@pyreon/head`'s `createNewTag` SSR guard is documented + `v8 ignore`d as the
  unreachable defensive guard it is (the only caller, `syncDom`, already returns
  on `document === undefined`); added a node-environment test that exercises the
  true SSR function-input path of `useHead`. head → 100% statements/functions/
  lines, 98.3% branches.

  `@pyreon/primitives`' web `<Button>` drops an uncoverable `?? {}` fallback in
  favor of a documented assertion (the `primary` key is statically defined).
  Added targeted tests for the residual web-primitive branches — plain-value
  (non-signal) `value`/`checked`, the asset-name `src` dispatch, and the defensive
  guard false-paths in Field/Text/Press/WebView. primitives → 100% across all four
  metrics.

  `@pyreon/runtime-server` gains SSR edge-case + dev-mode/prod-mode coverage
  (documenting that `__DEV__` is a module-load constant, so both gate sides need
  separate NODE_ENV runs) and three documented `v8 ignore`s for genuinely-
  unreachable defensive arms (the outside-ALS context-stack fallback, the
  For-symbol function-each the For component pre-resolves, the stream context-store
  nullish fallback). statements/functions/lines → 98%+, branches 88.4% → 95.2%
  (a pre-existing RED branch gate, now green). No behavior change.

  `@pyreon/create-zero`'s `listFiles` walk uses a plain `else` for the
  non-directory case (a template tree is files-or-dirs only — no symlinks), and
  gained `substitute` tests covering the unknown-`{{key}}`-kept-verbatim branch.
  create-zero → 100% statements/functions/lines, 98.7% branches (one defensive
  unreachable branch remains in the dep-version resolver).

- Updated dependencies [[`66d44c5`](https://github.com/pyreon/pyreon/commit/66d44c58920bf81848e9ba858c413a88727a3c65)]:
  - @pyreon/reactivity@0.34.0
  - @pyreon/core@0.34.0

## 0.33.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.33.0
  - @pyreon/reactivity@0.33.0

## 0.32.0

### Minor Changes

- [#1530](https://github.com/pyreon/pyreon/pull/1530) [`6ea99ae`](https://github.com/pyreon/pyreon/commit/6ea99ae5ec9724b457459a180798abb7183b941f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Image asset pipeline (multiplatform production Phase 1): the web `<Image>` primitive now resolves BARE src names (`logo.png` — no scheme, no slash) to `/assets/<name>` so the same shared source that bundles via Assets.xcassets (iOS) / res/drawable density buckets (Android) serves the materialized copy on web. The `create-multiplatform` scaffold's build scripts run the new `pyreon-native assets` step automatically when an `assets/` directory exists.

- [#1536](https://github.com/pyreon/pyreon/pull/1536) [`e9d5128`](https://github.com/pyreon/pyreon/commit/e9d51287ff8beb5951456023a60c50714670d0d7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Custom fonts in the multiplatform asset pipeline: `<Text font="Name">` / `<Heading font="Name">` render a bundled `.ttf`/`.otf` from the shared `assets/` dir. iOS bakes the font's PostScript name (read from the sfnt name table — `Font.custom` rejects the filename and silently falls back otherwise); Android resolves `res/font` at runtime; web sets `font-family`.

### Patch Changes

- Updated dependencies [[`0e38332`](https://github.com/pyreon/pyreon/commit/0e3833212e93ec90994edfccb5f2966f9eb0e926), [`0c1ea1e`](https://github.com/pyreon/pyreon/commit/0c1ea1e89e4228e84367efd5d2cb334808955a25), [`e36bbe5`](https://github.com/pyreon/pyreon/commit/e36bbe52e7f1417a703b4e6ce23281c448d9132f), [`65ccdf2`](https://github.com/pyreon/pyreon/commit/65ccdf2ad95a16b676b58948acea51f957e5cf62), [`7f89196`](https://github.com/pyreon/pyreon/commit/7f89196dd3d99f61b0bba032481b9d389fdd8264)]:
  - @pyreon/core@0.33.0
  - @pyreon/reactivity@0.33.0

## 0.31.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.33.0
  - @pyreon/reactivity@0.33.0

## 0.30.0

### Patch Changes

- Updated dependencies [[`6feb9d4`](https://github.com/pyreon/pyreon/commit/6feb9d4bc8cc873191bfe97fac0afb88d5135388), [`883e69b`](https://github.com/pyreon/pyreon/commit/883e69baed47d77eb79f4dd09b87da96a0b52894), [`4efa71b`](https://github.com/pyreon/pyreon/commit/4efa71b83af84b9310681ed213a331842248bb65), [`960bb0f`](https://github.com/pyreon/pyreon/commit/960bb0f139839de49508d836878b98556b1c7d07), [`b720267`](https://github.com/pyreon/pyreon/commit/b720267f0d9fbe260398c56d49834dc1dd2b09fb)]:
  - @pyreon/reactivity@0.33.0
  - @pyreon/core@0.33.0

## 0.29.0

### Patch Changes

- Updated dependencies [[`c54ce0f`](https://github.com/pyreon/pyreon/commit/c54ce0f284dab0335d9b597488ba75c6dea92b43), [`6d3e085`](https://github.com/pyreon/pyreon/commit/6d3e085183ec42883a842967afe22f806f0ea21d), [`c2874df`](https://github.com/pyreon/pyreon/commit/c2874df8f2b07b19aaa7a64c2f9ff2ab6b11d2f0), [`e1139cc`](https://github.com/pyreon/pyreon/commit/e1139cc20447860a2c0e547e6fc0ed67f359e1fe)]:
  - @pyreon/reactivity@0.33.0
  - @pyreon/core@0.33.0

## 0.28.1

### Patch Changes

- [#1210](https://github.com/pyreon/pyreon/pull/1210) [`9be0265`](https://github.com/pyreon/pyreon/commit/9be0265553ff756383b21f9c0ab556949d7cadb0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - test(coverage): bulk-bump 31 packages' `statements` threshold 94 → 95 (already passing)

  PR 1 of the "whole-repo coverage ≥ 95%" initiative (user-approved sequence:
  by-gap-size, start with quick wins).

  Every package in this bump is **already reporting ≥ 95% actual** per
  `bun scripts/check-coverage.ts`. Locking the configured threshold in
  match prevents regressions and lets the `Coverage (Full)` CI gate enforce
  the new floor.

  **No runtime changes, no test additions** — pure config update.
  Drift-detection in `BELOW_FLOOR_EXEMPTIONS` was triggered for two
  exemption entries (`@pyreon/code`, `@pyreon/kinetic`) which had been
  listed with `currentStatements: 94`; updated to 95 with the new reason
  documenting the lift.

  Packages bumped (current actual in parens):

  - @pyreon/attrs (100), @pyreon/coolgrid (100), @pyreon/table (100), @pyreon/toast (100)
  - @pyreon/rocketstyle (99.41), @pyreon/primitives (99.26), @pyreon/i18n (99.21), @pyreon/validation (99.12)
  - @pyreon/rx (98.45), @pyreon/kinetic (98.24), @pyreon/feature (98.11), @pyreon/head (97.97), @pyreon/flow (97.94), @pyreon/form (97.94), @pyreon/document-primitives (97.82), @pyreon/preact-compat (97.68), @pyreon/server (97.54), @pyreon/svelte-compat (97.42), @pyreon/validate (98.69), @pyreon/dnd (97.33)
  - @pyreon/query (96.79), @pyreon/mcp (96.52), @pyreon/unistyle (96.36) [already 95], @pyreon/reactivity (96.13), @pyreon/connector-document (96.05), @pyreon/react-compat (96.03) [already 95]
  - @pyreon/storage (95.6), @pyreon/permissions (95.38), @pyreon/url-state (95.13), @pyreon/runtime-dom (95.02), @pyreon/code (95.02), @pyreon/core (95.68), @pyreon/vite-plugin (95.32)

  Pre-existing CI failures NOT addressed in this PR (separate follow-ups):

  - @pyreon/sized-map: 0% reported by check-coverage.ts (test detection bug — Tier 5)
  - @pyreon/styler: 93.16% < 94% threshold (Tier 3)
  - @pyreon/ui-core: 90.94% < 94% threshold (Tier 4)
  - @pyreon/zero: 91.65% < 94% threshold (Tier 4)
  - @pyreon/runtime-dom: branches 85.78% < 88% threshold (Tier 6)

  Next PR (Tier 2): close the < 1pt gaps on charts, elements, hooks,
  hotkeys, lint, router, state-tree with focused test additions.

- [#1290](https://github.com/pyreon/pyreon/pull/1290) [`d716811`](https://github.com/pyreon/pyreon/commit/d716811ec3bb853b628c3d28d710b6a34b20beb3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lift branch coverage 93.4% → 95.43%. Added fallback tests for `resolveSpace` / `resolveColor` / `resolveRadius` covering the out-of-range numeric index, unknown semantic name, unknown color token, and unknown radius defensive `?? '0'` / `?? text` paths in `web/tokens.ts`. Bumped vitest `branches: 85 → 95`.

## 0.28.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.33.0
  - @pyreon/reactivity@0.33.0

## 0.27.1

## 0.27.0

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.33.0
  - @pyreon/reactivity@0.33.0

## 0.26.3

## 0.26.2

## 0.1.0

### Patch Changes

- Updated dependencies [[`885d6d9`](https://github.com/pyreon/pyreon/commit/885d6d95f02b9dd1b462c1ba1114ecf94350671a), [`cc8e6ac`](https://github.com/pyreon/pyreon/commit/cc8e6ac08faaea4e486cbb09d1ea22404421e8b6), [`ba09525`](https://github.com/pyreon/pyreon/commit/ba09525e947ebff5573222332bd0f1548fcfae77), [`a31f7dd`](https://github.com/pyreon/pyreon/commit/a31f7dd8f8ddba6864c69bbf53117d36ddd477a3), [`71901d4`](https://github.com/pyreon/pyreon/commit/71901d4366e993542a0a8252647b7a4b0e8ec3d2), [`1921168`](https://github.com/pyreon/pyreon/commit/192116843a0547c777e884f0254ffc51a69bfae1), [`749c2f4`](https://github.com/pyreon/pyreon/commit/749c2f435909740ea43d528ebfc00a2155e64f74)]:
  - @pyreon/reactivity@0.33.0
  - @pyreon/core@0.33.0

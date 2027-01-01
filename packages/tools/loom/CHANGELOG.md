# @pyreon/loom

## 0.64.0

### Patch Changes

- Updated dependencies [[`632f7a6`](https://github.com/pyreon/pyreon/commit/632f7a60788ddec8ece5e68f5a51f04aef3705d9), [`a14f918`](https://github.com/pyreon/pyreon/commit/a14f91818febd7974a692a267b5abef4b9ebeb15), [`5ef8d65`](https://github.com/pyreon/pyreon/commit/5ef8d65a2395fca96812f4fa9e6ab738ef32bdc4)]:
  - @pyreon/zero@0.64.0
  - @pyreon/core@0.64.0
  - @pyreon/runtime-server@0.64.0
  - @pyreon/server@0.64.0
  - @pyreon/hooks@0.64.0
  - @pyreon/head@0.64.0
  - @pyreon/router@0.64.0
  - @pyreon/runtime-dom@0.64.0
  - @pyreon/elements@0.64.0
  - @pyreon/rocketstyle@0.64.0
  - @pyreon/styler@0.64.0
  - @pyreon/ui-core@0.64.0
  - @pyreon/reactivity@0.64.0
  - @pyreon/unistyle@0.64.0
  - @pyreon/vite-plugin@0.64.0
  - @pyreon/config@0.64.0

## 0.63.0

### Patch Changes

- [#5886](https://github.com/pyreon/pyreon/pull/5886) [`389a6ed`](https://github.com/pyreon/pyreon/commit/389a6ed807396cd027ab2050a353ad4b868ddafb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The sides of a border and the corners of a radius have one name each, the one of CSS. 0.62 takes both names for most of them:

  | Before                                                                     | Now                                                  |
  | -------------------------------------------------------------------------- | ---------------------------------------------------- |
  | `borderWidthTop`, `borderStyleTop`, `borderColorTop` (and the other sides) | `borderTopWidth`, `borderTopStyle`, `borderTopColor` |
  | `borderWidthX`, `borderWidthY` (and style, colour)                         | `borderXWidth`, `borderYWidth`                       |
  | `borderRadiusTopLeft` (and the other corners)                              | `borderTopLeftRadius`                                |
  | `borderRadiusTop` (and the other sides)                                    | `borderTopRadius`                                    |

  The old names draw nothing. They are a type error that names the right key, also in the base look of a component, where a key of your own is still fine, and in development the console says the same.

  **A side wins over the whole in any order,** as `paddingTop` does with `padding`:

  ```ts
  .theme({ borderTopWidth: 0, borderWidth: 1 })
  // 0.62: a line on all four sides, because `borderWidth` comes later
  // now:  no line on top, in both orders
  ```

  **Every key writes its own declaration** where it stands. Of a whole and its sides one value was made, for `padding`, `margin`, `inset`, `borderWidth`, `borderRadius` and the others. So these work now, and the browser no longer drops the whole declaration:

  ```ts
  .theme({ padding: '4px 8px', paddingTop: 2 })
  .theme({ borderColor: 'red', borderBottomColor: 'inherit' })
  .theme({ borderRadius: 32, borderTopLeftRadius: '30% 35%' })
  ```

  **Changed:** between a physical side and a logical one the later key wins, as for all other keys. `{ paddingTop: 1, paddingInlineStart: 5, paddingLeft: 8 }` has 8 on the left. It had 5, because `paddingLeft` was written with `paddingTop`.

  `cpseStyled` gives a component another class when its rules change, for a side that comes and goes or another CSS variable: `styles={() => ({ padding: 8, paddingTop: open() ? 16 : undefined })}`.

  In `cpseStyled` a side stays on top of a whole that changes at the next breakpoint: `{ padding: [8, 16], paddingTop: 2 }` has 2 on top at every width.

  About 55 more CSS properties have a key, among them `pageBreakBefore`, `strokeColor`, `hangingPunctuation`, `maskBorder`, `columnWrap` and `caretShape`.

  **Changed:** a value that a component keeps in its theme for its own styles is written as CSS too if its name is one of the new keys. These are: `animationTrigger`, `borderShape`, `borderBlockStartRadius`, `borderBlockEndRadius`, `borderInlineStartRadius`, `borderInlineEndRadius`, `caretAnimation`, `caretShape`, `colorRendering`, `columnHeight`, `columnWrap`, `flexLineCount`, `fontSynthesisPosition`, `frameSizing`, `hangingPunctuation`, `interactivity`, `interestDelay` with `Start` and `End`, `linkParameters`, `maskBorder` with `Outset`, `Repeat`, `Slice`, `Source` and `Width`, `pageBreakBefore`, `pageBreakAfter`, `pageBreakInside`, `readingFlow`, `readingOrder`, `scrollAxisLock`, `scrollInitialTarget`, `scrollMarkerGroup`, `scrollTargetGroup`, `speakAs`, `strokeColor`, `textFit`, `textSpacingTrim`, `timelineTrigger` with `Name`, `Source` and the ranges, `triggerScope`, `viewTransitionScope`, `windowDrag`, and the names for more than one side: `borderXWidth` and `borderYWidth`, the same for style and colour, `borderTopRadius`, `borderBottomRadius`, `borderLeftRadius` and `borderRightRadius`. Use a name of your own, such as `markerStrokeColor`.

  `WebkitLineClamp`, `MozAppearance`, `lineClamp`, `boxOrient` and `fontSmooth` never drew anything. They are a type error now. In development the console names a key that draws nothing and says what to write, here `'-webkit-line-clamp'`.

  Upgrade: codemod unistyle-css-names — it renames the keys in the styles of your components and lists what may be something else, a style with both names, and a side written before the whole. Rename a value of your own that has one of the new names by hand.

- Updated dependencies [[`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7), [`c783bff`](https://github.com/pyreon/pyreon/commit/c783bff79c764687b7b5c34eeee57332619ed75c), [`aef4ab8`](https://github.com/pyreon/pyreon/commit/aef4ab89de9ad6c10f6334d64dbf512a2ce2ea61), [`48c3c8a`](https://github.com/pyreon/pyreon/commit/48c3c8ac8b189af1f17fcc439b97bc24554d6920), [`bb909d5`](https://github.com/pyreon/pyreon/commit/bb909d5fd98e41dcfe2cfdf7b3333205b9d45b3a), [`19d4445`](https://github.com/pyreon/pyreon/commit/19d444524f54a34e039d04abddda40a7f2283d9b), [`8d6f15f`](https://github.com/pyreon/pyreon/commit/8d6f15fee62202a227306e2406d484f298ef26d8), [`9bf1218`](https://github.com/pyreon/pyreon/commit/9bf12183cf9c1b53e03c5a1f4175aeb9f8ac40af), [`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7), [`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7), [`edc3f11`](https://github.com/pyreon/pyreon/commit/edc3f11cb6ab9a933279361add3ede9085a726e7), [`edc3f11`](https://github.com/pyreon/pyreon/commit/edc3f11cb6ab9a933279361add3ede9085a726e7), [`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7), [`edc3f11`](https://github.com/pyreon/pyreon/commit/edc3f11cb6ab9a933279361add3ede9085a726e7), [`ec87c46`](https://github.com/pyreon/pyreon/commit/ec87c46d22b0f5e96729f093e77b7942c430d80e), [`dd3c197`](https://github.com/pyreon/pyreon/commit/dd3c1974fc4cb162f91686d1ff67de21c0b84964), [`92554f0`](https://github.com/pyreon/pyreon/commit/92554f0a6d177660f4a2abd7367cd1c101458705), [`aef4ab8`](https://github.com/pyreon/pyreon/commit/aef4ab89de9ad6c10f6334d64dbf512a2ce2ea61), [`b816c7d`](https://github.com/pyreon/pyreon/commit/b816c7da4615fe768d59b569f6672b3761f9fb5b), [`55bdc58`](https://github.com/pyreon/pyreon/commit/55bdc58e5d9b70ef207794de37d3feec28b413d0), [`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7), [`bb909d5`](https://github.com/pyreon/pyreon/commit/bb909d5fd98e41dcfe2cfdf7b3333205b9d45b3a), [`edc3f11`](https://github.com/pyreon/pyreon/commit/edc3f11cb6ab9a933279361add3ede9085a726e7), [`7423533`](https://github.com/pyreon/pyreon/commit/7423533c7f921f24b0e5c462756516bf92766ba0), [`389a6ed`](https://github.com/pyreon/pyreon/commit/389a6ed807396cd027ab2050a353ad4b868ddafb), [`e0985d2`](https://github.com/pyreon/pyreon/commit/e0985d21673f3492154735b07f17b1e2567771b8), [`dac8acc`](https://github.com/pyreon/pyreon/commit/dac8acc6d0adb1391eb27cf55a2ec7aaaf3e66a2), [`ac14fa8`](https://github.com/pyreon/pyreon/commit/ac14fa8cb79bba51e544d9cf15e7349065f9cc86)]:
  - @pyreon/router@0.63.0
  - @pyreon/zero@0.63.0
  - @pyreon/server@0.63.0
  - @pyreon/vite-plugin@0.63.0
  - @pyreon/runtime-server@0.63.0
  - @pyreon/runtime-dom@0.63.0
  - @pyreon/core@0.63.0
  - @pyreon/hooks@0.63.0
  - @pyreon/elements@0.63.0
  - @pyreon/ui-core@0.63.0
  - @pyreon/head@0.63.0
  - @pyreon/reactivity@0.63.0
  - @pyreon/unistyle@0.63.0
  - @pyreon/rocketstyle@0.63.0
  - @pyreon/styler@0.63.0
  - @pyreon/config@0.63.0

## 0.62.0

### Patch Changes

- [#5779](https://github.com/pyreon/pyreon/pull/5779) [`bfd3dc4`](https://github.com/pyreon/pyreon/commit/bfd3dc4d79c60bdfa59666796b580d71821c212f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - "X is not installed" is said only when X is not installed. Before, every failure to load an optional package gave this message and an install command that did not help. Now the real error is shown, for example for a `sharp` whose binary is for another platform, a `docx` chunk that is gone after a deployment, or a package that Vite needs. When the package is missing, the original error is in `cause`.

  In `zero`, a picture that `sharp` cannot draw was reported as "sharp not installed" too. A damaged favicon source or a wrong background of an OG image is now named together with the reason. The build goes on as before.

  Upgrade: none

- Updated dependencies [[`120e5fb`](https://github.com/pyreon/pyreon/commit/120e5fb3b4b293177b2cd7a8b46d247308d4cd73), [`ff06036`](https://github.com/pyreon/pyreon/commit/ff06036008bd292c8912fa1f3647405f4c91a78b), [`1ad98e5`](https://github.com/pyreon/pyreon/commit/1ad98e59b90ef84872e85a659bf70e5971e57a03), [`f78b208`](https://github.com/pyreon/pyreon/commit/f78b2085e9c5dd8e92a6a591135d6f7f11d0b97d), [`0816330`](https://github.com/pyreon/pyreon/commit/0816330e18bdfeb6663ecb5d73407ee2ddbd8ec7), [`0cb78e0`](https://github.com/pyreon/pyreon/commit/0cb78e011a942bbd1d987e938cd39e5c43b03e0e), [`26d4e07`](https://github.com/pyreon/pyreon/commit/26d4e072797d9ca296c123d953263a5c2b232aab), [`c097b9a`](https://github.com/pyreon/pyreon/commit/c097b9a9ffb0b8d91f3c211db620b1fe9c57d60d), [`5156231`](https://github.com/pyreon/pyreon/commit/5156231678f3145b1ddd076722358c856f5814b2), [`53c0b8f`](https://github.com/pyreon/pyreon/commit/53c0b8f499f5448706b363ddf0ccbc36c57a9fc7), [`ff06036`](https://github.com/pyreon/pyreon/commit/ff06036008bd292c8912fa1f3647405f4c91a78b), [`aa3717a`](https://github.com/pyreon/pyreon/commit/aa3717a5052172de33b5a8545189295ba6130ecf), [`f8f4366`](https://github.com/pyreon/pyreon/commit/f8f4366386330b05ff33ea04dfd9c2846a5cc18a), [`c4493f1`](https://github.com/pyreon/pyreon/commit/c4493f18aa219b4b42f90bcba89ed6479461c266), [`4c58f0f`](https://github.com/pyreon/pyreon/commit/4c58f0f32ec89a3bc9d4d1cb6bff965b3c51aa6a), [`86a5aa5`](https://github.com/pyreon/pyreon/commit/86a5aa5721d0a80eff821aaa7273214e43c7a1e1), [`329b48e`](https://github.com/pyreon/pyreon/commit/329b48efb20b2adbf0bf04712d7d26f9dc1c7b74), [`bfd3dc4`](https://github.com/pyreon/pyreon/commit/bfd3dc4d79c60bdfa59666796b580d71821c212f), [`0e1ae10`](https://github.com/pyreon/pyreon/commit/0e1ae10c091924d2caee552de6d376c817a2421e), [`e33ee8e`](https://github.com/pyreon/pyreon/commit/e33ee8e64b4febaca5fd66fd93c886f8a59029e4), [`4be985b`](https://github.com/pyreon/pyreon/commit/4be985b679af205e28821b1a44079c273d656e69), [`329b48e`](https://github.com/pyreon/pyreon/commit/329b48efb20b2adbf0bf04712d7d26f9dc1c7b74), [`5c96e09`](https://github.com/pyreon/pyreon/commit/5c96e0977f5e0592bd09b017d8ec397596c257f0), [`fecb11d`](https://github.com/pyreon/pyreon/commit/fecb11d16a96a8cd4e48abeea345b5c9bb13a68a), [`3dee1bb`](https://github.com/pyreon/pyreon/commit/3dee1bbbd3636e9324a3955449d30aef4fda6a0a), [`6180f9a`](https://github.com/pyreon/pyreon/commit/6180f9a9752844f22a89b9eaab91ce173487cb89), [`dc09b82`](https://github.com/pyreon/pyreon/commit/dc09b8203aecc8885d8ab7904221718d419450b4), [`062c5d1`](https://github.com/pyreon/pyreon/commit/062c5d1bc3b1691e2650ff8160a869a044b6c619), [`1ca9170`](https://github.com/pyreon/pyreon/commit/1ca91706bf3b3a4417b562013a9fced3e4f6279a), [`254f8a4`](https://github.com/pyreon/pyreon/commit/254f8a4eebb6b32e52ae4f016c12bfc53199fa66), [`c4ced1d`](https://github.com/pyreon/pyreon/commit/c4ced1d69af5341f2bf9e3b30a1aaf657f34b7ac), [`38bd69e`](https://github.com/pyreon/pyreon/commit/38bd69e720eb857974be511b6666a5bb07c17fca), [`4be985b`](https://github.com/pyreon/pyreon/commit/4be985b679af205e28821b1a44079c273d656e69), [`2f33091`](https://github.com/pyreon/pyreon/commit/2f330912d9258d6bf2ed4803e49116bebf50da46), [`2cf87f9`](https://github.com/pyreon/pyreon/commit/2cf87f9f5b110c3e3d7fe9b2f6fe0dfb6a48df1f), [`71f749c`](https://github.com/pyreon/pyreon/commit/71f749c03772432731d9061405ba2b2bba4ee166), [`1961028`](https://github.com/pyreon/pyreon/commit/1961028e21dee7c127e9760faa76d6e6caf23029), [`cfdf16c`](https://github.com/pyreon/pyreon/commit/cfdf16c1005a11f5b39a3bc93d02be2afdf1582d), [`eaf9d6e`](https://github.com/pyreon/pyreon/commit/eaf9d6e49054b32ceb35c058e403c740d721f44f), [`3ed0071`](https://github.com/pyreon/pyreon/commit/3ed0071ec5eecc3c367cc598218796a7b4426b11), [`5db83fa`](https://github.com/pyreon/pyreon/commit/5db83fa674487e186f99a22d02eefc91fea2ebd4), [`c9c422e`](https://github.com/pyreon/pyreon/commit/c9c422ef130df24e83beefea6d19a322785ff621), [`579d835`](https://github.com/pyreon/pyreon/commit/579d835853764fc9ad140b1036d0a610301bf78a), [`9d2bb98`](https://github.com/pyreon/pyreon/commit/9d2bb9882194f68a88ca78e7389943c52b01f638), [`869d143`](https://github.com/pyreon/pyreon/commit/869d143c6fcc33008809ea79393450cc532e090d), [`ff06036`](https://github.com/pyreon/pyreon/commit/ff06036008bd292c8912fa1f3647405f4c91a78b), [`74d6337`](https://github.com/pyreon/pyreon/commit/74d633752f453ca84b84a9c0b99f0145f82a1097), [`d0e366b`](https://github.com/pyreon/pyreon/commit/d0e366bc66244f37bb9180dcd87028584a96c103), [`882b47f`](https://github.com/pyreon/pyreon/commit/882b47f11568573473745bb2c1abcbe74dd8ba3b), [`ddb1833`](https://github.com/pyreon/pyreon/commit/ddb18330949b224221198d6bfadfe0ae84219688)]:
  - @pyreon/router@0.62.0
  - @pyreon/server@0.62.0
  - @pyreon/zero@0.62.0
  - @pyreon/vite-plugin@0.62.0
  - @pyreon/runtime-dom@0.62.0
  - @pyreon/reactivity@0.62.0
  - @pyreon/core@0.62.0
  - @pyreon/unistyle@0.62.0
  - @pyreon/rocketstyle@0.62.0
  - @pyreon/hooks@0.62.0
  - @pyreon/head@0.62.0
  - @pyreon/runtime-server@0.62.0
  - @pyreon/styler@0.62.0
  - @pyreon/elements@0.62.0
  - @pyreon/ui-core@0.62.0
  - @pyreon/config@0.62.0

## 0.61.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.61.1
  - @pyreon/head@0.61.1
  - @pyreon/reactivity@0.61.1
  - @pyreon/router@0.61.1
  - @pyreon/runtime-dom@0.61.1
  - @pyreon/runtime-server@0.61.1
  - @pyreon/server@0.61.1
  - @pyreon/hooks@0.61.1
  - @pyreon/config@0.61.1
  - @pyreon/vite-plugin@0.61.1
  - @pyreon/elements@0.61.1
  - @pyreon/rocketstyle@0.61.1
  - @pyreon/styler@0.61.1
  - @pyreon/ui-core@0.61.1
  - @pyreon/unistyle@0.61.1
  - @pyreon/zero@0.61.1

## 0.61.0

### Patch Changes

- [#5632](https://github.com/pyreon/pyreon/pull/5632) [`c362fe6`](https://github.com/pyreon/pyreon/commit/c362fe66f231eb99df5f86a403e313c1781a7486) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The messages about a package that is not installed (KaTeX, Mermaid, sharp, the document formats, Vim keys, Playwright, Vite for `atlas` and `loom`) fit npm, pnpm and yarn too. They no longer read as if only Bun could install the package, and a dev dependency is written with `-D`: `-d` means that in Bun only. The repository's own documentation check (`doc-claims`) rejects such a message from now on.

- [#5694](https://github.com/pyreon/pyreon/pull/5694) [`ea0501f`](https://github.com/pyreon/pyreon/commit/ea0501f0860f21abd55a3d61b5e7958a7a853bc7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An app goes on when the browser refuses to write its history (Safari allows 100 writes in 10 seconds), now in these places too:

  - A router in hash mode shows the page of the entry that Back or Forward goes to, also when that entry has the address that is already on screen.
  - When a guard refuses a step Back or Forward, the browser returns to the entry of the page on screen, also after two or three quick steps; it stopped one or more entries off. The entry gets the address of that page, if the browser had refused to write it before. What the app itself has added to the address (`?tab=2`) stays.
  - `useOidc()` completes the sign-in and removes the code from the address as soon as the browser allows it.
  - A click in the table of contents scrolls to the heading, and the pages of Loom and Atlas keep working. The address follows with the next accepted write.

  Upgrade: none

- Updated dependencies [[`aa82c2c`](https://github.com/pyreon/pyreon/commit/aa82c2cececbb28a598e8cbaf513ad9751c3f0c5), [`2406527`](https://github.com/pyreon/pyreon/commit/24065277b6322ad2885a4a0b830a8bc0cab23215), [`457bc77`](https://github.com/pyreon/pyreon/commit/457bc777a924f45a0151bb758297187f0bbdfc4c), [`cfc1c1d`](https://github.com/pyreon/pyreon/commit/cfc1c1d8896caa55872d00b2aaa2ea8b87456139), [`942fb3e`](https://github.com/pyreon/pyreon/commit/942fb3e3ce1cbc9b1c45866c00f8e4df2c0d2a37), [`4887841`](https://github.com/pyreon/pyreon/commit/48878411dc0551fef35afa02a76ebd435b49ac83), [`ddeadab`](https://github.com/pyreon/pyreon/commit/ddeadab3a764129d4224a6bb33558a0e05373ab0), [`a24c93a`](https://github.com/pyreon/pyreon/commit/a24c93a76cd079ee7b616813d8f6d35e747a583a), [`8fd10a5`](https://github.com/pyreon/pyreon/commit/8fd10a59ef86b543af675a2ff8aee2ea4e6447d5), [`aa82c2c`](https://github.com/pyreon/pyreon/commit/aa82c2cececbb28a598e8cbaf513ad9751c3f0c5), [`c362fe6`](https://github.com/pyreon/pyreon/commit/c362fe66f231eb99df5f86a403e313c1781a7486), [`fd8650f`](https://github.com/pyreon/pyreon/commit/fd8650f36e8d20c47d9656149524dc677e93189e), [`fd8650f`](https://github.com/pyreon/pyreon/commit/fd8650f36e8d20c47d9656149524dc677e93189e), [`4379121`](https://github.com/pyreon/pyreon/commit/437912157debdc191edbbd14a90875f7ee07e2cd), [`e0287d3`](https://github.com/pyreon/pyreon/commit/e0287d3af44dbaa356f666fb6778f58fc2774afd), [`97cadf3`](https://github.com/pyreon/pyreon/commit/97cadf333894d226d5cb6a5735300d0761f5dc05), [`ddeadab`](https://github.com/pyreon/pyreon/commit/ddeadab3a764129d4224a6bb33558a0e05373ab0), [`30f5088`](https://github.com/pyreon/pyreon/commit/30f50880a846a114b66b4b806afec1724780e438), [`920c892`](https://github.com/pyreon/pyreon/commit/920c892ff070da402db0d181f48267e3b4fc7293), [`87cb198`](https://github.com/pyreon/pyreon/commit/87cb198d6e4b1b9928aebfaa7f226109e732573d), [`ec58eb0`](https://github.com/pyreon/pyreon/commit/ec58eb07e377f8dbbb9b30665837e04d900ec786), [`546c830`](https://github.com/pyreon/pyreon/commit/546c83026f27de4d95f205b2dc6e7d026134fb17), [`bac078c`](https://github.com/pyreon/pyreon/commit/bac078c324f866ce7a020e25674a5aa5241f81ca), [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb), [`1368482`](https://github.com/pyreon/pyreon/commit/13684823928a59ac1bba09e6bca6ae8e4659bfe5), [`ea0501f`](https://github.com/pyreon/pyreon/commit/ea0501f0860f21abd55a3d61b5e7958a7a853bc7), [`b0dc728`](https://github.com/pyreon/pyreon/commit/b0dc728663d6f053527adef6cb18734bcd5418a6), [`cfc1c1d`](https://github.com/pyreon/pyreon/commit/cfc1c1d8896caa55872d00b2aaa2ea8b87456139), [`f181f69`](https://github.com/pyreon/pyreon/commit/f181f69833f7f1e81e89208c2384364e7bdc4fa4), [`45cd6e5`](https://github.com/pyreon/pyreon/commit/45cd6e50a4fb430c37e4428260a70d52dda577a3), [`ddeadab`](https://github.com/pyreon/pyreon/commit/ddeadab3a764129d4224a6bb33558a0e05373ab0), [`ddeadab`](https://github.com/pyreon/pyreon/commit/ddeadab3a764129d4224a6bb33558a0e05373ab0), [`12c89ba`](https://github.com/pyreon/pyreon/commit/12c89ba4f00e1d0a857ae2e97a4b049bcc650ab4), [`ddeadab`](https://github.com/pyreon/pyreon/commit/ddeadab3a764129d4224a6bb33558a0e05373ab0), [`26132a3`](https://github.com/pyreon/pyreon/commit/26132a3261aca8600cbdf20622c7ebbf7c1e6ed1), [`937c8d5`](https://github.com/pyreon/pyreon/commit/937c8d5be6374dc6971934112ccd27ba92d18c52), [`12c89ba`](https://github.com/pyreon/pyreon/commit/12c89ba4f00e1d0a857ae2e97a4b049bcc650ab4), [`4b84b79`](https://github.com/pyreon/pyreon/commit/4b84b7988bfe4ca365d9e00fd95961516f2b8f0f), [`21fbdbd`](https://github.com/pyreon/pyreon/commit/21fbdbde11f35f2156534afc7d5b72e372b77a02), [`26132a3`](https://github.com/pyreon/pyreon/commit/26132a3261aca8600cbdf20622c7ebbf7c1e6ed1), [`410133b`](https://github.com/pyreon/pyreon/commit/410133b0be6a7257647f6cbe2f6894fa7cc2d080), [`410133b`](https://github.com/pyreon/pyreon/commit/410133b0be6a7257647f6cbe2f6894fa7cc2d080), [`f9100c9`](https://github.com/pyreon/pyreon/commit/f9100c98def356384b06a1baa6f83fe74a2e739e), [`93539f0`](https://github.com/pyreon/pyreon/commit/93539f0a7c42b7a66a06e66971362bc96f5abd0d), [`c4ec0b7`](https://github.com/pyreon/pyreon/commit/c4ec0b75364ff07a442d72bc8c3b07e2d145f99c), [`e10d974`](https://github.com/pyreon/pyreon/commit/e10d9741ee29e808444f4cba6e4d3e436d99dfd9)]:
  - @pyreon/runtime-dom@0.61.0
  - @pyreon/core@0.61.0
  - @pyreon/reactivity@0.61.0
  - @pyreon/hooks@0.61.0
  - @pyreon/runtime-server@0.61.0
  - @pyreon/zero@0.61.0
  - @pyreon/vite-plugin@0.61.0
  - @pyreon/elements@0.61.0
  - @pyreon/router@0.61.0
  - @pyreon/server@0.61.0
  - @pyreon/unistyle@0.61.0
  - @pyreon/rocketstyle@0.61.0
  - @pyreon/ui-core@0.61.0
  - @pyreon/head@0.61.0
  - @pyreon/styler@0.61.0
  - @pyreon/config@0.61.0

## 0.60.1

### Patch Changes

- Updated dependencies [[`3b0466a`](https://github.com/pyreon/pyreon/commit/3b0466a82a05b19fd3d7e77f2d2f98b92c6b69fa), [`e9977cf`](https://github.com/pyreon/pyreon/commit/e9977cf2dc267b5a93ab40680f4582b0a4c0eb02), [`5c393da`](https://github.com/pyreon/pyreon/commit/5c393daea0f7e5445dc2408d2d005b43e10d0c15)]:
  - @pyreon/zero@0.60.1
  - @pyreon/vite-plugin@0.60.1
  - @pyreon/core@0.60.1
  - @pyreon/head@0.60.1
  - @pyreon/reactivity@0.60.1
  - @pyreon/router@0.60.1
  - @pyreon/runtime-dom@0.60.1
  - @pyreon/runtime-server@0.60.1
  - @pyreon/server@0.60.1
  - @pyreon/hooks@0.60.1
  - @pyreon/config@0.60.1
  - @pyreon/elements@0.60.1
  - @pyreon/rocketstyle@0.60.1
  - @pyreon/styler@0.60.1
  - @pyreon/ui-core@0.60.1
  - @pyreon/unistyle@0.60.1

## 0.60.0

### Patch Changes

- Updated dependencies [[`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`41b6ff7`](https://github.com/pyreon/pyreon/commit/41b6ff704841b779618c252de3fbba9171a65557), [`e067bec`](https://github.com/pyreon/pyreon/commit/e067becef8634e747f813a0d419f5f23af414443), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`3515d81`](https://github.com/pyreon/pyreon/commit/3515d81c14372a8c2896e250d7b933066423eb20), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311)]:
  - @pyreon/core@0.60.0
  - @pyreon/zero@0.60.0
  - @pyreon/reactivity@0.60.0
  - @pyreon/runtime-server@0.60.0
  - @pyreon/runtime-dom@0.60.0
  - @pyreon/router@0.60.0
  - @pyreon/vite-plugin@0.60.0
  - @pyreon/server@0.60.0
  - @pyreon/elements@0.60.0
  - @pyreon/rocketstyle@0.60.0
  - @pyreon/styler@0.60.0
  - @pyreon/ui-core@0.60.0
  - @pyreon/head@0.60.0
  - @pyreon/hooks@0.60.0
  - @pyreon/unistyle@0.60.0
  - @pyreon/config@0.60.0

## 0.59.1

### Patch Changes

- Updated dependencies [[`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9), [`b66aad3`](https://github.com/pyreon/pyreon/commit/b66aad3cadccd89ada4f2bee2fb810742a258f3b), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`2428ad6`](https://github.com/pyreon/pyreon/commit/2428ad62de20e2e24b4d43a1ea2da1fe05da51e0), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`3c7fdd9`](https://github.com/pyreon/pyreon/commit/3c7fdd945999556e2281f3f8b3e134b2c196c9fe), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`e31cbeb`](https://github.com/pyreon/pyreon/commit/e31cbebab3122f1a2458f9db6baa7842448f996d), [`87f6cab`](https://github.com/pyreon/pyreon/commit/87f6cab9e5aaebede4ee2870f4944e260f82a08e), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`d780aa7`](https://github.com/pyreon/pyreon/commit/d780aa7a9b84ef3a7e20ef4b1fdd31d7489b7eb0), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`1a13d81`](https://github.com/pyreon/pyreon/commit/1a13d81280aee0976850825ba768038e65c0228e), [`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9), [`016e24d`](https://github.com/pyreon/pyreon/commit/016e24d80abb87d83def92987634477cbe466446), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219)]:
  - @pyreon/zero@0.59.1
  - @pyreon/reactivity@0.59.1
  - @pyreon/runtime-server@0.59.1
  - @pyreon/core@0.59.1
  - @pyreon/runtime-dom@0.59.1
  - @pyreon/head@0.59.1
  - @pyreon/server@0.59.1
  - @pyreon/router@0.59.1
  - @pyreon/hooks@0.59.1
  - @pyreon/elements@0.59.1
  - @pyreon/ui-core@0.59.1
  - @pyreon/styler@0.59.1
  - @pyreon/vite-plugin@0.59.1
  - @pyreon/rocketstyle@0.59.1
  - @pyreon/unistyle@0.59.1
  - @pyreon/config@0.59.1

## 0.59.0

### Patch Changes

- [#5223](https://github.com/pyreon/pyreon/pull/5223) [`9d9eccf`](https://github.com/pyreon/pyreon/commit/9d9eccfa4498ef3db02ed9ac41b0f0ef3fe5c527) Thanks [@vitbokisch](https://github.com/vitbokisch)! - - rx: every operator accepts `readonly T[]` and `Signal<readonly T[]>`. None of them mutates its input, and the results are still new `T[]` arrays. The API reference now documents `sortBy`'s `direction` argument (`'asc' | 'desc'`).
  - lint: `no-window-in-ssr` no longer reports browser globals in files whose name marks them client-only (a file named `entry-client.<ext>`, any file under an `entry-client/` directory, and `*.client.<ext>`). A `*-client.ts` file such as `api-client.ts` or `query-client.ts` is still checked, because the server often runs it.
  - loom: a `loom.ignore` entry on a finding that is already `info` (such as `unused-dep`) now marks it: the message ends with `(ignored: <reason>)` and the JSON carries `ignored`.
  - cli: `pyreon doctor`'s `dependency-fabric` gate leaves findings suppressed by `loom.ignore` out of the score and shows their count on a `Suppressed` line.
- Updated dependencies [[`cbd5240`](https://github.com/pyreon/pyreon/commit/cbd524097c36ef16a90f3169b0cb14301f0b6245), [`c0505f1`](https://github.com/pyreon/pyreon/commit/c0505f131864f85c30a49e9cb93c5f18a91fd0c6), [`2233d70`](https://github.com/pyreon/pyreon/commit/2233d70db0c76c3df95aa574b2b5af127b1828a8), [`06d5646`](https://github.com/pyreon/pyreon/commit/06d564695d864c1a8f345c87f04f2eeef313313b), [`1f2f768`](https://github.com/pyreon/pyreon/commit/1f2f768c5f99faaa7a4a9af4be169da23d262337), [`6a61631`](https://github.com/pyreon/pyreon/commit/6a6163147eac7f8fc49b4896a56c87cd623bd82f), [`fbedca6`](https://github.com/pyreon/pyreon/commit/fbedca651b985065c8b83630e045728d547f66d2), [`9eac264`](https://github.com/pyreon/pyreon/commit/9eac264d0a7d99e59089807631397b978725f878), [`5496833`](https://github.com/pyreon/pyreon/commit/54968335ab2d5a4f7ba320e08433d4fba43a3bd9), [`2b1c211`](https://github.com/pyreon/pyreon/commit/2b1c211ea861d2b604481f5c98141753d4f9c487), [`f654f9e`](https://github.com/pyreon/pyreon/commit/f654f9e08c988bd2bd09a5e18f360f6fa902108d), [`d063383`](https://github.com/pyreon/pyreon/commit/d063383f22995a1843e2e06849c72551ec0c178b), [`3b0279b`](https://github.com/pyreon/pyreon/commit/3b0279be818871f292ca144104852f076e3c456f), [`7c227d3`](https://github.com/pyreon/pyreon/commit/7c227d3887d7dab7e1f9a812633212c82227067d), [`9caa5fb`](https://github.com/pyreon/pyreon/commit/9caa5fb482811a84d211d105fef28aa99c8f8afa)]:
  - @pyreon/runtime-dom@0.59.0
  - @pyreon/core@0.59.0
  - @pyreon/zero@0.59.0
  - @pyreon/server@0.59.0
  - @pyreon/runtime-server@0.59.0
  - @pyreon/router@0.59.0
  - @pyreon/hooks@0.59.0
  - @pyreon/reactivity@0.59.0
  - @pyreon/head@0.59.0
  - @pyreon/vite-plugin@0.59.0
  - @pyreon/elements@0.59.0
  - @pyreon/styler@0.59.0
  - @pyreon/rocketstyle@0.59.0
  - @pyreon/ui-core@0.59.0
  - @pyreon/unistyle@0.59.0
  - @pyreon/config@0.59.0

## 0.58.0

### Patch Changes

- Updated dependencies [[`fed23e9`](https://github.com/pyreon/pyreon/commit/fed23e95dc5bd61cfd691d14dd3bc975952b090a), [`62f64e4`](https://github.com/pyreon/pyreon/commit/62f64e450fa0e9814085491489228a52b118cc2d), [`fed23e9`](https://github.com/pyreon/pyreon/commit/fed23e95dc5bd61cfd691d14dd3bc975952b090a), [`90c6e5d`](https://github.com/pyreon/pyreon/commit/90c6e5d23345d82c9b8283517b04a4290c9c18f3), [`de29f93`](https://github.com/pyreon/pyreon/commit/de29f93a0859a462ebb385483fd927a6398ad99b), [`ac03b8a`](https://github.com/pyreon/pyreon/commit/ac03b8ad555e22c2553ef1c5fe5ad54684baaea9), [`020c6ec`](https://github.com/pyreon/pyreon/commit/020c6ec968f51b2bfe6dd6212a4fa63757e47b33), [`de29f93`](https://github.com/pyreon/pyreon/commit/de29f93a0859a462ebb385483fd927a6398ad99b), [`fed23e9`](https://github.com/pyreon/pyreon/commit/fed23e95dc5bd61cfd691d14dd3bc975952b090a), [`9c521f4`](https://github.com/pyreon/pyreon/commit/9c521f401e478da69e20f4eefa5488cf0ec95c9f), [`5e0251a`](https://github.com/pyreon/pyreon/commit/5e0251a98f1370fabd553caa6ed5ad5d82a00108), [`87c93c5`](https://github.com/pyreon/pyreon/commit/87c93c549dcababd523b1366f39f740b65780e1a), [`1a0e7ce`](https://github.com/pyreon/pyreon/commit/1a0e7ceff545d091d6610e93b6811a4befaf4a2c)]:
  - @pyreon/head@0.58.0
  - @pyreon/core@0.58.0
  - @pyreon/zero@0.58.0
  - @pyreon/server@0.58.0
  - @pyreon/vite-plugin@0.58.0
  - @pyreon/router@0.58.0
  - @pyreon/runtime-server@0.58.0
  - @pyreon/reactivity@0.58.0
  - @pyreon/runtime-dom@0.58.0
  - @pyreon/hooks@0.58.0
  - @pyreon/elements@0.58.0
  - @pyreon/rocketstyle@0.58.0
  - @pyreon/styler@0.58.0
  - @pyreon/ui-core@0.58.0
  - @pyreon/unistyle@0.58.0
  - @pyreon/config@0.58.0

## 0.57.0

### Patch Changes

- Updated dependencies [[`8bf9d50`](https://github.com/pyreon/pyreon/commit/8bf9d5031cfc09e0469ddb519db10a683b38b552), [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7), [`4392a2f`](https://github.com/pyreon/pyreon/commit/4392a2f0b58838c20db83b9cce5f1e6610252b07), [`c7ea403`](https://github.com/pyreon/pyreon/commit/c7ea40309d09ffd1742217eb98597c552a334518), [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7), [`7056e0f`](https://github.com/pyreon/pyreon/commit/7056e0f9d07044a0a535fc2af287804304d212b7), [`737de98`](https://github.com/pyreon/pyreon/commit/737de98f8041a6c8b68bf919a5fff31b29e6ccca), [`c7ea403`](https://github.com/pyreon/pyreon/commit/c7ea40309d09ffd1742217eb98597c552a334518), [`adad019`](https://github.com/pyreon/pyreon/commit/adad0190478bb608e8a78a05352ffb964e77f4b5), [`adad019`](https://github.com/pyreon/pyreon/commit/adad0190478bb608e8a78a05352ffb964e77f4b5), [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7)]:
  - @pyreon/runtime-dom@0.57.0
  - @pyreon/core@0.57.0
  - @pyreon/reactivity@0.57.0
  - @pyreon/router@0.57.0
  - @pyreon/runtime-server@0.57.0
  - @pyreon/server@0.57.0
  - @pyreon/zero@0.57.0
  - @pyreon/hooks@0.57.0
  - @pyreon/vite-plugin@0.57.0
  - @pyreon/head@0.57.0
  - @pyreon/elements@0.57.0
  - @pyreon/styler@0.57.0
  - @pyreon/rocketstyle@0.57.0
  - @pyreon/ui-core@0.57.0
  - @pyreon/unistyle@0.57.0
  - @pyreon/config@0.57.0

## 0.56.0

### Patch Changes

- [#4933](https://github.com/pyreon/pyreon/pull/4933) [`1be98a5`](https://github.com/pyreon/pyreon/commit/1be98a5296a3d4438eab847d6d9d074b973a7eac) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The optional `vite` peer is now `^8.3.8` (was `>=6`), the range `@pyreon/zero` requires. `atlas dev` / `atlas build` and `loom build` run a `@pyreon/zero` app, and every Vite-backed command loads `@pyreon/vite-plugin` (peer `vite >=8.0.0`), so a Vite 6 or 7 install never worked; the old range only hid that until the first command. `atlas scan --no-mount` and `loom scan` still need no Vite at all.
- Updated dependencies [[`63a1358`](https://github.com/pyreon/pyreon/commit/63a1358c5c11adb3664185b60eee26f176fcf821), [`3f752c4`](https://github.com/pyreon/pyreon/commit/3f752c49f23555c01d6706046bbd5d4b5ab2ec88), [`3f07da3`](https://github.com/pyreon/pyreon/commit/3f07da3d90a865040659e359e816dd0fb52f09ac), [`7ee1a73`](https://github.com/pyreon/pyreon/commit/7ee1a73f6c4c8b44c8f46fa199537bba0c73e242), [`0763c38`](https://github.com/pyreon/pyreon/commit/0763c388e6ac6f4b6771203b6fa351b74c199da4), [`3576a94`](https://github.com/pyreon/pyreon/commit/3576a949abe6c449822e7be30883ac52b2aca898), [`8c13441`](https://github.com/pyreon/pyreon/commit/8c13441a02d6e494daf6febc1485710ee8b63d22), [`ec49bc6`](https://github.com/pyreon/pyreon/commit/ec49bc6f0e3369dcbbe9866e50a2ece90ffd4be7), [`3c97260`](https://github.com/pyreon/pyreon/commit/3c97260287d95c3a372eefcbc8defd8c8c2ca4e8), [`a33c82d`](https://github.com/pyreon/pyreon/commit/a33c82dfbe3cff179ee4c252f50ead3a570ac4ab), [`35dd3c5`](https://github.com/pyreon/pyreon/commit/35dd3c59a4c1532b216dcf620af43a852e887bcb), [`639ef85`](https://github.com/pyreon/pyreon/commit/639ef85dc77e559481ea44b1f91fab105e7fdabd), [`6065c87`](https://github.com/pyreon/pyreon/commit/6065c87a5b48a670205c6496655665ae7679e91c), [`680f22a`](https://github.com/pyreon/pyreon/commit/680f22a0a7a8e1e3e5f84e7616cf60183057cf7a), [`2726884`](https://github.com/pyreon/pyreon/commit/27268845e207d63162d16de49b9d55494abfac13), [`f1f1bd7`](https://github.com/pyreon/pyreon/commit/f1f1bd739e7841592a90cf3e617c40c85e143f59), [`b655e66`](https://github.com/pyreon/pyreon/commit/b655e6682beba269aec68185456575de74cb6dc4), [`bf3d9f9`](https://github.com/pyreon/pyreon/commit/bf3d9f92225deb3d9fdc389d56eb1e68c6d23d27), [`381fe30`](https://github.com/pyreon/pyreon/commit/381fe3070225fcb81e42fcb90cf851bb8baecb55), [`a07bbf3`](https://github.com/pyreon/pyreon/commit/a07bbf3c8de3d6a34413582274e905dfa6e87edf), [`165cb54`](https://github.com/pyreon/pyreon/commit/165cb54163f390babcadbd89d221f77f1003827f), [`1be98a5`](https://github.com/pyreon/pyreon/commit/1be98a5296a3d4438eab847d6d9d074b973a7eac)]:
  - @pyreon/zero@0.56.0
  - @pyreon/runtime-dom@0.56.0
  - @pyreon/elements@0.56.0
  - @pyreon/head@0.56.0
  - @pyreon/server@0.56.0
  - @pyreon/config@0.56.0
  - @pyreon/vite-plugin@0.56.0
  - @pyreon/reactivity@0.56.0
  - @pyreon/hooks@0.56.0
  - @pyreon/runtime-server@0.56.0
  - @pyreon/core@0.56.0
  - @pyreon/router@0.56.0
  - @pyreon/rocketstyle@0.56.0
  - @pyreon/styler@0.56.0
  - @pyreon/ui-core@0.56.0
  - @pyreon/unistyle@0.56.0

## 0.55.0

### Minor Changes

- [#4751](https://github.com/pyreon/pyreon/pull/4751) [`9cd77ca`](https://github.com/pyreon/pyreon/commit/9cd77ca2f0e69b259d6f6775c077086e91ebf620) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `internal-range` owns every edge to a workspace member, peers included, so an internal peer edge is reported once. A bare peer range that also misses the workspace copy's major is one `internal-range` error whose message names the mismatch; it carries `details.peerMajorMismatch: true` and stays at least a warning when `loom.severity` lowers `internal-range` to `info`. The `peer-mismatch` code is retired: it could only ever fire on an edge `internal-range` had already reported. `detectPeerMismatch` is removed from `@pyreon/loom`'s core exports, and a `loom.severity` key or `loom.ignore` entry naming `peer-mismatch` is rejected with a message that names `internal-range` as its replacement.

  Upgrade: manual — rename any `peer-mismatch` key in `loom.severity` / `loom.ignore` to `internal-range` (or delete it) and stop importing `detectPeerMismatch`.

### Patch Changes

- [#4810](https://github.com/pyreon/pyreon/pull/4810) [`42c6de7`](https://github.com/pyreon/pyreon/commit/42c6de7a0b9374db0f94bf04b54f36ae04ea8c95) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Piped command output is no longer cut off. `pyreon doctor --ci --json | jq` received only the first 64 KiB of the report, because the CLI called `process.exit()` right after printing, and a write to a pipe is asynchronous. The same happened to `pyreon check --json`, `pyreon lint`, `pyreon-lint --format json`, `zero doctor --ci --json`, `pyreon-native` and `atlas` (when a slow reader was still draining after 500 ms). Every command now exits only after stdout and stderr have flushed, and keeps its exit code. Reports (`--json`, doctor, check, plain, lint) are written with `process.stdout.write` and backpressure instead of `console.log`, so they also arrive whole when a bin is run with Bun (`bun <bin>`), whose `console.log` dropped what a full pipe would not take.

  `zero doctor` no longer runs the audit twice. `@pyreon/cli`'s library entry also ran the `pyreon` CLI when it was imported, so `zero doctor` printed two reports and `zero doctor --json` printed two JSON documents. The `pyreon` bin is now `bin/pyreon.js`, and importing `@pyreon/cli` runs nothing.

- [#4751](https://github.com/pyreon/pyreon/pull/4751) [`9cd77ca`](https://github.com/pyreon/pyreon/commit/9cd77ca2f0e69b259d6f6775c077086e91ebf620) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Docs drift fixes. lint: the VS Code `pyreonLint.preset` setting now lists every preset (`best-practices`, `readable` and `readable-strict` were missing) and actually reaches the language server, which uses it for files with no `.pyreonlintrc.json` (a project's own config still wins); before, the setting was never sent. mcp: the missing-catalog message says `bunx @pyreon/atlas scan` (an unscoped `bunx atlas` runs an unrelated npm package). loom: the cycles view says what the detector checks (declared `dependencies` + `peerDependencies`), not "runtime imports". code: the size note matches the measured figure (about 131 KB gz, at parity with `@uiw/react-codemirror`). document-primitives / connector-document: `DocHeading` takes `level="h1"`…`"h6"`.

- [#4846](https://github.com/pyreon/pyreon/pull/4846) [`396de14`](https://github.com/pyreon/pyreon/commit/396de1408ba9651b9e4d47e98cbbc669113088af) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `loom build` works from an installed package. The shipped observatory app imported `../../src/ui/Observatory`, but the publish strips `src/` from the package, so `loom build` failed in every install with `UNRESOLVED_IMPORT`. The app now imports the package's own public subpaths (`@pyreon/loom/ui`, `@pyreon/loom/core`).

- [#4846](https://github.com/pyreon/pyreon/pull/4846) [`396de14`](https://github.com/pyreon/pyreon/commit/396de1408ba9651b9e4d47e98cbbc669113088af) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The published package now includes `app/`, the zero app `loom build` builds (without a dev server's `app/.pyreon/`). It was missing from `files`, so `loom build` from an npm install failed with "could not locate the observatory app".

- [#4858](https://github.com/pyreon/pyreon/pull/4858) [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package declares the supported Node.js floor: `"engines": { "node": ">=22" }`. 73 packages declared no `engines`, 13 said `>= 22` and the seven `@pyreon/compiler-*` binaries still said `>=18`. Node.js 22 is the floor of the support matrix (Node.js 22+, Bun 1.3+, browsers at Baseline 2024, iOS 17+, Android minSdk 26+), now stated on the stability page and in SECURITY.md; the new `check-support-matrix` gate keeps every package, the native platform floors and both documents in agreement, so a new package cannot ship without the field.

  Upgrade: manual — run on Node.js 22 or later (or Bun 1.3 or later); npm warns on an older Node.js

- [#4751](https://github.com/pyreon/pyreon/pull/4751) [`9cd77ca`](https://github.com/pyreon/pyreon/commit/9cd77ca2f0e69b259d6f6775c077086e91ebf620) Thanks [@vitbokisch](https://github.com/vitbokisch)! - zero follows Vite's resolved `base`, with two explicit bases: a ROUTE base (always a path: `zero({ base })`, else Vite's base when it is a path, else `/`) for router links, `__ZERO_BASE__`, the dev and production servers' routing and the PWA scope, and an ASSET base (Vite's resolved base, which may be a CDN URL) for chunks, SSG modulepreloads, `cssMode: 'asset'` stylesheets, OG images and self-hosted fonts. `vite build --base /x/`, a programmatic `build({ base })` or `vite.config.base` no longer leave any of those under `/`, and a CDN base no longer becomes a `/https://…` router base. The dev server now renders pages under a base (it rendered the loading fallback, with unprefixed links). Precedence: an explicit `zero({ base })` wins, then Vite's base, then `/`; zero's plugin no longer returns its default `/` over a Vite-level base. zero's `<Link>` / `createLink` / `useLink().href()` now render an internal root-relative href with the router base, like `<RouterLink>`. The internal `argvHasBaseFlag` helper is removed. loom's static-site build no longer passes its `--base` to zero separately.

  Upgrade: manual — a `base` in `vite.config.ts` or a programmatic `build({ base })` that zero used to IGNORE (it forced `/`; `vite build --base` reached only the assets) now takes effect: assets move under it, and when it is a path the routes do too. Remove it if you relied on it being ignored. A relative `./` base now stops ssg/ssr/isr builds with an error (it only ever worked at the root; use a path or a CDN URL, or `mode: 'spa'`), and `zero({ pwa })` needs a path base. `zero({ base })` must now be a root-relative path (a missing trailing slash is added; no `//host`, `/\`, query, fragment, whitespace or `..`; `undefined` means unset): a CDN URL, `./` or `docs/` there is rejected at config time — move it to `vite.config.base`. (It never worked: it became the router base, `/https://cdn…/about`, or never matched a request path.) An app that set a different `vite.config.base` and `zero({ base })` gets `zero({ base })` for both, as before for assets. Code importing the internal `argvHasBaseFlag` must stop.

- Updated dependencies [[`396de14`](https://github.com/pyreon/pyreon/commit/396de1408ba9651b9e4d47e98cbbc669113088af), [`13f9897`](https://github.com/pyreon/pyreon/commit/13f989732a2fa85ba1212550901d0ab191e9d08a), [`e63f109`](https://github.com/pyreon/pyreon/commit/e63f109a145b96da6301323988bbab32fa10f8f0), [`9cd77ca`](https://github.com/pyreon/pyreon/commit/9cd77ca2f0e69b259d6f6775c077086e91ebf620), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`8485cd3`](https://github.com/pyreon/pyreon/commit/8485cd31118f1f6fe87ed7fa03f9164ebb022861), [`d7350a3`](https://github.com/pyreon/pyreon/commit/d7350a39ecee9a17dafd11d3c60330644e31dbb6), [`9cd77ca`](https://github.com/pyreon/pyreon/commit/9cd77ca2f0e69b259d6f6775c077086e91ebf620), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`6522f8d`](https://github.com/pyreon/pyreon/commit/6522f8d1442f80cbc313e385c5df8a20daf78bdc), [`552188e`](https://github.com/pyreon/pyreon/commit/552188ec945af3a5e999c6776d338777bb0d7758), [`3894bcf`](https://github.com/pyreon/pyreon/commit/3894bcfd6c00c7a43b572a66edc2b916cacaba29), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`6a71c5f`](https://github.com/pyreon/pyreon/commit/6a71c5fba5a64a6ab32fc3fc023afabdf8977989), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`eb1234a`](https://github.com/pyreon/pyreon/commit/eb1234a28aca17f7c4f74f07db8aac00f8167e65), [`82b200b`](https://github.com/pyreon/pyreon/commit/82b200b85c70c73b32bf5b0ede1c4304daad4772), [`c5dab5e`](https://github.com/pyreon/pyreon/commit/c5dab5e4f4e9aa5e9c3154300f07151286d1a104), [`79c6ebb`](https://github.com/pyreon/pyreon/commit/79c6ebb9b2e7f753cbe751765b77a7376cb1197f), [`0de9ca5`](https://github.com/pyreon/pyreon/commit/0de9ca5bfb002927562a80a73fcfd99df8e0fe3a), [`33032db`](https://github.com/pyreon/pyreon/commit/33032dbae35037120e22254d616dcab8df79bbad), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`33032db`](https://github.com/pyreon/pyreon/commit/33032dbae35037120e22254d616dcab8df79bbad), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f), [`daba200`](https://github.com/pyreon/pyreon/commit/daba200aa50a3548b71ffbbb421539d3c9d4517d), [`c397d94`](https://github.com/pyreon/pyreon/commit/c397d9404ad080322d7136b8067890254e093d52), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`95e806f`](https://github.com/pyreon/pyreon/commit/95e806fcb3ba59f0cfd02f48e279052ab689338b), [`396de14`](https://github.com/pyreon/pyreon/commit/396de1408ba9651b9e4d47e98cbbc669113088af), [`396de14`](https://github.com/pyreon/pyreon/commit/396de1408ba9651b9e4d47e98cbbc669113088af), [`396de14`](https://github.com/pyreon/pyreon/commit/396de1408ba9651b9e4d47e98cbbc669113088af), [`0de9ca5`](https://github.com/pyreon/pyreon/commit/0de9ca5bfb002927562a80a73fcfd99df8e0fe3a), [`09cb92f`](https://github.com/pyreon/pyreon/commit/09cb92f87dfd93aa900c729fa37c3dbb03501d9e), [`1389a05`](https://github.com/pyreon/pyreon/commit/1389a05d67fa4870503874e4b1feeb34ce8d7136), [`5c4ac80`](https://github.com/pyreon/pyreon/commit/5c4ac804f25a6d5824edc53d8cb0c7be20b01d97), [`2c01201`](https://github.com/pyreon/pyreon/commit/2c0120190e33ff79c9d43e097240c10621660cdb), [`f4c955e`](https://github.com/pyreon/pyreon/commit/f4c955ea66eea292e8bb8ac612bdec71fded46e8), [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d), [`396de14`](https://github.com/pyreon/pyreon/commit/396de1408ba9651b9e4d47e98cbbc669113088af), [`990d518`](https://github.com/pyreon/pyreon/commit/990d518ae59a070d69c460f6f9fc73b1e2f19bd7), [`d4da414`](https://github.com/pyreon/pyreon/commit/d4da41457864545b2ed5b810bfd573dd2086ef39), [`ca334d6`](https://github.com/pyreon/pyreon/commit/ca334d6862e42aa9dc9d115e9829340bb6ba322b), [`2dafe31`](https://github.com/pyreon/pyreon/commit/2dafe315d127373993874ea89410190b17db74cc), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`d6c8e1f`](https://github.com/pyreon/pyreon/commit/d6c8e1f07d81138bd517c175c55751c1444cb6b4), [`2c01201`](https://github.com/pyreon/pyreon/commit/2c0120190e33ff79c9d43e097240c10621660cdb), [`9cd77ca`](https://github.com/pyreon/pyreon/commit/9cd77ca2f0e69b259d6f6775c077086e91ebf620), [`df5c888`](https://github.com/pyreon/pyreon/commit/df5c8882709c2f161bda3ed894e25ee59013d013), [`396de14`](https://github.com/pyreon/pyreon/commit/396de1408ba9651b9e4d47e98cbbc669113088af)]:
  - @pyreon/zero@0.55.0
  - @pyreon/router@0.55.0
  - @pyreon/server@0.55.0
  - @pyreon/styler@0.55.0
  - @pyreon/runtime-dom@0.55.0
  - @pyreon/core@0.55.0
  - @pyreon/reactivity@0.55.0
  - @pyreon/runtime-server@0.55.0
  - @pyreon/elements@0.55.0
  - @pyreon/rocketstyle@0.55.0
  - @pyreon/hooks@0.55.0
  - @pyreon/vite-plugin@0.55.0
  - @pyreon/ui-core@0.55.0
  - @pyreon/unistyle@0.55.0
  - @pyreon/config@0.55.0
  - @pyreon/head@0.55.0

## 0.54.0

### Minor Changes

- [#4481](https://github.com/pyreon/pyreon/pull/4481) [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The observatory follows the shared Pyreon theme preference: `localStorage['pyreon-theme']` (`'light' | 'dark'`), otherwise `prefers-color-scheme`, dark by default — the same rule as pyreon.dev, the docs and Atlas. It is applied before first paint, the toggle writes the shared key, and a choice made in another tab applies live. Loom's old `loom:theme` key is still read as a fallback. The palette is now the Pyreon design system's ink / paper / ember, and every text role (including text on the accent fill and the status badges) passes 4.5:1 in both modes; the light-mode faint text and the dark-mode faint text and footer separators did not.

- [#4756](https://github.com/pyreon/pyreon/pull/4756) [`a48a7cb`](https://github.com/pyreon/pyreon/commit/a48a7cba1703ad1920a0835052dac2b50848fee6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `loom scan` reports a `loom.ignore` entry that does nothing as a `stale-ignore` warning (overridable with `loom.severity`): one that matches no finding at any severity (the defect it excused is gone, or its `pkg` / `dep` / `code` never matched), or one that every match of is already taken by an earlier entry (shadowed). An entry for a live `info` finding is not stale. The finding points at the file the entry is declared in. Under `--no-imports`, entries for the lexical codes are not judged. A repo with stale entries will see new warnings, which fail `--strict` until the entries are removed or corrected.

- [#4481](https://github.com/pyreon/pyreon/pull/4481) [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The observatory takes the Pyreon tool-app layout: a 48 px top bar with the workspace name, the view switch, the error / warning / info counts and the exit code `loom scan` would return; the package list grouped by resolution depth (severity glyph and blast-radius count per row, a filter field instead of the kind buttons); a view bar per view; a 340 px detail rail (deps · dependents · blast, findings, depends-on, blast radius, resolution path, and the `loom.ignore` entry that suppresses the first finding); and a status bar with the scan counts and the suppressions in force. Below 860 px the list is a drawer, below 760 px the rail too. With nothing selected (how it opens) the rail shows the workspace overview: counts, findings by severity, cycles, the five widest blast radii and the gate. Platform packages (only an optionalDependency of one parent, e.g. `@pyreon/compiler-<os>-<arch>`) are ranked under their parent, not beside it.

  The graph draws internal packages as boxes, one column per depth, and selecting a package lights its blast radius; dev edges are an opt-in layer. The matrix now shows external version usage by default (drift coloured by severity, phantom and unused declarations marked, "drift only" narrowing), with the import DSM one chip away. Impact leads with the selection's blast radius; the manifest view shows an excerpt of this scan's report with a download of the full document. The graph is keyboard-operable (one tab stop, Enter selects); the dev server shows a themed loading line while it scans and a themed error with a reload when a rescan fails.

  Report additions: `report.gate` (`{ strict, exit }`, what `loom scan` exits with under the resolved settings) and `issue.ignored` (the `loom.ignore` reason, as data). Breaking for embedders of `@pyreon/loom/ui`: the `KindFilter` type and the model's `kind` signal are gone (the list filters by text; externals have their own group).

### Patch Changes

- [#4481](https://github.com/pyreon/pyreon/pull/4481) [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05) Thanks [@vitbokisch](https://github.com/vitbokisch)! - create-zero, create-multiplatform, `pyreon-native`, lathe, loom and atlas now print in the shared Pyreon terminal theme (the one `pyreon doctor`, `pyreon-lint` and `zero build` use): a header line naming what ran, findings as symbol · rule · message with a `↳ file:line:col` line, and a last line that is the verdict with counts and elapsed time. Colour is truecolor on dark or light terminals (`PYREON_CLI_THEME`, `COLORFGBG`), 16 colours otherwise, plain under `NO_COLOR`, `TERM=dumb` or a pipe, and symbols fall back to ASCII when the locale is not UTF-8. Every `--json`, lathe `diff --format github|markdown|json` and LSP payload is unchanged byte for byte.

  - create-zero honours `FORCE_COLOR` and `TERM=dumb` (it ignored both), ends with `✓ created <name> · N files · <ms>`, and no longer erases earlier answers on a terminal that reports 0 columns.
  - loom: warnings use `!`, findings point at the importing files or the declaring `package.json`, and the verdict is the last stdout line; the CLI no longer calls `process.exit()`, which cut piped output off mid-line.
  - lathe: messages wrap instead of being truncated at 120 characters; `--color` / `--no-color` still force colour on and off.

- [#4481](https://github.com/pyreon/pyreon/pull/4481) [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every Pyreon command now prints in the shared terminal theme, and the theme gains a 256-colour level.

  - New flags: `pyreon check --gha` and `pyreon-lint --format gha` print one GitHub Actions annotation per finding. `@pyreon/lint` also exports `formatGha` and the `TermChoice` type.
  - 256 colours: a terminal that advertises 256 colours but not truecolor (`TERM=xterm-256color`, macOS Terminal, `FORCE_COLOR=2`) now gets the nearest xterm-256 colour for each role instead of 16 colours. Every index keeps at least 4.5:1 contrast on dark and light backgrounds. Colour-level options that took `0 | 1 | 2` (where 2 was truecolor) now take `0 | 1 | 2 | 3`: 2 is 256 colours and 3 is truecolor, the numbering `FORCE_COLOR` uses. `FORCE_COLOR=1|2|3` is a minimum: a terminal that advertises more keeps it.
  - Migrated: `pyreon check`, `plain`, `add`, `context` and the usage errors; `pyreon-lint --list`, `--why-off`, `--init` and watch mode; `zero dev` and the failure output of every `zero` command; the zero build's route-mode table and perf advisor; `lathe pull` and `--watch`; usage errors in `pyreon-native`, atlas and loom; `loom build` and `loom dev` status lines; create-zero's argument and fatal errors; the MCP server's fatal error.
  - States the reference did not show: an empty run ends on `ℹ` (never `✓`), a run stopped with Ctrl-C ends on `! interrupted · elapsed` and exits 130 (watch modes end on `ℹ stopped watching` and exit 0), and a table that does not fit a narrow terminal stacks its rows instead of cutting them.
  - Lines wrap at the terminal's width, at most 100 columns; `PYREON_CLI_WIDTH` sets it. A verdict too long for the line moves its counts onto an indented line.
  - `pyreon-lint --watch` now prints a verdict after a clean re-lint, so a fixed problem no longer stays on screen.
  - Every `--json` output is unchanged byte for byte.

- [#4422](https://github.com/pyreon/pyreon/pull/4422) [`2610d24`](https://github.com/pyreon/pyreon/commit/2610d248313fb85ccd787af6d65e62e2aa56c8a9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Documentation and API-reference corrections (manifests feed `llms.txt` and MCP `get_api`). Every docs page and README now runs Pyreon CLIs through their scoped package (`npx @pyreon/lathe init`, not `npx lathe init`, which ran an unrelated npm package), and `pyreon doctor`'s doc-claims gate fails on an unscoped `npx` / `bunx` / `pnpm dlx` / `yarn dlx` command for one of our bins. The gate also checks the lint VS Code README's rule and category counts, the rx function count, the table feature count and the document-primitives format count. MCP `validate`'s text output now includes the column (`line 3, column 9`).

- [#4517](https://github.com/pyreon/pyreon/pull/4517) [`f1cb3b3`](https://github.com/pyreon/pyreon/commit/f1cb3b3a42824e578da8fa85a2207a16f65dddf6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Comments, READMEs and the loom manifest point at the grouped example paths (`examples/compat/<framework>`, `examples/fixtures/<name>`). No runtime change.

- [#4637](https://github.com/pyreon/pyreon/pull/4637) [`b897c0c`](https://github.com/pyreon/pyreon/commit/b897c0cdaad93269877719c96061698f2069e987) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `loom build --base <path>` output now works when served from that path. The base reached Vite but not zero, so the prerendered modulepreloads and the view tabs pointed at the site root. Served from the base, the chunks 404'd and the page was blank. The base now goes to zero as well, and the tabs are built from Vite's resolved base.

- [#4638](https://github.com/pyreon/pyreon/pull/4638) [`c8c0228`](https://github.com/pyreon/pyreon/commit/c8c0228e1e5e0b3742fdbdec69e7aa8feb26155d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A dependency cycle no longer inflates `depth`. Depths were relaxed through the cycle until the V−1 bound, so one three-package loop in a 14-package workspace reported depth 13 where the longest acyclic chain is about 5. Depth is now the longest path on the condensation: each cycle is collapsed to one node, and its members share one depth. `loom-report.json`'s `graph.depths` and `stats.depth` change for workspaces with a runtime cycle.

- [#4662](https://github.com/pyreon/pyreon/pull/4662) [`c2f6c70`](https://github.com/pyreon/pyreon/commit/c2f6c700f264a0f39afe44ad4ea70e6d6ce8d6b0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Docs only: the `loom build` documentation no longer claims the site works opened from `file://`. It has to be served over HTTP: from `file://` the browser blocks its module scripts, and a relative `--base ./` does not help. `--base` is documented as an absolute public path. The sample `loom scan` output is updated to a real scan of this repository.

- [#4563](https://github.com/pyreon/pyreon/pull/4563) [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package now declares its tier in `package.json`: `"pyreon": { "stability": "stable" | "experimental", "experimentalSubpaths"?: [...] }`. From 1.0 the semver promise covers Stable packages only; Experimental packages, and the experimental subpaths of Stable packages (every `./native-plugin`, `@pyreon/core/plain`, `@pyreon/compiler/audits` and `/plain`, `@pyreon/charts/engine`, and the `./webview` subpaths of code, flow and rich-text), may break in a minor release. Each README opens with a status line generated from the field. The policy, including the compiler-helper ABI rule and deprecations, is at https://pyreon.dev/docs/stability-and-direction.

  The `@pyreon/http` and `@pyreon/loom` READMEs no longer claim the packages are unpublished.

  **Breaking (`@pyreon/meta`):** the barrel no longer re-exports `@pyreon/document-primitives` (the `Doc*` components, `createDocumentExport`, `documentTheme`, `extractDocNode`, `DocumentPreview`) or `@pyreon/connector-document` (`extractDocumentTree`, `resolveStyles`), because both are Experimental and meta is Stable. Upgrade: install those packages and import from them directly.

  The ui-core, unistyle, rocketstyle, coolgrid and elements manifests no longer claim that the low-level `Provider` logs a dev warning; it has not warned for some time.

- Updated dependencies [[`cb2ea6f`](https://github.com/pyreon/pyreon/commit/cb2ea6f8a76e9b02b4072ca17d7cae331fe88854), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`597eff1`](https://github.com/pyreon/pyreon/commit/597eff15a534373d09bb290e8749608611b8319f), [`2b7bd65`](https://github.com/pyreon/pyreon/commit/2b7bd65052f774038cac080e75a98f2601ae9887), [`a4a2ebc`](https://github.com/pyreon/pyreon/commit/a4a2ebc7f014a7f93fc34431aef232f6e28b83ab), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`c5a75b9`](https://github.com/pyreon/pyreon/commit/c5a75b980c3712ab9549d86826dd3356c4dc537f), [`a687a5a`](https://github.com/pyreon/pyreon/commit/a687a5a93823d53bd65f0dafa55b5747a2d87fca), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`8d3ca8a`](https://github.com/pyreon/pyreon/commit/8d3ca8ad3216e33216bbc28ebbc750ecc052d6fa), [`036d048`](https://github.com/pyreon/pyreon/commit/036d048f58c6055b925994799e7b7387ef6bd234), [`bde19d7`](https://github.com/pyreon/pyreon/commit/bde19d7426b6bdf21dddfab911969136c22676a3), [`e73349e`](https://github.com/pyreon/pyreon/commit/e73349e22a4da8491b27a3eebef7a4cc253a2e77), [`371775a`](https://github.com/pyreon/pyreon/commit/371775af88a6db4b301351230c27ef1d2e2b2d23), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`a0658bc`](https://github.com/pyreon/pyreon/commit/a0658bc295a6890010f96fd3ed8eb4a1bf539283), [`f31485c`](https://github.com/pyreon/pyreon/commit/f31485c7eb6d1eaf402bfd6554bb9165da118012), [`c7760f6`](https://github.com/pyreon/pyreon/commit/c7760f6801d1d73f52454729ebb5132fc2e62011), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`aede571`](https://github.com/pyreon/pyreon/commit/aede571eb489fa90250a2690102020718217b137), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`cfd192d`](https://github.com/pyreon/pyreon/commit/cfd192d363b5a4c0860ee31280c1a6d3a743d38a), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`608cb93`](https://github.com/pyreon/pyreon/commit/608cb93578bec5c4f13be39f60117abd0b8d97f9), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`4360a8e`](https://github.com/pyreon/pyreon/commit/4360a8ec022b24674e767ee0877ef6d8d5946a23), [`457c9ce`](https://github.com/pyreon/pyreon/commit/457c9cebd6583f88cdb309f35b1dba6ae6fc8044), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`2610d24`](https://github.com/pyreon/pyreon/commit/2610d248313fb85ccd787af6d65e62e2aa56c8a9), [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757), [`956a521`](https://github.com/pyreon/pyreon/commit/956a5214e0208b883767aee1d91acefefe7c1557), [`38f7aaa`](https://github.com/pyreon/pyreon/commit/38f7aaa8ee7f73c168d66b4e53f24d7f85e62ee4), [`6b7085a`](https://github.com/pyreon/pyreon/commit/6b7085a6bad6e48c7a764d0f502e755ed54aaf8e), [`5599585`](https://github.com/pyreon/pyreon/commit/559958524ecef0983eb604ce5628ed258d932b42), [`f1cb3b3`](https://github.com/pyreon/pyreon/commit/f1cb3b3a42824e578da8fa85a2207a16f65dddf6), [`8e3cb19`](https://github.com/pyreon/pyreon/commit/8e3cb19d59ba88747f162a2b99cd025a3ae58dcb), [`b2ad72e`](https://github.com/pyreon/pyreon/commit/b2ad72e34e901aa634f5ba91867cf71ed96a823a), [`93cd37d`](https://github.com/pyreon/pyreon/commit/93cd37d41484860321335daddf3e734d0977316c), [`93cd37d`](https://github.com/pyreon/pyreon/commit/93cd37d41484860321335daddf3e734d0977316c), [`41472a0`](https://github.com/pyreon/pyreon/commit/41472a0805c483d2c08291757c769cb807054b49), [`eae9e20`](https://github.com/pyreon/pyreon/commit/eae9e20bdbb2190213e68963afeb732ae71bf543), [`34fc2b5`](https://github.com/pyreon/pyreon/commit/34fc2b5cbffff3edb2b84a3fc96423c804d6a9f4), [`8e9b9ac`](https://github.com/pyreon/pyreon/commit/8e9b9acce45a76ac3a9b8eb5bd55bd4c159ae1a9), [`bed3ef0`](https://github.com/pyreon/pyreon/commit/bed3ef0fc388e45f2baf0641554770c3b19b86d9), [`0e5acc1`](https://github.com/pyreon/pyreon/commit/0e5acc144e3bd34aead7c7bc5c49b303ed163f01), [`871f6f0`](https://github.com/pyreon/pyreon/commit/871f6f0925f4793441138947c8834fe0b6b426d2), [`26815df`](https://github.com/pyreon/pyreon/commit/26815dfed810d848b28e09395d6ee171f3c10db4), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`1e1c9b7`](https://github.com/pyreon/pyreon/commit/1e1c9b7c54cb7c02d30e64e86da5d823cb3595e4), [`871f6f0`](https://github.com/pyreon/pyreon/commit/871f6f0925f4793441138947c8834fe0b6b426d2), [`c21ab54`](https://github.com/pyreon/pyreon/commit/c21ab54734096ac2613f998f5eba3f05dfe8c094), [`e1ecb93`](https://github.com/pyreon/pyreon/commit/e1ecb93626b9d92ca216e0f5c25ce879a95f78c9), [`f854ab0`](https://github.com/pyreon/pyreon/commit/f854ab0432c2c1b353ea8b4b90d0aa88afde8311), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`1d0d0b8`](https://github.com/pyreon/pyreon/commit/1d0d0b8afde33477e6e7191f6607fd029a79b33a), [`f6e6ca8`](https://github.com/pyreon/pyreon/commit/f6e6ca8315fa061c274e831c64a791ad2270a31b), [`9e8449e`](https://github.com/pyreon/pyreon/commit/9e8449ed4dd5838f8b3ae1fe37105a7f1f8c6dda), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`1cc7355`](https://github.com/pyreon/pyreon/commit/1cc7355def1b6470e1ac7961469e4608c819f79a), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`0d8dcb0`](https://github.com/pyreon/pyreon/commit/0d8dcb02f4d8e02eb10e74128a08778a121640a9), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`ee2ceac`](https://github.com/pyreon/pyreon/commit/ee2ceaca63005c306834a67f712432345cd45441), [`e1c1ae7`](https://github.com/pyreon/pyreon/commit/e1c1ae7a01ff948b1ebc393601cd3e983512706c), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`a8d60d3`](https://github.com/pyreon/pyreon/commit/a8d60d3c2262bf85b8bd994132b43c0aa9d9a5d1), [`25481e6`](https://github.com/pyreon/pyreon/commit/25481e68be63b4bec399434dd62e40d94d9dac0f), [`2360982`](https://github.com/pyreon/pyreon/commit/2360982240544405e69c1774547c438cc8077c5b), [`764f456`](https://github.com/pyreon/pyreon/commit/764f4563540df567a2115924b31fed812cf042ce), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`62df919`](https://github.com/pyreon/pyreon/commit/62df919c544f8c3fb0bd24913adc7bb001d05868), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`aae80e5`](https://github.com/pyreon/pyreon/commit/aae80e5067b8e172113d7f23a90c03a084eb7f1d), [`776553c`](https://github.com/pyreon/pyreon/commit/776553c08275c9d4591443ee56f8e61023a070c8), [`776553c`](https://github.com/pyreon/pyreon/commit/776553c08275c9d4591443ee56f8e61023a070c8), [`5f64d7e`](https://github.com/pyreon/pyreon/commit/5f64d7e1821eb6b7fed029a33d926a6315dcda09), [`6572180`](https://github.com/pyreon/pyreon/commit/657218094153dbd5d6a0d0d6dca7398b13803412), [`993da4e`](https://github.com/pyreon/pyreon/commit/993da4e176bbd4d692b6b7fc19b6a7c60fc25d43), [`529f472`](https://github.com/pyreon/pyreon/commit/529f472cdafb84f49090d7431d598f3dca5c9a11), [`b1f9bfe`](https://github.com/pyreon/pyreon/commit/b1f9bfe4a5200225b6076044d310b1fcc2d0383e), [`511dd4a`](https://github.com/pyreon/pyreon/commit/511dd4acac8c673cafcc26dc9d4af88311300f98), [`5abcb2d`](https://github.com/pyreon/pyreon/commit/5abcb2d51816c8e114b0755cf761ba58a4ea8db5), [`8199a5c`](https://github.com/pyreon/pyreon/commit/8199a5c5f9252139504dd3a026de973c77e92ade), [`ed925ac`](https://github.com/pyreon/pyreon/commit/ed925ac8a0b8f49e0fbade1438cfb2de0e20d1e4), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`96616a5`](https://github.com/pyreon/pyreon/commit/96616a57db3e85db9415f7cbd780f4a7a43e7ca9), [`fc12522`](https://github.com/pyreon/pyreon/commit/fc12522441c02e15db1d9670013401f3fe926593), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`542ec9a`](https://github.com/pyreon/pyreon/commit/542ec9a6e31be64efb8a767012deff6b36b108b1), [`9ad118e`](https://github.com/pyreon/pyreon/commit/9ad118ec46145a24d960863d3d96b4fb6392fe5a), [`1a7ccdd`](https://github.com/pyreon/pyreon/commit/1a7ccdda20096710a2486f67e97025776552f3f5), [`0902367`](https://github.com/pyreon/pyreon/commit/0902367dc7c94b66247e7e9e837f604b971644e1), [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155), [`634e91a`](https://github.com/pyreon/pyreon/commit/634e91ab406a374e8eb0881fdb964266320702d1), [`c0df87c`](https://github.com/pyreon/pyreon/commit/c0df87ca58a9c23fcc0035cb46c3db5f9f399c46), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155), [`04ccbe7`](https://github.com/pyreon/pyreon/commit/04ccbe7d34879d554e35524a03f5e2f5761775fb), [`03b6bfa`](https://github.com/pyreon/pyreon/commit/03b6bfa460bca4b9512ea411a5eaef79033dc1b8), [`a18904a`](https://github.com/pyreon/pyreon/commit/a18904a9fd4f1ff15f5fd17ae13c3b2ea7d5d754), [`e78e8cd`](https://github.com/pyreon/pyreon/commit/e78e8cd0756ef31ad97a00cca09fae1f05dcdc8f), [`32ea199`](https://github.com/pyreon/pyreon/commit/32ea199473b1454c80c62b739a8c1b095edf9ff1), [`f83783d`](https://github.com/pyreon/pyreon/commit/f83783d045742eb636e7cbf9264a4eace58150a0), [`b89ab6f`](https://github.com/pyreon/pyreon/commit/b89ab6fae4fc1bbec161f0994987375a2eabe822), [`d54e046`](https://github.com/pyreon/pyreon/commit/d54e04684f2a3f541c90a20380014547b79708c7), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`d6e6abe`](https://github.com/pyreon/pyreon/commit/d6e6abed57089ca38125928ab254534915e37eaf), [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744), [`0fc7458`](https://github.com/pyreon/pyreon/commit/0fc745886238a2ead837732f4eea6022fdd33781), [`cc39f71`](https://github.com/pyreon/pyreon/commit/cc39f7107e4c0283687f5ce2e10cd66d77468b18), [`cc39f71`](https://github.com/pyreon/pyreon/commit/cc39f7107e4c0283687f5ce2e10cd66d77468b18), [`a070ccc`](https://github.com/pyreon/pyreon/commit/a070ccc135f0c492010f670d21e45d3abb17bb09), [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c), [`38f7aaa`](https://github.com/pyreon/pyreon/commit/38f7aaa8ee7f73c168d66b4e53f24d7f85e62ee4), [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`c5b8883`](https://github.com/pyreon/pyreon/commit/c5b88831f5fae4dfeef3da5beb309cd2fd674b14), [`a48a7cb`](https://github.com/pyreon/pyreon/commit/a48a7cba1703ad1920a0835052dac2b50848fee6), [`bc6f40c`](https://github.com/pyreon/pyreon/commit/bc6f40ca8281e08f1a8f3e7cb988ad4092aadff8), [`03727ea`](https://github.com/pyreon/pyreon/commit/03727ea27fadbce6a5c0f93293757c90d2ac3ceb), [`1cd43b5`](https://github.com/pyreon/pyreon/commit/1cd43b5c6b6a3d71b671221ad292b12548f9b90e), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`87ccdb5`](https://github.com/pyreon/pyreon/commit/87ccdb56ca5247dcfbb1309c7875d65204549b0d), [`9018b4b`](https://github.com/pyreon/pyreon/commit/9018b4b2ef3fb50b6eacbdca9f9e553ad0efb541), [`3f1009e`](https://github.com/pyreon/pyreon/commit/3f1009eb66fbf6aac01a9b74c096d747bd6f5e6c), [`a6c4897`](https://github.com/pyreon/pyreon/commit/a6c48979002c0ab1b1066d63321e414814967862), [`ab90ebc`](https://github.com/pyreon/pyreon/commit/ab90ebc06667adb17efd936df98ffd1067f48527), [`7bb39b4`](https://github.com/pyreon/pyreon/commit/7bb39b4076d20e95b2cd0a05c43650a53e2d0e87), [`1a82dcc`](https://github.com/pyreon/pyreon/commit/1a82dcc99c3e4fe9e1b3ba071373003e983befa5), [`38f7aaa`](https://github.com/pyreon/pyreon/commit/38f7aaa8ee7f73c168d66b4e53f24d7f85e62ee4), [`1451442`](https://github.com/pyreon/pyreon/commit/14514429cefc2d68a138d4520a70bbba577fdc06), [`2360982`](https://github.com/pyreon/pyreon/commit/2360982240544405e69c1774547c438cc8077c5b), [`a5635c1`](https://github.com/pyreon/pyreon/commit/a5635c178584d49173d2f47740abcc30f7b4fe49), [`3ea632e`](https://github.com/pyreon/pyreon/commit/3ea632e40a6cba1211fc95307e7c721ac39b388b), [`9627463`](https://github.com/pyreon/pyreon/commit/962746396dcd5d2f7b6dc951088f22dd899284b9), [`09262fa`](https://github.com/pyreon/pyreon/commit/09262fa053d7c995f64bb26e351b7f7492f16c30), [`3acf603`](https://github.com/pyreon/pyreon/commit/3acf60374e846db9d16e3b5906d4488c5dbe3038), [`0743754`](https://github.com/pyreon/pyreon/commit/0743754b227be5e0aaaef5000a123c0191c0f192), [`40ad39b`](https://github.com/pyreon/pyreon/commit/40ad39b5f1d3d3ee9f30124cd78869c4013e5d71), [`700a06c`](https://github.com/pyreon/pyreon/commit/700a06c75804dd488000db0cb7716f421d997823), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`9c4a292`](https://github.com/pyreon/pyreon/commit/9c4a2921c0c1d8f9af426948d144c32df85f7c68), [`2575f71`](https://github.com/pyreon/pyreon/commit/2575f710fa2e1146461405c4771d45408fac4dc5), [`42343f4`](https://github.com/pyreon/pyreon/commit/42343f44de58e4ec797c1cd02685833bd4515c11), [`2fe2c1e`](https://github.com/pyreon/pyreon/commit/2fe2c1e6bcc4dbcfe1d8d349c46e97a7353e85c5), [`d9ca85b`](https://github.com/pyreon/pyreon/commit/d9ca85b69ffe1289c8fa4d88e2afa9be4fc766c0), [`fb2f90b`](https://github.com/pyreon/pyreon/commit/fb2f90bf1f2c63d7cbd4508e65d4299c6966ff8e), [`f84ebc7`](https://github.com/pyreon/pyreon/commit/f84ebc7919cde856440cf0771c843eb735563d55), [`0c0bf63`](https://github.com/pyreon/pyreon/commit/0c0bf630656d09aea58774fe4333defeaec56f71), [`69d2827`](https://github.com/pyreon/pyreon/commit/69d282718603be3ec4ecc6a9c6cff47ec4d67875), [`a0658bc`](https://github.com/pyreon/pyreon/commit/a0658bc295a6890010f96fd3ed8eb4a1bf539283), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`a0658bc`](https://github.com/pyreon/pyreon/commit/a0658bc295a6890010f96fd3ed8eb4a1bf539283), [`2979e47`](https://github.com/pyreon/pyreon/commit/2979e47ade6278c73a0f50ba5120bef21cb01139), [`b8ff5dc`](https://github.com/pyreon/pyreon/commit/b8ff5dcc6a724d5c635e2f3af4f8011dde025d0a), [`48d97f8`](https://github.com/pyreon/pyreon/commit/48d97f801ac5d7bea124f246d7939d8347433535), [`3e3bb3f`](https://github.com/pyreon/pyreon/commit/3e3bb3f5f01f7b628fdac1b1bfef48550504abd4), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`7ed6c99`](https://github.com/pyreon/pyreon/commit/7ed6c9995eb87a26aaef6b0f8c7526a6291e3b4e), [`9e3d608`](https://github.com/pyreon/pyreon/commit/9e3d60870e000c7a9404d885b3d2207f80c94868), [`f1aa5ed`](https://github.com/pyreon/pyreon/commit/f1aa5edb158f88d8beb22c893972362f1dffbd1a), [`5fa21a9`](https://github.com/pyreon/pyreon/commit/5fa21a95219b8714ed9648a1790a619f6cfa8092), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`112ac72`](https://github.com/pyreon/pyreon/commit/112ac7231dd464b99ddefb7eb23b305b5151da90), [`2655fa3`](https://github.com/pyreon/pyreon/commit/2655fa3b4a29943b5c3f83dd6516eeeb3f26ec67), [`143e288`](https://github.com/pyreon/pyreon/commit/143e2887ff318a8e0842774eb2e320f085253400), [`cb149d2`](https://github.com/pyreon/pyreon/commit/cb149d203b6a8417f3dbdca2f6d0ea19bb0d1f1e), [`f703796`](https://github.com/pyreon/pyreon/commit/f703796329d51f218ea10190b95d7c3f166e41f5), [`c3bd80c`](https://github.com/pyreon/pyreon/commit/c3bd80c467ce940c0298ab6b85eabb5fd0463ef6), [`e5f746d`](https://github.com/pyreon/pyreon/commit/e5f746db830031c6c011ca518d629a0ff5f8ac77), [`2e9b71e`](https://github.com/pyreon/pyreon/commit/2e9b71e9c6735377511d152ada609c539fbca870), [`b0064b5`](https://github.com/pyreon/pyreon/commit/b0064b51d8724a4f4a1db626926280d6abc764fd), [`c655989`](https://github.com/pyreon/pyreon/commit/c6559893e81150811adf41052b550d58e196d43a), [`4c56327`](https://github.com/pyreon/pyreon/commit/4c5632769f5df19db831799298b3713577751957), [`929cc6f`](https://github.com/pyreon/pyreon/commit/929cc6f7f074ef9d910f91984bef4293a48f613b), [`ee253f5`](https://github.com/pyreon/pyreon/commit/ee253f5e763e60a1802511c4763be2d2874deec9), [`8106e81`](https://github.com/pyreon/pyreon/commit/8106e81d8f6915d18f40a65574edaa2f604e2337), [`8a5702e`](https://github.com/pyreon/pyreon/commit/8a5702ea3588f18ced3a7d419b825630b70d07b1), [`c1f21cc`](https://github.com/pyreon/pyreon/commit/c1f21cca9d17b2563fa847907e0019fc4e6425d2), [`eb3c73b`](https://github.com/pyreon/pyreon/commit/eb3c73b5a4d6ee91cb5042a7e1d0afe994d5430a), [`2360982`](https://github.com/pyreon/pyreon/commit/2360982240544405e69c1774547c438cc8077c5b), [`2e9b71e`](https://github.com/pyreon/pyreon/commit/2e9b71e9c6735377511d152ada609c539fbca870), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`c77b104`](https://github.com/pyreon/pyreon/commit/c77b104b9809a2c9a175b34ce8d38080d262d142), [`c5d086d`](https://github.com/pyreon/pyreon/commit/c5d086df30d65a4628525283a10bdb9ad9fb2bab), [`97a22c8`](https://github.com/pyreon/pyreon/commit/97a22c83414e885440971a4fde64c09009c8223f), [`dbe8c10`](https://github.com/pyreon/pyreon/commit/dbe8c10c84e8f3ed58cf9acdba92a6fface7b552), [`e314cc6`](https://github.com/pyreon/pyreon/commit/e314cc619da7e5a2064681047fee5509581ef02d), [`2de6084`](https://github.com/pyreon/pyreon/commit/2de6084df506180f468f9674fa341fea50044574), [`5ac3683`](https://github.com/pyreon/pyreon/commit/5ac3683659150fbe2f6c232f9e2303dda1a5ac62), [`5962200`](https://github.com/pyreon/pyreon/commit/59622007df4fbcebb33c64d7ae0be19133aaeac9), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`48d97f8`](https://github.com/pyreon/pyreon/commit/48d97f801ac5d7bea124f246d7939d8347433535), [`7cf23ff`](https://github.com/pyreon/pyreon/commit/7cf23ffe9cc7ced5d684b1faf84c2dff1226946c), [`48d97f8`](https://github.com/pyreon/pyreon/commit/48d97f801ac5d7bea124f246d7939d8347433535), [`b8ff5dc`](https://github.com/pyreon/pyreon/commit/b8ff5dcc6a724d5c635e2f3af4f8011dde025d0a), [`4f8415c`](https://github.com/pyreon/pyreon/commit/4f8415c7bbadf5bacee1378ff3424a68cb075f8a), [`330bafd`](https://github.com/pyreon/pyreon/commit/330bafdeb0476c50a5a00404c2dab32b0cfb0361), [`e314cc6`](https://github.com/pyreon/pyreon/commit/e314cc619da7e5a2064681047fee5509581ef02d), [`2b64691`](https://github.com/pyreon/pyreon/commit/2b64691ad58e3e22b5502dc9d8ba3ee117f44c58), [`282ed1a`](https://github.com/pyreon/pyreon/commit/282ed1ae49ab3f6be24cdcc290de97654ab42c2b), [`e314cc6`](https://github.com/pyreon/pyreon/commit/e314cc619da7e5a2064681047fee5509581ef02d), [`6788072`](https://github.com/pyreon/pyreon/commit/6788072ca16c81c31048bcfdc33945bec59f0c61), [`2298954`](https://github.com/pyreon/pyreon/commit/2298954b3f6539db6bd1a1da06ba7f93bf9707fd), [`f6f3609`](https://github.com/pyreon/pyreon/commit/f6f360978249302ecff14c820192ad302d94851b), [`a6ca513`](https://github.com/pyreon/pyreon/commit/a6ca513ed9eb3d2ca00568ceb6c06bf26f4d4d66), [`cfd192d`](https://github.com/pyreon/pyreon/commit/cfd192d363b5a4c0860ee31280c1a6d3a743d38a), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`39242af`](https://github.com/pyreon/pyreon/commit/39242af07e2a192db33a5a1e92f4c89b08f88a6c), [`a595f13`](https://github.com/pyreon/pyreon/commit/a595f1330ed096df4c7fa73cdc3c0d498845729d)]:
  - @pyreon/zero@0.54.0
  - @pyreon/hooks@0.54.0
  - @pyreon/runtime-dom@0.54.0
  - @pyreon/core@0.54.0
  - @pyreon/runtime-server@0.54.0
  - @pyreon/server@0.54.0
  - @pyreon/styler@0.54.0
  - @pyreon/vite-plugin@0.54.0
  - @pyreon/reactivity@0.54.0
  - @pyreon/ui-core@0.54.0
  - @pyreon/elements@0.54.0
  - @pyreon/head@0.54.0
  - @pyreon/config@0.54.0
  - @pyreon/rocketstyle@0.54.0
  - @pyreon/router@0.54.0
  - @pyreon/unistyle@0.54.0

## 0.53.0

### Patch Changes

- Updated dependencies [[`c933f92`](https://github.com/pyreon/pyreon/commit/c933f92e20104aba2807e229f03b9f0530135cb3), [`d7408b7`](https://github.com/pyreon/pyreon/commit/d7408b7cf9cbb5c64be7490e97b27b3a0ae9b906), [`62e0aad`](https://github.com/pyreon/pyreon/commit/62e0aadfc0565ba64fd59da61338fd6061c3da14), [`54d95ea`](https://github.com/pyreon/pyreon/commit/54d95ea5b6cf3d2840dcfc0b809fe0c6e45486c5), [`4d3fae3`](https://github.com/pyreon/pyreon/commit/4d3fae39e62d0fe71392990b878f2d94686a1c5f), [`2c98031`](https://github.com/pyreon/pyreon/commit/2c980310b388ecc18d7812a418d836dd20afc060), [`62e0aad`](https://github.com/pyreon/pyreon/commit/62e0aadfc0565ba64fd59da61338fd6061c3da14), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`b0d6ac0`](https://github.com/pyreon/pyreon/commit/b0d6ac0c32c0b678d97144f43e750683bf1225ae), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`a346a44`](https://github.com/pyreon/pyreon/commit/a346a44570955f23cd6ce385f0d26c8c8e340d4d), [`54d95ea`](https://github.com/pyreon/pyreon/commit/54d95ea5b6cf3d2840dcfc0b809fe0c6e45486c5), [`3a99132`](https://github.com/pyreon/pyreon/commit/3a9913259128893d500874f47deae69687e5e9f5)]:
  - @pyreon/hooks@0.53.0
  - @pyreon/vite-plugin@0.53.0
  - @pyreon/runtime-dom@0.53.0
  - @pyreon/core@0.53.0
  - @pyreon/elements@0.53.0
  - @pyreon/reactivity@0.53.0
  - @pyreon/rocketstyle@0.53.0
  - @pyreon/router@0.53.0
  - @pyreon/styler@0.53.0
  - @pyreon/ui-core@0.53.0
  - @pyreon/zero@0.53.0
  - @pyreon/head@0.53.0
  - @pyreon/runtime-server@0.53.0
  - @pyreon/server@0.53.0
  - @pyreon/unistyle@0.53.0
  - @pyreon/config@0.53.0

## 0.52.0

### Minor Changes

- [#2788](https://github.com/pyreon/pyreon/pull/2788) [`6288cb8`](https://github.com/pyreon/pyreon/commit/6288cb8171a9b9373dc2f932fc999082cd17ddd3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `loom build` prerenders the observatory to a standalone static site — one page per view, deployable to any static host or openable from disk.

  The observatory is now a `@pyreon/zero` app, so the five views are real fs-routes (`/`, `/matrix`, `/cycles`, `/impact`, `/manifests`) instead of a `view` signal. Until now there was no way to send someone a link to the cycles view; now every view has a URL, its own prerendered page, and its own chunk. The view tabs render as real links when the host supplies `hrefFor`, and `mountObservatory` is unchanged — both new `<Observatory>` props are optional and default to today's behaviour.

  `@pyreon/zero`, `head`, `router`, `runtime-server` and `server` join `vite` and `@pyreon/vite-plugin` as OPTIONAL peers: the app root has to resolve zero's own graph (bun's isolated layout does not expose it transitively), but `loom scan` — the CI gate and the command most people run — still needs none of them, and `loom build` names the whole set when they are absent.

### Patch Changes

- [#3602](https://github.com/pyreon/pyreon/pull/3602) [`2ac084f`](https://github.com/pyreon/pyreon/commit/2ac084f5c3c762902e38004b3787f806d155d338) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The repo's contributor rules moved from `.claude/rules/` to `.agents/rules/`, and the agent instructions from `CLAUDE.md` to `AGENTS.md`, so they work with any coding agent. Tools that read those files now look in the new places: the MCP `get_anti_patterns` and `get_browser_smoke_status` tools, the lint rule `pyreon/require-browser-smoke-test`, and the `pyreon doctor` doc-claims gate. Messages and comments that pointed at the old paths are updated.

  The six `@pyreon/native-*` packages no longer describe themselves on npm as "PRIVATE / EXPERIMENTAL" or "Not published"; they are published, and their descriptions now say what each one is.

  `@pyreon/mcp`: `get_content_collection` and `get_content_entry` were registered and callable but missing from the manifest, so `mcp_overview` and the API reference did not list them. They are listed now, and `check-mcp-docs` fails when a registered tool and the manifest disagree in either direction.

- [#3638](https://github.com/pyreon/pyreon/pull/3638) [`a92fd69`](https://github.com/pyreon/pyreon/commit/a92fd69a81dde9b99ca8585e213454fbf399b7f5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Type the workbench and observatory theme through rocketstyle's `withTheme<Tokens>()` instead of casts.

  `rs` / `el` / `txt` from `@pyreon/atlas/ui` are now bound to Atlas's `ThemeTokens`, so a catalog built on them gets a typed, checked `t` in every `.theme()` and dimension callback. **Breaking:** the `dim` adapter is removed from `@pyreon/atlas/ui`; write `.states((t) => …)` directly, since `t` is now typed.

- [#2704](https://github.com/pyreon/pyreon/pull/2704) [`1d74edc`](https://github.com/pyreon/pyreon/commit/1d74edc1b85c22714b9ee4b86e8fa9228be2ca93) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Update external dependencies to latest across the workspace: tanstack query/virtual patches, tiptap 3.29.2, codemirror view 6.43.8, shiki 4.4.2, elkjs 0.12, yjs 13.6.32, MCP SDK 1.30, oxc 0.143, magic-string 1.1.0, pragmatic-drag-and-drop 2.0.2, and tooling (vite 8.2.0, playwright 1.62.1 — both previously held back by upstream bugs now fixed). `@pyreon/testing` widens its `@testing-library/jest-dom` peer to `^6.0.0 || ^7.0.0` (v7 verified). TypeScript stays capped `<7.0.0` (TS7 removed the classic Compiler API); `@tanstack/table-core` stays on v8 (v9 is a structural API rewrite that would break `@pyreon/table`'s public options surface — tracked as its own migration).

- [#3675](https://github.com/pyreon/pyreon/pull/3675) [`153bb4b`](https://github.com/pyreon/pyreon/commit/153bb4b7da3d3b13d61aa588c6302d4ca7650948) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Accuracy fixes found by a docs audit:

  - `@pyreon/zero-content`: a directive opener with bare text after the name (`:::caution Title`, `:::details Label`, `:::math inline`) now warns for ANY name, not only the five callout types — an unknown name never became a directive, so it shipped as literal `:::caution …` text with no diagnostic. `:::math`, `:::mermaid` and `:::details` no longer emit a spurious "Unknown callout directive" warning.
  - `@pyreon/loom`: `loom --help` now lists `dev` (it was missing) and files `--json` under `scan`, where it applies.
  - `@pyreon/cli`: `pyreon loom` help and docstring name all three loom commands (`scan`, `dev`, `build`).
  - `@pyreon/lint`: `prefer-canonical-primitive` no longer cites a stale primitive count; `prefer-isserver`'s JSDoc no longer claims the rule is not auto-fixable.

- [#3669](https://github.com/pyreon/pyreon/pull/3669) [`c95ea09`](https://github.com/pyreon/pyreon/commit/c95ea0941a5a09cd9b14e817b09c857ce64b1112) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Docs/manifest accuracy pass over the ui-system and tools packages — no runtime changes.

  - `@pyreon/ui-core`: manifest grew from 6 to 18 `api[]` entries, now covering every real export — `init`, the descriptor-safe `get`/`set`/`merge`/`pick`/`omit`/`isEmpty`/`isEqual` utilities, `throttle`, `compose`, `resolveSlot`, `isPyreonComponent`, `render`, `useStableValue`, `HTML_TAGS`/`HTML_TEXT_TAGS`, the `getThemeEngine`/`setThemeEngine` theme-engine registration seam, and `resolveCssVariables`. The deprecated internal `Provider`/`context` are now called out in `gotchas`.
  - `@pyreon/unistyle`: manifest grew from 11 to 14 entries — added `values`, and the Custom-Property Style Extraction (CPSE) primitives (`cpseRewrite`/`cpseVarName`/`extractStyleVar`, `cpseStyled`) that were previously undocumented despite backing the `styleExtraction: true` opt-in.
  - `@pyreon/atlas`: added `atlas init`, `atlas check`, and `defineAtlas` manifest entries — three real CLI/API surfaces that had zero documentation on the manifest or the docs site. Corrected `defineAtlas`'s description: it types `createAtlas()`'s programmatic options, not the wider `atlas.config.ts` file convention (a real, easy-to-hit type mismatch if conflated).
  - `@pyreon/lathe`: added `resolveProjects`, `resolveTransform`, and `worstVerdict` manifest entries (referenced in existing examples but previously undocumented).
  - `@pyreon/lint`: added the `lintAsync` manifest entry (the worker-pool sibling of `lint()`, used by the CLI itself for large runs).
  - `@pyreon/loom`: added the `loom build` manifest entry — a real, shipped CLI command (static-site export of the observatory) that was missing from both the manifest and the docs site.

  Docs-site fixes:

  - `docs/elements.md`: documented the previously-unexplained `contentDirection`/`contentAlignX`/`contentAlignY` trio (governs a SIMPLE Element's layout, default `'rows'`) and the per-slot `beforeContentDirection`/`afterContentDirection` trio, and clarified that the existing `direction`/`alignX`/`alignY` props only apply once `beforeContent`/`afterContent` make an Element compound — passing `direction` alone on a simple Element was silently a no-op with no explanation anywhere in the docs.
  - `docs/ui-core.md`: added the theme-engine registration seam section (`getThemeEngine`/`setThemeEngine`) and fixed a broken internal anchor link.
  - `docs/atlas.md`: added `atlas init` and `atlas check` sections — both real, documented-in-`--help` commands with zero prior coverage; renamed the stale "The four commands" heading (five sub-sections were already documented, plus two more added here).
  - `docs/loom.md`: added the `loom build` section.
  - `docs/lathe.md`: added the `lathe pull` section and a full CLI flags reference (`--target`, `--base-url`, `--client`, `--validator`, `--strict-native`, `--fail-on-breaking`, `--watch`), none of which were previously documented on the docs site despite being real, shipped flags.

- [#2796](https://github.com/pyreon/pyreon/pull/2796) [`bdee35d`](https://github.com/pyreon/pyreon/commit/bdee35d2915b34a31dbf3a7e184bccaf4a014a07) Thanks [@vitbokisch](https://github.com/vitbokisch)! - zero's nested SSR/SSG build now inherits the user's `pyreon()` transform options

  `mode: 'ssg' | 'ssr' | 'isr'` runs a nested Vite build over the same source. It
  cannot forward the outer `pyreon` plugin instance — a second `configResolved`
  rewrites captured output paths — so it constructs a fresh one, and that call was
  a bare `pyreon()`. Every transform option applied to the client graph and
  silently did not apply to the SSR graph.

  `ssrTemplate` was the sharpest case: it shapes only the SSR emit, so the SSR pass
  is the one place it does anything, and the one place it was dropped.
  `pyreon({ ssrTemplate: false })` in an SSG app was a no-op — `@pyreon/loom`'s
  static-site build hit this and carried a comment saying so.

  The plugin now publishes its options on its Vite `api` field
  (`PyreonPluginApi`), and zero carries the transform-shaping subset across:
  `compat`, `ssrTemplate`, `islands`, `jsxAutoImport`, `compileValidators`,
  `optimizeValidators`.

  Deliberately withheld, because forwarding them would mis-steer the sub-build:
  `ssr.entry` (its `config()` return sets `build.rollupOptions.input`, which beats
  the inline `build({ … })` argument — it would compile the user's server entry
  instead of the synthetic one zero wrote), `collapse` (client-graph-only, and it
  spawns its own nested build), and `lpih` / `devErrorPrinter` (dev-server-only).

  The split is typed as a total `Record` over `keyof Required<PyreonPluginOptions>`,
  so a newly added option is a typecheck error until it is classified rather than
  silently inheriting the wrong default.

- [#3121](https://github.com/pyreon/pyreon/pull/3121) [`ec0aff6`](https://github.com/pyreon/pyreon/commit/ec0aff6672efcac6f135b1f32b0b7e72e96db08c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Role-aware rule tiers — one config now covers server, client, isomorphic and
  multiplatform code, with no glob `overrides`.

  A general-purpose linter splits backend from frontend with hand-written globs
  the user keeps in sync. A framework does not have to guess: an fs-router API
  route, a `node:` import, an `island()` call and an entry file each PROVE where
  a file runs. `resolveFileRole()` reads them, strongest signal first, and
  defaults to `shared` — the strict answer, because an isomorphic file must
  satisfy both sides and guessing either one silently disables the other's rules.

  **This was already happening, badly.** Two rules classified server files with
  `filePath.includes('server')`, and `observer` contains `server` — so
  `use-intersection-observer.ts`, a client hook, was treated as a server file by
  both. Reproduced against `lintFile`, then fixed. A third rule re-implemented
  `isTestFile` inline, omitting `/__tests__/`.

  **Eleven new rules across five new groups** (113 rules, 25 categories,
  10 groups). Every one gated by the RUNNER via `appliesTo`, never by the rule —
  `exemptPaths` was opt-in per rule and 55 of 102 silently ignored it, and a role
  gate written rule-by-rule would repeat that exactly.

  - **`isomorphic`** — `no-locale-dependent-format`, `no-timezone-dependent-date`,
    `no-unstable-render-id`, `no-node-builtin-in-component`. Hydration mismatches
    that are correct in every unit test and wrong for some users in production.
  - **`backend`** — `no-sync-fs-in-request-path`, `no-floating-promise-in-handler`.
  - **`web-perf`** — `prefer-passive-listener`, `no-unbounded-raf-loop`.
  - **`portable`** — `no-out-of-subset-construct`, `no-platform-branch-without-fallback`.
    PMTC warns about these too, but only for files a native app's entry graph
    reaches; the catalog names that gap directly ("a feature no example uses is
    one no gate ever compiles"). These fire at authoring time instead.
  - **`js`** — `require-error-cause`.

  **Precision came from measurement, not taste.** Run unscoped against this repo
  the first cut produced **over 5,000 findings**; reading them produced five
  narrowings, and the final count is **11**:

  | finding              | cause                                                            | narrowing                                                |
  | -------------------- | ---------------------------------------------------------------- | -------------------------------------------------------- |
  | 4,388 subset         | web-only internals are entitled to the whole language            | fires only where `portablePaths` says a file must travel |
  | 469 floating promise | a shared util is not a request handler                           | the file must EXPORT a handler                           |
  | 149 sync fs          | Vite plugins and the compiler are server-role, not request paths | same handler gate                                        |
  | 14 raf               | a one-shot frame is ordinary                                     | must schedule ITSELF                                     |
  | 1 raf                | a double-rAF terminates                                          | self-REFERENCE, not merely nested                        |
  | 11 locale            | benches print to a console                                       | `bench/` and `e2e/` are build role                       |
  | 2 timezone           | `new Date(y, m, d).getDate()` is timezone-independent arithmetic | only Dates representing an INSTANT                       |
  | 2 error-cause        | a custom error class has no options slot                         | built-in error constructors only                         |

  **Two real bugs found and fixed by the new rules.** The scaffolded dashboard
  template formatted money and dates with no locale in 14 places — every
  generated app shipped a hydration mismatch on its own front page. Fixed with a
  `lib/format.ts` that pins locale AND timezone, which is also the pattern users
  should copy. And five `throw new Error(msg)` sites inside `catch` now pass
  `{ cause }`, so the stack points at what actually broke.

  Also closes the review finding on `no-unsanitized-inner-html`: a dead
  assignment was a half-written hop loop, and finishing it fixed a real
  false positive — a sanitized value that had been renamed once
  (`const body = clean`) was flagged.

- [#2854](https://github.com/pyreon/pyreon/pull/2854) [`9ea3bc0`](https://github.com/pyreon/pyreon/commit/9ea3bc0105d1d867a86cee578b8e124caef41754) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `loom build` now forces `NODE_ENV=production` for the build (restoring the caller's value afterwards), so a stray value in the environment can no longer produce a non-production site.

  `vite build` sets `NODE_ENV` only when it is UNSET, and Vite derives `isProduction` from that variable — not from `mode`, so passing `mode: 'production'` does not help. Any caller with `NODE_ENV` already set (`development` in a dev shell, `test` under any test runner) therefore got a site with every `process.env.NODE_ENV !== 'production'` branch in Pyreon still in the bundle: dev-only lifecycle warnings shipped to users, and 3894 MB of build memory against 952 MB.

  Vite's behaviour is right for a general-purpose command, where `NODE_ENV=staging` may steer a user's own config. Nothing here can — the build runs `configFile: false`, so no user config is loaded and nothing legitimate reads the value, and `loom build` has no dev variant.

  This also fixes an intermittent `Coverage (Full)` failure on main: the suite's in-process build inherited vitest's `NODE_ENV=test` and peaked just under node's ~4 GB old-space cap, so the worker died and vitest attributed it to whichever spec was in flight — reported as a failure in `strip-equivalence`, which was innocent. The build now runs as a spawned subprocess (exercising the shipped bin and built `lib/`), and a new spec asserts the emitted bundle is production even though the spawn inherits `NODE_ENV=test`.

- [#3621](https://github.com/pyreon/pyreon/pull/3621) [`b47e041`](https://github.com/pyreon/pyreon/commit/b47e041753e57fb38a26c1a57f15349c770c2727) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `loom` now fails loudly where it used to give a wrong answer.

  - A scan that finds no workspace packages exits 1 instead of reporting "fabric clean". Run from inside a member package, the error names the workspace root to scan instead.
  - Unknown or misspelled flags and `loom` config keys are errors with a did-you-mean. Options accept `--out site` as well as `--out=site`; before, the spaced form was read as the directory argument.
  - `--port` is validated. Without it, `loom dev` uses 5230 or the next free port instead of failing.
  - `loom dev` reports with the same settings `loom scan` resolves from `pyreon.config.*`, shows an error page when a rescan fails, and keeps its own Vite dependency cache so it no longer invalidates the project's.
  - `loom build` writes to `<dir>/loom-dist` by default, prints one line, and no longer ships `.vite/` or `_pyreon-ssg-paths.json`.
  - Added `--version` and `loom <command> --help`; the help now documents `dev` and `--port`. `loom scan | head` no longer prints an EPIPE stack trace.

  In `@pyreon/zero`, informational build output (the prerender line, the route-mode table, the build summary) now goes through Vite's logger and respects `logLevel`. The SSG server bundle's chunks use `.mjs` like its entry, so Node no longer asks you to add `"type": "module"` to your own `package.json`.

- [#3612](https://github.com/pyreon/pyreon/pull/3612) [`0005029`](https://github.com/pyreon/pyreon/commit/000502927b91ec561ffba757a71f85bd62010cd3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `loom scan` no longer misreads two JavaScript shapes. A regex literal holding a quote (`/'/`) used to open a string and flip string/code state for the rest of the line, which could hide a real import or report one written inside a string. A template nested in an interpolation (`${`…`}`) used to end the outer template early and expose the inner template's text as code. Both could produce a false `phantom-dep` or miss a real dependency. Regexes are now recognised by the usual lexical rule (after an operator, an opening bracket or a keyword), and interpolations are walked as code, including nested templates, strings, comments and regexes.

- [#3622](https://github.com/pyreon/pyreon/pull/3622) [`6bb2ade`](https://github.com/pyreon/pyreon/commit/6bb2ade11cdb51c3980ea6180d6e2c895141b759) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Scanner correctness fixes in `loom scan`:

  - `lib/` and `dist/` are skipped only at a package's root. A nested `src/lib/` is ordinary source and is now scanned, so dependencies used only there are no longer reported as `unused-dep` and undeclared imports there are no longer missed.
  - A `package.json` that exists but is not valid JSON now fails the scan with `[Pyreon] loom: <path> is not valid JSON: <reason>`. Previously a malformed member was silently dropped (its siblings then saw it as an external package) and a malformed root was reported as "no package.json".
  - `typeof import('x')` is recognized as a type query, not a runtime import.
  - Identifiers or methods that merely end in a keyword (`myrequire('x')`, `reimport('x')`, `loader.import('x')`) are no longer recorded as imports.
  - `!negation` workspace globs are matched as globs, not literal paths.
  - `pnpm-workspace.yaml` is read for the `packages:` key only (block or flow form); lists under other keys such as `onlyBuiltDependencies` no longer become workspace globs.
  - A dependency declared in both `dependencies` and `peerDependencies` produces one graph edge instead of two.
  - A package whose root `tsconfig*.json`, or a `.json` it publishes through `exports`, sets `compilerOptions.jsxImportSource` now counts that package as used, so a TypeScript preset package is no longer told its JSX runtime dependency is unused.

- [#3457](https://github.com/pyreon/pyreon/pull/3457) [`20a7696`](https://github.com/pyreon/pyreon/commit/20a7696b3b8b0977f1abdd8bdba6d8570617d948) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix `phantom-type-dep` never firing for a package with no runtime imports.

  `detectPhantoms` opened each package with `if (!prod) continue`, which skipped
  the whole package — and the TYPE-only scan below it — whenever `imports.prod`
  had no entry for that name. A package whose runtime imports are all relative,
  or all already declared, has no entry there at all, so its undeclared
  `import type` specifiers were never checked.

  That is exactly the shape where `phantom-type-dep` is the only finding
  available: a types-heavy package, or one whose bare specifiers are all
  type-only, was silently exempt from the detector written for it.

  The prod map now defaults to empty instead of skipping the package, so the
  type-only pass runs regardless. No change for packages that already had
  runtime imports.

- [#3627](https://github.com/pyreon/pyreon/pull/3627) [`b28e614`](https://github.com/pyreon/pyreon/commit/b28e6149e41dd5882a7ea18f64a2dd57c8256175) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Observatory UI: instant interactions, responsive layout, and a polished static build.

  - **Matrix**: renders only edge cells in a CSS grid (~1.3k nodes instead of ~23k) and drives selection through one stylesheet, so a selection change costs ~7 ms instead of a 2.5–3.9 s freeze. Sticky row/column headers, a selection crosshair, foundations-first ordering (back-edges sit above the diagonal), scroll reset on entry.
  - **Graph**: built once per shown set; hover and selection no longer recreate the SVG. Selection moved by ↑/↓ or ⌘K is scrolled into view (sidebar and graph). External labels keep their scope and truncate in the middle.
  - **⌘K** owns its own query — typing no longer re-filters the sidebar and graph behind the dialog — and caps rendered hits at 50. Result names are readable in dark mode; the field no longer draws a square outline over the `esc` hint.
  - **Manifest** is a real table with aligned columns and a sticky header (the grid-on-a-button layout stacked every cell).
  - **Theme** follows `prefers-color-scheme`, remembers the toggle, and sets the page background; light-mode contrast raised.
  - **Mobile**: sidebar and detail panel become drawers, tabs scroll horizontally, the graph gets the screen.
  - **Static build** (`loom build`): now ships the fonts, the page reset and the graph/matrix styles (previously only `loom dev` injected them), and carries the selection across tab navigations in the URL hash. The matrix page drops from 1.2 MB to ~330 KB.
  - `loom dev` serves the UI with Pyreon's production gate folded, removing ~330 ms of dev-only instrumentation from the first mount.
  - Detail panel and manifest show info-severity findings alongside errors and warnings.

- [#2752](https://github.com/pyreon/pyreon/pull/2752) [`e0e0dc0`](https://github.com/pyreon/pyreon/commit/e0e0dc066470e92066652ccbd739ae0d6e518c58) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Eight README examples are now typechecked in CI.

  `check-doc-examples` only ever looked at `docs/src/content/docs/**`; package READMEs carry ~550 `ts`/`tsx` blocks and nothing verified any of them. The gate now walks package READMEs too, and each of these packages has one verified-clean example opted in with the `// @check` marker.

  Each was compiled before being marked, not marked and then debugged. No content changed — the marker is a comment inside the fence.

- [#3557](https://github.com/pyreon/pyreon/pull/3557) [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Stop publishing the build's bundle-analysis report.

  `vl_rolldown_build` writes an HTML treemap per entry into `lib/analysis/`, and
  54 packages published it: every install downloaded a build report (258 KB for
  `@pyreon/charts`) that is not part of the package. Their `files` now exclude
  `lib/analysis`, as ten packages already did. `pyreon doctor`'s distribution
  gate enforces it twice: a `vl_rolldown_build` package that publishes `lib`
  must exclude the report, and the live `npm pack --dry-run` probe fails if the
  tarball carries one.

- Updated dependencies [[`089064b`](https://github.com/pyreon/pyreon/commit/089064b8f9c98b297b2f7897a3721695be6cd1d2), [`2ac084f`](https://github.com/pyreon/pyreon/commit/2ac084f5c3c762902e38004b3787f806d155d338), [`1a64907`](https://github.com/pyreon/pyreon/commit/1a64907717ca2734bedaceceda00d368e0c0f2a9), [`d5f19b9`](https://github.com/pyreon/pyreon/commit/d5f19b9700962305b1cc4fd0e5da603ec884e759), [`fdd4dc2`](https://github.com/pyreon/pyreon/commit/fdd4dc2aef317b1c177f9751fcffb6d88554ff92), [`5493aa8`](https://github.com/pyreon/pyreon/commit/5493aa818aa3943c429ff37a35b2262401e4ecac), [`8563e97`](https://github.com/pyreon/pyreon/commit/8563e97ee5fd91daa6d74547c712ae6b71cffb47), [`ed98e38`](https://github.com/pyreon/pyreon/commit/ed98e380716dacea266b65e25394b5157265a415), [`fdd4dc2`](https://github.com/pyreon/pyreon/commit/fdd4dc2aef317b1c177f9751fcffb6d88554ff92), [`fdd4dc2`](https://github.com/pyreon/pyreon/commit/fdd4dc2aef317b1c177f9751fcffb6d88554ff92), [`ddf1cd6`](https://github.com/pyreon/pyreon/commit/ddf1cd6ab111ea756a2f76a524a1e2bc5c576e90), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`9045709`](https://github.com/pyreon/pyreon/commit/9045709020995c37692eb2a9a6ecd65f6b8c6e30), [`890f785`](https://github.com/pyreon/pyreon/commit/890f785acfeaed76836d925a2ff61e5169b97789), [`be6a2a4`](https://github.com/pyreon/pyreon/commit/be6a2a401520331b04f38c894f6ffafe5b454a35), [`57b94ed`](https://github.com/pyreon/pyreon/commit/57b94ed8cd4b2aa9d5bd16e52d39edcdb7056c62), [`1c70f68`](https://github.com/pyreon/pyreon/commit/1c70f68b69a7e9f60eb7d565bf8797a155353743), [`99a1888`](https://github.com/pyreon/pyreon/commit/99a188821c005c4750c3daf98fd2d0863a0e3b58), [`e56abb6`](https://github.com/pyreon/pyreon/commit/e56abb6b44873164473b085e0e64838e7d9e7012), [`79c1bf1`](https://github.com/pyreon/pyreon/commit/79c1bf13b1d8eb8fd65df9ff2d8fece58bed1aa0), [`c4c2d52`](https://github.com/pyreon/pyreon/commit/c4c2d5232856e31b733dbc992ea8cbb37201f53f), [`6bf2770`](https://github.com/pyreon/pyreon/commit/6bf2770d8d25e02aa853ac249b6c07923dac001d), [`ea669a1`](https://github.com/pyreon/pyreon/commit/ea669a11028d7067e80b8c59bb2f5d35d5cbda1b), [`1d74edc`](https://github.com/pyreon/pyreon/commit/1d74edc1b85c22714b9ee4b86e8fa9228be2ca93), [`96426be`](https://github.com/pyreon/pyreon/commit/96426bef7ac3c86cf60ab898813dde449b1b0954), [`b7bd8e8`](https://github.com/pyreon/pyreon/commit/b7bd8e86a8eb9f5fbcd3e145f467e0789ab6c3d0), [`a6e97cb`](https://github.com/pyreon/pyreon/commit/a6e97cb4c0ee97dbc405900d4d9655f8fd81937a), [`c95ea09`](https://github.com/pyreon/pyreon/commit/c95ea0941a5a09cd9b14e817b09c857ce64b1112), [`fc0f445`](https://github.com/pyreon/pyreon/commit/fc0f445c4bf32e5b04355fa17ec5a938e9a05448), [`9f02726`](https://github.com/pyreon/pyreon/commit/9f0272677bd083fb50998335257e31e44766e85d), [`1f3d974`](https://github.com/pyreon/pyreon/commit/1f3d974dd15cbc1151dab8a3d31c112465bbbd81), [`cc455e8`](https://github.com/pyreon/pyreon/commit/cc455e84d9ed7d682d963d44b25cd3c4bb89c7c8), [`6a7c0f1`](https://github.com/pyreon/pyreon/commit/6a7c0f1bb21f285fce47fe67492ce9a14c20fd6a), [`1431b7b`](https://github.com/pyreon/pyreon/commit/1431b7bc0f5e3b984ba2884674c8b998b0131bb4), [`ce16224`](https://github.com/pyreon/pyreon/commit/ce1622481cb8e11f3d2abe8df1cc290003018a13), [`a156c40`](https://github.com/pyreon/pyreon/commit/a156c4069ad6882d9e402efa552566dd5714b94d), [`a6e9c1a`](https://github.com/pyreon/pyreon/commit/a6e9c1a428aaec7de6d6ecd76e7601d2c7f41b48), [`215768a`](https://github.com/pyreon/pyreon/commit/215768ae52a01c22d4c6a428b5e62c8a6e83a6eb), [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae), [`9b1b20a`](https://github.com/pyreon/pyreon/commit/9b1b20ad8b5deb842079927bba39068749757cc6), [`4b40ea0`](https://github.com/pyreon/pyreon/commit/4b40ea0a0b88b467c61c737f385a3253c946368f), [`4234788`](https://github.com/pyreon/pyreon/commit/423478813e018e7974b1dbd07525772cc5164754), [`4234788`](https://github.com/pyreon/pyreon/commit/423478813e018e7974b1dbd07525772cc5164754), [`43d769d`](https://github.com/pyreon/pyreon/commit/43d769d04237ece6e20b90a4499bed14c2b3b03e), [`ce16224`](https://github.com/pyreon/pyreon/commit/ce1622481cb8e11f3d2abe8df1cc290003018a13), [`1a7ca7e`](https://github.com/pyreon/pyreon/commit/1a7ca7ef1f982e43e2564e805a980d0a45385b73), [`c0e9e9c`](https://github.com/pyreon/pyreon/commit/c0e9e9cad5ac2cd077ca00fcd51648cee47d9fa5), [`18bc355`](https://github.com/pyreon/pyreon/commit/18bc355db06ba5f8e2eabcc6a5e68d82387d3b95), [`88e7dff`](https://github.com/pyreon/pyreon/commit/88e7dffbba6223c776e47bb01a0600fedf8f2fab), [`cb15c01`](https://github.com/pyreon/pyreon/commit/cb15c012632b66ea26b777087251aa906006a168), [`75a47dd`](https://github.com/pyreon/pyreon/commit/75a47dd93736933a941109d9a844099a54bdf58a), [`cf50c79`](https://github.com/pyreon/pyreon/commit/cf50c79668fa46510df17f76906520c53d6e0e4a), [`bdee35d`](https://github.com/pyreon/pyreon/commit/bdee35d2915b34a31dbf3a7e184bccaf4a014a07), [`2b12889`](https://github.com/pyreon/pyreon/commit/2b12889546e64765a9c83c961e64c236f7b6dd76), [`80135d8`](https://github.com/pyreon/pyreon/commit/80135d80f82ea0f5f1c25da1f44512b8214529ea), [`99a1888`](https://github.com/pyreon/pyreon/commit/99a188821c005c4750c3daf98fd2d0863a0e3b58), [`8c8c43d`](https://github.com/pyreon/pyreon/commit/8c8c43deeb2b68a4d8b29ffdfe3890f7df94a888), [`0c77007`](https://github.com/pyreon/pyreon/commit/0c770074bd90515a3203bf41d1bd8bf5e3f01bef), [`71fbf23`](https://github.com/pyreon/pyreon/commit/71fbf23042b7ae852817dfa83ebecf1c9c85cca8), [`ce16224`](https://github.com/pyreon/pyreon/commit/ce1622481cb8e11f3d2abe8df1cc290003018a13), [`f2194d5`](https://github.com/pyreon/pyreon/commit/f2194d544ca7fc10dcc64b2aeb1c97dc923eabfe), [`b976aa0`](https://github.com/pyreon/pyreon/commit/b976aa02bd47feceb8c3fe574edf676dc190ae37), [`fc91492`](https://github.com/pyreon/pyreon/commit/fc91492c18cba19e38811486884eba76a46ef832), [`bcb04bd`](https://github.com/pyreon/pyreon/commit/bcb04bd844bd46bb8f30760e269f38746e911b5e), [`f166e69`](https://github.com/pyreon/pyreon/commit/f166e69d8308eaab6481cbee5d1afc6f813b15cb), [`69c191f`](https://github.com/pyreon/pyreon/commit/69c191f7235dabc5ecc6b6dd41f7ca72376076d5), [`2a85027`](https://github.com/pyreon/pyreon/commit/2a85027c190335e782bd581b5856ae2ef783207d), [`69c191f`](https://github.com/pyreon/pyreon/commit/69c191f7235dabc5ecc6b6dd41f7ca72376076d5), [`c41314d`](https://github.com/pyreon/pyreon/commit/c41314da54f7217a4a63cd0d6ec07583fd431001), [`f166e69`](https://github.com/pyreon/pyreon/commit/f166e69d8308eaab6481cbee5d1afc6f813b15cb), [`e6b70a5`](https://github.com/pyreon/pyreon/commit/e6b70a5c80ed7c9f338a6a750296ebe89e9dd9c2), [`cbd6459`](https://github.com/pyreon/pyreon/commit/cbd6459970423b7f7d94883685ae7c753895f1d9), [`ec0aff6`](https://github.com/pyreon/pyreon/commit/ec0aff6672efcac6f135b1f32b0b7e72e96db08c), [`ce819ca`](https://github.com/pyreon/pyreon/commit/ce819cadd41f50af25200da1cc130a35c52ab523), [`b47e041`](https://github.com/pyreon/pyreon/commit/b47e041753e57fb38a26c1a57f15349c770c2727), [`1275e17`](https://github.com/pyreon/pyreon/commit/1275e1726fed67b467377db956fda44827161589), [`ea4e50a`](https://github.com/pyreon/pyreon/commit/ea4e50ab7d97d84f2bd5518ea747280c34805611), [`c8c47f7`](https://github.com/pyreon/pyreon/commit/c8c47f7c1b1853c4fde3247d5d7618cab03b6c4f), [`9fe7be2`](https://github.com/pyreon/pyreon/commit/9fe7be2e14c2e42c79bd9267c410b9b4ebcc7676), [`fc0d636`](https://github.com/pyreon/pyreon/commit/fc0d636583d09a649c95d308d59b815a96a76a79), [`0764bf0`](https://github.com/pyreon/pyreon/commit/0764bf02cb3cc21881fbdebeabab9df35e13b7d7), [`408b9b5`](https://github.com/pyreon/pyreon/commit/408b9b5324bb06acd528abf9d21642bb93beb732), [`39db4ce`](https://github.com/pyreon/pyreon/commit/39db4ce30422821ac781e72d7cc27f43ac523e17), [`84e7444`](https://github.com/pyreon/pyreon/commit/84e7444cbde8b3f0259a1bdc91674d893d19d26c), [`489cba8`](https://github.com/pyreon/pyreon/commit/489cba8f7bb308ca26d27607a0c14c6dfa42da50), [`1a64907`](https://github.com/pyreon/pyreon/commit/1a64907717ca2734bedaceceda00d368e0c0f2a9), [`290a386`](https://github.com/pyreon/pyreon/commit/290a38675f6363ac6f8f8d24cab47a70ca081af9), [`ddd9586`](https://github.com/pyreon/pyreon/commit/ddd95868e9a865face6c204559df037c2eadcf41), [`411a373`](https://github.com/pyreon/pyreon/commit/411a3735a340bae20370de806eb3650b153b05ce), [`8a855d5`](https://github.com/pyreon/pyreon/commit/8a855d54a758f19d912152acc23beebb82c5ab14), [`d114ff8`](https://github.com/pyreon/pyreon/commit/d114ff8c83ac98acb0c421d0ee3217e43d4d713b), [`c9e2e3e`](https://github.com/pyreon/pyreon/commit/c9e2e3e44c5f1a1b00cdd2861b8b5bfa48cdded4), [`f8d6aae`](https://github.com/pyreon/pyreon/commit/f8d6aae6083c37a4d4aecde91d51979a1d3a5694), [`1612ed1`](https://github.com/pyreon/pyreon/commit/1612ed15b80c220d049212b0f62dabccb45aa9e9), [`50d9324`](https://github.com/pyreon/pyreon/commit/50d93245d8e28ba0a3c8217bd83a50d3dd6719d3), [`317367a`](https://github.com/pyreon/pyreon/commit/317367a9ade57b9aefd036441ebb397c8e3d1dc2), [`5c5e246`](https://github.com/pyreon/pyreon/commit/5c5e246832453a94e5ce112d11c9109d800d2889), [`384cb23`](https://github.com/pyreon/pyreon/commit/384cb23669ef897b74206c9441b8982a71729367), [`5867cca`](https://github.com/pyreon/pyreon/commit/5867cca15becbf4811effac32e81bdb3dc0a0d86), [`600f763`](https://github.com/pyreon/pyreon/commit/600f763fbd41493dd72812d875696a0ab3f2c623), [`1025315`](https://github.com/pyreon/pyreon/commit/1025315701d7eb0a2bea2958252c3a0efda34b29), [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e), [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e), [`51e5d80`](https://github.com/pyreon/pyreon/commit/51e5d8023751a9e97f9fc376f49263ab45fa378e), [`4f75a72`](https://github.com/pyreon/pyreon/commit/4f75a72ebbc4223a88d9ffc2ce950d962aa973a4), [`773f9df`](https://github.com/pyreon/pyreon/commit/773f9dfaafaed05a06b252b1f83a0f7d970dbb8d), [`3dba9dc`](https://github.com/pyreon/pyreon/commit/3dba9dceec5dc96c34686b70604b6d79939655a2), [`d98b60d`](https://github.com/pyreon/pyreon/commit/d98b60d48ec42e1cf4cc6f22e20262000384676a), [`e44dcc7`](https://github.com/pyreon/pyreon/commit/e44dcc7124a5617f95ddb69786be262a35280d5f), [`768f104`](https://github.com/pyreon/pyreon/commit/768f104018ced7568dde1c99990a21c273e924ec), [`e0e0dc0`](https://github.com/pyreon/pyreon/commit/e0e0dc066470e92066652ccbd739ae0d6e518c58), [`87b581a`](https://github.com/pyreon/pyreon/commit/87b581a6a28433116c9a6c8364fbb8e3cab15760), [`b0761a2`](https://github.com/pyreon/pyreon/commit/b0761a24e1a27e66eb7daed9bb53aeed693bd30b), [`0d4ebbf`](https://github.com/pyreon/pyreon/commit/0d4ebbf8a0c2ed015ee5fd29ff772cf66e7e0eb2), [`0e434c8`](https://github.com/pyreon/pyreon/commit/0e434c89a2d317a2862d56cc8d1e623a68d9b332), [`5493aa8`](https://github.com/pyreon/pyreon/commit/5493aa818aa3943c429ff37a35b2262401e4ecac), [`78f9652`](https://github.com/pyreon/pyreon/commit/78f965269befa8060db6661e9ce586f3d10c5337), [`c52e915`](https://github.com/pyreon/pyreon/commit/c52e915f03b8f7322a5e993ee50e8dfb653e8b58), [`1e6c0f2`](https://github.com/pyreon/pyreon/commit/1e6c0f26e906bb3628f37a663456d572985ea61d), [`a0c4cd7`](https://github.com/pyreon/pyreon/commit/a0c4cd7803dd244b79a8828dca36dff6c34b0b8c), [`a92fd69`](https://github.com/pyreon/pyreon/commit/a92fd69a81dde9b99ca8585e213454fbf399b7f5), [`80e2ce2`](https://github.com/pyreon/pyreon/commit/80e2ce2a77551338b3bf58c5bb6ef88236e5e285), [`6b84f8a`](https://github.com/pyreon/pyreon/commit/6b84f8aeca2303abb29e4a70b35cc664f790d256), [`db410a0`](https://github.com/pyreon/pyreon/commit/db410a0c599fde5df971c2d4ba3d95e18f7f62fb), [`a0611c4`](https://github.com/pyreon/pyreon/commit/a0611c4d5a9afa2472502f5d932e1ac152861e1e), [`b030408`](https://github.com/pyreon/pyreon/commit/b0304087973b540fa75fc0d627fd3a1dd120d1c1), [`4f75a72`](https://github.com/pyreon/pyreon/commit/4f75a72ebbc4223a88d9ffc2ce950d962aa973a4), [`c52e915`](https://github.com/pyreon/pyreon/commit/c52e915f03b8f7322a5e993ee50e8dfb653e8b58), [`f904416`](https://github.com/pyreon/pyreon/commit/f9044167f2716c658cc8b68fa2c1bde763ce328e), [`b047088`](https://github.com/pyreon/pyreon/commit/b047088bb852d53f740802a3dd388890b03cc7f9), [`9593fbc`](https://github.com/pyreon/pyreon/commit/9593fbc44375cc00f57865790a798bd53e479551), [`7c0d3cb`](https://github.com/pyreon/pyreon/commit/7c0d3cb9c7f158a0ce308fea3da9a7b487635b9a), [`24c4019`](https://github.com/pyreon/pyreon/commit/24c4019d3e2527bf063d65d62bf574b00965d1e4), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`c5c44b8`](https://github.com/pyreon/pyreon/commit/c5c44b811a413688d34bd96ee7dda367d75d8b03), [`e5b71bd`](https://github.com/pyreon/pyreon/commit/e5b71bd064c94914001644f1bbafafc3c2b97559), [`d0e57b2`](https://github.com/pyreon/pyreon/commit/d0e57b27ccbf9b4b90521235186a003f3d6bc3ca), [`6c9e618`](https://github.com/pyreon/pyreon/commit/6c9e6189660eee8d672825d6b6fc905155db2f9e), [`531d7a1`](https://github.com/pyreon/pyreon/commit/531d7a1c6294624c7e0ac63919d6bb4a70386c07), [`7255d9f`](https://github.com/pyreon/pyreon/commit/7255d9f9bf04eb4a2424c89de9e051ee0cd50937), [`a693a0f`](https://github.com/pyreon/pyreon/commit/a693a0f606597896da19d91d65cd6b7dfa447ec2), [`be6a2a4`](https://github.com/pyreon/pyreon/commit/be6a2a401520331b04f38c894f6ffafe5b454a35), [`cfbb342`](https://github.com/pyreon/pyreon/commit/cfbb3426f12049b86f596bc3337245accf75be5b), [`2486982`](https://github.com/pyreon/pyreon/commit/2486982da2c663375b7825ff23bbd0c16a94684c), [`fabd888`](https://github.com/pyreon/pyreon/commit/fabd888ac865155a5af687f1706bf918c6419f19), [`02905e4`](https://github.com/pyreon/pyreon/commit/02905e41eaaaf204e181abc7f8879093bb47dccf), [`6b1ff6b`](https://github.com/pyreon/pyreon/commit/6b1ff6bc64f0c8e285f61fd7e0a8790c18694818), [`b67df5e`](https://github.com/pyreon/pyreon/commit/b67df5ede1eed345022f3777968211f3526000c7), [`5493aa8`](https://github.com/pyreon/pyreon/commit/5493aa818aa3943c429ff37a35b2262401e4ecac), [`9dafed7`](https://github.com/pyreon/pyreon/commit/9dafed7a5238c057c44c00dcff3b56044f16dfa8), [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832), [`5493aa8`](https://github.com/pyreon/pyreon/commit/5493aa818aa3943c429ff37a35b2262401e4ecac), [`be6a2a4`](https://github.com/pyreon/pyreon/commit/be6a2a401520331b04f38c894f6ffafe5b454a35), [`5438e9a`](https://github.com/pyreon/pyreon/commit/5438e9a7496e4c6e5dac43bc03ab90459d147a59), [`0b2edfc`](https://github.com/pyreon/pyreon/commit/0b2edfc24f106f765bd356c2a572bcae0b75d8d0), [`57f0480`](https://github.com/pyreon/pyreon/commit/57f04800c4fc7bb5f2e4098e6b3399a0860ab6eb), [`e690309`](https://github.com/pyreon/pyreon/commit/e690309cc58c842fc8cb07869519b4288c667eb5), [`f84675f`](https://github.com/pyreon/pyreon/commit/f84675fb134fe96c7d76c1631f754954816183bd), [`5af143d`](https://github.com/pyreon/pyreon/commit/5af143d746be81a4a0d688243f123d532c455553), [`2bef24d`](https://github.com/pyreon/pyreon/commit/2bef24df3d5c86d709509906d4d1e831357b41c6), [`e506bcf`](https://github.com/pyreon/pyreon/commit/e506bcf796a930094e5f5665b72e7efa4967a62c), [`f8ee02a`](https://github.com/pyreon/pyreon/commit/f8ee02aadb4c1fa2c223201f8f2480a143341e42), [`37902b5`](https://github.com/pyreon/pyreon/commit/37902b5117083680c958b9ecf37af8572a126223), [`b689ffd`](https://github.com/pyreon/pyreon/commit/b689ffd0b004a387591c912479f080442ffce49b), [`f4e9268`](https://github.com/pyreon/pyreon/commit/f4e9268a750318ceb5f7d2dc40c185a53e6b5299), [`ba24de3`](https://github.com/pyreon/pyreon/commit/ba24de3274c315abf9f3f6c90ebe38e8390090bb), [`47dfb62`](https://github.com/pyreon/pyreon/commit/47dfb62f7ea49b523dfff216710e0ce6e1f5ec73), [`086ca67`](https://github.com/pyreon/pyreon/commit/086ca67dd5219a7e80111c2c62c301be4263f535), [`967f78b`](https://github.com/pyreon/pyreon/commit/967f78b1c1d87d1eac156b1d122d27e772734330), [`195a9dc`](https://github.com/pyreon/pyreon/commit/195a9dc6417f964eb3858772da449a3bc1f1d02a), [`29f1002`](https://github.com/pyreon/pyreon/commit/29f10026097e30e261dcc49ad25ea3928ab7e026), [`968781e`](https://github.com/pyreon/pyreon/commit/968781ea3156803fe79aef5ae11146fce1278986), [`5c175d4`](https://github.com/pyreon/pyreon/commit/5c175d42ddd614a6fd58c1832c36ea4f98898f5a), [`c26fcef`](https://github.com/pyreon/pyreon/commit/c26fcef861ec794ca7f0e0b2163d84f7b58c0866), [`214097a`](https://github.com/pyreon/pyreon/commit/214097ae90b62dcc59d5b098b027fb5c39055c74), [`0cc9209`](https://github.com/pyreon/pyreon/commit/0cc9209a35e4ab9e73e849dd092ed654c2a56ed4), [`127e5d6`](https://github.com/pyreon/pyreon/commit/127e5d65cd2a3cea8457a1bd6f397b75c0ad4597), [`50caf2d`](https://github.com/pyreon/pyreon/commit/50caf2d3f97fefa7afa6105e38c7f5940c427b5d), [`b735e04`](https://github.com/pyreon/pyreon/commit/b735e040674de13d31aa30913ff5a3896c2f8b90), [`c7feb0b`](https://github.com/pyreon/pyreon/commit/c7feb0b726ea78ef7b6a4d3a17e8ae85df471a67), [`5a83e86`](https://github.com/pyreon/pyreon/commit/5a83e86c2c1848de9b318e2fd011963f2125cd4d), [`6b90f4a`](https://github.com/pyreon/pyreon/commit/6b90f4adef7e514a4c9e8b7f2e8ec4bfa77b3e0e), [`c2503eb`](https://github.com/pyreon/pyreon/commit/c2503eba0b79f1b9460e125a582b4fee8ea5f188), [`2e60aea`](https://github.com/pyreon/pyreon/commit/2e60aeab613711749750e7c27407dea22c382c53), [`09b8661`](https://github.com/pyreon/pyreon/commit/09b8661fd6df33d6314db04518ca524fba5d04dc), [`b263f82`](https://github.com/pyreon/pyreon/commit/b263f82effa16d780f47f5d87f8d4a7a2f77602e), [`c2503eb`](https://github.com/pyreon/pyreon/commit/c2503eba0b79f1b9460e125a582b4fee8ea5f188), [`ffeea88`](https://github.com/pyreon/pyreon/commit/ffeea88b0ca39a8f0a1eb70051ba994ac15d8f9a), [`2cf6f2a`](https://github.com/pyreon/pyreon/commit/2cf6f2a15fe3d07ba78669b79f3a5385a60b6088), [`dc580fc`](https://github.com/pyreon/pyreon/commit/dc580fc13327c7a1ca1f23dc0ee5c25921470d1e), [`dc580fc`](https://github.com/pyreon/pyreon/commit/dc580fc13327c7a1ca1f23dc0ee5c25921470d1e), [`c2503eb`](https://github.com/pyreon/pyreon/commit/c2503eba0b79f1b9460e125a582b4fee8ea5f188), [`91d798e`](https://github.com/pyreon/pyreon/commit/91d798e7971c9e96c4c11070ea9843309fdee8ed), [`c2503eb`](https://github.com/pyreon/pyreon/commit/c2503eba0b79f1b9460e125a582b4fee8ea5f188), [`7ead5f8`](https://github.com/pyreon/pyreon/commit/7ead5f8c0b10e9301f66cc0dd6a6f8f1d3ea3bdb), [`dc580fc`](https://github.com/pyreon/pyreon/commit/dc580fc13327c7a1ca1f23dc0ee5c25921470d1e), [`552fd97`](https://github.com/pyreon/pyreon/commit/552fd97f949f73aaaa204f044acc4ce6b65c8844), [`b263f82`](https://github.com/pyreon/pyreon/commit/b263f82effa16d780f47f5d87f8d4a7a2f77602e), [`1339dbc`](https://github.com/pyreon/pyreon/commit/1339dbc85dc7e3fd87493932dde724cee59fbaac), [`92b8701`](https://github.com/pyreon/pyreon/commit/92b87011683004bcbb26641fd9a38dd0b0414a55), [`be6a2a4`](https://github.com/pyreon/pyreon/commit/be6a2a401520331b04f38c894f6ffafe5b454a35), [`c2503eb`](https://github.com/pyreon/pyreon/commit/c2503eba0b79f1b9460e125a582b4fee8ea5f188), [`c2503eb`](https://github.com/pyreon/pyreon/commit/c2503eba0b79f1b9460e125a582b4fee8ea5f188), [`c9043d8`](https://github.com/pyreon/pyreon/commit/c9043d82a4f2902c404e26e934ea5e2f68e97bfe)]:
  - @pyreon/runtime-dom@0.52.0
  - @pyreon/ui-core@0.52.0
  - @pyreon/zero@0.52.0
  - @pyreon/core@0.52.0
  - @pyreon/unistyle@0.52.0
  - @pyreon/hooks@0.52.0
  - @pyreon/runtime-server@0.52.0
  - @pyreon/router@0.52.0
  - @pyreon/server@0.52.0
  - @pyreon/styler@0.52.0
  - @pyreon/vite-plugin@0.52.0
  - @pyreon/reactivity@0.52.0
  - @pyreon/head@0.52.0
  - @pyreon/rocketstyle@0.52.0
  - @pyreon/elements@0.52.0
  - @pyreon/config@0.52.0

## 0.51.0

### Minor Changes

- `@pyreon/loom` reads its settings from the ecosystem-wide `pyreon.config.*`, (f35927f)
  and `@pyreon/config` gains the `loom` section that describes them.

  ```ts
  export default defineConfig({
    loom: {
      devPaths: ['src/manifest.ts', '**/*.gen.ts'],
      ignore: [
        {
          dep: 'sharp',
          code: 'unused-dep',
          reason: 'loaded by the image plugin',
        },
      ],
      strict: true,
      severity: { 'unused-dep': 'info', 'phantom-dep': 'error' },
    },
  })
  ```

  Two homes, one shape. The root `package.json`'s `loom` key predates the shared
  file, still works, and wins **per key** — mirroring how `atlas.config.*` beats
  `pyreon.config.*`. Per-key rather than whole-object so a project mid-migration
  can move one setting at a time without the manifest silently blanking
  everything it does not mention.

  Both homes go through ONE validator. Two would let one home accept what the
  other rejects — a config that works until you move it.

  `severity` is the adoption lever: raise a code to `error` once it is clean,
  lower one to `info` while it is being burned down, the same ratchet this repo
  runs its lint backlogs on. An unknown code is rejected **with the list of real
  ones**, and severity is applied BEFORE suppressions so an explicit `ignore`
  still has the last word — a deliberate wave-through should not be resurrected
  by a blanket raise.

  A config file that exists but cannot be loaded is a NAMED error, never a silent
  skip. `loom scan` has no bundler (vite is an optional peer used only by
  `loom dev`), so a TypeScript config needs a runtime that strips types — the
  message says so and points at `pyreon.config.mjs` or the manifest key.

  Bisect-verified: flip the precedence → the per-key spec fails; apply severity
  after suppressions → the ignore-wins spec fails. Suite 119/119.

- `loom.devPaths` — the project declares which package-relative paths are **not (9eb349c)
  shipping source**.

  Loom classifies imports by surface: shipping source drives `phantom-dep` and
  `prod-import-of-dev-dep` (both statements about what a CONSUMER receives),
  while the dev surface only proves a dependency is used. It infers that surface
  from path shape — tests, configs, scripts — which covers the common cases and
  cannot cover a repo's own build conventions.

  Measured on this monorepo: every package's `src/manifest.ts` imports
  `@pyreon/manifest` at runtime to feed gen-docs, and `scripts/publish.ts` calls
  `stripSrcFromFiles`, so `src/` never reaches a tarball. Loom was right by its
  own rules and wrong about the world — **55 of the repo's 60 non-example gating
  warnings were that one convention**, which nothing in any manifest states.

  ```jsonc
  // package.json
  { "loom": { "devPaths": ["src/manifest.ts", "**/*.gen.ts"] } }
  ```

  Declaring it takes this repo from **73 gating warnings to 18**, with all 166
  `unused-dep` findings byte-identically intact. That last number is the point:
  `devPaths` extends the dev-surface classifier rather than dropping files from
  the scan, so a declared path still counts as USED — it just stops counting as
  shipped. Dropping the file instead would have manufactured a fresh
  `unused-dep` for every dependency only a manifest touches.

  Segment-wise globs, the same vocabulary as workspace globs: `*` within one
  segment, `**` any depth including zero. A malformed value is a loud error, not
  a silently-ignored config — the same rule `loom.ignore` follows.

  Bisect-verified: revert the surface routing → 3 specs fail; break
  `**`-matches-zero-segments → 2 fail; restored → 13/13, suite 101/101.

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

- `@pyreon/loom` is now published: the monorepo dependency observatory. (19ee507)
  `loom scan` turns a workspace's dependency fabric into data — the internal
  graph (depths, runtime cycles, blast radius), the external version-usage map,
  and seven detectors with honest severities — with a red exit that gates CI.
  `loom dev` serves the five-view observatory UI. `pyreon loom` joins the CLI
  front door.

### Patch Changes

- Visual polish for both workbenches. (20db838)

  atlas: the dev shell now loads its webfonts (Space Grotesk / Public Sans / JetBrains Mono — previously nothing loaded a font and the whole UI fell back to the browser serif) and the theme ships real `font.sans`/`font.display` stacks applied on the Shell. Fixed the needsFix-tag layout gap where a button's children stacked vertically ignoring the theme's row/gap (the flex-fix inner span is now `display: contents`), the status bar's column-stacked texts, and the addon tab strip clipping half its tabs (wraps instead of hidden overflow).

  loom: the layered graph now scales to a full workspace — ambient edges drop to a whisper (0.1 opacity), the selected fan no longer flares over its neighborhood, node labels get a background halo (`paint-order: stroke`) so 700 edges never strike through text, long package names truncate with a native tooltip, and version sublabels render only on the selected/focused neighborhood.

- Element's typed `gap` prop now works on SIMPLE elements and the button/fieldset/legend flex-fix layer — it renders modern CSS `gap` on the flex container (previously it was wired only into the before/after slot margins, a typed-but-partial contract that pushed consumers into theme-level flex overrides). The compound path keeps its slot-margin machinery and never receives wrapper gap, so the two mechanisms cannot double up. (cd442ea)

  On the strength of that, both workbench UIs (atlas + loom) are now fully props-first: layout is expressed exclusively through Element's own props (`contentDirection`/`contentAlignX`/`contentAlignY`/`gap`/`block`) with `.theme()` reserved for visual CSS — no flex overrides anywhere, matching the documented ui-components architecture. The only theme-level layout left is the documented special-case trio: `flexWrap` (no Element prop), CSS grid components, and `display: block` for text truncation. The Element manifest's api notes + mistakes now teach the full contract (simple-path `content*` props, axis-fixed alignment, `block` for app roots, the gap history).

- `@pyreon/atlas` now declares the two optional runtime peers it already imports: `@pyreon/vite-plugin` and `happy-dom`. (ea58e22)

  Both were devDependencies only, and both are loaded with a dynamic `import()` behind a graceful fallback — which is exactly what an optional peer is. `vite` and `playwright-core` were already declared that way; `@pyreon/vite-plugin` is imported in the _same_ `try` block as `vite`, so a consumer who installed vite because the peer list asked them to still silently fell back to the runtime loader instead of the real compiler chain. `happy-dom`'s own failure message literally reads "install `happy-dom`", for a package nothing ever told the consumer to install. The declaration now matches the behaviour, so package managers surface it at install time.

  The `loom scan` gate over this repo runs `--strict`, so a NEW dependency-fabric warning is red rather than scrollback. The repo's 18 warnings are at zero: the real ones fixed, and three verified false positives suppressed in the root `loom` config, each with a written `reason` (loom requires one). A backlog that reaches zero and is not gated refills — the same argument behind the lint ratchet.

- `loom scan --json` now writes the report and nothing else to stdout, so `loom scan . --json > report.json` produces a valid JSON file. (d04b532)

  It did not before. The write notice (`  → /path/loom-report.json`) went to stdout _after_ the document, so the documented machine surface produced a file no JSON parser could read — in the DEFAULT configuration, since `--json` still writes the report unless `--no-write` is passed. The notice now goes to stderr under `--json`, which changes nothing for a human at a terminal (both streams land there) and makes a redirect correct. Human mode is untouched: there, the narration IS the requested output.

  Every pre-existing `--json` test passed `--no-write`, so the default combination was never exercised — and the assertion that did check stdout parsed `out.split('  →')[0]`, stripping the notice before parsing. That split made the spec pass while stdout was polluted, so it could never have caught this. It now parses stdout whole.

- Records the measured performance frontier of the import scan in the code, and adds `bun run bench:loom` so the numbers are reproducible instead of living in someone's scratch directory. No runtime change. (acf3fde)

  Three optimizations that look obviously right on paper were prototyped and measured, and all three lose: reading files concurrently is worth 1.09x in the real scan (not the 1.25x an isolated read benchmark projects, because the per-file CPU work already hides most of the syscall latency) and would cost making `buildReport` async; fusing the specifier match into the lexer so the stripped string is never materialized measures 0.81x — an outright loss, because `isTypeOnlyStatement` wants random access into that string and tracking statement heads incrementally costs more than the string building it avoids; and the various per-file skips are worth 1-2ms each.

- `loom scan` is ~2.1x faster — 0.60s → 0.29s on this 143-package monorepo, measured end-to-end through the shipped bin under node, with byte-identical output (234 findings, identical stats). (f2af5c3)

  Phase timing put 98% of the run in one place: the source-import scan. Two changes there account for it.

  `stripWithMask`, the per-file lexical pass, called a `push()` closure once per CHARACTER — one closure call, one rope concat, and one `boolean[]` push each, with V8 storing that array as oddball pointers at 8 bytes per character. It now scans forward to the next character that can change lexer mode and moves whole runs with one slice plus one `Uint8Array.fill`. Same state machine, same transitions, same output: proven byte-for-byte against the original implementation over every source file in this repo, which is a far harsher corpus than any fixture (JSX, regex-heavy code, template literals carrying whole `import … from '…'` lines as prose).

  File discovery now asks the OS what each entry is (`withFileTypes`) instead of inferring from the name. The inference it replaced — "no dot in the name means directory" — was wrong in both directions, and one direction was a silent correctness bug: a directory with a dot in its name (`src/v1.2/`) was never descended into, so its source went unscanned and any dependency only it imported was reported as `unused-dep`.

- `loom scan` reported correct TypeScript as broken. Two false-positive classes, (7265f93)
  both found by running it against a real foreign 87-package monorepo rather
  than against this repo — loom's entire job is reading workspaces it has never
  seen, so its own conventions are the least interesting ones to test against.

  **Type-only imports were counted as runtime dependencies.** `import type { X }
  from 'dev-dep'` is the _correct_ pattern — the import erases at build, so a
  consumer never needs the package installed — yet it drove
  `prod-import-of-dev-dep` on 9 of 12 findings, every one of them correct code.
  The scan now tracks a third surface: statement-level `import type` /
  `export type` (multi-line included) plus everything inside a `.d.ts`. A
  type-only import of a devDependency is silent; one of an _undeclared_ package
  surfaces as the new info-level `phantom-type-dep`, which says what is actually
  true — erased at runtime, so consumers are unaffected, but typecheck resolves
  it through hoisting luck.

  **tsconfig path aliases scanned as packages.** `~` was admitted by the package
  -name grammar although npm names cannot contain it, so every
  `import '~/components/X'` became a phantom dep — at _warning_ severity, which
  means `--strict` failed CI on a non-issue. `~` is out of the grammar, and
  `compilerOptions.paths` prefixes are now read from the package's tsconfig and
  the workspace root's (JSONC, one relative `extends` hop) so `@app/*` and
  `baseUrl`-relative specifiers are recognised as internal too.

  Measured on that repo: gating warnings 4 → 2 (the two survivors are real
  version drift), `prod-import-of-dev-dep` 12 → 1 (the survivor is a genuine
  runtime import), and all 75 `unused-dep` findings byte-identically intact —
  that last number is the one that mattered, because splitting type imports out
  of the runtime bucket without teaching `unused-dep` about the new surface
  would have accused every type-only dependency of being dead.

  Bisect-verified five ways: restoring `~` to the grammar, dropping the alias
  lookup, sending type imports back to the runtime buckets, removing the
  `unused-dep` guard, and re-introducing this fix's own first-cut regex — the
  newline-excluding one that silently missed prettier-wrapped multi-line type
  imports, the dominant real-world shape.

- Chrome + views polish: the brand block, sidebar group heads, health/cycles pills, detail-rail metric rows, and impact ranking rows all rendered their children COLUMN-stacked — three stacking sources fixed (the needsFix flex-fix span on buttons is now `display: contents`; `Row`'s layout moved from the attrs `css` string into the theme so a per-instance `css` prop no longer discards it; components whose `css` attr omitted `flex-direction: row` now declare it, since the Element wrapper's explicit column otherwise survives). The impact view's reach bars now actually render as a ranked bar chart, metric rows are label-left/value-right, and the matrix's rotated column labels are clipped + truncated instead of overflowing through the view header. (06e29ec)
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

- Fulltext ⌘K search in both workbenches, with match-reason chips. (e2aec5b)

  atlas: the search index now covers keywords, not just names — control keys, enum OPTIONS (the state/variant axes: searching `soft` surfaces every component with a `variant: soft`), scenario names, group paths, and descriptions. Multi-token queries AND across fields; keyword hits carry the matched field as a chip (`variant · soft`, `scenario · Long content`) so a row explains why it surfaced.

  loom: the ⌘K dialog arrives (same docs-site shape as atlas — the header keeps the trigger; the query still drives the sidebar filter), fulltext over the fabric: package ids, versions, kind, license, FINDINGS (searching `unused-dep` lists every flagged package with a `finding · unused-dep` chip), and the dependency edges in both directions (`depends on · X` / `needed by · X`).

- Styling discipline pass over both workbench UIs: no inline styles and no attrs `css` strings — every layout now lives in rocketstyle `.theme()` structured keys (the raw-string idiom was the root of the whole column-stacking bug family), loom's matrix view renders through real styled components instead of ~15 inline-styled divs, and all spacing/radii snap to a 4/8px grid (radius scale: chip 4 · control 8 · card 12 · pill 20). Even the graph's SVG styling is class-based now (static font/cursor/animation rules live in injected global classes — SVG can't be a rocketstyle component); the only remaining inline values are theme-token paints as SVG attributes and truly data-driven geometry (per-node opacity, the measured min-width), documented at their sites. Device viewport presets (375/768) are deliberately exempt from the grid — they are real device widths. (cd442ea)
- atlas: the workbench owns its page now (global reset — the browser's default body margin framed the shell with a white gap); brand themes + appearance moved out of the top bar into a profile menu on the avatar (click-away + Escape to close); search became a docs-site-style ⌘K dialog (dim blurred backdrop, keyboard-driven results with ↑↓/Enter, the top bar keeps only the trigger); and the side panels are drag-resizable (pointer-captured handles, clamped 200–420 / 280–560) and collapsible (bar toggles + double-click on a handle), widths as live drag geometry. (7a47093)

  loom: the view-bar title block breathes (real gap between title and eyebrow, roomier padding) and detector findings render severity-TRUE — an INFO finding no longer borrows the danger card's red (info → neutral surface, warning → warn tint, error → danger tint).

- Updated dependencies:
  - @pyreon/config@0.51.0
  - @pyreon/vite-plugin@0.51.0
  - @pyreon/ui-core@0.51.0
  - @pyreon/rocketstyle@0.51.0
  - @pyreon/runtime-dom@0.51.0
  - @pyreon/reactivity@0.51.0
  - @pyreon/hooks@0.51.0
  - @pyreon/elements@0.51.0
  - @pyreon/core@0.51.0
  - @pyreon/styler@0.51.0
  - @pyreon/unistyle@0.51.0

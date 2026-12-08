---
title: "One codebase for web, iOS and Android: what you save and what you still pay for"
description: "A cost model for one shared codebase across web, iOS and Android that you fill with your own numbers: what shared code removes and what stays per platform."
date: 2026-12-11
slug: one-codebase-web-ios-android-cost-model
tags: [cto, engineering-management, mobile, cross-platform]
cover: /blog/covers/one-codebase-web-ios-android-cost-model.png
---

Every pitch for "one codebase, three platforms" ends in a percentage. This post has none. It gives you a model with the terms named, so you can put in your own team, your own feature list and your own release rhythm, and see whether the number comes out positive for you.

We use Pyreon as the worked example, because its native side publishes a gated capability matrix that says, area by area, what is proven on a device and what is not. Any cross-platform framework you evaluate should be able to answer the same questions.

## What three codebases cost you today

Write these down for one typical quarter. They are the lines that a shared codebase can shrink, and the ones it cannot.

| Cost line | What to count |
| --- | --- |
| Feature build | engineer-weeks per feature, per platform |
| Bug fixes | defects fixed more than once because three implementations diverged |
| Release coordination | meetings, flags and QA cycles spent making a feature land on three platforms at once |
| Hiring | open roles that need one specific stack (Swift, Kotlin, web) |
| Drift | design and behaviour differences users report between platforms |

## The model

Use five numbers per feature:

- **F**: engineer-weeks to build the feature on one platform.
- **P**: platforms you ship (usually 3).
- **s**: the share of that feature the shared code covers natively, from 0 to 1. You estimate it per feature from the framework's capability data, not from its marketing.
- **g**: extra weeks of glue the shared approach needs for this feature: a bridge to a native SDK, a per-platform layout branch, a hosted web view.
- **Q**: features per quarter.

Today a feature costs roughly **P × F**. With shared code it costs about **F + (P − 1) × (1 − s) × F + g**. So the saving per feature is:

**(P − 1) × s × F − g**

Multiply by **Q** for a quarter. Then subtract the costs that do not scale with features:

- **L**, the learning ramp: weeks until the team writes the new stack at its old speed.
- **R**, the release pipeline you still own per platform (below).
- **K**, a risk reserve for a young technology: the weeks you set aside for a gap you did not foresee.

If **Q × ((P − 1) × s × F − g) − L − R − K** is clearly positive over the horizon you care about, the case holds for you. If it depends on **s** being close to 1 for every feature, it does not.

The whole model turns on **s**. That is where most estimates go wrong, so the next two sections are about how to read it.

## What shared code covers: the worked example

Pyreon compiles one TypeScript component to a web app, SwiftUI and Jetpack Compose. Its [multiplatform page](https://pyreon.dev/docs/multiplatform) sorts every native capability into areas and gives each a tier derived from device tests in CI, and a gate fails the build when a tier disagrees with its evidence.

On 8 December 2026 it reads:

- **Overall: Experimental.** The reason given is specific: the shipping path is not finished, and no app has been through either app store yet.
- **Beta (asserted on a device on both platforms, remaining gaps named):** core UI and layout, lists, navigation and routing, state, forms and validation, networking, storage, platform APIs, gestures, adaptive and tablet layout, styling.
- **Experimental:** auth, animations, media, accessibility, i18n, offline sync, maps, payments, background work and push, release and distribution, crash reporting, charts.

So for a forms-lists-navigation screen, **s** can be high. For a feature built on push notifications, payments or an animation-led design, **s** is lower and **g** is real, and you should price it that way.

The same page is explicit about how sharing is layered. Signals and pure logic hooks are shared unchanged. Services such as storage, routing and fetching have one API with a native implementation per platform. UI is written with a fixed vocabulary of primitives that become real SwiftUI and Compose views. Some packages are web-only by design, such as the code editor, document export and DOM virtual scrolling; others, such as drag and drop and tables, cross in part. The [per-package tier table](https://pyreon.dev/docs/multiplatform-libraries) lists each one. Some of those can be hosted inside a native web view, which is glue (**g**), not shared UI.

To estimate **s** for your app, list your ten most important capabilities, find each one's row, and use its tier. A Beta row is a reasonable bet. An Experimental row is a line item in **K**.

## What you still pay for on every platform

Some costs do not shrink however much code is shared. Put them in **R**, and do not let anyone net them out.

- **Accounts, signing and store submission.** Each store has its own account, certificates, review and release track. Pyreon gives you the compiler and the scaffolds; it has no hosted build, submit or update service, so the pipeline is yours.
- **No over-the-air code updates.** Native logic is compiled. Fixing a bug in it means a store release. If your release practice depends on pushing logic between store reviews, that is a reason to choose something else, and the [comparison page](https://pyreon.dev/docs/compare-app-frameworks) says so.
- **Third-party native SDKs.** Analytics, payment and maps vendors publish SDKs for Swift and Kotlin. Where no first-party binding exists, you write a bridge with `useNativeModule` to a Swift or Kotlin class you own.
- **Device testing.** Simulators, emulators and real phones, per platform, per release.
- **Debugging in the platform's own terms.** A crash stack resolves to the generated Swift or Kotlin, not to your `.tsx` line. Someone on the team has to read it.

## Hiring: what changes and what does not

A shared TypeScript codebase widens the pool for most of the work: people who write TypeScript and JSX can build features for all three platforms. It does not remove the need for platform knowledge. Budget for at least one person who is comfortable in Xcode and Gradle, can read generated Swift and Kotlin, and owns signing and store releases. With one shared codebase that role is narrower than a full native team, and it is still a role.

## Release coordination

The structural gain is that one commit carries the feature to all three platforms, so "web shipped it, Android is two sprints behind" stops being a planning category. The stores still review on their own schedule, and the web deploys on yours. Coordination shrinks to the release step; it does not disappear.

## A decision checklist for Monday

1. Fill the five cost lines for last quarter with real figures.
2. List your ten core capabilities and map each to a tier in the framework's own data. For Pyreon, that is the [maturity table](https://pyreon.dev/docs/multiplatform#maturity-by-area).
3. Estimate **s** and **g** per feature from those tiers, not from a demo.
4. Price **R** in full: accounts, signing, pipeline, device testing, platform debugging.
5. Set **K** from the Experimental rows you depend on.
6. Check the disqualifiers first: over-the-air updates as a core practice, an animation-led design that must look identical everywhere, or a heavy dependence on third-party native SDKs with no time to write bridges.
7. Run the formula. If it is only positive when every **s** is 1, keep your current setup.

A young framework is a fair bet when the areas you need are proven and the ones you do not are clearly labelled. Pyreon's native targets are experimental, and the matrix shows exactly where. Pyreon as a whole is pre-1.0, so a minor release can break an API, and it has a single maintainer: price both into **K**. If your app is mostly forms, lists, navigation and data, and the web matters as much as the stores, run the model on it: `npm create @pyreon/multiplatform@latest` gives you a web, iOS and Android project from one source to measure against.

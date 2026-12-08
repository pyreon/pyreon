---
title: "Our Keychain upgrade, proven against a real iOS Keychain"
description: "Pyreon 0.56 keeps iOS secrets on the device and upgrades every item an older version wrote. Tests over a model of the Keychain could not prove that upgrade works. A unit-test bundle hosted inside the signed app can: it seeds items exactly as 0.55 wrote them, reads and writes them through the runtime, and checks the class the real Keychain reports. Five tests, a bisect that breaks the migration on purpose, and a place in the required iOS simulator job."
date: 2026-12-27
slug: proving-a-keychain-upgrade-on-a-real-simulator
tags: [ios, swift, security, testing]
cover: /blog/covers/proving-a-keychain-upgrade-on-a-real-simulator.png
---

A user restores their iPhone backup onto a new phone. Which of your app's secrets come along?

Before Pyreon 0.56, the session and refresh tokens that `useSecureStorage` kept in the Keychain did: they were stored with `kSecAttrAccessibleAfterFirstUnlock`, a class that an encrypted backup or a device-to-device transfer carries to the new phone. In 0.56 ([#4987](https://github.com/pyreon/pyreon/pull/4987)) the default is `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`: still readable in the background once the user has entered their passcode after a restart, never restored onto another device, never synced to iCloud Keychain.

Changing the default for new items is one line. The hard part is the items already out there, on phones running an app built with 0.55. This post is about how we proved that upgrade against a real Keychain, not a model of one.

## What the upgrade does

The item's identity did not change: a generic password under the service `com.pyreon.securestorage`, the account is your key, in the data-protection keychain. What changed is its class, and how a write happens:

| | 0.55 | 0.56 |
| --- | --- | --- |
| Class | `kSecAttrAccessibleAfterFirstUnlock` (`ck`) | `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly` (`cku`) by default |
| Write | delete, then `SecItemAdd` | `SecItemUpdate` of the data and the class, falling back to an add when the item is not there |
| Old items | n/a | a read re-protects an item whose class differs (`SecItemUpdate` of `kSecAttrAccessible`); a write sets the class in the same update |

Queries never name the class, so a 0.55 item is still found. Nothing is deleted to change a class, so a refused upgrade leaves the secret readable and is retried on the next access. And an app that needs the old behaviour says so: `useSecureStorage({ accessibility: 'afterFirstUnlock' })`.

## Why a model was not enough

The upgrade logic already had host-side tests, which run it over a model of the Keychain. A model answers the questions you wrote into it. The questions that matter here are the ones only Apple's `securityd` can answer:

- Is an item found by a query that does not name its class?
- Does `SecItemUpdate` accept a change of `kSecAttrAccessible`?
- Does the item then report the new class?

So the test had to run against a real Keychain. That is harder than it sounds.

## Whose Keychain is it?

A Keychain belongs to an app, and you can only reach the one your process is signed for. That rules out the obvious places:

- **A command-line test binary** has no application identifier. The Keychain refuses its calls with `errSecMissingEntitlement`.
- **A UI test** runs in its own process. It can tap the app's buttons, but it cannot put an item into the app's Keychain, so it cannot create the "written by 0.55" starting state.
- **A unit-test bundle hosted in the app** (`TEST_HOST` set to the app) runs inside the signed app process. Its Keychain is the very one `useSecureStorage()` uses in the shipping app.

[PR #5040](https://github.com/pyreon/pyreon/pull/5040), merged on 7 December, adds that third kind: a hosted bundle, `PyreonRouterDemoKeychainTests`, in the router demo app that our iOS device job already builds. Nothing is added to the runtime that ships. The test goes through the same public facade the compiler emits for `useSecureStorage()`, and uses raw `SecItem*` calls only to seed and to inspect.

## The five cases

Each test uses its own account, removes it before and after, and seeds the item with the exact `SecItemAdd` that 0.55 made. Then it reads or writes through the 0.56 runtime and checks what the Keychain holds with a raw `SecItemCopyMatching` that asks for every match (`kSecMatchLimitAll`), so a duplicate item could not hide.

1. **A 0.55 item is read and re-protected.** The read returns the value, and the Keychain holds one item, same value, class `cku`.
2. **A write over a 0.55 item updates it in place.** One item, the new value, class `cku`.
3. **An item already in the new class is left alone.** Reading it does not rewrite it: its modification date is unchanged.
4. **A missing key reads as nothing and creates nothing.** The first write then stores the item as `cku`.
5. **The opt-out keeps the old class.** With `accessibility: .afterFirstUnlock`, a `ck` item stays `ck`.

The seeding step asserts its own result too: if the seeded item did not come back with the seeded class, the test fails before it tests anything.

## Breaking it on purpose

A test that passes proves little until you have seen it fail for the right reason. On a local iOS 26.5 simulator, we disabled the read's re-protect and dropped `kSecAttrAccessible` from the write in the Swift runtime, then ran the suite:

- The read test failed: `"ck"` is not equal to `"cku"`, "the read did not re-protect the 0.55 item".
- The write test failed the same way: "the write did not re-protect the 0.55 item".
- The missing-key test failed with `["ak"]` instead of `["cku"]`: without a class in the write, the new item got the system default.
- The two tests that do not depend on the migration (the untouched current item, the opt-out) passed, as they should for that break.

With the runtime restored, all five passed again. Against the real Keychain, the upgrade does what #4987 says it does. The tests found no bug: this was proof, not a rescue.

## Where it runs

The bundle sits in the router demo app's scheme, and that app's step in our iOS device workflow runs the scheme in full, so the workflow itself did not change. That step is part of `iOS — xcodebuild (Simulator SDK)`, a required check. It runs on pull requests whose changes reach what the demo app builds, the native runtime sources included, and every night on `main`, which builds every app. On the PR's own CI run the log reads:

```
Executed 5 tests, with 0 failures (0 unexpected)
```

From then on, a change to the Keychain backend that breaks the upgrade turns a required check red on a real simulator before it can merge.

## What this does not cover

We would rather list the edges than let a green check imply more than it proves:

- **Android needs no migration test, because nothing migrated.** Android secrets were and are AES-256-GCM ciphertext under an AndroidKeyStore key, which is never backed up; 0.56 did not change that format. The Android change in #4987 was the backup-exclusion rules for new apps, which are tested on the host.
- **Only the default service and the `afterFirstUnlock` to `afterFirstUnlockThisDeviceOnly` path run on device.** The `whenUnlocked` and `whenPasscodeSet` classes, the branch where the Keychain refuses the update (it needs a locked device or one without a passcode), the duplicate-item race, and the `@pyreon/auth` session store are not covered on device. The session store runs the same Keychain backend, but it has no separate device test.

## Try it

Native targets in Pyreon are experimental, and this is the kind of proof that moves them forward: one `.tsx` app, and a Keychain upgrade checked on a real simulator by a required check. Start one with `npm create @pyreon/multiplatform@latest`, read how [`useSecureStorage`](https://pyreon.dev/docs/hooks) keeps secrets, and if a native behaviour of yours deserves the same treatment, [open an issue](https://github.com/pyreon/pyreon/issues).

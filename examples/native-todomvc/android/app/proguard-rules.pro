# App-specific R8/ProGuard keep rules for the release lane.
#
# Deliberately EMPTY of framework rules: the only reflection-sensitive
# dependency is kotlinx-serialization (the @Serializable Todo the emit
# produces), which ships its OWN auto-applied R8 rules
# (META-INF/com.android.tools/r8/kotlinx-serialization-r8.pro) — the
# release-mode instrumented run (`gradle -PpyreonReleaseTests
# connectedCheck`) is what verifies those rules actually hold against
# the compiled runtime srcDirs, so DO NOT add blanket -keep rules here
# to make a red run green: a keep rule that papers over a minification
# failure hides the exact class this lane exists to catch.
#
# Add keep rules only for YOUR app's own reflection / serialization.

# WorkManager (the useBackgroundTasks runtime, initialised at app start by
# androidx.startup) opens its Room database by REFLECTION on the generated
# WorkDatabase_Impl's no-argument constructor. R8 full mode keeps the class
# but not that constructor, and the release app then dies at launch with
# NoSuchMethodException: androidx.work.impl.WorkDatabase_Impl.<init> []
# (found by the release lane on the emulator). Keep exactly that.
-keep class * extends androidx.room.RoomDatabase { <init>(); }

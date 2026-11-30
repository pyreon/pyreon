# R8 rules for useBackgroundTasks' WorkManager edge. `pyreon-native wire` copies
# them into the app's pyreon-native-rules.pro only when the app's source uses
# useBackgroundTasks, and the app's release build applies that file.
#
# WorkManager (initialised at app start by androidx.startup once the dependency
# is on the classpath) opens its Room database by REFLECTION on the generated
# WorkDatabase_Impl's no-argument constructor. R8 full mode keeps the class but
# not that constructor, and the release app dies at launch with
# NoSuchMethodException: androidx.work.impl.WorkDatabase_Impl.<init> []
# (found by the native-todomvc release lane on an emulator).
-keep class * extends androidx.room.RoomDatabase { <init>(); }

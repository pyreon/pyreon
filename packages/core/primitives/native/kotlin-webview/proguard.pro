# R8 rules for <WebView>'s document-start bridge. `pyreon-native wire` copies
# them into the app's pyreon-native-rules.pro only when the app's source uses
# WebView, and the app's release build applies that file.
#
# The always-compiled host finds PyreonWebViewDocumentStartWebkit by NAME
# (Class.forName in PyreonWebViewDocumentStart.kt), so nothing references it
# for R8 to see: without this rule a minified release drops it and silently
# falls back to defining the bridge after the page started.
-keep class com.pyreon.runtime.PyreonWebViewDocumentStartWebkit { <init>(); }

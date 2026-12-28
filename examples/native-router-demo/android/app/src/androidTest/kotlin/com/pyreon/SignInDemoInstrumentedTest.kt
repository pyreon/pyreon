// Device proof for an app that starts signed out (SignInApp.tsx) on Android.
//
// What it asserts on a real emulator:
//   - the global guard refuses the launch link and the start page, and the
//     sign-in page opens instead;
//   - system Back on the sign-in page is not taken by the router: nothing is
//     behind it;
//   - signing in opens the start page, and a link to the running app opens in
//     the router that is on screen;
//   - signing out leaves no signed-in page one step back.

package com.pyreon

import android.net.Uri
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.pyreon.router.PyreonDeepLink
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class SignInDemoInstrumentedTest {
    @get:Rule
    val composeRule = createAndroidComposeRule<SignInDemoActivity>()

    private fun waitForTag(tag: String) {
        composeRule.waitUntil(timeoutMillis = 15_000) {
            composeRule.onAllNodes(hasTestTag(tag)).fetchSemanticsNodes().isNotEmpty()
        }
    }

    /** Whether the router would take the system Back (else it leaves the app). */
    private fun routerTakesBack(): Boolean {
        var takes = false
        composeRule.runOnUiThread { takes = composeRule.activity.onBackPressedDispatcher.hasEnabledCallbacks() }
        return takes
    }

    @Test
    fun signInStartThenALinkToTheRunningApp() {
        waitForTag("signin-page")
        composeRule.onNodeWithTag("signin-notes").assertDoesNotExist()
        composeRule.onNodeWithTag("signin-account").assertDoesNotExist()
        assertFalse("nothing is behind the sign-in page", routerTakesBack())

        composeRule.onNodeWithTag("signin-button").performClick()
        waitForTag("signin-account")
        composeRule.onNodeWithTag("signin-account-title").assertIsDisplayed()

        composeRule.runOnUiThread { PyreonDeepLink.receive(Uri.parse("pyreondemo://signin/notes")) }
        waitForTag("signin-notes")
        assertTrue("the start page is behind the link", routerTakesBack())
        composeRule.runOnUiThread { composeRule.activity.onBackPressedDispatcher.onBackPressed() }
        waitForTag("signin-account")

        composeRule.onNodeWithTag("signout-button").performClick()
        waitForTag("signin-page")
        assertFalse("no signed-in page is one step back", routerTakesBack())
    }
}

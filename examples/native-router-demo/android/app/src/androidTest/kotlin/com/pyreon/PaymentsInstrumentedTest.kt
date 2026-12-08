// PaymentsInstrumentedTest — the Android half of PAY-1, which is a NAMED
// limitation: Google Play Billing only answers an app with a Play Console
// record, in-app products and a license tester, so `connectStore` on Android
// reports that in `pay.error` (and the compiler warns when it lowers the call).
// This asserts the limitation is stated, not faked: the error names Play
// Billing, no product is invented, nothing is owned, and a purchase stays a
// no-op. The iOS proof (StoreKit 2 against a local .storekit configuration) is
// ios/StoreKitTests/StoreKitPaymentsTests.swift; the page is src/PaymentsPage.tsx.

package com.pyreon

import android.net.Uri
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.pyreon.router.PyreonDeepLink
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class PaymentsInstrumentedTest {
    @get:Rule
    val composeRule = createAndroidComposeRule<MainActivity>()

    @Before
    fun openPaymentsPage() {
        composeRule.waitUntil(timeoutMillis = 30_000) {
            composeRule.onAllNodesWithTag("home-page").fetchSemanticsNodes().isNotEmpty()
        }
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            PyreonDeepLink.receive(Uri.parse("pyreondemo://payments"))
        }
        composeRule.waitUntil(timeoutMillis = 15_000) {
            composeRule.onAllNodesWithTag("payments-page").fetchSemanticsNodes().isNotEmpty()
        }
    }

    private fun text(tag: String): String =
        composeRule.onNodeWithTag(tag).fetchSemanticsNode()
            .config[SemanticsProperties.Text].joinToString("") { it.text }

    @Test
    fun connectStoreNamesTheMissingPlayBillingEdge() {
        assertEquals("Error: none", text("pay-error"))
        composeRule.onNodeWithTag("pay-connect").performClick()
        try {
            composeRule.waitUntil(timeoutMillis = 10_000) { text("pay-error") != "Error: none" }
        } catch (e: Throwable) {
            throw AssertionError("connectStore set no error on Android — page: ${text("pay-count")} | ${text("pay-error")}", e)
        }
        assertTrue("the error does not name Google Play Billing: ${text("pay-error")}", text("pay-error").contains("Google Play Billing"))
        assertEquals("connectStore invented products on Android", "Products: 0", text("pay-count"))

        composeRule.onNodeWithTag("pay-buy").performClick()
        composeRule.waitForIdle()
        assertEquals("a purchase without a store must stay a no-op", "Purchasing: none", text("pay-purchasing"))
        assertEquals("Pro: not owned", text("pay-pro"))
    }
}

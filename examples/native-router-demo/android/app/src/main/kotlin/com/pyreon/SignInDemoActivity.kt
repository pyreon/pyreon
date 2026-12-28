// Host for the signed-out start (SignInApp.tsx): `setContent { SignInApp() }`
// mounts the compiler-emitted Composable. A separate activity, like
// TabsDemoActivity, so the device test launches straight into it. The launch
// link goes through the channel MainActivity uses for an intent's data, before
// any router exists.

package com.pyreon

import android.graphics.Color
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.ui.Modifier
import com.pyreon.generated.SignInApp
import com.pyreon.router.PyreonDeepLink

class SignInDemoActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // System bars, as the create-multiplatform scaffold's MainActivity does it:
        //  - enableEdgeToEdge(light bars): dark system-bar icons. The bars sit over
        //    the window background, which the light window theme keeps light in
        //    dark mode too; without this the icons are white on that light strip;
        //  - safeDrawingPadding(): this app targets SDK 35+, so Android 15+ draws it
        //    edge-to-edge and the top of the screen would sit UNDER the status bar.
        val bars = SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT)
        enableEdgeToEdge(statusBarStyle = bars, navigationBarStyle = bars)
        if (savedInstanceState == null) PyreonDeepLink.receive("/signin/notes")
        setContent {
            Box(Modifier.safeDrawingPadding()) {
                SignInApp()
            }
        }
    }
}

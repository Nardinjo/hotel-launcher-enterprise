package com.hle.launcher.branding

import com.hle.launcher.guest.GuestContent
import com.hle.launcher.network.DeviceConfig

/** How the home screen is drawn, resolved from the hotel's published theme. */
data class ThemeStyle(
    val backgroundColor: Int,
    val textColor: Int,
    /** Text colour at reduced opacity, for dates and details. */
    val secondaryTextColor: Int,
    /** Null keeps the hotel's own accent colour (servers before Phase 7). */
    val accentColor: Int?,
    /** Alpha (0–255) of the black layer over the wallpaper. */
    val overlayAlpha: Int,
    /** Android font family name, as accepted by Typeface.create. */
    val fontFamily: String,
    val lightWeight: Boolean,
    val centered: Boolean,
    /** Large photo cards for the guest menu instead of the small bronze ones. */
    val photoTiles: Boolean,
    /** The photo fills the screen and the guest menu is a list of names on the left. */
    val fullPhoto: Boolean,
    val use24Hour: Boolean,
    val showClock: Boolean,
    val showRoomNumber: Boolean,
    val showWifi: Boolean,
    val showCheckout: Boolean,
    /** Absolute URLs, in display order. */
    val wallpaperUrls: List<String>,
    /** Time per wallpaper; 0 shows only the first. */
    val slideshowMillis: Long,
) {
    companion object {
        // Same as the server's DEFAULT_THEME_SETTINGS, so a malformed colour looks like the built-in theme.
        private const val DEFAULT_BACKGROUND = 0xFF0F172A.toInt()
        private const val DEFAULT_TEXT = 0xFFFFFFFF.toInt()
        private const val MIN_SLIDE_MS = 5_000L

        /** The built-in look, used before a configuration is loaded. */
        val DEFAULT = from(null, "")

        fun from(branding: DeviceConfig.Branding?, serverUrl: String): ThemeStyle {
            val b = branding ?: DeviceConfig.Branding()
            val text = GuestContent.parseColor(b.textColor) ?: DEFAULT_TEXT
            val base = serverUrl.trimEnd('/')
            return ThemeStyle(
                backgroundColor = GuestContent.parseColor(b.backgroundColor) ?: DEFAULT_BACKGROUND,
                textColor = text,
                secondaryTextColor = (text and 0x00FFFFFF) or (0xB8 shl 24),
                accentColor = if (branding == null) null else GuestContent.parseColor(b.accentColor),
                overlayAlpha = (b.overlayPercent.coerceIn(0, 80) * 255) / 100,
                fontFamily = when (b.font) {
                    "serif" -> "serif"
                    "condensed" -> "sans-serif-condensed"
                    "light" -> "sans-serif-light"
                    else -> "sans-serif"
                },
                lightWeight = b.font == "light",
                centered = b.layout == "center",
                photoTiles = b.layout == "photo_tiles",
                fullPhoto = b.layout == "full_photo",
                use24Hour = b.clockFormat != "12h",
                showClock = b.showClock,
                showRoomNumber = b.showRoomNumber,
                showWifi = b.showWifi,
                showCheckout = b.showCheckout,
                wallpaperUrls = b.wallpaperUrls.map { if (it.startsWith("http")) it else base + it },
                slideshowMillis = if (b.slideshowSeconds <= 0) 0 else maxOf(MIN_SLIDE_MS, b.slideshowSeconds * 1000L),
            )
        }
    }
}

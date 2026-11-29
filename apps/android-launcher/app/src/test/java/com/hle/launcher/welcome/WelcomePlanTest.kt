package com.hle.launcher.welcome

import com.hle.launcher.network.DeviceConfig
import com.hle.launcher.signage.LocalClock
import com.hle.launcher.signage.MediaPlan
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WelcomePlanTest {
    private val welcome = DeviceConfig.Welcome(
        languages = listOf("en", "de"),
        labels = mapOf("en" to mapOf("checkOut" to "Check-out"), "de" to mapOf("checkOut" to "Abreise")),
    )

    private fun promo(id: String, days: List<Int> = listOf(5), start: String = "17:00", end: String = "19:00", startDate: String? = null, endDate: String? = null) =
        DeviceConfig.Welcome.Promotion(id = id, title = mapOf("en" to id), daysOfWeek = days, startTime = start, endTime = end, startDate = startDate, endDate = endDate)

    private fun at(date: String, day: Int, hhmm: String) = LocalClock(date, day, MediaPlan.minuteOfDay(hhmm))

    @Test
    fun showsAfterPowerOnOnly() {
        assertTrue(WelcomePlan.shouldShow(welcome, poweredOn = true, stayKey = null, lastShownStay = null))
        assertFalse(WelcomePlan.shouldShow(welcome, poweredOn = false, stayKey = null, lastShownStay = null))
        assertFalse(WelcomePlan.shouldShow(null, poweredOn = true, stayKey = null, lastShownStay = null))
    }

    @Test
    fun showsOncePerStayForNewGuests() {
        val once = welcome.copy(showOn = WelcomePlan.NEW_GUEST)
        assertTrue(WelcomePlan.shouldShow(once, true, "stay-1", null))
        assertFalse(WelcomePlan.shouldShow(once, true, "stay-1", "stay-1"))
        assertTrue(WelcomePlan.shouldShow(once, true, "stay-2", "stay-1"))
        assertFalse(WelcomePlan.shouldShow(once, true, null, "stay-1"))
    }

    @Test
    fun neverShowsWhenOnlyTheMenuIsWanted() {
        assertFalse(WelcomePlan.shouldShow(welcome.copy(showOn = WelcomePlan.NEVER), true, "stay-1", null))
        assertEquals(7 * 60 + 30, WelcomePlan.minuteOf("07:30"))
        assertEquals(0, WelcomePlan.minuteOf("soon"))
        assertEquals("Wake-up alarm", WelcomePlan.english("wakeUp"))
    }

    @Test
    fun identifiesStays() {
        assertEquals("s1", WelcomePlan.stayKey(DeviceConfig.Guest(name = "Anna", stayId = "s1")))
        assertEquals("Anna|2026-12-01", WelcomePlan.stayKey(DeviceConfig.Guest(name = "Anna", departureDate = "2026-12-01")))
        assertNull(WelcomePlan.stayKey(null))
    }

    @Test
    fun picksTheLanguage() {
        val offered = listOf("en", "de", "it")
        assertEquals("it", WelcomePlan.language(offered, picked = "it", guestLanguage = "de", locale = "en-US"))
        assertEquals("de", WelcomePlan.language(offered, picked = null, guestLanguage = "de", locale = "en-US"))
        assertEquals("de", WelcomePlan.language(offered, picked = "fr", guestLanguage = null, locale = "de-AT"))
        assertEquals("en", WelcomePlan.language(offered, picked = null, guestLanguage = "ja", locale = "fr-FR"))
        assertEquals("en", WelcomePlan.language(emptyList(), null, null, "fr"))
    }

    @Test
    fun translatesWithFallbacks() {
        assertEquals("Wellness", WelcomePlan.translate(mapOf("en" to "Spa", "de" to " Wellness "), "de", "en"))
        assertEquals("Spa", WelcomePlan.translate(mapOf("en" to "Spa"), "fr", "en"))
        assertEquals("Terme", WelcomePlan.translate(mapOf("it" to "Terme"), "fr", "en"))
        assertEquals("", WelcomePlan.translate(emptyMap(), "fr", "en"))
        assertEquals("Abreise", WelcomePlan.label(welcome, "de", "checkOut"))
        assertEquals("Check-out", WelcomePlan.label(welcome, "fr", "checkOut"))
        assertEquals("Call reception", WelcomePlan.label(welcome, "de", "callReception"))
    }

    @Test
    fun showsTodaysPromotionsUntilTheyEnd() {
        val happyHour = promo("happy")
        assertEquals(1, WelcomePlan.promotionsForDay(listOf(happyHour), at("2026-11-27", 5, "10:00")).size)
        assertEquals(1, WelcomePlan.promotionsForDay(listOf(happyHour), at("2026-11-27", 5, "18:59")).size)
        assertEquals(0, WelcomePlan.promotionsForDay(listOf(happyHour), at("2026-11-27", 5, "19:00")).size)
        assertEquals(0, WelcomePlan.promotionsForDay(listOf(happyHour), at("2026-11-28", 6, "10:00")).size)
        val dated = promo("advent", days = (0..6).toList(), start = "00:00", end = "00:00", startDate = "2026-12-01", endDate = "2026-12-24")
        assertEquals(0, WelcomePlan.promotionsForDay(listOf(dated), at("2026-11-30", 1, "10:00")).size)
        assertEquals(1, WelcomePlan.promotionsForDay(listOf(dated), at("2026-12-24", 4, "23:59")).size)
        assertEquals(0, WelcomePlan.promotionsForDay(listOf(dated), at("2026-12-25", 5, "00:00")).size)
        assertEquals(1, WelcomePlan.promotionsForDay(listOf(promo("late", start = "22:00", end = "02:00")), at("2026-11-27", 5, "23:00")).size)
    }

    @Test
    fun formatsReceptionAndHours() {
        val r = DeviceConfig.Welcome.Reception(phone = "+355 4 222 3333", extension = "9", callButton = true)
        assertEquals("Dial +355 4 222 3333 · ext. 9", WelcomePlan.receptionLine(r, "Dial", "ext."))
        assertEquals("ext. 9", WelcomePlan.receptionLine(r.copy(phone = ""), "Dial", "ext."))
        assertNull(WelcomePlan.receptionLine(r.copy(phone = "", extension = ""), "Dial", "ext."))
        assertEquals("17:00–19:00", WelcomePlan.hours("17:00", "19:00"))
        assertNull(WelcomePlan.hours("00:00", "00:00"))
    }

    @Test
    fun limitsTheIntro() {
        val intro = DeviceConfig.Welcome.Intro(mode = "music", url = "/media/library/a.mp3", volumePercent = 140, maxSeconds = 1)
        assertEquals(5_000L, WelcomePlan.introMillis(intro))
        assertEquals(1f, WelcomePlan.introVolume(intro), 0.0001f)
        assertEquals("https://tv.example/media/x.jpg", WelcomePlan.absolute("https://tv.example/", "/media/x.jpg"))
        assertNull(WelcomePlan.absolute("https://tv.example", null))
    }

    @Test
    fun readsTheServerWelcome() {
        val json = com.hle.launcher.network.ApiClientFactory(userAgent = "test").json
        val config = json.decodeFromString(
            DeviceConfig.serializer(),
            """
            {"device":{"id":"d","name":"TV"},"generatedAt":"2026-11-29T10:00:00Z","something":"new",
             "guest":{"name":"Anna","language":"de","departureDate":null,"stayId":"s1"},
             "welcome":{"showOn":"new_guest","photoUrl":"/media/library/p.jpg","showGuestName":true,"showRoomNumber":true,
               "wifi":{"ssid":"Guest","password":"pw","security":"WPA","showQr":true,"qrPayload":"WIFI:T:WPA;S:Guest;P:pw;;"},
               "showClock":true,"weather":{"unit":"celsius","locationName":"Tirana"},"checkOutTime":"11:00",
               "breakfast":{"startTime":"07:00","endTime":"10:30","note":{"en":"Terrace"}},
               "reception":{"phone":"+355","extension":"9","callButton":true},
               "tiles":[{"id":"dining","kind":"dining","title":{"en":"Restaurant & room service"},"body":{},"imageUrl":null,"items":[{"name":{"en":"Club sandwich"},"description":{},"price":"€12"}]}],
               "promotions":[{"id":"hh","title":{"en":"Happy hour"},"body":{},"imageUrl":null,"startDate":null,"endDate":null,"daysOfWeek":[5],"startTime":"17:00","endTime":"19:00"}],
               "intro":{"mode":"music","url":"/media/library/m.mp3","volumePercent":30,"maxSeconds":60},
               "languages":["en","de"],"languageSwitcher":true,"labels":{"en":{"wifi":"Wi-Fi"}},
               "dinner":{"startTime":"19:00","endTime":"22:00","note":{}},
               "alarm":{"soundUrl":null,"volumePercent":60,"snoozeMinutes":9,"ringMinutes":10},
               "streaming":{"apps":[{"packageName":"com.netflix.ninja","label":"Netflix"}],"showOtherApps":true,"hiddenPackages":[]}},
             "wakeUpAlarm":{"id":"a1","time":"06:45","date":"2026-11-30","repeatDaily":false,"updatedAt":"2026-11-29T20:00:00Z"}}
            """.trimIndent(),
        )
        val w = config.welcome!!
        assertEquals("s1", config.guest?.stayId)
        assertEquals("WIFI:T:WPA;S:Guest;P:pw;;", w.wifi?.qrPayload)
        assertEquals("€12", w.tiles.single().items.single().price)
        assertEquals("music", w.intro?.mode)
        assertEquals("Wi-Fi", WelcomePlan.label(w, "en", "wifi"))
        assertEquals("19:00", w.dinner?.startTime)
        assertNull(w.lunch)
        assertEquals(9, w.alarm?.snoozeMinutes)
        assertEquals("com.netflix.ninja", w.streaming?.apps?.single()?.packageName)
        assertEquals("06:45", config.wakeUpAlarm?.time)
    }
}

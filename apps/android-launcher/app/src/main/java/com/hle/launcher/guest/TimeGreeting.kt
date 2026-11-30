package com.hle.launcher.guest

/**
 * "Good morning", "Good afternoon" or "Good evening" by the hotel's clock, in the guest's language,
 * and the check-out reminder on the last days of a stay. Kept in code like GuestGreeting, because
 * it follows the guest's language rather than the TV's.
 */
object TimeGreeting {
    enum class Part { MORNING, AFTERNOON, EVENING }

    /** Morning from 04:00, afternoon from 12:00, evening from 18:00 until 04:00. */
    fun partOfDay(minuteOfDay: Int): Part = when (minuteOfDay.mod(24 * 60)) {
        in 4 * 60 until 12 * 60 -> Part.MORNING
        in 12 * 60 until 18 * 60 -> Part.AFTERNOON
        else -> Part.EVENING
    }

    private val words: Map<String, List<String>> = mapOf(
        // morning, afternoon, evening, check-out today, check-out tomorrow
        "en" to listOf("Good morning", "Good afternoon", "Good evening", "Check-out today, %s", "Check-out tomorrow, %s"),
        "ar" to listOf("صباح الخير", "مساء الخير", "مساء الخير", "المغادرة اليوم، %s", "المغادرة غداً، %s"),
        "it" to listOf("Buongiorno", "Buon pomeriggio", "Buonasera", "Check-out oggi, %s", "Check-out domani, %s"),
        "fr" to listOf("Bonjour", "Bon après-midi", "Bonsoir", "Départ aujourd'hui, %s", "Départ demain, %s"),
        "de" to listOf("Guten Morgen", "Guten Tag", "Guten Abend", "Abreise heute, %s", "Abreise morgen, %s"),
        "es" to listOf("Buenos días", "Buenas tardes", "Buenas noches", "Salida hoy, %s", "Salida mañana, %s"),
        "sq" to listOf("Mirëmëngjes", "Mirëdita", "Mirëmbrëma", "Largimi sot, %s", "Largimi nesër, %s"),
        "tr" to listOf("Günaydın", "İyi günler", "İyi akşamlar", "Çıkış bugün, %s", "Çıkış yarın, %s"),
        "ru" to listOf("Доброе утро", "Добрый день", "Добрый вечер", "Выезд сегодня, %s", "Выезд завтра, %s"),
        "zh" to listOf("早上好", "下午好", "晚上好", "今天退房，%s", "明天退房，%s"),
        "pt" to listOf("Bom dia", "Boa tarde", "Boa noite", "Check-out hoje, %s", "Check-out amanhã, %s"),
        "nl" to listOf("Goedemorgen", "Goedemiddag", "Goedenavond", "Vandaag uitchecken, %s", "Morgen uitchecken, %s"),
        "el" to listOf("Καλημέρα", "Καλό απόγευμα", "Καλησπέρα", "Αναχώρηση σήμερα, %s", "Αναχώρηση αύριο, %s"),
        "ja" to listOf("おはようございます", "こんにちは", "こんばんは", "本日チェックアウト %s", "明日チェックアウト %s"),
        "ko" to listOf("좋은 아침입니다", "좋은 오후입니다", "좋은 저녁입니다", "오늘 체크아웃 %s", "내일 체크아웃 %s"),
    )

    private fun of(language: String): List<String> = words[language.substringBefore('-')] ?: words.getValue("en")

    fun format(language: String, minuteOfDay: Int): String = of(language)[partOfDay(minuteOfDay).ordinal]

    /**
     * "Check-out today, 11:00" on the day the guest leaves and "… tomorrow …" the day before;
     * null on other days, or when the stay has no departure date. Dates are YYYY-MM-DD, hotel-local.
     */
    fun checkOut(language: String, today: String, departureDate: String?, checkOutTime: String?): String? {
        if (departureDate.isNullOrBlank() || checkOutTime.isNullOrBlank()) return null
        val day = dayNumber(today) ?: return null
        val leave = dayNumber(departureDate) ?: return null
        val template = when (leave - day) {
            0L -> of(language)[3]
            1L -> of(language)[4]
            else -> return null
        }
        return template.replace("%s", checkOutTime)
    }

    /**
     * Days since 1970 for a YYYY-MM-DD date, without time zones getting in the way (java.time
     * needs Android 8, and some hotel TVs run Android 7).
     */
    internal fun dayNumber(date: String): Long? {
        val parts = date.take(10).split('-')
        if (parts.size != 3) return null
        val y = parts[0].toLongOrNull() ?: return null
        val m = parts[1].toLongOrNull()?.takeIf { it in 1..12 } ?: return null
        val d = parts[2].toLongOrNull()?.takeIf { it in 1..31 } ?: return null
        // Days from the civil calendar (Howard Hinnant's algorithm).
        val yy = if (m <= 2) y - 1 else y
        val era = Math.floorDiv(yy, 400L)
        val yoe = yy - era * 400
        val doy = (153 * (if (m > 2) m - 3 else m + 9) + 2) / 5 + d - 1
        val doe = yoe * 365 + yoe / 4 - yoe / 100 + doy
        return era * 146097 + doe - 719468
    }
}

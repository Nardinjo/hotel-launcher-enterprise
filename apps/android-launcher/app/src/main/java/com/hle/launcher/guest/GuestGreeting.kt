package com.hle.launcher.guest

/**
 * The personal greeting in each guest language the platform offers. Kept in code rather than in
 * per-locale resources because it follows the guest's language, not the TV's system locale.
 */
object GuestGreeting {
    private val templates = mapOf(
        "en" to "Welcome, %s",
        "ar" to "أهلاً بك، %s",
        "it" to "Benvenuto, %s",
        "fr" to "Bienvenue, %s",
        "de" to "Willkommen, %s",
        "es" to "Bienvenido, %s",
        "sq" to "Mirë se erdhët, %s",
        "tr" to "Hoş geldiniz, %s",
        "ru" to "Добро пожаловать, %s",
        "zh" to "欢迎您，%s",
        "pt" to "Bem-vindo, %s",
        "nl" to "Welkom, %s",
        "el" to "Καλώς ήρθατε, %s",
        "ja" to "%s 様、ようこそ",
        "ko" to "%s 님, 환영합니다",
    )

    fun supports(language: String): Boolean = templates.containsKey(language.substringBefore('-'))

    /** Greeting in [language] ("de" or "de-AT"), falling back to English. */
    fun format(language: String, name: String): String =
        (templates[language.substringBefore('-')] ?: templates.getValue("en")).replace("%s", name)
}

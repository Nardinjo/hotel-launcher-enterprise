package com.hle.launcher.enrollment

/**
 * Enrollment codes are 10 Crockford base32 characters, shown as XXXXX-XXXXX. Normalisation matches
 * the server so installers can type them loosely: case, spaces and dashes are ignored, and the
 * look-alike letters O, I and L are read as 0 and 1.
 */
object EnrollmentCode {
    const val LENGTH = 10
    private val ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ".toSet()

    fun normalize(input: String): String = input.uppercase()
        .filterNot { it.isWhitespace() || it == '-' }
        .replace('O', '0')
        .replace('I', '1')
        .replace('L', '1')

    fun isValid(input: String): Boolean {
        val n = normalize(input)
        return n.length == LENGTH && n.all { it in ALPHABET }
    }

    /** Display form, XXXXX-XXXXX, for a valid code; the normalised input otherwise. */
    fun format(input: String): String {
        val n = normalize(input)
        return if (n.length == LENGTH) "${n.substring(0, 5)}-${n.substring(5)}" else n
    }
}

package com.hle.launcher.enrollment

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class EnrollmentCodeTest {
    @Test
    fun `normalises like the server`() {
        assertEquals("ABCDE01234", EnrollmentCode.normalize(" abcde-o1234 "))
        assertEquals("1111100000", EnrollmentCode.normalize("IiLlL ooOO0"))
    }

    @Test
    fun `accepts only ten crockford characters`() {
        assertTrue(EnrollmentCode.isValid("N0HXX-AHSG3"))
        assertTrue(EnrollmentCode.isValid("n0hxx ahsg3"))
        assertFalse(EnrollmentCode.isValid("N0HXX-AHSG"))
        assertFalse(EnrollmentCode.isValid("N0HXX-AHSGU")) // U is not in the alphabet
        assertFalse(EnrollmentCode.isValid(""))
    }

    @Test
    fun `formats for display and transport`() {
        assertEquals("N0HXX-AHSG3", EnrollmentCode.format("n0hxxahsg3"))
    }
}

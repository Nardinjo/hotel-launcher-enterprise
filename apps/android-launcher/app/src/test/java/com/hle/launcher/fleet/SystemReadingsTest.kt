package com.hle.launcher.fleet

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SystemReadingsTest {
    @Test
    fun `computes cpu usage between two proc stat samples`() {
        val a = SystemReadings.parseCpuLine("cpu  100 0 100 800 0 0 0 0 0 0")!!
        val b = SystemReadings.parseCpuLine("cpu  150 0 150 900 0 0 0 0 0 0")!!
        assertEquals(50.0, SystemReadings.cpuPercent(a, b)!!, 0.001)
        assertNull(SystemReadings.cpuPercent(b, b))
        assertNull(SystemReadings.parseCpuLine("cpu0 1 2 3 4"))
        assertNull(SystemReadings.parseCpuLine("garbage"))
    }

    @Test
    fun `prefers soc thermal zones and converts millidegrees`() {
        val zones = listOf("battery" to "30000", "cpu-thermal\n" to "61500\n", "gpu" to "70000")
        assertEquals(61.5, SystemReadings.pickTemperature(zones)!!, 0.001)
    }

    @Test
    fun `falls back to the hottest plausible zone`() {
        assertEquals(55.0, SystemReadings.pickTemperature(listOf("zone0" to "48", "zone1" to "55000", "bogus" to "-273000"))!!, 0.001)
        assertNull(SystemReadings.pickTemperature(listOf("zone0" to "n/a")))
    }
}

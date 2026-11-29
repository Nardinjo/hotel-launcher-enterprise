package com.hle.launcher.fleet

/** Parsers for kernel files; kept free of Android types so they are unit tested on the JVM. */
object SystemReadings {
    data class CpuTimes(val idle: Long, val total: Long)

    /** Parses the aggregate "cpu" line of /proc/stat. */
    fun parseCpuLine(line: String): CpuTimes? {
        val parts = line.trim().split(Regex("\\s+"))
        if (parts.size < 5 || parts[0] != "cpu") return null
        val values = parts.drop(1).take(8).map { it.toLongOrNull() ?: return null }
        val idle = values[3] + values.getOrElse(4) { 0L } // idle + iowait
        return CpuTimes(idle, values.sum())
    }

    /** Busy percentage between two samples, or null if the counters did not advance. */
    fun cpuPercent(previous: CpuTimes, current: CpuTimes): Double? {
        val total = current.total - previous.total
        val idle = current.idle - previous.idle
        if (total <= 0 || idle < 0) return null
        return ((total - idle).toDouble() / total * 100.0).coerceIn(0.0, 100.0)
    }

    /**
     * Picks the SoC temperature from thermal zones given as (type, raw value) pairs. Zones named
     * after the CPU or SoC win; otherwise the hottest plausible reading is used. Values above 1000
     * are millidegrees.
     */
    fun pickTemperature(zones: List<Pair<String, String>>): Double? {
        val readings = zones.mapNotNull { (type, raw) ->
            val v = raw.trim().toDoubleOrNull() ?: return@mapNotNull null
            val celsius = if (v > 1000 || v < -1000) v / 1000.0 else v
            if (celsius in 1.0..150.0) type.lowercase() to celsius else null
        }
        val preferred = readings.filter { (type, _) -> PREFERRED.any { it in type } }
        return (preferred.ifEmpty { readings }).maxOfOrNull { it.second }
    }

    private val PREFERRED = listOf("cpu", "soc", "tsens", "ap_therm", "mtktscpu")
}

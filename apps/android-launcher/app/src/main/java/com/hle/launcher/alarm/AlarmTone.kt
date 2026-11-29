package com.hle.launcher.alarm

import java.io.File
import java.io.RandomAccessFile
import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.sin

/**
 * A soft three-note chime, written once as a WAV file. Many TVs have no alarm sounds of their own,
 * so the launcher brings one for hotels that did not choose music.
 */
object AlarmTone {
    private const val RATE = 22_050
    private val NOTES = doubleArrayOf(659.25, 783.99, 1046.50) // E5, G5, C6

    fun file(cacheDir: File): File {
        val f = File(cacheDir, "alarm-chime-v1.wav")
        if (f.exists() && f.length() > 44) return f
        val noteSamples = (RATE * 0.42).toInt()
        val pause = (RATE * 0.9).toInt()
        val total = noteSamples * NOTES.size + pause
        val pcm = ShortArray(total)
        NOTES.forEachIndexed { n, freq ->
            for (i in 0 until noteSamples) {
                val t = i.toDouble() / RATE
                val envelope = exp(-t * 5.5) * minOf(1.0, i / (RATE * 0.01))
                val v = (sin(2 * PI * freq * t) + 0.3 * sin(4 * PI * freq * t)) / 1.3 * envelope * 0.8
                pcm[n * noteSamples + i] = (v * Short.MAX_VALUE).toInt().toShort()
            }
        }
        val tmp = File(cacheDir, "alarm-chime.tmp")
        RandomAccessFile(tmp, "rw").use { out ->
            out.setLength(0)
            val dataBytes = total * 2
            out.writeBytes("RIFF")
            out.writeIntLe(36 + dataBytes)
            out.writeBytes("WAVEfmt ")
            out.writeIntLe(16)
            out.writeShortLe(1)
            out.writeShortLe(1)
            out.writeIntLe(RATE)
            out.writeIntLe(RATE * 2)
            out.writeShortLe(2)
            out.writeShortLe(16)
            out.writeBytes("data")
            out.writeIntLe(dataBytes)
            val bytes = ByteArray(dataBytes)
            pcm.forEachIndexed { i, s ->
                bytes[i * 2] = (s.toInt() and 0xFF).toByte()
                bytes[i * 2 + 1] = (s.toInt() shr 8 and 0xFF).toByte()
            }
            out.write(bytes)
        }
        tmp.renameTo(f)
        return f
    }

    private fun RandomAccessFile.writeIntLe(v: Int) {
        write(v and 0xFF)
        write(v shr 8 and 0xFF)
        write(v shr 16 and 0xFF)
        write(v shr 24 and 0xFF)
    }

    private fun RandomAccessFile.writeShortLe(v: Int) {
        write(v and 0xFF)
        write(v shr 8 and 0xFF)
    }
}

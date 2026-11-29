package com.hle.launcher.iptv

import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.PlaybackException
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.BaseDataSource
import androidx.media3.datasource.DataSourceException
import androidx.media3.datasource.DataSpec
import java.io.IOException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.MulticastSocket
import java.net.SocketTimeoutException

/**
 * Reads an RTP stream (usually multicast, rtp://@239.1.1.1:5000) and hands on the MPEG-TS payload,
 * which the player then reads like a plain UDP stream. Media3 only speaks RTP inside RTSP.
 */
@OptIn(UnstableApi::class)
class RtpDataSource : BaseDataSource(true) {
    private val packet = DatagramPacket(ByteArray(MAX_PACKET), MAX_PACKET)
    private var socket: DatagramSocket? = null
    private var group: InetAddress? = null
    private var uri: Uri? = null
    private var position = 0
    private var end = 0
    private var opened = false

    override fun open(dataSpec: DataSpec): Long {
        uri = dataSpec.uri
        transferInitializing(dataSpec)
        val port = dataSpec.uri.port.takeIf { it > 0 } ?: throw DataSourceException(PlaybackException.ERROR_CODE_IO_UNSPECIFIED)
        try {
            val host = dataSpec.uri.host?.takeIf { it.isNotEmpty() }?.let(InetAddress::getByName)
            socket = if (host != null && host.isMulticastAddress) {
                @Suppress("DEPRECATION")
                MulticastSocket(port).also { it.joinGroup(host); group = host }
            } else {
                DatagramSocket(port)
            }
            socket?.soTimeout = TIMEOUT_MS
        } catch (e: SecurityException) {
            throw DataSourceException(e, PlaybackException.ERROR_CODE_IO_NO_PERMISSION)
        } catch (e: IOException) {
            throw DataSourceException(e, PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED)
        }
        opened = true
        transferStarted(dataSpec)
        return C.LENGTH_UNSET.toLong()
    }

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
        if (length == 0) return 0
        while (position >= end) {
            try {
                socket!!.receive(packet)
            } catch (e: SocketTimeoutException) {
                throw DataSourceException(e, PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT)
            } catch (e: IOException) {
                throw DataSourceException(e, PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED)
            }
            bytesTransferred(packet.length)
            // Anything that is not RTP (stray packets on the group) is skipped.
            val range = RtpPacket.payload(packet.data, packet.length) ?: continue
            position = range.first
            end = range.last + 1
        }
        val n = minOf(end - position, length)
        System.arraycopy(packet.data, position, buffer, offset, n)
        position += n
        return n
    }

    override fun getUri(): Uri? = uri

    override fun close() {
        uri = null
        val s = socket
        socket = null
        if (s is MulticastSocket && group != null) {
            @Suppress("DEPRECATION")
            runCatching { s.leaveGroup(group) }
        }
        group = null
        s?.close()
        position = 0
        end = 0
        if (opened) {
            opened = false
            transferEnded()
        }
    }

    private companion object {
        const val MAX_PACKET = 2048
        const val TIMEOUT_MS = 8_000
    }
}

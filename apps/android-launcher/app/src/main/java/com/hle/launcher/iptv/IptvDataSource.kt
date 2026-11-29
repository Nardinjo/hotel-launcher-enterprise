package com.hle.launcher.iptv

import android.content.Context
import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.TransferListener

/**
 * Media3's default data source (HTTP, UDP, RTMP, files) plus RTP multicast, chosen by the stream's
 * scheme when it is opened.
 */
@OptIn(UnstableApi::class)
class IptvDataSource(private val default: DataSource) : DataSource {
    private val rtp = RtpDataSource()
    private var active: DataSource? = null

    override fun addTransferListener(transferListener: TransferListener) {
        default.addTransferListener(transferListener)
        rtp.addTransferListener(transferListener)
    }

    override fun open(dataSpec: DataSpec): Long {
        val source = if (dataSpec.uri.scheme.equals("rtp", ignoreCase = true)) rtp else default
        active = source
        return source.open(dataSpec)
    }

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int = checkNotNull(active).read(buffer, offset, length)

    override fun getUri(): Uri? = active?.uri

    override fun getResponseHeaders(): Map<String, List<String>> = active?.responseHeaders ?: emptyMap()

    override fun close() {
        try {
            active?.close()
        } finally {
            active = null
        }
    }

    class Factory(context: Context, userAgent: String) : DataSource.Factory {
        private val defaults = DefaultDataSource.Factory(
            context,
            DefaultHttpDataSource.Factory().setUserAgent(userAgent).setAllowCrossProtocolRedirects(true),
        )

        override fun createDataSource(): DataSource = IptvDataSource(defaults.createDataSource())
    }
}

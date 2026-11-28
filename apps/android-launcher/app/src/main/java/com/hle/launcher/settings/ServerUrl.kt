package com.hle.launcher.settings

import java.net.URI

/** Validates and normalises a management server address entered by an installer. */
object ServerUrl {
    /**
     * Returns the canonical base URL ("scheme://host[:port]" with no trailing slash) or null when
     * the input is not an http(s) address. A bare host defaults to https.
     */
    fun normalize(input: String): String? {
        val trimmed = input.trim().trimEnd('/')
        if (trimmed.isEmpty() || trimmed.any { it.isWhitespace() }) return null
        val withScheme = if ("://" in trimmed) trimmed else "https://$trimmed"
        val uri = runCatching { URI(withScheme) }.getOrNull() ?: return null
        val scheme = uri.scheme?.lowercase() ?: return null
        if (scheme != "http" && scheme != "https") return null
        val host = uri.host?.lowercase() ?: return null
        if (uri.userInfo != null || uri.query != null || uri.fragment != null) return null
        val path = uri.rawPath.orEmpty().trimEnd('/')
        val port = if (uri.port == -1) "" else ":${uri.port}"
        val hostPart = if (host.contains(':') && !host.startsWith("[")) "[$host]" else host
        return "$scheme://$hostPart$port$path"
    }
}

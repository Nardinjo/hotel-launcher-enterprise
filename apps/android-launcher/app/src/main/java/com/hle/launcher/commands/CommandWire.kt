package com.hle.launcher.commands

import org.json.JSONArray
import org.json.JSONObject

/** Converts between Socket.IO's org.json values and the executor's plain types. */
object CommandWire {
    fun parse(message: JSONObject): CommandRequest? {
        val id = message.optString("id").ifBlank { return null }
        val type = message.optString("type").ifBlank { return null }
        return CommandRequest(id, type, toMap(message.optJSONObject("payload") ?: JSONObject()))
    }

    fun toMap(json: JSONObject): Map<String, Any?> = json.keys().asSequence().associateWith { plain(json.opt(it)) }

    private fun plain(value: Any?): Any? = when (value) {
        null, JSONObject.NULL -> null
        is JSONObject -> toMap(value)
        is JSONArray -> (0 until value.length()).map { plain(value.opt(it)) }
        else -> value
    }

    fun answer(result: CommandResult): JSONObject = JSONObject().apply {
        put("status", if (result.succeeded) "succeeded" else "failed")
        put("message", result.message)
        result.code?.let { put("code", it) }
    }
}

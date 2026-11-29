package com.hle.launcher.network

import kotlinx.serialization.json.Json
import retrofit2.HttpException

/** Reads the `{ error: { code, message } }` body the server returns for failed requests. */
object ApiErrors {
    fun parse(e: HttpException, json: Json): ApiErrorBody.ApiError? = runCatching {
        val body = e.response()?.errorBody()?.string() ?: return null
        json.decodeFromString(ApiErrorBody.serializer(), body).error
    }.getOrNull()
}

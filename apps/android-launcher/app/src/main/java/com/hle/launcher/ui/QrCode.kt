package com.hle.launcher.ui

import android.graphics.Bitmap
import android.graphics.Color
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter

/** QR codes guests scan with their phone camera: Wi-Fi, a booking page, the cast steps. */
object QrCode {
    /** Black on white, [size] pixels square, no quiet zone (the white card around it gives one); null if it cannot be made. */
    fun bitmap(payload: String, size: Int): Bitmap? = runCatching {
        val matrix = QRCodeWriter().encode(payload, BarcodeFormat.QR_CODE, size, size, mapOf(EncodeHintType.MARGIN to 0))
        val pixels = IntArray(matrix.width * matrix.height) { i -> if (matrix.get(i % matrix.width, i / matrix.width)) Color.BLACK else Color.WHITE }
        Bitmap.createBitmap(pixels, matrix.width, matrix.height, Bitmap.Config.RGB_565)
    }.getOrNull()
}

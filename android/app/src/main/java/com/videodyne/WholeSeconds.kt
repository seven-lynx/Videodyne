package com.videodyne

import kotlinx.serialization.KSerializer
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.JsonDecoder
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonPrimitive

/**
 * A duration in whole seconds, read from a number that need not be whole.
 *
 * `items.runtime` is a REAL column (`src/db.js:40`) and the scanner stores what ffprobe measured - `6087.518`
 * seconds - so the catalogue, a series page and an item all hand out fractions. A series folds its episodes
 * into a sum on top of that, which drifts the other way: nine episodes of `60870.21` answer
 * `60870.21000000001` (`src/ondemand.js:77`). A client reading any of those as an `Int` refuses the whole
 * payload rather than the one field, and the library screen has nothing to draw - libError, no rails.
 *
 * Rounding here keeps every number in the app whole, at the one boundary where a number arrives, and leaves
 * the arithmetic in [VodRules] and the display in `Library.kt` untouched.
 */
object WholeSeconds : KSerializer<Int> {
    override val descriptor: SerialDescriptor =
        PrimitiveSerialDescriptor("com.videodyne.WholeSeconds", PrimitiveKind.INT)

    override fun deserialize(decoder: Decoder): Int {
        if (decoder !is JsonDecoder) return decoder.decodeInt()
        val n = decoder.decodeJsonElement().jsonPrimitive
        return Math.round(n.doubleOrNull ?: n.content.toDoubleOrNull() ?: 0.0).toInt()
    }

    override fun serialize(encoder: Encoder, value: Int) = encoder.encodeInt(value)
}

package com.videodyne

import kotlinx.coroutines.runBlocking
import kotlinx.serialization.KSerializer
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertSame
import org.junit.Test

/**
 * The API's parses are the half of a call that used to run on whatever dispatcher the caller was on - Main,
 * for every call the view model makes - so a 14-hour guide or a page of 200 catalogue rows is parsed inside a
 * frame. [parseOffMain] is where both halves go; these cases hold that property on a real JVM: the caller's
 * thread is not the one that reads, and the read and the parse are one block on one thread.
 */
class ApiParseTest {
    /** A serializer that records the thread it deserialises on, which is the whole of what these cases read. */
    private class Recorder : KSerializer<String> {
        var thread: Thread? = null
        override val descriptor: SerialDescriptor = PrimitiveSerialDescriptor("recorder", PrimitiveKind.STRING)
        override fun deserialize(decoder: Decoder): String {
            thread = Thread.currentThread()
            return decoder.decodeString()
        }
        override fun serialize(encoder: Encoder, value: String) = encoder.encodeString(value)
    }

    @Test fun anAnswerIsReadAndParsedOffTheCallersThread() = runBlocking {
        val recorder = Recorder()
        val caller = Thread.currentThread()
        var readOn: Thread? = null
        val answer = parseOffMain(Json, recorder) {
            readOn = Thread.currentThread()
            "\"ready\""
        }
        assertEquals("ready", answer)
        assertNotSame("the parse ran on the caller's thread, which is the frame", caller, recorder.thread)
        assertNotSame("the read ran on the caller's thread", caller, readOn)
    }

    @Test fun theReadAndTheParseAreOneBlockOnOneThread() = runBlocking {
        val recorder = Recorder()
        var readOn: Thread? = null
        parseOffMain(Json, recorder) {
            readOn = Thread.currentThread()
            "\"x\""
        }
        assertSame("the parse hopped off the read's thread, so the caller waits twice", readOn, recorder.thread)
    }
}

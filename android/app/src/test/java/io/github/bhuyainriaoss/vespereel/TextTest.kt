package io.github.bhuyainriaoss.vespereel

import io.github.bhuyainriaoss.vespereel.text.*
import io.github.bhuyainriaoss.vespereel.web.PageFinder
import org.junit.Assert.*
import org.junit.Test

class TextTest {
    @Test fun sentences() {
        val lines = listOf("We will have to search", "the whole harbour\nbefore the morning.", "<i>Good night.</i>", "- Who is there?\n- Nobody.", ""); val g = Sentences.group(lines)
        assertEquals(listOf("We will have to search the whole harbour before the morning.", "Good night.", "Who is there?", "Nobody."), g.map { it.text })
        val back = Sentences.spread(5, g, listOf("Wir müssen vor dem Morgen den ganzen Hafen absuchen.", "Gute Nacht.", "Wer ist da?", "Niemand."), "de")
        assertEquals("Wir müssen vor dem Morgen den ganzen Hafen absuchen.", (back[0] + " " + back[1]).replace('\n', ' ')); assertEquals("- Wer ist da?\n- Niemand.", back[3]); assertEquals("", back[4])
    }
    @Test fun saving() = assertEquals("1\n01:01:01,500 --> 01:01:02,250\nHi\n", SubtitleFile.srt(listOf(Cue(3661.5, 3662.25, "Hi"))))
    @Test fun pages() {
        val f = PageFinder.find("<title>A &amp; B</title><meta property=\"og:video\" content=\"/v/film_720.mp4?x=1&amp;y=2\"><iframe src='//e.example/p/1'></iframe><script>var a={\"file\":\"https:\\/\\/cdn.example\\/ads\\/preroll.mp4\"}</script>", "https://site.example/watch/1")
        assertEquals("A & B", f.title); assertEquals("https://site.example/v/film_720.mp4?x=1&y=2", f.list.first()); assertEquals(listOf("https://e.example/p/1"), f.frames)
    }
}

class HeardTest {
    @Test fun languages() { assertEquals("ja", Heard.language("早くおじいさんに", "ko")); assertEquals("ja", Heard.language("気象庁", "ja")); assertEquals("zh", Heard.language("开饭时间", "yue")); assertEquals("de", Heard.language("Guten Abend", "de")); assertEquals("", Heard.language("Hello", "ja")); assertEquals("uk", Heard.language("привіт", "uk")) }
    @Test fun nonsense() { assertEquals("", Heard.clean("1.9.2.1.9.1.9.5.5.5.5.5.5.5.5.5.5.5.5.5.5.5")); assertEquals("持ち主とはぐれた傘", Heard.clean("<|ja|>持ち主 と はぐれ た 傘")); assertEquals("", Heard.clean("(音楽)")); assertEquals("I am 18 years old.", Heard.clean("I am 18 years old.")) }
    @Test fun voting() { val v = Heard.Vote(); v.add("en", 6.0); v.add("de", 1.0); assertNull(v.certain); v.add("en", 6.0); assertEquals("en", v.certain); val j = Heard.Vote(); j.add("ja", 5.0); assertEquals("ja", j.certain) }
}

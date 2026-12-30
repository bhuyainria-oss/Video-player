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

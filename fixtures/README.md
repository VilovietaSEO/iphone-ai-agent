# Test fixtures

Files the tests read. Nothing here is used when the assistant runs.

| File | What it is | Used by |
| --- | --- | --- |
| `five-seconds.mov` | A five-second test pattern, 320 by 180, with a computer voice saying "Order the shingles on Friday and call the supplier." | [`../imessage/media-messages.test.mjs`](../imessage/media-messages.test.mjs) |

The video holds nothing personal. The picture is ffmpeg's built-in test pattern and the voice is the Mac's `say` command. It was made with:

```sh
say -o said.aiff "Order the shingles on Friday and call the supplier."
ffmpeg -f lavfi -i "testsrc=duration=5:size=320x180:rate=15" -i said.aiff \
  -c:v libx264 -pix_fmt yuv420p -crf 30 -c:a aac -b:a 24k -ac 1 -t 5 five-seconds.mov
```

ffmpeg is only needed to make the file again. The tests do not need it.

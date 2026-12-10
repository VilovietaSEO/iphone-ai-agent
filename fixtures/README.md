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

## Action Button shortcut

The downloadable shortcut is signed for import by anyone. Rebuild from its
source on a Mac, then verify the signed copy that will ship. The signing
command submits the workflow to Apple for validation.

```sh
work=$(mktemp -d -t iphone-agent-shortcut)
plutil -convert binary1 -o "$work/Ask iPhone Agent.shortcut" fixtures/action-button/Ask-iPhone-Agent.plist
shortcuts sign --mode anyone --input "$work/Ask iPhone Agent.shortcut" \
  --output 'docs/shortcuts/Ask iPhone Agent.shortcut'
python3 fixtures/action-button/verify.py
```

The verifier checks the payload against the source, including the compose
setting and the unconfigured recipient. Import the signed file on iOS to
check the visible options, then check dictation and the Action Button on
a physical iPhone.

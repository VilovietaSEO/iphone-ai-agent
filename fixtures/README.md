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

## Inspect a Messages location fixture

Use a public landmark. Keep the capture in the verified direct iMessage conversation. The inspector returns receipt fingerprints, carrier flags and counts. It reads the local Messages database in read-only mode and leaves message text, coordinates, addresses and attachments out of the output.

- **Documented link.** In a single text, send a unique uppercase test marker and an Apple Maps public place link. Use `node fixtures/inspect-messages-place.mjs sent TESTMARKER link` on the sending Mac and the same script with `received` on the receiving Mac. Set `IMSG_BIN` to the absolute path of the installed Messages reader to compare its supported history result with the selected database row.
- **Native pin.** On the iPhone, send a fresh test marker, then use Messages' Location controls to move the pin to a public landmark and send it. Send that single follow-up within two minutes. Run the receiving script with `received TESTMARKER next-pin`. It requires one matching message. Use a new test marker if the capture is ambiguous.

A plain link, an attachment class or the Messages receipt time alone cannot establish a native location observation. Report the available representation and qualify timestamp and accuracy separately before treating any result as current location.

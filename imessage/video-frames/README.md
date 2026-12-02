# video-frames

A small Mac program that takes still frames from a video file. iPhone AI Agent uses it to watch a video you text it: it takes a frame every two seconds, and the assistant looks at the frames.

It is here, already built, so that nothing has to be installed on the Mac. Its whole source is [`video-frames.swift`](video-frames.swift), about 55 lines. It reads one video file and writes JPEG files into the folder you name. It makes no network connection and reads nothing else.

## Try it

From the repository root, on a Mac:

```sh
mkdir -p /tmp/frames
imessage/video-frames/video-frames fixtures/five-seconds.mov /tmp/frames 2 60 768
```

It prints one line of JSON and leaves three pictures in `/tmp/frames`:

```json
{"seconds":5,"every":2,"sound":true,"frames":[{"name":"frame-001.jpg","at":0},{"name":"frame-002.jpg","at":2},{"name":"frame-003.jpg","at":4}]}
```

The order of the keys can differ from run to run.

## Arguments

`video-frames <video file> <output folder> [seconds between frames] [most frames] [longest side in pixels]`

| Argument | Default | Limits |
| --- | --- | --- |
| Seconds between frames | 2 | At least 1 |
| Most frames | 60 | 1 to 240 |
| Longest side in pixels | 768 | 64 to 2048 |

When a video is too long for the frame limit at the spacing asked for, the frames are spread evenly over the whole video and `every` in the output reports the spacing actually used. `sound` says whether the video has an audio track. `at` is each frame's time in seconds.

A file that is not a readable video prints `{"error":"unreadable"}` and exits with status 1.

## Build it yourself

You need the Swift compiler, which comes with Xcode or its command line tools (`xcode-select --install`). These commands build for Apple silicon and Intel and combine the two:

```sh
swiftc -O -target arm64-apple-macos13.0 imessage/video-frames/video-frames.swift -o /tmp/video-frames-arm
swiftc -O -target x86_64-apple-macos13.0 imessage/video-frames/video-frames.swift -o /tmp/video-frames-intel
lipo -create /tmp/video-frames-arm /tmp/video-frames-intel -output imessage/video-frames/video-frames
codesign -s - -f imessage/video-frames/video-frames
```

A build you make will not be byte for byte the same as the file in the repository, because the compiler version differs. It will behave the same.

If the built file will not run on a Mac, the assistant runs `video-frames.swift` directly with `/usr/bin/swift` when that is installed, which is slower to start and gives the same result.

## Requirements and limits

- macOS 13 or later.
- It opens what macOS itself can play, which includes the `.mov` and `.mp4` files an iPhone records.
- It does not read the sound. The assistant transcribes that separately.

The code that calls it is [`../watch-video.mjs`](../watch-video.mjs), and [`../../media-messages.test.mjs`](../../media-messages.test.mjs) runs it against the sample video.

video-frames takes still frames from a video so the assistant can watch one that is texted to it.

It is built from ../video-frames.swift, which is the whole of its source, for both Apple silicon and Intel Macs:

    swiftc -O -target arm64-apple-macos13.0 imessage/video-frames.swift -o /tmp/video-frames-arm
    swiftc -O -target x86_64-apple-macos13.0 imessage/video-frames.swift -o /tmp/video-frames-intel
    lipo -create /tmp/video-frames-arm /tmp/video-frames-intel -output imessage/bin/video-frames
    codesign -s - -f imessage/bin/video-frames

It reads one video file and writes JPEG files into the folder it is given. It opens no network connection. If the built file will not run on a Mac, the assistant runs the Swift source directly when the Swift command is installed.

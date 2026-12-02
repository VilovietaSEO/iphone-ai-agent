# 003. Video frames come from a helper program kept in the repository

## Context

To watch a video the owner texts, the assistant needs still frames from the file. macOS has no command that does this. `sips` reads pictures only, `qlmanage` gives a single thumbnail, and the scripting bridge in `osascript` cannot reach the video framework's time values. ffmpeg and the Swift compiler do the job, and neither is on a Mac by default. The setup guides ask for nothing beyond Node, and an owner who is not a developer should not have to install a compiler to send a video.

## Decision

The repository carries a built program, [`imessage/video-frames/video-frames`](../../imessage/video-frames/video-frames), for Apple silicon and Intel, with its whole source beside it in [`video-frames.swift`](../../imessage/video-frames/video-frames.swift) and the exact build commands in that folder's [README](../../imessage/video-frames/README.md). If the built program does not run, the assistant runs the source with `/usr/bin/swift` when that is installed.

## Consequences

Watching a video works on a new Mac with nothing installed. The cost is a binary in a source repository: a reader has to trust that it matches the source or build it themselves, and anyone who changes the source has to rebuild it and commit the result. It is kept small, about 55 lines, reads one file and writes pictures, and makes no network connection, so that checking it is quick.

The program needs macOS 13 or later.

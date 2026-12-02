# Memory, buffers and native boundaries

Read for memory pressure, allocation/copy inefficiency, long-running growth, image/audio payloads or native bridges. A large footprint warrants attribution; it does not establish a leak.

## Identify what the measurement counts

| Signal | Useful meaning | Important limit |
|---|---|---|
| Live allocated bytes/objects | Currently retained allocator objects | May omit mapped/native/GPU/runtime memory |
| Cumulative allocations | Allocation churn over time | Freed bytes are included; not retained usage |
| Resident set | Pages currently resident for a process | Shared/mapped/reclaimable accounting varies by OS |
| macOS physical footprint | OS-accounted process memory burden | Not identical to RSS or sum of heap allocations |
| Virtual address space | Reserved/mapped address ranges | Not physical consumption |
| Peak/high-water | Maximum during an interval | Does not establish steady state or leak rate |

Keep units explicit (MiB versus MB) and separate process, child processes and machine pressure. Compression, allocator arenas, stacks, code, mappings and caches can explain differences; use evidence, not arithmetic subtraction of incompatible counters.

## Prove retention with a controlled lifetime

Define the expected lifetime and repeatable operation. Compare baseline, warm-up, repeated equal batches, quiescence/release and another batch without restarting between each sample. Track outstanding tasks, handles, buffers and cache/queue sizes alongside memory. A growing retained count after work settles suggests a retention problem; allocation churn with a stable plateau suggests a different cost.

A fresh process using less memory than yesterday's process is not a controlled leak fix. A short plateau does not prove indefinite stability. A retained cache may be intentional but oversized; name its bound and eviction. If growth remains unattributed, report that instead of assigning native blocks to a subsystem by allocation size alone.

Use the least invasive suitable profiler: process summaries and sampling first, then allocation stacks or targeted counters when attribution is needed. Available tools differ by platform and artifact: Instruments/Allocations, heap summaries or VM accounting on Apple platforms; `/proc`, perf or an appropriate allocator profiler on Linux; equivalent runtime tools elsewhere. Verify support and overhead for the actual executable. Do not alter signing/entitlements, enable global stack logging or capture heap contents by default. Dumps can contain user text and secrets.

## Measure unattended owners over their actual lifetime

For an agent, worker or helper that survives client exit, identify the executable, supervisor, process instance and expected lifetime. Measure OS-accounted footprint and its breakdown by memory category through startup, settled idle, representative repeated work, and idle after the client closes. Follow long enough to cover the relevant recurring work and release conditions. Record uptime, peak, retained change over time, and the operation count when available. Set a footprint budget and an acceptable post-warm-up trend for the real duty cycle.

Inspect anonymous virtual memory and the OS accounting for compressed memory as well as resident memory and the managed heap. Use a growing region count or repeated allocation size to select targeted tracing. A thread sample identifies work in progress. Attribute retention with allocation/lifetime evidence or a controlled comparison that isolates one path while holding workload and state comparable. For recurring work, name the start/stop owner, avoid polling when a reliable change signal is available, and measure the no-work path when polling remains. [Apple heap analysis](https://developer.apple.com/videos/play/wwdc2024/10173/)

For a signed helper, compare one changed path at comparable process ages, with matching workload and observation windows. Repeat the original at the same age if a restart or drifting workload could explain the difference. Report both post-warm-up retained growth and peak physical footprint. A slower growth rate implicates the changed path under the tested conditions. An exact allocation-site claim requires evidence of allocation and lifetime, since a sample, a free or a later access to the same address can reflect address reuse. If retention keeps growing, report the improvement and leave any sustained memory ceiling unverified. Sustained qualification should cover the relevant duty cycle, expected uptime and recurring work.

## Follow ownership and copies

For each hot buffer map producer, representation, size, borrower/owner, clone/transform points, consumers and release event. Include closure captures, channels, pending futures, history, retry records and callbacks; reference counting can keep otherwise finished payloads alive. A cheap reference-counted handle and a deep byte clone are different operations.

For n raw bytes, base64 output is 4 × ceil(n/3) bytes before a data-URL prefix. Original + raw clone + encoded output is already about 3.33n for large n; a separate formatted/JSON buffer can add more. This is a representation lower-bound illustration, not measured peak memory. Image decompression can be much larger than compressed bytes; validate dimensions/decoded sizes where that is a real input boundary.

Prefer encoding from borrowed retained bytes into the final output when ownership/lifetime allows it. Avoid a raw clone and an intermediate encoded string. Keep MIME, provenance, output completeness and size checks. Do not label it zero-copy if encoding or serialization still allocates.

Streaming limits simultaneous materialization only when downstream consumers also stream or release. A streaming producer feeding an unbounded collecting consumer still buffers everything. For multi-row reads retain only needed small bindings, and end read snapshots before unrelated current-authority queries when required by the contract. Database-design owns the transaction/snapshot implications.

## Bounds and multiplication

Account for each resource scope separately: queued bytes, active-worker bytes, retained history/cache bytes and temporary copies. Multiply per-worker buffers by concurrent workers, but do not multiply a single global queue by workers again. Include serialization overhead and variable payload sizes. A 32-item queue is not a useful memory guarantee if each item may hold a huge image. Check message/frame size before allocation, use checked length arithmetic, and cover malformed/oversized/truncated input.

A slice or small view can retain a large backing allocation. A pooled buffer can retain peak capacity indefinitely. A retry closure can hold request bodies after the UI abandons them. Cancellation and cleanup need to release references, not merely hide the row. Track file descriptors, sockets, native handles and children as resource lifetimes too; low heap use does not rule out resource exhaustion.

## FFI and foreign runtimes

Write down ABI, pointer/null/error contract, allocator/free pairing, ownership transfer, valid lifetime, thread affinity, callback lifetime and unwind behavior. Rust borrowing rules do not make a foreign pointer safe. Avoid holding locks across callbacks; a reentrant callback can deadlock or observe partial state. Convert panics/exceptions through the supported boundary contract; do not allow unwinding across an incompatible ABI.

A synchronous C entry into Apple/Foundation code may run on a Rust or non-UI thread without the UI event loop's autorelease pool. Where autoreleased temporaries occur, use an appropriately scoped pool at that boundary. Returned caller-owned memory must survive pool drain and use the documented matching deallocator. A pool is not a replacement for freeing an owned return buffer. See Apple's archived guide and the Rustonomicon in primary-sources.md; verify the actual bridge's runtime behavior.

Qualification should call the actual bridge repeatedly from a realistic caller, free returned buffers, exercise null/error paths and compare memory/time with the same enclosing-pool conditions. A test whose outer event loop drains everything can hide a missing pool in production. Conversely, do not impose a pool on code that does not create autoreleased objects merely as ritual.

## Safe conclusions

Report confirmed avoided bytes/copies separately from measured peak/retained gains. Preserve separate component and whole-process claims. Do not keep decrypted keys, weaken custody or introduce another cache to fix an unattributed footprint. A useful result can be a measured bounded allocation repair plus an explicit unresolved remainder.

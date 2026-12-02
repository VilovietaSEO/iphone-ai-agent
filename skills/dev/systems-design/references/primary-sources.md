# Primary-source starting points

Inspected 2026-10-28. These sources support specific mechanisms; they do not establish an inspected application's implementation or universal platform/version behavior. Verify the installed dependency/OS version and relevant section when a decision depends on its contract. Do not copy large manuals into the skill or infer private product code from general guidance.

| Source | Use when | Boundary |
|---|---|---|
| [Google SRE: Handling Overload](https://sre.google/sre-book/handling-overload/) | Admission, overload and retry/load amplification | Service-scale examples are not fixed local-app policies |
| [AWS: Timeouts, retries, and backoff with jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/) | Dependency failures, total retry load and uncertain effects | Choose budgets from the actual dependency and product |
| [Tokio: spawn_blocking](https://docs.rs/tokio/latest/tokio/task/fn.spawn_blocking.html) | Blocking offload, CPU admission and shutdown/cancellation | `latest` can differ from Cargo.lock; verify the selected version |
| [Apple: Using Autorelease Pool Blocks](https://developer.apple.com/library/archive/documentation/Cocoa/Conceptual/MemoryMgmt/Articles/mmAutoreleasePools.html) | Foundation/Objective-C temporaries on non-UI callers | Archived primary guidance; inspect actual Swift/native bridge behavior |
| [Rustonomicon: FFI](https://doc.rust-lang.org/nomicon/ffi.html) | Pointer ownership, ABI, callbacks and unwind contracts | Unsafe boundaries require the actual foreign API contract too |
| [Google SRE: Monitoring Distributed Systems](https://sre.google/sre-book/monitoring-distributed-systems/) | User-visible signals, saturation and useful monitoring | Does not require Google's infrastructure or alert volume |
| [Cargo: Optimizing Build Performance](https://doc.rust-lang.org/cargo/guide/build-performance.html) | Normal edit/check/test/build timing and configuration tradeoffs | Current guidance and toolchain-specific features require local measurement |
| [Linux kernel: Pathname lookup](https://docs.kernel.org/filesystems/path-lookup.html) | Path components, descriptors, symlinks and lookup races | Linux mechanisms are not automatically portable to Apple/Windows |

The case mechanisms in this package were also informed by an actual local desktop/shared-owner audit: repeated signing and root work, encrypted session projection, image representation copies and source/test organization. Those observations justify the diagnostic questions; they are not evidence that another system has the same defect, limits or fix. Private paths, credentials and account data are intentionally omitted.

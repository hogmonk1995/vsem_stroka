/**
 * Import boundary of the WASM kernel.
 *
 * Two layers, in increasing order of capability:
 * 1. WASI preview1 (`wasi_snapshot_preview1`) — the compatibility floor. Any
 *    WASI runtime can instantiate the module and drive text I/O over fd 1/0.
 * 2. Custom host imports (`host.*`) — the real bridge to `CommandApi` in the
 *    vue browser host (print, prompt, publish/subscribe).
 */
@external("wasi_snapshot_preview1", "fd_write")
export declare function wasiFdWrite(fd: i32, iovs: usize, iovsLen: i32, nwritten: usize): i32

@external("wasi_snapshot_preview1", "fd_read")
export declare function wasiFdRead(fd: i32, iovs: usize, iovsLen: i32, nread: usize): i32

/** Print UTF-8 text to the terminal output region (`api.print`). */
@external("host", "api_print")
export declare function hostApiPrint(ptr: usize, len: i32): void

/**
 * Start an interactive prompt. Returns a request id (>0); the host resolves
 * the async `CommandApi` call and delivers the UTF-8 result back through
 * `kernel_on_prompt_result`.
 * kind: 1 = select, 2 = confirm, 3 = input, 4 = password.
 */
@external("host", "api_prompt")
export declare function hostApiPrompt(
  kind: i32,
  msgPtr: usize,
  msgLen: i32,
  payloadPtr: usize,
  payloadLen: i32,
): i32

/** Broadcast an event (`api.publish`); payload is UTF-8 text (JSON encoded by host). */
@external("host", "api_publish")
export declare function hostApiPublish(namePtr: usize, nameLen: i32, payloadPtr: usize, payloadLen: i32): void

/** Subscribe to a broadcast event (`api.subscribe`); returns subscription id. */
@external("host", "api_subscribe")
export declare function hostApiSubscribe(namePtr: usize, nameLen: i32): i32

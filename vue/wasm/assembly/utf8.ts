/** UTF-8 byte <-> Unicode code-point conversion, matching JS `[...text]` semantics. */

export function decodeUtf8(ptr: usize, len: i32): u32[] {
  const out = new Array<u32>()
  let i = 0
  while (i < len) {
    const b0 = load<u8>(ptr + <usize>i)
    if (b0 < 0x80) {
      out.push(<u32>b0)
      i++
      continue
    }
    if ((b0 & 0xe0) === 0xc0 && i + 1 < len) {
      const b1 = load<u8>(ptr + <usize>(i + 1))
      out.push((<u32>(b0 & 0x1f) << 6) | <u32>(b1 & 0x3f))
      i += 2
      continue
    }
    if ((b0 & 0xf0) === 0xe0 && i + 2 < len) {
      const b1 = load<u8>(ptr + <usize>(i + 1))
      const b2 = load<u8>(ptr + <usize>(i + 2))
      out.push((<u32>(b0 & 0x0f) << 12) | (<u32>(b1 & 0x3f) << 6) | <u32>(b2 & 0x3f))
      i += 3
      continue
    }
    if ((b0 & 0xf8) === 0xf0 && i + 3 < len) {
      const b1 = load<u8>(ptr + <usize>(i + 1))
      const b2 = load<u8>(ptr + <usize>(i + 2))
      const b3 = load<u8>(ptr + <usize>(i + 3))
      out.push(
        (<u32>(b0 & 0x07) << 18) |
        (<u32>(b1 & 0x3f) << 12) |
        (<u32>(b2 & 0x3f) << 6) |
        <u32>(b3 & 0x3f),
      )
      i += 4
      continue
    }
    // Invalid byte: replace with U+FFFD, consuming one byte.
    out.push(0xfffd)
    i++
  }
  return out
}

export function utf8Length(cps: u32[]): i32 {
  let n = 0
  for (let i = 0; i < cps.length; i++) {
    const cp = cps[i]
    if (cp < 0x80) n += 1
    else if (cp < 0x800) n += 2
    else if (cp < 0x10000) n += 3
    else n += 4
  }
  return n
}

/** Writes UTF-8 bytes into [ptr, ptr + cap) and returns the byte count, or -1 if too small. */
export function encodeUtf8(cps: u32[], ptr: usize, cap: i32): i32 {
  const need = utf8Length(cps)
  if (need > cap) return -1
  let n = 0
  for (let i = 0; i < cps.length; i++) {
    const cp = cps[i]
    if (cp < 0x80) {
      store<u8>(ptr + <usize>n, <u8>cp)
      n += 1
    } else if (cp < 0x800) {
      store<u8>(ptr + <usize>n, <u8>(0xc0 | (cp >> 6)))
      store<u8>(ptr + <usize>(n + 1), <u8>(0x80 | (cp & 0x3f)))
      n += 2
    } else if (cp < 0x10000) {
      store<u8>(ptr + <usize>n, <u8>(0xe0 | (cp >> 12)))
      store<u8>(ptr + <usize>(n + 1), <u8>(0x80 | ((cp >> 6) & 0x3f)))
      store<u8>(ptr + <usize>(n + 2), <u8>(0x80 | (cp & 0x3f)))
      n += 3
    } else {
      store<u8>(ptr + <usize>n, <u8>(0xf0 | (cp >> 18)))
      store<u8>(ptr + <usize>(n + 1), <u8>(0x80 | ((cp >> 12) & 0x3f)))
      store<u8>(ptr + <usize>(n + 2), <u8>(0x80 | ((cp >> 6) & 0x3f)))
      store<u8>(ptr + <usize>(n + 3), <u8>(0x80 | (cp & 0x3f)))
      n += 4
    }
  }
  return n
}

export function utf8ToString(ptr: usize, len: i32): string {
  return String.UTF8.decodeUnsafe(ptr, len, false)
}

export function stringToUtf8(s: string, ptr: usize, cap: i32): i32 {
  const buf = String.UTF8.encode(s, false)
  const len = buf.byteLength
  if (len > cap) return -1
  for (let i = 0; i < len; i++) {
    store<u8>(ptr + <usize>i, load<u8>(changetype<usize>(buf) + <usize>i))
  }
  return len
}

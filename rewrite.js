/**
 * In-place rewrite of one JSONL Session artifact.
 *
 * A live Session's artifact is a concatenation of Zstandard frames (or plain
 * JSONL). The header frame stays byte-identical unless the truncated prefix no
 * longer covers the fork-inherited cut; event rows are then written as one new
 * frame after that header.
 */

import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const ZSTD_MAGIC = 0xFD2FB528

/** Locate structurally complete Zstandard frames in one concatenated artifact. */
export function scanZstdFrames(buffer, maxFrames = Number.POSITIVE_INFINITY) {
  const frames = []
  let offset = 0
  while (offset < buffer.length) {
    const start = offset
    if (buffer.length - offset < 4) return { frames, tornStart: start }
    if (buffer.readUInt32LE(offset) !== ZSTD_MAGIC) {
      throw new Error(`corrupt Zstandard session log: invalid frame magic at byte ${offset}`)
    }
    offset += 4
    if (offset === buffer.length) return { frames, tornStart: start }
    const descriptor = buffer.readUInt8(offset)
    offset += 1
    if ((descriptor & 0x18) !== 0) {
      throw new Error(`corrupt Zstandard session log: reserved header bit at byte ${offset - 1}`)
    }
    const contentSizeFlag = descriptor >>> 6
    const singleSegment = (descriptor & 0x20) !== 0
    const checksum = (descriptor & 0x04) !== 0
    const dictionaryFlag = descriptor & 0x03
    const dictionaryBytes = dictionaryFlag === 3 ? 4 : dictionaryFlag
    const contentSizeBytes = contentSizeFlag === 0
      ? (singleSegment ? 1 : 0)
      : 1 << contentSizeFlag
    const remainingHeaderBytes = (singleSegment ? 0 : 1) + dictionaryBytes + contentSizeBytes
    if (buffer.length - offset < remainingHeaderBytes) return { frames, tornStart: start }
    offset += remainingHeaderBytes
    for (;;) {
      if (buffer.length - offset < 3) return { frames, tornStart: start }
      const blockHeader = buffer.readUIntLE(offset, 3)
      offset += 3
      const lastBlock = (blockHeader & 1) !== 0
      const blockType = (blockHeader >>> 1) & 0x03
      const blockSize = blockHeader >>> 3
      if (blockType === 0x03) {
        throw new Error(`corrupt Zstandard session log: reserved block type at byte ${offset - 3}`)
      }
      const payloadBytes = blockType === 0x01 ? 1 : blockSize
      if (buffer.length - offset < payloadBytes) return { frames, tornStart: start }
      offset += payloadBytes
      if (lastBlock) break
    }
    if (checksum) {
      if (buffer.length - offset < 4) return { frames, tornStart: start }
      offset += 4
    }
    frames.push({ start, end: offset })
    if (frames.length === maxFrames) return { frames }
  }
  return { frames }
}

function compressionOf(filePath) {
  if (filePath.endsWith('.zstd')) return 'zstd'
  if (filePath.endsWith('.jsonl')) return 'none'
  throw new Error(`unsupported session artifact format: ${path.basename(filePath)}`)
}

function compressFrame(text) {
  return zlib.zstdCompressSync(Buffer.from(text, 'utf8'), {
    params: { [zlib.constants.ZSTD_c_checksumFlag]: 1 },
  })
}

function decompressFrame(frame) {
  return zlib.zstdDecompressSync(frame)
}

/** Write one file atomically via a sibling temporary file and fsync. */
export function writeFileAtomic(filePath, content) {
  const temp = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`
  let fd
  try {
    fd = fs.openSync(temp, 'wx', 0o600)
    fs.writeFileSync(fd, content)
    fs.fsyncSync(fd)
    fs.closeSync(fd)
    fd = undefined
    try {
      fs.renameSync(temp, filePath)
    } catch {
      fs.copyFileSync(temp, filePath)
      try { fs.unlinkSync(temp) } catch { /* Best-effort cleanup. */ }
    }
  } catch (error) {
    if (fd !== undefined) {
      try { fs.closeSync(fd) } catch { /* Best-effort cleanup. */ }
    }
    try { fs.unlinkSync(temp) } catch { /* Best-effort cleanup. */ }
    throw error
  }
}

/**
 * Replace a Session artifact's event body with `events`, preserving its header
 * line and physical encoding.
 *
 * When a seeded Session is truncated before its inherited cut, the header is
 * rewritten as an ordinary unseeded Session because the inherited prefix is
 * no longer present.
 *
 * @param options.filePath - current artifact path.
 * @param options.snapshot - validated Session read the prefix came from.
 * @param options.events - replacement complete event log, seq 0..n-1.
 * @param options.originalBytes - artifact bytes read before disposal.
 * @param options.useSnapshotHeader - write the header from `snapshot.session`
 *   (used when restoring a stored conversation variant) instead of keeping the
 *   current artifact's header bytes.
 * @returns {{ compression: string, bytes: Buffer }}
 */
export function rewriteSessionArtifact({ filePath, snapshot, events, originalBytes, useSnapshotHeader = false }) {
  const compression = compressionOf(filePath)
  const original = originalBytes ?? fs.readFileSync(filePath)
  let headerLine
  let headerFrame
  if (compression === 'zstd') {
    const scan = scanZstdFrames(original)
    if (scan.frames.length === 0) throw new Error('session artifact has no header frame')
    if (scan.tornStart !== undefined) throw new Error('session artifact has a torn Zstandard tail')
    headerFrame = Buffer.from(original.subarray(scan.frames[0].start, scan.frames[0].end))
    headerLine = decompressFrame(headerFrame).toString('utf8')
  } else {
    const end = original.indexOf(0x0a)
    if (end < 0) throw new Error('session artifact has no header line')
    headerLine = original.subarray(0, end + 1).toString('utf8')
  }
  if (!headerLine.endsWith('\n')) throw new Error('session artifact header is incomplete')

  const inherited = snapshot.inheritedEventCount ?? 0
  if (useSnapshotHeader) {
    // SessionHeader snapshots omit the artifact's `type: "session"` envelope;
    // restore it so persistence still recognises the rewritten artifact.
    const header = { type: 'session', ...snapshot.session }
    if (header.isSeeded === true && events.length < inherited) {
      header.isSeeded = false
      delete header.parentSession
      delete header.origin
    }
    headerLine = `${JSON.stringify(header)}\n`
    if (compression === 'zstd') headerFrame = compressFrame(headerLine)
  }
  if (snapshot.session.isSeeded === true && events.length < inherited) {
    const header = JSON.parse(headerLine)
    header.isSeeded = false
    delete header.parentSession
    delete header.origin
    headerLine = `${JSON.stringify(header)}\n`
    if (compression === 'zstd') headerFrame = compressFrame(headerLine)
  }

  const body = events.length === 0
    ? ''
    : `${events.map(event => JSON.stringify(event)).join('\n')}\n`
  let content
  if (compression === 'zstd') {
    const bodyFrame = body === '' ? Buffer.alloc(0) : compressFrame(body)
    content = Buffer.concat([headerFrame, bodyFrame])
  } else {
    content = Buffer.from(`${headerLine}${body}`, 'utf8')
  }
  writeFileAtomic(filePath, content)
  return { compression, bytes: content }
}

/** Decode a rewritten artifact back into its header line and event rows (for verification). */
export function readSessionArtifactRows(filePath) {
  const compression = compressionOf(filePath)
  const bytes = fs.readFileSync(filePath)
  if (compression === 'none') {
    const lines = bytes.toString('utf8').split('\n').filter(Boolean)
    return { header: JSON.parse(lines[0]), events: lines.slice(1).map(line => JSON.parse(line)) }
  }
  const scan = scanZstdFrames(bytes)
  if (scan.tornStart !== undefined) throw new Error('torn Zstandard artifact')
  const chunks = scan.frames.map(frame => decompressFrame(bytes.subarray(frame.start, frame.end)).toString('utf8'))
  const lines = chunks.join('').split('\n').filter(Boolean)
  return { header: JSON.parse(lines[0]), events: lines.slice(1).map(line => JSON.parse(line)) }
}

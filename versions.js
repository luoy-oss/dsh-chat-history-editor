/**
 * Conversation-variant archive for in-place history editing.
 *
 * Every edit keeps the previous full conversation as a sibling variant and
 * records the edited message as a new variant. Switching variants rewrites
 * the same Session artifact with the chosen snapshot, so users can page
 * between conversations without creating new Sessions or branches in the
 * sidebar.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { randomUUID } from 'node:crypto'
import { writeFileAtomic } from './rewrite.js'

export function defaultVersionDir(env = process.env) {
  const home = env.DSH_HOME && env.DSH_HOME.trim() !== ''
    ? path.resolve(env.DSH_HOME)
    : path.join(os.homedir(), '.dsh')
  return path.join(home, 'chat-history-editor', 'versions')
}

function anchorIds(snapshot) {
  const ids = new Set()
  const events = Array.isArray(snapshot?.events) ? snapshot.events : []
  for (const event of events) {
    if (!event || event.type !== 'user/message' || event.surfaceOp !== 'append') continue
    const data = event.data
    if (!data || typeof data.id !== 'string' || data.id === '') continue
    if (!data.source || data.source.kind !== 'user') continue
    ids.add(data.id)
  }
  return ids
}

function snapshotPayload(snapshot) {
  if (!snapshot || typeof snapshot !== 'object' || !snapshot.session || !Array.isArray(snapshot.events)) {
    throw new Error('cannot save an invalid session snapshot')
  }
  return {
    version: 1,
    session: snapshot.session,
    inheritedEventCount: snapshot.inheritedEventCount ?? 0,
    events: snapshot.events,
  }
}

export class VersionStore {
  constructor({ dir, now = Date.now }) {
    this.dir = dir ?? defaultVersionDir()
    this.now = now
  }

  sessionDir(sessionId) {
    const safe = String(sessionId).replace(/[^a-zA-Z0-9._-]/g, '_')
    return path.join(this.dir, safe)
  }

  indexPath(sessionId) {
    return path.join(this.sessionDir(sessionId), 'index.json')
  }

  snapshotPath(sessionId, variantId) {
    return path.join(this.sessionDir(sessionId), `${variantId}.json.zst`)
  }

  rawSnapshotPath(sessionId, variantId) {
    return path.join(this.sessionDir(sessionId), `${variantId}.session`)
  }

  readIndex(sessionId) {
    let text
    try {
      text = fs.readFileSync(this.indexPath(sessionId), 'utf8')
    } catch (error) {
      if (error && error.code === 'ENOENT') {
        return { version: 1, sessionId, updatedAt: this.now(), groups: [] }
      }
      throw error
    }
    const index = JSON.parse(text)
    if (!index || index.version !== 1 || !Array.isArray(index.groups)) {
      throw new Error(`invalid conversation-version index for session ${sessionId}`)
    }
    return index
  }

  writeIndex(sessionId, index) {
    fs.mkdirSync(this.sessionDir(sessionId), { recursive: true })
    writeFileAtomic(this.indexPath(sessionId), Buffer.from(JSON.stringify(index), 'utf8'))
  }

  writeSnapshot(sessionId, variantId, snapshot) {
    fs.mkdirSync(this.sessionDir(sessionId), { recursive: true })
    const payload = { ...snapshotPayload(snapshot), savedAt: this.now() }
    const compressed = zlib.zstdCompressSync(Buffer.from(JSON.stringify(payload), 'utf8'), {
      params: { [zlib.constants.ZSTD_c_checksumFlag]: 1 },
    })
    writeFileAtomic(this.snapshotPath(sessionId, variantId), compressed)
  }

  readSnapshot(sessionId, variantId) {
    const compressed = fs.readFileSync(this.snapshotPath(sessionId, variantId))
    const payload = JSON.parse(zlib.zstdDecompressSync(compressed).toString('utf8'))
    if (!payload || payload.version !== 1 || !payload.session || !Array.isArray(payload.events)) {
      throw new Error('invalid stored conversation snapshot')
    }
    return {
      session: payload.session,
      inheritedEventCount: payload.inheritedEventCount ?? 0,
      events: payload.events,
    }
  }

  removeSnapshot(sessionId, variantId) {
    for (const file of [this.rawSnapshotPath(sessionId, variantId), this.snapshotPath(sessionId, variantId)]) {
      try {
        fs.unlinkSync(file)
      } catch (error) {
        if (!error || error.code !== 'ENOENT') throw error
      }
    }
  }

  /** Save the current session artifact bytes directly for one variant. */
  saveVariantRaw(sessionId, groupId, variantId, bytes) {
    const index = this.readIndex(sessionId)
    const group = index.groups.find(candidate => candidate.id === groupId)
    if (group === undefined) return false
    const variant = group.variants.find(candidate => candidate.id === variantId)
    if (variant === undefined) return false
    fs.mkdirSync(this.sessionDir(sessionId), { recursive: true })
    writeFileAtomic(this.rawSnapshotPath(sessionId, variantId), bytes)
    variant.hasSnapshot = true
    variant.savedAt = this.now()
    variant.snapshotFormat = 'raw'
    index.updatedAt = this.now()
    this.writeIndex(sessionId, index)
    return true
  }

  hasVariant(sessionId, groupId, variantId) {
    const index = this.readIndex(sessionId)
    const group = index.groups.find(candidate => candidate.id === groupId)
    return group !== undefined && group.variants.some(candidate => candidate.id === variantId)
  }

  /**
   * Save the current full conversation into every existing variant whose
   * anchor message is present in it. This keeps later replies and messages
   * attached to the variant the user is currently viewing.
   */
  captureCurrent(sessionId, snapshot, { excludeVariantIds = [] } = {}) {
    const index = this.readIndex(sessionId)
    const ids = anchorIds(snapshot)
    const excluded = new Set(excludeVariantIds)
    let changed = false
    for (const group of index.groups) {
      for (const variant of group.variants) {
        if (excluded.has(variant.id) || !ids.has(variant.messageId)) continue
        this.writeSnapshot(sessionId, variant.id, snapshot)
        variant.hasSnapshot = true
        variant.savedAt = this.now()
        changed = true
      }
    }
    if (changed) {
      index.updatedAt = this.now()
      this.writeIndex(sessionId, index)
    }
    return changed
  }

  /**
   * Register one edit before the Session is rewritten. Existing variants
   * present in the pre-edit snapshot are captured first, then a new sibling
   * variant is added for the edited message. The returned record lets the
   * caller roll back the new variant if the rewrite fails.
   */
  recordEditStart(sessionId, { targetMessageId, newMessageId, snapshotBefore, text, attachments }) {
    const index = this.readIndex(sessionId)
    const ids = anchorIds(snapshotBefore)
    const captured = new Set()
    for (const group of index.groups) {
      for (const variant of group.variants) {
        if (!ids.has(variant.messageId)) continue
        this.writeSnapshot(sessionId, variant.id, snapshotBefore)
        variant.hasSnapshot = true
        variant.savedAt = this.now()
        captured.add(variant.id)
      }
    }
    let group = index.groups.find(candidate => candidate.variants.some(variant => variant.messageId === targetMessageId))
    let createdGroup = false
    let oldVariant
    if (group === undefined) {
      group = { id: randomUUID(), createdAt: this.now(), variants: [] }
      index.groups.push(group)
      createdGroup = true
      oldVariant = {
        id: randomUUID(),
        messageId: targetMessageId,
        createdAt: this.now(),
        hasSnapshot: true,
        savedAt: this.now(),
      }
      group.variants.push(oldVariant)
    } else {
      oldVariant = group.variants.find(variant => variant.messageId === targetMessageId)
    }
    if (!captured.has(oldVariant.id)) this.writeSnapshot(sessionId, oldVariant.id, snapshotBefore)
    oldVariant.hasSnapshot = true
    oldVariant.savedAt = this.now()
    const newVariant = {
      id: randomUUID(),
      messageId: newMessageId,
      createdAt: this.now(),
      hasSnapshot: false,
      ...(typeof text === 'string' && text !== '' ? { text } : {}),
      ...(Array.isArray(attachments) && attachments.length > 0 ? { attachments } : {}),
    }
    group.variants.push(newVariant)
    index.updatedAt = this.now()
    this.writeIndex(sessionId, index)
    return {
      groupId: group.id,
      variantId: newVariant.id,
      oldVariantId: oldVariant.id,
      createdGroup,
    }
  }

  /**
   * Register one edit without copying snapshots yet. The caller saves the
   * pre-edit artifact bytes for `oldVariantId` after the previous writer has
   * drained, so editing does not re-compress every visible variant.
   */
  registerEditStart(sessionId, { targetMessageId, newMessageId, text, attachments }) {
    const index = this.readIndex(sessionId)
    let group = index.groups.find(candidate => candidate.variants.some(variant => variant.messageId === targetMessageId))
    let createdGroup = false
    let oldVariant
    if (group === undefined) {
      group = { id: randomUUID(), createdAt: this.now(), variants: [] }
      index.groups.push(group)
      createdGroup = true
      oldVariant = {
        id: randomUUID(),
        messageId: targetMessageId,
        createdAt: this.now(),
        hasSnapshot: false,
      }
      group.variants.push(oldVariant)
    } else {
      oldVariant = group.variants.find(variant => variant.messageId === targetMessageId)
    }
    const newVariant = {
      id: randomUUID(),
      messageId: newMessageId,
      createdAt: this.now(),
      hasSnapshot: false,
      ...(typeof text === 'string' && text !== '' ? { text } : {}),
      ...(Array.isArray(attachments) && attachments.length > 0 ? { attachments } : {}),
    }
    group.variants.push(newVariant)
    index.updatedAt = this.now()
    this.writeIndex(sessionId, index)
    return {
      groupId: group.id,
      variantId: newVariant.id,
      oldVariantId: oldVariant.id,
      createdGroup,
    }
  }

  cancelEditStart(sessionId, record) {
    if (!record) return
    const index = this.readIndex(sessionId)
    const group = index.groups.find(candidate => candidate.id === record.groupId)
    if (group === undefined) return
    group.variants = group.variants.filter(variant => variant.id !== record.variantId)
    if (group.variants.length === 0 || (record.createdGroup && group.variants.length <= 1)) {
      index.groups = index.groups.filter(candidate => candidate.id !== record.groupId)
    }
    index.updatedAt = this.now()
    this.writeIndex(sessionId, index)
    this.removeSnapshot(sessionId, record.variantId)
    if (record.createdGroup) this.removeSnapshot(sessionId, record.oldVariantId)
  }

  listVersions(sessionId) {
    const index = this.readIndex(sessionId)
    return index.groups
      .filter(group => group.variants.length > 1)
      .map(group => ({
        id: group.id,
        createdAt: group.createdAt,
        variants: group.variants.map((variant, index) => ({
          id: variant.id,
          messageId: variant.messageId,
          index,
          count: group.variants.length,
          createdAt: variant.createdAt,
          hasSnapshot: variant.hasSnapshot === true,
          text: typeof variant.text === 'string' ? variant.text : '',
          attachments: Array.isArray(variant.attachments) ? variant.attachments : [],
        })),
      }))
  }

  readTarget(sessionId, groupId, variantId) {
    const index = this.readIndex(sessionId)
    const group = index.groups.find(candidate => candidate.id === groupId)
    if (group === undefined) return { error: 'not-found' }
    const variantIndex = group.variants.findIndex(candidate => candidate.id === variantId)
    if (variantIndex < 0) return { error: 'not-found' }
    const variant = group.variants[variantIndex]
    try {
      const bytes = fs.readFileSync(this.rawSnapshotPath(sessionId, variantId))
      return {
        group,
        variant,
        index: variantIndex,
        count: group.variants.length,
        snapshot: { kind: 'raw', bytes },
      }
    } catch (error) {
      if (!error || error.code !== 'ENOENT') throw error
    }
    let snapshot
    try {
      snapshot = this.readSnapshot(sessionId, variantId)
    } catch (error) {
      if (error && error.code === 'ENOENT') return { error: 'not-found' }
      throw error
    }
    return {
      group,
      variant,
        index: variantIndex,
        count: group.variants.length,
        snapshot: { kind: 'json', ...snapshot },
      }
  }
}

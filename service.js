/**
 * Host-side in-place message editing.
 *
 * Editing a sent user message rewrites the same Session in place: the live
 * agent is stopped and released, the persisted log is truncated immediately
 * before that message, the Session is resumed under the same identity, and the
 * edited message (with its original attachments) is sent as the next turn.
 * No fork or second Session is created.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { rewriteSessionArtifact, writeFileAtomic } from './rewrite.js'
import { VersionStore, defaultVersionDir } from './versions.js'

function defaultBackupDir(env = process.env) {
  const home = env.DSH_HOME && env.DSH_HOME.trim() !== ''
    ? path.resolve(env.DSH_HOME)
    : path.join(os.homedir(), '.dsh')
  return path.join(home, 'chat-history-editor', 'backups')
}

function extractMessageText(content) {
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const block of content) {
    if (block && block.type === 'text' && typeof block.text === 'string') parts.push(block.text)
  }
  return parts.join('')
}

function attachmentInfo(content) {
  if (!Array.isArray(content)) return []
  const result = []
  for (const block of content) {
    if (!block || typeof block !== 'object' || block.type === 'text') continue
    const name = block.attachment && typeof block.attachment.name === 'string' && block.attachment.name !== ''
      ? block.attachment.name
      : block.type
    result.push({ type: String(block.type), name })
  }
  return result
}

function describeAttachments(content) {
  if (!Array.isArray(content)) return []
  const result = []
  let index = 0
  for (const block of content) {
    if (!block || typeof block !== 'object' || block.type === 'text') continue
    const name = block.attachment && typeof block.attachment.name === 'string' && block.attachment.name !== ''
      ? block.attachment.name
      : String(block.type)
    result.push({
      index,
      type: String(block.type),
      name,
      ...(block.attachment && typeof block.attachment === 'object' ? { attachment: block.attachment } : {}),
    })
    index += 1
  }
  return result
}

function parseComposerContent(content) {
  if (!Array.isArray(content)) return null
  const textParts = []
  const attachmentParts = []
  for (const part of content) {
    if (!part || typeof part !== 'object') return null
    if (part.type === 'text') {
      if (typeof part.text !== 'string') return null
      textParts.push(part.text)
    } else if (part.type === 'image' || part.type === 'file') {
      attachmentParts.push(part)
    } else {
      return null
    }
  }
  return { text: textParts.join(''), attachmentParts }
}

function buildEditedContent(originalContent, text, admittedNewBlocks, removedAttachmentIndexes = new Set()) {
  const blocks = []
  if (text !== '') blocks.push({ type: 'text', text })
  let attachmentIndex = 0
  for (const block of Array.isArray(originalContent) ? originalContent : []) {
    if (!block || typeof block !== 'object' || block.type === 'text') continue
    if (!removedAttachmentIndexes.has(attachmentIndex)) blocks.push(block)
    attachmentIndex += 1
  }
  for (const block of admittedNewBlocks) blocks.push(block)
  return blocks
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value
  Object.freeze(value)
  for (const key of Object.keys(value)) deepFreeze(value[key])
  return value
}

function isHumanAppendUserEvent(event) {
  if (!event || event.type !== 'user/message' || event.surfaceOp !== 'append') return false
  const data = event.data
  return Boolean(data && data.source && data.source.kind === 'user' && typeof data.id === 'string' && data.id !== '')
}

function findTargetMessage(events, messageId) {
  for (let index = events.length - 1; index >= 0; index--) {
    const event = events[index]
    if (!isHumanAppendUserEvent(event)) continue
    if (event.data.id === messageId) return { event, index }
  }
  return undefined
}

/** Locate the `turn/start` that owns the target event. */
function targetTurnStartIndex(events, targetIndex) {
  for (let index = targetIndex; index >= 0; index--) {
    const type = events[index].type
    if (type === 'turn/start') return index
    if (type === 'turn/end') return -1
  }
  return -1
}

/** A synthetic turn the editor itself left behind earlier: interrupted with no visible content. */
function isEmptyInterruptedTurn(events, startIndex, endIndex) {
  const end = events[endIndex]
  const reason = end?.type === 'turn/end' ? end.data?.reason?.kind : undefined
  if (reason !== 'interrupted') return false
  for (let index = startIndex + 1; index < endIndex; index++) {
    const type = events[index].type
    if (type === 'user/message' || type === 'assistant/message' || type === 'tool/call' || type === 'tool/result') {
      return false
    }
  }
  return true
}

function findTurnStartBefore(events, endIndex) {
  for (let index = endIndex - 1; index >= 0; index--) {
    if (events[index].type === 'turn/start') return index
  }
  return -1
}

/**
 * Choose a balanced prefix boundary for an in-place edit.
 *
 * The cut belongs immediately before the target message's turn (or before
 * queued inbox input appended after the previous turn), so resuming never sees
 * an open turn that would be closed with a synthetic "interrupted" marker.
 * Consecutive empty interrupted turns left by older versions of this editor
 * are skipped so the visible history stays clean.
 */
function chooseEditBoundary(events, targetIndex, targetId) {
  const turnStartIndex = targetTurnStartIndex(events, targetIndex)
  if (turnStartIndex < 0) return -1
  let boundary = events[turnStartIndex].seq - 1

  // Skip consecutive empty interrupted turns immediately before the target turn.
  let searchBefore = turnStartIndex
  while (true) {
    let endIndex = -1
    for (let index = searchBefore - 1; index >= 0; index--) {
      if (events[index].type === 'turn/end') { endIndex = index; break }
    }
    if (endIndex < 0) break
    const startIndex = findTurnStartBefore(events, endIndex)
    if (startIndex < 0) break
    if (!isEmptyInterruptedTurn(events, startIndex, endIndex)) break
    boundary = events[startIndex].seq - 1
    searchBefore = startIndex
  }

  // When the target prompt was queued after the previous turn already ended,
  // leave its inbox insertion out of the retained prefix so no stale pending
  // copy is restored. Queued-while-running prompts stay inside the previous
  // turn and are cleared from the restored inbox instead.
  let insertIndex = -1
  for (let index = targetIndex - 1; index >= 0; index--) {
    const event = events[index]
    if (event.type !== 'agent/inbox/spliced') continue
    const inserted = event.data?.inserted
    if (Array.isArray(inserted) && inserted.some(message => message && message.id === targetId)) {
      insertIndex = index
      break
    }
  }
  if (insertIndex >= 0) {
    const insertSeq = events[insertIndex].seq
    let lastTurnEndSeq = -1
    for (let index = turnStartIndex - 1; index >= 0; index--) {
      if (events[index].type === 'turn/end') { lastTurnEndSeq = events[index].seq; break }
    }
    if (insertSeq > lastTurnEndSeq && insertSeq <= boundary) boundary = insertSeq - 1
  }

  // Final safety net: never leave an open turn in the retained prefix.
  if (boundary >= 0) {
    let open = false
    for (let index = 0; index <= boundary; index++) {
      const type = events[index].type
      if (type === 'turn/start') open = true
      else if (type === 'turn/end') open = false
    }
    if (open) {
      let lastEnd = -1
      for (let index = boundary; index >= 0; index--) {
        if (events[index].type === 'turn/end') { lastEnd = index; break }
      }
      boundary = lastEnd >= 0 ? events[lastEnd].seq : -1
    }
  }
  return boundary
}

function failure(code, message) {
  return { ok: false, code, message }
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

function isSupportedArtifactPath(filePath) {
  return typeof filePath === 'string' && (filePath.endsWith('.zstd') || filePath.endsWith('.jsonl'))
}

export class HistoryEditService {
  constructor(ctx, options = {}) {
    this.ctx = ctx
    this.now = options.now ?? Date.now
    this.backupDir = options.backupDir ?? defaultBackupDir()
    this.versionDir = options.versionDir ?? defaultVersionDir()
    this.maxBackups = options.maxBackups ?? 5
    this.versionStore = new VersionStore({ dir: this.versionDir, now: () => this.now() })
    this.queue = Promise.resolve()
    // Gateway discovers this visible binding on a plain provided Service.
    this.typertRemote = Object.freeze({
      service: this,
      serviceKey: 'chatHistoryEditor',
      namespace: 'chatHistoryEditor',
    })
  }

  dispose() {}

  enqueue(task) {
    const run = this.queue.then(task, task)
    this.queue = run.then(() => undefined, () => undefined)
    return run
  }

  async describe(request) {
    const sessionId = request?.sessionId
    const messageId = request?.messageId
    if (typeof sessionId !== 'string' || sessionId === ''
      || typeof messageId !== 'string' || messageId === '') {
      return failure('bad-request', 'sessionId and messageId are required')
    }
    let snapshot
    try {
      snapshot = await this.ctx.sessionQuery.readSession(sessionId)
    } catch (error) {
      return failure('not-found', messageOf(error))
    }
    const found = findTargetMessage(snapshot.events, messageId)
    if (!found) return failure('not-found', `message ${messageId} was not found in session ${sessionId}`)
    const event = found.event
    const attachments = describeAttachments(event.data.content)
    return {
      ok: true,
      value: {
        messageId,
        seq: event.seq,
        text: extractMessageText(event.data.content),
        attachments,
        textOnly: attachments.length === 0,
      },
    }
  }

  edit(request) {
    return this.enqueue(() => this.doEdit(request))
  }

  versions(request) {
    return this.enqueue(() => this.doVersions(request))
  }

  switchVersion(request) {
    return this.enqueue(() => this.doSwitchVersion(request))
  }

  async doVersions(request) {
    const sessionId = request?.sessionId
    if (typeof sessionId !== 'string' || sessionId === '') {
      return failure('bad-request', 'sessionId is required')
    }
    try {
      return {
        ok: true,
        sessionId,
        groups: this.versionStore.listVersions(sessionId),
      }
    } catch (error) {
      return failure('version-failed', messageOf(error))
    }
  }

  async doEdit(request) {
    const sessionId = request?.sessionId
    const messageId = request?.messageId
    if (typeof sessionId !== 'string' || sessionId === ''
      || typeof messageId !== 'string' || messageId === '') {
      return failure('bad-request', 'sessionId and messageId are required')
    }
    let parsed = Array.isArray(request?.content) ? parseComposerContent(request.content) : null
    if (parsed === null && typeof request?.text === 'string') {
      parsed = { text: request.text, attachmentParts: [] }
    }
    if (parsed === null) return failure('bad-request', 'content must be an array of prompt parts')
    const text = parsed.text
    let snapshot
    try {
      snapshot = await this.ctx.sessionQuery.readSession(sessionId)
    } catch (error) {
      return failure('not-found', messageOf(error))
    }
    if (snapshot.session.origin === 'subagent') {
      return failure('unsupported', 'subagent Sessions cannot be edited in place')
    }
    const target = findTargetMessage(snapshot.events, messageId)
    if (!target) return failure('not-found', `message ${messageId} was not found in session ${sessionId}`)
    const originalContent = target.event.data.content
    const originalText = extractMessageText(originalContent)
    const originalAttachments = Array.isArray(originalContent)
      ? originalContent.filter(block => block && typeof block === 'object' && block.type !== 'text')
      : []
    const removedAttachmentIndexes = new Set()
    if (request.removedAttachmentIndexes !== undefined) {
      if (!Array.isArray(request.removedAttachmentIndexes)) {
        return failure('bad-request', 'removedAttachmentIndexes must be an array')
      }
      for (const index of request.removedAttachmentIndexes) {
        if (!Number.isInteger(index) || index < 0 || index >= originalAttachments.length) {
          return failure('bad-request', 'removedAttachmentIndexes contains an invalid attachment index')
        }
        removedAttachmentIndexes.add(index)
      }
    }
    const keptOriginalAttachments = originalAttachments.filter((_, index) => !removedAttachmentIndexes.has(index))
    const unchanged = originalText === text
      && parsed.attachmentParts.length === 0
      && removedAttachmentIndexes.size === 0
    if (text.trim() === '' && keptOriginalAttachments.length === 0 && parsed.attachmentParts.length === 0) {
      return failure('empty', 'the edited message cannot be empty')
    }

    const agents = this.ctx.get('agents')
    const sessions = this.ctx.get('sessions')
    const liveAgent = agents && typeof agents.get === 'function' ? agents.get(sessionId) : undefined
    const liveSession = sessions && typeof sessions.get === 'function' ? sessions.get(sessionId) : undefined
    if (liveSession !== undefined && liveAgent === undefined) {
      return failure('session-busy', 'this session is live without an editable agent')
    }

    let newBlocks = []
    if (parsed.attachmentParts.length > 0) {
      const attachments = this.ctx.get('attachments')
      const fileUploads = this.ctx.get('fileUploads')
      if (attachments === undefined || typeof attachments.admitPromptContent !== 'function') {
        return failure('attachment-invalid', 'the attachment service is unavailable')
      }
      const admissionParts = []
      for (const part of parsed.attachmentParts) {
        if (part.type === 'file') {
          if (typeof part.receiptId !== 'string' || part.receiptId === ''
            || liveAgent === undefined || fileUploads === undefined || typeof fileUploads.resolve !== 'function') {
            return failure('attachment-invalid', 'uploaded file is not available for this session')
          }
          const staged = fileUploads.resolve(liveAgent, part.receiptId)
          if (staged === undefined) {
            return failure('attachment-invalid', 'uploaded file is no longer available for this session')
          }
          admissionParts.push(staged)
        } else {
          if (typeof part.mediaType !== 'string' || typeof part.data !== 'string') {
            return failure('bad-request', 'invalid image attachment part')
          }
          admissionParts.push({
            type: 'image',
            mediaType: part.mediaType,
            data: part.data,
            ...(typeof part.name === 'string' && part.name !== '' ? { name: part.name } : {}),
          })
        }
      }
      if (admissionParts.some(part => part.type === 'image') && liveAgent !== undefined) {
        try {
          const selection = liveAgent.model?.current?.()
          const llm = this.ctx.get('llm')
          if (selection && llm && typeof llm.resolveModelInfo === 'function') {
            const info = await llm.resolveModelInfo(selection.provider, selection.model)
            if (info && Array.isArray(info.inputModalities) && !info.inputModalities.includes('image')) {
              return failure('attachment-invalid', `model "${selection.model}" does not support image input`)
            }
          }
        } catch {
          /* Let attachment admission report any concrete validation failure. */
        }
      }
      try {
        const admitted = await attachments.admitPromptContent(admissionParts)
        newBlocks = admitted.filter(block => block && block.type !== 'text')
      } catch (error) {
        return failure('attachment-invalid', messageOf(error))
      }
    }

    const content = unchanged && Array.isArray(originalContent)
      ? structuredClone(originalContent)
      : buildEditedContent(originalContent, text, newBlocks, removedAttachmentIndexes)
    const boundary = chooseEditBoundary(snapshot.events, target.index, messageId)
    const nextEvents = boundary >= 0 ? snapshot.events.slice(0, boundary + 1) : []
    const persistence = this.ctx.get('sessionPersistence')
    if (!persistence) return failure('unsupported', 'session persistence is unavailable')

    let preStat
    try { preStat = await persistence.stat(sessionId) } catch { /* Rechecked after disposal. */ }
    const prePath = preStat?.location?.path
    if (prePath !== undefined && !isSupportedArtifactPath(prePath)) {
      return failure('unsupported', 'this session storage format cannot be rewritten in place')
    }

    let backupFile
    try {
      backupFile = this.saveBackup(snapshot)
    } catch (error) {
      return failure('backup-failed', messageOf(error))
    }

    const newMessageId = randomUUID()
    let versionRecord
    try {
      versionRecord = this.versionStore.registerEditStart(sessionId, {
        targetMessageId: messageId,
        newMessageId,
        text,
        attachments: attachmentInfo(content),
      })
    } catch (error) {
      return failure('version-failed', messageOf(error))
    }
    const rollbackVersion = () => {
      if (!versionRecord) return
      try {
        this.versionStore.cancelEditStart(sessionId, versionRecord)
      } catch (error) {
        this.ctx.logger?.warn?.(`chat-history-editor: could not roll back the conversation variant: ${messageOf(error)}`)
      }
      versionRecord = undefined
    }

    if (liveAgent !== undefined) {
      try {
        await this.disposeLiveAgent(sessionId)
      } catch (error) {
        rollbackVersion()
        return failure('dispose-failed', messageOf(error))
      }
    }
    try {
      await this.waitForSessionWriter(sessionId, persistence)
    } catch (error) {
      await this.resumeBestEffort(sessionId)
      rollbackVersion()
      return failure('dispose-failed', messageOf(error))
    }

    let stat
    try { stat = await persistence.stat(sessionId) } catch { /* Fall back to the pre-disposal location. */ }
    const filePath = stat?.location?.path ?? prePath
    if (!isSupportedArtifactPath(filePath)) {
      await this.resumeBestEffort(sessionId)
      rollbackVersion()
      return failure('unsupported', 'session storage location is unavailable')
    }

    let originalBytes
    try {
      originalBytes = fs.readFileSync(filePath)
    } catch (error) {
      await this.resumeBestEffort(sessionId)
      rollbackVersion()
      return failure('rewrite-failed', messageOf(error))
    }
    try {
      const saved = this.versionStore.saveVariantRaw(
        sessionId,
        versionRecord.groupId,
        versionRecord.oldVariantId,
        originalBytes,
      )
      if (!saved) throw new Error('the previous conversation variant could not be saved')
    } catch (error) {
      await this.resumeBestEffort(sessionId)
      rollbackVersion()
      return failure('version-failed', messageOf(error))
    }
    try {
      rewriteSessionArtifact({ filePath, snapshot, events: nextEvents, originalBytes })
    } catch (error) {
      try { writeFileAtomic(filePath, originalBytes) } catch { /* The rewrite may not have replaced the file. */ }
      await this.resumeBestEffort(sessionId)
      rollbackVersion()
      return failure('rewrite-failed', messageOf(error))
    }

    let resumed
    try {
      resumed = await this.ctx.sessionController.resolveAgent(sessionId)
    } catch (error) {
      resumed = { error }
    }
    if (!resumed || resumed.error !== undefined || !resumed.agent) {
      const reason = messageOf(resumed?.error ?? 'the session could not be resumed after rewriting')
      try { writeFileAtomic(filePath, originalBytes) } catch (error) {
        this.ctx.logger?.warn?.(`chat-history-editor: could not restore the original session artifact: ${messageOf(error)}`)
      }
      await this.resumeBestEffort(sessionId)
      rollbackVersion()
      return failure('resume-failed', reason)
    }

    const agent = resumed.agent
    try {
      const hasPending = (agent.inbox?.nextTurn?.length ?? 0) > 0 || (agent.inbox?.nextStep?.length ?? 0) > 0
      if (hasPending && typeof agent.inbox.clear === 'function') agent.inbox.clear()
    } catch (error) {
      this.ctx.logger?.warn?.(`chat-history-editor: could not clear restored pending input: ${messageOf(error)}`)
    }

    const message = deepFreeze({
      id: newMessageId,
      role: 'user',
      content,
      source: {
        kind: 'user',
        rpcId: typeof request.requestId === 'string' && request.requestId !== '' ? request.requestId : randomUUID(),
        ...(typeof request.clientTimeZone === 'string' && request.clientTimeZone !== ''
          ? { clientTimeZone: request.clientTimeZone }
          : {}),
      },
    })
    try {
      agent.followup(message)
    } catch (error) {
      rollbackVersion()
      return failure('prompt-failed', messageOf(error))
    }
    return {
      ok: true,
      inPlace: true,
      sessionId,
      messageId: newMessageId,
      backupFile: path.basename(backupFile),
      ...(versionRecord ? { versionGroupId: versionRecord.groupId, versionVariantId: versionRecord.variantId } : {}),
      ...(unchanged ? { unchanged: true } : {}),
    }
  }

  async doSwitchVersion(request) {
    const sessionId = request?.sessionId
    const groupId = request?.groupId
    const targetVariantId = request?.targetVariantId
    const fromVariantId = request?.fromVariantId
    if (typeof sessionId !== 'string' || sessionId === ''
      || typeof groupId !== 'string' || groupId === ''
      || typeof targetVariantId !== 'string' || targetVariantId === ''
      || typeof fromVariantId !== 'string' || fromVariantId === '') {
      return failure('bad-request', 'sessionId, groupId, fromVariantId and targetVariantId are required')
    }
    if (fromVariantId === targetVariantId) {
      return failure('bad-request', 'the selected version is already active')
    }

    const agents = this.ctx.get('agents')
    const sessions = this.ctx.get('sessions')
    const liveAgent = agents && typeof agents.get === 'function' ? agents.get(sessionId) : undefined
    const liveSession = sessions && typeof sessions.get === 'function' ? sessions.get(sessionId) : undefined
    if (liveSession !== undefined && liveAgent === undefined) {
      return failure('session-busy', 'this session is live without an editable agent')
    }
    if (liveAgent !== undefined && liveAgent.status === 'running') {
      return failure('session-running', 'wait for the current response to finish before switching versions')
    }

    const persistence = this.ctx.get('sessionPersistence')
    if (!persistence) return failure('unsupported', 'session persistence is unavailable')
    let preStat
    try { preStat = await persistence.stat(sessionId) } catch { /* Rechecked after writer release. */ }
    if (preStat === undefined) return failure('not-found', 'the session is no longer stored')
    if (preStat.header?.origin === 'subagent') {
      return failure('unsupported', 'subagent Sessions cannot be switched')
    }
    const prePath = preStat.location?.path
    if (prePath !== undefined && !isSupportedArtifactPath(prePath)) {
      return failure('unsupported', 'this session storage format cannot be rewritten in place')
    }

    let target
    let fromExists = false
    try {
      target = this.versionStore.readTarget(sessionId, groupId, targetVariantId)
      if (target.error !== 'not-found') {
        fromExists = this.versionStore.hasVariant(sessionId, groupId, fromVariantId)
      }
    } catch (error) {
      return failure('version-failed', messageOf(error))
    }
    if (target.error === 'not-found') {
      return failure('version-not-found', 'the requested conversation version was not found')
    }
    if (!fromExists) {
      return failure('version-not-found', 'the current conversation version was not found')
    }

    if (liveAgent !== undefined) {
      try {
        await this.disposeLiveAgent(sessionId)
      } catch (error) {
        return failure('dispose-failed', messageOf(error))
      }
    }
    try {
      await this.waitForSessionWriter(sessionId, persistence)
    } catch (error) {
      await this.resumeBestEffort(sessionId)
      return failure('dispose-failed', messageOf(error))
    }

    let stat
    try { stat = await persistence.stat(sessionId) } catch { /* Fall back to the pre-disposal location. */ }
    const filePath = stat?.location?.path ?? prePath
    if (!isSupportedArtifactPath(filePath)) {
      await this.resumeBestEffort(sessionId)
      return failure('unsupported', 'session storage location is unavailable')
    }

    let originalBytes
    try {
      originalBytes = fs.readFileSync(filePath)
    } catch (error) {
      await this.resumeBestEffort(sessionId)
      return failure('rewrite-failed', messageOf(error))
    }

    // Save the currently visible branch with one binary artifact copy instead
    // of JSON-stringifying and compressing every visible group variant.
    try {
      const saved = this.versionStore.saveVariantRaw(sessionId, groupId, fromVariantId, originalBytes)
      if (!saved) throw new Error('the current conversation variant could not be saved')
    } catch (error) {
      await this.resumeBestEffort(sessionId)
      return failure('version-failed', messageOf(error))
    }

    try {
      if (target.snapshot.kind === 'raw') {
        writeFileAtomic(filePath, target.snapshot.bytes)
      } else {
        const legacy = target.snapshot
        const rewritten = rewriteSessionArtifact({
          filePath,
          snapshot: {
            session: legacy.session,
            inheritedEventCount: legacy.inheritedEventCount,
            events: legacy.events,
          },
          events: legacy.events,
          originalBytes,
          useSnapshotHeader: true,
        })
        try {
          this.versionStore.saveVariantRaw(sessionId, groupId, targetVariantId, rewritten.bytes)
        } catch (error) {
          this.ctx.logger?.warn?.(`chat-history-editor: could not cache the restored version: ${messageOf(error)}`)
        }
      }
    } catch (error) {
      try { writeFileAtomic(filePath, originalBytes) } catch { /* The rewrite may not have replaced the file. */ }
      await this.resumeBestEffort(sessionId)
      return failure('rewrite-failed', messageOf(error))
    }

    let resumed
    try {
      resumed = await this.ctx.sessionController.resolveAgent(sessionId)
    } catch (error) {
      resumed = { error }
    }
    if (!resumed || resumed.error !== undefined || !resumed.agent) {
      const reason = messageOf(resumed?.error ?? 'the session could not be resumed after switching versions')
      try { writeFileAtomic(filePath, originalBytes) } catch (error) {
        this.ctx.logger?.warn?.(`chat-history-editor: could not restore the original session artifact: ${messageOf(error)}`)
      }
      await this.resumeBestEffort(sessionId)
      return failure('resume-failed', reason)
    }

    const agent = resumed.agent
    try {
      const hasPending = (agent.inbox?.nextTurn?.length ?? 0) > 0 || (agent.inbox?.nextStep?.length ?? 0) > 0
      if (hasPending && typeof agent.inbox.clear === 'function') agent.inbox.clear()
    } catch (error) {
      this.ctx.logger?.warn?.(`chat-history-editor: could not clear restored pending input: ${messageOf(error)}`)
    }

    return {
      ok: true,
      inPlace: true,
      sessionId,
      groupId,
      variantId: target.variant.id,
      messageId: target.variant.messageId,
      variantIndex: target.index,
      variantCount: target.count,
    }
  }
  saveBackup(snapshot) {
    fs.mkdirSync(this.backupDir, { recursive: true })
    const createdAt = this.now()
    const file = path.join(this.backupDir, `${snapshot.session.id}-${createdAt}.json`)
    const payload = {
      version: 1,
      createdAt,
      header: snapshot.session,
      inheritedEventCount: snapshot.inheritedEventCount,
      events: snapshot.events,
    }
    writeFileAtomic(file, Buffer.from(JSON.stringify(payload), 'utf8'))
    try {
      const prefix = `${snapshot.session.id}-`
      const files = fs.readdirSync(this.backupDir)
        .filter(name => name.startsWith(prefix) && name.endsWith('.json'))
        .sort()
      while (files.length > this.maxBackups) {
        const oldest = files.shift()
        try { fs.unlinkSync(path.join(this.backupDir, oldest)) } catch { /* Best-effort pruning. */ }
      }
    } catch {
      /* Keeping one extra backup is harmless. */
    }
    return file
  }

  async disposeLiveAgent(sessionId) {
    const agents = this.ctx.get('agents')
    const agent = agents && typeof agents.get === 'function' ? agents.get(sessionId) : undefined
    if (agent === undefined) return false
    const disposer = this.findAgentLifecycleDisposer(agent, sessionId)
    if (disposer === undefined) {
      throw new Error('could not locate the live agent lifecycle for this session')
    }
    await disposer()
    if (agents.get(sessionId) !== undefined) {
      throw new Error('the live agent is still registered after disposal')
    }
    const sessions = this.ctx.get('sessions')
    if (sessions && typeof sessions.get === 'function' && sessions.get(sessionId) !== undefined) {
      throw new Error('the live session is still published after disposal')
    }
    return true
  }

  /**
   * Wait until the previous live Session's persistence writer has drained and
   * released its handle before direct artifact rewriting. DSH closes the writer
   * asynchronously on `session/disposed`; rewriting while it is still draining
   * can let buffered old events land in the newly written file.
   */
  async waitForSessionWriter(sessionId, persistence) {
    if (!persistence) return
    // The JSONL backend exposes its live writer table internally. Waiting on
    // that handle's close does not re-open or re-validate the whole session
    // log (which costs seconds on long conversations).
    const tracker = persistence.tracker
    if (tracker && tracker.writers instanceof Map) {
      const deadline = Date.now() + 3000
      while (Date.now() < deadline) {
        const writer = tracker.writers.get(sessionId)
        if (writer === undefined) return
        const closing = typeof writer?.closeCompletion === 'object' || typeof writer?.closeCompletion === 'function'
          ? writer.closeCompletion
          : undefined
        if (closing) {
          await closing
          continue
        }
        await new Promise(resolve => setTimeout(resolve, 5))
      }
      throw new Error('the session persistence writer did not settle')
    }
    if (typeof persistence.open !== 'function') return
    const deadline = Date.now() + 3000
    let lastError
    while (Date.now() < deadline) {
      try {
        const handle = await persistence.open(sessionId, 'write')
        try {
          await handle.close()
        } catch (error) {
          throw error
        }
        return
      } catch (error) {
        lastError = error
        if (error && (error.name === 'SessionAlreadyOwnedError'
          || error.name === 'SessionPersistenceNotFoundError')) {
          await new Promise(resolve => setTimeout(resolve, 25))
          continue
        }
        throw error
      }
    }
    throw lastError ?? new Error('the session persistence writer did not settle')
  }

  /**
   * Locate the AgentLoop effect wrapper that owns one live agent through its
   * documented label (`agentLoop.scope(<sessionId>)`). Cordis stores effect
   * disposers on the owning fiber; the wrapper's symbol metadata carries the
   * label, so no private agent handle is needed.
   */
  findAgentLifecycleDisposer(agent, sessionId) {
    const loopFiber = agent?.ctx?.fiber?.parent?.fiber
    if (!loopFiber) return undefined
    const label = `agentLoop.scope(${sessionId})`
    let disposables = []
    try {
      disposables = loopFiber._disposables ? [...loopFiber._disposables] : []
    } catch {
      return undefined
    }
    for (const candidate of disposables) {
      if (typeof candidate !== 'function') continue
      let keys
      try { keys = Reflect.ownKeys(candidate) } catch { continue }
      for (const key of keys) {
        if (typeof key !== 'symbol') continue
        let meta
        try { meta = candidate[key] } catch { continue }
        if (meta && meta.label === label) return candidate
      }
    }
    return undefined
  }

  async resumeBestEffort(sessionId) {
    try {
      const result = await this.ctx.sessionController.resolveAgent(sessionId)
      if (result && result.error !== undefined) {
        this.ctx.logger?.warn?.(`chat-history-editor: session restore failed: ${messageOf(result.error)}`)
      }
    } catch (error) {
      this.ctx.logger?.warn?.(`chat-history-editor: session restore failed: ${messageOf(error)}`)
    }
  }
}

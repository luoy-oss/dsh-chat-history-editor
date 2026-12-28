import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { rewriteSessionArtifact, readSessionArtifactRows, writeFileAtomic } from '../rewrite.js'
import { HistoryEditService } from '../service.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-che-test-'))
const zcompress = text => zlib.zstdCompressSync(Buffer.from(text, 'utf8'), {
  params: { [zlib.constants.ZSTD_c_checksumFlag]: 1 },
})

function writeArtifact(filePath, header, events, compressed) {
  const headerLine = JSON.stringify(header) + '\n'
  const body = events.map(e => JSON.stringify(e)).join('\n') + (events.length ? '\n' : '')
  if (compressed) {
    const parts = [zcompress(headerLine)]
    if (body) parts.push(zcompress(body))
    fs.writeFileSync(filePath, Buffer.concat(parts))
  } else {
    fs.writeFileSync(filePath, headerLine + body, 'utf8')
  }
}

// --- rewrite.js: plaintext and zstd artifacts ---
for (const compressed of [false, true]) {
  const file = path.join(tmp, compressed ? 'plain.jsonl.zstd' : 'plain.jsonl')
  const header = { type: 'session', version: 4, id: 'S1', createdAt: 1, cwd: 'D:/x', isSeeded: false, delegationDepth: 0 }
  const events = [
    { type: 'turn/start', seq: 0, time: 1, data: { turn: 1 } },
    { type: 'user/message', seq: 1, time: 2, surfaceOp: 'append', data: { id: 'M1', role: 'user', content: [], source: { kind: 'user' } } },
    { type: 'turn/end', seq: 2, time: 3, data: { turn: 1, reason: { kind: 'completed' } } },
  ]
  writeArtifact(file, header, events, compressed)
  const snapshot = { session: header, inheritedEventCount: 0, events }
  rewriteSessionArtifact({ filePath: file, snapshot, events: events.slice(0, 1) })
  const readBack = readSessionArtifactRows(file)
  assert.equal(readBack.header.id, 'S1')
  assert.equal(readBack.header.isSeeded, false)
  assert.deepEqual(readBack.events, events.slice(0, 1))
}

// Seeded header becomes unseeded when truncated before its inherited cut.
{
  const file = path.join(tmp, 'seeded.jsonl')
  const header = {
    type: 'session', version: 4, id: 'S2', createdAt: 1, cwd: 'D:/x', parentSession: 'P',
    isSeeded: true, origin: 'rewind', delegationDepth: 1, agentPreset: 'standard',
  }
  const events = [
    { type: 'turn/start', seq: 0, time: 1, data: { turn: 1 } },
    { type: 'session/end-seed', seq: 1, time: 2, data: { inherited: true } },
    { type: 'turn/start', seq: 2, time: 3, data: { turn: 2 } },
  ]
  writeArtifact(file, header, events, false)
  rewriteSessionArtifact({ filePath: file, snapshot: { session: { ...header, isSeeded: true }, inheritedEventCount: 2, events }, events: events.slice(0, 1) })
  const readBack = readSessionArtifactRows(file)
  assert.equal(readBack.header.isSeeded, false)
  assert.equal(Object.hasOwn(readBack.header, 'parentSession'), false)
  assert.equal(Object.hasOwn(readBack.header, 'origin'), false)
  assert.equal(readBack.events.length, 1)
}

// Restoring a stored variant can restore its original seeded header as well.
{
  const file = path.join(tmp, 'restore-seeded.jsonl')
  const unseeded = { type: 'session', version: 4, id: 'S3', createdAt: 1, cwd: 'D:/x', isSeeded: false, delegationDepth: 0 }
  const seeded = {
    version: 4, id: 'S3', createdAt: 1, cwd: 'D:/x', parentSession: 'P',
    isSeeded: true, origin: 'rewind', delegationDepth: 1,
  }
  const events = [
    { type: 'turn/start', seq: 0, time: 1, data: { turn: 1 } },
    { type: 'turn/end', seq: 1, time: 2, data: { turn: 1, reason: { kind: 'completed' } } },
  ]
  writeArtifact(file, unseeded, events.slice(0, 1), false)
  rewriteSessionArtifact({
    filePath: file,
    snapshot: { session: seeded, inheritedEventCount: 2, events },
    events,
    useSnapshotHeader: true,
  })
  const readBack = readSessionArtifactRows(file)
  assert.equal(readBack.header.type, 'session')
  assert.equal(readBack.header.isSeeded, true)
  assert.equal(readBack.header.parentSession, 'P')
  assert.equal(readBack.header.origin, 'rewind')
  assert.equal(readBack.events.length, 2)
}

// --- service.js with a fake Host ---
function makeEvent(seq, type, extra = {}) { return { type, seq, time: 1000 + seq, ...extra } }
function userMessage(seq, id, content) {
  return makeEvent(seq, 'user/message', {
    surfaceOp: 'append',
    data: { id, role: 'user', source: { kind: 'user', rpcId: 'rpc-' + id }, content },
  })
}
function makeHeader(id, extra = {}) {
  return { type: 'session', version: 4, id, createdAt: 1, cwd: 'D:/work', isSeeded: false, delegationDepth: 0, ...extra }
}

function makeWorld(t) {
  const base = path.join(tmp, 'world-' + Math.random().toString(16).slice(2))
  fs.mkdirSync(base, { recursive: true })
  const filePath = path.join(base, 'session.v4.jsonl.zstd')
  const header = makeHeader('S0')
  const events = [
    makeEvent(0, 'permission/preset', { data: { policy: 'full-access' } }),
    makeEvent(1, 'sandbox/mode', { data: { mode: 'off' } }),
    makeEvent(2, 'agent/inbox/spliced', { data: { target: 'next-turn', start: 0, inserted: [{ id: 'M1', role: 'user', content: [{ type: 'text', text: 'first message' }], source: { kind: 'user' } }] } }),
    makeEvent(3, 'turn/start', { data: { turn: 1 } }),
    makeEvent(4, 'agent/inbox/spliced', { data: { target: 'next-turn', start: 0, removedCount: 1, inserted: [] } }),
    makeEvent(5, 'step/start', { data: { turn: 1, step: 1 } }),
    userMessage(6, 'M1', [{ type: 'text', text: 'first message' }, { type: 'image', attachment: { attachmentId: 'sha256:img', name: 'photo.png', mediaType: 'image/png' } }]),
    makeEvent(7, 'step/end', { data: { turn: 1, step: 1 } }),
    makeEvent(8, 'turn/end', { data: { turn: 1, reason: { kind: 'completed' } } }),
    makeEvent(9, 'agent/inbox/spliced', { data: { target: 'next-turn', start: 0, inserted: [{ id: 'M2', role: 'user', content: [{ type: 'text', text: 'second message' }], source: { kind: 'user' } }] } }),
    makeEvent(10, 'turn/start', { data: { turn: 2 } }),
    makeEvent(11, 'agent/inbox/spliced', { data: { target: 'next-turn', start: 0, removedCount: 1, inserted: [] } }),
    makeEvent(12, 'step/start', { data: { turn: 2, step: 1 } }),
    userMessage(13, 'M2', [{ type: 'text', text: 'second message' }]),
    makeEvent(14, 'step/end', { data: { turn: 2, step: 1 } }),
    makeEvent(15, 'turn/end', { data: { turn: 2, reason: { kind: 'completed' } } }),
  ]
  writeArtifact(filePath, header, events, true)
  const world = {
    filePath,
    backupDir: path.join(base, 'backups'),
    snapshot: { session: header, inheritedEventCount: 0, events: structuredClone(events) },
    agentsMap: new Map(),
    sessionsMap: new Map(),
    disposed: false,
    disposedLabels: [],
    followups: [],
    resumedAgents: [],
    resumeCalls: [],
    clearedInbox: 0,
    state: { liveWithoutAgent: false },
    failResume: false,
    restoredPending: false,
    admitted: [],
    newAttachmentBlocks: [
      { type: 'image', attachment: { attachmentId: 'sha256:newimg', mediaType: 'image/png', bytes: 10, width: 2, height: 2, name: 'new.png' } },
      { type: 'file', attachment: { attachmentId: 'sha256:newfile', name: 'new.txt', bytes: 3 } },
    ],
    receiptAttachments: new Map([
      ['rcpt-file', { type: 'file', attachment: { attachmentId: 'sha256:newfile', name: 'new.txt', bytes: 3 } }],
      ['rcpt-image', { type: 'image', attachment: { attachmentId: 'sha256:newimg', mediaType: 'image/png', bytes: 10, width: 2, height: 2, name: 'new.png' }, encodedBytes: 10 }],
    ]),
  }
  function makeAgent(id) {
    function disposer() {
      world.disposed = true
      world.agentsMap.delete(id)
      world.sessionsMap.delete(id)
    }
    Object.defineProperty(disposer, Symbol.for('test.effect'), {
      value: { label: `agentLoop.scope(${id})` },
      enumerable: false,
    })
    const loopFiber = { _disposables: [() => {}, disposer] }
    const agent = {
      id,
      ctx: { fiber: { parent: { fiber: loopFiber } } },
      session: { id },
      inbox: {
        nextTurn: world.restoredPending ? [{ id: 'restored-pending' }] : [], nextStep: [],
        clear() { world.clearedInbox++; this.nextTurn = []; this.nextStep = [] },
      },
      followup(message) { world.followups.push(message) },
    }
    return agent
  }
  world.makeAgent = makeAgent
  world.agents = { get(id) { return world.agentsMap.get(id) } }
  world.sessions = { get(id) { return world.state.liveWithoutAgent ? { id } : world.sessionsMap.get(id) } }
  world.persistence = {
    async stat(id) {
      if (id !== 'S0') return undefined
      return { header: world.snapshot.session, location: { kind: 'jsonl', path: world.filePath } }
    },
  }
  world.attachments = {
    async admitPromptContent(parts) {
      world.admitted.push(parts)
      let index = 0
      return parts.map(part => {
        if (part.type === 'text') return part
        if (part.type === 'file') return { type: 'file', attachment: part.attachment }
        if (part.attachment) return { type: 'image', attachment: part.attachment }
        const block = world.newAttachmentBlocks[index++] || world.newAttachmentBlocks[0]
        return { type: 'image', attachment: block.attachment }
      })
    },
  }
  world.fileUploads = {
    resolve(agent, receiptId) {
      return agent === world.agentsMap.get(agent.id) ? world.receiptAttachments.get(receiptId) : undefined
    },
  }
  world.controller = {
    async resolveAgent(id) {
      world.resumeCalls.push(id)
      if (world.failResume) {
        world.failResume = false
        return { error: new Error('simulated resume failure') }
      }
      if (!world.agentsMap.has(id) && world.resumeAfterRewrite !== false) {
        const agent = makeAgent(id)
        world.agentsMap.set(id, agent)
        world.sessionsMap.set(id, agent.session)
        world.resumedAgents.push(agent)
        return { agent }
      }
      const agent = world.agentsMap.get(id)
      return agent ? { agent } : { error: new Error('missing agent') }
    },
  }
  world.ctx = {
    logger: { warn() {} },
    sessionQuery: {
      async readSession(id) {
        const { type: _type, ...session } = world.snapshot.session
        return { session, inheritedEventCount: world.snapshot.inheritedEventCount, events: structuredClone(world.snapshot.events) }
      },
    },
    get(name) {
      if (name === 'agents') return world.agents
      if (name === 'sessions') return world.sessions
      if (name === 'sessionPersistence') return world.persistence
      if (name === 'attachments') return world.attachments
      if (name === 'fileUploads') return world.fileUploads
      return undefined
    },
    sessionController: world.controller,
  }
  world.service = new HistoryEditService(world.ctx, {
    backupDir: world.backupDir,
    versionDir: path.join(base, 'versions'),
    now: () => 123456789,
  })
  return world
}

// describe exposes text and attachments; edit rewrites same session in place and keeps attachments.
{
  const w = makeWorld()
  const live = w.makeAgent('S0')
  w.agentsMap.set('S0', live)
  w.sessionsMap.set('S0', live.session)
  const described = await w.service.describe({ sessionId: 'S0', messageId: 'M1' })
  assert.equal(described.ok, true)
  assert.equal(described.value.text, 'first message')
  assert.equal(described.value.attachments.length, 1)
  assert.equal(described.value.attachments[0].index, 0)
  assert.equal(described.value.attachments[0].type, 'image')
  assert.equal(described.value.attachments[0].name, 'photo.png')
  assert.equal(described.value.attachments[0].attachment.name, 'photo.png')
  assert.equal(described.value.textOnly, false)

  const result = await w.service.edit({ sessionId: 'S0', messageId: 'M1', content: [{ type: 'text', text: 'edited first' }] })
  assert.equal(result.ok, true, JSON.stringify(result))
  assert.equal(result.inPlace, true)
  assert.equal(result.sessionId, 'S0')
  assert.equal(w.disposed, true)
  assert.equal(w.followups.length, 1)
  const sent = w.followups[0]
  assert.equal(sent.role, 'user')
  assert.notEqual(sent.id, 'M1')
  assert.equal(sent.source.kind, 'user')
  assert.equal(sent.content[0].type, 'text')
  assert.equal(sent.content[0].text, 'edited first')
  assert.equal(sent.content[1].type, 'image')
  assert.equal(sent.content[1].attachment.name, 'photo.png')
  const rows = readSessionArtifactRows(w.filePath)
  assert.equal(rows.events.length, 2, 'prefix keeps config events before the target turn')
  assert.equal(rows.events[0].type, 'permission/preset')
  assert.equal(rows.events[1].type, 'sandbox/mode')
  assert.equal(rows.header.id, 'S0')
  // Backup holds the complete original log.
  const backups = fs.readdirSync(w.backupDir).filter(name => name.endsWith('.json'))
  assert.equal(backups.length, 1)
  const backup = JSON.parse(fs.readFileSync(path.join(w.backupDir, backups[0]), 'utf8'))
  assert.equal(backup.events.length, 16)
  assert.equal(backup.header.id, 'S0')
  // Same-session resume was requested.
  assert.deepEqual(w.resumeCalls, ['S0'])
}

// The prefix ends at the previous completed turn, not inside an open turn.
{
  const w = makeWorld()
  w.agentsMap.set('S0', w.makeAgent('S0'))
  w.sessionsMap.set('S0', w.agentsMap.get('S0').session)
  const result = await w.service.edit({ sessionId: 'S0', messageId: 'M2', content: [{ type: 'text', text: 'second edited' }] })
  assert.equal(result.ok, true, JSON.stringify(result))
  const rows = readSessionArtifactRows(w.filePath)
  assert.equal(rows.events.length, 9, 'prefix ends at the previous turn/end')
  assert.equal(rows.events[8].type, 'turn/end')
  assert.equal(rows.events[8].data.reason.kind, 'completed')
  assert.equal(rows.events.some(event => event.type === 'turn/end' && event.data.reason.kind === 'interrupted'), false)
  assert.equal(w.clearedInbox, 0, 'target queued after the previous turn is excluded from the prefix')
}

// New composer attachments are admitted into durable blocks and appended to the kept original attachments.
{
  const w = makeWorld()
  w.agentsMap.set('S0', w.makeAgent('S0'))
  w.sessionsMap.set('S0', w.agentsMap.get('S0').session)
  const result = await w.service.edit({
    sessionId: 'S0',
    messageId: 'M1',
    content: [
      { type: 'image', mediaType: 'image/png', data: 'iVBORw0KGgo=', name: 'new.png' },
      { type: 'file', receiptId: 'rcpt-file' },
      { type: 'text', text: 'with new attachments' },
    ],
    requestId: 'req-123',
  })
  assert.equal(result.ok, true, JSON.stringify(result))
  assert.equal(w.admitted.length, 1)
  const sent = w.followups[0]
  assert.equal(sent.source.rpcId, 'req-123')
  assert.deepEqual(sent.content.map(block => block.type), ['text', 'image', 'image', 'file'])
  assert.equal(sent.content[0].text, 'with new attachments')
  assert.equal(sent.content[1].attachment.name, 'photo.png', 'original attachment is kept')
  assert.equal(sent.content[2].attachment.name, 'new.png')
  assert.equal(sent.content[3].attachment.name, 'new.txt')
  const beforeBad = fs.readFileSync(w.filePath)
  w.disposed = false
  const liveAfter = w.makeAgent('S0')
  w.agentsMap.set('S0', liveAfter)
  w.sessionsMap.set('S0', liveAfter.session)
  const bad = await w.service.edit({
    sessionId: 'S0',
    messageId: 'M2',
    content: [{ type: 'file', receiptId: 'missing-receipt' }],
  })
  assert.equal(bad.ok, false)
  assert.equal(bad.code, 'attachment-invalid')
  assert.equal(w.disposed, false, 'no disposal after the rejected attachment request')
  assert.deepEqual(fs.readFileSync(w.filePath), beforeBad)
}

// Empty interrupted turns left by the previous editor version are skipped so no stopped-task marker survives.
{
  const w = makeWorld()
  const baseEvents = w.snapshot.events.slice(0, 9) // through turn 1 end
  const extra = [
    makeEvent(9, 'agent/inbox/spliced', { data: { target: 'next-turn', start: 0, inserted: [{ id: 'M2', role: 'user', content: [{ type: 'text', text: 'second message' }], source: { kind: 'user' } }] } }),
    makeEvent(10, 'turn/start', { data: { turn: 2 } }),
    makeEvent(11, 'agent/inbox/spliced', { data: { target: 'next-turn', start: 0, removedCount: 1, inserted: [] } }),
    makeEvent(12, 'step/start', { data: { turn: 2, step: 1 } }),
    makeEvent(13, 'step/end', { data: { turn: 2, step: 1 } }),
    makeEvent(14, 'turn/end', { data: { turn: 2, reason: { kind: 'interrupted' } } }),
    makeEvent(15, 'session/end-seed', { data: {} }),
    makeEvent(16, 'agent/inbox/spliced', { data: { target: 'next-turn', start: 0, inserted: [{ id: 'M3', role: 'user', content: [{ type: 'text', text: 'third' }], source: { kind: 'user' } }] } }),
    makeEvent(17, 'turn/start', { data: { turn: 3 } }),
    makeEvent(18, 'agent/inbox/spliced', { data: { target: 'next-turn', start: 0, removedCount: 1, inserted: [] } }),
    makeEvent(19, 'step/start', { data: { turn: 3, step: 1 } }),
    userMessage(20, 'M3', [{ type: 'text', text: 'third' }]),
    makeEvent(21, 'step/end', { data: { turn: 3, step: 1 } }),
    makeEvent(22, 'turn/end', { data: { turn: 3, reason: { kind: 'completed' } } }),
  ]
  const events = [...baseEvents, ...extra]
  writeArtifact(w.filePath, w.snapshot.session, events, true)
  w.snapshot = { session: w.snapshot.session, inheritedEventCount: 0, events: structuredClone(events) }
  w.restoredPending = true
  w.agentsMap.set('S0', w.makeAgent('S0'))
  w.sessionsMap.set('S0', w.agentsMap.get('S0').session)
  const result = await w.service.edit({ sessionId: 'S0', messageId: 'M3', content: [{ type: 'text', text: 'third edited' }] })
  assert.equal(result.ok, true, JSON.stringify(result))
  const rows = readSessionArtifactRows(w.filePath)
  assert.equal(rows.events.some(event => event.type === 'turn/end' && event.data.reason.kind === 'interrupted'), false)
  assert.equal(rows.events.length, 10, 'prefix ends just before the empty interrupted turn')
  assert.equal(rows.events[9].type, 'agent/inbox/spliced')
  assert.equal(w.clearedInbox, 1, 'restored pending input is cleared before the edited prompt is sent')
}

// Attachment-only message can be sent with edited empty text only when attachments stay.
{
  const w = makeWorld()
  w.agentsMap.set('S0', w.makeAgent('S0'))
  w.sessionsMap.set('S0', w.agentsMap.get('S0').session)
  w.snapshot.events[6] = userMessage(6, 'M1', [
    { type: 'text', text: 'caption' },
    { type: 'file', attachment: { attachmentId: 'sha256:file', name: 'data.csv', bytes: 12 } },
  ])
  const result = await w.service.edit({ sessionId: 'S0', messageId: 'M1', content: [{ type: 'text', text: '' }] })
  assert.equal(result.ok, true, JSON.stringify(result))
  assert.equal(w.followups[0].content.length, 1)
  assert.equal(w.followups[0].content[0].type, 'file')
  const w2 = makeWorld()
  w2.agentsMap.set('S0', w2.makeAgent('S0'))
  w2.sessionsMap.set('S0', w2.agentsMap.get('S0').session)
  const empty = await w2.service.edit({ sessionId: 'S0', messageId: 'M2', content: [{ type: 'text', text: '   ' }] })
  assert.equal(empty.ok, false)
  assert.equal(empty.code, 'empty')
}

// Existing original attachments can be removed by their described index.
{
  const w = makeWorld()
  const live = w.makeAgent('S0')
  w.agentsMap.set('S0', live)
  w.sessionsMap.set('S0', live.session)
  const result = await w.service.edit({
    sessionId: 'S0',
    messageId: 'M1',
    content: [{ type: 'text', text: 'first message' }],
    removedAttachmentIndexes: [0],
  })
  assert.equal(result.ok, true, JSON.stringify(result))
  assert.equal(w.followups[0].content.length, 1)
  assert.equal(w.followups[0].content[0].type, 'text')
  assert.equal(w.followups[0].content[0].text, 'first message')

  const invalid = await w.service.edit({
    sessionId: 'S0',
    messageId: 'M1',
    content: [{ type: 'text', text: 'first message' }],
    removedAttachmentIndexes: [9],
  })
  assert.equal(invalid.ok, false)
  assert.equal(invalid.code, 'bad-request')
}

// Submitting with zero modifications resends the original message in place (regenerate).
{
  const w = makeWorld()
  w.agentsMap.set('S0', w.makeAgent('S0'))
  w.sessionsMap.set('S0', w.agentsMap.get('S0').session)
  const result = await w.service.edit({
    sessionId: 'S0',
    messageId: 'M1',
    content: [{ type: 'text', text: 'first message' }],
  })
  assert.equal(result.ok, true, JSON.stringify(result))
  assert.equal(result.inPlace, true)
  assert.equal(result.unchanged, true)
  assert.equal(w.disposed, true)
  assert.equal(w.followups.length, 1)
  const sent = w.followups[0]
  assert.equal(sent.content[0].text, 'first message')
  assert.equal(sent.content[1].type, 'image')
  assert.equal(sent.content[1].attachment.name, 'photo.png', 'original attachment is kept on unchanged resend')
  const rows = readSessionArtifactRows(w.filePath)
  assert.equal(rows.events.length, 2, 'the later conversation is still truncated for a zero-modification resend')
  assert.equal(rows.events[1].type, 'sandbox/mode')
  assert.equal(w.admitted.length, 0, 'no new attachments were admitted')
}

// Validation failures leave the live session and artifact untouched.
{
  const w = makeWorld()
  w.agentsMap.set('S0', w.makeAgent('S0'))
  w.sessionsMap.set('S0', w.agentsMap.get('S0').session)
  const missing = await w.service.edit({ sessionId: 'S0', messageId: 'NOPE', content: [{ type: 'text', text: 'x' }] })
  assert.equal(missing.code, 'not-found')
  assert.equal(w.disposed, false)
  assert.equal(w.resumeCalls.length, 0)
  assert.equal(w.followups.length, 0)
  const before = fs.readFileSync(w.filePath)
  const sub = makeWorld()
  sub.snapshot.session = { ...sub.snapshot.session, origin: 'subagent' }
  sub.service = new HistoryEditService(sub.ctx, { backupDir: sub.backupDir })
  const unsupported = await sub.service.edit({ sessionId: 'S0', messageId: 'M2', content: [{ type: 'text', text: 'x' }] })
  assert.equal(unsupported.ok, false)
  assert.equal(unsupported.code, 'unsupported')
  assert.deepEqual(fs.readFileSync(w.filePath), before)
}

// Cold session (no live agent) can still be edited in place.
{
  const w = makeWorld()
  const result = await w.service.edit({ sessionId: 'S0', messageId: 'M2', content: [{ type: 'text', text: 'cold edit' }] })
  assert.equal(result.ok, true, JSON.stringify(result))
  assert.equal(w.followups.length, 1)
  assert.equal(readSessionArtifactRows(w.filePath).events.length, 9)
}

// A live session without an agent is refused without touching storage.
// Conversation versions: editing keeps the previous conversation and paging restores either variant in place.
{
  const w = makeWorld()
  const live = w.makeAgent('S0')
  w.agentsMap.set('S0', live)
  w.sessionsMap.set('S0', live.session)
  const first = await w.service.edit({ sessionId: 'S0', messageId: 'M2', content: [{ type: 'text', text: 'second edited' }] })
  assert.equal(first.ok, true, JSON.stringify(first))
  const listed = await w.service.versions({ sessionId: 'S0' })
  assert.equal(listed.ok, true)
  assert.equal(listed.groups.length, 1)
  const group = listed.groups[0]
  assert.equal(group.variants.length, 2)
  assert.equal(group.variants[0].messageId, 'M2')
  assert.equal(group.variants[0].index, 0)
  assert.equal(group.variants[0].count, 2)
  assert.equal(group.variants[0].hasSnapshot, true)
  assert.equal(group.variants[1].messageId, first.messageId)
  assert.equal(group.variants[1].hasSnapshot, false)

  // Simulate the edited branch receiving its new user message and later replies.
  const editedEvents = [
    ...readSessionArtifactRows(w.filePath).events,
    makeEvent(9, 'user/message', {
      surfaceOp: 'append',
      data: {
        id: first.messageId,
        role: 'user',
        content: [{ type: 'text', text: 'second edited' }],
        source: { kind: 'user' },
      },
    }),
  ]
  w.snapshot = { session: w.snapshot.session, inheritedEventCount: 0, events: structuredClone(editedEvents) }
  writeArtifact(w.filePath, w.snapshot.session, editedEvents, true)

  // Paging left restores the original conversation snapshot.
  const switchedOld = await w.service.switchVersion({
    sessionId: 'S0',
    groupId: group.id,
    fromVariantId: group.variants[1].id,
    targetVariantId: group.variants[0].id,
  })
  assert.equal(switchedOld.ok, true, JSON.stringify(switchedOld))
  assert.equal(switchedOld.messageId, 'M2')
  let rows = readSessionArtifactRows(w.filePath)
  assert.equal(rows.header.type, 'session', 'restored artifact keeps the session header envelope')
  assert.equal(rows.events.length, 16, 'original conversation restored')
  assert.equal(rows.events[13].data.id, 'M2')
  let after = await w.service.versions({ sessionId: 'S0' })
  assert.equal(after.groups[0].variants[1].hasSnapshot, true, 'current edited conversation was captured before leaving it')
  w.snapshot = { session: rows.header, inheritedEventCount: 0, events: structuredClone(rows.events) }

  // Paging right restores the edited conversation snapshot.
  const switchedNew = await w.service.switchVersion({
    sessionId: 'S0',
    groupId: group.id,
    fromVariantId: group.variants[0].id,
    targetVariantId: group.variants[1].id,
  })
  assert.equal(switchedNew.ok, true, JSON.stringify(switchedNew))
  assert.equal(switchedNew.messageId, first.messageId)
  rows = readSessionArtifactRows(w.filePath)
  assert.equal(rows.events.length, editedEvents.length)
  assert.equal(rows.events[9].data.id, first.messageId)
  assert.equal(rows.events[0].type, 'permission/preset')

  // Editing the same message again adds a third sibling version.
  w.snapshot = { session: rows.header, inheritedEventCount: 0, events: structuredClone(rows.events) }
  const second = await w.service.edit({
    sessionId: 'S0',
    messageId: first.messageId,
    content: [{ type: 'text', text: 'second edited again' }],
  })
  assert.equal(second.ok, true, JSON.stringify(second))
  const listedAgain = await w.service.versions({ sessionId: 'S0' })
  assert.equal(listedAgain.groups.length, 1)
  assert.equal(listedAgain.groups[0].variants.length, 3)
  assert.equal(listedAgain.groups[0].variants[2].messageId, second.messageId)
  assert.equal(listedAgain.groups[0].variants[2].count, 3)
}

// A live session without an agent is refused without touching storage.
{
  const w = makeWorld()
  w.state.liveWithoutAgent = true
  const before = fs.readFileSync(w.filePath)
  const result = await w.service.edit({ sessionId: 'S0', messageId: 'M2', content: [{ type: 'text', text: 'x' }] })
  assert.equal(result.ok, false)
  assert.equal(result.code, 'session-busy')
  assert.deepEqual(fs.readFileSync(w.filePath), before)
}

// Resume failure rolls the artifact back and restores the original session.
{
  const w = makeWorld()
  w.agentsMap.set('S0', w.makeAgent('S0'))
  w.sessionsMap.set('S0', w.agentsMap.get('S0').session)
  const before = fs.readFileSync(w.filePath)
  w.failResume = true
  const result = await w.service.edit({ sessionId: 'S0', messageId: 'M2', content: [{ type: 'text', text: 'will fail resume' }] })
  assert.equal(result.ok, false)
  assert.equal(result.code, 'resume-failed')
  assert.deepEqual(fs.readFileSync(w.filePath), before, 'original artifact restored byte-for-byte')
  assert.equal(w.resumeCalls.length, 2, 'failed resume followed by rollback restore')
  assert.equal(w.followups.length, 0)
  const versions = await w.service.versions({ sessionId: 'S0' })
  assert.equal(versions.groups.length, 0, 'failed edit rolls back its pending variant')
}

// Pruning keeps only the configured number of backups per session.
{
  const w = makeWorld()
  w.service.maxBackups = 2
  w.agentsMap.set('S0', w.makeAgent('S0'))
  w.sessionsMap.set('S0', w.agentsMap.get('S0').session)
  for (let i = 0; i < 3; i++) {
    const agent = w.makeAgent('S0')
    w.agentsMap.set('S0', agent)
    w.sessionsMap.set('S0', agent.session)
    w.service.now = () => 123456789 + i
    const res = await w.service.edit({ sessionId: 'S0', messageId: 'M2', content: [{ type: 'text', text: 'edit ' + i }] })
    assert.equal(res.ok, true, JSON.stringify(res))
  }
  assert.equal(fs.readdirSync(w.backupDir).filter(name => name.endsWith('.json')).length, 2)
}

// The rewrite waits for the previous persistence writer to release its handle.
{
  const w = makeWorld()
  let attempts = 0
  let closed = 0
  const persistence = {
    async open() {
      attempts++
      if (attempts === 1) {
        const error = new Error('writer still draining')
        error.name = 'SessionAlreadyOwnedError'
        throw error
      }
      return { async close() { closed++ } }
    },
  }
  await w.service.waitForSessionWriter('S0', persistence)
  assert.equal(attempts, 2)
  assert.equal(closed, 1)
}

fs.rmSync(tmp, { recursive: true, force: true })
console.log('chat-history-editor rewrite and in-place service tests passed')

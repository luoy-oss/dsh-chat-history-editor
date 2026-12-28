import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

// Host apply wiring with a minimal Cordis-like context.
const hostModule = await import(pathToFileURL(path.join(root, 'index.js')).href)
let capturedService
let capturedRegister
let capturedEffect
const fakeScope = {
  logger: { warn() {} },
  provide(name, service) { if (name === 'chatHistoryEditor') capturedService = service },
  typert: { register(definition) { capturedRegister = definition } },
  effect(fn, label) { capturedEffect = { fn, label } },
  on() { return () => {} },
  get() { return undefined },
}
hostModule.apply({ inject(deps, callback) { callback(fakeScope) } })
assert.ok(capturedService)
assert.equal(capturedService.typertRemote.serviceKey, 'chatHistoryEditor')
assert.equal(capturedService.typertRemote.namespace, 'chatHistoryEditor')
assert.equal(capturedService.typertRemote.service, capturedService)
assert.equal(capturedRegister.package, 'dsh-chat-history-editor')
assert.deepEqual(capturedRegister.invocations.map(d => d.method), ['describe', 'edit', 'versions', 'switchVersion'])
assert.ok(capturedRegister.invocations.every(d => d.service === 'chatHistoryEditor' && d.namespace === 'chatHistoryEditor' && d.result.mode === 'strict'))
assert.ok(capturedEffect && typeof capturedEffect.fn === 'function')

// Client module evaluation.
let capturedModule
globalThis.window = {
  __ModuleLoader__: { load(definition) { capturedModule = definition } },
  setTimeout,
  clearTimeout,
}
await import(pathToFileURL(path.join(root, 'client.js')).href + '?t=' + Date.now())
assert.ok(capturedModule)
assert.equal(capturedModule.id, 'dsh-chat-history-editor')
const React = {
  Fragment: Symbol('Fragment'),
  createElement() { return null },
  useId() { return 'id' },
  useRef() { return { current: null } },
  useLayoutEffect() {},
  useEffect() {},
  useCallback(fn) { return fn },
}
const plugin = capturedModule.factory((name) => {
  if (name === 'react') return React
  throw new Error('unexpected require: ' + name)
})
assert.deepEqual(plugin.inject, ['slots', 'locale', 'remote', 'sessions', 'conversation'])

let currentDraft = 'prior draft'
let currentAttachmentIds = ['prior-attachment']
let focusCount = 0
const fakeInput = {
  state: { getSnapshot: () => ({ draft: currentDraft, attachmentIds: currentAttachmentIds }) },
  setDraft(text) { currentDraft = text },
  focus() { focusCount++ },
  removeAttachment(id) { currentAttachmentIds = currentAttachmentIds.filter(item => item !== id) },
}
const originalPromptCalls = []
const acceptPromptCalls = []
const retireFailedCalls = []
const sessionReloads = []
const finishedSubmissions = []
let pendingEchoes = []
const sessionEntries = []
let originalPrompt
const fakeSession = {
  async prompt(content, mode, signal, requestId) {
    originalPromptCalls.push({ content, mode, requestId })
    return { ok: true, value: { accepted: true } }
  },
  getSnapshot() { return { pendingSubmissions: [...pendingEchoes] } },
  finishSubmission(requestId, retirement) {
    finishedSubmissions.push({ requestId, retirement })
    pendingEchoes = pendingEchoes.filter(echo => echo.requestId !== requestId)
  },
  acceptPrompt(requestId) { acceptPromptCalls.push(requestId) },
  retireFailedSubmission(requestId) { retireFailedCalls.push(requestId) },
  async resync() { sessionReloads.push('resync') },
  async disconnect() { sessionReloads.push('disconnect') },
  async open() { sessionReloads.push('open') },
}
originalPrompt = fakeSession.prompt
const binding = {
  sessionId: 'S0',
  session: fakeSession,
  ctx: { scope: 'session' },
  eventSource: { getSnapshot: () => ({ entries: [...sessionEntries] }) },
}

const describeCalls = []
const editCalls = []
const versionCalls = []
const switchCalls = []
let versionGroups = []
let describeError = null
let editResponse = null
const api = {
  async describe(request) {
    describeCalls.push(request)
    if (describeError !== null) {
      if (describeError === 'throw') throw new Error('network down')
      return { ok: true, value: { ok: false, code: describeError, message: 'no such message' } }
    }
    if (request.messageId === 'M1') {
      return {
        ok: true,
        value: {
          ok: true,
          value: {
            messageId: 'M1', seq: 6, text: 'first message', textOnly: false,
            attachments: [{
              index: 0, type: 'image', name: 'photo.png',
              attachment: { attachmentId: 'sha256:img', mediaType: 'image/png', name: 'photo.png' },
            }],
          },
        },
      }
    }
    return {
      ok: true,
      value: { ok: true, value: { messageId: request.messageId, seq: 13, text: 'second message', textOnly: true, attachments: [] } },
    }
  },
  async edit(request) {
    editCalls.push(request)
    if (editResponse !== null) return editResponse(request)
    return { ok: true, value: { ok: true, inPlace: true, sessionId: request.sessionId, messageId: 'new-message-id', backupFile: 'backup.json' } }
  },
  async versions(request) {
    versionCalls.push(request)
    return { ok: true, value: { ok: true, sessionId: request.sessionId, groups: versionGroups } }
  },
  async switchVersion(request) {
    switchCalls.push(request)
    return {
      ok: true,
      value: {
        ok: true, inPlace: true, sessionId: request.sessionId, groupId: request.groupId,
        variantId: request.targetVariantId, messageId: 'M1', variantIndex: 0, variantCount: 2,
      },
    }
  },
}
const registrations = []
let mountedContribution = null
const dicts = {}
const localeService = {
  register(ns, dictionaries) { dicts[ns] = dictionaries; return () => {} },
  bind(ns) {
    return (key, params) => {
      const dict = dicts[ns] && (dicts[ns].zh || dicts[ns].en)
      let text = (dict && dict[key]) || key
      if (params) {
        text = text.replace(/\{(\w+)\}/g, (match, name) => name in params ? String(params[name]) : match)
      }
      return text
    }
  },
}
const sessionsService = {
  binding(id) { return id === 'S0' ? binding : undefined },
  async refreshProjections(id) { sessionReloads.push('refresh:' + id) },
}
const conversationService = { input: { for(actx) { assert.equal(actx, binding.ctx); return fakeInput } } }
const remote = { async $mount(contribution) { mountedContribution = contribution; return async () => {} } }
const clientCtx = {
  get(name) {
    if (name === 'locale') return localeService
    if (name === 'remote') return remote
    if (name === 'remote:chatHistoryEditor') return api
    if (name === 'sessions') return sessionsService
    if (name === 'conversation') return conversationService
    return undefined
  },
  effect(fn) { return fn() },
  slots: {
    inject(name, callback) { return callback() },
    register(options, component) { registrations.push({ options, component }); return () => {} },
  },
}
await plugin.apply(clientCtx)
assert.ok(mountedContribution)
assert.equal(mountedContribution.package, 'dsh-chat-history-editor')
assert.deepEqual(mountedContribution.descriptors.map(d => d.method), ['describe', 'edit', 'versions', 'switchVersion'])
const actionRegistration = registrations.find(item => item.options.id === 'history-edit')
const bannerRegistration = registrations.find(item => item.options.id === 'history-edit-banner')
const placeholderRegistration = registrations.find(item => item.options.name === 'conversation.input.placeholder')
const noticeRegistration = registrations.find(item => item.options.id === 'history-edit-notice')
assert.ok(actionRegistration && bannerRegistration && placeholderRegistration && noticeRegistration)

const bannerInjected = bannerRegistration.options.inject('S0')
const store = bannerInjected.hooks.historyEdit
assert.equal(typeof store.openEditor, 'function')
assert.equal(typeof store.cancelEdit, 'function')
const noticeInjected = noticeRegistration.options.inject()
assert.equal(noticeInjected.hooks.historyEdit, store)
assert.equal(placeholderRegistration.options.select({ sessionId: 'S0' }), null)

// Entering edit mode reuses the composer draft and wraps submission; cancelling restores the prior draft.
await store.openEditor('S0', 'M1')
assert.equal(describeCalls.length, 1)
assert.equal(currentDraft, 'first message')
assert.ok(focusCount >= 1)
assert.notEqual(fakeSession.prompt, originalPrompt)
assert.equal(store.getSnapshot().editing.sessionId, 'S0')
assert.equal(store.getSnapshot().editing.attachments.length, 1)
assert.equal(store.getSnapshot().editing.attachments[0].name, 'photo.png')
assert.equal(store.getSnapshot().editing.attachments[0].index, 0)
assert.equal(store.getSnapshot().editing.busy, false)
assert.equal(placeholderRegistration.options.select({ sessionId: 'S0' }), 'editing')
assert.equal(placeholderRegistration.options.select({ sessionId: 'OTHER' }), null)
store.cancelEdit('S0')
assert.equal(currentDraft, 'prior draft')
assert.deepEqual(currentAttachmentIds, ['prior-attachment'])
assert.equal(fakeSession.prompt, originalPrompt)
assert.equal(store.getSnapshot().editing, null)
assert.equal(placeholderRegistration.options.select({ sessionId: 'S0' }), null)

// Submitting from the composer routes the edited text plus new attachments to the Host edit RPC.
await store.openEditor('S0', 'M1')
currentAttachmentIds = [...currentAttachmentIds, 'new-attachment']
const inputContent = [
  { type: 'image', mediaType: 'image/png', data: 'aGVsbG8=', name: 'new.png' },
  { type: 'text', text: 'edited first' },
]
store.removeOriginalAttachment('S0', 0)
assert.deepEqual(store.getSnapshot().editing.attachments, [])
const submitted = await fakeSession.prompt(inputContent, 'queue', undefined, 'req-1')
assert.equal(submitted.ok, true)
assert.equal(editCalls.length, 1)
assert.equal(editCalls[0].sessionId, 'S0')
assert.equal(editCalls[0].messageId, 'M1')
assert.equal(editCalls[0].requestId, 'req-1')
assert.deepEqual(editCalls[0].content, inputContent)
assert.deepEqual(editCalls[0].removedAttachmentIndexes, [0])
assert.equal(acceptPromptCalls.length, 1)
assert.equal(acceptPromptCalls[0], 'req-1')
pendingEchoes = [{ requestId: 'req-1', text: 'first message' }]
sessionEntries.length = 0
sessionEntries.push({
  event: {
    type: 'user/message',
    surfaceOp: 'append',
    data: {
      id: 'new-message-id',
      role: 'user',
      content: [
        { type: 'image', attachment: { attachmentId: 'sha256:newimg', name: 'new.png' } },
        { type: 'text', text: 'edited first' },
      ],
      source: { kind: 'user', rpcId: 'req-1' },
    },
  },
})
await sleep(20)
assert.equal(store.getSnapshot().editing, null)
assert.equal(fakeSession.prompt, originalPrompt)
assert.deepEqual(sessionReloads, ['resync', 'refresh:S0'])
assert.equal(store.getSnapshot().notice.code, 'updated')
assert.equal(store.getSnapshot().notice.tone, 'success')
assert.equal(finishedSubmissions.length, 1, 'observed edit echo is explicitly retired after reload')
assert.equal(finishedSubmissions[0].requestId, 'req-1')
assert.equal(finishedSubmissions[0].retirement.reason, 'observed')
assert.equal(finishedSubmissions[0].retirement.attachments[0].attachmentId, 'sha256:newimg')
assert.deepEqual(pendingEchoes, [])

// A zero-modification submission is accepted, reloads the Session, and reports that it was resent.
currentDraft = 'prior draft'
currentAttachmentIds = ['prior-attachment']
editResponse = () => ({
  ok: true,
  value: { ok: true, inPlace: true, unchanged: true, sessionId: 'S0', messageId: 'resent-id', backupFile: 'backup.json' },
})
await store.openEditor('S0', 'M1')
const resent = await fakeSession.prompt([{ type: 'text', text: 'first message' }], 'queue', undefined, 'req-resent')
assert.equal(resent.ok, true)
assert.equal(editCalls.length, 2)
assert.deepEqual(editCalls[1].content, [{ type: 'text', text: 'first message' }])
await sleep(20)
assert.equal(store.getSnapshot().editing, null)
assert.equal(store.getSnapshot().notice.code, 'resent')
assert.equal(store.getSnapshot().notice.tone, 'success')
editResponse = null

// A failed edit keeps the draft and banner, retires the composer echo, and surfaces the localized reason.
currentDraft = 'prior draft'
currentAttachmentIds = ['prior-attachment']
await store.openEditor('S0', 'M1')
currentAttachmentIds = ['prior-attachment', 'new-attachment']
editResponse = () => ({ ok: true, value: { ok: false, code: 'attachment-invalid', message: 'upload expired' } })
const failed = await fakeSession.prompt([{ type: 'file', receiptId: 'gone' }, { type: 'text', text: 'retry text' }], 'queue', undefined, 'req-2')
assert.equal(failed.ok, false)
assert.equal(retireFailedCalls.length, 1)
assert.equal(retireFailedCalls[0], 'req-2')
assert.equal(store.getSnapshot().editing.busy, false)
assert.match(store.getSnapshot().editing.error, /upload expired/)
assert.notEqual(fakeSession.prompt, originalPrompt)
editResponse = null
store.cancelEdit('S0')
assert.equal(store.getSnapshot().editing, null)
assert.equal(currentDraft, 'prior draft', 'cancel restores the draft captured when the edit started')
assert.deepEqual(currentAttachmentIds, ['prior-attachment'], 'new attachments added during edit are removed on cancel')
assert.equal(fakeSession.prompt, originalPrompt)

// Describe failures close nothing and surface a notice.
describeError = 'not-found'
await store.openEditor('S0', 'MISSING')
assert.equal(store.getSnapshot().editing, null)
assert.equal(store.getSnapshot().notice.code, 'not-found')
store.dismissNotice(store.getSnapshot().notice.id)
assert.equal(store.getSnapshot().notice, null)
describeError = 'throw'
await store.openEditor('S0', 'MISSING')
assert.equal(store.getSnapshot().editing, null)
assert.equal(store.getSnapshot().notice.code, 'load-failed')
assert.match(store.getSnapshot().notice.message, /network down/)

// Version paging exposes per-message pager metadata and reloads the Session after switching.
versionCalls.length = 0
versionGroups = [{
  id: 'G1',
  variants: [
    { id: 'V1', messageId: 'M1', index: 0, count: 2 },
    { id: 'V2', messageId: 'M1-edited', index: 1, count: 2 },
  ],
}]
await store.ensureVersions('S0', true)
const oldInfo = store.getSnapshot().versionsBySession.S0.byMessageId.M1
const newInfo = store.getSnapshot().versionsBySession.S0.byMessageId['M1-edited']
assert.equal(oldInfo.count, 2)
assert.equal(oldInfo.prevVariantId, null)
assert.equal(oldInfo.nextVariantId, 'V2')
assert.equal(newInfo.prevVariantId, 'V1')
assert.equal(newInfo.nextVariantId, null)
assert.equal(versionCalls.length, 1)
sessionReloads.length = 0
await store.switchVersion('S0', newInfo, 'prev')
assert.equal(switchCalls.length, 1)
assert.equal(switchCalls[0].groupId, 'G1')
assert.equal(switchCalls[0].fromVariantId, 'V2')
assert.equal(switchCalls[0].targetVariantId, 'V1')
assert.deepEqual(sessionReloads, ['disconnect', 'open', 'refresh:S0'])
assert.equal(versionCalls.length, 2, 'versions are refreshed after switching')
assert.equal(store.getSnapshot().versionBusy, null)
assert.equal(store.getSnapshot().notice.code, 'switched')

console.log('chat-history-editor Host apply and composer edit-mode Client tests passed')

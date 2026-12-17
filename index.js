/**
 * Host half of the chat history editor bundle.
 *
 * Registers one Host Remote namespace so the Client can inspect a sent user
 * message and rewrite the current Session in place without creating a fork.
 */

import { HistoryEditService } from './service.js'

const PACKAGE = 'dsh-chat-history-editor'
const SERVICE = 'chatHistoryEditor'

function strictCodec(name) {
  return {
    mode: 'strict',
    typeSymbol: `${PACKAGE}#${name}`,
    create: () => ({ parse: value => value }),
  }
}

const JSON_CODEC = strictCodec('Json')

function method(name) {
  return {
    id: `${PACKAGE}#${SERVICE}/${name}`,
    service: SERVICE,
    namespace: SERVICE,
    method: name,
    invocation: { kind: 'direct' },
    parameters: [
      { name: 'request', wire: 'request', source: 'json', codec: JSON_CODEC },
    ],
    result: JSON_CODEC,
  }
}

/** Explicit Host descriptors consumed by the Gateway and the Client contribution. */
export const DESCRIPTORS = Object.freeze([
  method('describe'),
  method('edit'),
  method('versions'),
  method('switchVersion'),
])

export const name = 'chat-history-editor'
export const inject = ['typert']

/**
 * Mount the Host service once the Session services it reads are available.
 * @param ctx - Host plugin context.
 */
export function apply(ctx) {
  ctx.inject(['typert', 'sessionController', 'sessionQuery', 'sessions'], (scope) => {
    const service = new HistoryEditService(scope)
    scope.provide(SERVICE, service)
    scope.typert.register({
      package: PACKAGE,
      face: 'host',
      schemas: [],
      model: { services: [], events: [], objects: [] },
      invocations: DESCRIPTORS,
    })
    scope.effect(() => () => service.dispose(), 'chat-history-editor: in-place editor')
  })
}

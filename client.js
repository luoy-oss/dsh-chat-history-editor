window.__ModuleLoader__.load({
  id: 'dsh-chat-history-editor',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const NS = 'chat-history-editor';
    const PACKAGE = 'dsh-chat-history-editor';
    const SERVICE = 'chatHistoryEditor';

    function strictCodec(name) {
      return {
        mode: 'strict',
        typeSymbol: `${PACKAGE}#${name}`,
        create: () => ({ parse: value => value }),
      };
    }

    const JSON_CODEC = strictCodec('Json');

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
      };
    }

    const REMOTE = Object.freeze({
      package: PACKAGE,
      descriptors: Object.freeze([method('describe'), method('edit'), method('versions'), method('switchVersion')]),
    });

    const zh = {
      'action.edit': '编辑消息',
      'banner.title': '正在编辑之前的消息',
      'banner.originalAttachments': '原消息附件 {count} 个，可点击 × 移除',
      'banner.removeAttachment': '移除原附件 {name}',
      'banner.resendHint': '未修改直接发送可重新生成',
      'banner.cancel': '取消',
      'placeholder.editing': '提出后续修改要求',
      'pager.prev': '上一个版本',
      'pager.next': '下一个版本',
      'pager.label': '第 {index} / {count} 个版本',
      'error.notFound': '找不到这条消息。',
      'error.unavailable': '历史消息编辑服务不可用。',
      'error.generic': '操作失败：{message}',
      'error.badRequest': '请求参数无效。',
      'error.unsupported': '当前会话不支持原地编辑。',
      'error.sessionBusy': '会话状态异常，暂时无法原地编辑。',
      'error.sessionRunning': '当前回复还在生成，请等待完成后再切换版本。',
      'error.backupFailed': '保存备份失败，已取消编辑：{message}',
      'error.disposeFailed': '无法暂停当前会话：{message}',
      'error.rewriteFailed': '无法改写会话记录：{message}',
      'error.resumeFailed': '改写后无法恢复会话：{message}',
      'error.promptFailed': '消息已写入，但重新发送失败：{message}',
      'error.attachmentInvalid': '附件无法添加：{message}',
      'error.versionFailed': '会话版本操作失败：{message}',
      'error.versionNotFound': '找不到对应的会话版本。',
      'error.refreshFailed': '消息已更新，但刷新当前会话显示失败，请切换一次会话或手动刷新：{message}',
      'error.inputUnavailable': '当前会话输入框暂不可用，请切换会话后重试。',
      'notice.updated': '已更新当前会话。',
      'notice.resent': '已按原内容重新发送当前消息。',
      'notice.loadFailed': '读取消息失败。',
      'notice.switched': '已切换会话版本。',
    };

    const en = {
      'action.edit': 'Edit message',
      'banner.title': 'Editing a previous message',
      'banner.originalAttachments': 'Original attachments: {count} (click × to remove)',
      'banner.removeAttachment': 'Remove original attachment {name}',
      'banner.resendHint': 'Send unchanged to regenerate',
      'banner.cancel': 'Cancel',
      'placeholder.editing': 'Describe the changes you want',
      'pager.prev': 'Previous version',
      'pager.next': 'Next version',
      'pager.label': 'Version {index} of {count}',
      'error.notFound': 'This message could not be found.',
      'error.unavailable': 'The history editing service is unavailable.',
      'error.generic': 'Failed: {message}',
      'error.badRequest': 'The request is invalid.',
      'error.unsupported': 'This Session cannot be edited in place.',
      'error.sessionBusy': 'This Session is in an unexpected state and cannot be edited right now.',
      'error.sessionRunning': 'A reply is still generating; wait for it to finish before switching versions.',
      'error.backupFailed': 'Could not save a backup; editing was cancelled: {message}',
      'error.disposeFailed': 'Could not pause the current Session: {message}',
      'error.rewriteFailed': 'Could not rewrite the Session history: {message}',
      'error.resumeFailed': 'Could not restore the Session after rewriting it: {message}',
      'error.promptFailed': 'The message was written, but resending it failed: {message}',
      'error.attachmentInvalid': 'Could not add the attachment: {message}',
      'error.versionFailed': 'Conversation version operation failed: {message}',
      'error.versionNotFound': 'The requested conversation version could not be found.',
      'error.refreshFailed': 'The message was updated, but refreshing this conversation failed; switch sessions once or refresh manually: {message}',
      'error.inputUnavailable': 'The composer is unavailable for this Session; switch sessions and try again.',
      'notice.updated': 'Conversation updated.',
      'notice.resent': 'Message resent unchanged.',
      'notice.loadFailed': 'Could not load the message.',
      'notice.switched': 'Conversation version switched.',
    };

    const CSS = [
      '.he-action{display:inline-flex;align-items:center;justify-content:center;flex:none;width:calc(28px + var(--dsh-content-font-delta,0px));height:calc(28px + var(--dsh-content-font-delta,0px));padding:6px;border:none;border-radius:var(--dsw-radius-sm,6px);background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}',
      '.he-action:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}',
      '.he-action:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}',
      '.he-action:disabled{opacity:.35;cursor:default}',
      '.he-action svg{flex:none;width:calc(15px + var(--dsh-content-font-delta,0px));height:calc(15px + var(--dsh-content-font-delta,0px))}',
      '.he-pager{display:inline-flex;align-items:center;gap:2px;margin-left:2px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:20px;white-space:nowrap}',
      '.he-pager-button{display:inline-flex;align-items:center;justify-content:center;flex:none;width:22px;height:22px;padding:0;border:none;border-radius:6px;background:transparent;color:inherit;cursor:pointer}',
      '.he-pager-button:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}',
      '.he-pager-button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}',
      '.he-pager-button:disabled{opacity:.3;cursor:default}',
      '.he-pager-button svg{width:12px;height:12px}',
      '.he-pager-label{min-width:34px;text-align:center;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-secondary);user-select:none}',
      '.he-banner{position:absolute;top:0;left:0;right:0;display:flex;flex-direction:column;background:transparent;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px;cursor:default}',
      '.he-banner-head{display:flex;align-items:center;gap:8px;box-sizing:border-box;height:40px;padding:0 16px;border-bottom:0.5px solid var(--dsw-alias-border-l2)}',
      '[data-composer-card]:has(.he-banner){padding-top:48px}',
      '[data-composer-card]:has(.he-banner-originals){padding-top:98px}',
      '.he-banner-icon{display:inline-flex;align-items:center;justify-content:center;flex:none;color:var(--dsw-alias-label-secondary)}',
      '.he-banner-icon svg{width:14px;height:14px}',
      '.he-banner-title{color:var(--dsw-alias-label-primary);font-weight:500;white-space:nowrap}',
      '.he-banner-note{min-width:0;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.he-banner-error{min-width:0;color:var(--dsw-alias-state-error-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.he-banner-spacer{flex:1 1 auto}',
      '.he-banner-cancel{flex:none;height:28px;padding:0 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;cursor:pointer}',
      '.he-banner-cancel:hover:not(:disabled){background:var(--dsw-alias-bg-layer-1)}',
      '.he-banner-cancel:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}',
      '.he-banner-cancel:disabled{opacity:.45;cursor:default}',
      '.he-banner-originals{display:flex;align-items:center;gap:8px;box-sizing:border-box;height:50px;padding:6px 16px;border-bottom:0.5px solid var(--dsw-alias-border-l2);overflow-x:auto;overflow-y:hidden}',
      '.he-original{display:inline-flex;align-items:center;gap:6px;flex:none;box-sizing:border-box;height:36px;max-width:230px;padding:0 5px 0 4px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:12px;line-height:16px}',
      '.he-original-thumb{display:block;flex:none;width:28px;height:28px;border-radius:5px;object-fit:cover;background:var(--dsw-alias-bg-layer-2)}',
      '.he-original-file-icon{display:inline-flex;align-items:center;justify-content:center;flex:none;width:28px;height:28px;border-radius:5px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary)}',
      '.he-original-file-icon svg{width:16px;height:16px}',
      '.he-original-name{min-width:0;max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.he-original-remove{display:inline-flex;align-items:center;justify-content:center;flex:none;width:18px;height:18px;padding:2px;border:none;border-radius:50%;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}',
      '.he-original-remove:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}',
      '.he-original-remove:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}',
      '.he-original-remove svg{width:10px;height:10px}',
      '.he-placeholder{color:inherit;opacity:1}',
      '.he-toast{position:fixed;left:50%;bottom:32px;transform:translateX(-50%);z-index:1001;display:flex;align-items:flex-start;gap:10px;max-width:min(520px,calc(100vw - 32px));box-sizing:border-box;padding:10px 12px 10px 16px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);box-shadow:var(--dsw-elevation-prominent);font-size:13px;line-height:20px;pointer-events:auto}',
      '.he-toast-error{border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}',
      '.he-toast-text{flex:1 1 auto;min-width:0;overflow-wrap:anywhere}',
      '.he-toast-close{flex:none;display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;margin-top:0;padding:2px;border:none;border-radius:4px;background:transparent;color:inherit;opacity:.75;cursor:pointer}',
      '.he-toast-close:hover{opacity:1}',
      '.he-toast-close:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}',
      '.he-toast-close svg{width:12px;height:12px}',
    ].join('\n');

    function PencilIcon() {
      return h('svg', {
        viewBox: '0 0 16 16',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.4,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        focusable: 'false',
      },
      h('path', { d: 'M11.2 2.5l2.3 2.3-6.7 6.7-3 .7.7-3 6.7-6.7z' }),
      h('path', { d: 'M9.7 4l2.3 2.3' }));
    }

    function CloseIcon() {
      return h('svg', {
        viewBox: '0 0 16 16',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.4,
        strokeLinecap: 'round',
        'aria-hidden': true,
        focusable: 'false',
      },
      h('path', { d: 'M4 4l8 8' }),
      h('path', { d: 'M12 4l-8 8' }));
    }

    function FileIcon() {
      return h('svg', {
        viewBox: '0 0 16 16',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.3,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        focusable: 'false',
      },
      h('path', { d: 'M3.5 2.5h5.2l3.3 3.3v7.7h-8.5z' }),
      h('path', { d: 'M8.7 2.5V6h3.3' }));
    }

    function ChevronIcon({ direction }) {
      return h('svg', {
        viewBox: '0 0 16 16',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.5,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        focusable: 'false',
      }, h('path', { d: direction === 'prev' ? 'M10 3.5L5.5 8 10 12.5' : 'M6 3.5L10.5 8 6 12.5' }));
    }

    function messageOf(error) {
      return error && error.message ? error.message : String(error);
    }

    function editErrorText(error, t) {
      if (!error) return null;
      switch (error.code) {
        case 'unavailable': return t('error.unavailable');
        case 'bad-request': return t('error.badRequest');
        case 'unsupported': return t('error.unsupported');
        case 'session-busy': return t('error.sessionBusy');
        case 'session-running': return t('error.sessionRunning');
        case 'backup-failed': return t('error.backupFailed', { message: error.message || '' });
        case 'dispose-failed': return t('error.disposeFailed', { message: error.message || '' });
        case 'rewrite-failed': return t('error.rewriteFailed', { message: error.message || '' });
        case 'resume-failed': return t('error.resumeFailed', { message: error.message || '' });
        case 'prompt-failed': return t('error.promptFailed', { message: error.message || '' });
        case 'attachment-invalid': return t('error.attachmentInvalid', { message: error.message || '' });
        case 'version-failed': return t('error.versionFailed', { message: error.message || '' });
        case 'version-not-found': return t('error.versionNotFound');
        case 'not-found': return t('error.notFound');
        default: return error.message ? t('error.generic', { message: error.message }) : t('error.generic', { message: error.code || 'unknown' });
      }
    }

    function noticeText(notice, t) {
      if (notice.code === 'updated') return t('notice.updated');
      if (notice.code === 'resent') return t('notice.resent');
      if (notice.code === 'switched') return t('notice.switched');
      if (notice.code === 'edit-failed') return notice.message || t('error.generic', { message: '' });
      if (notice.code === 'unavailable') return t('error.unavailable');
      if (notice.code === 'not-found') return t('error.notFound');
      if (notice.code === 'input-unavailable') return t('error.inputUnavailable');
      if (notice.code === 'refresh-failed') return t('error.refreshFailed', { message: notice.message || '' });
      if (notice.code === 'load-failed') return notice.message ? t('error.generic', { message: notice.message }) : t('notice.loadFailed');
      return t('error.generic', { message: notice.message || notice.code || 'unknown' });
    }

    function preferredTimeZone() {
      try {
        if (typeof Intl !== 'undefined' && Intl.DateTimeFormat) {
          const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
          if (typeof zone === 'string' && zone !== '') return zone;
        }
      } catch (error) { /* Time zone metadata is optional. */ }
      return undefined;
    }

    function createHistoryStore(api, options) {
      const t = options.translate;
      let state = { editing: null, notice: null, versionsBySession: {}, versionBusy: null };
      const listeners = new Set();
      let noticeSeq = 0;
      let editSeq = 0;
      let current = null;
      const versionLoads = new Map();
      const versionLoaded = new Set();

      function getSnapshot() {
        return state;
      }

      function subscribe(listener) {
        listeners.add(listener);
        return () => { listeners.delete(listener); };
      }

      function publish(next) {
        state = next;
        for (const listener of [...listeners]) {
          try { listener(); } catch (error) { console.error('[chat-history-editor] store listener failed:', error); }
        }
      }

      function syncEditing() {
        publish({
          ...state,
          editing: current === null ? null : {
            sessionId: current.sessionId,
            token: current.token,
            messageId: current.messageId,
            originalText: current.originalText,
            attachments: current.attachments,
            busy: current.busy,
            error: current.error,
          },
        });
      }

      function showNotice(code, tone, message) {
        const id = ++noticeSeq;
        publish({ ...state, notice: { id, code, tone: tone || 'error', message: message || '' } });
      }

      function revokePreviews(record) {
        if (!record || !record.previewUrls) return;
        for (const url of record.previewUrls) {
          try { URL.revokeObjectURL(url); } catch (error) { /* Best effort. */ }
        }
        record.previewUrls.clear();
      }

      function removeOriginalAttachment(sessionId, index) {
        if (current === null || current.sessionId !== sessionId || current.busy) return;
        const item = current.attachments.find(candidate => candidate.index === index);
        if (!item) return;
        current.attachments = current.attachments.filter(candidate => candidate.index !== index);
        if (item.previewUrl) {
          try { URL.revokeObjectURL(item.previewUrl); } catch (error) { /* Best effort. */ }
          current.previewUrls.delete(item.previewUrl);
        }
        syncEditing();
      }

      async function loadAttachmentPreviews(record) {
        if (!record.session || typeof record.session.readAttachment !== 'function'
          || typeof Blob === 'undefined' || typeof URL === 'undefined'
          || typeof URL.createObjectURL !== 'function') return;
        for (const item of record.attachments) {
          if (item.type !== 'image' || !item.attachment || typeof item.attachment.attachmentId !== 'string') continue;
          try {
            const result = await record.session.readAttachment(item.attachment);
            if (!result || !result.ok || !result.value || !result.value.data || current !== record) continue;
            if (!record.attachments.some(candidate => candidate.index === item.index)) continue;
            const blob = new Blob([result.value.data], { type: item.attachment.mediaType || 'image/*' });
            const url = URL.createObjectURL(blob);
            const live = record.attachments.find(candidate => candidate.index === item.index);
            if (!live) {
              URL.revokeObjectURL(url);
              continue;
            }
            live.previewUrl = url;
            record.previewUrls.add(url);
            syncEditing();
          } catch (error) {
            /* Keep the file-style placeholder when a preview cannot be loaded. */
          }
        }
      }

      async function ensureVersions(sessionId, force) {
        if (!api || typeof api.versions !== 'function' || !sessionId) return;
        if (force !== true && versionLoaded.has(sessionId)) return;
        if (versionLoads.has(sessionId)) return versionLoads.get(sessionId);
        const promise = (async () => {
          let result;
          try {
            result = await api.versions({ sessionId });
          } catch (error) {
            return;
          }
          if (!result || !result.ok) return;
          const value = result.value;
          if (!value || value.ok === false) return;
          const byMessageId = {};
          const groups = [];
          for (const group of Array.isArray(value.groups) ? value.groups : []) {
            if (!group || typeof group.id !== 'string') continue;
            const variants = Array.isArray(group.variants) ? group.variants : [];
            variants.forEach((variant, index) => {
              if (!variant || typeof variant.messageId !== 'string' || typeof variant.id !== 'string') return;
              byMessageId[variant.messageId] = {
                sessionId,
                groupId: group.id,
                variantId: variant.id,
                index,
                count: variants.length,
                prevVariantId: index > 0 ? variants[index - 1].id : null,
                nextVariantId: index < variants.length - 1 ? variants[index + 1].id : null,
              };
            });
            groups.push({ ...group, variants });
          }
          versionLoaded.add(sessionId);
          publish({
            ...state,
            versionsBySession: { ...state.versionsBySession, [sessionId]: { groups, byMessageId } },
          });
        })();
        versionLoads.set(sessionId, promise);
        try {
          await promise;
        } finally {
          versionLoads.delete(sessionId);
        }
      }

      async function switchVersion(sessionId, info, direction) {
        if (!api || typeof api.switchVersion !== 'function') {
          showNotice('unavailable', 'error');
          return;
        }
        if (state.versionBusy !== null || current !== null || !info) return;
        const targetVariantId = direction === 'prev' ? info.prevVariantId : info.nextVariantId;
        if (!targetVariantId) return;
        publish({ ...state, versionBusy: sessionId });
        let result;
        try {
          result = await api.switchVersion({
            sessionId,
            groupId: info.groupId,
            fromVariantId: info.variantId,
            targetVariantId,
          });
        } catch (error) {
          result = { ok: false, error: { message: messageOf(error) } };
        }
        let failure = null;
        if (!result.ok) {
          failure = { code: 'failed', message: result.error && result.error.message ? result.error.message : '' };
        } else {
          const value = result.value;
          if (!value || value.ok === false) {
            failure = {
              code: value && value.code ? value.code : 'failed',
              message: value && value.message ? value.message : '',
            };
          }
        }
        if (failure !== null) {
          publish({ ...state, versionBusy: null });
          showNotice('edit-failed', 'error', editErrorText(failure, t));
          return;
        }
        try {
          await options.reloadSession(sessionId, { fullReset: true });
          await ensureVersions(sessionId, true);
          publish({ ...state, versionBusy: null });
          showNotice('switched', 'success');
        } catch (error) {
          publish({ ...state, versionBusy: null });
          showNotice('refresh-failed', 'error', messageOf(error));
        }
      }

      function restorePrompt(record) {
        const session = record.session;
        if (!session) return;
        try {
          if (record.hadOwnPrompt) session.prompt = record.originalPrompt;
          else if (session.prompt === record.wrappedPrompt) delete session.prompt;
        } catch (error) {
          try { session.prompt = record.originalPrompt; } catch (ignored) { /* Best effort. */ }
        }
      }

      function restoreDraft(record) {
        try {
          const input = record.input;
          const snapshot = input.state.getSnapshot();
          input.setDraft(record.previousDraft);
          for (const id of snapshot.attachmentIds) {
            if (!record.previousAttachmentIds.includes(id)) {
              if (input.removeAttachment(id) && options.conversation
                && typeof options.conversation.releaseDraftAttachment === 'function') {
                options.conversation.releaseDraftAttachment(id);
              }
            }
          }
          if (typeof input.focus === 'function') input.focus();
        } catch (error) {
          console.warn('[chat-history-editor] draft restore failed:', error);
        }
      }

      function cleanupRecord(record, restore) {
        restorePrompt(record);
        if (restore) restoreDraft(record);
        revokePreviews(record);
        if (current === record) {
          current = null;
          syncEditing();
        }
      }

      function cancelEdit(sessionId) {
        if (current === null) return;
        if (sessionId !== undefined && current.sessionId !== sessionId) return;
        if (current.busy) return;
        cleanupRecord(current, true);
      }

      async function submitComposerEdit(record, content, requestId, signal) {
        if (current !== record) {
          return { ok: false, error: { code: 'chat-history-editor', message: t('error.generic', { message: 'edit mode ended' }) } };
        }
        if (record.busy) {
          return { ok: false, error: { code: 'chat-history-editor', message: t('error.generic', { message: 'edit already in progress' }) } };
        }
        if (signal && signal.aborted) {
          return { ok: false, error: { code: 'gateway/cancelled', message: 'cancelled' } };
        }
        record.busy = true;
        record.error = null;
        try {
          const snap = record.input.state.getSnapshot();
          record.submittedAttachmentIds = Array.isArray(snap.attachmentIds) ? [...snap.attachmentIds] : [];
        } catch (error) {
          record.submittedAttachmentIds = [];
        }
        syncEditing();
        const clientTimeZone = preferredTimeZone();
        const removedAttachmentIndexes = (record.originalAttachmentIndexes || []).filter(
          index => !record.attachments.some(item => item.index === index),
        );
        let result;
        try {
          result = await api.edit({
            sessionId: record.sessionId,
            messageId: record.messageId,
            content: Array.isArray(content) ? content : [],
            ...(removedAttachmentIndexes.length > 0 ? { removedAttachmentIndexes } : {}),
            ...(typeof requestId === 'string' && requestId !== '' ? { requestId } : {}),
            ...(clientTimeZone === undefined ? {} : { clientTimeZone }),
          });
        } catch (error) {
          result = { ok: false, error: { message: messageOf(error) } };
        }
        let failure = null;
        let unchanged = false;
        if (!result.ok) {
          failure = { code: 'failed', message: result.error && result.error.message ? result.error.message : '' };
        } else {
          const value = result.value;
          if (!value || value.ok === false) {
            failure = {
              code: value && value.code ? value.code : 'failed',
              message: value && value.message ? value.message : '',
            };
          } else {
            unchanged = value.unchanged === true;
          }
        }
        if (failure !== null) {
          const text = editErrorText(failure, t);
          if (current === record) {
            record.busy = false;
            record.error = text;
            syncEditing();
          }
          if (typeof requestId === 'string' && requestId !== ''
            && typeof record.session.retireFailedSubmission === 'function') {
            try { record.session.retireFailedSubmission(requestId); } catch (error) { /* Best effort. */ }
          }
          return { ok: false, error: { code: failure.code || 'chat-history-editor', message: text } };
        }
        record.unchanged = unchanged;
        if (typeof requestId === 'string' && requestId !== ''
          && typeof record.session.acceptPrompt === 'function') {
          try { record.session.acceptPrompt(requestId); } catch (error) { /* Best effort. */ }
        }
        window.setTimeout(() => { void completeComposerEdit(record); }, 0);
        return { ok: true, value: { accepted: true } };
      }

      async function completeComposerEdit(record) {
        if (current !== record) return;
        restorePrompt(record);
        revokePreviews(record);
        current = null;
        syncEditing();
        if (options.conversation && typeof options.conversation.releaseDraftAttachment === 'function') {
          for (const id of record.submittedAttachmentIds || []) {
            try { options.conversation.releaseDraftAttachment(id); } catch (error) { /* Best effort. */ }
          }
        }
        try {
          await options.reloadSession(record.sessionId);
          await ensureVersions(record.sessionId, true);
          showNotice(record.unchanged ? 'resent' : 'updated', 'success');
        } catch (error) {
          showNotice('refresh-failed', 'error', messageOf(error));
        }
      }

      async function openEditor(sessionId, messageId) {
        if (!api) {
          showNotice('unavailable', 'error');
          return;
        }
        if (current !== null) {
          if (current.busy) return;
          if (current.sessionId === sessionId && current.messageId === messageId) {
            try { current.input.focus(); } catch (error) { /* Best effort. */ }
            return;
          }
          cleanupRecord(current, true);
        }
        const result = await api.describe({ sessionId, messageId }).catch(error => ({
          ok: false,
          error: { message: messageOf(error) },
        }));
        if (!result.ok) {
          showNotice('load-failed', 'error', result.error && result.error.message);
          return;
        }
        const value = result.value;
        if (!value || value.ok === false) {
          if (value && value.code === 'not-found') showNotice('not-found', 'error');
          else showNotice('load-failed', 'error', value && value.message);
          return;
        }
        const message = value.value || {};
        const binding = options.sessions && typeof options.sessions.binding === 'function'
          ? options.sessions.binding(sessionId)
          : undefined;
        const session = binding && binding.session;
        let input;
        try {
          input = binding && options.conversation && options.conversation.input
            && typeof options.conversation.input.for === 'function'
            ? options.conversation.input.for(binding.ctx)
            : undefined;
        } catch (error) {
          input = undefined;
        }
        if (!session || !input || typeof session.prompt !== 'function'
          || typeof input.setDraft !== 'function' || typeof input.state.getSnapshot !== 'function') {
          showNotice('input-unavailable', 'error');
          return;
        }
        const snapshot = input.state.getSnapshot();
        const token = ++editSeq;
        const describedAttachments = Array.isArray(message.attachments)
          ? message.attachments.map((item, index) => ({
            ...item,
            index: typeof item.index === 'number' ? item.index : index,
          }))
          : [];
        const record = {
          token,
          sessionId,
          messageId,
          originalText: typeof message.text === 'string' ? message.text : '',
          attachments: describedAttachments.map(item => ({ ...item })),
          originalAttachmentIndexes: describedAttachments.map(item => item.index),
          previewUrls: new Set(),
          busy: false,
          error: null,
          session,
          input,
          previousDraft: typeof snapshot.draft === 'string' ? snapshot.draft : '',
          previousAttachmentIds: Array.isArray(snapshot.attachmentIds) ? [...snapshot.attachmentIds] : [],
        };
        const originalPrompt = session.prompt;
        record.originalPrompt = originalPrompt;
        record.hadOwnPrompt = Object.prototype.hasOwnProperty.call(session, 'prompt');
        record.wrappedPrompt = async function wrappedPrompt(content, mode, signal, requestId) {
          if (current !== record) return originalPrompt.apply(session, [content, mode, signal, requestId]);
          return submitComposerEdit(record, content, requestId, signal);
        };
        try {
          session.prompt = record.wrappedPrompt;
          input.setDraft(record.originalText);
          if (typeof input.focus === 'function') input.focus();
        } catch (error) {
          restorePrompt(record);
          showNotice('input-unavailable', 'error', messageOf(error));
          return;
        }
        current = record;
        syncEditing();
        void loadAttachmentPreviews(record);
      }

      function dismissNotice(id) {
        if (!state.notice || state.notice.id !== id) return;
        publish({ ...state, notice: null });
      }

      function dispose() {
        if (current !== null) cleanupRecord(current, true);
      }

      return {
        getSnapshot,
        subscribe,
        openEditor,
        cancelEdit,
        removeOriginalAttachment,
        ensureVersions,
        switchVersion,
        dismissNotice,
        dispose,
      };
    }

    function UserMessageActions({ messageId, openEditor, useHistoryEdit, switchVersion, useSession, t }) {
      const info = useHistoryEdit(state => {
        for (const versions of Object.values(state.versionsBySession || {})) {
          if (versions && versions.byMessageId && versions.byMessageId[messageId]) {
            return versions.byMessageId[messageId];
          }
        }
        return null;
      });
      const busy = useHistoryEdit(state => state.versionBusy !== null || state.editing !== null);
      const running = useSession(s => s.running);
      return h(React.Fragment, null,
        h('button', {
          type: 'button',
          className: 'he-action',
          title: t('action.edit'),
          'aria-label': t('action.edit'),
          onClick: () => openEditor(messageId),
        }, h(PencilIcon)),
        info && info.count > 1
          ? h('span', { className: 'he-pager', role: 'group', 'aria-label': t('pager.label', { index: info.index + 1, count: info.count }) },
            h('button', {
              type: 'button',
              className: 'he-pager-button',
              title: t('pager.prev'),
              'aria-label': t('pager.prev'),
              disabled: busy || running || !info.prevVariantId,
              onClick: () => switchVersion(info, 'prev'),
            }, h(ChevronIcon, { direction: 'prev' })),
            h('span', { className: 'he-pager-label', title: t('pager.label', { index: info.index + 1, count: info.count }) },
              `${info.index + 1} / ${info.count}`),
            h('button', {
              type: 'button',
              className: 'he-pager-button',
              title: t('pager.next'),
              'aria-label': t('pager.next'),
              disabled: busy || running || !info.nextVariantId,
              onClick: () => switchVersion(info, 'next'),
            }, h(ChevronIcon, { direction: 'next' })))
          : null);
    }

    function EditModeBanner({ sessionId, useHistoryEdit, cancelEdit, removeOriginalAttachment, ensureVersions, t }) {
      const editing = useHistoryEdit(state => state.editing);
      React.useEffect(() => {
        if (sessionId) void ensureVersions(sessionId);
      }, [sessionId, ensureVersions]);
      if (!editing || editing.sessionId !== sessionId) return null;
      const attachments = Array.isArray(editing.attachments) ? editing.attachments : [];
      const renderOriginal = (item) => {
        const name = item && typeof item.name === 'string' && item.name !== '' ? item.name : String(item?.type || 'attachment');
        const removeLabel = t('banner.removeAttachment', { name });
        return h('span', {
          key: `${item?.index}:${item?.attachment?.attachmentId || name}`,
          className: 'he-original',
          title: name,
        },
        item?.type === 'image' && item.previewUrl
          ? h('img', { className: 'he-original-thumb', src: item.previewUrl, alt: '' })
          : h('span', { className: 'he-original-file-icon' }, h(FileIcon)),
        h('span', { className: 'he-original-name' }, name),
        h('button', {
          type: 'button',
          className: 'he-original-remove',
          title: removeLabel,
          'aria-label': removeLabel,
          onClick: () => removeOriginalAttachment(item.index),
        }, h(CloseIcon)));
      };
      return h('div', {
        className: 'he-banner',
        role: 'status',
        onMouseDown: (event) => { event.stopPropagation(); },
      },
        h('div', { className: 'he-banner-head' },
          h('span', { className: 'he-banner-icon' }, h(PencilIcon)),
          h('span', { className: 'he-banner-title' }, t('banner.title')),
          editing.error
            ? h('span', { className: 'he-banner-error', role: 'alert', title: editing.error }, editing.error)
            : attachments.length > 0
              ? h('span', { className: 'he-banner-note' }, t('banner.originalAttachments', { count: attachments.length }))
              : h('span', { className: 'he-banner-note' }, t('banner.resendHint')),
          h('span', { className: 'he-banner-spacer' }),
          h('button', {
            type: 'button',
            className: 'he-banner-cancel',
            disabled: editing.busy,
            onClick: cancelEdit,
          }, t('banner.cancel'))),
        attachments.length > 0
          ? h('div', { className: 'he-banner-originals' }, attachments.map(renderOriginal))
          : null);
    }

    function EditPlaceholder({ matched, t }) {
      if (!matched) return null;
      return h('span', { className: 'he-placeholder' }, t('placeholder.editing'));
    }

    function NoticeOverlay({ useHistoryEdit, dismissNotice, t }) {
      const notice = useHistoryEdit(state => state.notice);
      const noticeId = notice ? notice.id : null;
      React.useEffect(() => {
        if (noticeId === null) return undefined;
        const timer = window.setTimeout(() => { dismissNotice(noticeId); }, 4500);
        return () => { window.clearTimeout(timer); };
      }, [noticeId, dismissNotice]);
      return h(React.Fragment, null,
        h('style', { dangerouslySetInnerHTML: { __html: CSS } }),
        notice
          ? h('div', {
            className: notice.tone === 'success' ? 'he-toast' : 'he-toast he-toast-error',
            role: notice.tone === 'success' ? 'status' : 'alert',
            'aria-live': notice.tone === 'success' ? 'polite' : 'assertive',
          },
          h('span', { className: 'he-toast-text' }, noticeText(notice, t)),
          h('button', {
            type: 'button',
            className: 'he-toast-close',
            title: t('banner.cancel'),
            'aria-label': t('banner.cancel'),
            onClick: () => dismissNotice(notice.id),
          }, h(CloseIcon)))
          : null);
    }

    async function apply(ctx) {
      const locale = ctx.get('locale');
      ctx.effect(() => locale.register(NS, { zh, en }), 'chat-history-editor: dictionaries');
      const translate = locale.bind(NS);
      const remote = ctx.get('remote');
      let api = null;
      try {
        await remote.$mount(REMOTE);
        api = ctx.get('remote:chatHistoryEditor')
          || ctx.get('remote.chatHistoryEditor')
          || (ctx.remote && ctx.remote.chatHistoryEditor)
          || null;
      } catch (error) {
        console.error('[chat-history-editor] failed to mount the Host remote:', error);
      }
      if (!api) console.warn('[chat-history-editor] Host service unavailable; editing actions will report an error.');
      const sessionsService = ctx.get('sessions');
      const conversation = ctx.get('conversation');
      const retireObservedEchoes = (binding) => {
        const session = binding && binding.session;
        const snapshot = session && typeof session.getSnapshot === 'function' ? session.getSnapshot() : undefined;
        const pending = snapshot && Array.isArray(snapshot.pendingSubmissions) ? snapshot.pendingSubmissions : [];
        if (pending.length === 0) return;
        const entries = binding.eventSource && typeof binding.eventSource.getSnapshot === 'function'
          ? binding.eventSource.getSnapshot().entries || []
          : [];
        const observed = new Map();
        for (const entry of entries) {
          const event = entry && entry.event ? entry.event : entry;
          if (!event || event.type !== 'user/message' || event.surfaceOp !== 'append') continue;
          const source = event.data && event.data.source;
          if (!source || source.kind !== 'user' || typeof source.rpcId !== 'string') continue;
          const content = Array.isArray(event.data.content) ? event.data.content : [];
          observed.set(source.rpcId, content
            .filter(block => block && (block.type === 'image' || block.type === 'file') && block.attachment)
            .map(block => block.attachment));
        }
        for (const echo of pending) {
          const attachments = observed.get(echo.requestId);
          if (attachments === undefined) continue;
          try {
            if (typeof session.finishSubmission === 'function') {
              session.finishSubmission(echo.requestId, { reason: 'observed', attachments });
            } else if (typeof session.scheduleObservedRetirement === 'function') {
              session.scheduleObservedRetirement(echo.requestId, attachments);
            }
          } catch (error) {
            console.warn('[chat-history-editor] could not retire a pending submission echo:', error);
          }
        }
      };
      const reloadSession = async (sessionId, reloadOptions = {}) => {
        const binding = sessionsService && typeof sessionsService.binding === 'function'
          ? sessionsService.binding(sessionId)
          : undefined;
        const session = binding && binding.session;
        if (!session || (typeof session.resync !== 'function'
          && (typeof session.disconnect !== 'function' || typeof session.open !== 'function'))) {
          throw new Error('current session history could not be reloaded');
        }
        if (reloadOptions.fullReset !== true && typeof session.resync === 'function') {
          // Keep the old view mounted until the replacement window arrives;
          // disconnect() clears the event source and causes a visible blank frame.
          await session.resync();
        } else {
          await session.disconnect();
          await session.open();
        }
        retireObservedEchoes(binding);
        try {
          if (typeof sessionsService.refreshProjections === 'function') await sessionsService.refreshProjections(sessionId);
        } catch (error) {
          console.warn('[chat-history-editor] projection refresh failed:', error);
        }
      };
      const store = createHistoryStore(api, {
        translate,
        sessions: sessionsService,
        conversation,
        reloadSession,
      });
      ctx.effect(() => () => { store.dispose(); }, 'chat-history-editor: edit mode');
      ctx.slots.inject('conversation.chat.user-actions', () => ctx.slots.register({
        name: 'conversation.chat.user-actions',
        id: 'history-edit',
        order: 10,
        locale: NS,
        inject: (sessionId) => ({
          hooks: { historyEdit: store },
          openEditor: (messageId) => { void store.openEditor(sessionId, messageId); },
          switchVersion: (info, direction) => { void store.switchVersion(sessionId, info, direction); },
        }),
      }, UserMessageActions));
      ctx.slots.inject('conversation.input.overlay', () => ctx.slots.register({
        name: 'conversation.input.overlay',
        id: 'history-edit-banner',
        order: 5,
        locale: NS,
        inject: (sessionId) => ({
          hooks: { historyEdit: store },
          cancelEdit: () => { store.cancelEdit(sessionId); },
          removeOriginalAttachment: (index) => { store.removeOriginalAttachment(sessionId, index); },
          ensureVersions: store.ensureVersions,
        }),
      }, EditModeBanner));
      ctx.slots.inject('conversation.input.placeholder', () => ctx.slots.register({
        name: 'conversation.input.placeholder',
        select: (owner) => {
          const editing = store.getSnapshot().editing;
          return editing && editing.sessionId === owner.sessionId ? 'editing' : null;
        },
        locale: NS,
      }, EditPlaceholder));
      ctx.slots.inject('shell.overlay', () => ctx.slots.register({
        name: 'shell.overlay',
        id: 'history-edit-notice',
        order: 100,
        locale: NS,
        inject: () => ({
          hooks: { historyEdit: store },
          dismissNotice: (id) => { store.dismissNotice(id); },
        }),
      }, NoticeOverlay));
    }

    return {
      inject: ['slots', 'locale', 'remote', 'sessions', 'conversation'],
      apply,
    };
  },
});

# dsh-chat-history-editor

在 DeepSeek Harness（DSH）对话中**原地编辑已发送的用户消息**：复用主输入框，原消息附件默认保留并可按需移除，还能继续添加新图片/文件附件；提交后直接替换当前会话中该消息及其后的内容，不创建新分支，也不新建会话。

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/luoy-oss/dsh-chat-history-editor)](https://github.com/luoy-oss/dsh-chat-history-editor/releases)

`Compatible with: dsh 0.3.0-rc.2, dsh 0.4.0-rc.1`

安装（GitHub ref，锁定到发布 tag）：

```bash
dsh plugin add github:luoy-oss/dsh-chat-history-editor#v1.0.0
```

<p align="center">
  <img src="icon.svg" alt="dsh-chat-history-editor icon" width="72" height="72">
</p>

## 功能

- **原地编辑，不建分支**：编辑某条用户消息后，直接在当前 Session 里截断这条消息及其后的全部内容，并把修改后的消息作为下一轮重新发送。Session ID、标题、工作区和侧栏位置保持不变。
- **复用主输入框**：点击消息旁的铅笔按钮后不再弹出独立窗口。输入框卡片顶部出现“正在编辑之前的消息”提示行和“取消”按钮，原消息文字自动填入输入框，可直接修改。
- **支持附件**：原消息已有的图片、文件附件会显示在编辑提示条下方，带 `×` 可逐个移除；默认保留的附件会随修改后的消息重新发送。编辑时还能用输入框原有的 `+`、粘贴或拖拽添加新的附件。
- **支持 0 修改提交**：进入编辑模式后不修改任何文字或附件、直接按发送也可以提交；会按原内容重新发送这条消息并重新生成回复，适合只重试生成或重置后续对话的场景。
- **对话版本翻页**：每次编辑都会保留编辑前的完整对话作为一个版本；消息操作区会出现 `< 1 / 2 >` 左右翻页控件，可在同一 Session 内来回切换不同版本的对话并刷新当前视图，不创建新的分支会话。
- **取消可恢复**：点击“取消”恢复进入编辑前的输入框文字和附件，并移除编辑期间新加的草稿附件。
- **无整页刷新**：提交后只重新加载当前会话的对话区域，不刷新整个页面，不重启 DSH，其他会话不受影响。
- **清理旧报错**：截断点落在目标消息之前完整回合的边界上，并会跳过旧版本留下的空“已中断”回合，避免出现假的“任务已停止 / DSH 进程在本轮完成前退出”。
- **自动备份**：每次改写前把完整的旧会话日志保存到 `$DSH_HOME/chat-history-editor/backups/`（默认 `~/.dsh/chat-history-editor/backups/`），每个会话保留最近 5 份。
- **失败回滚**：会话文件使用临时文件 + 原子替换；改写或恢复会话失败时会还原原始会话文件。

## 安装

### GitHub tag（推荐，可复现）

```bash
dsh plugin add github:luoy-oss/dsh-chat-history-editor#v1.0.0
```

### GitHub 默认分支（跟随最新代码）

```bash
dsh plugin add github:luoy-oss/dsh-chat-history-editor
```

### Release tarball

从 [Releases](https://github.com/luoy-oss/dsh-chat-history-editor/releases) 下载对应版本的 `.tgz`，再执行：

```bash
dsh plugin add https://github.com/luoy-oss/dsh-chat-history-editor/releases/download/v1.0.0/dsh-chat-history-editor-1.0.0.tgz
```

> 本插件只通过 GitHub 发布，不发布到 npm。安装后如当前页面未出现新按钮，刷新一次页面加载插件前端即可。

## 使用

1. 打开任意已有用户消息的会话。
2. 将鼠标移到某条用户消息上，点击操作行里的铅笔按钮。
3. 输入框卡片顶部出现 **“正在编辑之前的消息”**，输入框内是原消息文字；原消息若有附件，提示条下方会显示可移除的缩略图/文件条目，点击其上的 `×` 即可移除该原附件。
4. 像平常发消息一样修改文字，或通过 `+`、粘贴、拖拽添加新的图片/文件附件，然后按发送。
5. 提交后当前会话从这条消息开始原地更新，并重新生成回复。
6. 若想放弃编辑，点击提示行右侧的 **“取消”**。

> 如果不做任何修改直接发送，也会把当前消息原样重新发送并重新生成回复；只有编辑后变成完全空内容（无文字、无原附件、无新附件）时才会被拒绝。

### 版本翻页

- 编辑某条消息后，该消息旁会出现类似 `< 2 / 2 >` 的翻页控件：
  - 左箭头切回上一个版本，右箭头切到下一个版本；
  - 新编辑出的消息默认是最后一个版本（例如 `2 / 2`）；
  - 同一消息可以继续编辑，版本数会递增（例如 `3 / 3`）。
- 翻页会**原地切换当前 Session 的完整对话内容**并刷新视图，不新建 Session、不产生侧栏分支。
- 离开一个版本时，插件会把当前对话（包括之后新增的消息和助手回复）保存回该版本；因此每个版本都保留自己的后续对话。
- 翻页时如果当前回复仍在生成，会提示等待完成后再切换，避免把未完成的回合存进版本快照。
- 版本索引和快照保存在 `$DSH_HOME/chat-history-editor/versions/<sessionId>/`，与备份目录分开；新快照使用原始会话 artifact 二进制副本（`.session`），旧 JSON 快照会在首次切换时自动转换。目前不会自动清理版本快照，删除会话版本记录前请先确认不再需要。

## 行为说明

### 截断与重发

编辑会从目标消息开始替换当前对话，包括助手回复、工具调用、排队输入和后续轮次；这是原地编辑的预期行为。被替换前的完整旧对话会保留为一个版本，可通过消息旁的翻页控件切回，同时也会保存在备份文件中。

提交不要求必须修改内容：0 修改提交会保留原文字和原附件、重新发送这条消息并重新生成后续回复，完成后提示“已按原内容重新发送当前消息”。如果编辑后既没有文字也没有任何附件，则会提示不能为空并保持会话不变。

### 备份与恢复

- 备份位置：`$DSH_HOME/chat-history-editor/backups/<sessionId>-<时间戳>.json`
- 默认 `DSH_HOME` 为 `~/.dsh`；每个会话保留最近 5 份备份。
- 备份是完整旧会话 JSON（含 `header`、`inheritedEventCount` 和 `events`），如需手工恢复请在 DSH 关闭对应会话后操作，并先保留一份当前会话文件副本。

### 数据与隐私

- 插件在本地改写当前会话的 JSONL 持久化文件，不发送额外的网络请求，也不收集遥测数据。
- 提交编辑后会按正常对话流程请求当前配置的模型生成新回复。
- 附件沿用 DSH 自己的上传与存储链路；未移除的原附件引用会被保留，新附件在提交时由 DSH 附件服务落盘。

## 兼容性与限制

- 适配 `dsh 0.3.0-rc.2` 与 `dsh 0.4.0-rc.1`（`engines.dsh` 为 `^0.3.0-rc.2 || ^0.4.0-rc.1`）；依赖 DSH 的会话持久化格式（当前为 `session.v4.jsonl.zstd` / `session.v4.jsonl`）、DeepSeek Harness Client Slot 和 Agent 生命周期行为。DSH 升级后如失效请先检查兼容性。
- 仅支持本地 JSONL 会话存储；其他存储后端会直接报错并保持会话不变。
- 不支持编辑助手回复、系统注入的上下文消息或 subagent 会话。
- 编辑时可以移除原消息已有附件并新增附件；原附件移除会随本次编辑一起生效，取消编辑则不会改变原消息。
- 编辑时会短暂停止当前会话的 Agent，把改写后的同一个 Session 恢复后继续生成；DSH 进程、其他会话和当前页面本身不会重启。
- 会话恢复时沿用同一 Session 中已记录的模型选择和 Agent 预设。
- 旧版本曾创建的分支会话和 `branches.json` 不会自动删除；它们与本版本的原地编辑无关，可以手动归档或忽略。

## 开发与测试

仓库不需要安装依赖；运行时文件为纯 ESM / 浏览器模块：

- `index.js`：Host 插件入口与 Remote 描述符。
- `service.js`：Host 端原地改写、备份、优雅释放/恢复当前 Agent 与会话、新附件准入。
- `rewrite.js`：JSONL / Zstandard 会话文件的原子改写与校验辅助。
- `versions.js`：对话版本索引、压缩快照存储与版本切换辅助。
- `client.js`：Client 端消息操作按钮、输入框顶部编辑提示行、占位文案、提交拦截与会话刷新。
- `locale/`、`icon.svg`：插件元数据与图标。

本地校验：

```bash
node --check index.js
node --check service.js
node --check rewrite.js
node --check versions.js
node --check client.js
node tests/test-chat-history-editor.mjs
node tests/test-chat-history-editor-client.mjs
```

## 发布流程

本仓库没有单独的 CI；只有发布工作流 [`.github/workflows/release.yml`](.github/workflows/release.yml)：

- 触发条件：推送形如 `vX.Y.Z` 或 `vX.Y.Z-beta.N` 的 tag（例如 `v1.0.0`、`v1.2.3-beta.1`）。
- 工作流会校验 tag 格式、校验 `package.json` 的 `version` 与 tag 一致、运行语法检查和单元测试、执行 `npm pack` 生成 tarball 与 `.sha256`，然后创建 GitHub Release。
- `-beta.N` 形式的 tag 会创建 pre-release；普通版本创建正式 Release；Release notes 由 GitHub 自动生成。
- 发布新版本示例：

```bash
# 先更新 package.json 的 version，提交后打 tag
git tag v1.1.0-beta.1
git push origin v1.1.0-beta.1
# 验证通过后再发布正式版
git tag v1.1.0
git push origin v1.1.0
```

## License

[MIT](LICENSE) © 2026 luoy-oss

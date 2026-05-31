# ⚗️ html-distill

![React](https://img.shields.io/badge/React-18-61dafb?logo=react&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-6-646cff?logo=vite&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-green)

> HTML 标签裁剪器 —— 为「把网页喂给大模型」而生。在**不破坏元素定位（selector / XPath）**的前提下，砍掉 `script` / `style` / `svg` 等噪音，大幅压缩 prompt 的 token 占用。

## 背景

当你想让大模型阅读一个网页的 HTML（写自动化脚本、生成 selector、理解页面结构）时，真实网页里 **70~90% 的字符**是 `<script>` / `<style>` / `<svg>` / base64 这类**对理解页面零帮助**的噪音。它们既烧 token，又把有用信息挤出上下文窗口。

html-distill 的目标只有一个：

> **裁剪后的 HTML，大模型依然能看懂结构、定位元素、写出正确的 selector，但 token 大幅下降。**

## ✨ 特性

- 🛡️ **安全压缩** —— 保留标签骨架与 `id` / `class` / `data-*` / `aria-*` 等定位属性，只清空噪音内容。**selector / XPath 完全不变。**
- ⚡ **激进删除** —— 连标签一起删，压缩率更高（位置选择器会失效，仅 `#id` / `.class` 可靠）。
- 🪄 **一键精炼** —— 一步完成「移除噪音标签 → 清注释 / 内联样式 → 极致压缩空白」。
- 📝 **可编辑双栏** —— 左栏编辑原始 HTML，右栏实时显示压缩结果，所见即所得。
- 🔁 **操作管线 + 撤销** —— 每一步压缩都可叠加、可撤销、可重置；改了原始内容右栏自动重算。
- 📊 **实时统计** —— 原始字数、当前字数、压缩率、token 粗估一目了然。
- 🧠 **基于 DOM 解析** —— 用 `DOMParser` / `<template>` 处理，杜绝「正则解析 HTML」的各种坑（嵌套同名标签、属性值含 `>`、文本节点被打碎等）。
- 📋 一键复制 / ⬇️ 下载结果文件。
- 🎀 **纯前端**，无后端、无上传，数据不出浏览器。

## 🖼️ 界面

```
┌─────────────────────────────────────────────────────────────┐
│ ⚗️ html-distill   ·  HTML 标签裁剪器                          │
├──────────────┬──────────────────────┬─────────────────────────┤
│  控制面板     │   原始 HTML（可编辑） │   压缩结果（只读）       │
│              │                      │   原始 12k · 当前 3k     │
│  导入 HTML    │   <html>             │   压缩 75% · ≈ 860 token │
│  ✨ 一键精炼  │     <body>           │                          │
│  移除模式     │       <div id=…>     │   <html><body><div…      │
│  快捷移除     │       …              │                          │
│  空白压缩     │                      │                          │
│  标签统计     │                      │                          │
│  操作记录     │                      │   ↩撤销 复制 下载 重置    │
└──────────────┴──────────────────────┴─────────────────────────┘
        铺满窗口 · 弹性伸缩 · 窄屏自动纵向堆叠
```

## 🚀 快速开始

```bash
# 安装依赖
npm install

# 启动开发服务器（默认 http://localhost:5173）
npm run dev

# 构建生产版本到 dist/
npm run build

# 本地预览构建产物
npm run preview
```

## 📖 使用流程

1. **导入** —— 点「📁 选择文件」或「📋 粘贴剪贴板」，也可直接在左栏粘贴 / 编辑 HTML。
2. **压缩** —— 点「✨ 一键精炼」一步到位；或按需逐项操作（快捷移除 / 空白压缩 / 清理注释 / 清理内联样式）。
3. **取用** —— 右栏查看结果，点「📋 复制」或「⬇️ 下载」，喂给大模型。

> 想了解两种压缩策略的原理与取舍（为什么安全压缩不影响定位、什么时候才需要激进删除），见 **[STRATEGY.md](./STRATEGY.md)**。

## 🧩 工作原理

界面被建模成一条**操作管线**：左栏是「源」，每点一次压缩就往管线追加一步，右栏 = 源依次重放所有操作后的产物。源一改自动重算，「撤销」就是弹出最后一步。

核心引擎 [`src/htmlProcessor.js`](./src/htmlProcessor.js) 一律先用 `DOMParser` / `<template>` 把 HTML 解析成真实 DOM 树，再在节点上做「清空内容 / 过滤属性 / 删除节点」，最后序列化回字符串 —— 从根上避免正则解析 HTML 的不可靠。

## 🛠️ 技术栈

| 用途 | 选型 |
| --- | --- |
| 框架 | React 18 |
| 构建 | Vite 6 |
| 代码编辑器 | CodeMirror 6（`@uiw/react-codemirror`） |
| HTML 格式化 | js-beautify |

## 📁 项目结构

```
html-distill/
├── index.html
├── src/
│   ├── main.jsx          # 应用入口
│   ├── App.jsx           # 主界面：三栏布局 + 操作管线
│   ├── htmlProcessor.js  # 核心引擎：DOM 解析与压缩策略
│   └── index.css         # Rosé 主题样式
├── STRATEGY.md           # 压缩策略详解
├── vite.config.js
└── package.json
```

## 🗺️ Roadmap / 后续优化

- [ ] **重做（redo）**，以及点击操作记录回退到任意一步
- [ ] **拖拽文件**导入
- [ ] 接入真实 tokenizer（如 `tiktoken` / `gpt-tokenizer`）做**精确 token 计数**
- [ ] **自定义属性白名单** —— 可配置安全模式下保留 / 清除哪些属性
- [ ] **自定义快捷标签**与压缩预设，并用 localStorage 持久化
- [ ] 原始 / 结果**差异高亮**对比
- [ ] 用 **Web Worker** 处理超大 HTML，避免主线程卡顿
- [ ] **批量**处理多个文件并打包下载
- [ ] 深色模式 / 主题切换
- [ ] 为 `htmlProcessor` 补充**单元测试**（vitest + jsdom）

## 📄 License

[MIT](./LICENSE)

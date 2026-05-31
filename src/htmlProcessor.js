/**
 * htmlProcessor.js — html-distill 的核心引擎（DOM 版）
 *
 * 用 DOMParser / <template> 把 HTML 解析成真正的 DOM 树再操作，
 * 彻底避免「用正则解析 HTML」的各种陷阱：
 *   - 嵌套同名标签（<div> 套 <div>）配对错误
 *   - 属性值里含 ">" 导致开标签被截断
 *   - 文本节点被正则打碎成非法 HTML
 *
 * 两种移除策略：
 *   safe       安全压缩：保留标签骨架（标签名 + id/class/name/data-* 等），
 *              只清空内容（噪音标签清全部子节点；普通标签只清直接文本，
 *              保留子标签及其文本）。selector / xpath 完全不变。
 *   aggressive 激进删除：真正删掉整个节点。位置索引会变，
 *              但 #id / .class 选择器仍可用。
 */

// ─── 属性白名单 ────────────────────────────────────────────
// 安全模式下要「保留」的定位关键属性，其余一律删除
const SAFE_KEEP_ATTRS = new Set([
  'id', 'class', 'name', 'type', 'href', 'src', 'alt', 'title',
  'placeholder', 'value', 'role', 'aria-label', 'aria-labelledby',
  'aria-describedby', 'aria-role', 'data-testid', 'data-id',
  'data-cy', 'data-test', 'data-qa', 'action', 'method', 'target',
  'rel', 'for', 'tabindex', 'disabled', 'readonly', 'required',
  'checked', 'selected', 'multiple', 'pattern', 'min', 'max',
  'step', 'maxlength', 'minlength', 'autocomplete', 'autofocus',
]);

// 这些标签的子内容对 selector 生成无用，安全模式下可整体清空
const NOISE_TAGS = new Set(['script', 'style', 'svg', 'noscript', 'iframe', 'link', 'meta']);

// 统计时跳过的结构性标签（它们的 outerHTML 几乎等于整篇文档，会霸榜）
const SKIP_STATS = new Set(['html', 'head', 'body']);

const TEXT_NODE = 3;

// ─── DOM 解析 / 序列化 ─────────────────────────────────────

/**
 * 把 HTML 解析成 DOM，交给 mutate 操作，再序列化回字符串。
 *
 * - 完整文档（含 <!doctype>/<html>/<head>/<body>）走 DOMParser，
 *   序列化整篇文档，保留 doctype。
 * - HTML 片段走 <template>，它的解析不会把 <meta>/<style> 等
 *   挪进 <head>，能原样保留节点顺序（这对「位置不变」很关键）。
 *
 * @param {string} html
 * @param {(root: ParentNode) => void} mutate  在 DOM 上做的操作
 * @returns {string}
 */
function withDom(html, mutate) {
  if (!html || !html.trim()) return html;

  const isFullDoc = /<!doctype|<html[\s>]|<head[\s>]|<body[\s>]/i.test(html);

  if (isFullDoc) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    mutate(doc);
    const doctype = doc.doctype ? '<!DOCTYPE html>\n' : '';
    return doctype + doc.documentElement.outerHTML;
  }

  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  mutate(tpl.content);
  return tpl.innerHTML;
}

// ─── 统计 ──────────────────────────────────────────────────

/**
 * 解析 HTML，返回按标签名聚合的统计信息
 * @param {string} html
 * @returns {{ tagName: string, count: number, charCount: number }[]}
 */
export function analyzeTags(html) {
  if (!html || !html.trim()) return [];

  const stats = new Map(); // tagName → { count, charCount }

  withDom(html, (root) => {
    root.querySelectorAll('*').forEach((el) => {
      const tag = el.tagName.toLowerCase();
      if (SKIP_STATS.has(tag)) return;
      const info = stats.get(tag) || { count: 0, charCount: 0 };
      info.count += 1;
      info.charCount += el.outerHTML.length;
      stats.set(tag, info);
    });
  });

  return Array.from(stats.entries())
    .map(([tagName, info]) => ({ tagName, count: info.count, charCount: info.charCount }))
    .sort((a, b) => b.charCount - a.charCount);
}

// ─── 安全压缩（保骨架） ────────────────────────────────────

/**
 * 安全压缩指定标签：保留标签骨架，清空内容。
 *
 * 噪音标签（script/style/svg…）：清空所有子节点。
 * 普通标签（div/section/button…）：只删「直接文本节点」，
 *   保留子元素及其内部文本。
 *
 * 例：<div>你好<span>世界</span>再见</div>
 *   → <div><span>世界</span></div>   （"你好""再见"删掉，span 完整保留）
 */
export function safeRemoveTags(html, tagNames) {
  if (!html || !tagNames || tagNames.length === 0) return html;
  const targets = new Set(tagNames.map((t) => t.toLowerCase()));

  return withDom(html, (root) => {
    for (const tag of targets) {
      root.querySelectorAll(tag).forEach((el) => {
        pruneAttrs(el);
        if (NOISE_TAGS.has(tag)) {
          el.replaceChildren(); // 清空全部子节点
        } else {
          // 只删直接文本节点，保留子元素
          Array.from(el.childNodes).forEach((node) => {
            if (node.nodeType === TEXT_NODE) el.removeChild(node);
          });
        }
      });
    }
  });
}

/**
 * 安全模式属性过滤：保留白名单 + data-* / aria-*，删除其余（style、事件等）
 */
function pruneAttrs(el) {
  for (const name of el.getAttributeNames()) {
    const lower = name.toLowerCase();
    const keep =
      SAFE_KEEP_ATTRS.has(lower) ||
      lower.startsWith('data-') ||
      lower.startsWith('aria-');
    if (!keep) el.removeAttribute(name);
  }
}

// ─── 激进删除（真删节点） ──────────────────────────────────

/**
 * 激进删除：真正移除整个标签（含子树）。DOM 操作天然处理嵌套，
 * 不会像正则那样留下孤立的闭合标签。
 */
export function aggressiveRemoveTags(html, tagNames) {
  if (!html || !tagNames || tagNames.length === 0) return html;
  const targets = new Set(tagNames.map((t) => t.toLowerCase()));

  return withDom(html, (root) => {
    for (const tag of targets) {
      // 用 Array 快照，避免边删边遍历（嵌套时外层先删，内层已不在文档）
      Array.from(root.querySelectorAll(tag)).forEach((el) => el.remove());
    }
  });
}

// ─── HTML 注释清理 ─────────────────────────────────────────

export function removeComments(html) {
  if (!html || !html.trim()) return html;
  return withDom(html, (root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_COMMENT);
    const comments = [];
    while (walker.nextNode()) comments.push(walker.currentNode);
    comments.forEach((c) => c.remove());
  });
}

// ─── 内联样式属性清理 ─────────────────────────────────────

export function removeInlineStyles(html) {
  if (!html || !html.trim()) return html;
  return withDom(html, (root) => {
    root.querySelectorAll('[style]').forEach((el) => el.removeAttribute('style'));
  });
}

// ─── 空白压缩 ─────────────────────────────────────────────
// 这是「文本层面」的压缩，作用于序列化后的字符串。
// 对大模型来说，缩进和换行几乎零信息量，却占 30~50% 的 token。

/**
 * @param {string} html
 * @param {'minify'|'compact'|'trim'} mode
 */
export function compressWhitespace(html, mode = 'minify') {
  if (!html) return html;
  switch (mode) {
    case 'minify': return minifyHtml(html);
    case 'compact': return compactHtml(html);
    case 'trim': return trimIndent(html);
    default: return html;
  }
}

// 保护这些标签内部的空白不被压缩（pre/code/textarea 语义敏感；
// script/style 里压缩空白可能改坏语法）
const PRESERVE_RE = /<(pre|code|textarea|script|style)\b[^>]*>[\s\S]*?<\/\1>/gi;

function withPreserved(html, transform) {
  const stash = [];
  let result = html.replace(PRESERVE_RE, (m) => {
    stash.push(m);
    return ` PRESERVE_${stash.length - 1} `;
  });
  result = transform(result);
  return result.replace(/ PRESERVE_(\d+) /g, (_, i) => stash[Number(i)]);
}

/** 极致压缩：所有内容挤成单行 */
function minifyHtml(html) {
  return withPreserved(html, (s) =>
    s.replace(/>\s+</g, '><').replace(/\s+/g, ' ').trim()
  );
}

/** 紧凑模式：保留换行，去缩进和连续空行 */
function compactHtml(html) {
  return withPreserved(html, (s) =>
    s
      .replace(/^[ \t]+/gm, '')      // 去行首缩进
      .replace(/\n{3,}/g, '\n\n')    // 连续空行压成一个
      .replace(/>\s*\n\s*</g, '>\n<')// 标签间只留单换行
      .replace(/[ \t]{2,}/g, ' ')    // 行内多空格压成一个
      .trim()
  );
}

/** 最保守：只去行首缩进 */
function trimIndent(html) {
  return withPreserved(html, (s) =>
    s.replace(/^[ \t]+/gm, '').replace(/\n{3,}/g, '\n\n').trim()
  );
}

// ─── 操作调度 ──────────────────────────────────────────────
// App 把用户每一步操作记录成 { type, ... }，管线按顺序重放。

/**
 * 对一段 html 施加一个操作，返回新 html。
 * @param {string} html
 * @param {{type:string, tags?:string[], mode?:string}} op
 */
export function applyOperation(html, op) {
  switch (op.type) {
    case 'safeRemove': return safeRemoveTags(html, op.tags);
    case 'aggressiveRemove': return aggressiveRemoveTags(html, op.tags);
    case 'removeComments': return removeComments(html);
    case 'removeInlineStyles': return removeInlineStyles(html);
    case 'compress': return compressWhitespace(html, op.mode);
    default: return html;
  }
}

// ─── 格式化 ────────────────────────────────────────────────

/** 使用 js-beautify 美化 HTML（仅用于右栏「格式化」显示） */
export async function formatHtml(html) {
  const { html_beautify } = await import('js-beautify/js/lib/beautify-html.js');
  return html_beautify(html, {
    indent_size: 2,
    wrap_line_length: 120,
    preserve_newlines: true,
    max_preserve_newlines: 2,
    indent_inner_html: true,
    unformatted: [],
  });
}

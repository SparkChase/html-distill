import { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { html as htmlLang } from '@codemirror/lang-html';
import { analyzeTags, applyOperation, formatHtml } from './htmlProcessor.js';

// ─── 常量 ──────────────────────────────────────────────────

const MODE_SAFE = 'safe';
const MODE_AGGRESSIVE = 'aggressive';

const QUICK_TAGS = [
  { label: 'script', tip: 'JS 脚本' },
  { label: 'style', tip: 'CSS 样式' },
  { label: 'svg', tip: '矢量图形' },
  { label: 'noscript', tip: '无脚本回退' },
  { label: 'iframe', tip: '内嵌框架' },
  { label: 'link', tip: '外部资源链接' },
  { label: 'meta', tip: '元信息' },
  { label: 'img', tip: '图片' },
];

// 「一键精炼」依次执行的操作管线
const DISTILL_OPS = [
  { type: 'safeRemove', tags: ['script', 'style', 'svg', 'noscript', 'iframe', 'link', 'meta'] },
  { type: 'removeComments' },
  { type: 'removeInlineStyles' },
  { type: 'compress', mode: 'minify' },
];

// ─── App ───────────────────────────────────────────────────

export default function App() {
  const [draft, setDraft] = useState('');        // 左栏即时值（编辑器绑定）
  const [rawHtml, setRawHtml] = useState('');     // 防抖后的「源」，驱动管线
  const [operations, setOperations] = useState([]); // 压缩操作管线
  const [mode, setMode] = useState(MODE_SAFE);
  const [selectedTags, setSelectedTags] = useState(new Set());
  const [isFormatted, setIsFormatted] = useState(true);
  const [displayHtml, setDisplayHtml] = useState('');
  const [toast, setToast] = useState('');

  const fileInputRef = useRef(null);
  const debounceRef = useRef(null);
  const toastTimer = useRef(null);

  // ─── 管线：对源依次重放所有操作 ───────────────────────
  const { result: processedHtml, steps } = useMemo(() => {
    const acc = [];
    let cur = rawHtml;
    for (const op of operations) {
      const before = cur.length;
      let next;
      try {
        next = applyOperation(cur, op);
      } catch {
        next = cur;
      }
      acc.push({ op, before, after: next.length });
      cur = next;
    }
    return { result: cur, steps: acc };
  }, [rawHtml, operations]);

  const tagStats = useMemo(() => analyzeTags(processedHtml), [processedHtml]);

  const charCount = useMemo(
    () => ({ raw: rawHtml.length, processed: processedHtml.length }),
    [rawHtml, processedHtml]
  );

  const compressionRatio = useMemo(() => {
    if (charCount.raw === 0) return '0.0';
    return ((1 - charCount.processed / charCount.raw) * 100).toFixed(1);
  }, [charCount]);

  // token 粗估（混合文本约 3.5 字符/token，仅供参考）
  const tokenEstimate = useMemo(() => Math.round(processedHtml.length / 3.5), [processedHtml]);

  // ─── 右栏格式化显示 ───────────────────────────────────
  useEffect(() => {
    if (!processedHtml || !isFormatted) {
      setDisplayHtml('');
      return;
    }
    let cancelled = false;
    formatHtml(processedHtml).then((f) => {
      if (!cancelled) setDisplayHtml(f);
    });
    return () => {
      cancelled = true;
    };
  }, [processedHtml, isFormatted]);

  const resultContent = isFormatted && displayHtml ? displayHtml : processedHtml;

  // ─── toast ─────────────────────────────────────────────
  const showToast = useCallback((msg) => {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 1800);
  }, []);

  // ─── 载入新内容（导入/粘贴）：重置管线 ────────────────
  const loadContent = useCallback((text) => {
    setDraft(text);
    setRawHtml(text);
    setOperations([]);
    setSelectedTags(new Set());
  }, []);

  const handleFileImport = useCallback(
    (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => loadContent(String(ev.target.result || ''));
      reader.readAsText(file);
      e.target.value = ''; // 允许重复选同一文件
    },
    [loadContent]
  );

  const handlePaste = useCallback(() => {
    navigator.clipboard.readText().then((text) => {
      if (text) {
        loadContent(text);
        showToast('已粘贴剪贴板内容');
      }
    });
  }, [loadContent, showToast]);

  // ─── 左栏手动编辑（防抖更新源，operations 保留并重放）─
  const handleEditRaw = useCallback((value) => {
    setDraft(value);
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => setRawHtml(value), 200);
  }, []);

  // ─── 操作管线 ──────────────────────────────────────────
  const pushOps = useCallback((ops) => {
    setOperations((prev) => [...prev, ...ops]);
    setSelectedTags(new Set());
  }, []);

  const handleQuickRemove = useCallback(
    (tag) => {
      pushOps([{ type: mode === MODE_SAFE ? 'safeRemove' : 'aggressiveRemove', tags: [tag] }]);
    },
    [mode, pushOps]
  );

  const handleSelectedRemove = useCallback(() => {
    if (selectedTags.size === 0) return;
    pushOps([
      { type: mode === MODE_SAFE ? 'safeRemove' : 'aggressiveRemove', tags: Array.from(selectedTags) },
    ]);
  }, [mode, selectedTags, pushOps]);

  const handleDistill = useCallback(() => {
    pushOps(DISTILL_OPS);
    showToast('已执行一键精炼');
  }, [pushOps, showToast]);

  const handleUndo = useCallback(() => setOperations((p) => p.slice(0, -1)), []);
  const handleReset = useCallback(() => {
    setOperations([]);
    setSelectedTags(new Set());
  }, []);

  const handleCopy = useCallback(() => {
    if (!resultContent) return;
    navigator.clipboard.writeText(resultContent).then(() => showToast('已复制到剪贴板'));
  }, [resultContent, showToast]);

  const handleDownload = useCallback(() => {
    if (!resultContent) return;
    const blob = new Blob([resultContent], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'distilled.html';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('已下载 distilled.html');
  }, [resultContent, showToast]);

  const toggleTag = useCallback((tag) => {
    setSelectedTags((prev) => {
      const next = new Set(prev);
      if (next.has(tag)) next.delete(tag);
      else next.add(tag);
      return next;
    });
  }, []);

  const hasContent = rawHtml.length > 0;
  const canUndo = operations.length > 0;

  return (
    <div className="app">
      {/* ─── 顶栏 ──────────────────────────────────── */}
      <header className="header">
        <h1>
          <span className="logo">⚗️</span> html-distill
        </h1>
        <p className="subtitle">HTML 标签裁剪器 · 压缩 prompt 长度 · 保证定位器不变</p>
      </header>

      <div className="main">
        {/* ─── 左：控制面板 ────────────────────────── */}
        <aside className="sidebar">
          <section className="panel">
            <h2>导入 HTML</h2>
            <div className="import-btns">
              <button onClick={() => fileInputRef.current?.click()}>📁 选择文件</button>
              <button onClick={handlePaste}>📋 粘贴剪贴板</button>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".html,.htm,.svg,.xml,.txt"
              onChange={handleFileImport}
              hidden
            />
          </section>

          <section className="panel">
            <h2>一键精炼</h2>
            <button className="distill-btn" onClick={handleDistill} disabled={!hasContent}>
              <span className="distill-icon">✨</span>
              <span className="distill-text">
                <strong>一键精炼</strong>
                <small>安全移除噪音 + 清注释/style + 极致压缩</small>
              </span>
            </button>
          </section>

          <section className="panel">
            <h2>移除模式</h2>
            <div className="mode-switch">
              <button className={mode === MODE_SAFE ? 'active' : ''} onClick={() => setMode(MODE_SAFE)}>
                🛡️ 安全压缩
              </button>
              <button
                className={mode === MODE_AGGRESSIVE ? 'active' : ''}
                onClick={() => setMode(MODE_AGGRESSIVE)}
              >
                ⚡ 激进删除
              </button>
            </div>
            <p className="mode-hint">
              {mode === MODE_SAFE
                ? '保留标签骨架，只清空内容。selector / xpath 完全不变。'
                : '⚠️ 真正删除节点，位置选择器(:nth-child/XPath索引)会断裂，仅 #id/.class 可靠。'}
            </p>
          </section>

          <section className="panel">
            <h2>快捷移除</h2>
            <div className="quick-tags">
              {QUICK_TAGS.map(({ label, tip }) => {
                const stat = tagStats.find((s) => s.tagName === label);
                return (
                  <button
                    key={label}
                    className="tag-btn"
                    onClick={() => handleQuickRemove(label)}
                    disabled={!stat}
                    title={stat ? `${tip} · ${stat.count} 个 · ${stat.charCount} 字` : `${tip}（未找到）`}
                  >
                    &lt;{label}&gt;
                    {stat && (
                      <span className="tag-stat">
                        {stat.count}个 · {formatSize(stat.charCount)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          <section className="panel">
            <h2>其他清理</h2>
            <div className="quick-tags">
              <button
                className="tag-btn"
                onClick={() => pushOps([{ type: 'removeComments' }])}
                disabled={!hasContent}
              >
                💬 注释
              </button>
              <button
                className="tag-btn"
                onClick={() => pushOps([{ type: 'removeInlineStyles' }])}
                disabled={!hasContent}
              >
                🎨 style属性
              </button>
            </div>
          </section>

          <section className="panel">
            <h2>空白压缩</h2>
            <p className="mode-hint" style={{ marginBottom: 8 }}>
              换行和缩进对大模型零信息量，却占 30~50% token
            </p>
            <div className="whitespace-btns">
              <button
                className="ws-btn"
                disabled={!hasContent}
                onClick={() => pushOps([{ type: 'compress', mode: 'minify' }])}
                title="移除所有多余空白，压缩为单行（最大压缩率）"
              >
                <span className="ws-icon">⬡</span>
                <span className="ws-label">极致压缩</span>
                <span className="ws-desc">挤成单行</span>
              </button>
              <button
                className="ws-btn"
                disabled={!hasContent}
                onClick={() => pushOps([{ type: 'compress', mode: 'compact' }])}
                title="保留换行，去缩进和空行（可读 + 省空间）"
              >
                <span className="ws-icon">☰</span>
                <span className="ws-label">紧凑换行</span>
                <span className="ws-desc">无缩进</span>
              </button>
              <button
                className="ws-btn"
                disabled={!hasContent}
                onClick={() => pushOps([{ type: 'compress', mode: 'trim' }])}
                title="只移除行首缩进（最保守）"
              >
                <span className="ws-icon">∥</span>
                <span className="ws-label">去缩进</span>
                <span className="ws-desc">最保守</span>
              </button>
            </div>
          </section>

          <section className="panel">
            <h2>标签统计</h2>
            <div className="tag-list">
              {tagStats.map(({ tagName, count, charCount: cc }) => (
                <label key={tagName} className="tag-item">
                  <input
                    type="checkbox"
                    checked={selectedTags.has(tagName)}
                    onChange={() => toggleTag(tagName)}
                  />
                  <span className="tag-name">&lt;{tagName}&gt;</span>
                  <span className="tag-meta">
                    {count}个 · {formatSize(cc)}
                  </span>
                </label>
              ))}
              {tagStats.length === 0 && <p className="empty-hint">请先导入 HTML</p>}
            </div>
            {selectedTags.size > 0 && (
              <button className="apply-btn" onClick={handleSelectedRemove}>
                ✂️ {mode === MODE_SAFE ? '安全移除' : '删除'}选中的 {selectedTags.size} 个标签
              </button>
            )}
          </section>

          {steps.length > 0 && (
            <section className="panel">
              <h2>操作记录</h2>
              <ul className="log-list">
                {steps.map((s, i) => (
                  <li key={i}>
                    <span className="log-tags">{opLabel(s.op)}</span>
                    <span className="log-diff">-{s.before - s.after} 字</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>

        {/* ─── 中：原始 HTML（可编辑）────────────────── */}
        <section className="pane">
          <div className="pane-header">
            <span className="pane-title">📝 原始 HTML · 可编辑</span>
            <span className="pane-sub">{formatSize(charCount.raw)}</span>
          </div>
          <div className="pane-body">
            <CodeMirror
              value={draft}
              onChange={handleEditRaw}
              extensions={[htmlLang()]}
              theme="light"
              placeholder="在此粘贴或手动编辑 HTML…"
              basicSetup={{ lineNumbers: true, foldGutter: true, highlightActiveLine: true }}
            />
          </div>
        </section>

        {/* ─── 右：压缩结果（只读）───────────────────── */}
        <section className="pane pane-result">
          <div className="pane-header">
            <div className="char-info">
              <span>
                原始 <strong>{formatSize(charCount.raw)}</strong>
              </span>
              <span>
                当前 <strong>{formatSize(charCount.processed)}</strong>
              </span>
              <span className="ratio">
                压缩 <strong>{compressionRatio}%</strong>
              </span>
              <span>
                ≈ <strong>{formatNum(tokenEstimate)}</strong> token
              </span>
            </div>
            <div className="toolbar-actions">
              <button onClick={handleUndo} disabled={!canUndo} title="撤销最后一步操作">
                ↩ 撤销
              </button>
              <label className="format-toggle">
                <input
                  type="checkbox"
                  checked={isFormatted}
                  onChange={(e) => setIsFormatted(e.target.checked)}
                />
                格式化
              </label>
              <button onClick={handleCopy} disabled={!processedHtml}>
                📋 复制
              </button>
              <button onClick={handleDownload} disabled={!processedHtml}>
                ⬇ 下载
              </button>
              <button onClick={handleReset} disabled={!canUndo}>
                🔄 重置
              </button>
            </div>
          </div>
          <div className="pane-body">
            {processedHtml ? (
              <CodeMirror
                value={resultContent}
                extensions={[htmlLang()]}
                readOnly
                editable={false}
                theme="light"
                basicSetup={{ lineNumbers: true, foldGutter: true, highlightActiveLine: false }}
              />
            ) : (
              <div className="editor-placeholder">
                <div className="placeholder-icon">📄</div>
                <p>在左侧导入或粘贴 HTML 开始</p>
                <p className="placeholder-hint">压缩结果会实时显示在这里</p>
              </div>
            )}
          </div>
        </section>
      </div>

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

// ─── 工具函数 ──────────────────────────────────────────────

function formatNum(n) {
  if (n < 1000) return `${n}`;
  if (n < 1_000_000) return `${(n / 1000).toFixed(1)}k`;
  return `${(n / 1_000_000).toFixed(2)}M`;
}

function formatSize(chars) {
  return `${formatNum(chars)} 字`;
}

function opLabel(op) {
  switch (op.type) {
    case 'safeRemove':
      return `🛡️ ${op.tags.map((t) => `<${t}>`).join(' ')}`;
    case 'aggressiveRemove':
      return `⚡ ${op.tags.map((t) => `<${t}>`).join(' ')}`;
    case 'removeComments':
      return '💬 注释';
    case 'removeInlineStyles':
      return '🎨 style 属性';
    case 'compress':
      return `⬡ 空白·${{ minify: '极致', compact: '紧凑', trim: '去缩进' }[op.mode] || ''}`;
    default:
      return op.type;
  }
}

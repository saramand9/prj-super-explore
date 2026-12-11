import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Eye, Code2, Copy, ScrollText } from 'lucide-react';
import { useViewerStore, type SearchHighlight } from '../store';
import { ipc } from '../../../framework/bridge/ipc-client';
import { showNotification } from '../../../framework/plugin-system';
import { useLayoutStore } from '../../../framework/store/layout-store';
import HighlightWorker from '../highlight.worker?worker';
import '../styles/hljs.css';

function extToLang(filePath: string): string | undefined {
  const ext = filePath.slice(filePath.lastIndexOf('.')).toLowerCase();
  const map: Record<string, string> = {
    '.js': 'javascript',
    '.jsx': 'javascript',
    '.mjs': 'javascript',
    '.ts': 'typescript',
    '.tsx': 'typescript',
    '.json': 'json',
    '.jsonc': 'json',
    '.html': 'xml',
    '.htm': 'xml',
    '.xml': 'xml',
    '.svg': 'xml',
    '.css': 'css',
    '.scss': 'scss',
    '.less': 'less',
    '.py': 'python',
    '.rs': 'rust',
    '.go': 'golang',
    '.java': 'java',
    '.rb': 'ruby',
    '.php': 'php',
    '.sh': 'bash',
    '.bash': 'bash',
    '.zsh': 'bash',
    '.md': 'markdown',
    '.yaml': 'yaml',
    '.yml': 'yaml',
    '.toml': 'ini',
    '.ini': 'ini',
    '.cfg': 'ini',
    '.conf': 'ini',
    '.c': 'c',
    '.h': 'c',
    '.cpp': 'cpp',
    '.cc': 'cpp',
    '.cxx': 'cpp',
    '.hpp': 'cpp',
    '.sql': 'sql',
    '.diff': 'diff',
    '.patch': 'diff',
  };
  return map[ext];
}

const isMd = (path: string) => path.toLowerCase().endsWith('.md');
const isCsv = (path: string) => path.toLowerCase().endsWith('.csv');
const defaultTailMode = (path: string) => /\.(log|txt)$/i.test(path);

function parseCsv(content: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    if (inQuotes) {
      if (ch === '"') {
        if (content[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\n') {
        row.push(field);
        field = '';
        rows.push(row);
        row = [];
      } else if (ch !== '\r') {
        field += ch;
      }
    }
  }
  row.push(field);
  if (row.some((f) => f !== '')) rows.push(row);

  return rows;
}

export function TextViewer({ side }: { side: 'left' | 'right' }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const filePath = useLayoutStore((s) => s.layout[side].path);
  const fontScale = useLayoutStore((s) => s.fontScale);
  const content = useViewerStore((s) => s[side].content);
  const loading = useViewerStore((s) => s[side].loading);
  const error = useViewerStore((s) => s[side].error);
  const watchError = useViewerStore((s) => s[side].watchError);
  const readInfo = useViewerStore((s) => s[side].readInfo);
  const loadFile = useViewerStore((s) => s.loadFile);
  const loadFullFile = useViewerStore((s) => s.loadFullFile);
  const searchHighlight = useViewerStore((s) => s[side].searchHighlight);
  const [preview, setPreview] = useState(false);
  const [activeLine, setActiveLine] = useState<number | null>(null);
  const [tailMode, setTailMode] = useState(false);

  useEffect(() => {
    if (filePath) {
      loadFile(side, filePath);
      setPreview(filePath.toLowerCase().endsWith('.md'));
      setTailMode(defaultTailMode(filePath));
      setActiveLine(null);
    }
  }, [filePath, side, loadFile]);

  const lang = filePath ? extToLang(filePath) : undefined;
  const isMarkdown = filePath ? isMd(filePath) : false;
  const isCsvFile = filePath ? isCsv(filePath) : false;

  const workerRef = useRef<Worker | null>(null);
  const contentVersionRef = useRef(0);
  const [highlightedLines, setHighlightedLines] = useState<string[] | null>(null);

  // 纯文本兜底：content 变化时同步派生，永不空白
  const plainLines = useMemo(() => {
    if (!content) return [];
    return escapeHtml(content).split('\n');
  }, [content]);
  const rawLines = useMemo(() => {
    if (!content) return [];
    return content.split('\n').map((line) => line.replace(/\r$/, ''));
  }, [content]);

  const sourceLines = highlightedLines ?? plainLines;

  // Worker 异步高亮
  useEffect(() => {
    if (!content) {
      setHighlightedLines(null);
      return;
    }
    // 清掉旧高亮，先显示纯文本
    setHighlightedLines(null);
    const version = ++contentVersionRef.current;

    if (!workerRef.current) {
      workerRef.current = new HighlightWorker();
    }
    const worker = workerRef.current;
    worker.onmessage = (e) => {
      if (e.data.version === contentVersionRef.current) {
        setHighlightedLines(e.data.lines);
      }
    };
    worker.postMessage({ content, lang, version });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content, lang]);

  const maxLineDigits = String(sourceLines.length).length;
  const colWidth = `${maxLineDigits * 0.75 + 2}em`;

  const virtualizer = useVirtualizer({
    count: sourceLines.length,
    getScrollElement: () => containerRef.current,
    // leading-4 sets a 1rem line height. Wrapped lines are measured individually.
    estimateSize: () => (16 * fontScale) / 100,
    measureElement: (el) => el.getBoundingClientRect().height,
    overscan: 20,
  });

  useEffect(() => {
    virtualizer.measure();
  }, [fontScale, virtualizer]);

  const isSearchHighlightForFile =
    !!filePath && !!searchHighlight && normalizePath(searchHighlight.filePath) === normalizePath(filePath);

  useEffect(() => {
    if (!isSearchHighlightForFile || !searchHighlight || sourceLines.length === 0) return;
    setTailMode(false);
    setPreview(false);
    const lineIdx = Math.max(0, searchHighlight.lineNumber - 1);
    if (lineIdx >= sourceLines.length) {
      setActiveLine(null);
      return;
    }
    setActiveLine(lineIdx);
    requestAnimationFrame(() => {
      virtualizer.scrollToIndex(lineIdx, { align: 'center' });
    });
  }, [isSearchHighlightForFile, searchHighlight, sourceLines.length, virtualizer]);

  // tail -f: 内容变更时自动滚到底部
  const tailRef = useRef(tailMode);
  tailRef.current = tailMode;
  useEffect(() => {
    if (isSearchHighlightForFile) return;
    if (!tailRef.current || !containerRef.current) return;
    requestAnimationFrame(() => {
      const el = containerRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }, [content, isSearchHighlightForFile, tailMode]);

  // 手动滚动时关掉 tail 模式
  const handleScroll = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 30;
    if (!atBottom && tailRef.current) setTailMode(false);
  }, []);

  const previewHtml = useMemo(() => {
    if (!content) return '';
    try {
      const html = marked.parse(content) as string;
      return DOMPurify.sanitize(html, {
        USE_PROFILES: { html: true },
        FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select', 'option'],
        FORBID_ATTR: ['style', 'autofocus', 'formaction'],
      });
    } catch {
      return escapeHtml(content);
    }
  }, [content]);

  const csvRows = useMemo(() => {
    if (!content) return null;
    return parseCsv(content);
  }, [content]);

  if (!filePath) {
    return (
      <div className="h-full flex items-center justify-center text-text-muted text-sm">
        选择文件后在此预览
      </div>
    );
  }

  if (loading) {
    return (
      <div className="h-full flex items-center justify-center text-text-muted text-sm">正在加载文件…</div>
    );
  }

  const fileName = filePath.split(/[/\\]/).pop();

  if (error) {
    return (
      <div
        data-testid="preview-error"
        className="flex min-h-8 items-center gap-2 border-b border-l-2 border-border border-l-[color:var(--yellow)] bg-surface-light px-3 py-1 text-xs"
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span
            role="alert"
            className="min-w-0 break-words font-semibold text-[color:var(--yellow)]"
            title={error.details}
          >
            {error.message}
          </span>
          <span className="min-w-0 flex-1 truncate text-text-secondary" title={filePath}>
            {fileName}
          </span>
        </div>
        <button
          type="button"
          className="shrink-0 whitespace-nowrap rounded px-[6px] py-0.5 text-text-secondary hover:bg-surface-lighter hover:text-text-primary focus-visible:outline-accent"
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
          }}
          onClick={() => void loadFile(side, filePath)}
        >
          重试
        </button>
      </div>
    );
  }

  const showSearchSource = isSearchHighlightForFile;
  const showPreview = isMarkdown && preview && !showSearchSource;

  const getSelectedText = () => {
    const selection = window.getSelection();
    const container = containerRef.current;
    if (
      !selection ||
      !container?.contains(selection.anchorNode) ||
      !container.contains(selection.focusNode)
    ) {
      return '';
    }
    return selection.toString();
  };

  const copyText = async (text: string) => {
    try {
      await ipc.invoke('app:copyText', { text });
      showNotification('已复制文本');
    } catch {
      showNotification('复制文本失败', 'error');
    }
  };

  return (
    <div className="text-viewer h-full flex flex-col bg-surface">
      {readInfo?.partial && (
        <div className="flex-shrink-0 flex items-center justify-between gap-3 border-b border-yellow-500/30 bg-yellow-500/10 px-3 py-2 text-xs text-yellow-200">
          <span className="min-w-0 truncate">
            文件较大，仅加载前 {formatBytes(readInfo.bytesRead)} / {formatBytes(readInfo.size)}。
            {isSearchHighlightForFile &&
              searchHighlight &&
              searchHighlight.lineNumber > sourceLines.length &&
              ` 搜索匹配位于第 ${searchHighlight.lineNumber} 行，请继续加载。`}
          </span>
          {readInfo.canContinue && (
            <button
              className="flex-shrink-0 px-2 py-0.5 rounded border border-yellow-400/40 text-yellow-100 hover:bg-yellow-400/20"
              onClick={() => loadFullFile(side)}
            >
              继续加载完整文件
            </button>
          )}
        </div>
      )}
      {watchError && (
        <div className="flex-shrink-0 border-b border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300 whitespace-pre-wrap break-words">
          {watchError}
        </div>
      )}
      <div className="flex-shrink-0 flex items-center justify-between gap-2 px-3 py-1.5 border-b border-border bg-surface-light">
        <span className="min-w-0 truncate text-xs text-text-secondary" title={filePath}>
          {isSearchHighlightForFile && searchHighlight
            ? `搜索匹配 · 第 ${searchHighlight.lineNumber} 行`
            : fileName}
        </span>
        <div className="flex flex-shrink-0 gap-[4px]">
          <button
            type="button"
            className="flex items-center rounded border border-border/30 px-[6px] py-1 text-text-muted hover:bg-surface-lighter hover:text-text-primary disabled:opacity-40"
            aria-label="复制文本"
            title="复制选中的文本。未选中时复制已加载的内容"
            disabled={!content}
            onMouseDown={(event) => {
              if (event.button === 0) event.preventDefault();
            }}
            onClick={() => void copyText(getSelectedText() || content)}
          >
            <Copy size={16} aria-hidden="true" />
          </button>
          <button
            className={`flex items-center gap-1 px-[6px] py-1 rounded text-xs transition-colors ${
              tailMode
                ? 'bg-accent/40 text-white'
                : 'bg-surface-light/90 text-text-muted hover:text-text-primary border border-border/30'
            }`}
            onClick={() => {
              useViewerStore.getState().setSearchHighlight(side, null);
              setTailMode((v) => !v);
            }}
            aria-label="跟随末尾"
            aria-pressed={tailMode}
            title={tailMode ? '已开启：内容更新时自动滚动到末尾' : '开启后，内容更新时自动滚动到末尾'}
          >
            <ScrollText size={16} aria-hidden="true" />
            <span className="text-viewer-action-label">跟随末尾</span>
          </button>
          {isMarkdown && (
            <button
              className={`flex items-center gap-1 px-[6px] py-1 rounded text-xs transition-colors ${
                showPreview
                  ? 'bg-accent/40 text-white'
                  : 'bg-surface-light/90 text-text-muted hover:text-text-primary border border-border/30'
              }`}
              onClick={() => {
                useViewerStore.getState().setSearchHighlight(side, null);
                setPreview(!showPreview);
              }}
              aria-label={showPreview ? '源码' : '排版预览'}
              title={showPreview ? '查看 Markdown 源码' : '查看 Markdown 排版预览'}
            >
              {showPreview ? <Code2 size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
              <span className="text-viewer-action-label">{showPreview ? '源码' : '排版预览'}</span>
            </button>
          )}
        </div>
      </div>
      <div
        ref={containerRef}
        className="flex-1 overflow-auto relative select-text"
        role="region"
        aria-label="预览文本"
        tabIndex={0}
        onScroll={handleScroll}
        onKeyDown={(event) => {
          if (
            !(event.ctrlKey || event.metaKey) ||
            event.altKey ||
            event.shiftKey ||
            event.key.toLowerCase() !== 'c'
          ) {
            return;
          }
          const text = getSelectedText();
          if (!text) return;
          event.preventDefault();
          void copyText(text);
        }}
      >
        {showPreview ? (
          <div
            className="p-6 text-xs text-text-primary leading-relaxed markdown-body"
            dangerouslySetInnerHTML={{ __html: previewHtml }}
          />
        ) : isCsvFile && csvRows && csvRows.length > 0 && !showSearchSource ? (
          <CsvTable rows={csvRows} />
        ) : (
          <div
            className="relative font-mono text-[0.625rem] leading-4 py-4"
            style={{ height: `${virtualizer.getTotalSize()}px` }}
          >
            {virtualizer.getVirtualItems().map((vItem) => {
              const i = vItem.index;
              const lineHtml = sourceLines[i];
              const isActive = i === activeLine;
              const displayLineHtml =
                showSearchSource && searchHighlight && i === searchHighlight.lineNumber - 1
                  ? highlightRawLineFirst(rawLines[i] ?? '', searchHighlight)
                  : lineHtml;
              const activeCls = isActive ? 'bg-accent/15' : '';
              return (
                <div
                  key={i}
                  ref={virtualizer.measureElement}
                  data-index={i}
                  className="absolute left-0 w-full grid"
                  style={{
                    gridTemplateColumns: `${colWidth} minmax(0, 1fr)`,
                    transform: `translateY(${vItem.start}px)`,
                  }}
                >
                  <div
                    aria-label={`第 ${i + 1} 行`}
                    data-line-number={i + 1}
                    className={`text-right text-text-muted/30 select-none cursor-pointer before:content-[attr(data-line-number)] hover:bg-surface-lighter/50 ${activeCls}`}
                    style={{ paddingRight: '1em', paddingLeft: '0.75em' }}
                    onClick={() => setActiveLine(i)}
                  />
                  <code
                    className={`hljs ${lang ? `language-${lang}` : ''} whitespace-pre-wrap break-words cursor-text hover:bg-surface-lighter/50 ${activeCls}`}
                    style={{ paddingLeft: '1rem', paddingRight: '1rem' }}
                    onClick={() => setActiveLine(i)}
                  >
                    <div dangerouslySetInnerHTML={{ __html: displayLineHtml || ' ' }} />
                  </code>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function CsvTable({ rows }: { rows: string[][] }) {
  const header = rows[0];
  const data = rows.length > 1 ? rows.slice(1) : [];

  return (
    <div className="overflow-auto">
      <table className="text-xs border-collapse w-max min-w-full">
        <thead>
          <tr className="sticky top-0 z-10">
            <th
              aria-label="行号"
              className="sticky left-0 z-20 bg-surface-light px-3 py-1.5 border-b border-r border-border/50 text-text-muted font-medium text-right select-none w-8 before:content-['#']"
            />
            {header.map((col, i) => (
              <th
                key={i}
                className="bg-surface-light px-3 py-1.5 border-b border-r border-border/50 text-text-primary font-medium whitespace-nowrap"
              >
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((row, ri) => (
            <tr key={ri} className="hover:bg-surface-lighter/30 transition-colors">
              <td
                aria-label={`第 ${ri + 1} 行`}
                data-line-number={ri + 1}
                className="sticky left-0 bg-surface px-3 py-1 border-b border-r border-border/30 text-text-muted/60 text-right select-none before:content-[attr(data-line-number)]"
              />
              {row.map((cell, ci) => (
                <td
                  key={ci}
                  className="px-3 py-1 border-b border-r border-border/20 text-text-secondary whitespace-nowrap max-w-[400px] truncate"
                  title={cell}
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {data.length === 0 && (
        <div className="p-6 text-center text-text-muted text-sm">CSV 仅有表头，暂无数据</div>
      )}
    </div>
  );
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function normalizePath(path: string): string {
  return path.replace(/\\/g, '/').toLowerCase();
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

function highlightRawLineFirst(line: string, highlight: SearchHighlight): string {
  const rangeStart =
    typeof highlight.columnStart === 'number' && highlight.columnStart > 0 ? highlight.columnStart - 1 : -1;
  const rangeEnd =
    typeof highlight.columnEnd === 'number' && highlight.columnEnd > rangeStart
      ? highlight.columnEnd - 1
      : -1;

  let start = rangeStart;
  let end = rangeEnd;

  const rangeText = start >= 0 && end > start ? line.slice(start, Math.min(end, line.length)) : '';
  const expected = highlight.text.trim();
  const rangeMatches = !expected || rangeText.toLowerCase() === expected.toLowerCase();

  if (start < 0 || end <= start || start >= line.length || !rangeMatches) {
    const needle = highlight.text.trim();
    if (!needle) return escapeHtml(line);
    start = line.toLowerCase().indexOf(needle.toLowerCase());
    if (start < 0) return escapeHtml(line);
    end = start + needle.length;
  }

  end = Math.min(end, line.length);

  return [
    escapeHtml(line.slice(0, start)),
    '<mark class="bg-yellow-300 text-black rounded-sm px-0.5">',
    escapeHtml(line.slice(start, end)),
    '</mark>',
    escapeHtml(line.slice(end)),
  ].join('');
}

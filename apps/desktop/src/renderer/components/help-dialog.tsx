import { Fragment, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  ArrowRightLeft,
  BookOpen,
  ChevronRight,
  CircleHelp,
  FileText,
  FolderOpen,
  Info,
  Keyboard,
  Layers2,
  PanelsTopLeft,
  Search,
  X,
  type LucideIcon,
} from 'lucide-react';
import { ipc } from '../framework/bridge/ipc-client';
import { reportError } from '../framework/diagnostics';
import { isPreparingUpdate, useUpdateStore } from '../framework/store/update-store';
import { UpdatePanel } from './update-center';

const helpPages = [
  { id: 'guide', label: '操作指南', icon: BookOpen },
  { id: 'shortcuts', label: '快捷键', icon: Keyboard },
  { id: 'updates', label: '版本与更新', icon: Info },
] as const;

export type HelpPage = (typeof helpPages)[number]['id'];

export function HelpDialog({ initialPage, onClose }: { initialPage: HelpPage; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const tabs = useRef<Partial<Record<HelpPage, HTMLButtonElement | null>>>({});
  const body = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(initialPage);
  const [version, setVersion] = useState<string>();
  const busy = useUpdateStore(({ state }) => state?.status === 'preparing' || state?.status === 'installing');

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    tabs.current[initialPage]?.focus();
    let mounted = true;
    void ipc
      .invoke('app:getVersion', undefined)
      .then((value) => {
        if (mounted) setVersion(value);
      })
      .catch((error) => reportError('help-version', error));
    return () => {
      mounted = false;
      element.close();
    };
  }, [initialPage]);

  const close = () => {
    if (isPreparingUpdate()) return;
    dialog.current?.close();
    onClose();
  };

  const selectPage = (next: HelpPage) => {
    setPage(next);
    if (body.current) body.current.scrollTop = 0;
  };

  const navigateTabs = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = helpPages.findIndex(({ id }) => id === page);
    const count = helpPages.length;
    let next: number;
    switch (event.key) {
      case 'ArrowLeft':
        next = (current + count - 1) % count;
        break;
      case 'ArrowRight':
        next = (current + 1) % count;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = count - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    const id = helpPages[next].id;
    selectPage(id);
    tabs.current[id]?.focus();
  };

  return (
    <dialog
      ref={dialog}
      className="command-dialog help-dialog"
      aria-labelledby="help-dialog-title"
      aria-modal="true"
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <header className="help-dialog__header">
        <CircleHelp size={20} strokeWidth={1.7} aria-hidden="true" />
        <h2 id="help-dialog-title">Explore 帮助</h2>
        <button
          type="button"
          className="chrome-icon-button"
          aria-label="关闭"
          title="关闭"
          disabled={busy}
          onClick={close}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </header>
      <div className="help-tabs" role="tablist" aria-label="帮助栏目" onKeyDown={navigateTabs}>
        {helpPages.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            ref={(button) => {
              tabs.current[id] = button;
            }}
            type="button"
            id={`help-tab-${id}`}
            role="tab"
            aria-controls={`help-page-${id}`}
            aria-selected={page === id}
            tabIndex={page === id ? 0 : -1}
            onClick={() => selectPage(id)}
          >
            <Icon size={16} strokeWidth={1.7} aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>
      <div className="help-dialog__body" ref={body}>
        {helpPages.map(({ id }) => (
          <section
            key={id}
            id={`help-page-${id}`}
            role="tabpanel"
            aria-labelledby={`help-tab-${id}`}
            hidden={page !== id}
            tabIndex={0}
          >
            {id === 'guide' && <HelpGuide />}
            {id === 'shortcuts' && <KeyboardShortcuts />}
            {id === 'updates' && (
              <>
                <div className="help-about">
                  <span className="help-about__icon">
                    <PanelsTopLeft size={23} strokeWidth={1.7} aria-hidden="true" />
                  </span>
                  <div className="help-about__identity">
                    <h3>Explore</h3>
                    <p>Windows 双栏文件管理器</p>
                  </div>
                  {version && (
                    <dl className="help-about__version">
                      <dt>当前版本</dt>
                      <dd className="font-mono select-text">v{version}</dd>
                    </dl>
                  )}
                </div>
                <UpdatePanel onDefer={close} />
              </>
            )}
          </section>
        ))}
      </div>
    </dialog>
  );
}

function HelpGuide() {
  return (
    <div className="help-guide">
      <HelpTopic title="在双栏间复制和移动文件" icon={ArrowRightLeft} open>
        <ol>
          <li>用两栏各自的文件夹按钮，打开来源目录和目标目录。</li>
          <li>在来源一侧选中文件，确认面板底部显示的目标路径。</li>
          <li>
            点击底部的复制或移动按钮，也可以用 <ShortcutKeys keys="F5" /> 复制、
            <ShortcutKeys keys="F6" /> 移动。
          </li>
        </ol>
      </HelpTopic>
      <HelpTopic title="建立和切换工作区" icon={Layers2}>
        <ul>
          <li>每个工作区会保存各自的双栏目录和标签。点工具栏上的工作区名称，可选择「新建工作区」。</li>
          <li>
            按 <ShortcutKeys keys="Ctrl+Shift+W" />
            ，按名称或目录搜索，选中工作区后按
            <ShortcutKeys keys="Enter" /> 切换。
          </li>
        </ul>
      </HelpTopic>
      <HelpTopic title="查找文件或文件内容" icon={Search}>
        <ul>
          <li>
            在文件列表按 <ShortcutKeys keys="Ctrl+F" />
            。选择「文件」查文件名，选择「内容」查文件里的文字。
          </li>
          <li>
            按 <ShortcutKeys keys="Ctrl+Shift+F" />
            ，在当前面板打开全文搜索，查看匹配内容所在的行。
          </li>
        </ul>
      </HelpTopic>
      <HelpTopic title="预览和复制文字" icon={FileText}>
        <ul>
          <li>双栏布局下，在左栏双击文本或 Markdown 文件，右栏会显示预览。</li>
          <li>
            在预览中选中文字后按 <ShortcutKeys keys="Ctrl+C" />
            。也可点「复制文本」，未选中文字时会复制已加载的内容。
          </li>
        </ul>
      </HelpTopic>
      <HelpTopic title="处理路径不可用" icon={FolderOpen}>
        <ul>
          <li>在地址栏下方的提示中，点「上一级」返回父目录，点「换目录」选择其他位置。</li>
          <li>原目录恢复后，点「重试」重新加载。</li>
        </ul>
      </HelpTopic>
    </div>
  );
}

function HelpTopic({
  title,
  icon: Icon,
  open,
  children,
}: {
  title: string;
  icon: LucideIcon;
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="help-topic" name="explore-help-guide" open={open}>
      <summary>
        <Icon size={18} strokeWidth={1.7} className="help-topic__icon" aria-hidden="true" />
        <span>{title}</span>
        <ChevronRight size={16} className="help-disclosure-chevron" aria-hidden="true" />
      </summary>
      <div className="help-topic__body">{children}</div>
    </details>
  );
}

function KeyboardShortcuts() {
  return (
    <div className="help-shortcuts">
      <ShortcutGroup
        title="浏览与标签"
        shortcuts={[
          ['打开文件夹', 'Ctrl+O'],
          ['新建标签', 'Ctrl+T'],
          ['关闭当前预览或标签', 'Ctrl+W'],
          ['搜索标签', 'Ctrl+P'],
          ['搜索工作区', 'Ctrl+Shift+W'],
        ]}
      />
      <ShortcutGroup
        title="文件操作"
        shortcuts={[
          ['全选', 'Ctrl+A'],
          ['复制到另一栏', 'F5'],
          ['移动到另一栏', 'F6'],
          ['新建文件夹', 'F7'],
          ['移到回收站', 'F8'],
        ]}
      />
      <ShortcutGroup
        title="搜索与预览"
        shortcuts={[
          ['搜索文件或内容', 'Ctrl+F'],
          ['全文搜索', 'Ctrl+Shift+F'],
          ['复制选中的预览文本', 'Ctrl+C'],
        ]}
      />
      <ShortcutGroup
        title="跨栏拖拽"
        shortcuts={[
          ['复制', '拖拽 / Ctrl+拖拽'],
          ['移动', 'Shift+拖拽'],
        ]}
      />
    </div>
  );
}

function ShortcutGroup({ title, shortcuts }: { title: string; shortcuts: [string, string][] }) {
  return (
    <section className="help-shortcut-group">
      <h3>{title}</h3>
      <dl>
        {shortcuts.map(([action, keys]) => (
          <div key={action} className="help-shortcut">
            <dt>{action}</dt>
            <dd>
              <ShortcutKeys keys={keys} />
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function ShortcutKeys({ keys }: { keys: string }) {
  return (
    <span className="help-shortcut__keys">
      {keys.split(' / ').map((chord, chordIndex) => (
        <span key={chord} className="help-shortcut__chord">
          {chordIndex > 0 && <span className="text-text-secondary">或</span>}
          {chord.split('+').map((key, keyIndex) => (
            <Fragment key={key}>
              {keyIndex > 0 && <span className="text-text-secondary">+</span>}
              {key === '拖拽' ? <span>{key}</span> : <kbd>{key}</kbd>}
            </Fragment>
          ))}
        </span>
      ))}
    </span>
  );
}

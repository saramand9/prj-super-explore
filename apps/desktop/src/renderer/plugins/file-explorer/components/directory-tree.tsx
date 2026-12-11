import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronRight, Folder, FolderOpen } from 'lucide-react';
import type { FileEntry, IpcErrorCode, IpcErrorInfo } from '@explore/shared';
import { getIpcErrorMessage, IpcClientError, ipc } from '../../../framework/bridge/ipc-client';
import { useFileStore } from '../store';

type WatchCallbacks = Map<string, (error?: IpcErrorInfo) => void>;
type LeftPanel = ReturnType<typeof useFileStore.getState>['left'];

interface FolderListing {
  folders: FileEntry[] | null;
  error: string | null;
}

const folderNames = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const pendingListing: FolderListing = { folders: null, error: null };
const folderButtonSelector = 'button[data-directory-tree-link]';

function directoryKey(path: string): string {
  const slashed = path.replace(/\\/g, '/');
  const volume = /^(?:[a-z]:|\/\/[^/]+\/[^/]+)(?=\/|$)/i.exec(slashed)?.[0] ?? '';
  const parts: string[] = [];
  for (const part of slashed.slice(volume.length).split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  const key = [volume, ...parts].join('/') || '/';
  return volume ? key.toLowerCase() : key;
}

function withinDirectory(parent: string, child: string): boolean {
  return parent === child || child.startsWith(parent.endsWith('/') ? parent : `${parent}/`);
}

function canShowCurrentDirectory(rootPath: string, currentKey: string, showHidden: boolean): boolean {
  const rootKey = directoryKey(rootPath);
  return (
    withinDirectory(rootKey, currentKey) &&
    (showHidden ||
      !currentKey
        .slice(rootKey.length)
        .split('/')
        .some((part) => part.startsWith('.')))
  );
}

function directoryLabel(path: string): string {
  const name = path
    .replace(/[\\/]+$/, '')
    .split(/[\\/]/)
    .pop();
  return !name || /^[a-z]:$/i.test(name) ? path : name;
}

function useFolderListing(path: string, expanded: boolean, showHidden: boolean, watchers: WatchCallbacks) {
  const [listing, setListing] = useState(pendingListing);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    if (!expanded) return;
    const key = directoryKey(path);
    let disposed = false;
    let unavailable = false;
    let version = 0;
    let refreshAfterRead = false;
    let watcherId: string | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const isLeftDirectory = (panel: LeftPanel) =>
      panel.path !== null && panel.showHidden === showHidden && directoryKey(panel.path) === key;

    const unwatch = (id: string) => void ipc.invoke('file:unwatch', { watcherId: id }).catch(() => {});
    const stopWatching = () => {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      if (watcherId) {
        watchers.delete(watcherId);
        unwatch(watcherId);
        watcherId = undefined;
      }
    };
    const resumeWatching = () => {
      unavailable = false;
      setRetryCount((count) => count + 1);
    };

    const publish = (entries: FileEntry[], error: string | null, code?: IpcErrorCode) => {
      if (code === 'FILE_NOT_FOUND') {
        unavailable = true;
        refreshAfterRead = false;
        ++version;
        stopWatching();
        const store = useFileStore.getState();
        const { left } = store;
        if (
          left.path &&
          withinDirectory(key, directoryKey(left.path)) &&
          !left.loading &&
          left.errorInfo?.code !== 'FILE_NOT_FOUND'
        ) {
          void store.refresh('left');
        }
      } else if (!error && unavailable) {
        // A successful retry in the file pane also restores watching in the tree.
        resumeWatching();
      }
      setListing({
        folders: error
          ? null
          : entries.filter((entry) => entry.isDirectory).sort((a, b) => folderNames.compare(a.name, b.name)),
        error,
      });
    };

    const read = async () => {
      const request = ++version;
      try {
        const entries = await ipc.invoke('file:readDir', { path, showHidden });
        if (!disposed && request === version) publish(entries, null);
      } catch (error) {
        if (!disposed && request === version) {
          publish(
            [],
            getIpcErrorMessage(error, '目录加载失败'),
            error instanceof IpcClientError ? error.info.code : undefined,
          );
        }
      }
    };

    const refresh = () => {
      if (disposed || unavailable) return;
      const store = useFileStore.getState();
      if (isLeftDirectory(store.left)) {
        if (store.left.loading) refreshAfterRead = true;
        else void store.refresh('left');
      } else {
        void read();
      }
    };

    const scheduleRefresh = () => {
      if (unavailable || timer !== undefined) return;
      timer = setTimeout(() => {
        timer = undefined;
        refresh();
      }, 150);
    };

    const unsubscribe = useFileStore.subscribe(({ left }, previous) => {
      if (refreshAfterRead && (!left.loading || !isLeftDirectory(left))) {
        refreshAfterRead = false;
        scheduleRefresh();
      }
      if (
        left.loading ||
        (left.path === previous.left.path &&
          left.entries === previous.left.entries &&
          left.error === previous.left.error &&
          !previous.left.loading)
      )
        return;
      if (isLeftDirectory(left)) {
        ++version;
        publish(left.entries, left.error, left.errorInfo?.code);
      } else if (unavailable && !left.error && left.path && withinDirectory(key, directoryKey(left.path))) {
        resumeWatching();
      }
    });

    setListing(pendingListing);
    const left = useFileStore.getState().left;
    if (isLeftDirectory(left) && !left.loading) publish(left.entries, left.error, left.errorInfo?.code);
    if (!unavailable || retryCount > 0) {
      unavailable = false;
      void ipc.invoke('file:watch', { path }).then(
        (id) => {
          if (disposed || unavailable) unwatch(id);
          else {
            watcherId = id;
            watchers.set(id, (error) => {
              if (error?.code === 'FILE_NOT_FOUND') publish([], error.message, error.code);
              else scheduleRefresh();
            });
            refresh();
          }
        },
        (error) => {
          if (disposed || unavailable) return;
          if (error instanceof IpcClientError && error.info.code === 'FILE_NOT_FOUND') {
            publish([], error.message, error.info.code);
          } else {
            refresh();
          }
        },
      );
    }

    return () => {
      disposed = true;
      unsubscribe();
      stopWatching();
    };
  }, [path, expanded, showHidden, watchers, retryCount]);

  return { ...listing, retry: () => setRetryCount((count) => count + 1) };
}

export function DirectoryTreeSidebar({
  previewDirectory,
  onNavigate,
}: {
  previewDirectory: string | null;
  onNavigate: (path: string) => void;
}) {
  const path = useFileStore((state) => state.left.path);
  const tab = useFileStore((state) => state.left.tabs.find((item) => item.id === state.left.activeTabId));
  const showHidden = useFileStore((state) => state.left.showHidden);
  const currentPath = previewDirectory ?? path;

  return (
    <aside
      id="left-directory-tree"
      aria-label="左栏目录树"
      className="flex w-[clamp(168px,20vw,232px)] flex-shrink-0 flex-col border-r border-border-strong bg-surface-light"
    >
      <h2 className="flex min-h-[34px] items-center border-b border-border px-3 py-1.5 text-xs font-semibold text-text-primary">
        目录树
      </h2>
      {currentPath ? (
        <DirectoryTree
          key={`${tab?.id ?? ''}:${tab?.initialPath ?? ''}:${showHidden}`}
          initialPath={tab?.initialPath}
          currentPath={currentPath}
          showHidden={showHidden}
          onNavigate={onNavigate}
        />
      ) : (
        <p className="px-3 py-3 text-xs text-text-secondary">在左栏打开文件夹</p>
      )}
    </aside>
  );
}

function DirectoryTree({
  initialPath,
  currentPath,
  showHidden,
  onNavigate,
}: {
  initialPath: string | undefined;
  currentPath: string;
  showHidden: boolean;
  onNavigate: (path: string) => void;
}) {
  const currentKey = directoryKey(currentPath);
  const preferredRoot =
    initialPath && canShowCurrentDirectory(initialPath, currentKey, showHidden) ? initialPath : currentPath;
  const [rootPath, setRootPath] = useState(preferredRoot);
  const root = canShowCurrentDirectory(rootPath, currentKey, showHidden) ? rootPath : preferredRoot;
  if (root !== rootPath) setRootPath(root);

  const watchers = useRef<WatchCallbacks>(new Map()).current;
  useEffect(() => {
    const dispatch = ({ watcherId }: { watcherId: string }) => watchers.get(watcherId)?.();
    const offChange = ipc.on('fs:changed', dispatch);
    const offError = ipc.on('fs:watchError', ({ watcherId, error }) => watchers.get(watcherId)?.(error));
    return () => {
      offChange();
      offError();
    };
  }, [watchers]);

  const navigateVisibleFolders = (event: KeyboardEvent<HTMLUListElement>) => {
    const button = event.target;
    if (
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      !(button instanceof HTMLButtonElement) ||
      !button.matches(folderButtonSelector) ||
      !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    const rows = [...event.currentTarget.querySelectorAll<HTMLButtonElement>(folderButtonSelector)];
    const index = rows.indexOf(button);
    if (event.key === 'Home') rows[0]?.focus();
    else if (event.key === 'End') rows.at(-1)?.focus();
    else rows[index + (event.key === 'ArrowUp' ? -1 : 1)]?.focus();
  };

  return (
    <ul className="min-h-0 flex-1 overflow-auto p-1.5" aria-label="文件夹" onKeyDown={navigateVisibleFolders}>
      <TreeFolder
        key={directoryKey(root)}
        path={root}
        name={directoryLabel(root)}
        depth={0}
        currentKey={currentKey}
        showHidden={showHidden}
        onNavigate={onNavigate}
        watchers={watchers}
      />
    </ul>
  );
}

interface TreeFolderProps {
  path: string;
  name: string;
  depth: number;
  currentKey: string;
  showHidden: boolean;
  onNavigate: (path: string) => void;
  watchers: WatchCallbacks;
}

function TreeFolder({ path, name, depth, currentKey, showHidden, onNavigate, watchers }: TreeFolderProps) {
  const key = directoryKey(path);
  const current = key === currentKey;
  const [expanded, setExpanded] = useState(() => withinDirectory(key, currentKey));
  const link = useRef<HTMLButtonElement>(null);
  const { folders, error, retry } = useFolderListing(path, expanded, showHidden, watchers);
  const Icon = expanded ? FolderOpen : Folder;
  const indent = Math.min(depth * 12, 72);

  useEffect(() => {
    if (withinDirectory(key, currentKey)) setExpanded(true);
  }, [key, currentKey]);

  useEffect(() => {
    if (current) link.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [current]);

  const navigateBranch = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      event.stopPropagation();
      const node = event.currentTarget.closest('li');
      if (event.key === 'ArrowRight') {
        if (expanded) node?.querySelector<HTMLButtonElement>(`:scope > ul ${folderButtonSelector}`)?.focus();
        else setExpanded(true);
      } else if (expanded) {
        setExpanded(false);
      } else {
        node?.parentElement?.closest('li')?.querySelector<HTMLButtonElement>(folderButtonSelector)?.focus();
      }
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.stopPropagation();
    }
  };

  return (
    <li>
      <div
        className={`flex min-h-[28px] items-center rounded text-xs ${
          current ? 'bg-accent/15 text-accent' : 'text-text-secondary hover:bg-surface-lighter'
        }`}
        style={{ paddingInlineStart: indent }}
      >
        <button
          type="button"
          tabIndex={-1}
          className="flex w-[20px] shrink-0 items-center justify-center self-stretch rounded text-text-secondary hover:bg-surface-lighter hover:text-text-primary focus-visible:outline-accent"
          aria-label={`${expanded ? '折叠' : '展开'} ${name}`}
          aria-expanded={expanded}
          onClick={() => {
            link.current?.focus();
            setExpanded((open) => !open);
          }}
        >
          <ChevronRight size={13} className={expanded ? 'rotate-90' : undefined} aria-hidden="true" />
        </button>
        <button
          ref={link}
          type="button"
          data-directory-tree-link=""
          title={path}
          aria-current={current ? 'location' : undefined}
          className="flex min-h-[28px] min-w-0 flex-1 items-center gap-1.5 rounded py-0.5 pr-1 text-left focus-visible:outline-accent"
          onClick={() => onNavigate(path)}
          onKeyDown={navigateBranch}
        >
          <Icon size={15} className="shrink-0" aria-hidden="true" />
          <span className={`min-w-0 truncate ${current ? 'font-semibold' : ''}`}>{name}</span>
        </button>
      </div>

      {expanded && (
        <ul>
          {error ? (
            <li
              className="flex flex-wrap items-center gap-x-2 px-1 py-1 text-xs text-[color:var(--yellow)]"
              style={{ paddingInlineStart: indent + 20 }}
            >
              <span role="status" title={error}>
                目录暂时无法读取
              </span>
              <button
                type="button"
                className="rounded px-1 text-text-secondary hover:bg-surface-lighter hover:text-text-primary"
                onClick={retry}
              >
                重试
              </button>
            </li>
          ) : folders === null ? (
            <li className="py-1 text-xs text-text-secondary" style={{ paddingInlineStart: indent + 20 }}>
              正在读取…
            </li>
          ) : (
            folders.map((folder) => (
              <TreeFolder
                key={folder.path}
                path={folder.path}
                name={folder.name}
                depth={depth + 1}
                currentKey={currentKey}
                showHidden={showHidden}
                onNavigate={onNavigate}
                watchers={watchers}
              />
            ))
          )}
        </ul>
      )}
    </li>
  );
}

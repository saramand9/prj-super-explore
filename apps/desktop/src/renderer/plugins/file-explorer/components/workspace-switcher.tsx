import {
  type CSSProperties,
  type KeyboardEvent,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import type { Space } from '@explore/shared';
import { Check, Ellipsis, Pencil, Pin, Plus, Search, Trash2, X } from 'lucide-react';
import { appDialog } from '../../../framework/dialogs/app-dialog';
import { useSpaceStore } from '../space-store';
import {
  buildSpaceSections,
  formatSpacePath,
  getSpaceIdentityPath,
  getSpaceOverview,
  rankSpaces,
} from '../utils/space-display';

const SWITCHER_WIDTH = 420;
const SWITCHER_HEIGHT = 520;
const VIEWPORT_GUTTER = 8;

export interface WorkspaceSwitcherProps {
  open: boolean;
  onClose: () => void;
  variant: 'anchored' | 'modal';
  anchorRef?: RefObject<HTMLElement>;
}

interface AnchoredPosition {
  x: number;
  y: number;
  height: number;
}

export function getWorkspaceDisplayName(space: Pick<Space, 'name'>): string {
  return space.name === 'Default' ? '默认工作区' : space.name;
}

function rankWorkspaceOptions(spaces: Space[], query: string): Space[] {
  // Localize the built-in name for display/search without rewriting saved workspaces.
  const searchable = spaces.map((space) =>
    space.name === 'Default' ? { ...space, name: `${getWorkspaceDisplayName(space)} Default` } : space,
  );
  const byId = new Map(spaces.map((space) => [space.id, space]));
  return rankSpaces(searchable, query).map((space) => byId.get(space.id)!);
}

function fullPathTitle(space: Space): string {
  const overview = getSpaceOverview(space);
  return `${getWorkspaceDisplayName(space)}\n左侧：${overview.leftPath ?? '未打开'}\n右侧：${overview.rightPath ?? '未打开'}`;
}

function WorkspaceRow({
  space,
  query,
  showPath,
  active,
  selected,
  testId,
  rowRef,
  onSelect,
  onOpen,
}: {
  space: Space;
  query: string;
  showPath: boolean;
  active: boolean;
  selected: boolean;
  testId: string;
  rowRef: (element: HTMLButtonElement | null) => void;
  onSelect: () => void;
  onOpen: () => void;
}) {
  const identityPath = showPath ? getSpaceIdentityPath(space, query) : null;

  return (
    <button
      type="button"
      ref={rowRef}
      data-testid={testId}
      data-workspace-id={space.id}
      className={`relative flex min-h-9 w-full items-center py-1 pl-3 pr-12 text-left transition-colors ${
        selected ? 'bg-accent/15' : 'hover:bg-surface-lighter'
      }`}
      aria-current={active ? 'true' : undefined}
      data-selected={selected}
      onMouseEnter={onSelect}
      onFocus={onSelect}
      onClick={onOpen}
      title={fullPathTitle(space)}
    >
      {selected && <span className="absolute inset-y-1 left-0 w-0.5 rounded-r bg-accent" />}
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-1.5">
          <span
            className={`truncate text-xs font-medium leading-snug ${active ? 'text-accent' : 'text-text-primary'}`}
          >
            {getWorkspaceDisplayName(space)}
          </span>
          {active && query.trim() && (
            <span className="flex-shrink-0 rounded-sm bg-accent/15 px-1 text-[0.6875rem] text-accent">
              当前
            </span>
          )}
          {space.pinned && <Pin className="h-3 w-3 flex-shrink-0 fill-current text-text-muted" />}
        </span>
        {identityPath && (
          <span className="block truncate font-mono text-[0.6875rem] leading-snug text-text-secondary">
            {formatSpacePath(identityPath)}
          </span>
        )}
      </span>
    </button>
  );
}

function WorkspaceActions({
  space,
  canDelete,
  onTogglePinned,
  onRename,
  onDelete,
}: {
  space: Space;
  canDelete: boolean;
  onTogglePinned: () => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  const controls = [
    { Icon: Pin, label: space.pinned ? '取消固定' : '固定工作区', action: onTogglePinned },
    { Icon: Pencil, label: '重命名工作区', action: onRename },
    { Icon: Trash2, label: '删除工作区', action: onDelete, disabled: !canDelete },
  ];
  return (
    <div
      role="group"
      aria-label={`${getWorkspaceDisplayName(space)}的操作`}
      className="flex flex-wrap gap-1 border-b border-border bg-surface px-3 py-1.5"
    >
      {controls.map(({ Icon, label, action, disabled }) => (
        <button
          key={label}
          type="button"
          disabled={disabled}
          title={disabled ? '至少保留一个工作区' : undefined}
          className="inline-flex items-center gap-1.5 rounded px-2 py-1 text-[0.6875rem] text-text-secondary hover:bg-surface-lighter hover:text-text-primary disabled:opacity-35"
          onClick={action}
        >
          <Icon size={14} aria-hidden="true" />
          {label}
        </button>
      ))}
    </div>
  );
}

function WorkspaceNameEditor({
  inputRef,
  value,
  confirmLabel,
  testId,
  onChange,
  onConfirm,
  onCancel,
}: {
  inputRef: RefObject<HTMLInputElement>;
  value: string;
  confirmLabel: string;
  testId?: string;
  onChange: (value: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <form
      className="flex min-w-0 flex-1 items-center gap-1"
      onSubmit={(event) => {
        event.preventDefault();
        onConfirm();
      }}
    >
      <input
        ref={inputRef}
        data-testid={testId}
        className="h-7 min-w-0 flex-1 rounded border border-accent/60 bg-surface px-2 text-xs text-text-primary outline-none"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="工作区名称"
        aria-label="工作区名称"
      />
      <button
        type="submit"
        className="flex h-[28px] w-[28px] items-center justify-center rounded text-text-muted hover:bg-accent/15 hover:text-accent disabled:opacity-35"
        title={confirmLabel}
        disabled={!value.trim()}
      >
        <Check className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        className="flex h-[28px] w-[28px] items-center justify-center rounded text-text-muted hover:bg-surface-lighter hover:text-text-primary"
        title="取消"
        onClick={onCancel}
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </form>
  );
}

export function WorkspaceSwitcher({ open, onClose, variant, anchorRef }: WorkspaceSwitcherProps) {
  const spaces = useSpaceStore((state) => state.spaces);
  const activeSpaceId = useSpaceStore((state) => state.activeSpaceId);
  const switchSpace = useSpaceStore((state) => state.switchSpace);
  const addSpace = useSpaceStore((state) => state.addSpace);
  const removeSpace = useSpaceStore((state) => state.removeSpace);
  const renameSpace = useSpaceStore((state) => state.renameSpace);
  const toggleSpacePinned = useSpaceStore((state) => state.toggleSpacePinned);

  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [actionId, setActionId] = useState<string | null>(null);
  const [showNewInput, setShowNewInput] = useState(false);
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [position, setPosition] = useState<AnchoredPosition>({ x: 8, y: 8, height: 480 });

  const surfaceRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const newInputRef = useRef<HTMLInputElement>(null);
  const editInputRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef(new Map<string, HTMLButtonElement>());

  const displaySections = useMemo(() => {
    if (query.trim()) {
      return [{ id: 'search', label: '搜索结果', spaces: rankWorkspaceOptions(spaces, query) }];
    }
    return buildSpaceSections(spaces, activeSpaceId);
  }, [spaces, activeSpaceId, query]);
  const visibleSpaces = useMemo(
    () => displaySections.flatMap((section) => section.spaces),
    [displaySections],
  );
  const nameCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const space of visibleSpaces) {
      const name = getWorkspaceDisplayName(space).toLowerCase();
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return counts;
  }, [visibleSpaces]);
  const searching = Boolean(query.trim());
  const selectedSpace =
    visibleSpaces.find((space) => space.id === selectedId) ??
    visibleSpaces[0] ??
    (!query.trim() ? spaces.find((space) => space.id === activeSpaceId) : null) ??
    null;

  const updatePosition = useCallback(() => {
    if (variant !== 'anchored') return;
    const rect = anchorRef?.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(SWITCHER_WIDTH, window.innerWidth - VIEWPORT_GUTTER * 2);
    const maxX = Math.max(VIEWPORT_GUTTER, window.innerWidth - width - VIEWPORT_GUTTER);
    const y = rect.bottom + 4;
    setPosition({
      x: Math.min(Math.max(VIEWPORT_GUTTER, rect.left), maxX),
      y,
      height: Math.min(SWITCHER_HEIGHT, Math.max(180, window.innerHeight - y - VIEWPORT_GUTTER)),
    });
  }, [anchorRef, variant]);

  useEffect(() => {
    if (!open) return;
    const state = useSpaceStore.getState();
    setQuery('');
    setSelectedId(state.activeSpaceId || state.spaces[0]?.id || null);
    setShowNewInput(false);
    setNewName('');
    setEditingId(null);
    setActionId(null);
    updatePosition();
    const timer = window.setTimeout(() => searchInputRef.current?.focus(), 40);
    return () => window.clearTimeout(timer);
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open || variant !== 'anchored') return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!surfaceRef.current?.contains(target) && !anchorRef?.current?.contains(target)) onClose();
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('resize', updatePosition);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('resize', updatePosition);
    };
  }, [open, variant, anchorRef, onClose, updatePosition]);

  const dismiss = useCallback(() => {
    if (editingId || actionId || showNewInput) {
      setEditingId(null);
      setActionId(null);
      setShowNewInput(false);
      setNewName('');
      searchInputRef.current?.focus();
      return;
    }
    onClose();
  }, [editingId, actionId, showNewInput, onClose]);

  useEffect(() => {
    if (!open) return;
    const handleEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') dismiss();
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [open, dismiss]);

  useEffect(() => {
    if (!open) return;
    if (selectedId && visibleSpaces.some((space) => space.id === selectedId)) return;
    setSelectedId(visibleSpaces[0]?.id ?? null);
    setEditingId(null);
    setActionId(null);
  }, [open, selectedId, visibleSpaces]);

  useEffect(() => {
    if (!selectedId) return;
    rowRefs.current.get(selectedId)?.scrollIntoView({ block: 'nearest' });
  }, [selectedId]);

  useEffect(() => {
    const id = editingId ?? actionId;
    if (id) rowRefs.current.get(id)?.closest('[role="listitem"]')?.scrollIntoView({ block: 'nearest' });
  }, [actionId, editingId]);

  useEffect(() => {
    if (!editingId) return;
    const timer = window.setTimeout(() => {
      editInputRef.current?.focus();
      editInputRef.current?.select();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [editingId]);

  useEffect(() => {
    if (!showNewInput) return;
    const timer = window.setTimeout(() => newInputRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [showNewInput]);

  const handleQueryChange = useCallback(
    (value: string) => {
      setQuery(value);
      setEditingId(null);
      setActionId(null);
      const nextSpaces = value.trim()
        ? rankWorkspaceOptions(spaces, value)
        : buildSpaceSections(spaces, activeSpaceId).flatMap((section) => section.spaces);
      setSelectedId(nextSpaces[0]?.id ?? null);
    },
    [spaces, activeSpaceId],
  );

  const moveSelection = useCallback(
    (delta: number) => {
      if (visibleSpaces.length === 0) return;
      const currentIndex = visibleSpaces.findIndex((space) => space.id === selectedId);
      const nextIndex = Math.min(
        visibleSpaces.length - 1,
        Math.max(0, (currentIndex < 0 ? 0 : currentIndex) + delta),
      );
      setSelectedId(visibleSpaces[nextIndex].id);
    },
    [visibleSpaces, selectedId],
  );

  const handleSearchKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        moveSelection(1);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        moveSelection(-1);
      } else if (event.key === 'Enter') {
        event.preventDefault();
        if (selectedSpace) {
          onClose();
          void switchSpace(selectedSpace.id);
        }
      } else if (event.key === 'Escape') {
        event.stopPropagation();
        dismiss();
      }
    },
    [moveSelection, selectedSpace, onClose, switchSpace, dismiss],
  );

  const handleAdd = useCallback(() => {
    const name = newName.trim();
    if (!name) return;
    addSpace(name);
    setNewName('');
    setShowNewInput(false);
    searchInputRef.current?.focus();
  }, [addSpace, newName]);

  const beginRename = (space: Space) => {
    setEditingId(space.id);
    setEditValue(getWorkspaceDisplayName(space));
    setActionId(null);
    setShowNewInput(false);
  };

  const confirmRename = useCallback(() => {
    if (!editingId) return;
    const name = editValue.trim();
    if (name) renameSpace(editingId, name);
    setEditingId(null);
    searchInputRef.current?.focus();
  }, [editingId, editValue, renameSpace]);

  const handleDelete = async (space: Space) => {
    if (spaces.length <= 1) return;
    setActionId(null);
    const confirmed = await appDialog.confirm({
      title: '删除工作区',
      message: `确定删除工作区“${getWorkspaceDisplayName(space)}”吗？\n这不会删除磁盘上的文件。`,
    });
    if (!confirmed) return;
    await removeSpace(space.id);
    const state = useSpaceStore.getState();
    setSelectedId(state.activeSpaceId || state.spaces[0]?.id || null);
  };

  if (!open) return null;

  const rootTestId = variant === 'anchored' ? 'workspace-dropdown' : 'workspace-search';
  const inputTestId = variant === 'anchored' ? 'workspace-dropdown-search' : 'workspace-search-input';
  const rowTestId = variant === 'anchored' ? 'workspace-dropdown-item' : 'workspace-search-result';
  const surfaceStyle: CSSProperties = {
    width: SWITCHER_WIDTH,
    ...(variant === 'anchored'
      ? { left: position.x, top: position.y, maxHeight: position.height }
      : { maxHeight: `min(${SWITCHER_HEIGHT}px, calc(100vh - 24px))` }),
  };

  const surface = (
    <div
      ref={surfaceRef}
      data-testid={rootTestId}
      className={`solid-elevated-surface z-[220] flex max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded border border-border-strong shadow-2xl ${
        variant === 'anchored' ? 'fixed' : 'relative'
      }`}
      style={surfaceStyle}
      role="dialog"
      aria-modal={variant === 'modal'}
      aria-label="切换工作区"
      onMouseDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
      }}
    >
      <div className="flex min-h-11 flex-shrink-0 items-center gap-2 border-b border-border px-3 py-1">
        <Search className="h-4 w-4 flex-shrink-0 text-accent" />
        <input
          ref={searchInputRef}
          data-testid={inputTestId}
          className="min-w-0 flex-1 bg-transparent text-sm text-text-primary outline-none placeholder:text-text-secondary"
          placeholder="搜索工作区名称或目录"
          value={query}
          onChange={(event) => handleQueryChange(event.target.value)}
          onKeyDown={handleSearchKeyDown}
        />
        {searching && (
          <span className="flex-shrink-0 text-xs tabular-nums text-text-secondary">
            {visibleSpaces.length}/{spaces.length}
          </span>
        )}
        <button
          className="flex h-[28px] w-[28px] items-center justify-center rounded text-text-muted transition-colors hover:bg-surface-lighter hover:text-text-primary"
          onClick={onClose}
          title="关闭"
          aria-label="关闭工作区选择器"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto py-1">
        {visibleSpaces.length === 0 ? (
          <div className="px-3 py-10 text-center text-xs text-text-secondary">没有匹配的工作区</div>
        ) : (
          displaySections.map((section) =>
            section.spaces.length > 0 ? (
              <section key={section.id} data-testid={`workspace-section-${section.id}`}>
                <div className="flex min-h-6 items-center px-3 text-[0.6875rem] font-medium text-text-secondary">
                  {section.label}
                </div>
                <div role="list" aria-label={section.label}>
                  {section.spaces.map((space) => {
                    const name = getWorkspaceDisplayName(space);
                    const selected = space.id === selectedSpace?.id;
                    const actionsOpen = actionId === space.id;
                    return (
                      <div key={space.id} role="listitem">
                        <div className="group relative">
                          <WorkspaceRow
                            space={space}
                            query={query}
                            showPath={searching || (nameCounts.get(name.toLowerCase()) ?? 0) > 1}
                            active={space.id === activeSpaceId}
                            selected={selected}
                            testId={rowTestId}
                            rowRef={(element) => {
                              if (element) rowRefs.current.set(space.id, element);
                              else rowRefs.current.delete(space.id);
                            }}
                            onSelect={() => setSelectedId(space.id)}
                            onOpen={() => {
                              onClose();
                              void switchSpace(space.id);
                            }}
                          />
                          <button
                            type="button"
                            aria-label={`${name}的更多操作`}
                            title="更多操作"
                            aria-expanded={actionsOpen}
                            className={`absolute right-2 top-1/2 flex h-[28px] w-[28px] -translate-y-1/2 items-center justify-center rounded text-text-secondary hover:bg-surface-lighter hover:text-text-primary ${
                              selected || actionsOpen
                                ? 'opacity-100'
                                : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                            }`}
                            onFocus={() => setSelectedId(space.id)}
                            onClick={() => {
                              setSelectedId(space.id);
                              setEditingId(null);
                              setShowNewInput(false);
                              setActionId(actionsOpen ? null : space.id);
                            }}
                          >
                            <Ellipsis size={16} aria-hidden="true" />
                          </button>
                        </div>
                        {actionsOpen && (
                          <WorkspaceActions
                            space={space}
                            canDelete={spaces.length > 1}
                            onTogglePinned={() => {
                              toggleSpacePinned(space.id);
                              setActionId(null);
                              searchInputRef.current?.focus();
                            }}
                            onRename={() => beginRename(space)}
                            onDelete={() => void handleDelete(space)}
                          />
                        )}
                        {editingId === space.id && (
                          <div className="flex border-b border-border bg-surface px-3 py-1.5">
                            <WorkspaceNameEditor
                              inputRef={editInputRef}
                              value={editValue}
                              confirmLabel="确认重命名"
                              testId="workspace-rename-input"
                              onChange={setEditValue}
                              onConfirm={confirmRename}
                              onCancel={dismiss}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            ) : null,
          )
        )}
      </div>

      <div className="flex min-h-10 flex-shrink-0 items-center border-t border-border px-2 py-1">
        {showNewInput ? (
          <WorkspaceNameEditor
            inputRef={newInputRef}
            value={newName}
            confirmLabel="创建工作区"
            onChange={setNewName}
            onConfirm={handleAdd}
            onCancel={dismiss}
          />
        ) : (
          <button
            type="button"
            className="flex h-7 w-full items-center gap-2 rounded px-2 text-left text-xs text-text-secondary transition-colors hover:bg-accent/10 hover:text-text-primary"
            onClick={() => {
              setEditingId(null);
              setActionId(null);
              setShowNewInput(true);
            }}
          >
            <Plus className="h-3.5 w-3.5 text-accent" />
            新建工作区
          </button>
        )}
      </div>
    </div>
  );

  return createPortal(
    variant === 'modal' ? (
      <div
        className="fixed inset-0 z-[210] flex items-center justify-center bg-black/30 px-2 py-3"
        onMouseDown={onClose}
      >
        {surface}
      </div>
    ) : (
      surface
    ),
    document.body,
  );
}

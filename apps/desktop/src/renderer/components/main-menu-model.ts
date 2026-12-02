import type { LucideIcon } from 'lucide-react';
import {
  ArrowRightLeft,
  CheckSquare,
  Columns2,
  Copy,
  Eye,
  FilePlus2,
  FolderOpen,
  FolderPlus,
  LogOut,
  PanelLeft,
  PanelRight,
  Plug,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { useFileStore } from '../plugins/file-explorer/store';
import { useLayoutStore } from '../framework/store/layout-store';
import { useAppStore } from '../framework/store/app-store';
import {
  activeSide,
  deleteFiles,
  openFolder,
  transferFiles,
  type useFileCommandContext,
} from './file-commands';

export interface CommandItem {
  id: string;
  label: string;
  icon: LucideIcon;
  action: () => void | Promise<void>;
  shortcut?: string;
  disabled?: boolean;
  description?: string;
  checked?: boolean;
  danger?: boolean;
}
export interface CommandGroup {
  label: string;
  items: CommandItem[];
}
export interface MainMenu {
  id: string;
  label: string;
  groups: CommandGroup[];
}
export type MainMenuEntry = MainMenu | { id: string; label: string; openDialog: () => void };

type Context = ReturnType<typeof useFileCommandContext>;

export function fileMenu(context: Context, newFolder: () => void): MainMenu {
  return {
    id: 'file',
    label: '文件',
    groups: [
      {
        label: '打开与标签',
        items: [
          { id: 'open', label: '打开文件夹', icon: FolderOpen, shortcut: 'Ctrl+O', action: openFolder },
          {
            id: 'new-tab',
            label: '新建标签',
            icon: FilePlus2,
            shortcut: 'Ctrl+T',
            action: () => {
              window.dispatchEvent(new CustomEvent('explore:new-tab'));
            },
          },
          {
            id: 'close-tab',
            label: '关闭当前标签',
            icon: X,
            shortcut: 'Ctrl+W',
            action: () => {
              window.dispatchEvent(new CustomEvent('explore:close-tab'));
            },
          },
        ],
      },
      {
        label: '创建',
        items: [
          {
            id: 'new-folder',
            label: '新建文件夹',
            icon: FolderPlus,
            shortcut: 'F7',
            action: newFolder,
            disabled: !context.canCreate,
            description: context.canCreate ? undefined : '请先在文件面板中打开目录',
          },
        ],
      },
      { label: '应用', items: [{ id: 'quit', label: '退出', icon: LogOut, action: () => window.close() }] },
    ],
  };
}

export function editMenu(context: Context): MainMenu {
  return {
    id: 'edit',
    label: '编辑',
    groups: [
      {
        label: '跨栏整理',
        items: [
          {
            id: 'copy',
            label: `复制到${context.targetLabel}`,
            icon: Copy,
            shortcut: 'F5',
            action: () => transferFiles('copy'),
            disabled: !!context.transferReason,
            description: context.transferReason,
          },
          {
            id: 'move',
            label: `移动到${context.targetLabel}`,
            icon: ArrowRightLeft,
            shortcut: 'F6',
            action: () => transferFiles('move'),
            disabled: !!context.transferReason,
            description: context.transferReason,
          },
        ],
      },
      {
        label: '选择',
        items: [
          {
            id: 'select-all',
            label: '全选',
            icon: CheckSquare,
            shortcut: 'Ctrl+A',
            disabled: !context.isFilePanel,
            action: () => useFileStore.getState().selectAll(activeSide()),
          },
        ],
      },
      {
        label: '移除项目',
        items: [
          {
            id: 'delete',
            label: '删除',
            icon: Trash2,
            shortcut: 'F8',
            disabled: !context.canDelete,
            description: '移到回收站，可恢复',
            action: () => deleteFiles(),
          },
          {
            id: 'permanent-delete',
            label: '永久删除',
            icon: Trash2,
            shortcut: 'Shift+F8',
            disabled: !context.canDelete,
            danger: true,
            description: '不可从回收站恢复，需二次确认',
            action: () => deleteFiles(true),
          },
        ],
      },
    ],
  };
}

export function viewMenu(context: Context): MainMenu {
  const layout = useLayoutStore.getState();
  return {
    id: 'view',
    label: '查看',
    groups: [
      {
        label: '目录显示',
        items: [
          {
            id: 'hidden',
            label: '显示隐藏文件',
            icon: Eye,
            shortcut: 'Ctrl+H',
            checked: context.showHidden,
            disabled: !context.isFilePanel,
            action: () => useFileStore.getState().toggleHidden(activeSide()),
          },
          {
            id: 'refresh',
            label: '刷新',
            icon: RefreshCw,
            shortcut: 'Ctrl+R',
            disabled: !context.isFilePanel || !context.path,
            action: () => useFileStore.getState().refresh(activeSide()),
          },
        ],
      },
      {
        label: '面板布局',
        items: [
          {
            id: 'dual',
            label: '双栏布局',
            icon: Columns2,
            checked: context.mode === 'dual',
            action: () => layout.setMode(context.mode === 'dual' ? 'single' : 'dual'),
          },
          {
            id: 'focus-left',
            label: '聚焦左侧面板',
            icon: PanelLeft,
            action: () => layout.setActivePanel('left'),
          },
          {
            id: 'focus-right',
            label: '聚焦右侧面板',
            icon: PanelRight,
            disabled: context.mode !== 'dual',
            action: () => layout.setActivePanel('right'),
          },
        ],
      },
      {
        label: '扩展',
        items: [
          {
            id: 'plugins',
            label: '管理插件...',
            icon: Plug,
            action: () => useAppStore.getState().setShowPluginManager(true),
          },
        ],
      },
    ],
  };
}

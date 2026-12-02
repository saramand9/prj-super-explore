import { useCallback } from 'react';
import { Folder, FolderTree, Search, Star, FileText, Smile } from 'lucide-react';
import { useLayoutStore } from '../framework/layout';
import { pluginManager } from '../framework/plugin-system';

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  folder: Folder,
  search: Search,
  star: Star,
  '📁': Folder,
  '🔍': Search,
  '⭐': Star,
  '📄': FileText,
  '👋': Smile,
};

function getIcon(iconName: string) {
  const Icon = ICON_MAP[iconName] ?? Folder;
  return Icon;
}

function activityButtonClass(active: boolean): string {
  return `w-8 h-8 flex items-center justify-center rounded-md transition-colors ${
    active ? 'bg-accent/15 text-accent' : 'text-text-muted hover:text-text-secondary hover:bg-surface-lighter'
  }`;
}

export function ActivityBar({
  directoryTreeOpen,
  onToggleDirectoryTree,
  onPluginChange,
}: {
  directoryTreeOpen: boolean;
  onToggleDirectoryTree: () => void;
  onPluginChange: (side: 'left' | 'right', pluginId: string, panelId: string) => void;
}) {
  const activePanel = useLayoutStore((s) => s.layout.id);
  const leftPlugin = useLayoutStore((s) => s.layout.left.pluginId);
  const rightPlugin = useLayoutStore((s) => s.layout.right.pluginId);

  const currentPlugin = activePanel === 'right' ? rightPlugin : leftPlugin;

  const items = pluginManager.getActivityBarPanels();

  const handleClick = useCallback(
    (pluginId: string, panelId: string) => {
      const layout = useLayoutStore.getState().layout;
      const targetSide = layout.id === 'left' || layout.id === 'right' ? layout.id : 'left';
      onPluginChange(targetSide, pluginId, panelId);
    },
    [onPluginChange],
  );

  return (
    <div className="w-10 flex-shrink-0 bg-surface-light border-r border-border flex flex-col items-center py-2 gap-1">
      <button
        type="button"
        className={activityButtonClass(directoryTreeOpen)}
        aria-label="左栏目录树"
        title="左栏目录树"
        aria-expanded={directoryTreeOpen}
        aria-controls={directoryTreeOpen ? 'left-directory-tree' : undefined}
        onClick={onToggleDirectoryTree}
      >
        <FolderTree className="h-4 w-4" aria-hidden="true" />
      </button>
      {items.map((item) => {
        const Icon = getIcon(item.icon ?? '');
        const isCurrent = currentPlugin === item.pluginId;
        return (
          <button
            key={item.id}
            className={activityButtonClass(isCurrent)}
            onClick={() => handleClick(item.pluginId, item.panelId)}
            title={item.title}
          >
            <Icon className="w-4 h-4" />
          </button>
        );
      })}
    </div>
  );
}

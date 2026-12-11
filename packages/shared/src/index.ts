export type {
  FileEntry,
  FileStat,
  FileOpResult,
  SortKey,
  SortConfig,
  FileConflictStrategy,
} from './types/file';
export type {
  IpcChannels,
  IpcEvents,
  IpcErrorCode,
  IpcErrorInfo,
  FileReadResult,
  FulltextMatch,
  SearchResult,
  ScanSummary,
  IndexResult,
  DirSizeResult,
} from './types/ipc';
export type {
  PluginManifest,
  PluginContributions,
  PanelContribution,
  CommandContribution,
  KeybindingContribution,
  MenuContribution,
  FileHandlerContribution,
  SearchProviderContribution,
  BookmarkProviderContribution,
  ConfigSchema,
  ConfigItem,
  PluginInfo,
  PluginModule,
  PluginContext,
  FsApi,
  SearchApi,
  CommandsApi,
  NotificationsApi,
  PanelsApi,
  EventsApi,
} from './types/plugin';
export type {
  Bookmark,
  Space,
  PanelConfig,
  LayoutConfig,
  AppSettings,
  AppearanceSettings,
} from './types/config';
export { REQUEST_CHANNELS, EVENT_CHANNELS, IPC_ERROR_PREFIX } from './bridge';
export type { ExploreApi } from './bridge';
export { UPDATE_CHANNELS } from './types/update';
export type { UpdateState, UpdateStatus } from './types/update';
export { normalizeWindowsDriveRoot } from './paths';

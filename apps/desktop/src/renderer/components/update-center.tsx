import { useEffect } from 'react';
import { CheckCircle2, ChevronRight, CircleAlert, Loader2 } from 'lucide-react';
import { UPDATE_CHANNELS, type UpdateStatus } from '@explore/shared';
import { ipc } from '../framework/bridge/ipc-client';
import { connectUpdates, isPreparingUpdate, useUpdateStore } from '../framework/store/update-store';
import { saveBeforeUpdate } from './update-persistence';

const LABELS: Record<UpdateStatus, string> = {
  disabled: '开发模式不检查更新',
  idle: '尚未检查更新',
  checking: '正在检查更新…',
  available: '发现新版本',
  downloading: '正在下载安装包…',
  downloaded: '更新已下载',
  preparing: '正在保存工作空间与设置…',
  installing: '正在启动安装程序…',
  error: '更新未完成',
};

const ACTIONS: Partial<Record<UpdateStatus, { action: 'check' | 'download' | 'install'; label: string }>> = {
  idle: { action: 'check', label: '检查更新' },
  error: { action: 'check', label: '检查更新' },
  available: { action: 'download', label: '下载更新' },
  downloaded: { action: 'install', label: '重启并安装' },
};

export function UpdateCenter({ onOpenHelp }: { onOpenHelp: () => void }) {
  const state = useUpdateStore((store) => store.state);
  const busy = state?.status === 'preparing' || state?.status === 'installing';

  useEffect(() => {
    const disconnect = connectUpdates();
    const offSave = ipc.on(
      UPDATE_CHANNELS.beforeInstall,
      ({ requestId }) => void saveBeforeUpdate(requestId),
    );
    // Freeze edits synchronously while the main process waits for a persistence acknowledgement.
    const preventEdits = (event: Event) => {
      if (!isPreparingUpdate()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const inputs = ['keydown', 'keyup', 'pointerdown', 'click', 'drop', 'paste'] as const;
    for (const name of inputs) window.addEventListener(name, preventEdits, true);
    return () => {
      disconnect();
      offSave();
      for (const name of inputs) window.removeEventListener(name, preventEdits, true);
    };
  }, []);

  const showBadge =
    state && ['available', 'downloading', 'downloaded', 'preparing', 'installing'].includes(state.status);
  return (
    <>
      {showBadge && (
        <button
          className="mx-2 rounded px-2 py-0.5 text-xs text-accent hover:bg-accent/10"
          onClick={onOpenHelp}
          aria-haspopup="dialog"
          data-testid="update-badge"
        >
          {state.status === 'downloading' ? `下载 ${Math.floor(state.percent ?? 0)}%` : LABELS[state.status]}
        </button>
      )}
      {busy && (
        <div
          role="status"
          className="fixed inset-0 z-[500] flex items-center justify-center bg-black/50 text-sm text-white"
        >
          {LABELS[state.status]}
        </div>
      )}
    </>
  );
}

export function UpdatePanel({ onDefer }: { onDefer: () => void }) {
  const { state, error, run } = useUpdateStore();
  const status = state?.status;
  const primary = status && ACTIONS[status];
  const canDefer = status === 'available' || status === 'downloaded';
  const checkedAt = state?.checkedAt;
  const current = status === 'idle' && !!checkedAt;
  const ready = current || status === 'downloaded';
  const busy =
    (!state && !error) || status === 'checking' || status === 'preparing' || status === 'installing';
  const message = error ?? state?.message;
  const availableVersion = (canDefer || status === 'downloading') && state?.availableVersion;
  const Icon = ready ? CheckCircle2 : busy ? Loader2 : null;
  const label = current
    ? '已是最新版本'
    : status
      ? LABELS[status]
      : error
        ? '无法读取更新状态'
        : '正在读取更新状态…';

  return (
    <section className="help-section" aria-labelledby="help-update-title">
      <div className="help-update__row">
        <div>
          <h3 id="help-update-title" className="help-section__title">
            软件更新
          </h3>
          <p className={`help-update__status${ready ? ' help-update__status--ready' : ''}`} role="status">
            {Icon && (
              <Icon
                size={16}
                strokeWidth={1.7}
                className={busy ? 'motion-safe:animate-spin' : ''}
                aria-hidden="true"
              />
            )}
            <span>{label}</span>
            {availableVersion && <span className="font-mono">v{availableVersion}</span>}
          </p>
          {current && <p className="help-update__checked">最近检查 {new Date(checkedAt).toLocaleString()}</p>}
        </div>
        {primary && (
          <div className="help-update__actions">
            {canDefer && (
              <button type="button" className="command-button" onClick={onDefer}>
                稍后
              </button>
            )}
            <button
              type="button"
              className="command-button command-button--primary"
              aria-describedby={canDefer ? 'help-update-unsigned' : undefined}
              onClick={() => void run(primary.action)}
            >
              {primary.label}
            </button>
          </div>
        )}
      </div>
      {state?.status === 'downloading' && (
        <div className="help-update__progress">
          <progress aria-label="更新下载进度" max={100} value={state.percent ?? 0} />
          <span>{Math.floor(state.percent ?? 0)}%</span>
        </div>
      )}
      {canDefer && (
        <details className="help-update__notes">
          <summary>
            <ChevronRight size={14} className="help-disclosure-chevron" aria-hidden="true" />
            <span>安装说明</span>
            <span id="help-update-unsigned" className="help-update__unsigned">
              安装包未签名
            </span>
          </summary>
          <ul>
            <li>更新来自 GitHub Releases。安装包未签名，下载时校验完整性。</li>
            <li>安装前会保存工作空间和设置。文件操作结束后才能重启。</li>
            <li>重启并安装由你确认。</li>
          </ul>
        </details>
      )}
      {message && (
        <p role="alert" className="help-update__error">
          <CircleAlert size={16} aria-hidden="true" />
          <span>{message}</span>
        </p>
      )}
    </section>
  );
}

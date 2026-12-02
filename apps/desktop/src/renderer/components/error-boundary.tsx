import { Component, type ReactNode, type ErrorInfo } from 'react';
import { ipc } from '../framework/bridge/ipc-client';
import { reportError } from '../framework/diagnostics';

interface Props {
  children: ReactNode;
  name: string;
  resetKey?: string;
}

interface State {
  error: Error | null;
  feedback: string;
  pending: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, feedback: '', pending: false };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    reportError(
      this.props.name,
      new Error(`${error.message}\n${error.stack ?? ''}\n${info.componentStack ?? ''}`),
    );
  }

  componentDidUpdate(previous: Props): void {
    if (this.state.error && previous.resetKey !== this.props.resetKey) this.reset();
  }

  private reset = () => this.setState({ error: null, feedback: '', pending: false });

  private runDiagnostic = async (action: 'copy' | 'openLogs') => {
    const { error, pending } = this.state;
    if (!error || pending) return;
    this.setState({ feedback: '', pending: true });

    let feedback: string;
    try {
      if (action === 'copy') {
        await ipc.invoke('app:copyDiagnostics', {
          source: this.props.name,
          message: error.message,
          stack: error.stack,
        });
        feedback = '已复制诊断信息';
      } else {
        await ipc.invoke('app:openLogs', undefined);
        feedback = '已打开日志目录';
      }
    } catch {
      feedback = action === 'copy' ? '复制失败，可以打开日志目录查看日志。' : '无法打开日志目录。';
    }
    this.setState((current) => (current.error === error ? { feedback, pending: false } : null));
  };

  render() {
    if (this.state.error) {
      return (
        <div
          role="alert"
          data-testid="panel-error"
          className="m-3 rounded border border-red-500/40 bg-surface-light p-4 text-sm text-text-primary"
        >
          <strong>此区域暂时无法显示</strong>
          <div className="mt-3 text-xs">
            <button type="button" className="rounded bg-accent px-3 py-1 text-white" onClick={this.reset}>
              重新加载
            </button>
          </div>
          <details className="mt-3 text-xs text-text-secondary">
            <summary className="cursor-pointer">错误详情</summary>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                className="rounded border border-border px-3 py-1 hover:bg-surface-lighter disabled:opacity-50"
                disabled={this.state.pending}
                onClick={() => void this.runDiagnostic('copy')}
              >
                复制诊断信息
              </button>
              <button
                type="button"
                className="rounded border border-border px-3 py-1 hover:bg-surface-lighter disabled:opacity-50"
                disabled={this.state.pending}
                onClick={() => void this.runDiagnostic('openLogs')}
              >
                打开日志目录
              </button>
            </div>
            {this.state.feedback && (
              <p role="status" className="mt-2">
                {this.state.feedback}
              </p>
            )}
            <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words">
              {this.state.error.message}
              {'\n'}
              {this.state.error.stack}
            </pre>
          </details>
        </div>
      );
    }
    return this.props.children;
  }
}

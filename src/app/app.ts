import { CommonModule } from '@angular/common';
import { AfterViewInit, ApplicationRef, ChangeDetectorRef, Component, ElementRef, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { FitAddon } from '@xterm/addon-fit';
import { Terminal as XTerm } from '@xterm/xterm';
import { FormsModule } from '@angular/forms';
import type { editor as MonacoEditor } from 'monaco-editor';
import {
  Archive,
  Download,
  FileUp,
  FolderOpen,
  KeyRound,
  ListPlus,
  Pencil,
  Play,
  Plus,
  RefreshCcw,
  RotateCw,
  Save,
  Search,
  Settings,
  ShieldCheck,
  Terminal as TerminalIcon,
  Trash2,
  Upload,
  X,
} from 'lucide-angular';
import { LucideAngularModule } from 'lucide-angular';
import type {
  FileTransferResult,
  HostConnectionStatus,
  MacroDefinition,
  MacroUpload,
  RemoteAuthorizedKeyEntry,
  RemoteAuthorizedKeysResult,
  RemoteRunEvent,
  RemoteRunResult,
  RawSshConfig,
  SshConfigState,
  SshHostEntry,
  SshKeyStatus,
  SshManagerApi,
  TerminalEvent,
} from './ssh-api.types';

type Panel = 'host' | 'execute' | 'terminal' | 'pubkey';
type WorkspaceMode = 'hosts' | 'settings';
type SettingsPanel = 'keys' | 'macros' | 'config' | 'backup';
type ExecutionSummary = {
  title: string;
  status: 'idle' | 'running' | 'success' | 'failed';
  host: string;
  detail: string;
};
type TerminalConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';
type TerminalState = {
  sessionId: string;
  status: TerminalConnectionStatus;
  hostAlias: string;
  output: string;
};
type ExecutionState = {
  hostAlias: string;
  log: string;
  summary: ExecutionSummary | null;
  activeRunId: string;
  streamKind: 'stdout' | 'stderr' | '';
};
type HostStatusView = HostConnectionStatus | {
  id: string;
  alias: string;
  ok: false;
  status: 'checking' | 'unknown' | 'skipped';
  durationMs: number;
  message: string;
  checkedAt: string;
};

@Component({
  selector: 'app-root',
  imports: [CommonModule, FormsModule, LucideAngularModule],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App implements AfterViewInit, OnInit, OnDestroy {
  @ViewChild('xtermHost') private xtermHost?: ElementRef<HTMLDivElement>;
  @ViewChild('executionLogPane') private executionLogPane?: ElementRef<HTMLPreElement>;
  @ViewChild('macroScriptEditorHost') private macroScriptEditorHost?: ElementRef<HTMLDivElement>;

  protected readonly icons = {
    archive: Archive,
    download: Download,
    fileUp: FileUp,
    folderOpen: FolderOpen,
    keyRound: KeyRound,
    listPlus: ListPlus,
    pencil: Pencil,
    play: Play,
    plus: Plus,
    refresh: RefreshCcw,
    rotate: RotateCw,
    save: Save,
    search: Search,
    settings: Settings,
    shield: ShieldCheck,
    terminal: TerminalIcon,
    trash: Trash2,
    upload: Upload,
    x: X,
  };

  protected activePanel: Panel = 'host';
  protected workspaceMode: WorkspaceMode = 'hosts';
  protected activeSettingsPanel: SettingsPanel = 'keys';
  protected initializing = true;
  protected busy = false;
  protected toast = '';
  protected startupError = '';
  protected hostSearch = '';
  protected hostTagFilter = '';
  protected hostTagInput = '';
  protected proxyJumpSearch = '';
  protected proxyJumpDropdownOpen = false;
  protected runMacroSearch = '';
  protected runMacroDropdownOpen = false;
  protected hostTagSearch = '';
  protected hostTagDropdownOpen = false;
  protected hostStatusChecking = false;
  protected hostStatusCheckedAt = '';
  protected runningLabel = '';
  protected draggedHostId = '';
  protected dragOverHostId = '';
  protected configState: SshConfigState | null = null;
  protected hosts: SshHostEntry[] = [];
  protected selectedHostId = '';
  protected editingHost: SshHostEntry = this.emptyHost();
  protected keyStatus: SshKeyStatus | null = null;
  protected keyBits = 4096;
  protected keyComment = '';
  protected macros: MacroDefinition[] = [];
  protected selectedMacroId = '';
  protected selectedRunMacroId = '';
  protected macroDraft: MacroDefinition = this.emptyMacro();
  protected hostPassword = '';
  protected remoteAuthorizedKeys: RemoteAuthorizedKeyEntry[] = [];
  protected remoteKeyStatus: RemoteAuthorizedKeysResult | null = null;
  protected remoteKeyLog = '등록 상태 확인 전입니다.';
  protected rawSshConfigPath = '';
  protected rawSshConfigText = '';
  protected rawSshConfigBackupPath = '';
  protected backupLog = '아직 백업/복원 작업이 없습니다.';

  private renderQueued = false;
  private renderTimeout = 0;
  private executionLogScrollQueued = false;
  private terminalDataUnsubscribe: () => void = () => undefined;
  private terminalStatusUnsubscribe: () => void = () => undefined;
  private runEventUnsubscribe: () => void = () => undefined;
  private terminalStates = new Map<string, TerminalState>();
  private executionStates = new Map<string, ExecutionState>();
  private hostStatusById = new Map<string, HostStatusView>();
  private xterm: XTerm | null = null;
  private fitAddon: FitAddon | null = null;
  private xtermInputDisposable: { dispose(): void } | null = null;
  private terminalResizeObserver: ResizeObserver | null = null;
  private macroEditorResizeObserver: ResizeObserver | null = null;
  private macroEditorChangeDisposable: { dispose(): void } | null = null;
  private macroEditor: MonacoEditor.IStandaloneCodeEditor | null = null;
  private macroEditorModel: MonacoEditor.ITextModel | null = null;
  private monacoApi: typeof import('monaco-editor/esm/vs/editor/editor.api.js') | null = null;
  private macroEditorLayoutFrame = 0;
  private macroEditorLayoutTimeout = 0;
  private macroEditorSyncQueued = false;
  private macroEditorValueSyncing = false;

  constructor(
    private readonly appRef: ApplicationRef,
    private readonly cdr: ChangeDetectorRef,
  ) {}

  async ngOnInit(): Promise<void> {
    this.keyComment = `remote-mgmt@${globalThis.location.hostname || 'local'}`;
    this.terminalDataUnsubscribe = this.api.onTerminalData((event) => this.handleTerminalData(event));
    this.terminalStatusUnsubscribe = this.api.onTerminalStatus((event) => this.handleTerminalStatus(event));
    this.runEventUnsubscribe = this.api.onRunEvent((event) => this.handleRunEvent(event));
    await this.refreshAll();
  }

  ngAfterViewInit(): void {
    this.ensureXterm();
    this.scheduleMacroEditorSync();
  }

  ngOnDestroy(): void {
    this.terminalDataUnsubscribe();
    this.terminalStatusUnsubscribe();
    this.runEventUnsubscribe();
    this.terminalStates.forEach((state) => {
      if (state.sessionId) {
        void this.api.stopTerminal({ sessionId: state.sessionId }).catch(() => undefined);
      }
    });
    this.terminalResizeObserver?.disconnect();
    this.xtermInputDisposable?.dispose();
    this.xterm?.dispose();
    this.disposeMacroEditor();
  }

  protected get selectedHost(): SshHostEntry | undefined {
    return this.hosts.find((host) => host.id === this.selectedHostId);
  }

  protected get filteredHosts(): SshHostEntry[] {
    const query = this.hostSearch.trim().toLowerCase();
    return this.hosts.filter((host) => {
      const matchesTag =
        !this.hostTagFilter ||
        (this.hostTagFilter === '__untagged__' ? (host.tags || []).length === 0 : (host.tags || []).includes(this.hostTagFilter));
      if (!matchesTag) {
        return false;
      }

      if (!query) {
        return true;
      }

      return [host.hostPatterns, host.alias, host.hostName, host.user, host.port, host.identityFile, host.proxyJump, ...(host.tags || [])]
        .join(' ')
        .toLowerCase()
        .includes(query);
    });
  }

  protected get allHostTags(): string[] {
    return [...new Set(this.hosts.flatMap((host) => host.tags || []))].sort((a, b) => a.localeCompare(b));
  }

  protected get hasUntaggedHosts(): boolean {
    return this.hosts.some((host) => (host.tags || []).length === 0);
  }

  protected get proxyJumpCandidates(): SshHostEntry[] {
    const currentAlias = this.runnableAlias(this.editingHost);
    return this.hosts.filter((host) => {
      const alias = this.runnableAlias(host);
      return Boolean(alias && alias !== currentAlias && host.id !== this.editingHost.id && !host.proxyJump.trim());
    });
  }

  protected get filteredProxyJumpCandidates(): SshHostEntry[] {
    const query = this.proxyJumpSearch.trim().toLowerCase();
    if (!query) {
      return this.proxyJumpCandidates;
    }

    return this.proxyJumpCandidates.filter((host) =>
      [host.hostPatterns, host.alias, host.hostName, host.user, host.port]
        .join(' ')
        .toLowerCase()
        .includes(query),
    );
  }

  protected get selectedProxyJumpLabel(): string {
    const proxyJump = this.editingHost.proxyJump.trim();
    if (!proxyJump) {
      return '설정안함';
    }

    const host = this.hosts.find((item) => this.runnableAlias(item) === proxyJump || item.hostPatterns.split(/\s+/).includes(proxyJump));
    return host ? `${this.runnableAlias(host)} · ${this.hostSubtitle(host)}` : proxyJump;
  }

  protected get filteredRunMacros(): MacroDefinition[] {
    const query = this.runMacroSearch.trim().toLowerCase();
    if (!query) {
      return this.macros;
    }

    return this.macros.filter((macro) =>
      [macro.name, macro.description]
        .join(' ')
        .toLowerCase()
        .includes(query),
    );
  }

  protected get selectedRunMacroLabel(): string {
    const selected = this.macros.find((macro) => macro.id === this.selectedRunMacroId);
    return selected ? selected.name : '전역 매크로 선택';
  }

  protected get selectedHostLabel(): string {
    const host = this.selectedHost || this.editingHost;
    return this.runnableAlias(host) || '선택된 Host 없음';
  }

  protected get hostTagFilterLabel(): string {
    if (!this.hostTagFilter) {
      return '전체 태그';
    }
    return this.hostTagFilter === '__untagged__' ? '태그 없음' : this.hostTagFilter;
  }

  protected get filteredHostTagOptions(): string[] {
    const query = this.hostTagSearch.trim().toLowerCase();
    if (!query) {
      return this.allHostTags;
    }
    return this.allHostTags.filter((tag) => tag.toLowerCase().includes(query));
  }

  protected get terminalConnected(): boolean {
    return this.terminalStatus === 'connected' && Boolean(this.terminalSessionId);
  }

  protected get terminalSessionId(): string {
    return this.getActiveTerminalState().sessionId;
  }

  protected get terminalStatus(): TerminalConnectionStatus {
    return this.getActiveTerminalState().status;
  }

  protected get terminalStatusText(): string {
    switch (this.terminalStatus) {
      case 'connected':
        return '연결됨';
      case 'connecting':
        return '연결 중';
      case 'error':
        return '오류';
      default:
        return '연결 안됨';
    }
  }

  protected get terminalStatusClass(): string {
    switch (this.terminalStatus) {
      case 'connected':
        return 'bg-emerald-600 text-white';
      case 'connecting':
        return 'bg-sky-600 text-white';
      case 'error':
        return 'bg-rose-600 text-white';
      default:
        return 'bg-slate-600 text-white';
    }
  }

  protected get executionLog(): string {
    return this.getActiveExecutionState().log;
  }

  protected get executionSummary(): ExecutionSummary | null {
    return this.getActiveExecutionState().summary;
  }

  protected get executionSummaryClass(): string {
    switch (this.executionSummary?.status) {
      case 'success':
        return 'border-emerald-300 bg-emerald-50 text-emerald-900';
      case 'failed':
        return 'border-rose-300 bg-rose-50 text-rose-900';
      case 'running':
        return 'border-sky-300 bg-sky-50 text-sky-900';
      default:
        return 'border-slate-200 bg-slate-50 text-slate-700';
    }
  }

  protected get executionSummaryBadgeClass(): string {
    switch (this.executionSummary?.status) {
      case 'success':
        return 'bg-emerald-600 text-white';
      case 'failed':
        return 'bg-rose-600 text-white';
      case 'running':
        return 'bg-sky-600 text-white';
      default:
        return 'bg-slate-600 text-white';
    }
  }

  protected get executionSummaryStatusText(): string {
    switch (this.executionSummary?.status) {
      case 'success':
        return 'CONNECTED';
      case 'failed':
        return 'FAILED';
      case 'running':
        return 'RUNNING';
      default:
        return 'READY';
    }
  }

  protected hostStatus(host: SshHostEntry): HostStatusView | null {
    return this.hostStatusById.get(host.id) || null;
  }

  protected hostStatusLabel(status: HostStatusView): string {
    switch (status.status) {
      case 'online':
        return '접속됨';
      case 'offline':
        return '실패';
      case 'checking':
        return '확인중';
      default:
        return '';
    }
  }

  protected hostStatusClass(status: HostStatusView): string {
    switch (status.status) {
      case 'online':
        return 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200';
      case 'offline':
        return 'bg-rose-50 text-rose-700 ring-1 ring-rose-200';
      case 'checking':
        return 'bg-sky-50 text-sky-700 ring-1 ring-sky-200';
      default:
        return 'hidden';
    }
  }

  protected hostStatusDotClass(status: HostStatusView): string {
    switch (status.status) {
      case 'online':
        return 'bg-emerald-500';
      case 'offline':
        return 'bg-rose-500';
      case 'checking':
        return 'animate-pulse bg-sky-500';
      default:
        return 'bg-slate-300';
    }
  }

  protected hostStatusTitle(status: HostStatusView): string {
    const checked = status.checkedAt ? new Date(status.checkedAt).toLocaleString() : '확인 전';
    const duration = status.durationMs ? ` · ${status.durationMs}ms` : '';
    return `${status.alias || 'Host'}: ${status.message}${duration} · ${checked}`;
  }

  protected async refreshAll(checkHostStatuses = false): Promise<void> {
    this.startupError = '';
    this.render('refreshAll:reset-error');
    await this.withBusy(async () => {
      await Promise.all([this.loadConfig(), this.loadKeyStatus(), this.loadMacros()]);
      if (checkHostStatuses) {
        await this.refreshHostStatuses();
      }
    }, checkHostStatuses ? '새로고침 및 접속 상태 확인 완료' : '새로고침 완료');
    this.initializing = false;
    this.render('refreshAll:done');
  }

  protected selectHost(host: SshHostEntry): void {
    this.clearPasswordIfHostChanged(host);
    this.selectedHostId = host.id;
    this.editingHost = this.cloneHost(host);
    this.selectedRunMacroId = '';
    this.hostTagInput = '';
    this.resetRemoteKeyState();
    this.syncXtermToActiveHost();
    this.closeDropdowns();
    this.render('selectHost');
  }

  protected newHost(): void {
    this.hostPassword = '';
    this.selectedHostId = 'new';
    this.editingHost = {
      ...this.emptyHost(),
      id: this.newId('host'),
      hostPatterns: 'new-server',
      alias: 'new-server',
      user: 'root',
      port: '22',
      identityFile: '~/.ssh/id_rsa',
    };
    this.selectedRunMacroId = '';
    this.activePanel = 'host';
    this.workspaceMode = 'hosts';
    this.resetRemoteKeyState();
    this.syncXtermToActiveHost();
    this.closeDropdowns();
    this.render('newHost');
  }

  protected async saveHost(): Promise<void> {
    const draft = this.cloneHost(this.editingHost);
    draft.hostPatterns = draft.hostPatterns.trim();
    draft.alias = draft.hostPatterns.split(/\s+/)[0] || draft.alias.trim();
    draft.tags = this.normalizeTags(draft.tags);

    if (!draft.hostPatterns) {
      this.showToast('Host 패턴을 입력하세요.');
      return;
    }

    const existingIndex = this.hosts.findIndex((host) => host.id === draft.id);
    if (existingIndex >= 0) {
      this.hosts[existingIndex] = draft;
    } else {
      this.hosts = [...this.hosts, draft];
    }
    this.render('saveHost:local-draft');

    await this.persistHosts('Host 저장 완료', draft.hostPatterns);
    const persisted = this.hosts.find((host) => host.hostPatterns === draft.hostPatterns) || this.hosts[0] || draft;
    this.selectHost(persisted);
  }

  protected async deleteSelectedHost(): Promise<void> {
    const host = this.selectedHost;
    if (!host) {
      return;
    }

    if (!confirm(`${host.alias || host.hostPatterns} Host 항목을 삭제할까요?`)) {
      return;
    }

    this.hosts = this.hosts.filter((item) => item.id !== host.id);
    this.render('deleteSelectedHost:local-remove');
    await this.persistHosts('Host 삭제 완료');
    this.selectFirstHost();
  }

  protected onHostDragStart(host: SshHostEntry, event: DragEvent): void {
    this.draggedHostId = host.id;
    this.dragOverHostId = '';
    event.dataTransfer?.setData('text/plain', host.id);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
    }
    this.render('hostDrag:start');
  }

  protected onHostDragOver(host: SshHostEntry, event: DragEvent): void {
    if (!this.draggedHostId || this.draggedHostId === host.id) {
      return;
    }
    event.preventDefault();
    this.dragOverHostId = host.id;
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move';
    }
    this.render('hostDrag:over');
  }

  protected async onHostDrop(target: SshHostEntry, event: DragEvent): Promise<void> {
    event.preventDefault();
    const sourceId = this.draggedHostId || event.dataTransfer?.getData('text/plain') || '';
    this.draggedHostId = '';
    this.dragOverHostId = '';

    if (!sourceId || sourceId === target.id) {
      this.render();
      return;
    }

    const source = this.hosts.find((host) => host.id === sourceId);
    const nextHosts = this.hosts.filter((host) => host.id !== sourceId);
    const targetIndex = nextHosts.findIndex((host) => host.id === target.id);
    if (!source || targetIndex < 0) {
      this.render();
      return;
    }

    nextHosts.splice(targetIndex, 0, source);
    this.hosts = nextHosts;
    this.render('hostDrag:drop-local-order');
    await this.persistHosts('Host 위치 변경 완료', source.hostPatterns);
  }

  protected onHostDragEnd(): void {
    this.draggedHostId = '';
    this.dragOverHostId = '';
    this.render('hostDrag:end');
  }

  protected setHostTagFilter(tag: string): void {
    this.hostTagFilter = tag;
    this.hostTagDropdownOpen = false;
    this.hostTagSearch = '';
    this.render('hostTagFilter:set');
  }

  protected toggleHostTagDropdown(): void {
    this.hostTagDropdownOpen = !this.hostTagDropdownOpen;
    this.proxyJumpDropdownOpen = false;
    this.runMacroDropdownOpen = false;
    if (this.hostTagDropdownOpen) {
      this.hostTagSearch = '';
    }
    this.render('hostTagFilter:toggle');
  }

  protected addHostTag(): void {
    const nextTags = this.normalizeTags([...this.editingHost.tags, ...this.hostTagInput.split(/[,\n]/)]);
    this.editingHost.tags = nextTags;
    this.hostTagInput = '';
    this.render('hostTag:add');
  }

  protected removeHostTag(tag: string): void {
    this.editingHost.tags = this.editingHost.tags.filter((item) => item !== tag);
    this.render('hostTag:remove');
  }

  protected onHostTagInputKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Enter') {
      return;
    }

    event.preventDefault();
    this.addHostTag();
  }

  protected async generateKey(overwrite: boolean): Promise<void> {
    if (overwrite && !confirm('기존 id_rsa/id_rsa.pub를 백업한 뒤 새 키를 발급할까요?')) {
      return;
    }

    await this.withBusy(async () => {
      this.keyStatus = await this.api.generateKey({
        overwrite,
        bits: this.keyBits,
        comment: this.keyComment.trim() || 'remote-mgmt',
      });
      this.render('generateKey:status');
    }, overwrite ? '키 재발급 완료' : '키 발급 완료');
  }

  protected async deleteKey(): Promise<void> {
    if (!confirm('id_rsa와 id_rsa.pub 파일을 삭제할까요?')) {
      return;
    }

    await this.withBusy(async () => {
      this.keyStatus = await this.api.deleteKey();
      this.render('deleteKey:status');
    }, '키 삭제 완료');
  }

  protected async testEditingHost(): Promise<void> {
    const host = this.cloneHost(this.editingHost);
    const alias = this.runnableAlias(host);
    if (!alias) {
      this.showToast('테스트할 Host alias가 필요합니다.');
      return;
    }

    const runId = this.newId('run');
    await this.withBusy(async () => {
      this.runningLabel = `접속 테스트 실행 중: ${alias}`;
      this.setExecutionSummary('접속 테스트', 'running', alias, '원격 서버에 연결을 시도하고 있습니다.');
      this.appendPendingLog(`Connection test: ${alias}`, alias, runId);
      this.render('testConnection:pending');
      let resultHandled = false;
      try {
        const result = await this.api.testConnection({
          runId,
          hostAlias: alias,
          host,
          password: this.hostPassword,
        });
        this.setExecutionSummary(
          '접속 테스트',
          result.ok ? 'success' : 'failed',
          alias,
          result.ok ? '정상적으로 접속되었습니다.' : '접속에 실패했습니다. 아래 로그를 확인하세요.',
        );
        resultHandled = true;
        this.activePanel = 'execute';
        this.render('testConnection:result');
        if (!result.ok) {
          throw new Error('접속 테스트가 실패했습니다. 로그를 확인하세요.');
        }
      } catch (error) {
        if (!resultHandled) {
          this.markExecutionError('접속 테스트', alias, error);
        }
        throw error;
      }
    }, '접속 테스트 성공');
  }

  protected async runMacroFromEditor(): Promise<void> {
    if (!this.selectedRunMacroId) {
      this.showToast('실행할 전역 매크로를 선택하세요.');
      return;
    }

    const host = this.cloneHost(this.editingHost);
    const alias = this.runnableAlias(host);
    if (!alias) {
      this.showToast('매크로를 실행할 Host alias가 필요합니다.');
      return;
    }

    const runId = this.newId('run');
    await this.withBusy(async () => {
      this.runningLabel = `매크로 실행 중: ${alias}`;
      this.setExecutionSummary('매크로 실행', 'running', alias, '원격 서버에서 매크로를 실행하고 있습니다.');
      this.appendPendingLog(`Macro: ${this.selectedRunMacroId} @ ${alias}`, alias, runId);
      this.render('runMacro:pending');
      let resultHandled = false;
      try {
        const result = await this.api.runMacro({
          runId,
          hostAlias: alias,
          host,
          macroId: this.selectedRunMacroId,
          password: this.hostPassword,
        });
        this.setExecutionSummary(
          '매크로 실행',
          result.ok ? 'success' : 'failed',
          alias,
          result.ok ? '매크로 실행이 완료되었습니다.' : '매크로 실행에 실패했습니다. 아래 로그를 확인하세요.',
        );
        resultHandled = true;
        this.activePanel = 'execute';
        this.render('runMacro:result');
        if (!result.ok) {
          throw new Error('매크로 실행이 실패했습니다. 로그를 확인하세요.');
        }
      } catch (error) {
        if (!resultHandled) {
          this.markExecutionError('매크로 실행', alias, error);
        }
        throw error;
      }
    }, '매크로 실행 완료');
  }

  protected async connectTerminal(): Promise<void> {
    const host = this.cloneHost(this.editingHost);
    const alias = this.runnableAlias(host);
    if (!alias) {
      this.showToast('터미널로 접속할 Host alias가 필요합니다.');
      return;
    }

    const state = this.getTerminalState(alias);
    if (state.sessionId) {
      await this.disconnectTerminal(alias);
    }

    await this.withBusy(async () => {
      this.runningLabel = `터미널 연결 중: ${alias}`;
      this.activePanel = 'terminal';
      state.status = 'connecting';
      state.sessionId = '';
      state.hostAlias = alias;
      state.output = `Connecting to ${alias}...\r\n`;
      this.ensureXterm();
      this.syncXtermToActiveHost();
      this.render('terminal:connecting');
      const size = this.fitXterm();
      const result = await this.api.startTerminal({
        hostAlias: alias,
        host,
        password: this.hostPassword,
        cols: size.cols,
        rows: size.rows,
      });
      state.sessionId = result.sessionId;
      state.hostAlias = result.hostAlias;
      state.status = 'connected';
      this.terminalStates.set(alias, state);
      this.fitXterm();
      this.xterm?.focus();
      this.render('terminal:connected');
    }, '터미널 연결 완료');
  }

  protected async disconnectTerminal(alias = this.activeTerminalAlias()): Promise<void> {
    const state = this.getTerminalState(alias);
    if (!state.sessionId) {
      state.status = 'disconnected';
      this.terminalStates.set(alias, state);
      this.render('terminal:disconnect-empty');
      return;
    }

    const sessionId = state.sessionId;
    await this.api.stopTerminal({ sessionId }).catch(() => undefined);
    if (state.sessionId === sessionId) {
      state.sessionId = '';
      state.status = 'disconnected';
      this.appendTerminalStateOutput(state, '\r\n[disconnected]\r\n');
      this.terminalStates.set(alias, state);
      this.render('terminal:disconnected');
    }
  }

  protected async sendTerminalControlC(): Promise<void> {
    const state = this.getActiveTerminalState();
    if (state.status !== 'connected' || !state.sessionId) {
      return;
    }
    await this.api.writeTerminal({ sessionId: state.sessionId, data: '\u0003' }).catch((error) => {
      this.showToast(this.describeError(error));
    });
  }

  protected async inspectRemotePublicKeys(): Promise<void> {
    const host = this.cloneHost(this.editingHost);
    const alias = this.runnableAlias(host);
    if (!alias) {
      this.showToast('확인할 Host alias가 필요합니다.');
      return;
    }

    await this.withBusy(async () => {
      this.runningLabel = `원격 public key 확인 중: ${alias}`;
      this.remoteKeyLog = [`# Remote public keys: ${alias}`, 'status: running', `started: ${new Date().toLocaleString()}`, ''].join('\n');
      this.render('inspectRemotePublicKeys:pending');
      const result = await this.api.inspectAuthorizedKeys({
        hostAlias: alias,
        host,
        password: this.hostPassword,
      });
      this.applyRemoteKeyStatus(result);
      this.writeRemoteKeyLog(`Remote public keys: ${alias}`, result);
      this.activePanel = 'pubkey';
      this.render('inspectRemotePublicKeys:result');
      if (!result.ok) {
        throw new Error('원격 public key 상태 확인에 실패했습니다. 로그를 확인하세요.');
      }
    }, '원격 public key 상태 확인 완료');
  }

  protected async ensureRemotePublicKey(): Promise<void> {
    const host = this.cloneHost(this.editingHost);
    const alias = this.runnableAlias(host);
    if (!alias) {
      this.showToast('public key를 등록할 Host alias가 필요합니다.');
      return;
    }

    await this.withBusy(async () => {
      this.runningLabel = `원격 public key 확인 중: ${alias}`;
      this.remoteKeyLog = [`# Public key sync: ${alias}`, 'status: checking', `started: ${new Date().toLocaleString()}`, ''].join('\n');
      this.render('ensureRemotePublicKey:checking');

      const current = await this.api.inspectAuthorizedKeys({
        hostAlias: alias,
        host,
        password: this.hostPassword,
      });
      this.applyRemoteKeyStatus(current);
      if (!current.localPublicKey) {
        this.writeRemoteKeyLog(`Public key sync: ${alias}`, current);
        throw new Error('등록할 로컬 id_rsa.pub가 없습니다. 전역 설정에서 키를 먼저 발급하세요.');
      }
      if (current.registered) {
        this.writeRemoteKeyLog(`Public key sync: ${alias}`, current);
        this.activePanel = 'pubkey';
        this.render('ensureRemotePublicKey:already-registered');
        return;
      }

      this.runningLabel = `원격 public key 등록 중: ${alias}`;
      this.render('ensureRemotePublicKey:patching');
      const patchResult = await this.api.patchAuthorizedKey({
        hostAlias: alias,
        host,
        password: this.hostPassword,
      });
      if (!patchResult.ok) {
        this.writeRemoteKeyLog(`Public key register: ${alias}`, patchResult);
        throw new Error('원격 public key 등록에 실패했습니다. 로그를 확인하세요.');
      }

      const updated = await this.api.inspectAuthorizedKeys({
        hostAlias: alias,
        host,
        password: this.hostPassword,
      });
      this.applyRemoteKeyStatus(updated);
      this.writeRemoteKeyLog(`Public key sync: ${alias}`, {
        ...updated,
        steps: [...current.steps, ...patchResult.steps, ...updated.steps],
      });
      this.activePanel = 'pubkey';
      this.render('ensureRemotePublicKey:result');
      if (!updated.registered) {
        throw new Error('등록 후에도 원격 public key를 확인하지 못했습니다.');
      }
    }, '원격 public key 동기화 완료');
  }

  protected async deleteRemotePublicKey(key: RemoteAuthorizedKeyEntry): Promise<void> {
    const host = this.cloneHost(this.editingHost);
    const alias = this.runnableAlias(host);
    if (!alias) {
      this.showToast('삭제할 Host alias가 필요합니다.');
      return;
    }

    if (!confirm(`${key.comment || key.fingerprint || key.keyType} public key를 원격 서버에서 삭제할까요?`)) {
      return;
    }

    await this.withBusy(async () => {
      this.runningLabel = `원격 public key 삭제 중: ${alias}`;
      this.remoteKeyLog = [`# Delete remote public key: ${alias}`, 'status: running', `started: ${new Date().toLocaleString()}`, ''].join('\n');
      this.render('deleteRemotePublicKey:pending');
      const result = await this.api.deleteAuthorizedKey({
        hostAlias: alias,
        host,
        password: this.hostPassword,
        keyLine: key.rawLine,
      });
      this.writeRemoteKeyLog(`Delete remote public key: ${alias}`, result);
      if (!result.ok) {
        throw new Error('원격 public key 삭제에 실패했습니다. 로그를 확인하세요.');
      }

      const updated = await this.api.inspectAuthorizedKeys({
        hostAlias: alias,
        host,
        password: this.hostPassword,
      });
      this.applyRemoteKeyStatus(updated);
      this.writeRemoteKeyLog(`Remote public keys: ${alias}`, {
        ...updated,
        steps: [...result.steps, ...updated.steps],
      });
      this.render('deleteRemotePublicKey:result');
    }, '원격 public key 삭제 완료');
  }

  protected newMacro(): void {
    this.selectedMacroId = 'new';
    this.macroDraft = this.emptyMacro();
    this.workspaceMode = 'settings';
    this.activeSettingsPanel = 'macros';
    this.render('newMacro');
  }

  protected selectMacro(macro: MacroDefinition): void {
    this.selectedMacroId = macro.id;
    this.macroDraft = this.cloneMacro(macro);
    this.render('selectMacro');
  }

  protected addUpload(): void {
    this.macroDraft.uploads = [...this.macroDraft.uploads, { localPath: '', remotePath: '' }];
    this.render('addUpload');
  }

  protected removeUpload(index: number): void {
    this.macroDraft.uploads = this.macroDraft.uploads.filter((_, itemIndex) => itemIndex !== index);
    this.render('removeUpload');
  }

  protected async chooseUploadPath(upload: MacroUpload): Promise<void> {
    const paths = await this.api.selectUploadPaths();
    if (paths.length > 0) {
      upload.localPath = paths[0];
      this.render('chooseUploadPath');
    }
  }

  protected chooseExecutionHost(hostId: string): void {
    const host = this.hosts.find((item) => item.id === hostId);
    if (!host) {
      return;
    }
    this.clearPasswordIfHostChanged(host);
    this.selectedHostId = host.id;
    this.editingHost = this.cloneHost(host);
    this.resetRemoteKeyState();
    this.syncXtermToActiveHost();
    this.closeDropdowns();
    this.render('chooseExecutionHost');
  }

  protected toggleProxyJumpDropdown(): void {
    this.proxyJumpDropdownOpen = !this.proxyJumpDropdownOpen;
    this.runMacroDropdownOpen = false;
    if (this.proxyJumpDropdownOpen) {
      this.proxyJumpSearch = '';
    }
    this.render('proxyJumpDropdown:toggle');
  }

  protected setProxyJump(proxyJump: string): void {
    this.editingHost.proxyJump = proxyJump;
    this.proxyJumpDropdownOpen = false;
    this.proxyJumpSearch = '';
    this.render('proxyJumpDropdown:select');
  }

  protected toggleRunMacroDropdown(): void {
    if (this.busy || this.macros.length === 0) {
      return;
    }

    this.runMacroDropdownOpen = !this.runMacroDropdownOpen;
    this.proxyJumpDropdownOpen = false;
    if (this.runMacroDropdownOpen) {
      this.runMacroSearch = '';
    }
    this.render('runMacroDropdown:toggle');
  }

  protected setRunMacro(macroId: string): void {
    this.selectedRunMacroId = macroId;
    this.runMacroDropdownOpen = false;
    this.runMacroSearch = '';
    this.render('runMacroDropdown:select');
  }

  protected async saveMacro(): Promise<void> {
    const draft = this.cloneMacro(this.macroDraft);
    if (!draft.id) {
      draft.id = this.newId('macro');
    }

    if (!draft.name.trim()) {
      this.showToast('매크로 이름을 입력하세요.');
      return;
    }

    await this.withBusy(async () => {
      this.macros = await this.api.saveMacro(draft);
      this.selectedMacroId = draft.id;
      this.macroDraft = this.cloneMacro(this.macros.find((macro) => macro.id === draft.id) || draft);
      this.render('saveMacro:state');
    }, '매크로 저장 완료');
  }

  protected async deleteMacro(): Promise<void> {
    if (!this.selectedMacroId || this.selectedMacroId === 'new') {
      return;
    }

    if (!confirm(`${this.macroDraft.name} 매크로를 삭제할까요?`)) {
      return;
    }

    await this.withBusy(async () => {
      this.macros = await this.api.deleteMacro(this.selectedMacroId);
      this.selectFirstMacro();
      this.render('deleteMacro:state');
    }, '매크로 삭제 완료');
  }

  protected async exportMacro(): Promise<void> {
    const draft = this.cloneMacro(this.macroDraft);
    if (!draft.name.trim()) {
      this.showToast('다운로드할 매크로 이름을 입력하세요.');
      return;
    }

    await this.withBusy(async () => {
      this.runningLabel = `매크로 다운로드 중: ${draft.name}`;
      const result = await this.api.exportMacro(draft);
      this.writeTransferLog('매크로 다운로드', result);
      if (result.ok && !result.canceled) {
        this.showToast(result.message);
      }
      this.render('macro:export');
    });
  }

  protected async importMacro(): Promise<void> {
    await this.withBusy(async () => {
      this.runningLabel = '매크로 업로드 중';
      const result = await this.api.importMacro();
      this.writeTransferLog('매크로 업로드', result);
      if (result.ok && result.macros) {
        this.macros = result.macros.map((macro) => this.cloneMacro(macro));
        const imported = result.macro ? this.macros.find((macro) => macro.id === result.macro?.id) : null;
        if (imported) {
          this.selectMacro(imported);
        } else {
          this.selectFirstMacro();
        }
        this.showToast(result.message);
      }
      this.render('macro:import');
    });
  }

  protected async createBackup(): Promise<void> {
    await this.withBusy(async () => {
      this.runningLabel = '백업 파일 생성 중';
      const result = await this.api.createBackup();
      this.writeTransferLog('전체 백업', result);
      if (result.ok && !result.canceled) {
        this.showToast(result.message);
      }
      this.render('backup:create');
    });
  }

  protected async restoreBackup(): Promise<void> {
    if (!confirm('백업 파일 내용으로 현재 SSH config와 매크로를 덮어쓸까요?')) {
      return;
    }

    await this.withBusy(async () => {
      this.runningLabel = '백업 파일 복원 중';
      const result = await this.api.restoreBackup();
      this.writeTransferLog('전체 복원', result);
      if (result.ok && !result.canceled) {
        await Promise.all([this.loadConfig(), this.loadMacros(), this.loadKeyStatus()]);
        this.workspaceMode = 'settings';
        this.activeSettingsPanel = 'backup';
        this.showToast(result.message);
      }
      this.render('backup:restore');
    });
  }

  protected isRunnableHost(host: SshHostEntry): boolean {
    const alias = this.runnableAlias(host);
    return Boolean(alias && !/[*?\s]/.test(alias));
  }

  protected runnableAlias(host: SshHostEntry): string {
    return (host.alias || host.hostPatterns.split(/\s+/)[0] || '').trim();
  }

  protected hostSubtitle(host: SshHostEntry): string {
    const user = host.user ? `${host.user}@` : '';
    const hostName = host.hostName || 'HostName 없음';
    const port = host.port ? `:${host.port}` : '';
    return `${user}${hostName}${port}`;
  }

  protected setPanel(panel: Panel): void {
    this.workspaceMode = 'hosts';
    this.activePanel = panel;
    this.closeDropdowns();
    this.render('setPanel');
    if (panel === 'terminal') {
      this.scheduleXtermFit();
    }
  }

  protected async openSettings(panel: SettingsPanel = this.activeSettingsPanel): Promise<void> {
    this.workspaceMode = 'settings';
    this.activeSettingsPanel = panel;
    this.closeDropdowns();
    this.render('openSettings');
    if (panel === 'config') {
      await this.loadRawSshConfig();
    }
  }

  protected closeSettings(): void {
    this.workspaceMode = 'hosts';
    this.closeDropdowns();
    this.render('closeSettings');
  }

  protected async setSettingsPanel(panel: SettingsPanel): Promise<void> {
    this.activeSettingsPanel = panel;
    this.render('setSettingsPanel');
    if (panel === 'config') {
      await this.loadRawSshConfig();
    }
  }

  protected async loadRawSshConfig(): Promise<void> {
    await this.withBusy(async () => {
      this.applyRawSshConfig(await this.api.readRawConfig());
    });
  }

  protected async saveRawSshConfig(): Promise<void> {
    await this.withBusy(async () => {
      const result = await this.api.saveRawConfig({ content: this.rawSshConfigText });
      this.applyRawSshConfig(result);
      await this.loadConfig();
      this.render('saveRawSshConfig:state');
    }, 'SSH config 저장 완료');
  }

  private async loadConfig(): Promise<void> {
    this.configState = await this.api.readConfig();
    this.hosts = this.configState.hosts.map((host) => this.cloneHost(host));

    if (this.hosts.length === 0) {
      this.newHost();
      return;
    }

    const selected = this.hosts.find((host) => host.id === this.selectedHostId) || this.hosts[0];
    this.selectHost(selected);
    this.render('loadConfig');
  }

  private async loadKeyStatus(): Promise<void> {
    this.keyStatus = await this.api.getKeyStatus();
    this.render('loadKeyStatus');
  }

  private async loadMacros(): Promise<void> {
    this.macros = await this.api.listMacros();
    if (!this.macros.some((macro) => macro.id === this.selectedRunMacroId)) {
      this.selectedRunMacroId = '';
    }
    this.selectFirstMacro();
    this.render('loadMacros');
  }

  private async refreshHostStatuses(): Promise<void> {
    const checkedAt = new Date().toISOString();
    this.hostStatusChecking = true;
    this.hostStatusCheckedAt = '';
    this.runningLabel = '전체 Host 접속 상태 확인 중';

    this.hostStatusById.clear();
    this.hosts.forEach((host) => {
      const alias = this.runnableAlias(host);
      if (this.isRunnableHost(host)) {
        this.hostStatusById.set(host.id, {
          id: host.id,
          alias,
          ok: false,
          status: 'checking',
          durationMs: 0,
          message: '접속 확인 중입니다.',
          checkedAt,
        });
      } else {
        this.hostStatusById.set(host.id, {
          id: host.id,
          alias,
          ok: false,
          status: 'skipped',
          durationMs: 0,
          message: '실행 가능한 단일 Host alias가 아닙니다.',
          checkedAt,
        });
      }
    });
    this.render('hostStatus:checking');

    try {
      const statuses = await this.api.testHostStatuses({ hosts: this.hosts });
      statuses.forEach((status) => this.hostStatusById.set(status.id, status));
      this.hostStatusCheckedAt = new Date().toLocaleString();
      this.render('hostStatus:done');
    } finally {
      this.hostStatusChecking = false;
      this.render('hostStatus:end');
    }
  }

  private async persistHosts(message: string, preferredHostPatterns = ''): Promise<void> {
    const selectedHostPatterns = preferredHostPatterns || this.selectedHost?.hostPatterns || '';
    await this.withBusy(async () => {
      this.configState = await this.api.saveConfig({
        rawPreamble: this.configState?.rawPreamble || '',
        rawTail: this.configState?.rawTail || '',
        hosts: this.hosts,
      });
      this.hosts = this.configState.hosts.map((host) => this.cloneHost(host));
      const selected = this.hosts.find((host) => host.hostPatterns === selectedHostPatterns);
      if (selected) {
        this.selectedHostId = selected.id;
        this.editingHost = this.cloneHost(selected);
      }
      this.render('persistHosts:state');
    }, message);
  }

  private selectFirstHost(): void {
    if (this.hosts.length === 0) {
      this.newHost();
      return;
    }
    this.selectHost(this.hosts[0]);
  }

  private selectFirstMacro(): void {
    const selected = this.macros.find((macro) => macro.id === this.selectedMacroId) || this.macros[0];
    if (selected) {
      this.selectedMacroId = selected.id;
      this.macroDraft = this.cloneMacro(selected);
      this.render('selectFirstMacro:selected');
      return;
    }

    this.selectedMacroId = 'new';
    this.macroDraft = this.emptyMacro();
    this.render('selectFirstMacro:empty');
  }

  private closeDropdowns(): void {
    this.hostTagDropdownOpen = false;
    this.proxyJumpDropdownOpen = false;
    this.runMacroDropdownOpen = false;
    this.hostTagSearch = '';
    this.proxyJumpSearch = '';
    this.runMacroSearch = '';
  }

  private clearPasswordIfHostChanged(nextHost: SshHostEntry): void {
    const currentHost = this.selectedHost || this.editingHost;
    const currentAlias = this.runnableAlias(currentHost);
    const nextAlias = this.runnableAlias(nextHost);
    if (currentAlias && nextAlias && currentAlias !== nextAlias) {
      this.hostPassword = '';
    }
  }

  private resetRemoteKeyState(): void {
    this.remoteAuthorizedKeys = [];
    this.remoteKeyStatus = null;
    this.remoteKeyLog = '등록 상태 확인 전입니다.';
  }

  private applyRemoteKeyStatus(result: RemoteAuthorizedKeysResult): void {
    this.remoteKeyStatus = result;
    this.remoteAuthorizedKeys = result.remoteKeys;
    this.render('remoteKeyStatus:apply');
  }

  private applyRawSshConfig(result: RawSshConfig): void {
    this.rawSshConfigPath = result.configPath;
    this.rawSshConfigText = result.content;
    this.rawSshConfigBackupPath = result.backupPath || '';
    this.render('rawSshConfig:apply');
  }

  private setExecutionSummary(title: string, status: ExecutionSummary['status'], host: string, detail: string): void {
    this.getExecutionState(host).summary = { title, status, host, detail };
    this.render('executionSummary:set');
  }

  private markExecutionError(title: string, alias: string, error: unknown): void {
    const message = this.describeError(error);
    const state = this.getExecutionState(alias);
    this.setExecutionSummary(title, 'failed', alias, message);
    state.log = [`# ${title}: ${alias}`, 'status: failed', `host: ${alias}`, '', `error:\n${message}`, ''].join('\n');
    state.streamKind = '';
    this.scheduleExecutionLogScroll(alias);
    this.render('executionSummary:error');
  }

  private appendRunResult(title: string, result: RemoteRunResult): void {
    const lines = [
      `# ${title}`,
      `status: ${result.ok ? 'ok' : 'failed'}`,
      `host: ${result.hostAlias}`,
      '',
      ...result.steps.flatMap((step, index) => [
        `## ${index + 1}. ${step.label}`,
        `$ ${step.command}`,
        `exit: ${step.code}, duration: ${step.durationMs}ms`,
        step.stdout ? `stdout:\n${step.stdout.trimEnd()}` : 'stdout: <empty>',
        step.stderr ? `stderr:\n${step.stderr.trimEnd()}` : 'stderr: <empty>',
        '',
      ]),
    ];

    const next = lines.join('\n');
    const state = this.getExecutionState(result.hostAlias);
    state.log = next;
    state.streamKind = '';
    this.scheduleExecutionLogScroll(result.hostAlias);
    this.render('appendRunResult');
  }

  private appendPendingLog(title: string, alias = this.activeExecutionAlias(), runId = ''): void {
    const state = this.getExecutionState(alias);
    const next = [`# ${title}`, 'status: running', `host: ${alias}`, `started: ${new Date().toLocaleString()}`, ''].join('\n');
    state.log = next;
    state.activeRunId = runId;
    state.streamKind = '';
    this.scheduleExecutionLogScroll(alias);
    this.render('appendPendingLog');
  }

  private getActiveExecutionState(): ExecutionState {
    return this.getExecutionState(this.activeExecutionAlias());
  }

  private activeExecutionAlias(): string {
    return this.runnableAlias(this.editingHost || this.selectedHost || this.emptyHost());
  }

  private getExecutionState(alias: string): ExecutionState {
    const key = alias || '__none__';
    const existing = this.executionStates.get(key);
    if (existing) {
      return existing;
    }

    const state: ExecutionState = {
      hostAlias: alias,
      log: alias ? `아직 ${alias}에서 실행된 작업이 없습니다.` : '아직 실행된 작업이 없습니다.',
      summary: null,
      activeRunId: '',
      streamKind: '',
    };
    this.executionStates.set(key, state);
    return state;
  }

  private handleRunEvent(event: RemoteRunEvent): void {
    if (!event.hostAlias || !event.runId) {
      return;
    }

    const state = this.getExecutionState(event.hostAlias);
    if (event.type === 'start') {
      state.activeRunId = event.runId;
      state.streamKind = '';
      state.summary = {
        title: this.runEventTitle(event),
        status: 'running',
        host: event.hostAlias,
        detail: event.message || '작업을 실행하고 있습니다.',
      };
      state.log = [
        `# ${event.title || this.runEventTitle(event)}`,
        'status: running',
        `host: ${event.hostAlias}`,
        `started: ${new Date(event.at || Date.now()).toLocaleString()}`,
        '',
      ].join('\n');
      this.scheduleExecutionLogScroll(event.hostAlias);
      this.render('runEvent:start');
      return;
    }

    if (state.activeRunId && state.activeRunId !== event.runId) {
      return;
    }

    switch (event.type) {
      case 'step-start':
        this.appendExecutionLine(state, [
          '',
          `## ${event.label || 'Step'}`,
          event.command ? `$ ${event.command}` : '',
        ].filter(Boolean).join('\n'));
        state.streamKind = '';
        break;
      case 'stdout':
      case 'stderr':
        this.appendExecutionStream(state, event.type, event.data || '');
        break;
      case 'step-end':
        if (event.step) {
          this.appendExecutionLine(state, `exit: ${event.step.code}, duration: ${event.step.durationMs}ms`);
        }
        state.streamKind = '';
        break;
      case 'done': {
        const ok = event.result?.ok ?? false;
        state.summary = {
          title: this.runEventTitle(event),
          status: ok ? 'success' : 'failed',
          host: event.hostAlias,
          detail: event.message || (ok ? '작업이 완료되었습니다.' : '작업에 실패했습니다. 아래 로그를 확인하세요.'),
        };
        this.appendExecutionLine(state, ['', `status: ${ok ? 'ok' : 'failed'}`, `finished: ${new Date(event.at || Date.now()).toLocaleString()}`].join('\n'));
        state.streamKind = '';
        break;
      }
      case 'error':
        state.summary = {
          title: this.runEventTitle(event),
          status: 'failed',
          host: event.hostAlias,
          detail: event.message || '작업에 실패했습니다.',
        };
        this.appendExecutionLine(state, ['', 'status: failed', `error:\n${event.message || 'Unknown error'}`].join('\n'));
        state.streamKind = '';
        break;
    }

    this.scheduleExecutionLogScroll(event.hostAlias);
    this.render(`runEvent:${event.type}`);
  }

  private runEventTitle(event: RemoteRunEvent): string {
    if (event.kind === 'macro') {
      return '매크로 실행';
    }
    return '접속 테스트';
  }

  private appendExecutionStream(state: ExecutionState, kind: 'stdout' | 'stderr', data: string): void {
    if (!data) {
      return;
    }
    if (state.streamKind !== kind) {
      if (!state.log.endsWith('\n')) {
        state.log += '\n';
      }
      state.log += `${kind}:\n`;
      state.streamKind = kind;
    }
    state.log += data;
    this.trimExecutionLog(state);
  }

  private appendExecutionLine(state: ExecutionState, line: string): void {
    if (!line) {
      return;
    }
    if (!state.log.endsWith('\n')) {
      state.log += '\n';
    }
    state.log += `${line}\n`;
    this.trimExecutionLog(state);
  }

  private trimExecutionLog(state: ExecutionState): void {
    if (state.log.length > 240000) {
      state.log = state.log.slice(-200000);
    }
  }

  private scheduleExecutionLogScroll(alias = this.activeExecutionAlias()): void {
    if (alias !== this.activeExecutionAlias() || this.executionLogScrollQueued) {
      return;
    }

    this.executionLogScrollQueued = true;
    window.setTimeout(() => {
      this.executionLogScrollQueued = false;
      const element = this.executionLogPane?.nativeElement;
      if (element) {
        element.scrollTop = element.scrollHeight;
      }
    }, 0);
  }

  private writeRemoteKeyLog(title: string, result: RemoteRunResult): void {
    const statusLines =
      'registered' in result
        ? [
            `registered: ${(result as RemoteAuthorizedKeysResult).registered ? 'yes' : 'no'}`,
            `remote keys: ${(result as RemoteAuthorizedKeysResult).remoteKeys.length}`,
          ]
        : [];
    const lines = [
      `# ${title}`,
      `status: ${result.ok ? 'ok' : 'failed'}`,
      `host: ${result.hostAlias}`,
      ...statusLines,
      '',
      ...result.steps.flatMap((step, index) => [
        `## ${index + 1}. ${step.label}`,
        `$ ${step.command}`,
        `exit: ${step.code}, duration: ${step.durationMs}ms`,
        step.stdout ? `stdout:\n${step.stdout.trimEnd()}` : 'stdout: <empty>',
        step.stderr ? `stderr:\n${step.stderr.trimEnd()}` : 'stderr: <empty>',
        '',
      ]),
    ];

    this.remoteKeyLog = lines.join('\n');
    this.render('writeRemoteKeyLog');
  }

  private writeTransferLog(title: string, result: FileTransferResult): void {
    const lines = [
      `# ${title}`,
      `status: ${result.ok ? 'ok' : result.canceled ? 'canceled' : 'failed'}`,
      `extension: .${result.extension}`,
      result.path ? `path: ${result.path}` : '',
      result.macro ? `macro: ${result.macro.name}` : '',
      result.included?.length ? `included:\n${result.included.map((item) => `- ${item}`).join('\n')}` : '',
      result.restored?.length ? `restored:\n${result.restored.map((item) => `- ${item}`).join('\n')}` : '',
      '',
      result.message,
    ].filter((line) => line !== '');

    this.backupLog = lines.join('\n');
    this.render('transferLog:write');
  }

  private handleTerminalData(event: TerminalEvent): void {
    const state = this.findTerminalStateBySessionId(event.sessionId);
    if (!state) {
      return;
    }
    this.appendTerminalStateOutput(state, event.data || '');
  }

  private handleTerminalStatus(event: TerminalEvent): void {
    const state = this.findTerminalStateBySessionId(event.sessionId);
    if (!state) {
      return;
    }

    if (event.status === 'connected') {
      state.status = 'connected';
    } else if (event.status === 'error') {
      state.status = 'error';
      this.appendTerminalStateOutput(state, `\r\n[error] ${event.message || 'terminal error'}\r\n`);
    } else if (event.status === 'disconnected') {
      state.status = 'disconnected';
      state.sessionId = '';
      this.appendTerminalStateOutput(state, `\r\n[disconnected] ${event.message || ''}\r\n`);
    }
    this.render('terminal:status');
  }

  private activeTerminalAlias(): string {
    return this.runnableAlias(this.editingHost || this.selectedHost || this.emptyHost());
  }

  private getActiveTerminalState(): TerminalState {
    return this.getTerminalState(this.activeTerminalAlias());
  }

  private getTerminalState(alias: string): TerminalState {
    const key = alias || '__none__';
    const existing = this.terminalStates.get(key);
    if (existing) {
      return existing;
    }

    const state: TerminalState = {
      sessionId: '',
      status: 'disconnected',
      hostAlias: alias,
      output: '터미널 연결 전입니다.\r\n',
    };
    this.terminalStates.set(key, state);
    return state;
  }

  private findTerminalStateBySessionId(sessionId = ''): TerminalState | null {
    if (!sessionId) {
      return null;
    }
    for (const state of this.terminalStates.values()) {
      if (state.sessionId === sessionId) {
        return state;
      }
    }
    return null;
  }

  private appendTerminalStateOutput(state: TerminalState, data: string): void {
    state.output = `${state.output}${data}`;
    if (state.output.length > 180000) {
      state.output = state.output.slice(-140000);
    }
    if (state.hostAlias === this.activeTerminalAlias()) {
      this.xterm?.write(data);
    }
  }

  private syncXtermToActiveHost(): void {
    this.ensureXterm();
    if (!this.xterm) {
      return;
    }
    const state = this.getActiveTerminalState();
    this.xterm.reset();
    this.xterm.write(state.output || '터미널 연결 전입니다.\r\n');
    this.scheduleXtermFit();
  }

  private ensureXterm(): void {
    if (!this.xtermHost?.nativeElement) {
      return;
    }

    if (this.xterm) {
      return;
    }

    this.fitAddon = new FitAddon();
    this.xterm = new XTerm({
      cursorBlink: true,
      convertEol: false,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
      fontSize: 12,
      lineHeight: 1.2,
      scrollback: 5000,
      theme: {
        background: '#020617',
        foreground: '#e2e8f0',
        cursor: '#34d399',
        selectionBackground: '#334155',
        black: '#0f172a',
        red: '#fb7185',
        green: '#34d399',
        yellow: '#fbbf24',
        blue: '#60a5fa',
        magenta: '#c084fc',
        cyan: '#22d3ee',
        white: '#e2e8f0',
        brightBlack: '#475569',
        brightRed: '#fda4af',
        brightGreen: '#86efac',
        brightYellow: '#fde68a',
        brightBlue: '#93c5fd',
        brightMagenta: '#d8b4fe',
        brightCyan: '#67e8f9',
        brightWhite: '#f8fafc',
      },
    });
    this.xterm.loadAddon(this.fitAddon);
    this.xterm.open(this.xtermHost.nativeElement);
    this.xterm.write(this.getActiveTerminalState().output);
    this.xtermInputDisposable = this.xterm.onData((data) => {
      const state = this.getActiveTerminalState();
      if (state.status !== 'connected' || !state.sessionId) {
        return;
      }
      void this.api.writeTerminal({ sessionId: state.sessionId, data }).catch((error) => {
        this.showToast(this.describeError(error));
      });
    });
    this.terminalResizeObserver = new ResizeObserver(() => this.scheduleXtermFit());
    this.terminalResizeObserver.observe(this.xtermHost.nativeElement);
    this.scheduleXtermFit();
  }

  private scheduleXtermFit(): void {
    window.setTimeout(() => {
      this.ensureXterm();
      this.fitXterm();
      this.xterm?.focus();
    }, 0);
  }

  private fitXterm(): { cols: number; rows: number } {
    try {
      this.fitAddon?.fit();
    } catch {
      // Hidden panels can briefly have no measurable size; the next layout pass will retry.
    }

    const cols = this.xterm?.cols || 120;
    const rows = this.xterm?.rows || 32;
    const state = this.getActiveTerminalState();
    if (state.sessionId && state.status === 'connected') {
      void this.api.resizeTerminal({ sessionId: state.sessionId, cols, rows }).catch(() => undefined);
    }
    return { cols, rows };
  }

  private scheduleMacroEditorSync(): void {
    if (this.workspaceMode !== 'settings' || this.activeSettingsPanel !== 'macros') {
      this.disposeMacroEditor();
      return;
    }

    if (this.macroEditorSyncQueued) {
      return;
    }

    this.macroEditorSyncQueued = true;
    window.setTimeout(() => {
      this.macroEditorSyncQueued = false;
      void this.ensureMacroEditor();
    }, 0);
  }

  private async ensureMacroEditor(): Promise<void> {
    if (this.workspaceMode !== 'settings' || this.activeSettingsPanel !== 'macros') {
      this.disposeMacroEditor();
      return;
    }

    const host = this.macroScriptEditorHost?.nativeElement;
    if (!host) {
      return;
    }

    const monaco = await this.loadMonaco();
    if (this.workspaceMode !== 'settings' || this.activeSettingsPanel !== 'macros' || this.macroScriptEditorHost?.nativeElement !== host) {
      return;
    }

    if (!this.macroEditorModel || this.macroEditorModel.isDisposed()) {
      this.macroEditorModel = monaco.editor.createModel(this.macroDraft.script || '', 'shell');
    }

    if (!this.macroEditor) {
      const editor = monaco.editor.create(host, {
        model: this.macroEditorModel,
        theme: 'vs-dark',
        automaticLayout: false,
        cursorBlinking: 'smooth',
        fixedOverflowWidgets: true,
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
        fontSize: 12,
        lineHeight: 18,
        minimap: { enabled: false },
        overviewRulerBorder: false,
        padding: { top: 8, bottom: 8 },
        renderLineHighlight: 'gutter',
        scrollBeyondLastLine: false,
        smoothScrolling: true,
        tabSize: 2,
        wordWrap: 'on',
      });
      this.macroEditor = editor;
      this.macroEditorChangeDisposable = editor.onDidChangeModelContent(() => {
        if (this.macroEditorValueSyncing) {
          return;
        }
        const nextScript = this.macroEditor?.getValue() || '';
        if (this.macroDraft.script !== nextScript) {
          this.macroDraft.script = nextScript;
        }
      });
      this.macroEditorResizeObserver = new ResizeObserver(() => this.scheduleMacroEditorLayout());
      this.macroEditorResizeObserver.observe(host);
    }

    this.syncMacroEditorValue();
    this.layoutMacroEditor();
    this.scheduleMacroEditorLayout();
  }

  private async loadMonaco(): Promise<typeof import('monaco-editor/esm/vs/editor/editor.api.js')> {
    if (this.monacoApi) {
      return this.monacoApi;
    }

    this.configureMonacoWorkers();
    const monaco = await import('monaco-editor/esm/vs/editor/editor.api.js');
    this.registerShellLanguage(monaco);
    this.monacoApi = monaco;
    return monaco;
  }

  private registerShellLanguage(monaco: typeof import('monaco-editor/esm/vs/editor/editor.api.js')): void {
    if (monaco.languages.getLanguages().some((language) => language.id === 'shell')) {
      return;
    }

    monaco.languages.register({
      id: 'shell',
      aliases: ['Shell Script', 'bash', 'sh'],
      extensions: ['.sh', '.bash'],
    });
    monaco.languages.setLanguageConfiguration('shell', {
      comments: { lineComment: '#' },
      brackets: [
        ['{', '}'],
        ['[', ']'],
        ['(', ')'],
      ],
      autoClosingPairs: [
        { open: '"', close: '"' },
        { open: "'", close: "'" },
        { open: '`', close: '`' },
        { open: '(', close: ')' },
        { open: '[', close: ']' },
        { open: '{', close: '}' },
      ],
    });
    monaco.languages.setMonarchTokensProvider('shell', {
      defaultToken: '',
      tokenizer: {
        root: [
          [/#.*$/, 'comment'],
          [/"([^"\\]|\\.)*$/, 'string.invalid'],
          [/"/, { token: 'string.quote', bracket: '@open', next: '@stringDouble' }],
          [/'[^']*'/, 'string'],
          [/\b(if|then|else|elif|fi|for|while|do|done|case|esac|function|in|select|until|time)\b/, 'keyword'],
          [/\b(set|export|local|readonly|echo|printf|cd|mkdir|rm|cp|mv|curl|wget|git|npm|node|ssh|scp|cat|chmod|chown|touch)\b/, 'type.identifier'],
          [/\$[A-Za-z_][\w]*|\$\{[^}]+\}/, 'variable'],
          [/[{}()[\]]/, '@brackets'],
        ],
        stringDouble: [
          [/[^\\"]+/, 'string'],
          [/\\./, 'string.escape'],
          [/"/, { token: 'string.quote', bracket: '@close', next: '@pop' }],
        ],
      },
    });
  }

  private configureMonacoWorkers(): void {
    const globalWithMonaco = globalThis as typeof globalThis & {
      MonacoEnvironment?: {
        getWorker?: (_workerId: string, _label: string) => Worker;
      };
    };

    globalWithMonaco.MonacoEnvironment = {
      ...globalWithMonaco.MonacoEnvironment,
      getWorker: () =>
        new Worker(new URL('../../node_modules/monaco-editor/esm/vs/editor/editor.worker.js', import.meta.url), {
          type: 'module',
        }),
    };
  }

  private syncMacroEditorValue(): void {
    if (!this.macroEditor) {
      return;
    }

    const nextScript = this.macroDraft.script || '';
    if (this.macroEditor.getValue() === nextScript) {
      return;
    }

    const position = this.macroEditor.getPosition();
    this.macroEditorValueSyncing = true;
    this.macroEditor.setValue(nextScript);
    this.macroEditorValueSyncing = false;
    if (position) {
      this.macroEditor.setPosition(position);
    }
  }

  private layoutMacroEditor(): void {
    const element = this.macroScriptEditorHost?.nativeElement;
    if (!this.macroEditor || !element) {
      return;
    }

    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      this.scheduleMacroEditorLayout();
      return;
    }

    this.macroEditor.layout({
      width: Math.max(320, Math.floor(rect.width)),
      height: Math.max(256, Math.floor(rect.height)),
    });
  }

  private scheduleMacroEditorLayout(): void {
    if (!this.macroEditor) {
      return;
    }

    if (this.macroEditorLayoutFrame) {
      cancelAnimationFrame(this.macroEditorLayoutFrame);
    }

    this.macroEditorLayoutFrame = requestAnimationFrame(() => {
      this.macroEditorLayoutFrame = 0;
      this.layoutMacroEditor();

      window.clearTimeout(this.macroEditorLayoutTimeout);
      this.macroEditorLayoutTimeout = window.setTimeout(() => this.layoutMacroEditor(), 80);
    });
  }

  private disposeMacroEditor(): void {
    if (this.macroEditorLayoutFrame) {
      cancelAnimationFrame(this.macroEditorLayoutFrame);
      this.macroEditorLayoutFrame = 0;
    }
    window.clearTimeout(this.macroEditorLayoutTimeout);
    this.macroEditorLayoutTimeout = 0;
    this.macroEditorResizeObserver?.disconnect();
    this.macroEditorResizeObserver = null;
    this.macroEditorChangeDisposable?.dispose();
    this.macroEditorChangeDisposable = null;
    this.macroEditor?.dispose();
    this.macroEditor = null;
    this.macroEditorModel?.dispose();
    this.macroEditorModel = null;
    this.macroEditorSyncQueued = false;
    this.macroEditorValueSyncing = false;
  }

  private async withBusy(action: () => Promise<void>, successMessage?: string): Promise<void> {
    this.busy = true;
    this.render('task:start');
    try {
      await action();
      this.render('task:after-action');
      if (successMessage) {
        this.showToast(successMessage);
      }
      this.render('task:success');
    } catch (error) {
      const message = this.describeError(error);
      if (this.initializing) {
        this.startupError = message;
      }
      this.showToast(message);
      this.render('task:error');
    } finally {
      this.busy = false;
      this.runningLabel = '';
      this.render('task:end');
    }
  }

  private describeError(error: unknown): string {
    if (error instanceof Error) {
      return error.message;
    }
    return String(error);
  }

  private showToast(message: string): void {
    this.toast = message;
    this.render('toast:show');
    window.setTimeout(() => {
      if (this.toast === message) {
        this.toast = '';
        this.render('toast:hide');
      }
    }, 4200);
  }

  private render(_reason = 'state'): void {
    this.flushRender();
    this.queueRender();
    this.scheduleMacroEditorSync();
  }

  private flushRender(): void {
    try {
      this.cdr.detectChanges();
    } catch {
      this.queueRender();
    }
  }

  private queueRender(): void {
    if (this.renderQueued) {
      return;
    }

    this.renderQueued = true;
    queueMicrotask(() => {
      this.renderQueued = false;
      this.flushAppRender();
    });

    window.clearTimeout(this.renderTimeout);
    this.renderTimeout = window.setTimeout(() => {
      this.flushAppRender();
    }, 0);
  }

  private flushAppRender(): void {
    try {
      this.appRef.tick();
    } catch {
      try {
        this.cdr.detectChanges();
      } catch {
        // The view may already be in the middle of a render pass; the next scheduled pass will pick it up.
      }
    }
  }

  private get api(): SshManagerApi {
    if (!window.sshManager) {
      throw new Error('Electron preload API를 찾을 수 없습니다. npm run electron:dev로 실행하세요.');
    }
    return window.sshManager;
  }

  private emptyHost(): SshHostEntry {
    return {
      id: '',
      hostPatterns: '',
      alias: '',
      hostName: '',
      user: '',
      port: '',
      identityFile: '',
      proxyJump: '',
      forwardAgent: '',
      serverAliveInterval: '',
      strictHostKeyChecking: '',
      tags: [],
      optionsText: '',
      leadingText: '',
    };
  }

  private emptyMacro(): MacroDefinition {
    return {
      id: this.newId('macro'),
      name: '',
      description: '',
      script: '#!/usr/bin/env bash\nset -e\n',
      uploads: [],
    };
  }

  private cloneHost(host: SshHostEntry): SshHostEntry {
    return { ...host, tags: this.normalizeTags(host.tags || []) };
  }

  private cloneMacro(macro: MacroDefinition): MacroDefinition {
    return {
      ...macro,
      uploads: macro.uploads.map((upload) => ({ ...upload })),
    };
  }

  private newId(prefix: string): string {
    return `${prefix}-${globalThis.crypto?.randomUUID?.() || Date.now().toString(36)}`;
  }

  private normalizeTags(tags: string[]): string[] {
    return [...new Set((tags || []).map((tag) => tag.trim()).filter(Boolean))];
  }
}

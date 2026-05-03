import { CommonModule } from '@angular/common';
import { AfterViewInit, ApplicationRef, ChangeDetectorRef, Component, ElementRef, HostListener, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { FitAddon } from '@xterm/addon-fit';
import { Terminal as XTerm } from '@xterm/xterm';
import { FormsModule } from '@angular/forms';
import type { editor as MonacoEditor } from 'monaco-editor';
import {
  Archive,
  ArrowUp,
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
  AppInfo,
  CodexConfigResult,
  FileTransferResult,
  HostConnectionStatus,
  KnownHostIssue,
  MacroDefinition,
  MacroUpload,
  RemoteAuthorizedKeyEntry,
  RemoteAuthorizedKeysResult,
  RemoteFileEntry,
  RemoteFileListResult,
  RemoteFileTransferResult,
  RemoteRunEvent,
  RemoteRunResult,
  RawSshConfig,
  SshConfigState,
  SshHostEntry,
  SshKeyStatus,
  SshManagerApi,
  TerminalEvent,
} from './ssh-api.types';

type MonacoApi = typeof import('monaco-editor/esm/vs/editor/editor.api.js');
type Panel = 'host' | 'execute' | 'terminal' | 'pubkey' | 'files' | 'macros';
type WorkspaceMode = 'hosts' | 'settings';
type SettingsPanel = 'info' | 'keys' | 'macros' | 'config' | 'backup';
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
  knownHostIssue: KnownHostIssue | null;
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
type FileContextMenuState = {
  open: boolean;
  x: number;
  y: number;
  entry: RemoteFileEntry | null;
};
type FileViewerKind = 'markdown' | 'editor' | 'image';
type FileViewerTab = {
  id: string;
  path: string;
  name: string;
  kind: FileViewerKind;
  language: string;
  content: string;
  originalContent: string;
  html: string;
  dataUrl: string;
  mimeType: string;
  dirty: boolean;
};
type CodexConfigModalState = {
  open: boolean;
  title: string;
  message: string;
  configPath: string;
  changed: boolean;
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
  @ViewChild('viewerEditorHost') private viewerEditorHost?: ElementRef<HTMLDivElement>;

  protected readonly icons = {
    archive: Archive,
    arrowUp: ArrowUp,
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
  protected activeSettingsPanel: SettingsPanel = 'info';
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
  protected runInputText = '';
  protected hostTagSearch = '';
  protected hostTagDropdownOpen = false;
  protected hostStatusChecking = false;
  protected hostStatusCheckedAt = '';
  protected runningLabel = '';
  protected draggedHostId = '';
  protected dragOverHostId = '';
  protected draggedMacroId = '';
  protected dragOverMacroId = '';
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
  protected selectedHostMacroId = '';
  protected hostMacroDraft: MacroDefinition = this.emptyMacro('host');
  protected appInfo: AppInfo | null = null;
  protected hostPassword = '';
  protected remoteAuthorizedKeys: RemoteAuthorizedKeyEntry[] = [];
  protected remoteKeyStatus: RemoteAuthorizedKeysResult | null = null;
  protected remoteKeyLog = '등록 상태 확인 전입니다.';
  protected fileRemotePath = '/';
  protected fileEntries: RemoteFileEntry[] = [];
  protected fileLog = '파일 목록 조회 전입니다.';
  protected fileOperationStatus = '';
  protected fileOperationActive = false;
  protected fileContextMenu: FileContextMenuState = { open: false, x: 0, y: 0, entry: null };
  protected selectedFilePaths: string[] = [];
  protected fileActionDropdownOpen = false;
  protected fileDragActive = false;
  protected remoteFileDragPath = '';
  protected remoteDropTargetPath = '';
  protected viewerTabs: FileViewerTab[] = [];
  protected activeViewerId = '';
  protected rawSshConfigPath = '';
  protected rawSshConfigText = '';
  protected rawSshConfigBackupPath = '';
  protected backupLog = '아직 백업/복원 작업이 없습니다.';
  protected codexConfigModal: CodexConfigModalState = {
    open: false,
    title: '',
    message: '',
    configPath: '',
    changed: false,
  };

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
  private macroEditorHostElement: HTMLDivElement | null = null;
  private monacoApi: MonacoApi | null = null;
  private registeredMonacoLanguages = new Set<string>();
  private macroEditorLayoutFrame = 0;
  private macroEditorLayoutTimeout = 0;
  private macroEditorSyncQueued = false;
  private macroEditorValueSyncing = false;
  private viewerEditorResizeObserver: ResizeObserver | null = null;
  private viewerEditorChangeDisposable: { dispose(): void } | null = null;
  private viewerEditor: MonacoEditor.IStandaloneCodeEditor | null = null;
  private viewerEditorModel: MonacoEditor.ITextModel | null = null;
  private viewerEditorTabId = '';
  private viewerEditorLayoutFrame = 0;
  private viewerEditorLayoutTimeout = 0;
  private viewerEditorSyncQueued = false;
  private viewerEditorValueSyncing = false;

  constructor(
    private readonly appRef: ApplicationRef,
    private readonly cdr: ChangeDetectorRef,
  ) {}

  async ngOnInit(): Promise<void> {
    this.keyComment = `remote-mgmt@${globalThis.location.hostname || 'local'}`;
    this.terminalDataUnsubscribe = this.api.onTerminalData((event) => this.handleTerminalData(event));
    this.terminalStatusUnsubscribe = this.api.onTerminalStatus((event) => this.handleTerminalStatus(event));
    this.runEventUnsubscribe = this.api.onRunEvent((event) => this.handleRunEvent(event));
    await this.refreshAll(true);
  }

  ngAfterViewInit(): void {
    this.ensureXterm();
    this.scheduleMacroEditorSync();
    this.scheduleViewerEditorSync();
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
    this.disposeViewerEditor();
  }

  @HostListener('document:keydown', ['$event'])
  protected handleGlobalKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      this.closeFileContextMenu();
      return;
    }
    if (event.isComposing || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 's') {
      return;
    }
    if (this.workspaceMode === 'hosts' && this.activePanel === 'files' && this.activeViewer?.kind === 'editor' && !this.busy) {
      event.preventDefault();
      void this.saveActiveViewer();
      return;
    }

    if (this.workspaceMode !== 'hosts' || this.activePanel !== 'host' || this.busy) {
      return;
    }

    event.preventDefault();
    void this.saveHost();
  }

  @HostListener('document:click')
  protected handleDocumentClick(): void {
    if (this.fileContextMenu.open) {
      this.closeFileContextMenu();
    }
    if (this.fileActionDropdownOpen) {
      this.fileActionDropdownOpen = false;
      this.render('files:action-dropdown-close');
    }
  }

  @HostListener('document:dragend')
  @HostListener('document:drop')
  protected handleDocumentDragFinished(): void {
    this.clearFileDragState('files:document-drag-finished', true);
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

  protected get globalMacros(): MacroDefinition[] {
    return this.macros.filter((macro) => this.isGlobalMacro(macro));
  }

  protected get selectedHostAlias(): string {
    return this.runnableAlias(this.editingHost);
  }

  protected get selectedHostMacros(): MacroDefinition[] {
    const alias = this.selectedHostAlias;
    return alias ? this.macros.filter((macro) => this.isHostMacroForAlias(macro, alias)) : [];
  }

  protected get availableRunMacros(): MacroDefinition[] {
    const alias = this.selectedHostAlias;
    return this.macros.filter((macro) => this.isGlobalMacro(macro) || this.isHostMacroForAlias(macro, alias));
  }

  protected get filteredRunMacros(): MacroDefinition[] {
    const query = this.runMacroSearch.trim().toLowerCase();
    if (!query) {
      return this.availableRunMacros;
    }

    return this.availableRunMacros.filter((macro) =>
      [macro.name, macro.description, this.macroScopeLabel(macro)]
        .join(' ')
        .toLowerCase()
        .includes(query),
    );
  }

  protected get selectedRunMacroLabel(): string {
    const selected = this.availableRunMacros.find((macro) => macro.id === this.selectedRunMacroId);
    if (selected) {
      return `${selected.name} · ${this.macroScopeLabel(selected)}`;
    }
    const defaultMacro = this.defaultMacro;
    return defaultMacro ? `${defaultMacro.name} · 기본` : '전역 매크로 선택';
  }

  protected get defaultMacro(): MacroDefinition | undefined {
    return this.globalMacros.find((macro) => macro.isDefault);
  }

  protected get effectiveRunMacroId(): string {
    return this.selectedRunMacroId || this.defaultMacro?.id || '';
  }

  protected get selectedFileCount(): number {
    return this.selectedFilePaths.length;
  }

  protected get selectedFileEntries(): RemoteFileEntry[] {
    const selected = new Set(this.selectedFilePaths);
    return this.fileEntries.filter((entry) => selected.has(entry.path));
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

  protected get fileCanGoUp(): boolean {
    return this.normalizeRemoteFilePath(this.fileRemotePath) !== '/';
  }

  protected get fileParentPathLabel(): string {
    return this.parentRemoteFilePath(this.fileRemotePath);
  }

  protected get remotePathSuggestions(): string[] {
    const current = this.normalizeRemoteFilePath(this.fileRemotePath || '/');
    const suggestions = [
      '/',
      current,
      this.parentRemoteFilePath(current),
      ...this.fileEntries.filter((entry) => this.isRemoteDirectoryLike(entry)).map((entry) => this.normalizeRemoteFilePath(entry.path)),
    ];
    return [...new Set(suggestions)].filter(Boolean);
  }

  protected get activeViewer(): FileViewerTab | null {
    return this.viewerTabs.find((tab) => tab.id === this.activeViewerId) || this.viewerTabs[0] || null;
  }

  protected get hasOpenViewer(): boolean {
    return this.viewerTabs.length > 0;
  }

  protected get executionLog(): string {
    return this.getActiveExecutionState().log;
  }

  protected get executionSummary(): ExecutionSummary | null {
    return this.getActiveExecutionState().summary;
  }

  protected get activeKnownHostIssue(): KnownHostIssue | null {
    return this.getActiveExecutionState().knownHostIssue;
  }

  protected get canSendRunInput(): boolean {
    const state = this.getActiveExecutionState();
    return Boolean(state.activeRunId && state.summary?.status === 'running');
  }

  protected get activeHostExecutionRunning(): boolean {
    return this.isExecutionRunning(this.activeExecutionAlias());
  }

  protected get allRemoteFilesSelected(): boolean {
    const entries = this.fileEntries;
    return entries.length > 0 && entries.every((entry) => this.selectedFilePaths.includes(entry.path));
  }

  protected get someRemoteFilesSelected(): boolean {
    return this.fileEntries.some((entry) => this.selectedFilePaths.includes(entry.path)) && !this.allRemoteFilesSelected;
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
    return this.hostStatusById.get(this.hostStatusKey(host)) || this.hostStatusById.get(host.id) || null;
  }

  protected hostStatusDotClass(status: HostStatusView): string {
    switch (status.status) {
      case 'online':
        return 'bg-emerald-500';
      case 'offline':
        return 'bg-slate-300';
      case 'checking':
        return 'animate-spin border-2 border-sky-500 border-t-transparent bg-transparent';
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
      await Promise.all([this.loadAppInfo(), this.loadConfig(), this.loadKeyStatus(), this.loadMacros()]);
      if (this.initializing) {
        this.initializing = false;
        this.render('refreshAll:base-loaded');
      }
      if (checkHostStatuses) {
        await this.refreshHostStatuses();
      }
    }, checkHostStatuses ? '새로고침 및 접속 상태 확인 완료' : '새로고침 완료');
    this.initializing = false;
    this.render('refreshAll:done');
  }

  protected selectHost(host: SshHostEntry): void {
    this.clearPasswordIfHostChanged(host);
    this.runInputText = '';
    this.selectedHostId = host.id;
    this.editingHost = this.cloneHost(host);
    this.selectedRunMacroId = '';
    this.hostTagInput = '';
    this.resetRemoteKeyState();
    this.resetRemoteFileState();
    this.syncXtermToActiveHost();
    this.selectFirstHostMacro();
    this.closeDropdowns();
    this.render('selectHost');
    this.loadRemoteFilesIfVisible();
  }

  protected newHost(): void {
    this.hostPassword = '';
    this.runInputText = '';
    this.resetRemoteFileState();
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
    this.selectedHostMacroId = 'new';
    this.hostMacroDraft = this.emptyMacro('host', this.runnableAlias(this.editingHost));
    this.activePanel = 'host';
    this.workspaceMode = 'hosts';
    this.resetRemoteKeyState();
    this.syncXtermToActiveHost();
    this.selectFirstHostMacro();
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

  protected onMacroDragStart(macro: MacroDefinition, event: DragEvent): void {
    if (this.busy) {
      event.preventDefault();
      return;
    }
    this.draggedMacroId = macro.id;
    this.dragOverMacroId = '';
    event.dataTransfer?.setData('text/plain', macro.id);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
    }
    this.render('macroDrag:start');
  }

  protected onMacroDragOver(macro: MacroDefinition, event: DragEvent): void {
    if (!this.draggedMacroId || this.draggedMacroId === macro.id) {
      return;
    }
    event.preventDefault();
    this.dragOverMacroId = macro.id;
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move';
    }
    this.render('macroDrag:over');
  }

  protected async onMacroDrop(target: MacroDefinition, event: DragEvent): Promise<void> {
    event.preventDefault();
    const sourceId = this.draggedMacroId || event.dataTransfer?.getData('text/plain') || '';
    this.draggedMacroId = '';
    this.dragOverMacroId = '';

    if (!sourceId || sourceId === target.id) {
      this.render('macroDrag:noop');
      return;
    }

    const source = this.globalMacros.find((macro) => macro.id === sourceId);
    const nextGlobalMacros = this.globalMacros.filter((macro) => macro.id !== sourceId);
    const hostMacros = this.macros.filter((macro) => !this.isGlobalMacro(macro));
    const targetIndex = nextGlobalMacros.findIndex((macro) => macro.id === target.id);
    if (!source || targetIndex < 0) {
      this.render('macroDrag:missing');
      return;
    }

    nextGlobalMacros.splice(targetIndex, 0, source);
    this.macros = [...nextGlobalMacros, ...hostMacros];
    this.render('macroDrag:drop-local-order');

    await this.withBusy(async () => {
      this.macros = await this.api.saveMacros(this.macros);
      const selected = this.macros.find((macro) => macro.id === this.selectedMacroId);
      if (selected) {
        this.macroDraft = this.cloneMacro(selected);
      }
      this.render('macroDrag:persisted');
    }, '매크로 순서 변경 완료');
  }

  protected onMacroDragEnd(): void {
    this.draggedMacroId = '';
    this.dragOverMacroId = '';
    this.render('macroDrag:end');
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
    if (this.isExecutionRunning(alias)) {
      this.showToast(`${alias}에서 실행 중인 작업이 있습니다.`);
      return;
    }

    const runId = this.newId('run');
    this.getExecutionState(alias).knownHostIssue = null;
    this.setHostConnectionStatus(host, 'checking', false, '접속 확인 중입니다.');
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
      this.applyConnectionTestStatus(host, result);
      this.setExecutionSummary(
        '접속 테스트',
        result.ok ? 'success' : 'failed',
        alias,
        result.ok
          ? '정상적으로 접속되었습니다.'
          : result.knownHostIssue
            ? `known_hosts에 저장된 서버 키와 현재 서버 키가 달라 접속이 차단되었습니다.${result.knownHostIssue.host ? ` 대상: ${result.knownHostIssue.host}` : ''}`
            : '접속에 실패했습니다. 아래 로그를 확인하세요.',
      );
      this.getExecutionState(alias).knownHostIssue = result.knownHostIssue || null;
      resultHandled = true;
      this.activePanel = 'execute';
      this.render('testConnection:result');
      this.showToast(result.ok ? '접속 테스트 성공' : '접속 테스트가 실패했습니다. 로그를 확인하세요.');
    } catch (error) {
      if (!resultHandled) {
        this.markExecutionError('접속 테스트', alias, error);
      }
      this.showToast(this.describeError(error));
      this.render('testConnection:error');
    }
  }

  protected async fixKnownHostIssue(): Promise<void> {
    const issue = this.activeKnownHostIssue;
    const host = this.cloneHost(this.editingHost);
    const alias = this.runnableAlias(host);
    if (!issue || !alias) {
      this.showToast('수정할 known_hosts 오류가 없습니다.');
      return;
    }

    await this.withBusy(async () => {
      this.runningLabel = `known_hosts 오류 수정 중: ${alias}`;
      const result = await this.api.fixKnownHostIssue({
        hostAlias: alias,
        host,
        knownHostIssue: issue,
      });
      const state = this.getExecutionState(alias);
      state.knownHostIssue = null;
      this.setExecutionSummary('known_hosts 오류 수정', 'success', alias, result.message);
      this.appendExecutionLine(
        state,
        [
          '',
          '## known_hosts fix',
          `file: ${result.knownHostsPath}`,
          result.lineNumber ? `removed line: ${result.lineNumber}` : 'removed by ssh-keygen -R',
          result.message,
        ].join('\n'),
      );
      this.scheduleExecutionLogScroll(alias);
      this.render('knownHostFix:done');
    }, 'known_hosts 오류 수정 완료');
  }

  protected async runMacroFromEditor(): Promise<void> {
    const macroId = this.effectiveRunMacroId;
    if (!macroId) {
      this.showToast('실행할 매크로를 선택하세요.');
      return;
    }

    const host = this.cloneHost(this.editingHost);
    const alias = this.runnableAlias(host);
    if (!alias) {
      this.showToast('매크로를 실행할 Host alias가 필요합니다.');
      return;
    }
    if (this.isExecutionRunning(alias)) {
      this.showToast(`${alias}에서 실행 중인 작업이 있습니다.`);
      return;
    }

    const runId = this.newId('run');
    this.setExecutionSummary('매크로 실행', 'running', alias, '원격 서버에서 매크로를 실행하고 있습니다.');
    this.appendPendingLog(`Macro: ${macroId} @ ${alias}`, alias, runId);
    this.render('runMacro:pending');
    let resultHandled = false;
    try {
      const result = await this.api.runMacro({
        runId,
        hostAlias: alias,
        host,
        macroId,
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
      this.showToast(result.ok ? '매크로 실행 완료' : '매크로 실행이 실패했습니다. 로그를 확인하세요.');
    } catch (error) {
      if (!resultHandled) {
        this.markExecutionError('매크로 실행', alias, error);
      }
      this.showToast(this.describeError(error));
      this.render('runMacro:error');
    }
  }

  protected async sendRunInput(input = this.runInputText): Promise<void> {
    const state = this.getActiveExecutionState();
    const value = input.endsWith('\n') ? input : `${input}\n`;
    if (!this.canSendRunInput || !state.activeRunId || !input.trim()) {
      return;
    }

    try {
      await this.api.sendRunInput({ runId: state.activeRunId, input: value });
      this.appendExecutionLine(state, `stdin: <입력 전송됨, ${value.length} bytes>`);
      this.runInputText = '';
      this.scheduleExecutionLogScroll(state.hostAlias);
      this.render('runInput:sent');
    } catch (error) {
      this.showToast(this.describeError(error));
      this.render('runInput:error');
    }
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

  protected async loadRemoteFiles(remotePath = this.fileRemotePath): Promise<void> {
    const host = this.cloneHost(this.editingHost);
    const alias = this.runnableAlias(host);
    if (!alias) {
      this.showToast('파일을 조회할 Host alias가 필요합니다.');
      return;
    }

    const targetPath = this.normalizeRemoteFilePath(remotePath);
    await this.withBusy(async () => {
      this.runningLabel = `파일 목록 조회 중: ${alias}:${targetPath}`;
      this.fileLog = `목록 조회 중: ${targetPath}`;
      this.render('files:list-pending');
      const result = await this.api.listRemoteFiles({
        hostAlias: alias,
        host,
        password: this.hostPassword,
        path: targetPath,
      });
      this.applyRemoteFileList(result);
      this.render('files:list');
    });
  }

  protected async openRemoteDirectory(entry: RemoteFileEntry): Promise<void> {
    if (!this.isRemoteDirectoryLike(entry)) {
      return;
    }
    await this.loadRemoteFiles(entry.path);
  }

  protected async activateRemoteEntry(entry: RemoteFileEntry): Promise<void> {
    if (this.busy) {
      return;
    }
    if (this.isRemoteDirectoryLike(entry)) {
      await this.openRemoteDirectory(entry);
      return;
    }
    if (this.isMarkdownEntry(entry)) {
      await this.openRemoteViewer(entry, 'markdown');
      return;
    }
    if (this.isImageEntry(entry)) {
      await this.openRemoteViewer(entry, 'image');
      return;
    }
    if (this.isTextEditorEntry(entry)) {
      await this.openRemoteViewer(entry, 'editor');
      return;
    }
    await this.downloadRemoteEntry(entry);
  }

  protected remoteEntryActionTitle(entry: RemoteFileEntry): string {
    if (this.isRemoteDirectoryLike(entry)) {
      return '열기';
    }
    if (this.isMarkdownEntry(entry)) {
      return 'Markdown 미리보기';
    }
    if (this.isImageEntry(entry)) {
      return '이미지 미리보기';
    }
    if (this.isTextEditorEntry(entry)) {
      return '편집';
    }
    return '다운로드';
  }

  protected async goRemoteParent(): Promise<void> {
    await this.loadRemoteFiles(this.parentRemoteFilePath(this.fileRemotePath));
  }

  protected dismissFileOperationStatus(): void {
    if (this.fileOperationActive) {
      return;
    }
    this.fileOperationStatus = '';
    this.fileOperationActive = false;
    this.render('fileOperation:dismiss');
  }

  protected async downloadRemoteEntry(entry: RemoteFileEntry): Promise<void> {
    const host = this.cloneHost(this.editingHost);
    const alias = this.runnableAlias(host);
    if (!alias) {
      this.showToast('다운로드할 Host alias가 필요합니다.');
      return;
    }

    await this.withBusy(async () => {
      this.runningLabel = `다운로드 중: ${entry.path}`;
      this.fileLog = `다운로드 중: ${entry.path}`;
      this.setFileOperationStatus(`다운로드 준비 중: ${entry.path}`, true);
      this.render('files:download-pending');
      const result = await this.api.downloadRemoteFile({
        hostAlias: alias,
        host,
        password: this.hostPassword,
        remotePath: entry.path,
      });
      this.writeFileTransferLog('다운로드', result);
      if (result.ok && !result.canceled) {
        this.showToast(result.message);
      }
      this.render('files:download');
    });
  }

  protected async uploadRemoteEntries(): Promise<void> {
    const localPaths = await this.api.selectUploadPaths();
    if (localPaths.length === 0) {
      return;
    }

    await this.uploadLocalPathsToRemote(localPaths, this.fileRemotePath);
  }

  protected isRemoteFileSelected(entry: RemoteFileEntry): boolean {
    return this.selectedFilePaths.includes(entry.path);
  }

  protected toggleRemoteFileSelection(entry: RemoteFileEntry, event?: Event): void {
    event?.stopPropagation();
    const selected = new Set(this.selectedFilePaths);
    if (selected.has(entry.path)) {
      selected.delete(entry.path);
    } else {
      selected.add(entry.path);
    }
    this.selectedFilePaths = [...selected];
    this.render('files:selection-toggle');
  }

  protected toggleAllRemoteFileSelection(event?: Event): void {
    event?.stopPropagation();
    const selected = new Set(this.selectedFilePaths);
    const paths = this.fileEntries.map((entry) => entry.path);
    if (paths.length === 0) {
      return;
    }

    if (paths.every((item) => selected.has(item))) {
      paths.forEach((item) => selected.delete(item));
    } else {
      paths.forEach((item) => selected.add(item));
    }
    this.selectedFilePaths = [...selected];
    this.render('files:selection-toggle-all');
  }

  protected toggleFileActionDropdown(): void {
    if (this.selectedFileCount === 0 || this.busy) {
      return;
    }
    this.fileActionDropdownOpen = !this.fileActionDropdownOpen;
    this.render('files:action-dropdown');
  }

  protected clearRemoteFileSelection(): void {
    if (this.selectedFilePaths.length === 0) {
      return;
    }
    this.selectedFilePaths = [];
    this.fileActionDropdownOpen = false;
    this.render('files:selection-clear');
  }

  protected async downloadSelectedRemoteEntries(): Promise<void> {
    const paths = [...this.selectedFilePaths];
    if (paths.length === 0) {
      return;
    }

    const host = this.cloneHost(this.editingHost);
    const alias = this.runnableAlias(host);
    if (!alias) {
      this.showToast('다운로드할 Host alias가 필요합니다.');
      return;
    }

    this.fileActionDropdownOpen = false;
    await this.withBusy(async () => {
      this.runningLabel = `선택 항목 다운로드 중: ${paths.length}개`;
      this.fileLog = `선택 항목 다운로드 중: ${paths.length}개`;
      this.setFileOperationStatus(`선택 항목 ${paths.length}개 다운로드 준비 중`, true);
      this.render('files:batch-download-pending');
      const result = await this.api.downloadRemoteFiles({
        hostAlias: alias,
        host,
        password: this.hostPassword,
        remotePaths: paths,
      });
      this.writeFileTransferLog('선택 다운로드', result);
      if (result.ok && !result.canceled) {
        this.clearRemoteFileSelection();
        this.showToast(result.message);
      }
      this.render('files:batch-download');
    });
  }

  protected async deleteSelectedRemoteEntries(): Promise<void> {
    const paths = [...this.selectedFilePaths];
    if (paths.length === 0) {
      return;
    }
    if (!confirm(`선택한 ${paths.length}개 원격 항목을 삭제할까요?`)) {
      return;
    }

    const host = this.cloneHost(this.editingHost);
    const alias = this.runnableAlias(host);
    if (!alias) {
      this.showToast('삭제할 Host alias가 필요합니다.');
      return;
    }

    this.fileActionDropdownOpen = false;
    await this.withBusy(async () => {
      this.runningLabel = `선택 항목 삭제 중: ${paths.length}개`;
      this.fileLog = `선택 항목 삭제 중: ${paths.length}개`;
      this.render('files:batch-delete-pending');
      const result = await this.api.deleteRemoteFiles({
        hostAlias: alias,
        host,
        password: this.hostPassword,
        remotePaths: paths,
      });
      this.writeFileTransferLog('선택 삭제', result);
      if (result.ok && !result.canceled) {
        paths.forEach((path) => this.closeViewerTabsForPath(path));
        this.clearRemoteFileSelection();
        const listResult = await this.api.listRemoteFiles({
          hostAlias: alias,
          host,
          password: this.hostPassword,
          path: this.fileRemotePath,
        });
        this.applyRemoteFileList(listResult);
        this.showToast(result.message);
      }
      this.render('files:batch-delete');
    });
  }

  protected async onFilePaneDragOver(event: DragEvent): Promise<void> {
    if (this.busy) {
      return;
    }
    event.preventDefault();
    const isRemoteMove = this.isRemoteDragEvent(event);
    const hasLocalFiles = this.hasLocalFileDrag(event);
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = isRemoteMove ? 'move' : 'copy';
    }
    this.fileDragActive = hasLocalFiles && !isRemoteMove;
    this.render('files:drag-over');
  }

  protected onFilePaneDragLeave(event: DragEvent): void {
    const current = event.currentTarget as HTMLElement | null;
    const nextTarget = event.relatedTarget as Node | null;
    if (!current || !nextTarget || !current.contains(nextTarget)) {
      this.clearFileDragState('files:drag-leave');
    }
  }

  protected async onFilePaneDrop(event: DragEvent): Promise<void> {
    event.preventDefault();
    event.stopPropagation();
    this.fileDragActive = false;
    this.remoteDropTargetPath = '';
    const remoteSourcePath = event.dataTransfer?.getData('application/x-remote-mgmt-path') || this.remoteFileDragPath;
    this.remoteFileDragPath = '';
    if (remoteSourcePath) {
      await this.moveRemotePathTo(remoteSourcePath, this.fileRemotePath);
      return;
    }

    const localPaths = await this.droppedLocalPaths(event);
    if (localPaths.length > 0) {
      await this.uploadLocalPathsToRemote(localPaths, this.fileRemotePath);
    }
  }

  protected onRemoteEntryDragStart(entry: RemoteFileEntry, event: DragEvent): void {
    if (this.busy) {
      event.preventDefault();
      return;
    }
    this.remoteFileDragPath = entry.path;
    event.dataTransfer?.setData('application/x-remote-mgmt-path', entry.path);
    event.dataTransfer?.setData('text/plain', entry.path);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
    }
    this.render('files:remote-drag-start');
  }

  protected onRemoteEntryDragEnd(): void {
    this.remoteFileDragPath = '';
    this.remoteDropTargetPath = '';
    this.fileDragActive = false;
    this.render('files:remote-drag-end');
  }

  protected onRemoteDirectoryDragOver(entry: RemoteFileEntry, event: DragEvent): void {
    if (this.busy || !this.isRemoteDirectoryLike(entry)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.remoteDropTargetPath = entry.path;
    this.fileDragActive = this.hasLocalFileDrag(event) && !this.isRemoteDragEvent(event);
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = this.remoteFileDragPath ? 'move' : 'copy';
    }
    this.render('files:remote-dir-drag-over');
  }

  protected async onRemoteDirectoryDrop(entry: RemoteFileEntry, event: DragEvent): Promise<void> {
    if (!this.isRemoteDirectoryLike(entry)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const targetPath = entry.path;
    const remoteSourcePath = event.dataTransfer?.getData('application/x-remote-mgmt-path') || this.remoteFileDragPath;
    this.remoteFileDragPath = '';
    this.remoteDropTargetPath = '';
    this.fileDragActive = false;
    if (remoteSourcePath) {
      await this.moveRemotePathTo(remoteSourcePath, targetPath);
      return;
    }

    const localPaths = await this.droppedLocalPaths(event);
    if (localPaths.length > 0) {
      await this.uploadLocalPathsToRemote(localPaths, targetPath);
    }
  }

  protected onRemoteParentDragOver(event: DragEvent): void {
    if (this.busy || !this.fileCanGoUp || !this.isRemoteDragEvent(event)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.remoteDropTargetPath = this.fileParentPathLabel;
    this.fileDragActive = false;
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move';
    }
    this.render('files:remote-parent-drag-over');
  }

  protected async onRemoteParentDrop(event: DragEvent): Promise<void> {
    const remoteSourcePath = event.dataTransfer?.getData('application/x-remote-mgmt-path') || this.remoteFileDragPath;
    if (!this.fileCanGoUp || !remoteSourcePath) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    const targetPath = this.fileParentPathLabel;
    this.remoteFileDragPath = '';
    this.remoteDropTargetPath = '';
    this.fileDragActive = false;
    await this.moveRemotePathTo(remoteSourcePath, targetPath);
  }

  protected openFileContextMenu(entry: RemoteFileEntry, event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.fileContextMenu = {
      open: true,
      x: Math.min(event.clientX, window.innerWidth - 180),
      y: Math.min(event.clientY, window.innerHeight - 108),
      entry,
    };
    this.render('files:context-open');
  }

  protected closeFileContextMenu(): void {
    if (!this.fileContextMenu.open) {
      return;
    }
    this.fileContextMenu = { open: false, x: 0, y: 0, entry: null };
    this.render('files:context-close');
  }

  protected async renameContextRemoteEntry(): Promise<void> {
    const entry = this.fileContextMenu.entry;
    this.closeFileContextMenu();
    if (!entry) {
      return;
    }

    const nextName = prompt('새 이름', entry.name)?.trim();
    if (!nextName || nextName === entry.name) {
      return;
    }
    if (nextName.includes('/')) {
      this.showToast('이름에는 / 문자를 사용할 수 없습니다.');
      return;
    }

    await this.moveRemotePathTo(entry.path, this.remoteJoin(this.parentRemoteFilePath(entry.path), nextName));
  }

  protected async downloadContextRemoteEntry(): Promise<void> {
    const entry = this.fileContextMenu.entry;
    this.closeFileContextMenu();
    if (entry) {
      await this.downloadRemoteEntry(entry);
    }
  }

  protected async deleteContextRemoteEntry(): Promise<void> {
    const entry = this.fileContextMenu.entry;
    this.closeFileContextMenu();
    if (!entry) {
      return;
    }
    if (!confirm(`${entry.name} 항목을 삭제할까요?`)) {
      return;
    }
    await this.deleteRemoteEntry(entry);
  }

  protected isMarkdownEntry(entry: RemoteFileEntry): boolean {
    return !this.isRemoteDirectoryLike(entry) && /\.(md|markdown)$/i.test(entry.name);
  }

  protected isImageEntry(entry: RemoteFileEntry): boolean {
    return !this.isRemoteDirectoryLike(entry) && /\.(png|jpe?g|gif|webp|bmp|svg|ico|avif)$/i.test(entry.name);
  }

  protected isTextEditorEntry(entry: RemoteFileEntry): boolean {
    return !this.isRemoteDirectoryLike(entry) && Boolean(this.viewerLanguageForName(entry.name));
  }

  protected isViewerOpenPath(pathValue: string): boolean {
    const path = this.normalizeRemoteFilePath(pathValue);
    return this.viewerTabs.some((tab) => tab.path === path);
  }

  protected selectViewerTab(tab: FileViewerTab): void {
    this.activeViewerId = tab.id;
    this.render('viewer:select');
  }

  protected closeViewerTab(tab: FileViewerTab, event?: Event): void {
    event?.stopPropagation();
    const index = this.viewerTabs.findIndex((item) => item.id === tab.id);
    if (index < 0) {
      return;
    }

    this.viewerTabs.splice(index, 1);
    if (this.activeViewerId === tab.id) {
      this.activeViewerId = this.viewerTabs[Math.min(index, this.viewerTabs.length - 1)]?.id || '';
    }
    this.render('viewer:close');
  }

  protected async editViewerTab(tab: FileViewerTab): Promise<void> {
    if (tab.kind !== 'markdown') {
      return;
    }

    tab.kind = 'editor';
    tab.language = 'markdown';
    tab.html = '';
    tab.dirty = tab.content !== tab.originalContent;
    this.activeViewerId = tab.id;
    this.render('viewer:edit-markdown');
  }

  protected async saveActiveViewer(): Promise<void> {
    const tab = this.activeViewer;
    if (!tab || tab.kind !== 'editor' || this.busy) {
      return;
    }

    const host = this.cloneHost(this.editingHost);
    const alias = this.runnableAlias(host);
    if (!alias) {
      this.showToast('저장할 Host alias가 필요합니다.');
      return;
    }

    await this.withBusy(async () => {
      this.runningLabel = `원격 파일 저장 중: ${tab.path}`;
      this.fileLog = `저장 중: ${tab.path}`;
      this.render('viewer:save-pending');
      const result = await this.api.writeRemoteFileText({
        hostAlias: alias,
        host,
        password: this.hostPassword,
        remotePath: tab.path,
        content: tab.content,
      });
      this.writeFileTransferLog('저장', result);
      if (result.ok) {
        tab.originalContent = tab.content;
        tab.dirty = false;
        this.showToast(result.message);
      }
      this.render('viewer:save');
    });
  }

  private async deleteRemoteEntry(entry: RemoteFileEntry): Promise<void> {
    const host = this.cloneHost(this.editingHost);
    const alias = this.runnableAlias(host);
    if (!alias) {
      this.showToast('삭제할 Host alias가 필요합니다.');
      return;
    }

    await this.withBusy(async () => {
      this.runningLabel = `삭제 중: ${entry.path}`;
      this.fileLog = `삭제 중: ${entry.path}`;
      this.render('files:delete-pending');
      const result = await this.api.deleteRemoteFile({
        hostAlias: alias,
        host,
        password: this.hostPassword,
        remotePath: entry.path,
      });
      this.writeFileTransferLog('삭제', result);
      if (result.ok && !result.canceled) {
        this.showToast(result.message);
        this.closeViewerTabsForPath(entry.path);
        const listResult = await this.api.listRemoteFiles({
          hostAlias: alias,
          host,
          password: this.hostPassword,
          path: this.fileRemotePath,
        });
        this.applyRemoteFileList(listResult);
      }
      this.render('files:delete');
    });
  }

  private async uploadLocalPathsToRemote(localPaths: string[], remotePathValue: string): Promise<void> {
    const host = this.cloneHost(this.editingHost);
    const alias = this.runnableAlias(host);
    if (!alias) {
      this.showToast('업로드할 Host alias가 필요합니다.');
      return;
    }

    const remotePath = this.normalizeRemoteFilePath(remotePathValue);
    await this.withBusy(async () => {
      this.runningLabel = `업로드 중: ${alias}:${remotePath}`;
      this.fileLog = `${localPaths.length}개 항목 업로드 중: ${remotePath}`;
      this.setFileOperationStatus(`${localPaths.length}개 항목 업로드 중: ${remotePath}`, true);
      this.render('files:upload-pending');
      const result = await this.api.uploadRemoteFiles({
        hostAlias: alias,
        host,
        password: this.hostPassword,
        remotePath,
        localPaths,
      });
      this.writeFileTransferLog('업로드', result);
      if (result.ok && !result.canceled) {
        this.showToast(result.message);
        const listResult = await this.api.listRemoteFiles({
          hostAlias: alias,
          host,
          password: this.hostPassword,
          path: remotePath,
        });
        this.applyRemoteFileList(listResult);
      }
      this.render('files:upload');
    });
  }

  private async moveRemotePathTo(sourcePathValue: string, targetPathValue: string): Promise<void> {
    const host = this.cloneHost(this.editingHost);
    const alias = this.runnableAlias(host);
    if (!alias) {
      this.showToast('이동할 Host alias가 필요합니다.');
      return;
    }

    const sourcePath = this.normalizeRemoteFilePath(sourcePathValue);
    const targetPath = this.normalizeRemoteFilePath(targetPathValue);
    if (sourcePath === targetPath || this.parentRemoteFilePath(sourcePath) === targetPath) {
      this.showToast('현재 위치와 같은 경로로는 이동할 수 없습니다.');
      return;
    }

    await this.withBusy(async () => {
      this.runningLabel = `이동 중: ${sourcePath}`;
      this.fileLog = `이동 중: ${sourcePath} -> ${targetPath}`;
      this.setFileOperationStatus(`이동 중: ${sourcePath} -> ${targetPath}`, true);
      this.render('files:move-pending');
      const result = await this.api.moveRemoteFile({
        hostAlias: alias,
        host,
        password: this.hostPassword,
        sourcePath,
        targetPath,
      });
      this.writeFileTransferLog('이동', result);
      if (result.ok && !result.canceled) {
        this.showToast(result.message);
        this.closeViewerTabsForPath(sourcePath);
        const listResult = await this.api.listRemoteFiles({
          hostAlias: alias,
          host,
          password: this.hostPassword,
          path: this.fileRemotePath,
        });
        this.applyRemoteFileList(listResult);
      }
      this.render('files:move');
    });
  }

  private async openRemoteViewer(entry: RemoteFileEntry, kind: FileViewerKind): Promise<void> {
    const host = this.cloneHost(this.editingHost);
    const alias = this.runnableAlias(host);
    if (!alias) {
      this.showToast('파일을 열 Host alias가 필요합니다.');
      return;
    }

    const existing = this.viewerTabs.find((tab) => tab.path === entry.path);
    if (existing) {
      this.activeViewerId = existing.id;
      this.render('viewer:select-existing');
      return;
    }

    await this.withBusy(async () => {
      this.runningLabel = `파일 열기: ${entry.path}`;
      this.fileLog = `파일 읽는 중: ${entry.path}`;
      this.render('viewer:pending');

      if (kind === 'image') {
        const result = await this.api.readRemoteFileData({
          hostAlias: alias,
          host,
          password: this.hostPassword,
          remotePath: entry.path,
        });
        const tab = this.createViewerTab({
          path: result.remotePath,
          name: entry.name,
          kind: 'image',
          mimeType: result.mimeType,
          dataUrl: `data:${result.mimeType};base64,${result.base64}`,
        });
        this.viewerTabs.push(tab);
        this.activeViewerId = tab.id;
        this.fileLog = result.message;
        this.render('viewer:image-open');
        return;
      }

      const result = await this.api.readRemoteFileText({
        hostAlias: alias,
        host,
        password: this.hostPassword,
        remotePath: entry.path,
      });
      const language = kind === 'markdown' ? 'markdown' : this.viewerLanguageForName(entry.name) || 'plaintext';
      const tab = this.createViewerTab({
        path: result.remotePath,
        name: entry.name,
        kind,
        language,
        content: result.content,
        originalContent: result.content,
        html: kind === 'markdown' ? this.renderMarkdown(result.content) : '',
      });
      this.viewerTabs.push(tab);
      this.activeViewerId = tab.id;
      this.fileLog = result.message;
      this.render(`viewer:${kind}-open`);
    });
  }

  private createViewerTab(partial: Partial<FileViewerTab> & Pick<FileViewerTab, 'path' | 'name' | 'kind'>): FileViewerTab {
    const path = this.normalizeRemoteFilePath(partial.path);
    const content = partial.content || '';
    return {
      id: this.newId('viewer'),
      path,
      name: partial.name || path.split('/').filter(Boolean).pop() || path,
      kind: partial.kind,
      language: partial.language || 'plaintext',
      content,
      originalContent: partial.originalContent ?? content,
      html: partial.html || '',
      dataUrl: partial.dataUrl || '',
      mimeType: partial.mimeType || '',
      dirty: partial.dirty || false,
    };
  }

  private closeViewerTabsForPath(pathValue: string): void {
    const path = this.normalizeRemoteFilePath(pathValue);
    const prefix = path === '/' ? '/' : `${path}/`;
    const activeBefore = this.activeViewerId;
    this.viewerTabs = this.viewerTabs.filter((tab) => tab.path !== path && !tab.path.startsWith(prefix));
    if (this.activeViewerId && !this.viewerTabs.some((tab) => tab.id === this.activeViewerId)) {
      this.activeViewerId = this.viewerTabs[0]?.id || '';
    }
    if (activeBefore !== this.activeViewerId || this.viewerTabs.length === 0) {
      this.render('viewer:close-path');
    }
  }

  private viewerLanguageForName(name: string): string {
    const lowerName = String(name || '').toLowerCase();
    const baseName = lowerName.split('/').pop() || lowerName;
    const ext = baseName.includes('.') ? baseName.slice(baseName.lastIndexOf('.')) : '';
    const extensionLanguages: Record<string, string> = {
      '.bash': 'shell',
      '.bat': 'bat',
      '.c': 'c',
      '.cc': 'cpp',
      '.cjs': 'javascript',
      '.clj': 'clojure',
      '.conf': 'ini',
      '.cpp': 'cpp',
      '.cs': 'csharp',
      '.css': 'css',
      '.csv': 'csv',
      '.cts': 'typescript',
      '.dockerfile': 'dockerfile',
      '.env': 'ini',
      '.go': 'go',
      '.gql': 'graphql',
      '.graphql': 'graphql',
      '.h': 'cpp',
      '.hcl': 'hcl',
      '.hpp': 'cpp',
      '.htm': 'html',
      '.html': 'html',
      '.ini': 'ini',
      '.java': 'java',
      '.js': 'javascript',
      '.json': 'json',
      '.jsonc': 'json',
      '.jsx': 'javascript',
      '.kt': 'kotlin',
      '.less': 'less',
      '.log': 'plaintext',
      '.lua': 'lua',
      '.mjs': 'javascript',
      '.md': 'markdown',
      '.mdx': 'mdx',
      '.mts': 'typescript',
      '.php': 'php',
      '.pl': 'perl',
      '.properties': 'ini',
      '.ps1': 'powershell',
      '.py': 'python',
      '.rb': 'ruby',
      '.rs': 'rust',
      '.scss': 'scss',
      '.sh': 'shell',
      '.sql': 'sql',
      '.swift': 'swift',
      '.svelte': 'html',
      '.toml': 'ini',
      '.ts': 'typescript',
      '.tsx': 'typescript',
      '.txt': 'plaintext',
      '.vue': 'html',
      '.xml': 'xml',
      '.yaml': 'yaml',
      '.yml': 'yaml',
      '.zsh': 'shell',
    };
    const specialNames: Record<string, string> = {
      '.bash_profile': 'shell',
      '.bashrc': 'shell',
      '.dockerignore': 'plaintext',
      '.editorconfig': 'ini',
      '.gitconfig': 'ini',
      '.gitignore': 'plaintext',
      '.npmrc': 'ini',
      '.zprofile': 'shell',
      '.zshrc': 'shell',
      'dockerfile': 'dockerfile',
      'makefile': 'makefile',
    };
    return specialNames[baseName] || extensionLanguages[ext] || '';
  }

  private async droppedLocalPaths(event: DragEvent): Promise<string[]> {
    const files = Array.from(event.dataTransfer?.files || []);
    const paths = files
      .map((file) => this.api.getDroppedFilePath(file) || (file as File & { path?: string }).path || '')
      .filter(Boolean);
    return [...new Set(paths)];
  }

  private isRemoteDragEvent(event: DragEvent): boolean {
    const types = Array.from(event.dataTransfer?.types || []);
    return Boolean(this.remoteFileDragPath || types.includes('application/x-remote-mgmt-path'));
  }

  private hasLocalFileDrag(event: DragEvent): boolean {
    const types = Array.from(event.dataTransfer?.types || []);
    return types.includes('Files') || (event.dataTransfer?.files?.length || 0) > 0;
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
    this.macroDraft = this.emptyMacro('global');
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
    this.resetRemoteFileState();
    this.syncXtermToActiveHost();
    this.selectFirstHostMacro();
    this.closeDropdowns();
    this.render('chooseExecutionHost');
    this.loadRemoteFilesIfVisible();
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
    if (this.busy || this.availableRunMacros.length === 0) {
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

  protected macroScopeLabel(macro: MacroDefinition): string {
    return macro.scope === 'host' ? 'Host' : '전역';
  }

  protected newHostMacro(): void {
    const alias = this.selectedHostAlias;
    if (!alias) {
      this.showToast('Host 매크로를 만들 Host alias가 필요합니다.');
      return;
    }
    this.selectedHostMacroId = 'new';
    this.hostMacroDraft = this.emptyMacro('host', alias);
    this.render('hostMacro:new');
  }

  protected selectHostMacro(macro: MacroDefinition): void {
    this.selectedHostMacroId = macro.id;
    this.hostMacroDraft = this.cloneMacro(macro);
    this.render('hostMacro:select');
  }

  protected addHostMacroUpload(): void {
    this.hostMacroDraft.uploads = [...this.hostMacroDraft.uploads, { localPath: '', remotePath: '' }];
    this.render('hostMacro:addUpload');
  }

  protected removeHostMacroUpload(index: number): void {
    this.hostMacroDraft.uploads = this.hostMacroDraft.uploads.filter((_, itemIndex) => itemIndex !== index);
    this.render('hostMacro:removeUpload');
  }

  protected async chooseHostMacroUploadPath(upload: MacroUpload): Promise<void> {
    const paths = await this.api.selectUploadPaths();
    if (paths.length > 0) {
      upload.localPath = paths[0];
      this.render('hostMacro:chooseUploadPath');
    }
  }

  protected async saveHostMacro(): Promise<void> {
    const alias = this.selectedHostAlias;
    if (!alias) {
      this.showToast('Host 매크로를 저장할 Host alias가 필요합니다.');
      return;
    }

    const draft = {
      ...this.cloneMacro(this.hostMacroDraft),
      scope: 'host' as const,
      hostAlias: alias,
      isDefault: false,
    };
    if (!draft.id) {
      draft.id = this.newId('macro');
    }
    if (!draft.name.trim()) {
      this.showToast('Host 매크로 이름을 입력하세요.');
      return;
    }

    await this.withBusy(async () => {
      this.macros = await this.api.saveMacro(draft);
      this.selectedHostMacroId = draft.id;
      this.hostMacroDraft = this.cloneMacro(this.macros.find((macro) => macro.id === draft.id) || draft);
      this.render('hostMacro:save');
    }, 'Host 매크로 저장 완료');
  }

  protected async deleteHostMacro(): Promise<void> {
    if (!this.selectedHostMacroId || this.selectedHostMacroId === 'new') {
      return;
    }
    if (!confirm(`${this.hostMacroDraft.name} Host 매크로를 삭제할까요?`)) {
      return;
    }

    await this.withBusy(async () => {
      this.macros = await this.api.deleteMacro(this.selectedHostMacroId);
      this.selectFirstHostMacro();
      this.render('hostMacro:delete');
    }, 'Host 매크로 삭제 완료');
  }

  protected clearHostPassword(): void {
    this.hostPassword = '';
    this.render('hostPassword:clear');
  }

  protected async setDefaultMacro(macro: MacroDefinition): Promise<void> {
    this.macros = this.macros.map((item) => ({ ...item, isDefault: this.isGlobalMacro(item) && item.id === macro.id }));
    this.macroDraft = { ...this.macroDraft, isDefault: this.macroDraft.id === macro.id };
    this.render('macroDefault:local');
    await this.withBusy(async () => {
      this.macros = await this.api.saveMacros(this.macros);
      const selected = this.macros.find((item) => item.id === this.selectedMacroId);
      if (selected) {
        this.macroDraft = this.cloneMacro(selected);
      }
      this.render('macroDefault:saved');
    }, '기본 매크로 설정 완료');
  }

  protected async toggleMacroDefault(): Promise<void> {
    if (!this.macroDraft.id || this.selectedMacroId === 'new') {
      this.macroDraft.isDefault = Boolean(this.macroDraft.isDefault);
      this.render('macroDefault:draft');
      return;
    }

    if (this.macroDraft.isDefault) {
      this.macros = this.macros.map((item) => ({ ...item, isDefault: false }));
      this.macroDraft.isDefault = false;
      this.render('macroDefault:unset-local');
      await this.withBusy(async () => {
        this.macros = await this.api.saveMacros(this.macros);
        this.render('macroDefault:unset-saved');
      }, '기본 매크로 해제 완료');
      return;
    }

    await this.setDefaultMacro(this.macroDraft);
  }

  protected async saveMacro(): Promise<void> {
    const draft = { ...this.cloneMacro(this.macroDraft), scope: 'global' as const, hostAlias: '' };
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

  protected async createMacroBackup(): Promise<void> {
    await this.withBusy(async () => {
      this.runningLabel = '매크로 백업 파일 생성 중';
      const result = await this.api.createMacroBackup();
      this.writeTransferLog('매크로 백업', result);
      if (result.ok && !result.canceled) {
        this.showToast(result.message);
      }
      this.render('backup:macro-create');
    });
  }

  protected async restoreMacroBackup(): Promise<void> {
    if (!confirm('백업 파일 내용으로 현재 매크로를 덮어쓸까요?')) {
      return;
    }

    await this.withBusy(async () => {
      this.runningLabel = '매크로 백업 파일 복원 중';
      const result = await this.api.restoreMacroBackup();
      this.writeTransferLog('매크로 복원', result);
      if (result.ok && !result.canceled) {
        await this.loadMacros();
        this.workspaceMode = 'settings';
        this.activeSettingsPanel = 'backup';
        this.showToast(result.message);
      }
      this.render('backup:macro-restore');
    });
  }

  protected isRunnableHost(host: SshHostEntry): boolean {
    const alias = this.runnableAlias(host);
    return Boolean(alias && !/[*?\s]/.test(alias));
  }

  protected runnableAlias(host: SshHostEntry): string {
    return (host.alias || host.hostPatterns.split(/\s+/)[0] || '').trim();
  }

  private hostStatusKey(host: SshHostEntry): string {
    return this.hostStatusKeyFromAlias(this.runnableAlias(host) || host.alias || host.hostPatterns || host.id);
  }

  private hostStatusKeyFromAlias(alias: string): string {
    return String(alias || '').trim().toLowerCase();
  }

  protected hostSubtitle(host: SshHostEntry): string {
    const user = host.user ? `${host.user}@` : '';
    const hostName = host.hostName || 'HostName 없음';
    const port = host.port ? `:${host.port}` : '';
    return `${user}${hostName}${port}`;
  }

  protected formatRemoteFileSize(entry: RemoteFileEntry): string {
    if (this.isRemoteDirectoryLike(entry)) {
      return '-';
    }
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let size = Number(entry.size || 0);
    let unitIndex = 0;
    while (size >= 1024 && unitIndex < units.length - 1) {
      size /= 1024;
      unitIndex += 1;
    }
    return `${unitIndex === 0 ? size : size.toFixed(size >= 10 ? 1 : 2)} ${units[unitIndex]}`;
  }

  protected formatRemoteFileModifiedAt(entry: RemoteFileEntry): string {
    if (!entry.modifiedAt) {
      return '-';
    }
    return new Date(entry.modifiedAt).toLocaleString();
  }

  protected isRemoteDirectoryLike(entry: RemoteFileEntry): boolean {
    return entry.type === 'directory' || entry.type === 'symlink';
  }

  protected setPanel(panel: Panel): void {
    this.workspaceMode = 'hosts';
    this.activePanel = panel;
    this.closeDropdowns();
    if (panel === 'macros') {
      this.selectFirstHostMacro();
    }
    this.render('setPanel');
    if (panel === 'terminal') {
      this.scheduleXtermFit();
    }
    if (panel === 'files' && this.fileEntries.length === 0 && this.fileLog === '파일 목록 조회 전입니다.') {
      void this.loadRemoteFiles('/');
    }
  }

  protected async openSettings(panel: SettingsPanel = 'info'): Promise<void> {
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

  protected async configureCodexSettings(): Promise<void> {
    await this.withBusy(async () => {
      this.runningLabel = 'Codex 설정 적용 중';
      const result = await this.api.configureCodexRemoteConnections();
      this.showCodexConfigModal(result);
      this.render('codexConfig:configured');
    });
  }

  protected closeCodexConfigModal(): void {
    this.codexConfigModal = {
      open: false,
      title: '',
      message: '',
      configPath: '',
      changed: false,
    };
    this.render('codexConfig:modal-close');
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

  private async loadAppInfo(): Promise<void> {
    this.appInfo = await this.api.getAppInfo();
    this.render('loadAppInfo');
  }

  private async loadKeyStatus(): Promise<void> {
    this.keyStatus = await this.api.getKeyStatus();
    this.render('loadKeyStatus');
  }

  private async loadMacros(): Promise<void> {
    this.macros = await this.api.listMacros();
    if (!this.availableRunMacros.some((macro) => macro.id === this.selectedRunMacroId)) {
      this.selectedRunMacroId = '';
    }
    this.selectFirstMacro();
    this.selectFirstHostMacro();
    this.render('loadMacros');
  }

  private async refreshHostStatuses(): Promise<void> {
    const checkedAt = new Date().toISOString();
    this.hostStatusChecking = true;
    this.hostStatusCheckedAt = '';
    this.runningLabel = '전체 Host 접속 상태 확인 중';

    this.hosts.forEach((host) => {
      const alias = this.runnableAlias(host);
      const key = this.hostStatusKey(host);
      if (this.isRunnableHost(host)) {
        this.hostStatusById.set(key, {
          id: host.id,
          alias,
          ok: false,
          status: 'checking',
          durationMs: 0,
          message: '접속 확인 중입니다.',
          checkedAt,
        });
      } else {
        this.hostStatusById.set(key, {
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
      statuses.forEach((status) => this.hostStatusById.set(this.hostStatusKeyFromAlias(status.alias) || status.id, status));
      this.hostStatusCheckedAt = new Date().toLocaleString();
      this.render('hostStatus:done');
    } finally {
      this.hostStatusChecking = false;
      this.render('hostStatus:end');
    }
  }

  private setHostConnectionStatus(
    host: SshHostEntry,
    status: 'online' | 'offline' | 'checking',
    ok: boolean,
    message: string,
    durationMs = 0,
  ): void {
    const alias = this.runnableAlias(host);
    const target =
      this.hosts.find((item) => item.id === host.id) ||
      this.hosts.find((item) => {
        const itemAlias = this.runnableAlias(item);
        return Boolean(alias && (itemAlias === alias || item.hostPatterns.split(/\s+/).includes(alias)));
      }) ||
      host;

    if (!target.id) {
      return;
    }

    const checkedAt = new Date().toISOString();
    const entry: HostStatusView =
      status === 'checking'
        ? { id: target.id, alias, ok: false, status, durationMs, message, checkedAt }
        : { id: target.id, alias, ok, status, durationMs, message, checkedAt };
    this.hostStatusById.set(this.hostStatusKey(target), entry);
    this.render('hostStatus:single-update');
  }

  private applyConnectionTestStatus(host: SshHostEntry, result: RemoteRunResult): void {
    const durationMs = result.steps.reduce((sum, step) => sum + (step.durationMs || 0), 0);
    const message = result.ok
      ? '접속 가능'
      : result.knownHostIssue
        ? `known_hosts 충돌: ${result.knownHostIssue.host || result.hostAlias}`
        : '접속 실패';
    this.setHostConnectionStatus(host, result.ok ? 'online' : 'offline', result.ok, message, durationMs);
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
    const selected = this.globalMacros.find((macro) => macro.id === this.selectedMacroId) || this.globalMacros[0];
    if (selected) {
      this.selectedMacroId = selected.id;
      this.macroDraft = this.cloneMacro(selected);
      this.render('selectFirstMacro:selected');
      return;
    }

    this.selectedMacroId = 'new';
    this.macroDraft = this.emptyMacro('global');
    this.render('selectFirstMacro:empty');
  }

  private selectFirstHostMacro(): void {
    const alias = this.selectedHostAlias;
    const selected = this.selectedHostMacros.find((macro) => macro.id === this.selectedHostMacroId) || this.selectedHostMacros[0];
    if (selected) {
      this.selectedHostMacroId = selected.id;
      this.hostMacroDraft = this.cloneMacro(selected);
      this.render('selectFirstHostMacro:selected');
      return;
    }

    this.selectedHostMacroId = 'new';
    this.hostMacroDraft = this.emptyMacro('host', alias);
    this.render('selectFirstHostMacro:empty');
  }

  private closeDropdowns(): void {
    this.hostTagDropdownOpen = false;
    this.proxyJumpDropdownOpen = false;
    this.runMacroDropdownOpen = false;
    this.fileActionDropdownOpen = false;
    this.hostTagSearch = '';
    this.proxyJumpSearch = '';
    this.runMacroSearch = '';
  }

  private showCodexConfigModal(result: CodexConfigResult): void {
    this.codexConfigModal = {
      open: true,
      title: 'Codex 설정 완료',
      message: result.message,
      configPath: result.configPath,
      changed: result.changed,
    };
    this.render('codexConfig:modal-open');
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

  private resetRemoteFileState(): void {
    this.fileRemotePath = '/';
    this.fileEntries = [];
    this.fileLog = '파일 목록 조회 전입니다.';
    this.fileOperationStatus = '';
    this.fileOperationActive = false;
    this.fileContextMenu = { open: false, x: 0, y: 0, entry: null };
    this.selectedFilePaths = [];
    this.fileActionDropdownOpen = false;
    this.fileDragActive = false;
    this.remoteFileDragPath = '';
    this.remoteDropTargetPath = '';
    this.viewerTabs = [];
    this.activeViewerId = '';
    this.disposeViewerEditor();
  }

  private clearFileDragState(reason = 'files:drag-clear', includeRemoteSource = false): void {
    if (!this.fileDragActive && !this.remoteDropTargetPath && (!includeRemoteSource || !this.remoteFileDragPath)) {
      return;
    }
    this.fileDragActive = false;
    this.remoteDropTargetPath = '';
    if (includeRemoteSource) {
      this.remoteFileDragPath = '';
    }
    this.render(reason);
  }

  private loadRemoteFilesIfVisible(): void {
    if (this.workspaceMode !== 'hosts' || this.activePanel !== 'files' || this.busy || this.initializing) {
      return;
    }
    void this.loadRemoteFiles('/');
  }

  private applyRemoteKeyStatus(result: RemoteAuthorizedKeysResult): void {
    this.remoteKeyStatus = result;
    this.remoteAuthorizedKeys = result.remoteKeys;
    this.render('remoteKeyStatus:apply');
  }

  private applyRemoteFileList(result: RemoteFileListResult): void {
    this.fileRemotePath = this.normalizeRemoteFilePath(result.path || '/');
    this.fileEntries = result.entries || [];
    this.fileLog = `${result.message} (${this.fileEntries.length}개)`;
    this.fileContextMenu = { open: false, x: 0, y: 0, entry: null };
    this.selectedFilePaths = [];
    this.fileActionDropdownOpen = false;
    this.render('remoteFiles:apply');
  }

  private normalizeRemoteFilePath(remotePath: string): string {
    const raw = String(remotePath || '/').trim() || '/';
    const absolute = raw.startsWith('/') ? raw : `/${raw}`;
    const parts: string[] = [];
    absolute.split('/').forEach((part) => {
      if (!part || part === '.') {
        return;
      }
      if (part === '..') {
        parts.pop();
        return;
      }
      parts.push(part);
    });
    return `/${parts.join('/')}`;
  }

  private parentRemoteFilePath(remotePath: string): string {
    const normalized = this.normalizeRemoteFilePath(remotePath);
    if (normalized === '/') {
      return '/';
    }
    const parts = normalized.split('/').filter(Boolean);
    parts.pop();
    return `/${parts.join('/')}`;
  }

  private remoteJoin(basePath: string, name: string): string {
    const base = this.normalizeRemoteFilePath(basePath);
    return this.normalizeRemoteFilePath(`${base === '/' ? '' : base}/${name}`);
  }

  private renderMarkdown(source: string): string {
    const lines = String(source || '').replace(/\r\n/g, '\n').split('\n');
    const html: string[] = [];
    let index = 0;
    let inCode = false;
    let codeBuffer: string[] = [];
    let codeLanguage = '';

    const flushParagraph = (paragraph: string[]) => {
      if (paragraph.length === 0) {
        return;
      }
      html.push(`<p>${this.renderMarkdownInline(paragraph.join(' '))}</p>`);
      paragraph.length = 0;
    };

    const paragraph: string[] = [];
    while (index < lines.length) {
      const line = lines[index];
      const fence = line.match(/^```(\S*)\s*$/);
      if (fence) {
        if (inCode) {
          html.push(`<pre><code class="language-${this.escapeHtml(codeLanguage)}">${this.escapeHtml(codeBuffer.join('\n'))}</code></pre>`);
          codeBuffer = [];
          codeLanguage = '';
          inCode = false;
        } else {
          flushParagraph(paragraph);
          inCode = true;
          codeLanguage = fence[1] || '';
        }
        index += 1;
        continue;
      }

      if (inCode) {
        codeBuffer.push(line);
        index += 1;
        continue;
      }

      if (!line.trim()) {
        flushParagraph(paragraph);
        index += 1;
        continue;
      }

      const heading = line.match(/^(#{1,6})\s+(.+)$/);
      if (heading) {
        flushParagraph(paragraph);
        const level = heading[1].length;
        html.push(`<h${level}>${this.renderMarkdownInline(heading[2])}</h${level}>`);
        index += 1;
        continue;
      }

      if (/^\s*---+\s*$/.test(line)) {
        flushParagraph(paragraph);
        html.push('<hr>');
        index += 1;
        continue;
      }

      const quote = line.match(/^>\s?(.*)$/);
      if (quote) {
        flushParagraph(paragraph);
        const quotes: string[] = [];
        while (index < lines.length) {
          const next = lines[index].match(/^>\s?(.*)$/);
          if (!next) {
            break;
          }
          quotes.push(next[1]);
          index += 1;
        }
        html.push(`<blockquote><p>${this.renderMarkdownInline(quotes.join(' '))}</p></blockquote>`);
        continue;
      }

      const unordered = line.match(/^\s*[-*+]\s+(.+)$/);
      if (unordered) {
        flushParagraph(paragraph);
        const items: string[] = [];
        while (index < lines.length) {
          const next = lines[index].match(/^\s*[-*+]\s+(.+)$/);
          if (!next) {
            break;
          }
          items.push(`<li>${this.renderMarkdownInline(next[1])}</li>`);
          index += 1;
        }
        html.push(`<ul>${items.join('')}</ul>`);
        continue;
      }

      const ordered = line.match(/^\s*\d+\.\s+(.+)$/);
      if (ordered) {
        flushParagraph(paragraph);
        const items: string[] = [];
        while (index < lines.length) {
          const next = lines[index].match(/^\s*\d+\.\s+(.+)$/);
          if (!next) {
            break;
          }
          items.push(`<li>${this.renderMarkdownInline(next[1])}</li>`);
          index += 1;
        }
        html.push(`<ol>${items.join('')}</ol>`);
        continue;
      }

      paragraph.push(line.trim());
      index += 1;
    }

    if (inCode) {
      html.push(`<pre><code class="language-${this.escapeHtml(codeLanguage)}">${this.escapeHtml(codeBuffer.join('\n'))}</code></pre>`);
    }
    flushParagraph(paragraph);
    return html.join('\n');
  }

  private renderMarkdownInline(value: string): string {
    let html = this.escapeHtml(value);
    html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    html = html.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_match, label: string, url: string) => {
      const safeUrl = /^(https?:\/\/|\.{0,2}\/|#)/i.test(url) ? url : '#';
      return `<a href="${this.escapeHtml(safeUrl)}">${label}</a>`;
    });
    return html;
  }

  private escapeHtml(value: string): string {
    return String(value || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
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
    state.knownHostIssue = null;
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
    state.knownHostIssue = result.knownHostIssue || null;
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
      knownHostIssue: null,
    };
    this.executionStates.set(key, state);
    return state;
  }

  private isExecutionRunning(alias: string): boolean {
    return this.getExecutionState(alias).summary?.status === 'running';
  }

  private handleRunEvent(event: RemoteRunEvent): void {
    if (!event.hostAlias || !event.runId) {
      return;
    }

    const state = this.getExecutionState(event.hostAlias);
    if (event.type === 'start') {
      state.activeRunId = event.runId;
      state.streamKind = '';
      state.knownHostIssue = null;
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
        state.knownHostIssue = event.result?.knownHostIssue || null;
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
        state.knownHostIssue = null;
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

  private writeFileTransferLog(title: string, result: RemoteFileTransferResult): void {
    const lines = [
      `# ${title}`,
      `status: ${result.ok ? 'ok' : result.canceled ? 'canceled' : 'failed'}`,
      `host: ${result.hostAlias}`,
      `remote: ${result.remotePath}`,
      result.targetPath ? `target: ${result.targetPath}` : '',
      result.localPath ? `local: ${result.localPath}` : '',
      result.localPaths?.length ? `local paths:\n${result.localPaths.map((item) => `- ${item}`).join('\n')}` : '',
      result.transferred?.length ? `transferred:\n${result.transferred.map((item) => `- ${item}`).join('\n')}` : '',
      '',
      result.message,
    ].filter((line) => line !== '');

    this.fileLog = lines.join('\n');
    this.setFileOperationStatus(result.message, false);
    this.render('fileTransferLog:write');
  }

  private setFileOperationStatus(message: string, active: boolean): void {
    this.fileOperationStatus = message;
    this.fileOperationActive = active;
    this.render('fileOperation:status');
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
    if (!this.isMacroEditorVisible()) {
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
    if (!this.isMacroEditorVisible()) {
      this.disposeMacroEditor();
      return;
    }

    const host = this.macroScriptEditorHost?.nativeElement;
    if (!host) {
      return;
    }

    const monaco = await this.loadMonaco();
    if (!this.isMacroEditorVisible() || this.macroScriptEditorHost?.nativeElement !== host) {
      return;
    }

    if (this.macroEditor && this.macroEditorHostElement !== host) {
      this.disposeMacroEditor();
    }

    if (!this.macroEditorModel || this.macroEditorModel.isDisposed()) {
      this.macroEditorModel = monaco.editor.createModel(this.activeMacroEditorDraft().script || '', 'shell');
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
      this.macroEditorHostElement = host;
      this.macroEditorChangeDisposable = editor.onDidChangeModelContent(() => {
        if (this.macroEditorValueSyncing) {
          return;
        }
        const nextScript = this.macroEditor?.getValue() || '';
        const draft = this.activeMacroEditorDraft();
        if (draft.script !== nextScript) {
          draft.script = nextScript;
        }
      });
      this.macroEditorResizeObserver = new ResizeObserver(() => this.scheduleMacroEditorLayout());
      this.macroEditorResizeObserver.observe(host);
    }

    this.syncMacroEditorValue();
    this.layoutMacroEditor();
    this.scheduleMacroEditorLayout();
  }

  private async loadMonaco(): Promise<MonacoApi> {
    if (this.monacoApi) {
      return this.monacoApi;
    }

    this.configureMonacoWorkers();
    const monaco = await import('monaco-editor/esm/vs/editor/editor.api.js');
    this.registerShellLanguage(monaco);
    this.registerBasicMonacoLanguages(monaco);
    this.monacoApi = monaco;
    return monaco;
  }

  private registerBasicMonacoLanguages(monaco: MonacoApi): void {
    const codeLikeLanguages = [
      'bat',
      'c',
      'clojure',
      'cpp',
      'csharp',
      'dockerfile',
      'go',
      'graphql',
      'hcl',
      'ini',
      'java',
      'javascript',
      'kotlin',
      'lua',
      'perl',
      'php',
      'powershell',
      'python',
      'ruby',
      'rust',
      'sql',
      'swift',
      'typescript',
      'yaml',
    ];
    codeLikeLanguages.forEach((id) => this.registerCodeLikeLanguage(monaco, id));
    ['css', 'less', 'scss'].forEach((id) => this.registerCssLikeLanguage(monaco, id));
    ['html', 'xml'].forEach((id) => this.registerMarkupLanguage(monaco, id));
    ['markdown', 'mdx'].forEach((id) => this.registerMarkdownLanguage(monaco, id));
    this.registerJsonLanguage(monaco);
  }

  private ensureMonacoLanguage(monaco: MonacoApi, id: string): boolean {
    if (this.registeredMonacoLanguages.has(id)) {
      return false;
    }
    if (!monaco.languages.getLanguages().some((language) => language.id === id)) {
      monaco.languages.register({ id });
    }
    return true;
  }

  private registerCodeLikeLanguage(monaco: MonacoApi, id: string): void {
    if (!this.ensureMonacoLanguage(monaco, id)) {
      return;
    }
    monaco.languages.setMonarchTokensProvider(id, {
      defaultToken: '',
      tokenizer: {
        root: [
          [/\/\/.*$/, 'comment'],
          [/#.*$/, 'comment'],
          [/\/\*/, 'comment', '@comment'],
          [/"([^"\\]|\\.)*$/, 'string.invalid'],
          [/"/, 'string', '@stringDouble'],
          [/'([^'\\]|\\.)*$/, 'string.invalid'],
          [/'/, 'string', '@stringSingle'],
          [/`/, 'string', '@stringBacktick'],
          [/\b(class|def|function|fn|const|let|var|if|else|elif|for|while|switch|case|return|break|continue|try|catch|finally|throw|import|from|export|async|await|public|private|protected|static|new|extends|implements|interface|type|struct|enum|package|module|use|match|select|where|and|or|not|in|is|true|false|null|None|nil)\b/, 'keyword'],
          [/\b(string|number|boolean|void|int|float|double|char|bool|object|any|unknown|never|Promise|Array|Map|Set)\b/, 'type.identifier'],
          [/\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b/, 'number'],
          [/[{}()[\]]/, '@brackets'],
        ],
        comment: [
          [/[^/*]+/, 'comment'],
          [/\*\//, 'comment', '@pop'],
          [/[/*]/, 'comment'],
        ],
        stringDouble: [
          [/[^\\"]+/, 'string'],
          [/\\./, 'string.escape'],
          [/"/, 'string', '@pop'],
        ],
        stringSingle: [
          [/[^\\']+/, 'string'],
          [/\\./, 'string.escape'],
          [/'/, 'string', '@pop'],
        ],
        stringBacktick: [
          [/[^\\`]+/, 'string'],
          [/\\./, 'string.escape'],
          [/`/, 'string', '@pop'],
        ],
      },
    });
    this.registeredMonacoLanguages.add(id);
  }

  private registerCssLikeLanguage(monaco: MonacoApi, id: string): void {
    if (!this.ensureMonacoLanguage(monaco, id)) {
      return;
    }
    monaco.languages.setMonarchTokensProvider(id, {
      defaultToken: '',
      tokenizer: {
        root: [
          [/\/\*/, 'comment', '@comment'],
          [/[.#]?[a-zA-Z_-][\w-]*(?=\s*\{)/, 'type.identifier'],
          [/[a-zA-Z-]+(?=\s*:)/, 'attribute.name'],
          [/#[0-9a-fA-F]{3,8}\b/, 'number.hex'],
          [/\b\d+(?:\.\d+)?(?:px|rem|em|%|vh|vw|s|ms)?\b/, 'number'],
          [/"([^"\\]|\\.)*"/, 'string'],
          [/'([^'\\]|\\.)*'/, 'string'],
          [/[{}()[\]:;,]/, '@brackets'],
        ],
        comment: [
          [/[^/*]+/, 'comment'],
          [/\*\//, 'comment', '@pop'],
          [/[/*]/, 'comment'],
        ],
      },
    });
    this.registeredMonacoLanguages.add(id);
  }

  private registerMarkupLanguage(monaco: MonacoApi, id: string): void {
    if (!this.ensureMonacoLanguage(monaco, id)) {
      return;
    }
    monaco.languages.setMonarchTokensProvider(id, {
      defaultToken: '',
      tokenizer: {
        root: [
          [/<!--/, 'comment', '@comment'],
          [/<\/?[a-zA-Z][\w:-]*/, 'tag', '@tag'],
          [/&\w+;/, 'string.escape'],
        ],
        comment: [
          [/[^-]+/, 'comment'],
          [/-->/, 'comment', '@pop'],
          [/-/, 'comment'],
        ],
        tag: [
          [/[a-zA-Z_:][\w:.-]*(?=\=)/, 'attribute.name'],
          [/=/, 'delimiter'],
          [/"[^"]*"/, 'string'],
          [/'[^']*'/, 'string'],
          [/\/?>/, 'tag', '@pop'],
          [/\s+/, 'white'],
        ],
      },
    });
    this.registeredMonacoLanguages.add(id);
  }

  private registerMarkdownLanguage(monaco: MonacoApi, id: string): void {
    if (!this.ensureMonacoLanguage(monaco, id)) {
      return;
    }
    monaco.languages.setMonarchTokensProvider(id, {
      defaultToken: '',
      tokenizer: {
        root: [
          [/^#{1,6}\s.*$/, 'keyword'],
          [/^>\s.*$/, 'comment'],
          [/^\s*[-*+]\s+/, 'delimiter'],
          [/`[^`]+`/, 'string'],
          [/\*\*[^*]+\*\*/, 'strong'],
          [/\[[^\]]+\]\([^)]+\)/, 'string.link'],
        ],
      },
    });
    this.registeredMonacoLanguages.add(id);
  }

  private registerShellLanguage(monaco: MonacoApi): void {
    if (this.registeredMonacoLanguages.has('shell')) {
      return;
    }

    if (!monaco.languages.getLanguages().some((language) => language.id === 'shell')) {
      monaco.languages.register({
        id: 'shell',
        aliases: ['Shell Script', 'bash', 'sh'],
        extensions: ['.sh', '.bash'],
      });
    }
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
    this.registeredMonacoLanguages.add('shell');
  }

  private registerJsonLanguage(monaco: MonacoApi): void {
    if (this.registeredMonacoLanguages.has('json')) {
      return;
    }
    if (!monaco.languages.getLanguages().some((language) => language.id === 'json')) {
      monaco.languages.register({ id: 'json' });
    }
    monaco.languages.setMonarchTokensProvider('json', {
      defaultToken: '',
      tokenizer: {
        root: [
          [/"(?:[^"\\]|\\.)*"\s*(?=:)/, 'key'],
          [/"(?:[^"\\]|\\.)*"/, 'string'],
          [/\b(true|false|null)\b/, 'keyword'],
          [/-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/, 'number'],
          [/[{}[\],:]/, 'delimiter'],
        ],
      },
    });
    this.registeredMonacoLanguages.add('json');
  }

  private isMacroEditorVisible(): boolean {
    return (
      (this.workspaceMode === 'settings' && this.activeSettingsPanel === 'macros') ||
      (this.workspaceMode === 'hosts' && this.activePanel === 'macros')
    );
  }

  private activeMacroEditorDraft(): MacroDefinition {
    return this.workspaceMode === 'hosts' && this.activePanel === 'macros' ? this.hostMacroDraft : this.macroDraft;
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

    const nextScript = this.activeMacroEditorDraft().script || '';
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
    this.macroEditorHostElement = null;
    this.macroEditorSyncQueued = false;
    this.macroEditorValueSyncing = false;
  }

  private scheduleViewerEditorSync(): void {
    if (this.workspaceMode !== 'hosts' || this.activePanel !== 'files' || this.activeViewer?.kind !== 'editor') {
      this.disposeViewerEditor();
      return;
    }

    if (this.viewerEditorSyncQueued) {
      return;
    }

    this.viewerEditorSyncQueued = true;
    window.setTimeout(() => {
      this.viewerEditorSyncQueued = false;
      void this.ensureViewerEditor();
    }, 0);
  }

  private async ensureViewerEditor(): Promise<void> {
    const tab = this.activeViewer;
    if (this.workspaceMode !== 'hosts' || this.activePanel !== 'files' || tab?.kind !== 'editor') {
      this.disposeViewerEditor();
      return;
    }

    const host = this.viewerEditorHost?.nativeElement;
    if (!host) {
      return;
    }

    const monaco = await this.loadMonaco();
    const currentTab = this.activeViewer;
    if (
      this.workspaceMode !== 'hosts' ||
      this.activePanel !== 'files' ||
      currentTab?.id !== tab.id ||
      currentTab.kind !== 'editor' ||
      this.viewerEditorHost?.nativeElement !== host
    ) {
      return;
    }

    if (this.viewerEditorTabId && this.viewerEditorTabId !== tab.id) {
      this.disposeViewerEditor();
    }

    if (!this.viewerEditorModel || this.viewerEditorModel.isDisposed()) {
      this.viewerEditorModel = monaco.editor.createModel(tab.content || '', tab.language || 'plaintext');
      this.viewerEditorTabId = tab.id;
    }

    if (!this.viewerEditor) {
      const editor = monaco.editor.create(host, {
        model: this.viewerEditorModel,
        theme: 'vs',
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
      this.viewerEditor = editor;
      this.viewerEditorChangeDisposable = editor.onDidChangeModelContent(() => {
        if (this.viewerEditorValueSyncing) {
          return;
        }
        const editingTab = this.viewerTabs.find((item) => item.id === this.viewerEditorTabId);
        if (!editingTab) {
          return;
        }
        const nextContent = this.viewerEditor?.getValue() || '';
        editingTab.content = nextContent;
        editingTab.dirty = nextContent !== editingTab.originalContent;
        this.queueRender();
      });
      this.viewerEditorResizeObserver = new ResizeObserver(() => this.scheduleViewerEditorLayout());
      this.viewerEditorResizeObserver.observe(host);
    }

    this.syncViewerEditorValue(tab);
    this.layoutViewerEditor();
    this.scheduleViewerEditorLayout();
  }

  private syncViewerEditorValue(tab: FileViewerTab): void {
    if (!this.viewerEditor || !this.viewerEditorModel) {
      return;
    }

    const monaco = this.monacoApi;
    if (monaco) {
      monaco.editor.setModelLanguage(this.viewerEditorModel, tab.language || 'plaintext');
    }

    const nextContent = tab.content || '';
    if (this.viewerEditor.getValue() === nextContent) {
      return;
    }

    const position = this.viewerEditor.getPosition();
    this.viewerEditorValueSyncing = true;
    this.viewerEditor.setValue(nextContent);
    this.viewerEditorValueSyncing = false;
    if (position) {
      this.viewerEditor.setPosition(position);
    }
  }

  private layoutViewerEditor(): void {
    const element = this.viewerEditorHost?.nativeElement;
    if (!this.viewerEditor || !element) {
      return;
    }

    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      this.scheduleViewerEditorLayout();
      return;
    }

    this.viewerEditor.layout({
      width: Math.max(320, Math.floor(rect.width)),
      height: Math.max(256, Math.floor(rect.height)),
    });
  }

  private scheduleViewerEditorLayout(): void {
    if (!this.viewerEditor) {
      return;
    }

    if (this.viewerEditorLayoutFrame) {
      cancelAnimationFrame(this.viewerEditorLayoutFrame);
    }

    this.viewerEditorLayoutFrame = requestAnimationFrame(() => {
      this.viewerEditorLayoutFrame = 0;
      this.layoutViewerEditor();

      window.clearTimeout(this.viewerEditorLayoutTimeout);
      this.viewerEditorLayoutTimeout = window.setTimeout(() => this.layoutViewerEditor(), 80);
    });
  }

  private disposeViewerEditor(): void {
    if (this.viewerEditorLayoutFrame) {
      cancelAnimationFrame(this.viewerEditorLayoutFrame);
      this.viewerEditorLayoutFrame = 0;
    }
    window.clearTimeout(this.viewerEditorLayoutTimeout);
    this.viewerEditorLayoutTimeout = 0;
    this.viewerEditorResizeObserver?.disconnect();
    this.viewerEditorResizeObserver = null;
    this.viewerEditorChangeDisposable?.dispose();
    this.viewerEditorChangeDisposable = null;
    this.viewerEditor?.dispose();
    this.viewerEditor = null;
    this.viewerEditorModel?.dispose();
    this.viewerEditorModel = null;
    this.viewerEditorTabId = '';
    this.viewerEditorSyncQueued = false;
    this.viewerEditorValueSyncing = false;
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
    this.scheduleViewerEditorSync();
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

  private emptyMacro(scope: 'global' | 'host' = 'global', hostAlias = ''): MacroDefinition {
    return {
      id: this.newId('macro'),
      scope,
      hostAlias: scope === 'host' ? hostAlias : '',
      name: '',
      description: '',
      script: '#!/usr/bin/env bash\nset -e\n',
      uploads: [],
      isDefault: false,
    };
  }

  private cloneHost(host: SshHostEntry): SshHostEntry {
    return { ...host, tags: this.normalizeTags(host.tags || []) };
  }

  private cloneMacro(macro: MacroDefinition): MacroDefinition {
    return {
      ...macro,
      scope: macro.scope === 'host' ? 'host' : 'global',
      hostAlias: macro.scope === 'host' ? macro.hostAlias || '' : '',
      uploads: (macro.uploads || []).map((upload) => ({ ...upload })),
    };
  }

  private isGlobalMacro(macro: MacroDefinition): boolean {
    return macro.scope !== 'host';
  }

  private isHostMacroForAlias(macro: MacroDefinition, alias: string): boolean {
    return macro.scope === 'host' && this.hostStatusKeyFromAlias(macro.hostAlias || '') === this.hostStatusKeyFromAlias(alias);
  }

  private newId(prefix: string): string {
    return `${prefix}-${globalThis.crypto?.randomUUID?.() || Date.now().toString(36)}`;
  }

  private normalizeTags(tags: string[]): string[] {
    return [...new Set((tags || []).map((tag) => tag.trim()).filter(Boolean))];
  }
}

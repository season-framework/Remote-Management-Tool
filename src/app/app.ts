import { CommonModule } from '@angular/common';
import { ApplicationRef, ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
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
  Terminal,
  Trash2,
  X,
} from 'lucide-angular';
import { LucideAngularModule } from 'lucide-angular';
import type {
  MacroDefinition,
  MacroUpload,
  RemoteAuthorizedKeyEntry,
  RemoteAuthorizedKeysResult,
  RemoteRunResult,
  SshConfigState,
  SshHostEntry,
  SshKeyStatus,
  SshManagerApi,
} from './ssh-api.types';

type Panel = 'host' | 'execute' | 'pubkey';
type WorkspaceMode = 'hosts' | 'settings';
type SettingsPanel = 'keys' | 'macros';

@Component({
  selector: 'app-root',
  imports: [CommonModule, FormsModule, LucideAngularModule],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App implements OnInit {
  protected readonly icons = {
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
    terminal: Terminal,
    trash: Trash2,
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
  protected proxyJumpSearch = '';
  protected proxyJumpDropdownOpen = false;
  protected runMacroSearch = '';
  protected runMacroDropdownOpen = false;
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
  protected executionLog = '아직 실행된 작업이 없습니다.';
  protected remoteAuthorizedKeys: RemoteAuthorizedKeyEntry[] = [];
  protected remoteKeyStatus: RemoteAuthorizedKeysResult | null = null;
  protected remoteKeyLog = '등록 상태 확인 전입니다.';

  private renderQueued = false;
  private renderTimeout = 0;

  constructor(
    private readonly appRef: ApplicationRef,
    private readonly cdr: ChangeDetectorRef,
  ) {}

  async ngOnInit(): Promise<void> {
    this.keyComment = `remote-mgmt@${globalThis.location.hostname || 'local'}`;
    await this.refreshAll();
  }

  protected get selectedHost(): SshHostEntry | undefined {
    return this.hosts.find((host) => host.id === this.selectedHostId);
  }

  protected get filteredHosts(): SshHostEntry[] {
    const query = this.hostSearch.trim().toLowerCase();
    if (!query) {
      return this.hosts;
    }

    return this.hosts.filter((host) =>
      [host.hostPatterns, host.alias, host.hostName, host.user, host.port, host.identityFile, host.proxyJump]
        .join(' ')
        .toLowerCase()
        .includes(query),
    );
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

  protected async refreshAll(): Promise<void> {
    this.startupError = '';
    this.render('refreshAll:reset-error');
    await this.withBusy(async () => {
      await Promise.all([this.loadConfig(), this.loadKeyStatus(), this.loadMacros()]);
    }, '새로고침 완료');
    this.initializing = false;
    this.render('refreshAll:done');
  }

  protected selectHost(host: SshHostEntry): void {
    this.selectedHostId = host.id;
    this.editingHost = this.cloneHost(host);
    this.selectedRunMacroId = '';
    this.resetRemoteKeyState();
    this.closeDropdowns();
    this.render('selectHost');
  }

  protected newHost(): void {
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
    this.closeDropdowns();
    this.render('newHost');
  }

  protected async saveHost(): Promise<void> {
    const draft = this.cloneHost(this.editingHost);
    draft.hostPatterns = draft.hostPatterns.trim();
    draft.alias = draft.hostPatterns.split(/\s+/)[0] || draft.alias.trim();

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

    await this.withBusy(async () => {
      this.runningLabel = `접속 테스트 실행 중: ${alias}`;
      this.appendPendingLog(`Connection test: ${alias}`);
      this.render('testConnection:pending');
      const result = await this.api.testConnection({
        hostAlias: alias,
        host,
        password: this.hostPassword,
      });
      this.appendRunResult(`Connection test: ${alias}`, result);
      this.activePanel = 'execute';
      this.render('testConnection:result');
      if (!result.ok) {
        throw new Error('접속 테스트가 실패했습니다. 로그를 확인하세요.');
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

    await this.withBusy(async () => {
      this.runningLabel = `매크로 실행 중: ${alias}`;
      this.appendPendingLog(`Macro: ${this.selectedRunMacroId} @ ${alias}`);
      this.render('runMacro:pending');
      const result = await this.api.runMacro({
        hostAlias: alias,
        host,
        macroId: this.selectedRunMacroId,
        password: this.hostPassword,
      });
      this.appendRunResult(`Macro: ${result.macro?.name || this.selectedRunMacroId} @ ${alias}`, result);
      this.activePanel = 'execute';
      this.render('runMacro:result');
      if (!result.ok) {
        throw new Error('매크로 실행이 실패했습니다. 로그를 확인하세요.');
      }
    }, '매크로 실행 완료');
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
    this.selectedHostId = host.id;
    this.editingHost = this.cloneHost(host);
    this.resetRemoteKeyState();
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
  }

  protected openSettings(panel: SettingsPanel = this.activeSettingsPanel): void {
    this.workspaceMode = 'settings';
    this.activeSettingsPanel = panel;
    this.closeDropdowns();
    this.render('openSettings');
  }

  protected closeSettings(): void {
    this.workspaceMode = 'hosts';
    this.closeDropdowns();
    this.render('closeSettings');
  }

  protected setSettingsPanel(panel: SettingsPanel): void {
    this.activeSettingsPanel = panel;
    this.render('setSettingsPanel');
  }

  private async loadConfig(): Promise<void> {
    this.configState = await this.api.readConfig();
    this.hosts = this.configState.hosts;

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

  private async persistHosts(message: string, preferredHostPatterns = ''): Promise<void> {
    const selectedHostPatterns = preferredHostPatterns || this.selectedHost?.hostPatterns || '';
    await this.withBusy(async () => {
      this.configState = await this.api.saveConfig({
        rawPreamble: this.configState?.rawPreamble || '',
        rawTail: this.configState?.rawTail || '',
        hosts: this.hosts,
      });
      this.hosts = this.configState.hosts;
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
    this.proxyJumpDropdownOpen = false;
    this.runMacroDropdownOpen = false;
    this.proxyJumpSearch = '';
    this.runMacroSearch = '';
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
    this.executionLog = next;
    this.render('appendRunResult');
  }

  private appendPendingLog(title: string): void {
    const next = [`# ${title}`, 'status: running', `started: ${new Date().toLocaleString()}`, ''].join('\n');
    this.executionLog = next;
    this.render('appendPendingLog');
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
    return { ...host };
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
}

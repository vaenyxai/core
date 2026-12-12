; Vaenyx GUI installer (Inno Setup 6, free).
;
; What it does, in the user's language (English or Simplified Chinese):
;   1. Asks where to install (default C:\Vaenyx) and refuses cloud-synced or
;      over-long locations with the same plain-language explanations
;      scripts/Vaenyx-Setup.ps1 gives - the checks are ported from
;      Get-InstallPathWarning there and must stay in step with it.
;   2. Copies the tracked source tree (staged by Vaenyx-Stage-Payload.ps1 -
;      the exact same payload the zip download carries).
;   3. Runs the existing PowerShell setup (scripts/Vaenyx-Setup.ps1) in a
;      visible console: Node.js via winget with the official-MSI fallback,
;      npm ci, build, the userdata ACL lock, autostart registration, and the
;      direct first start. The installer is already elevated, so none of those
;      steps raises a second UAC prompt.
;   4. Finishes with "Vaenyx is running", an Open Vaenyx checkbox, and a note
;      that the desktop icon exists.
;
; Upgrades: separate IDs. The wizard restores the previous full directory.
; userdata\ and private\ are never in [Files], so user data, logs and
; sign-ins survive every reinstall untouched; the setup rerun re-locks the
; userdata ACL with the children-only /reset rule.
;
; Uninstall: appears in Add/Remove Programs, stops the server, removes the
; autostart task, and ASKS whether to keep userdata - keeping it is the
; default.
;
; Compile with scripts/installer/Vaenyx-Build-Installer.ps1, which stages the
; payloads and passes the defines below. Signing is a separate release gate.
#ifndef AppVersion
  #error Run scripts/installer/Vaenyx-Build-Installer.ps1 instead of compiling this file directly (it stages the payload and passes /DAppVersion)
#endif
#ifndef AppNumericVersion
  #error Missing /DAppNumericVersion (x.y.z, no suffix) - use Vaenyx-Build-Installer.ps1
#endif
#ifndef PayloadDir
  #error Missing /DPayloadDir - use Vaenyx-Build-Installer.ps1
#endif

[Setup]
; Never change this AppId: it is how Windows knows a later vaenyx-setup.exe is
; an upgrade of THIS install rather than a second program.
AppId={code:EditionId}
AppName=Vaenyx
AppVersion={#AppVersion}
AppVerName=Vaenyx {#AppVersion}
AppPublisher=Vaenyx
AppPublisherURL=https://vaenyx.ai
AppSupportURL=https://github.com/vaenyxai/core
VersionInfoVersion={#AppNumericVersion}
; SignPath's signing validates binary metadata: the product NAME is always
; plain "Vaenyx", and the product VERSION is the same release number the app,
; the zip and this installer all read from apps/server/src/config.ts — one
; source, never a hand-written second copy. The numeric slot only accepts
; x.y.z digits (a -dev suffix makes the compile itself fail), so the suffix
; lives in the TEXT slot — which is also the string Explorer and SignPath
; display as ProductVersion.
VersionInfoProductName=Vaenyx
VersionInfoProductVersion={#AppNumericVersion}
VersionInfoProductTextVersion={#AppVersion}
; Short path on the system drive, outside Program Files: setup builds the app
; in place with npm and keeps the live database under the same folder, and
; C:\Vaenyx dodges the cloud-sync, path-length and spaces traps the path
; checks below exist for.
DefaultDirName={sd}\Vaenyx
UsePreviousAppDir=no
UsePreviousLanguage=no
UsePreviousPrivileges=no
UsePreviousGroup=no
UsePreviousSetupType=no
UsePreviousTasks=no
UsePreviousUserInfo=no
DisableDirPage=no
DirExistsWarning=no
DisableProgramGroupPage=yes
; Language -> install folder -> install -> finished. No ready page: the only
; decision is the folder, and the button on that page already says Install.
DisableReadyPage=yes
; Elevate once here; every later step (winget, schtasks, the ACL lock) rides
; on this single UAC approval.
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputBaseFilename=vaenyx-setup
OutputDir=..\..\release
SetupIconFile=vaenyx.ico
UninstallDisplayName={code:EditionName}
UninstallDisplayIcon={app}\vaenyx.ico
WizardStyle=modern
; Room for the component ticks to share the install-location page. Measured:
; at 120% the page is 861x515 and everything ends at 451, so 64px spare.
WizardSizePercent=120
SetupMutex=VaenyxSetupMutex
Compression=lzma2/max
SolidCompression=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
; Simplified Chinese is the official translation from the Inno Setup source
; repository (jrsoftware/issrc, Files/Languages/Unofficial), vendored next to
; this script because the installed compiler does not ship it.
Name: "chinesesimplified"; MessagesFile: "ChineseSimplified.isl"

[Files]
Source: "{#PayloadDir}\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion; Check: IsFull
Source: "{#LiteDir}\*"; DestDir: "{app}\versions\{#AppVersion}"; Flags: recursesubdirs createallsubdirs ignoreversion; Check: IsLite
Source: "{#RuntimeDir}\*"; DestDir: "{app}\runtime"; Flags: ignoreversion; Check: IsLite
Source: "vaenyx.ico"; DestDir: "{app}"; Flags: ignoreversion

[Dirs]
Name: "{app}\tools"; Check: IsLite

[UninstallDelete]
Type: files; Name: "{app}\tools\codex.exe"; Check: IsLite
Type: dirifempty; Name: "{app}\tools"; Check: IsLite
Type: files; Name: "{app}\runtime\active.json"; Check: IsLite
Type: files; Name: "{app}\runtime\active.next"; Check: IsLite
Type: dirifempty; Name: "{app}\runtime"; Check: IsLite

[Icons]
; Both icons do exactly what the desktop shortcut promises: run
; Vaenyx-Start.cmd in a visible window - clear the stop sentinel, start the
; server if nothing answers, open the browser at localhost:3000. One
; behaviour, one launcher, nothing hidden.
Name: "{commondesktop}\Vaenyx"; Filename: "{app}\Vaenyx-Start.cmd"; WorkingDir: "{app}"; IconFilename: "{app}\vaenyx.ico"; Comment: "{cm:ShortcutComment}"; Check: IsFull
Name: "{commonprograms}\Vaenyx"; Filename: "{app}\Vaenyx-Start.cmd"; WorkingDir: "{app}"; IconFilename: "{app}\vaenyx.ico"; Comment: "{cm:ShortcutComment}"; Check: IsFull
Name: "{commondesktop}\Vaenyx Lite"; Filename: "{app}\runtime\node.exe"; Parameters: """{app}\runtime\lite-manager.mjs"" launch"; WorkingDir: "{app}"; IconFilename: "{app}\vaenyx.ico"; Check: IsLite
Name: "{commonprograms}\Vaenyx Lite\Vaenyx Lite"; Filename: "{app}\runtime\node.exe"; Parameters: """{app}\runtime\lite-manager.mjs"" launch"; WorkingDir: "{app}"; IconFilename: "{app}\vaenyx.ico"; Check: IsLite
Name: "{commonprograms}\Vaenyx Lite\{cm:LiteUpdate}"; Filename: "{app}\runtime\node.exe"; Parameters: """{app}\runtime\lite-manager.mjs"" update"; WorkingDir: "{app}"; IconFilename: "{app}\vaenyx.ico"; Check: IsLite
Name: "{commonprograms}\Vaenyx Lite\{cm:LiteRollback}"; Filename: "{app}\runtime\node.exe"; Parameters: """{app}\runtime\lite-manager.mjs"" rollback"; WorkingDir: "{app}"; IconFilename: "{app}\vaenyx.ico"; Check: IsLite
Name: "{commonprograms}\Vaenyx Lite\{cm:LiteFull}"; Filename: "{app}\runtime\node.exe"; Parameters: """{app}\runtime\lite-manager.mjs"" full"; WorkingDir: "{app}"; IconFilename: "{app}\vaenyx.ico"; Check: IsLite

[Run]
; The finish-page checkbox, checked by default. Vaenyx is already running at
; this point (the setup step started it), so Vaenyx-Start just opens the
; browser - same behaviour as the desktop icon, on purpose.
Filename: "{app}\Vaenyx-Start.cmd"; Description: "{cm:OpenVaenyx}"; Flags: postinstall nowait shellexec skipifsilent; Check: SetupStepSucceeded
Filename: "{app}\runtime\node.exe"; Parameters: """{app}\runtime\lite-manager.mjs"" launch"; Description: "{cm:OpenLite}"; Flags: postinstall nowait runasoriginaluser skipifsilent; Check: LiteReady

[CustomMessages]
english.Edition=Choose Your Edition
chinesesimplified.Edition=选择适合你的版本
english.EditionNote=You can install both editions separately. Their settings stay separate.
chinesesimplified.EditionNote=两个版本可以分别安装，各自保留设置。
english.FullChoice=Vaenyx    Personal assistant, chat, tasks and app connections
chinesesimplified.FullChoice=完整版    个人助手、对话、任务和应用连接
english.LiteChoice=Vaenyx Lite    Connect your apps to AI with a local connector
chinesesimplified.LiteChoice=轻量版    只需把其他应用接入你的 AI
english.LiteNote=Lite includes its own Node.js runtime and checks GitHub for updates when opened. Installation always needs your approval.
chinesesimplified.LiteNote=Lite 自带运行环境，打开时会向 GitHub 检查更新。安装更新前始终征求你的同意。
english.LiteUpdate=Check for Updates
chinesesimplified.LiteUpdate=检查更新
english.LiteRollback=Restore Previous Lite Version
chinesesimplified.LiteRollback=恢复上一版 Lite
english.LiteFull=Install Full Vaenyx
chinesesimplified.LiteFull=安装 Vaenyx 完整版
english.OpenLite=Open Vaenyx Lite
chinesesimplified.OpenLite=打开 Vaenyx Lite
english.LiteDone=Vaenyx Lite passed its startup check. Open it from the desktop. Close the Lite console to stop it.
chinesesimplified.LiteDone=Vaenyx Lite 已通过启动检查。点击桌面图标即可打开，关闭 Lite 窗口即可停止。
english.LiteFailed=Lite did not pass its startup check. Close Lite and run Setup again.
english.LiteCodexFailed=The optional ChatGPT component could not be installed and verified. Check your network and run Setup again.
english.LiteDownloading=Downloading and verifying the optional ChatGPT component. This may take a few minutes...
chinesesimplified.LiteDownloading=正在下载并验证可选的 ChatGPT 组件，可能需要几分钟…
english.LiteActivating=Preparing Vaenyx Lite...
chinesesimplified.LiteActivating=正在准备 Vaenyx Lite…
chinesesimplified.LiteCodexFailed=未能安装并验证可选的 ChatGPT 组件。请检查网络并重新运行安装程序。
chinesesimplified.LiteFailed=Lite 未通过启动检查。请关闭 Lite 窗口后重装。
english.WrongEdition=Choose a separate folder for each edition.
chinesesimplified.WrongEdition=请将两个版本分别安装在不同文件夹中。
; Five sentences, one per tick — no sizes, no notes, no heading (Oskar,
; 2026-08-09: the picker is five choices a person can read, not a spec sheet).
; Mirrored word for word in scripts/Vaenyx-Setup.ps1 ($Script:ComponentCopy)
; and held there by its self-test.
english.PickTail=Use Vaenyx on my phone (installs Tailscale)
chinesesimplified.PickTail=在手机上用 Vaenyx(装 Tailscale)
english.PickCodex=Use my ChatGPT subscription (installs Codex)
chinesesimplified.PickCodex=用我的 ChatGPT 订阅(装 Codex)
english.PickClaude=Use my Claude subscription (installs Claude Code)
chinesesimplified.PickClaude=用我的 Claude 订阅(装 Claude Code)
english.PickVoiceZh=Offline Chinese voice (speaks without the internet)
chinesesimplified.PickVoiceZh=中文离线语音(不联网也能说话)
english.PickVoiceEn=Offline English voice (speaks without the internet)
chinesesimplified.PickVoiceEn=英文离线语音(不联网也能说话)
english.PickFolder=Vaenyx goes here. Press Browse to put it somewhere else.
chinesesimplified.PickFolder=Vaenyx 会装到这里。想换位置就点 Browse。
english.PickInstalled=already installed
chinesesimplified.PickInstalled=已安装
english.NoRoom=There is not enough free space on drive %1.%n%nVaenyx needs about %2 MB there and %3 MB is free.%n%nFree some space, or choose a folder on another drive.
chinesesimplified.NoRoom=%1 盘的可用空间不够。%n%nVaenyx 大约需要 %2 MB,该盘只剩 %3 MB。%n%n请清出一些空间,或把安装位置改到别的盘。
english.NoRoomCache=Windows needs room on drive %1 to unpack the downloads, even though Vaenyx is installed elsewhere.%n%nAbout %2 MB is needed there and %3 MB is free.
chinesesimplified.NoRoomCache=即使 Vaenyx 装在别的盘,Windows 仍需要 %1 盘的空间来解包下载的组件。%n%n该盘大约需要 %2 MB,现在只剩 %3 MB。
english.ShortcutComment=Open Vaenyx (starts it first if it is not running)
chinesesimplified.ShortcutComment=打开 Vaenyx(未运行时会先启动)
english.OpenVaenyx=Open Vaenyx in the browser
chinesesimplified.OpenVaenyx=在浏览器中打开 Vaenyx
english.PathCloud=This folder is inside a cloud-synced drive (OneDrive/Dropbox/Google Drive).%nVaenyx keeps a live database here; cloud sync will corrupt it.%nPlease choose somewhere like C:\Vaenyx instead.
chinesesimplified.PathCloud=这个文件夹在云同步盘里(OneDrive/Dropbox/Google Drive)。%nVaenyx 会在这里放一个正在使用的数据库,云同步会把它弄坏。%n请改选 C:\Vaenyx 这类位置。
english.PathTooLong=This folder path is very long, which breaks the install on Windows.%nPlease choose somewhere short, like C:\Vaenyx.
chinesesimplified.PathTooLong=这个路径太长,Windows 上会导致安装失败。%n请改选短一点的位置,比如 C:\Vaenyx。
english.PathSpaces=This folder path contains spaces. It usually works, but C:\Vaenyx is safer.%n%nUse this location anyway?
chinesesimplified.PathSpaces=路径里有空格。通常没问题,但放在 C:\Vaenyx 更稳妥。%n%n仍然使用这个位置吗?
english.PreparingVaenyx=Preparing Vaenyx - downloading components and building. A window shows each step; this can take a few minutes...
chinesesimplified.PreparingVaenyx=正在准备 Vaenyx —— 下载组件并构建。会有窗口显示每一步,可能需要几分钟...
english.SetupFailed=The preparing step did not finish. Nothing is broken: the window that just closed said what to fix (usually the internet connection).%n%nFix it, then double-click Vaenyx-Setup.cmd in %1 to finish the install. The full log is at %2.
chinesesimplified.SetupFailed=准备步骤没有完成。不用担心:刚才的窗口里写明了要修什么(通常是网络问题)。%n%n修好后,双击 %1 里的 Vaenyx-Setup.cmd 即可完成安装。完整日志在 %2。
english.FinishedRunning=Vaenyx is installed and running.%n%nA Vaenyx icon is on your desktop - double-click it any time to open Vaenyx.
chinesesimplified.FinishedRunning=Vaenyx 已安装并正在运行。%n%n桌面上有一个 Vaenyx 图标 —— 随时双击即可打开 Vaenyx。
english.FinishedFailed=Vaenyx was copied, but the preparing step did not finish.%n%nFix what the setup window said (usually the internet connection), then double-click Vaenyx-Setup.cmd in the install folder to finish. A Vaenyx icon is on your desktop for afterwards.
chinesesimplified.FinishedFailed=Vaenyx 已复制完成,但准备步骤没有完成。%n%n按照安装窗口里的提示修复(通常是网络问题),然后双击安装文件夹里的 Vaenyx-Setup.cmd 完成安装。桌面上已放好 Vaenyx 图标,供之后使用。
english.KeepDataQuestion=Keep your Vaenyx data?%n%nYES keeps your chats, settings, backups, sign-ins and API keys (the userdata and private folders in %1), so installing Vaenyx there again later brings everything back.%n%nNO deletes all of it for good.
chinesesimplified.KeepDataQuestion=保留你的 Vaenyx 数据吗?%n%n「是」会把聊天、设置、备份、登录信息和 API key(%1 里的 userdata 和 private 两个文件夹)保留下来,以后再装 Vaenyx 一切照旧。%n%n「否」会把这些数据永久删除。
english.DataKept=Your data is still in %1 - the userdata folder, plus API keys in the private folder.%nInstall Vaenyx into the same folder any time to keep using it. To remove the data for good later, delete BOTH folders.
chinesesimplified.DataKept=你的数据仍保存在 %1 —— userdata 文件夹,以及 private 文件夹里的 API key。%n以后把 Vaenyx 装回同一文件夹即可继续使用。之后要彻底删除数据,这两个文件夹都要删。

[Code]
var
  // Set by the post-install setup run; the finish page and the Open Vaenyx
  // checkbox read it, so a failed preparation never pretends to have worked.
  SetupRanClean: Boolean;
  EditionPage: TInputOptionWizardPage;
  FullFolder: String;
  LiteChosen: Boolean;
  LiteExtras: TInputOptionWizardPage;

function IsLite(): Boolean;
begin
  Result := LiteChosen;
end;

function IsFull(): Boolean;
begin
  Result := not IsLite();
end;

function EditionName(Param: String): String;
begin
  if IsLite() then Result := 'Vaenyx Lite' else Result := 'Vaenyx';
end;

function EditionId(Param: String): String;
begin
  if IsLite() then Result := 'VaenyxLite'
  else Result := '{19467537-246D-4970-9F8B-C6C03E2904D7}';
end;

function LiteReady(): Boolean;
begin
  Result := IsLite() and SetupRanClean;
end;

function GetCustomSetupExitCode(): Integer;
begin
  if SetupRanClean then Result := 0 else Result := 4;
end;

function SetupStepSucceeded(): Boolean;
begin
  Result := IsFull() and SetupRanClean;
end;

// ---- What to download (the install-location page's upper half) ----
//
// It shares that page rather than having one of its own: five one-line ticks
// end well above where the page runs out, so a second page would only be a
// second Next to press.
//
// Nothing on the page says a size any more (Oskar, 2026-08-09) — but the
// sizes still EXIST, because the free-space checks below need them. They are
// measured, not estimated (2026-08-07): codex 247 MB on disk, the Claude
// component 297 MB, the Tailscale MSI 36.6 MB, the speech engine 21.4 MB and
// each voice 60.3 MB. Inno's own component sizing would read zero for every
// one of them - they are fetched after install, never packed into the exe.
var
  CbCodex, CbClaude, CbTail, CbVoiceZh, CbVoiceEn: TCheckBox;

function InstallLiteCodex(): Boolean;
begin
  Result := False;
  if IsLite() and (LiteExtras <> nil) then Result := LiteExtras.Values[0];
end;

function ComponentMb(Box: TCheckBox; Size: Integer): Integer;
begin
  if Box.Checked and Box.Enabled then Result := Size else Result := 0;
end;

// Megabytes that will come down the wire for the current ticks.
function DownloadMb(): Integer;
begin
  Result := ComponentMb(CbCodex, 247) + ComponentMb(CbClaude, 297)
    + ComponentMb(CbTail, 37)
    + ComponentMb(CbVoiceZh, 60) + ComponentMb(CbVoiceEn, 60);
  // The speech engine is shared by both voices, so it is counted ONCE and
  // never twice - which is why ticking a second language adds 60 and not 81.
  if (CbVoiceZh.Checked and CbVoiceZh.Enabled)
    or (CbVoiceEn.Checked and CbVoiceEn.Enabled) then
    Result := Result + 21;
end;

// The comma-separated list handed to Vaenyx-Setup.ps1. Nothing is downloaded
// by this installer: the list is written into userdata and Vaenyx fetches each
// one on its first boot, where the code for every one of them already lives
// and where a failure can be a sentence instead of a broken install.
function ChosenComponents(): String;
begin
  Result := '';
  if CbCodex.Checked and CbCodex.Enabled then Result := Result + ',codex';
  if CbClaude.Checked and CbClaude.Enabled then Result := Result + ',claude';
  if CbTail.Checked and CbTail.Enabled then Result := Result + ',tailscale';
  if CbVoiceZh.Checked and CbVoiceZh.Enabled then Result := Result + ',voice-zh';
  if CbVoiceEn.Checked and CbVoiceEn.Enabled then Result := Result + ',voice-en';
  Delete(Result, 1, 1);
end;

// Ported from Get-InstallPathWarning in scripts/Vaenyx-Setup.ps1 - the two
// scripts must refuse the same locations for the same reasons. A trailing
// backslash is appended so the last path segment is matched exactly too.
function PathIsCloudSynced(const Path: String): Boolean;
var
  Normalised: String;
begin
  Normalised := '\' + Lowercase(Path) + '\';
  StringChangeEx(Normalised, '/', '\', True);
  Result := (Pos('\onedrive\', Normalised) > 0)
    or (Pos('\dropbox\', Normalised) > 0)
    or (Pos('\google drive\', Normalised) > 0)
    or (Pos('\googledrive\', Normalised) > 0)
    or (Pos('\iclouddrive\', Normalised) > 0);
end;

function MakeComponentBox(Top: Integer; Caption: String): TCheckBox;
begin
  Result := TCheckBox.Create(WizardForm);
  Result.Parent := WizardForm.SelectDirPage;
  Result.Left := 0;
  Result.Top := Top;
  Result.Width := WizardForm.SelectDirPage.Width;
  // Tall rows, and the caption two sizes up from stock: the five lines ARE
  // the page, the room is there, and small print on this page has earned
  // three strikes from the Owner. The whole caption is the click target, so
  // the bigger row is also a bigger thing to hit.
  Result.Height := ScaleY(24);
  Result.Font.Size := WizardForm.Font.Size + 2;
  Result.Caption := Caption;
end;

procedure InitializeWizard;
var
  Y, Step: Integer;
  Previous, Edition: String;
begin
  Edition := Lowercase(ExpandConstant('{param:EDITION|}'));
  if (Edition <> '') and (Edition <> 'lite') and (Edition <> 'full') then
    RaiseException('Unknown Vaenyx edition.');
  FullFolder := WizardForm.DirEdit.Text;
  if (ExpandConstant('{param:DIR|}') = '') and
    RegQueryStringValue(HKLM, 'Software\Microsoft\Windows\CurrentVersion\Uninstall\{19467537-246D-4970-9F8B-C6C03E2904D7}_is1',
      'InstallLocation', Previous) and (Previous <> '') then
    FullFolder := RemoveBackslashUnlessRoot(Previous);
  EditionPage := CreateInputOptionPage(wpWelcome, CustomMessage('Edition'),
    CustomMessage('EditionNote'), CustomMessage('LiteNote'), True, False);
  EditionPage.Add(CustomMessage('FullChoice'));
  EditionPage.Add(CustomMessage('LiteChoice'));
  LiteExtras := CreateInputOptionPage(EditionPage.ID, 'Vaenyx Lite',
    CustomMessage('LiteChoice'), CustomMessage('LiteNote'), False, False);
  LiteExtras.Add(CustomMessage('PickCodex'));
  EditionPage.CheckListBox.Font.Size := WizardForm.Font.Size + 1;
  EditionPage.SelectedValueIndex := 0;
  if Edition = 'lite' then EditionPage.SelectedValueIndex := 1;
  LiteChosen := Edition = 'lite';
  WizardForm.DirEdit.Text := FullFolder;
  if IsLite() then WizardForm.DirEdit.Text := ExpandConstant('{autopf}\Vaenyx Lite');
  // The bold download total and the stock yellow folder icon both used to sit
  // above the ticks; the Owner struck both (2026-08-09). The page opens
  // straight with the five choices.
  WizardForm.SelectDirBitmapImage.Visible := False;

  Y := ScaleY(8);
  Step := ScaleY(34);
  // Tailscale first and ON by default: using Vaenyx from a phone is one of the
  // things it is FOR, it is the smallest of the five, and it is the only one
  // that is a capability rather than support for one particular provider. The
  // two subscriptions are OFF by default for the opposite reason - they are
  // 250 MB each and are of use only to somebody already paying for that
  // service, so leaving one off costs that person a single download later,
  // while ticking them by default would cost everybody else half a gigabyte.
  CbTail := MakeComponentBox(Y, CustomMessage('PickTail'));
  Y := Y + Step;
  CbCodex := MakeComponentBox(Y, CustomMessage('PickCodex'));
  Y := Y + Step;
  CbClaude := MakeComponentBox(Y, CustomMessage('PickClaude'));
  Y := Y + Step;
  CbVoiceZh := MakeComponentBox(Y, CustomMessage('PickVoiceZh'));
  Y := Y + Step;
  CbVoiceEn := MakeComponentBox(Y, CustomMessage('PickVoiceEn'));
  Y := Y + Step + ScaleY(10);

  CbTail.Checked := True;

  // The stock install-location controls move below the ticks.
  // One sentence about the folder, not three. The stock page says it in the
  // heading, then again in SelectDirLabel, then again in
  // SelectDirBrowseLabel — on a page whose top half is now the tick boxes.
  WizardForm.SelectDirLabel.Caption := CustomMessage('PickFolder');
  WizardForm.SelectDirLabel.Font.Size := WizardForm.Font.Size + 1;
  WizardForm.SelectDirBrowseLabel.Visible := False;
  WizardForm.DiskSpaceLabel.Font.Size := WizardForm.Font.Size + 1;
  WizardForm.SelectDirLabel.Top := Y;
  WizardForm.DirEdit.Top := Y + ScaleY(26);
  WizardForm.DirBrowseButton.Top := Y + ScaleY(24);
  WizardForm.DiskSpaceLabel.Top := Y + ScaleY(56);
end;

// An upgrade must not offer to download what this instance already has. Read
// it off the disk, never off a stored answer: the folder is the truth, and a
// userdata folder restored from a backup brings its components with it.
procedure MarkOne(Box: TCheckBox; const Path: String);
begin
  if DirExists(Path) or FileExists(Path) then begin
    Box.Checked := False;
    Box.Enabled := False;
    Box.Caption := Box.Caption + '   (' + CustomMessage('PickInstalled') + ')';
  end;
end;

procedure MarkAlreadyInstalled(const Dir: String);
begin
  MarkOne(CbCodex, Dir + '\userdata\tools\node_modules\@openai\codex');
  MarkOne(CbClaude, Dir + '\userdata\tools\node_modules\@anthropic-ai\claude-agent-sdk');
  MarkOne(CbVoiceZh, Dir + '\userdata\tts\voices\zh_CN-chaowen-medium.onnx');
  MarkOne(CbVoiceEn, Dir + '\userdata\tts\voices\en_US-amy-medium.onnx');
end;

// SPACE IS CHECKED ON TWO DRIVES, not one. The components are unpacked through
// npm and Windows temp, which live under the user profile - so a Vaenyx
// installed on D: can still fail for want of room on C:. And the space needed
// is not the download size: an npm install holds the archive and the unpacked
// copy at the same time, so the peak is roughly half again.
function DriveOf(const Path: String): String;
begin
  Result := Uppercase(Copy(Path, 1, 1));
end;

function FreeMbOn(const Path: String): Integer;
var
  FreeBytes, TotalBytes: Int64;
begin
  if GetSpaceOnDisk64(AddBackslash(DriveOf(Path) + ':'), FreeBytes, TotalBytes) then
    Result := FreeBytes / 1048576
  else
    Result := -1;
end;

function RoomIsEnough(const Dir: String): Boolean;
var
  NeedInstall, NeedCache, FreeThere: Integer;
  CachePath: String;
begin
  Result := True;
  // Vaenyx itself unpacks to about 120 MB, plus whatever was ticked, plus
  // headroom so the first run has somewhere to write.
  NeedInstall := 120 + DownloadMb() + 200;
  FreeThere := FreeMbOn(Dir);
  if (FreeThere >= 0) and (FreeThere < NeedInstall) then begin
    SuppressibleMsgBox(FmtMessage(CustomMessage('NoRoom'), [
      DriveOf(Dir), IntToStr(NeedInstall), IntToStr(FreeThere)]),
      mbError, MB_OK, IDOK);
    Result := False;
    exit;
  end;
  CachePath := ExpandConstant('{localappdata}');
  if DriveOf(CachePath) <> DriveOf(Dir) then begin
    NeedCache := DownloadMb() * 3 / 2;
    FreeThere := FreeMbOn(CachePath);
    if (NeedCache > 0) and (FreeThere >= 0) and (FreeThere < NeedCache) then begin
      SuppressibleMsgBox(FmtMessage(CustomMessage('NoRoomCache'), [
        DriveOf(CachePath), IntToStr(NeedCache), IntToStr(FreeThere)]),
        mbError, MB_OK, IDOK);
      Result := False;
    end;
  end;
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var
  Dir: String;
begin
  Result := True;
  if CurPageID = EditionPage.ID then begin
    LiteChosen := EditionPage.SelectedValueIndex = 1;
    if IsLite() then WizardForm.DirEdit.Text := ExpandConstant('{autopf}\Vaenyx Lite')
    else WizardForm.DirEdit.Text := FullFolder;
  end;
  if CurPageID = wpSelectDir then begin
    if IsLite() then exit;
    Dir := WizardForm.DirEdit.Text;
    if PathIsCloudSynced(Dir) then begin
      SuppressibleMsgBox(CustomMessage('PathCloud'), mbError, MB_OK, IDOK);
      Result := False;
    end else if Length(Dir) > 120 then begin
      SuppressibleMsgBox(CustomMessage('PathTooLong'), mbError, MB_OK, IDOK);
      Result := False;
    end else if Pos(' ', Dir) > 0 then begin
      // Spaces are a warning, not a refusal - same as the PowerShell setup.
      Result := SuppressibleMsgBox(CustomMessage('PathSpaces'), mbConfirmation,
        MB_YESNO, IDYES) = IDYES;
    end;
    if Result then Result := RoomIsEnough(Dir);
  end;
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := (PageID = wpSelectDir) and IsLite();
  if LiteExtras <> nil then
    if PageID = LiteExtras.ID then Result := IsFull();
end;

// On an upgrade, stop the running server BEFORE its files are overwritten.
// Vaenyx-Stop.ps1 also writes the stay-stopped sentinel, which keeps the
// SYSTEM watchdog from starting a half-upgraded build while npm is still
// working; the sentinel is cleared again after the setup step succeeds.
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  StopScript: String;
  ResultCode: Integer;
begin
  Result := '';
  if IsLite() then begin
    if (CompareText(ExpandConstant('{app}'), ExpandConstant('{autopf}\Vaenyx Lite')) <> 0)
      or FileExists(ExpandConstant('{app}\scripts\Vaenyx-Setup.ps1')) then
      Result := CustomMessage('WrongEdition');
    exit;
  end;
  if (CompareText(ExpandConstant('{app}'), ExpandConstant('{autopf}\Vaenyx Lite')) = 0)
    or FileExists(ExpandConstant('{app}\runtime\lite-manager.mjs')) then begin
    Result := CustomMessage('WrongEdition');
    exit;
  end;
  StopScript := ExpandConstant('{app}\scripts\Vaenyx-Stop.ps1');
  if FileExists(StopScript) then begin
    Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
      '-NoProfile -ExecutionPolicy Bypass -File "' + StopScript + '"',
      ExpandConstant('{app}'), SW_SHOW, ewWaitUntilTerminated, ResultCode);
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  LangCode: String;
  Params: String;
  ResultCode: Integer;
begin
  if CurStep = ssPostInstall then begin
    if IsLite() then begin
      if InstallLiteCodex() then begin
        WizardForm.StatusLabel.Caption := CustomMessage('LiteDownloading');
        if not Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
          '-NoProfile -ExecutionPolicy Bypass -File "' + ExpandConstant('{app}\runtime\Vaenyx-Get-LiteCodex.ps1') +
          '" -Tools "' + ExpandConstant('{app}\tools') + '"', ExpandConstant('{app}'),
          SW_HIDE, ewWaitUntilTerminated, ResultCode) or (ResultCode <> 0) then
          RaiseException(CustomMessage('LiteCodexFailed'));
      end;
      WizardForm.StatusLabel.Caption := CustomMessage('LiteActivating');
      SetupRanClean := Exec(ExpandConstant('{app}\runtime\node.exe'),
        '"' + ExpandConstant('{app}\runtime\lite-manager.mjs') + '" activate {#AppVersion}',
        ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, ResultCode)
        and (ResultCode = 0);
      if not SetupRanClean then RaiseException(CustomMessage('LiteFailed'));
      exit;
    end;
    WizardForm.StatusLabel.Caption := CustomMessage('PreparingVaenyx');
    if ActiveLanguage = 'chinesesimplified' then
      LangCode := 'zh'
    else
      LangCode := 'en';
    // The whole existing setup, reused as-is: Node.js (winget, then the
    // official MSI), npm ci, build, the userdata ACL lock, autostart
    // registration (register only - the first start is the direct one, per
    // the watchdog design), and the direct server start. -Language also
    // writes userdata\config\language.json exactly the way setup always has.
    // -NoBrowser because opening the app is the finish page's checkbox.
    // The console stays visible on purpose: the user watches real steps in
    // their own language instead of trusting a silent progress bar.
    Params := '-NoProfile -ExecutionPolicy Bypass -File "'
      + ExpandConstant('{app}\scripts\Vaenyx-Setup.ps1')
      + '" -Language ' + LangCode + ' -NoBrowser';
    // What the component page was ticked for. Setup writes the list into
    // userdata and downloads none of it - Vaenyx fetches each one on its
    // first boot, where every one of those installers already lives.
    // ALWAYS passed, even empty (H-003): -Components present means "somebody
    // already decided". Without it, unticking every box made the exe's call
    // look undecided, and the PowerShell step would have asked its text
    // questions inside an exe install that already asked with checkboxes.
    Params := Params + ' -Components "' + ChosenComponents() + '"';
    if Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
        Params, ExpandConstant('{app}'), SW_SHOW, ewWaitUntilTerminated,
        ResultCode) and (ResultCode = 0) then begin
      SetupRanClean := True;
      // Clear the stay-stopped sentinel the upgrade stop wrote, so the boot
      // watchdog resumes its job. Deleted only on success: while anything is
      // unfinished the sentinel keeps the watchdog away from a stale build.
      DeleteFile(ExpandConstant('{app}\userdata\db\autostart-paused.flag'));
    end else begin
      SetupRanClean := False;
      // Note: a continuation line must never START with '[' - the .iss section
      // parser would read it as a section tag, even here inside [Code].
      SuppressibleMsgBox(
        FmtMessage(CustomMessage('SetupFailed'), [ExpandConstant('{app}'),
          ExpandConstant('{app}\userdata\logs\setup.log')]),
        mbError, MB_OK, IDOK);
    end;
  end;
end;

procedure CurPageChanged(CurPageID: Integer);
begin
  // Done here rather than in InitializeWizard because the folder is not known
  // until this page is shown, and on an upgrade it is the folder that says
  // which components are already on this machine.
  if CurPageID = wpSelectDir then MarkAlreadyInstalled(WizardForm.DirEdit.Text);
  // The stock finish text says "completed"; ours says what actually happened.
  if CurPageID = wpFinished then begin
    if IsLite() then begin
      WizardForm.FinishedLabel.Caption := CustomMessage('LiteDone');
      exit;
    end;
    if SetupRanClean then
      WizardForm.FinishedLabel.Caption := CustomMessage('FinishedRunning')
    else
      WizardForm.FinishedLabel.Caption := CustomMessage('FinishedFailed');
  end;
end;

// ---- Uninstall ----

var
  // Answered once at the start of uninstall, acted on before the app files
  // are removed. Defaults to keeping the data.
  DeleteUserData: Boolean;

function YesNo(Value: Boolean): String;
begin
  if Value then Result := 'yes' else Result := 'no';
end;

function InitializeUninstall(): Boolean;
begin
  LiteChosen := CompareText(ExpandConstant('{app}'), ExpandConstant('{autopf}\Vaenyx Lite')) = 0;
  Result := True;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  ResultCode: Integer;
  StopScript: String;
begin
  if IsLite() then exit;
  if CurUninstallStep = usUninstall then begin
    // Ask about the data first, while nothing has been touched. YES (keep) is
    // the default button.
    // %1 is the INSTALL folder now, not userdata: the message names both
    // kept folders (userdata AND private with the API keys), so it must
    // point at their parent (sweep, 2026-08-16 - a user following the old
    // wording deleted userdata and left their API keys behind for the next
    // owner of the machine).
    DeleteUserData := SuppressibleMsgBox(
      FmtMessage(CustomMessage('KeepDataQuestion'), [ExpandConstant('{app}')]),
      mbConfirmation, MB_YESNO or MB_DEFBUTTON1, IDYES) = IDNO;
    Log('Vaenyx uninstall: delete userdata = ' + YesNo(DeleteUserData));
    // Remove the boot task, then stop the running server the same way the
    // Stop button does. Both are best-effort: a half-registered task must not
    // block an uninstall.
    Exec(ExpandConstant('{sys}\schtasks.exe'), '/End /TN "VaenyxAutostart"',
      '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
    Exec(ExpandConstant('{sys}\schtasks.exe'), '/Delete /TN "VaenyxAutostart" /F',
      '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
    Log('Vaenyx uninstall: autostart task delete exit code ' + IntToStr(ResultCode));
    StopScript := ExpandConstant('{app}\scripts\Vaenyx-Stop.ps1');
    if FileExists(StopScript) then begin
      Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
        '-NoProfile -ExecutionPolicy Bypass -File "' + StopScript + '"',
        ExpandConstant('{app}'), SW_SHOW, ewWaitUntilTerminated, ResultCode);
      Log('Vaenyx uninstall: stop script exit code ' + IntToStr(ResultCode));
    end;
    // What setup BUILT (node_modules and the compiled trees) is not in the
    // uninstaller's file log, so it is removed here, in the same step, right
    // after the server stops — this used to sit in usPostUninstall, which in
    // a silent uninstall was observed never to run these at all, leaving a
    // gigabyte of build output behind. The personal folders (userdata\, and
    // private\ with the sign-in secrets) strictly follow the user's choice.
    Log('Vaenyx uninstall: DelTree node_modules = '
      + YesNo(DelTree(ExpandConstant('{app}\node_modules'), True, True, True)));
    Log('Vaenyx uninstall: DelTree apps = '
      + YesNo(DelTree(ExpandConstant('{app}\apps'), True, True, True)));
    Log('Vaenyx uninstall: DelTree packages = '
      + YesNo(DelTree(ExpandConstant('{app}\packages'), True, True, True)));
    if DeleteUserData then begin
      Log('Vaenyx uninstall: DelTree userdata = '
        + YesNo(DelTree(ExpandConstant('{app}\userdata'), True, True, True)));
      Log('Vaenyx uninstall: DelTree private = '
        + YesNo(DelTree(ExpandConstant('{app}\private'), True, True, True)));
    end;
  end;
  if CurUninstallStep = usPostUninstall then begin
    if DeleteUserData then
      RemoveDir(ExpandConstant('{app}'))
    else
      SuppressibleMsgBox(
        FmtMessage(CustomMessage('DataKept'), [ExpandConstant('{app}')]),
        mbInformation, MB_OK, IDOK);
  end;
end;

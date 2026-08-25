; 小黑窝聊天室 · 桌面客户端安装程序
; 使用 Inno Setup 6 编译：ISCC.exe installer.iss
; 数据目录 %APPDATA%\小黑窝聊天室 由程序自动创建，卸载时保留（避免丢失本地数据）

#define MyAppName "小黑窝聊天室"
#define MyAppVersion "1.0.0"
#define MyAppExeName "小黑窝聊天室.exe"
#define MyAppPublisher "小黑窝 · 妖灵社区"

[Setup]
AppId={{0A54DB34-829D-439A-86E2-193AE35AC5E9}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={localappdata}\Programs\{#MyAppName}
DefaultGroupName={#MyAppName}
; 允许用户自定义安装目录（显示选择页面，可手动编辑路径）
DisableDirPage=no
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=..\..\..\downloads
OutputBaseFilename=小黑窝聊天室安装程序
SetupIconFile=app.ico
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
UninstallDisplayIcon={app}\{#MyAppExeName}
UninstallDisplayName={#MyAppName}

[Languages]
Name: "chinesesimp"; MessagesFile: "compiler:Languages\ChineseSimplified.isl"

[Tasks]
Name: "desktopicon"; Description: "创建桌面快捷方式"; GroupDescription: "附加任务:"; Flags: unchecked

[Files]
Source: "bin\Release\net8.0-windows\win-x64\publish\{#MyAppExeName}"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"
Name: "{group}\卸载{#MyAppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "启动 {#MyAppName}"; Flags: nowait postinstall skipifsilent

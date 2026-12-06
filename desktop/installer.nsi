Unicode true
RequestExecutionLevel user
!include "MUI2.nsh"
!include "x64.nsh"
!include "LogicLib.nsh"

Name "PricePilot 价有据"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\PricePilot-T032"
!define MUI_ICON "${DESKTOP_BUILD}\PricePilot.ico"
!define MUI_UNICON "${DESKTOP_BUILD}\PricePilot.ico"
SetCompressor /SOLID lzma
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "PricePilot 价有据"
VIAddVersionKey "FileDescription" "PricePilot Windows x64 安装包"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "PricePilot contributors"

!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\PricePilot-T032"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\build\desktop\PricePilot.exe"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "请使用 64 位 Windows 安装 PricePilot。"
    Abort
  ${EndIf}
FunctionEnd

; Both sections use the same explicit application file list. User workspaces
; and model settings are never included or removed.
!macro PayloadFiles action
  !insertmacro ${action} "" "${ROOT}" "server.js"
  !insertmacro ${action} "" "${ROOT}" "shared-ledger.js"
  !insertmacro ${action} "desktop" "${ROOT}\desktop" "sharing-cert.ps1"
  !insertmacro ${action} "" "${ROOT}" "comparison-service.js"
  !insertmacro ${action} "" "${ROOT}" "quote-providers.js"
  !insertmacro ${action} "" "${ROOT}" "haina.js"
  !insertmacro ${action} "" "${ROOT}" "haina-trial.js"
  !insertmacro ${action} "" "${ROOT}" "comparison-store.js"
  !insertmacro ${action} "web" "${ROOT}\web" "sheetjs.js"
  !insertmacro ${action} "web" "${ROOT}\web" "SheetJS-LICENSE.txt"
  !insertmacro ${action} "web" "${ROOT}\web" "workbook.js"
  !insertmacro ${action} "web" "${ROOT}\web" "workbook-worker.js"
  !insertmacro ${action} "web" "${ROOT}\web" "workbook-ui.js"
  !insertmacro ${action} "web" "${ROOT}\web" "finance.js"
  !insertmacro ${action} "web" "${ROOT}\web" "finance-ui.js"
  !insertmacro ${action} "web" "${ROOT}\web" "decision-ui.js"
  !insertmacro ${action} "web" "${ROOT}\web" "shared-ui.js"
  !insertmacro ${action} "web" "${ROOT}\web" "qrcode.js"
  !insertmacro ${action} "web" "${ROOT}\web" "store-ui.js"
  !insertmacro ${action} "web" "${ROOT}\web" "hcmp.js"
  !insertmacro ${action} "web" "${ROOT}\web" "demand.js"
  !insertmacro ${action} "" "${ROOT}" "photo-reader.js"
  !insertmacro ${action} "" "${ROOT}" "photo-store.js"
  !insertmacro ${action} "web" "${ROOT}\web" "photo.js"
  !insertmacro ${action} "web" "${ROOT}\web" "photo-ui.js"
  !insertmacro ${action} "" "${ROOT}" "ai.js"
  !insertmacro ${action} "" "${ROOT}" "pricing-service.js"
  !insertmacro ${action} "" "${ROOT}" "market-transport.js"
  !insertmacro ${action} "" "${ROOT}" "openai-errors.js"
  !insertmacro ${action} "" "${ROOT}" "openai.js"
  !insertmacro ${action} "desktop" "${ROOT}\desktop" "openai.ps1"
  !insertmacro ${action} "desktop" "${ROOT}\desktop" "migrate-workspace.js"
  !insertmacro ${action} "" "${ROOT}" "report.js"
  !insertmacro ${action} "" "${ROOT}" "market.js"
  !insertmacro ${action} "" "${ROOT}" "drink-menu.js"
  !insertmacro ${action} "" "${ROOT}" "advisor.js"
  !insertmacro ${action} "web" "${ROOT}\web" "advisor-ui.js"
  !insertmacro ${action} "" "${ROOT}" "package-quotes.js"
  !insertmacro ${action} "" "${ROOT}" "pack-pricing.js"
  !insertmacro ${action} "web" "${ROOT}\web" "index.html"
  !insertmacro ${action} "web" "${ROOT}\web" "pricepilot.svg"
  !insertmacro ${action} "web" "${ROOT}\web" "style.css"
  !insertmacro ${action} "web" "${ROOT}\web" "app.js"
  !insertmacro ${action} "web" "${ROOT}\web" "garment.js"
  !insertmacro ${action} "web" "${ROOT}\web" "garment-ui.js"
  !insertmacro ${action} "web" "${ROOT}\web" "model.js"
  !insertmacro ${action} "web" "${ROOT}\web" "market-basis.js"
  !insertmacro ${action} "web" "${ROOT}\web" "ai-ui.js"
  !insertmacro ${action} "web" "${ROOT}\web" "report-ui.js"
  !insertmacro ${action} "build\desktop" "${DESKTOP_BUILD}" "PricePilot.exe"
  !insertmacro ${action} "build\desktop" "${DESKTOP_BUILD}" "PricePilot.ico"
  !insertmacro ${action} "build\desktop" "${DESKTOP_BUILD}" "Microsoft.Web.WebView2.Core.dll"
  !insertmacro ${action} "build\desktop" "${DESKTOP_BUILD}" "Microsoft.Web.WebView2.WinForms.dll"
  !insertmacro ${action} "build\desktop" "${DESKTOP_BUILD}" "WebView2Loader.dll"
  !insertmacro ${action} "build\desktop" "${DESKTOP_BUILD}" "NOTICE.txt"
  !insertmacro ${action} "build\desktop" "${DESKTOP_BUILD}" "LICENSE.txt"
  !insertmacro ${action} "runtime" "${NODE_BUILD}" "node.exe"
  !insertmacro ${action} "runtime" "${NODE_BUILD}" "LICENSE"
!macroend

!macro InstallOne folder source filename
  SetOutPath "$INSTDIR\${folder}"
  File "${source}\${filename}"
!macroend
!macro RemoveOne folder source filename
  Delete "$INSTDIR\${folder}\${filename}"
!macroend

Section "PricePilot"
  SetShellVarContext current
  ${If} ${FileExists} "$INSTDIR\PricePilot.exe"
    MessageBox MB_ICONSTOP "此目录已有其他桌面程序，请使用 PricePilot-T032 独立目录。" /SD IDOK
    Abort
  ${EndIf}
  Delete "$INSTDIR\web\scenario-ui.js"
  Delete "$INSTDIR\web\profit-ui.js"
  Delete "$INSTDIR\web\competition-ui.js"
  Delete "$INSTDIR\web\profit-curve.js"
  !insertmacro PayloadFiles InstallOne
  nsExec::ExecToLog '"$INSTDIR\runtime\node.exe" "$INSTDIR\desktop\migrate-workspace.js" "$LOCALAPPDATA\Programs\PricePilot" "$INSTDIR"'
  Pop $0
  ${If} $0 != 0
    MessageBox MB_ICONSTOP "迁移本机账本时遇到问题。请关闭旧工作台，确认磁盘可用空间后重新安装。旧资料保留在原位置。" /SD IDOK
    Abort
  ${EndIf}
  SetOutPath "$INSTDIR\build\desktop"
  CreateShortcut "$DESKTOP\PricePilot 价有据.lnk" "$INSTDIR\build\desktop\PricePilot.exe" "" "$INSTDIR\build\desktop\PricePilot.ico" 0
  CreateShortcut "$SMPROGRAMS\PricePilot 价有据.lnk" "$INSTDIR\build\desktop\PricePilot.exe" "" "$INSTDIR\build\desktop\PricePilot.ico" 0
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayName" "PricePilot 价有据"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayIcon" "$INSTDIR\build\desktop\PricePilot.exe"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  !insertmacro PayloadFiles RemoveOne
  Delete "$DESKTOP\PricePilot 价有据.lnk"
  Delete "$SMPROGRAMS\PricePilot 价有据.lnk"
  Delete "$INSTDIR\Uninstall.exe"
  DeleteRegKey HKCU "${UNINSTALL_KEY}"
  RMDir "$INSTDIR\build\desktop"
  RMDir "$INSTDIR\build"
  RMDir "$INSTDIR\desktop"
  RMDir "$INSTDIR\data\samples"
  RMDir "$INSTDIR\data"
  RMDir "$INSTDIR\web\assets"
  RMDir "$INSTDIR\web"
  RMDir "$INSTDIR\runtime"
  RMDir "$INSTDIR"
SectionEnd

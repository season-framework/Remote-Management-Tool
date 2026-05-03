!macro closeRemoteManagementProcesses
  DetailPrint "Closing running ${PRODUCT_NAME} processes..."
  nsExec::ExecToLog `"$SYSDIR\taskkill.exe" /IM "${APP_EXECUTABLE_FILENAME}" /T`
  Sleep 1200
  nsExec::ExecToLog `"$SYSDIR\taskkill.exe" /F /IM "${APP_EXECUTABLE_FILENAME}" /T`
  Sleep 800
!macroend

!macro cleanupRemoteManagementInstallRegistry
  DetailPrint "Cleaning stale ${PRODUCT_NAME} installer registry entries..."
  DeleteRegKey HKCU "${UNINSTALL_REGISTRY_KEY}"
  DeleteRegKey HKLM "${UNINSTALL_REGISTRY_KEY}"
  DeleteRegKey HKCU "${INSTALL_REGISTRY_KEY}"
  DeleteRegKey HKLM "${INSTALL_REGISTRY_KEY}"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\e30582ec-f064-5e74-b4d4-cd418ff72823"
  DeleteRegKey HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\e30582ec-f064-5e74-b4d4-cd418ff72823"
  DeleteRegKey HKCU "Software\e30582ec-f064-5e74-b4d4-cd418ff72823"
  DeleteRegKey HKLM "Software\e30582ec-f064-5e74-b4d4-cd418ff72823"
!macroend

!macro customCheckAppRunning
  !insertmacro closeRemoteManagementProcesses
!macroend

!macro customInit
  !insertmacro closeRemoteManagementProcesses
  !insertmacro cleanupRemoteManagementInstallRegistry
!macroend

!macro customInstall
  !insertmacro cleanupRemoteManagementInstallRegistry
!macroend

!macro customUnInit
  !insertmacro closeRemoteManagementProcesses
!macroend

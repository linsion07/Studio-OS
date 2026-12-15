!macro NSIS_HOOK_POSTINSTALL
  CreateShortCut "$DESKTOP\Studio OS.lnk" "$INSTDIR\studio-os.exe"
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  Delete "$DESKTOP\Studio OS.lnk"
!macroend

; Tauri's standard APP_ASSOCIATE command omits quotes around the executable.
; This runs after those registrations, in the same installer SHCTX, and changes
; only the three existing open-command values. Uninstall remains unchanged.
!macro NSIS_HOOK_POSTINSTALL
  !if "${BUNDLEID}" == "com.denrew88.data-viewer-phase26-acceptance"
    WriteRegStr SHCTX "Software\Classes\DataViewer.Phase26.Acceptance.Notebook\shell\open\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
    WriteRegStr SHCTX "Software\Classes\DataViewer.Phase26.Acceptance.Csv\shell\open\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
    WriteRegStr SHCTX "Software\Classes\DataViewer.Phase26.Acceptance.Parquet\shell\open\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
  !else if "${BUNDLEID}" == "com.denrew88.data-viewer"
    WriteRegStr SHCTX "Software\Classes\Data Viewer Notebook\shell\open\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
    WriteRegStr SHCTX "Software\Classes\CSV Data File\shell\open\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
    WriteRegStr SHCTX "Software\Classes\Parquet Data File\shell\open\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
  !else
    !error "Unsupported Data Viewer installer association scope"
  !endif
!macroend

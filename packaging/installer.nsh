; Videodyne's install options, and the capital spelling of the product name (DEPI, 2026-12-02).
;
; electron-builder's assisted installer renders "Choose Install Location" and then a page of our own
; (`templates/nsis/assistedInstaller.nsh:26-46`, `customPageAfterChangeDir`), so this is where the
; presets belong. The page is MUI2's own components page - the wizard's list, description box, header and
; dialog units - with three sections and two install types: Full selects all three, Lite none, and Custom
; opens the list for ticking. Ruling 12 still holds - the installer *carries* no encoder - it fetches one
; when asked.
;
; Nothing here is a new dependency: `INetC` arrives on the plugin path `NsisTarget.js:538` already sets,
; `StdUtils`/`LogicLib` ship with the toolchain (`assistedInstaller.nsh:57`, `multiUserUi.nsh:1`), and
; `tar.exe` is part of Windows 10 1809+, which is the floor Electron 33 sets.
;
; The digests are `desktop/deps.js`'s, rendered by `packaging/prepare.cjs` into `packaging/dep-pins.nsh`
; before every pack. A build without that file would offer a Full preset that can only fail, so it stops
; at compile time instead.

!include "LogicLib.nsh"
!include "Sections.nsh"

; Rendered by packaging/prepare.cjs from desktop/deps.js before every pack, and gitignored: it sits in the
; buildResources directory, which electron-builder puts on makensis' include path when `nsis.include` is
; set. A missing file is a compile error here, which is the right place for it - a setup that offered a
; Full preset with no pins would otherwise fail later, on a user's machine.
!include "dep-pins.nsh"

; A stuck connect or receive must fail rather than hang Setup on the default IE value, and one automatic
; retry rescues the common transient drop or truncated body before a person is asked to decide.
!define DEP_CONNECT_TIMEOUT 30
!define DEP_RECEIVE_TIMEOUT 120
!define DEP_FETCH_TRIES 2

; Every page title, the branding line and the uninstall entry interpolate `${PRODUCT_NAME}`
; (`common.nsh:4,14`), and `brand/brand.json:2` spells it with one capital V - so it is pinned here rather
; than left to whatever the build was handed.
!undef PRODUCT_NAME
!define PRODUCT_NAME "Videodyne"
!define MUI_FINISHPAGE_RUN_TEXT "Run Videodyne"

; Real sections and install types, so MUI2's components page is the page a person sees: Full pre-selects
; everything, Lite nothing, and Custom opens the list for ticking (InstType /COMPONENTSONLYONCUSTOM). The
; section bodies are empty on purpose - customInstall runs the downloads from the main install section
; after the app's own files are copied, and the section flags are the only record of what was ticked.
!ifndef BUILD_UNINSTALLER
  InstType "Full"
  InstType "Lite"
  InstType /COMPONENTSONLYONCUSTOM

  Section "Encoder (FFmpeg and FFprobe) - nothing can play without it" SEC_FFMPEG
    SectionIn 1
  SectionEnd
  Section "YouTube downloads (yt-dlp) - adverts and music videos" SEC_YTDLP
    SectionIn 1
  SectionEnd
  Section "Announcements (Piper and one voice) - the 'coming up next' announcer" SEC_PIPER
    SectionIn 1
  SectionEnd
!endif

!macro customPageAfterChangeDir
  !insertmacro DepCode
  !define MUI_COMPONENTSPAGE_TEXT_TOP "Choose what Videodyne fetches now: Full is everything (about ${DEP_FULL_MB} MB), Lite is the app only, and Custom lets you tick the pieces. Everything can also be added later from Setup > Diagnostics."
  ; The install-type combo re-applies each type's SectionIn list, and electron-builder's own `install`
  ; section is in none of them: this sets it selected again as Next leaves the page.
  !define MUI_PAGE_CUSTOMFUNCTION_LEAVE DepKeepInstallSection
  !insertmacro MUI_PAGE_COMPONENTS
  !insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
    !insertmacro MUI_DESCRIPTION_TEXT ${SEC_FFMPEG} "FFmpeg and FFprobe: the encoder pair every channel needs to air. Without it nothing can play."
    !insertmacro MUI_DESCRIPTION_TEXT ${SEC_YTDLP} "yt-dlp: YouTube downloads for adverts and music videos."
    !insertmacro MUI_DESCRIPTION_TEXT ${SEC_PIPER} "Piper with the en_GB-alan-medium voice: the 'coming up next' announcements. Not available on ARM64."
  !insertmacro MUI_FUNCTION_DESCRIPTION_END
!macroend

; Before any page is shown: hide electron-builder's own main "install" section (the fourth section in the
; generated script, after our three) so the components list shows only the optional modules, and on ARM64
; remove the Piper row because there is no build for it (`desktop/deps.js` pins nothing).
!ifndef BUILD_UNINSTALLER
  !macro customInit
    ; An install of a newer build runs the *previous* build's uninstaller first (electron-builder's
    ; installSection.nsh:52), and that uninstaller removes $INSTDIR whole (uninstaller.nsh:169). Nothing
    ; this build writes can reach a script already installed, so what the app fetched into resources\bin
    ; leaves the directory before that call and comes back after the new files land (DepRestoreBin, from
    ; customInstall). A silent install draws no page, which is why this is its hook: `/S` is the update
    ; path electron-updater and the local-build install both take.
    ${If} ${Silent}
      Call DepKeepBin
    ${EndIf}
    Push $0
    Push $1
    StrCpy $0 0
    depScanSections:
    ${If} $0 < 4
      SectionGetText $0 $1
      ${If} $1 == "install"
        ; NSIS leaves a section without SectionIn out of every install type, and electron-builder's
        ; `Section "install"` has none: remember it and keep it selected (/S never draws the page).
        StrCpy $DepInstallSection $0
        SectionGetFlags $0 $1
        IntOp $1 $1 | ${SF_SELECTED}
        SectionSetFlags $0 $1
        SectionSetText $0 ""
      ${EndIf}
      IntOp $0 $0 + 1
      Goto depScanSections
    ${EndIf}
    ${If} ${IsNativeARM64}
      SectionSetText ${SEC_PIPER} ""
      SectionSetFlags ${SEC_PIPER} 0
    ${EndIf}
    Pop $1
    Pop $0
  !macroend
!endif

; A silent install (`/S`, which desktop/localbuild.js and electron-updater both use) reaches no page and
; must never fetch anything: the `${Silent}` guard returns there as Lite and the Diagnostics tab finishes
; the job later. The `!ifdef` keeps a build that turned the location page off from compiling a missing
; components page; without the page, the section defaults are ignored too.
; The restore is the section's first call and stays one line: `test/desktop-release.test.js` reads the
; presets' call within 160 characters of the macro, and that window is the page-to-install order it proves.
!macro customInstall
  Call DepRestoreBin
  !ifdef allowToChangeInstallationDirectory
    ${IfNot} ${Silent}
      Call DepInstallPicks
    ${EndIf}
  !endif
!macroend

; Everything below is compiled where this macro is inserted - after x64.nsh, MUI2 and LogicLib exist -
; because a Function defined at the top of this file would be compiled before them.
!macro DepCode
  Var DepFfmpeg
  Var DepYtdlp
  Var DepPiper
  Var DepState
  Var DepInstallSection

  ; Set the built-in install section selected again: the components page applies the chosen install
  ; type's SectionIn lists when it leaves, and that section is in none of them. The same leave is the
  ; last moment before the install section - and so before the old uninstaller - on the interactive path.
  Function DepKeepInstallSection
    Call DepKeepBin
    Push $0
    SectionGetFlags $DepInstallSection $0
    IntOp $0 $0 | ${SF_SELECTED}
    SectionSetFlags $DepInstallSection $0
    Pop $0
  FunctionEnd

  ; Append a sentence to the one summary, so two pieces that did not arrive both stay visible.
  Function DepFail
    # $R0 = sentence to record
    ${If} $DepState == ""
      StrCpy $DepState $R0
    ${Else}
      StrCpy $DepState "$DepState$\r$\n$R0"
    ${EndIf}
  FunctionEnd

  ; One file: download it into $PLUGINSDIR, check the digest the build carries, and leave it in $R3.
  ; A failure asks once and then continues without the piece - a missing tool costs its feature and never
  ; the product (docs/ENVIRONMENT.md, "Optional binaries"), and Setup > Diagnostics can finish the job.
  Function DepFetch
    # $R0 url, $R1 sha256, $R2 file name -> verified file in $R3, or "" with a sentence appended to $DepState
    StrCpy $R3 ""
    StrCpy $R7 0
    depFetchRetry:
    IntOp $R7 $R7 + 1
    StrCpy $R3 "$PLUGINSDIR\$R2"
    Delete "$R3"
    DetailPrint "Fetching $R2 (attempt $R7 of ${DEP_FETCH_TRIES})..."
    inetc::get /POPUP "Fetching $R2" /CAPTION "Videodyne setup" /USERAGENT "Videodyne setup (Mozilla)" /CONNECTTIMEOUT ${DEP_CONNECT_TIMEOUT} /RECEIVETIMEOUT ${DEP_RECEIVE_TIMEOUT} "$R0" "$R3"
    Pop $R4
    ${If} $R4 == "OK"
      ${StdUtils.HashFile} $R5 "SHA2-256" "$R3"
      ${If} $R5 == $R1
        Return
      ${EndIf}
      StrCpy $R4 "not the build this installer pins (sha256 mismatch)"
      Delete "$R3"
      StrCpy $R3 ""
    ${EndIf}
    ${If} $R7 < ${DEP_FETCH_TRIES}
      DetailPrint "$R2 could not be downloaded ($R4) - retrying"
      Goto depFetchRetry
    ${EndIf}
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION|MB_DEFBUTTON1 "$R2 could not be downloaded ($R4).$\r$\n$\r$\nRetry, or Cancel to skip it for now and install it later from Setup > Diagnostics." IDRETRY depFetchRetry
    StrCpy $R0 "$R2 could not be downloaded ($R4)"
    Call DepFail
    StrCpy $R3 ""
  FunctionEnd

  ; `tar.exe` has shipped with Windows since 1809, which is the floor Electron 33 sets, so unpacking costs
  ; no plugin and no bundled archiver.
  Function DepUnpack
    # $R0 archive, $R1 target directory; clobbers $R2/$R3 and reports through $DepState
    CreateDirectory "$R1"
    DetailPrint "Unpacking $R0..."
    nsExec::ExecToStack '"$SYSDIR\tar.exe" -xf "$R0" -C "$R1"'
    Pop $R2
    Pop $R3
    ${If} $R2 != "0"
      StrCpy $R0 "An archive could not be unpacked ($R3)"
      Call DepFail
    ${EndIf}
  FunctionEnd

  Function DepGetFfmpeg
    ${If} ${FileExists} "$INSTDIR\resources\bin\ffmpeg.exe"
    ${AndIf} ${FileExists} "$INSTDIR\resources\bin\ffprobe.exe"
      Return
    ${EndIf}
    ${If} ${IsNativeARM64}
      StrCpy $R0 "${DEP_FFMPEG_ARM64_URL}"
      StrCpy $R1 "${DEP_FFMPEG_ARM64_SHA256}"
      StrCpy $R2 "${DEP_FFMPEG_ARM64_FILE}"
      StrCpy $R6 "${DEP_FFMPEG_ARM64_DIR}"
    ${Else}
      StrCpy $R0 "${DEP_FFMPEG_X64_URL}"
      StrCpy $R1 "${DEP_FFMPEG_X64_SHA256}"
      StrCpy $R2 "${DEP_FFMPEG_X64_FILE}"
      StrCpy $R6 "${DEP_FFMPEG_X64_DIR}"
    ${EndIf}
    ${If} $R0 == ""
      StrCpy $R0 "No encoder is pinned for this PC"
      Call DepFail
      Return
    ${EndIf}
    Call DepFetch
    ${If} $R3 == ""
      Return
    ${EndIf}
    StrCpy $R0 $R3
    StrCpy $R1 "$PLUGINSDIR\ff"
    RMDir /r "$R1"
    Call DepUnpack
    ${If} $DepState != ""
      Return
    ${EndIf}
    ; ffplay rides in the same archive and is not needed: two files are copied, not three hundred megabytes
    CopyFiles /SILENT "$R1\$R6\bin\ffmpeg.exe" "$INSTDIR\resources\bin"
    CopyFiles /SILENT "$R1\$R6\bin\ffprobe.exe" "$INSTDIR\resources\bin"
    ${IfNot} ${FileExists} "$INSTDIR\resources\bin\ffmpeg.exe"
    ${OrIfNot} ${FileExists} "$INSTDIR\resources\bin\ffprobe.exe"
      StrCpy $R0 "The encoder was downloaded but could not be copied into place"
      Call DepFail
    ${EndIf}
  FunctionEnd

  Function DepGetYtdlp
    ${If} ${FileExists} "$INSTDIR\resources\bin\yt-dlp.exe"
      Return
    ${EndIf}
    ; ARM64 gets its own build, which the pin carries a digest for: no emulation, no guessing
    ${If} ${IsNativeARM64}
      StrCpy $R0 "${DEP_YTDLP_URL}/${DEP_YTDLP_ARM64_FILE}"
      StrCpy $R1 "${DEP_YTDLP_ARM64_SHA256}"
      StrCpy $R2 "${DEP_YTDLP_ARM64_FILE}"
    ${Else}
      StrCpy $R0 "${DEP_YTDLP_URL}/${DEP_YTDLP_X64_FILE}"
      StrCpy $R1 "${DEP_YTDLP_X64_SHA256}"
      StrCpy $R2 "${DEP_YTDLP_X64_FILE}"
    ${EndIf}
    Call DepFetch
    ${If} $R3 == ""
      Return
    ${EndIf}
    ; one name, whatever the asset is called: this is the path the app looks for
    CopyFiles /SILENT "$R3" "$INSTDIR\resources\bin\yt-dlp.exe"
    ${IfNot} ${FileExists} "$INSTDIR\resources\bin\yt-dlp.exe"
      StrCpy $R0 "yt-dlp was downloaded but could not be copied into place"
      Call DepFail
    ${EndIf}
  FunctionEnd

  Function DepGetPiper
    ${If} ${IsNativeARM64}
      Return
    ${EndIf}
    ; The engine first, replaced whole only when it is not there at all: a stale voice must not cost a
    ; 22 MB re-download of a `piper.exe` that already runs.
    ${IfNot} ${FileExists} "$INSTDIR\resources\bin\piper\piper.exe"
      RMDir /r "$INSTDIR\resources\bin\piper"
      StrCpy $R0 "${DEP_PIPER_URL}/${DEP_PIPER_X64_FILE}"
      StrCpy $R1 "${DEP_PIPER_X64_SHA256}"
      StrCpy $R2 "${DEP_PIPER_X64_FILE}"
      Call DepFetch
      ${If} $R3 == ""
        Return
      ${EndIf}
      ; the archive carries its own `piper\` directory, which unpacks straight into the layout the app
      ; expects (`resources\bin\piper\piper.exe`, desktop/deps.js `roots`)
      StrCpy $R0 $R3
      StrCpy $R1 "$INSTDIR\resources\bin"
      Call DepUnpack
      ${IfNot} ${FileExists} "$INSTDIR\resources\bin\piper\piper.exe"
        StrCpy $R0 "Piper did not unpack the engine into place"
        Call DepFail
        Return
      ${EndIf}
    ${EndIf}
    ; The voice is decided by digest, never by existence. An install made before the 2026-11-09/12-01
    ; voice retrains holds a model this Piper refuses to load (desktop/deps.js `VOICES_REV`), and an
    ; upgrade that trusted `FileExists` kept it: Setup showed a voice, the sample played nothing, and
    ; every announcement aired without a narrator.
    Call DepVoiceStale
    ${If} $R8 == "0"
      Return
    ${EndIf}
    ; Both halves are fetched and verified before either is copied: Piper refuses a model with no json,
    ; so a half voice must never land in voices\ where Diagnostics could call it installed.
    StrCpy $R0 "${DEP_VOICE_URL}/${DEP_VOICE_NAME}.onnx"
    StrCpy $R1 "${DEP_VOICE_ONNX_SHA256}"
    StrCpy $R2 "${DEP_VOICE_NAME}.onnx"
    Call DepFetch
    ${If} $R3 == ""
      Return
    ${EndIf}
    StrCpy $R0 "${DEP_VOICE_URL}/${DEP_VOICE_NAME}.onnx.json"
    StrCpy $R1 "${DEP_VOICE_ONNX_JSON_SHA256}"
    StrCpy $R2 "${DEP_VOICE_NAME}.onnx.json"
    Call DepFetch
    ${If} $R3 == ""
      Return
    ${EndIf}
    CreateDirectory "$INSTDIR\resources\bin\voices"
    CopyFiles /SILENT "$PLUGINSDIR\${DEP_VOICE_NAME}.onnx" "$INSTDIR\resources\bin\voices"
    CopyFiles /SILENT "$PLUGINSDIR\${DEP_VOICE_NAME}.onnx.json" "$INSTDIR\resources\bin\voices"
    ${IfNot} ${FileExists} "$INSTDIR\resources\bin\voices\${DEP_VOICE_NAME}.onnx"
    ${OrIfNot} ${FileExists} "$INSTDIR\resources\bin\voices\${DEP_VOICE_NAME}.onnx.json"
      StrCpy $R0 "The voice was downloaded but could not be copied into place"
      Call DepFail
    ${EndIf}
  FunctionEnd

  ; Is the installed voice the pair this installer pins? $R8 = "0" only when both halves are present
  ; and both digests match; anything else (missing, half an install, bytes from another build) is "1"
  ; and the caller fetches them again. Compared exactly the way DepFetch compares a download.
  Function DepVoiceStale
    StrCpy $R8 "1"
    ${IfNot} ${FileExists} "$INSTDIR\resources\bin\voices\${DEP_VOICE_NAME}.onnx"
      Return
    ${EndIf}
    ${IfNot} ${FileExists} "$INSTDIR\resources\bin\voices\${DEP_VOICE_NAME}.onnx.json"
      Return
    ${EndIf}
    ${StdUtils.HashFile} $R9 "SHA2-256" "$INSTDIR\resources\bin\voices\${DEP_VOICE_NAME}.onnx"
    ${If} $R9 != "${DEP_VOICE_ONNX_SHA256}"
      Return
    ${EndIf}
    ${StdUtils.HashFile} $R9 "SHA2-256" "$INSTDIR\resources\bin\voices\${DEP_VOICE_NAME}.onnx.json"
    ${If} $R9 != "${DEP_VOICE_ONNX_JSON_SHA256}"
      Return
    ${EndIf}
    StrCpy $R8 "0"
  FunctionEnd

  ; Move what the app fetched out of $INSTDIR's way until the old uninstaller has finished. A sibling
  ; directory, not a temp one: same volume, so this is one rename rather than a 440 MB copy, and it is
  ; outside the tree the uninstaller deletes.
  Function DepKeepBin
    ${IfNot} ${FileExists} "$INSTDIR\resources\bin"
      Return
    ${EndIf}
    ${If} ${FileExists} "$INSTDIR\..\${PRODUCT_NAME}-bin-keep"
      ; a copy left beside the install by an earlier run is older than the one being kept now
      RMDir /r "$INSTDIR\..\${PRODUCT_NAME}-bin-keep"
    ${EndIf}
    ClearErrors
    Rename "$INSTDIR\resources\bin" "$INSTDIR\..\${PRODUCT_NAME}-bin-keep"
    ${If} ${Errors}
      DetailPrint "Could not set resources\bin aside; the old uninstaller may remove the downloaded tools."
    ${EndIf}
  FunctionEnd

  ; Put it back, before the presets run: their skip-if-present checks then find ffmpeg, ffprobe, yt-dlp and
  ; Piper where they were and fetch nothing. A new install that already has a bin of its own wins - this
  ; copy was made by an older one.
  Function DepRestoreBin
    ${IfNot} ${FileExists} "$INSTDIR\..\${PRODUCT_NAME}-bin-keep"
      Return
    ${EndIf}
    ${If} ${FileExists} "$INSTDIR\resources\bin\*.*"
      RMDir /r "$INSTDIR\..\${PRODUCT_NAME}-bin-keep"
      Return
    ${EndIf}
    RMDir "$INSTDIR\resources\bin"
    CreateDirectory "$INSTDIR\resources"
    ClearErrors
    Rename "$INSTDIR\..\${PRODUCT_NAME}-bin-keep" "$INSTDIR\resources\bin"
    ${If} ${Errors}
      DetailPrint "The downloaded tools sit in $INSTDIR\..\${PRODUCT_NAME}-bin-keep; move them into resources\bin by hand."
    ${EndIf}
  FunctionEnd

  ; The one thing `customInstall` calls: the section flags are the picks, in the order a person would
  ; install them, and one summary if something did not arrive.
  Function DepInstallPicks
    StrCpy $DepState ""
    CreateDirectory "$INSTDIR\resources\bin"
    StrCpy $DepFfmpeg ""
    StrCpy $DepYtdlp ""
    StrCpy $DepPiper ""
    SectionGetFlags ${SEC_FFMPEG} $0
    IntOp $0 $0 & ${SF_SELECTED}
    ${If} $0 <> 0
      StrCpy $DepFfmpeg "1"
    ${EndIf}
    SectionGetFlags ${SEC_YTDLP} $0
    IntOp $0 $0 & ${SF_SELECTED}
    ${If} $0 <> 0
      StrCpy $DepYtdlp "1"
    ${EndIf}
    SectionGetFlags ${SEC_PIPER} $0
    IntOp $0 $0 & ${SF_SELECTED}
    ${If} $0 <> 0
      StrCpy $DepPiper "1"
    ${EndIf}
    ${If} $DepFfmpeg == "1"
      Call DepGetFfmpeg
    ${EndIf}
    ${If} $DepYtdlp == "1"
      Call DepGetYtdlp
    ${EndIf}
    ${If} $DepPiper == "1"
      Call DepGetPiper
    ${EndIf}
    ${If} $DepState != ""
      DetailPrint "Optional pieces not installed: $DepState"
      MessageBox MB_ICONEXCLAMATION|MB_OK "Videodyne is installed, but some optional pieces did not arrive:$\r$\n$\r$\n$DepState$\r$\n$\r$\nEvery channel still airs, and Setup > Diagnostics can install them later."
    ${EndIf}
  FunctionEnd
!macroend


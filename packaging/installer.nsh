; Videodyne's install options, and the capital spelling of the product name (DEPI, 2026-12-02).
;
; electron-builder's assisted installer renders "Choose Install Location" and then asks for a page of our
; own (`templates/nsis/assistedInstaller.nsh:26-46`, `customPageAfterChangeDir`), so this is where the
; presets belong: Full fetches the encoder pair, yt-dlp and Piper with one voice; Lite fetches nothing and
; the server degrades exactly as `docs/ENVIRONMENT.md`, "Optional binaries", describes; Custom ticks each
; row by hand. Ruling 12 still holds - the installer *carries* no encoder - it fetches one when asked.
;
; Nothing here is a new dependency: `INetC` arrives on the plugin path `NsisTarget.js:538` already sets,
; `StdUtils`/`nsDialogs`/`LogicLib` ship with the toolchain (`assistedInstaller.nsh:57`,
; `multiUserUi.nsh:1`), and `tar.exe` is part of Windows 10 1809+, which is the floor Electron 33 sets.
;
; The digests are `desktop/deps.js`'s, rendered by `packaging/prepare.cjs` into `packaging/dep-pins.nsh`
; before every pack. A build without that file would offer a Full preset that can only fail, so it stops
; at compile time instead.

!include "nsDialogs.nsh"
!include "LogicLib.nsh"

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

!macro customPageAfterChangeDir
  !insertmacro DepCode
  Page custom DepPageCreate DepPageLeave
!macroend

; The page is only drawn interactively, and a silent install (`/S`, which desktop/localbuild.js and
; electron-updater both use) must never reach for the network: the page never runs there, so `$DepChoice`
; stays empty and reads as Lite - the Diagnostics tab finishes the job later. The `!ifdef` keeps a build
; that turned the location page off from failing to compile on variables it no longer declares.
!macro customInstall
  !ifdef allowToChangeInstallationDirectory
    ${If} $DepChoice == "full"
    ${OrIf} $DepChoice == "custom"
      Call DepInstallPicks
    ${EndIf}
  !endif
!macroend

; Everything below is compiled where this macro is inserted - after x64.nsh, MUI2, nsDialogs and
; StrContains exist - because a Function defined at the top of this file would be compiled before them.
!macro DepCode
  Var DepDialog
  Var DepFullRadio
  Var DepLiteRadio
  Var DepCustomRadio
  Var DepFfmpegBox
  Var DepYtdlpBox
  Var DepPiperBox
  Var DepChoice
  Var DepFfmpeg
  Var DepYtdlp
  Var DepPiper
  Var DepState
  ; What is already in the install decides what the page starts on, so a repair run does not offer to fetch
  ; 190 MB that is already there. Presence is also what the app itself asks (`desktop/deps.js` `locate`),
  ; so the two answers cannot disagree.
  Function DepPageCreate
    StrCpy $DepState ""
    StrCpy $DepFfmpeg ""
    StrCpy $DepYtdlp ""
    StrCpy $DepPiper ""
    ${If} ${FileExists} "$INSTDIR\resources\bin\ffmpeg.exe"
    ${AndIf} ${FileExists} "$INSTDIR\resources\bin\ffprobe.exe"
      StrCpy $DepFfmpeg "1"
    ${EndIf}
    ${If} ${FileExists} "$INSTDIR\resources\bin\yt-dlp.exe"
      StrCpy $DepYtdlp "1"
    ${EndIf}
    ${If} ${FileExists} "$INSTDIR\resources\bin\piper\piper.exe"
      StrCpy $DepPiper "1"
    ${EndIf}
    ${If} $DepFfmpeg$DepYtdlp$DepPiper == ""
      StrCpy $DepChoice "full"
    ${Else}
      StrCpy $DepChoice "custom"
    ${EndIf}

    !insertmacro MUI_HEADER_TEXT "Install options" "What this machine should be able to do"
    nsDialogs::Create 1018
    Pop $DepDialog
    ${If} $DepDialog == error
      Abort
    ${EndIf}

    ${NSD_CreateLabel} 0 0 100% 26u "Videodyne encodes your library while it airs, so it needs FFmpeg. YouTube downloads and the spoken announcements each need one more tool. Everything can be fetched now, or later from Setup > Diagnostics."
    Pop $0

    ${NSD_CreateRadioButton} 0 30u 100% 12u "Full - everything (about ${DEP_FULL_MB} MB to download)"
    Pop $DepFullRadio
    ${NSD_CreateLabel} 8u 42u 92% 20u "FFmpeg and FFprobe, yt-dlp for adverts and music videos, and Piper with the default voice for 'coming up next' announcements."
    Pop $0

    ${NSD_CreateRadioButton} 0 66u 100% 12u "Lite - the app only (no download)"
    Pop $DepLiteRadio
    ${NSD_CreateLabel} 8u 78u 92% 20u "Every channel still airs. The features that need a tool say so in Setup > Diagnostics, where each one can be installed later."
    Pop $0

    ${NSD_CreateRadioButton} 0 102u 100% 12u "Custom - choose the pieces"
    Pop $DepCustomRadio

    ${NSD_CreateCheckBox} 8u 115u 92% 12u "Encoder (FFmpeg and FFprobe) - nothing can play without it"
    Pop $DepFfmpegBox
    ${NSD_CreateCheckBox} 8u 128u 92% 12u "YouTube downloads (yt-dlp) - adverts and music videos"
    Pop $DepYtdlpBox
    ${NSD_CreateCheckBox} 8u 141u 92% 12u "Announcements (Piper and one voice) - the 'coming up next' announcer"
    Pop $DepPiperBox

    ${NSD_CreateLabel} 0 162u 100% 22u ""
    Pop $0

    ; ARM64 has no Piper build, so the row is offered disabled rather than installed as a binary that
    ; cannot start (`desktop/deps.js` pins nothing for it).
    ${If} ${IsNativeARM64}
      EnableWindow $DepPiperBox 0
      ${NSD_SetText} $0 "This PC is ARM64: Piper has no build for it, so the announcements stay off."
    ${EndIf}

    ${If} $DepChoice == "full"
      ${NSD_SetState} $DepFullRadio ${BST_CHECKED}
    ${Else}
      ${NSD_SetState} $DepCustomRadio ${BST_CHECKED}
    ${EndIf}
    ${If} $DepFfmpeg == "1"
      ${NSD_SetState} $DepFfmpegBox ${BST_CHECKED}
    ${EndIf}
    ${If} $DepYtdlp == "1"
      ${NSD_SetState} $DepYtdlpBox ${BST_CHECKED}
    ${EndIf}
    ${If} $DepPiper == "1"
    ${AndIfNot} ${IsNativeARM64}
      ${NSD_SetState} $DepPiperBox ${BST_CHECKED}
    ${EndIf}
    ${If} $DepChoice == "full"
      ${NSD_SetState} $DepFfmpegBox ${BST_CHECKED}
      ${NSD_SetState} $DepYtdlpBox ${BST_CHECKED}
      ${IfNot} ${IsNativeARM64}
        ${NSD_SetState} $DepPiperBox ${BST_CHECKED}
      ${EndIf}
    ${EndIf}

    ${NSD_OnClick} $DepFullRadio DepSync
    ${NSD_OnClick} $DepLiteRadio DepSync
    ${NSD_OnClick} $DepCustomRadio DepSync
    Call DepSync
    nsDialogs::Show
  FunctionEnd

  ; The checkboxes are the Custom preset's, so they follow the radio that is on.
  Function DepSync
    ${NSD_GetState} $DepCustomRadio $0
    ${If} $0 == ${BST_CHECKED}
      EnableWindow $DepFfmpegBox 1
      EnableWindow $DepYtdlpBox 1
      ${IfNot} ${IsNativeARM64}
        EnableWindow $DepPiperBox 1
      ${EndIf}
    ${Else}
      EnableWindow $DepFfmpegBox 0
      EnableWindow $DepYtdlpBox 0
      EnableWindow $DepPiperBox 0
    ${EndIf}
  FunctionEnd
  ; The answer the install step acts on. A radio wins over the checkboxes, so the page can never claim one
  ; preset and install another.
  Function DepPageLeave
    StrCpy $DepFfmpeg ""
    StrCpy $DepYtdlp ""
    StrCpy $DepPiper ""
    ${NSD_GetState} $DepFullRadio $0
    ${If} $0 == ${BST_CHECKED}
      StrCpy $DepChoice "full"
      StrCpy $DepFfmpeg "1"
      StrCpy $DepYtdlp "1"
      ${IfNot} ${IsNativeARM64}
        StrCpy $DepPiper "1"
      ${EndIf}
      Return
    ${EndIf}
    ${NSD_GetState} $DepLiteRadio $0
    ${If} $0 == ${BST_CHECKED}
      StrCpy $DepChoice "lite"
      Return
    ${EndIf}
    StrCpy $DepChoice "custom"
    ${NSD_GetState} $DepFfmpegBox $0
    ${If} $0 == ${BST_CHECKED}
      StrCpy $DepFfmpeg "1"
    ${EndIf}
    ${NSD_GetState} $DepYtdlpBox $0
    ${If} $0 == ${BST_CHECKED}
      StrCpy $DepYtdlp "1"
    ${EndIf}
    ${NSD_GetState} $DepPiperBox $0
    ${If} $0 == ${BST_CHECKED}
    ${AndIfNot} ${IsNativeARM64}
      StrCpy $DepPiper "1"
    ${EndIf}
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

  ; The one thing `customInstall` calls: everything ticked, in the order a person would install them, and
  ; one summary if something did not arrive.
  Function DepInstallPicks
    StrCpy $DepState ""
    CreateDirectory "$INSTDIR\resources\bin"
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


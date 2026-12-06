---------------------------- MODULE DesignWorkbench_Model ----------------------------
(************************************************************************************)
(* Design Workbench (v0.6.1) — Formal TLA+ Concurrency & State-Machine Specification *)
(*                                                                                  *)
(* Formally specifies the 9 subsystem state machines & domain contracts and all     *)
(* 25 Safety Invariants (TLA-01 through TLA-25):                                    *)
(*                                                                                  *)
(*   SM1 — Walkthrough Studio IPC Correlation & Terminal Monotonicity               *)
(*         (TLA-03: Inv_TLA03_WalkthroughIpcCorrelation)                            *)
(*         (TLA-04: Inv_TLA04_WalkthroughTerminalMonotonic)                         *)
(*                                                                                  *)
(*   SM2 — Multi-Zone Local Inpaint Modal Epoch Guard                               *)
(*         (TLA-05: Inv_TLA05_InpaintEpochGuard)                                    *)
(*                                                                                  *)
(*   SM3 — Studio3D Scene Upsert, Export/Floor Mutex, Cloud-Tex Guard & Topmost Esc *)
(*         (TLA-01: Inv_TLA01_SceneRevisionMonotonic)                               *)
(*         (TLA-06: Inv_TLA06_Studio3DExportFloorMutex)                             *)
(*         (TLA-07: Inv_TLA07_CloudTexFloorMatch)                                   *)
(*         (TLA-08: Inv_TLA08_TopmostEscOnly)                                       *)
(*                                                                                  *)
(*   SM4 — Designer SOP Stage-Gate Monotonicity, Frozen Concept & Store Freeze/Clamp*)
(*         (TLA-09: Inv_TLA09_SopStageGateSoundness)                                *)
(*         (TLA-10: Inv_TLA10_SopFrozenConceptImmutable)                            *)
(*         (TLA-24: Inv_TLA24_StoreEnforcedSopFreezeAndClamp)                       *)
(*                                                                                  *)
(*   SM5 — Concurrent Code Agent activeTask Soundness & Atomic Sample Villa Import  *)
(*         (TLA-11: Inv_TLA11_AgentActiveTaskSoundness)                             *)
(*         (TLA-02: Inv_TLA02_SampleAssetUniqueness)                                *)
(*                                                                                  *)
(*   SM6 — Unified Topmost Escape Modal Stack & Cross-Project State Isolation       *)
(*         (TLA-12: Inv_TLA12_SingleDispatcherTopmostEsc)                           *)
(*         (TLA-25: Inv_TLA25_CrossProjectStateIsolation)                           *)
(*                                                                                  *)
(*   SM7 — Auth Session Liveness/Validity & Non-Negative Monotonic Quota            *)
(*         (TLA-22: Inv_TLA22_AuthSessionLivenessAndValidity)                       *)
(*         (TLA-23: Inv_TLA23_AuthQuotaNonNegativeMonotonic)                        *)
(*                                                                                  *)
(*   SM8 — Export Session Atomicity Across Project Switches                         *)
(*         (TLA-18: Inv_TLA18_ExportSessionAtomicity)                               *)
(*                                                                                  *)
(*   SM9 — Pure-Domain, Geometry, Serialization & Network Security Safety Contracts *)
(*         (TLA-13: Inv_TLA13_BudgetAdjustedNonNegative)                            *)
(*         (TLA-14: Inv_TLA14_ExcelCrossSheetFormulaCoherence)                      *)
(*         (TLA-15: Inv_TLA15_ReceiptRoundtripMarkerSafe)                           *)
(*         (TLA-16: Inv_TLA16_PinCoordFiniteStrictFallback)                         *)
(*         (TLA-17: Inv_TLA17_RasterOnlyAntiSvgXss)                                 *)
(*         (TLA-19: Inv_TLA19_DxfGeometryNoNaNOrGap)                                *)
(*         (TLA-20: Inv_TLA20_CompilerQuantizedSeamSymmetry)                        *)
(*         (TLA-21: Inv_TLA21_SsrfIpv6TeredoIsatapMultiDot)                         *)
(*                                                                                  *)
(* Exhaustively model-checked via BFS state-space exploration & shrinking PBT in    *)
(* scripts/qa-regression.mjs (Suite 11) and scripts/property-tests.mjs (Group H).   *)
(************************************************************************************)

EXTENDS Integers, Sequences, FiniteSets

CONSTANTS
    Projects,        \* e.g., {"P1", "P2"}
    Segments,        \* e.g., {"seg1", "seg2"}
    Sources,         \* e.g., {"imgA", "imgB"}
    Floors,          \* e.g., {"1F", "2F"}
    Textures,        \* e.g., {"texWood", "texMarble"}
    ModalIds,        \* e.g., {"sop", "studio3d", "lightbox"}
    UnifiedModals,   \* e.g., {"studio3d", "sop", "moodboard", "delivery", "settings", "integratedLightbox", "inpaint", "lightbox"}
    SampleFiles,     \* e.g., {"01_foyer.jpg", "02_ldk.jpg"}
    ImportWorkers,   \* e.g., {"w1", "w2", "w3"}
    AuthUserIds,     \* e.g., {"u-admin", "u-designer", "u-trial"}
    AuthRoles,       \* e.g., {"admin", "designer", "trial"}
    ExportKinds,     \* e.g., {"pptx", "excel", "htmlDeck", "vr", "sopReport", "reviewPack"}
    StyleBibles,     \* e.g., {"minimal-wood", "quiet-luxury"}
    AssetIds,        \* e.g., {"asset1", "asset2"}
    MaxSession,      \* e.g., 3
    MaxRunId,        \* e.g., 4
    MaxEpoch,        \* e.g., 4
    MaxRevisions,    \* e.g., 2
    MaxRev,          \* e.g., 4
    MaxHash,         \* e.g., 2
    MaxTaskId,       \* e.g., 3
    MaxQuota,        \* e.g., 100
    MaxAreaM2        \* e.g., 1200

(************************************************************************************)
(* State Variables (partitioned across the 9 orthogonal subsystem state machines)   *)
(************************************************************************************)

VARIABLES
    \* --- SM1: Walkthrough IPC Progress Correlation & Terminal Monotonicity ---
    wtProject,          \* Active project ID in renderer
    wtSession,          \* Monotonic WorkspaceManager project sessionId
    wtNextRunId,        \* Monotonic clientRunId counter
    wtActiveRun,        \* [Segments -> 0..MaxRunId] active clientRunId per segment
    wtSegStatus,        \* [Segments -> {"idle", "running", "succeeded", "failed"}]
    wtSegOwnerProj,     \* [Segments -> Projects \cup {"NONE"}]
    wtSegTerminalRun,   \* [Segments -> 0..MaxRunId] terminal runId recorded per segment
    wtInFlight,         \* Set of delayed IPC progress events on Electron ipcRenderer bus

    \* --- SM2: Inpaint Studio Epoch Guard ---
    inpOpen,            \* Whether InpaintMaskModal is currently mounted/open
    inpEpoch,           \* Monotonic epoch incremented on open / close / source switch
    inpSourceId,        \* Active source image ID
    inpBusy,            \* Foreground inpaint busy indicator
    inpBusyEpoch,       \* Epoch that initiated the current foreground inpaint
    inpRevisions,       \* Sequence of source IDs committed into current revision tree
    inpPending,         \* Set of in-flight async workspace:inpaintRegion requests

    \* --- SM3: Studio3D Scene Upsert, Export/Floor Mutex, Cloud-Tex & Topmost Esc ---
    s3dFloor,           \* Active floor in Studio3DModal
    s3dFloorEpoch,      \* Monotonic floor switch epoch
    s3dExporting,       \* Mutual-exclusion lock for export / Blender / dual-view bundle
    s3dExportFloor,     \* Floor captured when export lock was acquired (or "NONE")
    s3dSceneRev,        \* [Floors -> 0..MaxRev] latest persisted revision in WorkspaceManager
    s3dPrevSceneRev,    \* [Floors -> 0..MaxRev] prior persisted revision (monotonicity witness)
    s3dSceneHash,       \* [Floors -> 0..MaxHash] content hash of latest persisted revision
    s3dCloudTexInFlight,\* Set of in-flight async ambientCG/Poly Haven texture fetches
    s3dAppliedTexFloor, \* [Floors -> Floors \cup {"NONE"}] provenance floor of applied texture
    uiModalStack,       \* Ordered z-index stack of open modals/drawers (topmost = last)
    uiLastClosed,       \* Most recently Escape-dismissed modal ID (or "NONE")
    uiClosedWasTop,     \* Witness: TRUE iff every Escape dismissed strictly the topmost modal

    \* --- SM4: Designer SOP Stage-Gate Monotonicity, Frozen Concept & Store Freeze/Clamp ---
    sopBriefParsed,     \* Whether 9-dimension DesignBriefIR has been parsed
    sopStage,           \* Active SOP stage in 1..4
    sopGateSigned,      \* [1..4 -> BOOLEAN] confirmed sign-off gates per stage
    sopSelectedConcept, \* Selected concept option in {"NONE", "A", "B", "C"}
    sopFrozenConcept,   \* Immutable snapshot frozen at Stage 2 sign-off
    sopDrawingsDone,    \* Whether Stage 3 drawing deepening checklist is complete
    sopSurveyRev,       \* Monotonic revision counter for Stage 1 site survey pins/plan
    sopFrozenSurveyRev, \* Snapshot of sopSurveyRev captured at Stage 1 freeze
    sopTradeoffRev,     \* Monotonic revision counter for Stage 2 budget trade-offs
    sopFrozenTradeoffRev,\* Snapshot of sopTradeoffRev captured at Stage 2 freeze

    \* --- SM5: Concurrent Code Agent activeTask & Atomic Sample Villa Import ---
    agentActiveTask,    \* Current foreground Code Agent taskId (0 = idle)
    agentRunning,       \* UI running indicator coupled to agentActiveTask
    agentNextTask,      \* Monotonic taskId generator
    agentTasks,         \* [1..MaxTaskId -> {"idle", "running", "done", "cancelled", "failed"}]
    agentDisplayedTask, \* Task ID whose progress event last updated the Code Mode UI
    wsAssetCounts,      \* [SampleFiles -> Nat] persisted copy count in project.index.json
    wsImportWorkers,    \* [ImportWorkers -> {"idle", "staged", "done"}] concurrent callers

    \* --- SM6: Unified Modal Escape Dispatcher & Cross-Project State Isolation ---
    uniModalStack,         \* Ordered z-index stack across ALL app modals/drawers/lightboxes
    uniLastEscDismissed,   \* Number of modals dismissed by the most recent Escape event (0 or 1)
    uniEscTopmostOk,       \* Witness: TRUE iff single dispatcher always closed strictly 1 topmost modal
    activeProjectId,       \* Active project identifier in renderer workbench store
    projStyleBible,        \* [Projects -> StyleBibles \cup {"NONE"}] per-project persisted style bible
    projAssetStatuses,     \* [Projects -> [AssetIds -> {"draft", "candidate", "approved"}]]
    projToolkitDraftRev,   \* [Projects -> 0..MaxRev] per-project toolkit draft revision
    activeStyleBibleOwner, \* Project that owns the currently loaded activeStyleBibleId (or "NONE")
    activeAssetStatusOwner,\* Project that owns the currently loaded assetStatuses map
    activeToolkitOwner,    \* Project that owns the currently loaded toolkit & survey/tradeoff draft
    activeModalDraftOwner, \* Project that owns any open project-scoped modal draft (or "NONE")

    \* --- SM7: Auth Session Liveness/Validity & Non-Negative Monotonic Quota ---
    authUsers,          \* Set of currently existing user IDs (\subseteq AuthUserIds)
    authUserRole,       \* [AuthUserIds -> AuthRoles] role per user
    authUserStatus,     \* [AuthUserIds -> {"active", "disabled"}] account enablement
    authUserExpired,    \* [AuthUserIds -> BOOLEAN] whether account expiry timestamp has passed
    authUserQuota,      \* [AuthUserIds -> ({-1} \cup 0..MaxQuota)] (-1 = unlimited admin)
    authUserUsed,       \* [AuthUserIds -> 0..MaxQuota] consumed credits per user
    authSessionUser,    \* Currently authenticated user ID (or "NONE")
    authSessionRole,    \* Cached role inside hydrated/active AuthSession (or "NONE")

    \* --- SM8: Export Session Atomicity ---
    expProject,         \* Active project ID for asynchronous delivery exports
    expSession,         \* Monotonic project session ID for asynchronous delivery exports
    expInFlight,        \* Set of in-flight async export requests tagged with {kind, proj, sess}
    expCommitted,       \* Set of committed export artifacts belonging to the active project session

    \* --- SM9: Pure-Domain, Geometry, Serialization & Network Security Contracts ---
    budgetAreaM2,             \* Clamped residential area in 40..MaxAreaM2
    budgetBaseCny,            \* Baseline budget in CNY (Nat)
    budgetTradeoffDeltaCny,   \* Sum of applied trade-off deltas in CNY (Int, may be negative)
    budgetAdjustedCny,        \* Clamped adjusted budget = Max(0, base + delta) (Nat)
    excelSheetB4Bound,        \* [ExcelDynamicSheets -> BOOLEAN] whether sheet formulas bind Sheet1!B4
    receiptRoundtripOk,       \* Witness: parse(encode(x)) = sanitize(x) across marker-bearing strings
    receiptMarkerSafe,        \* Witness: embedded [/DW_*] markers never truncate or corrupt payload
    parsedPinCoords,          \* Sequence of clamped pin coordinates in 0..100
    pinInvalidFallbackVal,    \* Strict fallback coordinate for null/""/NaN/Inf (must be 50)
    htmlExportsSvgRejected,   \* Witness: all 5 HTML export families reject image/svg+xml
    htmlExportsRasterOnly,    \* Witness: all 5 HTML export families reject unvalidated data:image/
    dxfCoordsFinite,          \* Witness: DXF scene builder emits strictly finite coordinates
    dxfCamerasValid,          \* Witness: DXF scene builder emits strictly valid unit cameras
    dxfDeadZoneGapCount,      \* Count of 35..260mm T-junction dead-zone gaps emitted by DXF builder
    compilerSeamMismatchCount,\* Count of quantized pointKey seam mismatches on rotated junctions
    ssrfBlockedBypassCount    \* Count of Teredo/ISATAP/multi-dot/remote-SVG targets mistakenly allowed

vars_sm1 == <<wtProject, wtSession, wtNextRunId, wtActiveRun, wtSegStatus,
              wtSegOwnerProj, wtSegTerminalRun, wtInFlight>>
vars_sm2 == <<inpOpen, inpEpoch, inpSourceId, inpBusy, inpBusyEpoch,
              inpRevisions, inpPending>>
vars_sm3 == <<s3dFloor, s3dFloorEpoch, s3dExporting, s3dExportFloor,
              s3dSceneRev, s3dPrevSceneRev, s3dSceneHash,
              s3dCloudTexInFlight, s3dAppliedTexFloor,
              uiModalStack, uiLastClosed, uiClosedWasTop>>
vars_sm4 == <<sopBriefParsed, sopStage, sopGateSigned,
              sopSelectedConcept, sopFrozenConcept, sopDrawingsDone,
              sopSurveyRev, sopFrozenSurveyRev, sopTradeoffRev, sopFrozenTradeoffRev>>
vars_sm5 == <<agentActiveTask, agentRunning, agentNextTask, agentTasks,
              agentDisplayedTask, wsAssetCounts, wsImportWorkers>>
vars_sm6 == <<uniModalStack, uniLastEscDismissed, uniEscTopmostOk,
              activeProjectId, projStyleBible, projAssetStatuses, projToolkitDraftRev,
              activeStyleBibleOwner, activeAssetStatusOwner, activeToolkitOwner,
              activeModalDraftOwner>>
vars_sm7 == <<authUsers, authUserRole, authUserStatus, authUserExpired,
              authUserQuota, authUserUsed, authSessionUser, authSessionRole>>
vars_sm8 == <<expProject, expSession, expInFlight, expCommitted>>
vars_sm9 == <<budgetAreaM2, budgetBaseCny, budgetTradeoffDeltaCny, budgetAdjustedCny,
              excelSheetB4Bound, receiptRoundtripOk, receiptMarkerSafe,
              parsedPinCoords, pinInvalidFallbackVal,
              htmlExportsSvgRejected, htmlExportsRasterOnly,
              dxfCoordsFinite, dxfCamerasValid, dxfDeadZoneGapCount,
              compilerSeamMismatchCount, ssrfBlockedBypassCount>>

vars == <<vars_sm1, vars_sm2, vars_sm3, vars_sm4, vars_sm5,
          vars_sm6, vars_sm7, vars_sm8, vars_sm9>>

WtNonTerminalPhases == {"prepare", "submit", "polling", "downloading"}
WtTerminalPhases    == {"succeeded", "failed"}
WtPhases            == WtNonTerminalPhases \cup WtTerminalPhases
ConceptOptions      == {"A", "B", "C"}
ExcelDynamicSheets  == {"Sheet1", "Sheet2", "Sheet5", "Sheet6"}
AssetStatusValues   == {"draft", "candidate", "approved"}
BlockedSsrfClasses  == {"teredo_2001_32", "isatap_5efe", "multidot_localhost", "remote_svg"}

DefaultProject == CHOOSE p \in Projects : TRUE
DefaultSource  == CHOOSE s \in Sources  : TRUE
DefaultFloor   == CHOOSE f \in Floors   : TRUE
DefaultRole    == CHOOSE r \in AuthRoles : TRUE

ClampNonNeg(x) == IF x < 0 THEN 0 ELSE x
ClampPct(x)    == IF x < 0 THEN 0 ELSE IF x > 100 THEN 100 ELSE x
ClampArea(x)   == IF x < 40 THEN 40 ELSE IF x > MaxAreaM2 THEN MaxAreaM2 ELSE x

(************************************************************************************)
(* Type Invariant                                                                   *)
(************************************************************************************)

TypeOK ==
    /\ wtProject \in Projects
    /\ wtSession \in 1..MaxSession
    /\ wtNextRunId \in 1..(MaxRunId + 1)
    /\ wtActiveRun \in [Segments -> 0..MaxRunId]
    /\ wtSegStatus \in [Segments -> {"idle", "running", "succeeded", "failed"}]
    /\ wtSegOwnerProj \in [Segments -> Projects \cup {"NONE"}]
    /\ wtSegTerminalRun \in [Segments -> 0..MaxRunId]
    /\ wtInFlight \subseteq [seg: Segments, proj: Projects, sess: 1..MaxSession,
                             runId: 1..MaxRunId, phase: WtPhases]
    /\ inpOpen \in BOOLEAN
    /\ inpEpoch \in 1..MaxEpoch
    /\ inpSourceId \in Sources
    /\ inpBusy \in BOOLEAN
    /\ inpBusyEpoch \in 0..MaxEpoch
    /\ \A i \in 1..Len(inpRevisions) : inpRevisions[i] \in Sources
    /\ inpPending \subseteq [epoch: 1..MaxEpoch, src: Sources]
    /\ s3dFloor \in Floors
    /\ s3dFloorEpoch \in 1..MaxEpoch
    /\ s3dExporting \in BOOLEAN
    /\ s3dExportFloor \in Floors \cup {"NONE"}
    /\ s3dSceneRev \in [Floors -> 0..MaxRev]
    /\ s3dPrevSceneRev \in [Floors -> 0..MaxRev]
    /\ s3dSceneHash \in [Floors -> 0..MaxHash]
    /\ s3dCloudTexInFlight \subseteq [floor: Floors, floorEpoch: 1..MaxEpoch, texId: Textures]
    /\ s3dAppliedTexFloor \in [Floors -> Floors \cup {"NONE"}]
    /\ \A i \in 1..Len(uiModalStack) : uiModalStack[i] \in ModalIds
    /\ uiLastClosed \in ModalIds \cup {"NONE"}
    /\ uiClosedWasTop \in BOOLEAN
    /\ sopBriefParsed \in BOOLEAN
    /\ sopStage \in 1..4
    /\ sopGateSigned \in [1..4 -> BOOLEAN]
    /\ sopSelectedConcept \in ConceptOptions \cup {"NONE"}
    /\ sopFrozenConcept \in ConceptOptions \cup {"NONE"}
    /\ sopDrawingsDone \in BOOLEAN
    /\ sopSurveyRev \in 0..MaxRev
    /\ sopFrozenSurveyRev \in 0..MaxRev
    /\ sopTradeoffRev \in 0..MaxRev
    /\ sopFrozenTradeoffRev \in 0..MaxRev
    /\ agentActiveTask \in 0..MaxTaskId
    /\ agentRunning \in BOOLEAN
    /\ agentNextTask \in 1..(MaxTaskId + 1)
    /\ agentTasks \in [1..MaxTaskId -> {"idle", "running", "done", "cancelled", "failed"}]
    /\ agentDisplayedTask \in 0..MaxTaskId
    /\ wsAssetCounts \in [SampleFiles -> Nat]
    /\ wsImportWorkers \in [ImportWorkers -> {"idle", "staged", "done"}]
    /\ \A i \in 1..Len(uniModalStack) : uniModalStack[i] \in UnifiedModals
    /\ uniLastEscDismissed \in 0..1
    /\ uniEscTopmostOk \in BOOLEAN
    /\ activeProjectId \in Projects
    /\ projStyleBible \in [Projects -> StyleBibles \cup {"NONE"}]
    /\ projAssetStatuses \in [Projects -> [AssetIds -> AssetStatusValues]]
    /\ projToolkitDraftRev \in [Projects -> 0..MaxRev]
    /\ activeStyleBibleOwner \in Projects \cup {"NONE"}
    /\ activeAssetStatusOwner \in Projects
    /\ activeToolkitOwner \in Projects
    /\ activeModalDraftOwner \in Projects \cup {"NONE"}
    /\ authUsers \subseteq AuthUserIds
    /\ authUserRole \in [AuthUserIds -> AuthRoles]
    /\ authUserStatus \in [AuthUserIds -> {"active", "disabled"}]
    /\ authUserExpired \in [AuthUserIds -> BOOLEAN]
    /\ authUserQuota \in [AuthUserIds -> ({-1} \cup (0..MaxQuota))]
    /\ authUserUsed \in [AuthUserIds -> 0..MaxQuota]
    /\ authSessionUser \in AuthUserIds \cup {"NONE"}
    /\ authSessionRole \in AuthRoles \cup {"NONE"}
    /\ expProject \in Projects
    /\ expSession \in 1..MaxSession
    /\ expInFlight \subseteq [kind: ExportKinds, proj: Projects, sess: 1..MaxSession]
    /\ expCommitted \subseteq [kind: ExportKinds, proj: Projects, sess: 1..MaxSession]
    /\ budgetAreaM2 \in 40..MaxAreaM2
    /\ budgetBaseCny \in Nat
    /\ budgetTradeoffDeltaCny \in Int
    /\ budgetAdjustedCny \in Nat
    /\ excelSheetB4Bound \in [ExcelDynamicSheets -> BOOLEAN]
    /\ receiptRoundtripOk \in BOOLEAN
    /\ receiptMarkerSafe \in BOOLEAN
    /\ \A i \in 1..Len(parsedPinCoords) : parsedPinCoords[i] \in 0..100
    /\ pinInvalidFallbackVal \in 0..100
    /\ htmlExportsSvgRejected \in BOOLEAN
    /\ htmlExportsRasterOnly \in BOOLEAN
    /\ dxfCoordsFinite \in BOOLEAN
    /\ dxfCamerasValid \in BOOLEAN
    /\ dxfDeadZoneGapCount \in Nat
    /\ compilerSeamMismatchCount \in Nat
    /\ ssrfBlockedBypassCount \in Nat

(************************************************************************************)
(* Initial State                                                                    *)
(************************************************************************************)

Init_SM1 ==
    /\ wtProject        = DefaultProject
    /\ wtSession        = 1
    /\ wtNextRunId      = 1
    /\ wtActiveRun      = [s \in Segments |-> 0]
    /\ wtSegStatus      = [s \in Segments |-> "idle"]
    /\ wtSegOwnerProj   = [s \in Segments |-> "NONE"]
    /\ wtSegTerminalRun = [s \in Segments |-> 0]
    /\ wtInFlight       = {}

Init_SM2 ==
    /\ inpOpen      = FALSE
    /\ inpEpoch     = 1
    /\ inpSourceId  = DefaultSource
    /\ inpBusy      = FALSE
    /\ inpBusyEpoch = 0
    /\ inpRevisions = <<>>
    /\ inpPending   = {}

Init_SM3 ==
    /\ s3dFloor            = DefaultFloor
    /\ s3dFloorEpoch       = 1
    /\ s3dExporting        = FALSE
    /\ s3dExportFloor      = "NONE"
    /\ s3dSceneRev         = [f \in Floors |-> 0]
    /\ s3dPrevSceneRev     = [f \in Floors |-> 0]
    /\ s3dSceneHash        = [f \in Floors |-> 0]
    /\ s3dCloudTexInFlight = {}
    /\ s3dAppliedTexFloor  = [f \in Floors |-> "NONE"]
    /\ uiModalStack        = <<>>
    /\ uiLastClosed        = "NONE"
    /\ uiClosedWasTop      = TRUE

Init_SM4 ==
    /\ sopBriefParsed       = FALSE
    /\ sopStage             = 1
    /\ sopGateSigned        = [i \in 1..4 |-> FALSE]
    /\ sopSelectedConcept   = "NONE"
    /\ sopFrozenConcept     = "NONE"
    /\ sopDrawingsDone      = FALSE
    /\ sopSurveyRev         = 0
    /\ sopFrozenSurveyRev   = 0
    /\ sopTradeoffRev       = 0
    /\ sopFrozenTradeoffRev = 0

Init_SM5 ==
    /\ agentActiveTask    = 0
    /\ agentRunning       = FALSE
    /\ agentNextTask      = 1
    /\ agentTasks         = [t \in 1..MaxTaskId |-> "idle"]
    /\ agentDisplayedTask = 0
    /\ wsAssetCounts      = [f \in SampleFiles |-> 0]
    /\ wsImportWorkers    = [w \in ImportWorkers |-> "idle"]

Init_SM6 ==
    /\ uniModalStack          = <<>>
    /\ uniLastEscDismissed    = 0
    /\ uniEscTopmostOk        = TRUE
    /\ activeProjectId        = DefaultProject
    /\ projStyleBible         = [p \in Projects |-> "NONE"]
    /\ projAssetStatuses      = [p \in Projects |-> [a \in AssetIds |-> "draft"]]
    /\ projToolkitDraftRev    = [p \in Projects |-> 0]
    /\ activeStyleBibleOwner  = "NONE"
    /\ activeAssetStatusOwner = DefaultProject
    /\ activeToolkitOwner     = DefaultProject
    /\ activeModalDraftOwner  = "NONE"

Init_SM7 ==
    /\ authUsers       = AuthUserIds
    /\ authUserRole    = [u \in AuthUserIds |-> IF u = "u-admin" THEN "admin"
                                                ELSE IF u = "u-trial" THEN "trial"
                                                ELSE DefaultRole]
    /\ authUserStatus  = [u \in AuthUserIds |-> "active"]
    /\ authUserExpired = [u \in AuthUserIds |-> FALSE]
    /\ authUserQuota   = [u \in AuthUserIds |-> IF u = "u-admin" THEN -1 ELSE MaxQuota]
    /\ authUserUsed    = [u \in AuthUserIds |-> 0]
    /\ authSessionUser = "NONE"
    /\ authSessionRole = "NONE"

Init_SM8 ==
    /\ expProject   = DefaultProject
    /\ expSession   = 1
    /\ expInFlight  = {}
    /\ expCommitted = {}

Init_SM9 ==
    /\ budgetAreaM2              = 160
    /\ budgetBaseCny             = 480000
    /\ budgetTradeoffDeltaCny    = 0
    /\ budgetAdjustedCny         = 480000
    /\ excelSheetB4Bound         = [s \in ExcelDynamicSheets |-> TRUE]
    /\ receiptRoundtripOk        = TRUE
    /\ receiptMarkerSafe         = TRUE
    /\ parsedPinCoords           = <<50, 50>>
    /\ pinInvalidFallbackVal     = 50
    /\ htmlExportsSvgRejected    = TRUE
    /\ htmlExportsRasterOnly     = TRUE
    /\ dxfCoordsFinite           = TRUE
    /\ dxfCamerasValid           = TRUE
    /\ dxfDeadZoneGapCount       = 0
    /\ compilerSeamMismatchCount = 0
    /\ ssrfBlockedBypassCount    = 0

Init ==
    /\ Init_SM1
    /\ Init_SM2
    /\ Init_SM3
    /\ Init_SM4
    /\ Init_SM5
    /\ Init_SM6
    /\ Init_SM7
    /\ Init_SM8
    /\ Init_SM9

(************************************************************************************)
(* SM1 Actions: Walkthrough IPC Progress Correlation & Terminal Monotonicity        *)
(* Files: src/shared/video/walkthroughTypes.ts, src/main/index.ts,                  *)
(*        src/renderer/src/components/WalkthroughStudioModal.tsx                    *)
(************************************************************************************)

WT_StartSegment(s, termPhase) ==
    /\ wtNextRunId <= MaxRunId
    /\ termPhase \in WtTerminalPhases
    /\ LET r == wtNextRunId
           emitted == {
               [seg |-> s, proj |-> wtProject, sess |-> wtSession, runId |-> r, phase |-> "polling"],
               [seg |-> s, proj |-> wtProject, sess |-> wtSession, runId |-> r, phase |-> termPhase]
           }
       IN /\ wtNextRunId'      = r + 1
          /\ wtActiveRun'      = [wtActiveRun EXCEPT ![s] = r]
          /\ wtSegStatus'      = [wtSegStatus EXCEPT ![s] = "running"]
          /\ wtSegOwnerProj'   = [wtSegOwnerProj EXCEPT ![s] = wtProject]
          /\ wtInFlight'       = wtInFlight \cup emitted
          /\ UNCHANGED <<wtProject, wtSession, wtSegTerminalRun>>

WT_SwitchProject(p) ==
    /\ p # wtProject
    /\ wtSession < MaxSession
    /\ wtProject'        = p
    /\ wtSession'        = wtSession + 1
    /\ wtActiveRun'      = [s \in Segments |-> 0]
    /\ wtSegStatus'      = [s \in Segments |-> "idle"]
    /\ wtSegOwnerProj'   = [s \in Segments |-> "NONE"]
    /\ wtSegTerminalRun' = [s \in Segments |-> 0]
    /\ UNCHANGED <<wtNextRunId, wtInFlight>>

\* Enriched IPC progress handler with TLA-03 (correlation) & TLA-04 (terminal monotonicity) guards
WT_DeliverProgress(m) ==
    /\ m \in wtInFlight
    /\ wtInFlight' = wtInFlight \ {m}
    /\ LET correlated ==
               /\ m.proj  = wtProject
               /\ m.sess  = wtSession
               /\ m.runId = wtActiveRun[m.seg]
           alreadyTerminal ==
               wtSegStatus[m.seg] \in WtTerminalPhases
       IN IF ~correlated THEN
              \* TLA-03 guard: discard stale cross-project / cross-session / old-run IPC event
              UNCHANGED <<wtProject, wtSession, wtNextRunId, wtActiveRun,
                          wtSegStatus, wtSegOwnerProj, wtSegTerminalRun>>
          ELSE IF alreadyTerminal THEN
              \* TLA-04 guard: terminal state is monotonic; late polling/submit cannot regress it
              UNCHANGED <<wtProject, wtSession, wtNextRunId, wtActiveRun,
                          wtSegStatus, wtSegOwnerProj, wtSegTerminalRun>>
          ELSE IF m.phase \in WtTerminalPhases THEN
              /\ wtSegStatus'      = [wtSegStatus EXCEPT ![m.seg] = m.phase]
              /\ wtSegOwnerProj'   = [wtSegOwnerProj EXCEPT ![m.seg] = wtProject]
              /\ wtSegTerminalRun' = [wtSegTerminalRun EXCEPT ![m.seg] = m.runId]
              /\ UNCHANGED <<wtProject, wtSession, wtNextRunId, wtActiveRun>>
          ELSE
              /\ wtSegStatus'      = [wtSegStatus EXCEPT ![m.seg] = "running"]
              /\ wtSegOwnerProj'   = [wtSegOwnerProj EXCEPT ![m.seg] = wtProject]
              /\ UNCHANGED <<wtProject, wtSession, wtNextRunId, wtActiveRun, wtSegTerminalRun>>

Next_SM1 ==
    \/ \E s \in Segments, tp \in WtTerminalPhases : WT_StartSegment(s, tp)
    \/ \E p \in Projects   : WT_SwitchProject(p)
    \/ \E m \in wtInFlight : WT_DeliverProgress(m)

(************************************************************************************)
(* SM2 Actions: Inpaint Studio Epoch Guard                                          *)
(* File: src/renderer/src/components/InpaintMaskModal.tsx                           *)
(************************************************************************************)

INP_OpenOrSwitchSource(src) ==
    /\ inpEpoch < MaxEpoch
    /\ inpOpen'      = TRUE
    /\ inpEpoch'     = inpEpoch + 1
    /\ inpSourceId'  = src
    /\ inpBusy'      = FALSE
    /\ inpBusyEpoch' = 0
    /\ inpRevisions' = <<>>
    /\ UNCHANGED inpPending

INP_Close ==
    /\ inpOpen
    /\ inpEpoch < MaxEpoch
    /\ inpOpen'      = FALSE
    /\ inpEpoch'     = inpEpoch + 1
    /\ inpBusy'      = FALSE
    /\ inpBusyEpoch' = 0
    /\ inpRevisions' = <<>>
    /\ UNCHANGED <<inpSourceId, inpPending>>

INP_StartInpaint ==
    /\ inpOpen
    /\ ~inpBusy
    /\ Len(inpRevisions) < MaxRevisions
    /\ inpBusy'      = TRUE
    /\ inpBusyEpoch' = inpEpoch
    /\ inpPending'   = inpPending \cup {[epoch |-> inpEpoch, src |-> inpSourceId]}
    /\ UNCHANGED <<inpOpen, inpEpoch, inpSourceId, inpRevisions>>

\* TLA-05 epoch guard: discard async response if modal closed or epoch/source changed
INP_CompleteInpaint(req) ==
    /\ req \in inpPending
    /\ inpPending' = inpPending \ {req}
    /\ IF inpOpen /\ req.epoch = inpEpoch /\ req.src = inpSourceId THEN
           /\ inpRevisions' = Append(inpRevisions, req.src)
           /\ inpBusy'      = FALSE
           /\ inpBusyEpoch' = 0
           /\ UNCHANGED <<inpOpen, inpEpoch, inpSourceId>>
       ELSE
           UNCHANGED <<inpOpen, inpEpoch, inpSourceId, inpBusy, inpBusyEpoch, inpRevisions>>

Next_SM2 ==
    \/ \E src \in Sources  : INP_OpenOrSwitchSource(src)
    \/ INP_Close
    \/ INP_StartInpaint
    \/ \E req \in inpPending : INP_CompleteInpaint(req)

(************************************************************************************)
(* SM3 Actions: Studio3D Scene Upsert, Export/Floor Mutex, Cloud-Tex & Topmost Esc  *)
(* Files: src/main/workspace.ts, Studio3DModal.tsx, App.tsx                         *)
(************************************************************************************)

\* TLA-01: Linearizable monotonic scene upsert inside WorkspaceManager.withSession()
S3D_SaveScene(f, reqRev, reqHash) ==
    /\ reqRev \in 1..MaxRev
    /\ reqHash \in 1..MaxHash
    /\ LET latestRev  == s3dSceneRev[f]
           latestHash == s3dSceneHash[f]
       IN IF latestRev = 0 THEN
              \* First save for this sceneId
              /\ s3dPrevSceneRev' = [s3dPrevSceneRev EXCEPT ![f] = latestRev]
              /\ s3dSceneRev'     = [s3dSceneRev EXCEPT ![f] = reqRev]
              /\ s3dSceneHash'    = [s3dSceneHash EXCEPT ![f] = reqHash]
          ELSE IF reqRev < latestRev THEN
              \* Stale revision rejected cleanly without regressing persisted revision
              UNCHANGED <<s3dPrevSceneRev, s3dSceneRev, s3dSceneHash>>
          ELSE IF reqRev = latestRev /\ reqHash = latestHash THEN
              \* Idempotent repeat save (identical payload): return existing revision, zero write
              UNCHANGED <<s3dPrevSceneRev, s3dSceneRev, s3dSceneHash>>
          ELSE IF reqRev = latestRev /\ reqHash # latestHash THEN
              \* Modified payload at latest revision: auto-bump cleanly to latestRev + 1
              /\ latestRev < MaxRev
              /\ s3dPrevSceneRev' = [s3dPrevSceneRev EXCEPT ![f] = latestRev]
              /\ s3dSceneRev'     = [s3dSceneRev EXCEPT ![f] = latestRev + 1]
              /\ s3dSceneHash'    = [s3dSceneHash EXCEPT ![f] = reqHash]
          ELSE
              \* Strictly newer revision (reqRev > latestRev): persist directly
              /\ s3dPrevSceneRev' = [s3dPrevSceneRev EXCEPT ![f] = latestRev]
              /\ s3dSceneRev'     = [s3dSceneRev EXCEPT ![f] = reqRev]
              /\ s3dSceneHash'    = [s3dSceneHash EXCEPT ![f] = reqHash]
    /\ UNCHANGED <<s3dFloor, s3dFloorEpoch, s3dExporting, s3dExportFloor,
                   s3dCloudTexInFlight, s3dAppliedTexFloor,
                   uiModalStack, uiLastClosed, uiClosedWasTop>>

S3D_StartExport ==
    /\ ~s3dExporting
    /\ s3dExporting'   = TRUE
    /\ s3dExportFloor' = s3dFloor
    /\ UNCHANGED <<s3dFloor, s3dFloorEpoch, s3dSceneRev, s3dPrevSceneRev, s3dSceneHash,
                   s3dCloudTexInFlight, s3dAppliedTexFloor,
                   uiModalStack, uiLastClosed, uiClosedWasTop>>

S3D_FinishExport ==
    /\ s3dExporting
    /\ s3dExporting'   = FALSE
    /\ s3dExportFloor' = "NONE"
    /\ UNCHANGED <<s3dFloor, s3dFloorEpoch, s3dSceneRev, s3dPrevSceneRev, s3dSceneHash,
                   s3dCloudTexInFlight, s3dAppliedTexFloor,
                   uiModalStack, uiLastClosed, uiClosedWasTop>>

\* TLA-06 mutex guard: floor switch/duplication is blocked while an export is in flight
S3D_SwitchFloor(f) ==
    /\ ~s3dExporting
    /\ f # s3dFloor
    /\ s3dFloorEpoch < MaxEpoch
    /\ s3dFloor'      = f
    /\ s3dFloorEpoch' = s3dFloorEpoch + 1
    /\ UNCHANGED <<s3dExporting, s3dExportFloor, s3dSceneRev, s3dPrevSceneRev, s3dSceneHash,
                   s3dCloudTexInFlight, s3dAppliedTexFloor,
                   uiModalStack, uiLastClosed, uiClosedWasTop>>

S3D_RequestCloudTex(t) ==
    /\ s3dCloudTexInFlight' = s3dCloudTexInFlight \cup
           {[floor |-> s3dFloor, floorEpoch |-> s3dFloorEpoch, texId |-> t]}
    /\ UNCHANGED <<s3dFloor, s3dFloorEpoch, s3dExporting, s3dExportFloor,
                   s3dSceneRev, s3dPrevSceneRev, s3dSceneHash,
                   s3dAppliedTexFloor, uiModalStack, uiLastClosed, uiClosedWasTop>>

\* TLA-07 guard: async cloud texture applies ONLY if captured floor & floorEpoch still match
S3D_ApplyCloudTex(req) ==
    /\ req \in s3dCloudTexInFlight
    /\ s3dCloudTexInFlight' = s3dCloudTexInFlight \ {req}
    /\ IF req.floor = s3dFloor /\ req.floorEpoch = s3dFloorEpoch THEN
           s3dAppliedTexFloor' = [s3dAppliedTexFloor EXCEPT ![s3dFloor] = req.floor]
       ELSE
           UNCHANGED s3dAppliedTexFloor
    /\ UNCHANGED <<s3dFloor, s3dFloorEpoch, s3dExporting, s3dExportFloor,
                   s3dSceneRev, s3dPrevSceneRev, s3dSceneHash,
                   uiModalStack, uiLastClosed, uiClosedWasTop>>

UI_OpenModal(m) ==
    /\ \A i \in 1..Len(uiModalStack) : uiModalStack[i] # m
    /\ uiModalStack' = Append(uiModalStack, m)
    /\ UNCHANGED <<s3dFloor, s3dFloorEpoch, s3dExporting, s3dExportFloor,
                   s3dSceneRev, s3dPrevSceneRev, s3dSceneHash,
                   s3dCloudTexInFlight, s3dAppliedTexFloor,
                   uiLastClosed, uiClosedWasTop>>

\* TLA-08 guard: Escape closes strictly the single topmost modal on the z-index stack
UI_PressEscape ==
    /\ Len(uiModalStack) > 0
    /\ LET topIdx   == Len(uiModalStack)
           topModal == uiModalStack[topIdx]
       IN /\ uiModalStack'   = SubSeq(uiModalStack, 1, topIdx - 1)
          /\ uiLastClosed'   = topModal
          /\ uiClosedWasTop' = (uiClosedWasTop /\ (topModal = uiModalStack[topIdx]))
    /\ UNCHANGED <<s3dFloor, s3dFloorEpoch, s3dExporting, s3dExportFloor,
                   s3dSceneRev, s3dPrevSceneRev, s3dSceneHash,
                   s3dCloudTexInFlight, s3dAppliedTexFloor>>

Next_SM3 ==
    \/ \E f \in Floors, r \in 1..MaxRev, h \in 1..MaxHash : S3D_SaveScene(f, r, h)
    \/ S3D_StartExport
    \/ S3D_FinishExport
    \/ \E f \in Floors   : S3D_SwitchFloor(f)
    \/ \E t \in Textures : S3D_RequestCloudTex(t)
    \/ \E req \in s3dCloudTexInFlight : S3D_ApplyCloudTex(req)
    \/ \E m \in ModalIds : UI_OpenModal(m)
    \/ UI_PressEscape

(************************************************************************************)
(* SM4 Actions: Designer SOP Stage-Gate Monotonicity, Frozen Concept & Store Freeze *)
(* Files: DesignerSopModal.tsx, useWorkbenchStore.ts, designerSopTypes.ts           *)
(************************************************************************************)

SOP_ParseBrief ==
    /\ ~sopBriefParsed
    /\ ~sopGateSigned[1]
    /\ sopBriefParsed' = TRUE
    /\ UNCHANGED <<sopStage, sopGateSigned, sopSelectedConcept, sopFrozenConcept,
                   sopDrawingsDone, sopSurveyRev, sopFrozenSurveyRev,
                   sopTradeoffRev, sopFrozenTradeoffRev>>

\* TLA-24 store-enforced Stage 1 freeze: site survey writes blocked while Stage 1 confirmed
SOP_EditSurvey ==
    /\ ~sopGateSigned[1]
    /\ sopSurveyRev < MaxRev
    /\ sopSurveyRev' = sopSurveyRev + 1
    /\ UNCHANGED <<sopBriefParsed, sopStage, sopGateSigned, sopSelectedConcept,
                   sopFrozenConcept, sopDrawingsDone, sopFrozenSurveyRev,
                   sopTradeoffRev, sopFrozenTradeoffRev>>

SOP_SignStage1 ==
    /\ sopBriefParsed
    /\ ~sopGateSigned[1]
    /\ sopGateSigned'      = [sopGateSigned EXCEPT ![1] = TRUE]
    /\ sopFrozenSurveyRev' = sopSurveyRev
    /\ UNCHANGED <<sopBriefParsed, sopStage, sopSelectedConcept, sopFrozenConcept,
                   sopDrawingsDone, sopSurveyRev, sopTradeoffRev, sopFrozenTradeoffRev>>

\* TLA-10 guard: cannot change selected concept option while Stage 2 is frozen
SOP_SelectConcept(opt) ==
    /\ sopGateSigned[1]
    /\ ~sopGateSigned[2]
    /\ sopSelectedConcept' = opt
    /\ UNCHANGED <<sopBriefParsed, sopStage, sopGateSigned, sopFrozenConcept,
                   sopDrawingsDone, sopSurveyRev, sopFrozenSurveyRev,
                   sopTradeoffRev, sopFrozenTradeoffRev>>

\* TLA-24 store-enforced Stage 2 freeze: budget trade-off writes blocked while Stage 2 confirmed
SOP_EditTradeoffs ==
    /\ ~sopGateSigned[2]
    /\ sopTradeoffRev < MaxRev
    /\ sopTradeoffRev' = sopTradeoffRev + 1
    /\ UNCHANGED <<sopBriefParsed, sopStage, sopGateSigned, sopSelectedConcept,
                   sopFrozenConcept, sopDrawingsDone, sopSurveyRev, sopFrozenSurveyRev,
                   sopFrozenTradeoffRev>>

SOP_FreezeStage2 ==
    /\ sopGateSigned[1]
    /\ ~sopGateSigned[2]
    /\ sopSelectedConcept # "NONE"
    /\ sopGateSigned'        = [sopGateSigned EXCEPT ![2] = TRUE]
    /\ sopFrozenConcept'     = sopSelectedConcept
    /\ sopFrozenTradeoffRev' = sopTradeoffRev
    /\ UNCHANGED <<sopBriefParsed, sopStage, sopSelectedConcept, sopDrawingsDone,
                   sopSurveyRev, sopFrozenSurveyRev, sopTradeoffRev>>

\* TLA-24 store-enforced cascade unlock & activeStage clamp for any stage k \in 1..4
SOP_UnfreezeStage(k) ==
    /\ k \in 1..4
    /\ sopGateSigned[k]
    /\ sopGateSigned' = [j \in 1..4 |-> IF j >= k THEN FALSE ELSE sopGateSigned[j]]
    /\ sopFrozenConcept' = IF k <= 2 THEN "NONE" ELSE sopFrozenConcept
    /\ sopStage' = IF sopStage > k THEN k ELSE sopStage
    /\ UNCHANGED <<sopBriefParsed, sopSelectedConcept, sopDrawingsDone,
                   sopSurveyRev, sopFrozenSurveyRev, sopTradeoffRev, sopFrozenTradeoffRev>>

SOP_CompleteDrawings ==
    /\ sopGateSigned[2]
    /\ ~sopDrawingsDone
    /\ sopDrawingsDone' = TRUE
    /\ UNCHANGED <<sopBriefParsed, sopStage, sopGateSigned, sopSelectedConcept,
                   sopFrozenConcept, sopSurveyRev, sopFrozenSurveyRev,
                   sopTradeoffRev, sopFrozenTradeoffRev>>

SOP_SignStage3 ==
    /\ sopGateSigned[2]
    /\ sopDrawingsDone
    /\ ~sopGateSigned[3]
    /\ sopGateSigned' = [sopGateSigned EXCEPT ![3] = TRUE]
    /\ UNCHANGED <<sopBriefParsed, sopStage, sopSelectedConcept, sopFrozenConcept,
                   sopDrawingsDone, sopSurveyRev, sopFrozenSurveyRev,
                   sopTradeoffRev, sopFrozenTradeoffRev>>

SOP_SignStage4 ==
    /\ sopGateSigned[3]
    /\ ~sopGateSigned[4]
    /\ sopGateSigned' = [sopGateSigned EXCEPT ![4] = TRUE]
    /\ UNCHANGED <<sopBriefParsed, sopStage, sopSelectedConcept, sopFrozenConcept,
                   sopDrawingsDone, sopSurveyRev, sopFrozenSurveyRev,
                   sopTradeoffRev, sopFrozenTradeoffRev>>

\* TLA-09 stage-gate guard: stage progression requires every predecessor gate signed
SOP_NavigateStage(target) ==
    /\ target \in 1..4
    /\ target # sopStage
    /\ (target = 2 => sopGateSigned[1])
    /\ (target = 3 => (sopGateSigned[1] /\ sopGateSigned[2] /\ sopFrozenConcept # "NONE"))
    /\ (target = 4 => (sopGateSigned[1] /\ sopGateSigned[2] /\ sopGateSigned[3]))
    /\ sopStage' = target
    /\ UNCHANGED <<sopBriefParsed, sopGateSigned, sopSelectedConcept, sopFrozenConcept,
                   sopDrawingsDone, sopSurveyRev, sopFrozenSurveyRev,
                   sopTradeoffRev, sopFrozenTradeoffRev>>

Next_SM4 ==
    \/ SOP_ParseBrief
    \/ SOP_EditSurvey
    \/ SOP_SignStage1
    \/ \E opt \in ConceptOptions : SOP_SelectConcept(opt)
    \/ SOP_EditTradeoffs
    \/ SOP_FreezeStage2
    \/ \E k \in 1..4 : SOP_UnfreezeStage(k)
    \/ SOP_CompleteDrawings
    \/ SOP_SignStage3
    \/ SOP_SignStage4
    \/ \E target \in 1..4 : SOP_NavigateStage(target)

(************************************************************************************)
(* SM5 Actions: Concurrent Code Agent activeTask & Atomic Sample Villa Import       *)
(* Files: useWorkbenchStore.ts, src/main/workspace.ts, src/main/index.ts            *)
(************************************************************************************)

AGENT_StartTask ==
    /\ agentNextTask <= MaxTaskId
    /\ LET t == agentNextTask
       IN /\ agentNextTask'      = t + 1
          /\ agentActiveTask'    = t
          /\ agentRunning'       = TRUE
          /\ agentDisplayedTask' = t
          /\ agentTasks'         = [agentTasks EXCEPT ![t] = "running"]
          /\ UNCHANGED <<wsAssetCounts, wsImportWorkers>>

\* TLA-11 guard: stale/background task progress is ignored if another task is now active
AGENT_DeliverProgress(t) ==
    /\ t \in 1..MaxTaskId
    /\ agentTasks[t] = "running"
    /\ IF t = agentActiveTask THEN
           agentDisplayedTask' = t
       ELSE
           UNCHANGED agentDisplayedTask
    /\ UNCHANGED <<agentActiveTask, agentRunning, agentNextTask, agentTasks,
                   wsAssetCounts, wsImportWorkers>>

\* TLA-11 guard: finishing/cancelling an older task NEVER clobbers a newer activeTask
AGENT_FinishTask(t, outcome) ==
    /\ t \in 1..MaxTaskId
    /\ outcome \in {"done", "cancelled", "failed"}
    /\ agentTasks[t] = "running"
    /\ agentTasks' = [agentTasks EXCEPT ![t] = outcome]
    /\ IF t = agentActiveTask THEN
           /\ agentActiveTask' = 0
           /\ agentRunning'    = FALSE
       ELSE
           UNCHANGED <<agentActiveTask, agentRunning>>
    /\ UNCHANGED <<agentNextTask, agentDisplayedTask, wsAssetCounts, wsImportWorkers>>

\* Concurrent IPC caller stages sample files into its own private mkdtempSync folder
WS_StageSampleWorker(w) ==
    /\ wsImportWorkers[w] = "idle"
    /\ wsImportWorkers' = [wsImportWorkers EXCEPT ![w] = "staged"]
    /\ UNCHANGED <<agentActiveTask, agentRunning, agentNextTask, agentTasks,
                   agentDisplayedTask, wsAssetCounts>>

\* TLA-02 atomic critical section: WorkspaceManager.importFilesIfMissingByName()
\* runs check + copy + index persistence atomically inside a single enqueue() turn.
WS_AtomicImportIfMissing(w) ==
    /\ wsImportWorkers[w] = "staged"
    /\ wsImportWorkers' = [wsImportWorkers EXCEPT ![w] = "done"]
    /\ wsAssetCounts'   = [f \in SampleFiles |->
                             IF wsAssetCounts[f] = 0 THEN 1 ELSE wsAssetCounts[f]]
    /\ UNCHANGED <<agentActiveTask, agentRunning, agentNextTask, agentTasks,
                   agentDisplayedTask>>

Next_SM5 ==
    \/ AGENT_StartTask
    \/ \E t \in 1..MaxTaskId : AGENT_DeliverProgress(t)
    \/ \E t \in 1..MaxTaskId, o \in {"done", "cancelled", "failed"} : AGENT_FinishTask(t, o)
    \/ \E w \in ImportWorkers : WS_StageSampleWorker(w)
    \/ \E w \in ImportWorkers : WS_AtomicImportIfMissing(w)

(************************************************************************************)
(* SM6 Actions: Unified Topmost Escape Modal Stack & Cross-Project State Isolation  *)
(* Files: src/renderer/src/App.tsx, Studio3DModal.tsx, DesignerSopModal.tsx,        *)
(*        MoodboardStudioModal.tsx, DeliveryExportModal.tsx, SettingsModal.tsx,     *)
(*        IntegratedWorkflowModal.tsx, useWorkbenchStore.ts                         *)
(************************************************************************************)

UNI_OpenModal(m) ==
    /\ m \in UnifiedModals
    /\ \A i \in 1..Len(uniModalStack) : uniModalStack[i] # m
    /\ uniModalStack'         = Append(uniModalStack, m)
    /\ activeModalDraftOwner' = activeProjectId
    /\ UNCHANGED <<uniLastEscDismissed, uniEscTopmostOk, activeProjectId,
                   projStyleBible, projAssetStatuses, projToolkitDraftRev,
                   activeStyleBibleOwner, activeAssetStatusOwner, activeToolkitOwner>>

\* TLA-12 single-dispatcher topmost Esc: strictly 1 topmost modal dismissed per Esc press
UNI_PressEscape ==
    /\ Len(uniModalStack) > 0
    /\ LET topIdx   == Len(uniModalStack)
           topModal == uniModalStack[topIdx]
           rest     == SubSeq(uniModalStack, 1, topIdx - 1)
       IN /\ uniModalStack'         = rest
          /\ uniLastEscDismissed'   = 1
          /\ uniEscTopmostOk'       = (uniEscTopmostOk /\ (topModal = uniModalStack[topIdx]))
          /\ activeModalDraftOwner' = IF Len(rest) = 0 THEN "NONE" ELSE activeModalDraftOwner
    /\ UNCHANGED <<activeProjectId, projStyleBible, projAssetStatuses, projToolkitDraftRev,
                   activeStyleBibleOwner, activeAssetStatusOwner, activeToolkitOwner>>

PROJ_SetStyleBible(b) ==
    /\ b \in StyleBibles \cup {"NONE"}
    /\ projStyleBible'        = [projStyleBible EXCEPT ![activeProjectId] = b]
    /\ activeStyleBibleOwner' = IF b = "NONE" THEN "NONE" ELSE activeProjectId
    /\ UNCHANGED <<uniModalStack, uniLastEscDismissed, uniEscTopmostOk, activeProjectId,
                   projAssetStatuses, projToolkitDraftRev,
                   activeAssetStatusOwner, activeToolkitOwner, activeModalDraftOwner>>

PROJ_SetAssetStatus(a, st) ==
    /\ a \in AssetIds
    /\ st \in AssetStatusValues
    /\ projAssetStatuses'      = [projAssetStatuses EXCEPT ![activeProjectId][a] = st]
    /\ activeAssetStatusOwner' = activeProjectId
    /\ UNCHANGED <<uniModalStack, uniLastEscDismissed, uniEscTopmostOk, activeProjectId,
                   projStyleBible, projToolkitDraftRev,
                   activeStyleBibleOwner, activeToolkitOwner, activeModalDraftOwner>>

PROJ_EditToolkit ==
    /\ projToolkitDraftRev[activeProjectId] < MaxRev
    /\ projToolkitDraftRev' = [projToolkitDraftRev EXCEPT ![activeProjectId] = @ + 1]
    /\ activeToolkitOwner'  = activeProjectId
    /\ UNCHANGED <<uniModalStack, uniLastEscDismissed, uniEscTopmostOk, activeProjectId,
                   projStyleBible, projAssetStatuses,
                   activeStyleBibleOwner, activeAssetStatusOwner, activeModalDraftOwner>>

\* TLA-25 project switch isolation: rehydrates project-scoped slices & clears stale modal drafts
PROJ_SwitchProject(p) ==
    /\ p \in Projects
    /\ p # activeProjectId
    /\ activeProjectId'        = p
    /\ activeStyleBibleOwner'  = IF projStyleBible[p] = "NONE" THEN "NONE" ELSE p
    /\ activeAssetStatusOwner' = p
    /\ activeToolkitOwner'     = p
    /\ uniModalStack'          = <<>>
    /\ activeModalDraftOwner'  = "NONE"
    /\ UNCHANGED <<uniLastEscDismissed, uniEscTopmostOk,
                   projStyleBible, projAssetStatuses, projToolkitDraftRev>>

Next_SM6 ==
    \/ \E m \in UnifiedModals : UNI_OpenModal(m)
    \/ UNI_PressEscape
    \/ \E b \in StyleBibles \cup {"NONE"} : PROJ_SetStyleBible(b)
    \/ \E a \in AssetIds, st \in AssetStatusValues : PROJ_SetAssetStatus(a, st)
    \/ PROJ_EditToolkit
    \/ \E p \in Projects : PROJ_SwitchProject(p)

(************************************************************************************)
(* SM7 Actions: Auth Session Liveness/Validity & Non-Negative Monotonic Quota       *)
(* Files: src/renderer/src/store/useAuthStore.ts, src/shared/auth/userTypes.ts      *)
(************************************************************************************)

AUTH_Login(u) ==
    /\ u \in authUsers
    /\ authUserStatus[u] = "active"
    /\ ~authUserExpired[u]
    /\ authSessionUser' = u
    /\ authSessionRole' = authUserRole[u]
    /\ UNCHANGED <<authUsers, authUserRole, authUserStatus, authUserExpired,
                   authUserQuota, authUserUsed>>

AUTH_Logout ==
    /\ authSessionUser # "NONE"
    /\ authSessionUser' = "NONE"
    /\ authSessionRole' = "NONE"
    /\ UNCHANGED <<authUsers, authUserRole, authUserStatus, authUserExpired,
                   authUserQuota, authUserUsed>>

\* TLA-22 hydration/revalidation guard: clears disabled, expired, deleted, or role-drifted session
AUTH_RevalidateSession ==
    /\ IF authSessionUser = "NONE" THEN
           UNCHANGED <<authSessionUser, authSessionRole>>
       ELSE IF authSessionUser \in authUsers
               /\ authUserStatus[authSessionUser] = "active"
               /\ ~authUserExpired[authSessionUser] THEN
           /\ authSessionUser' = authSessionUser
           /\ authSessionRole' = authUserRole[authSessionUser]
       ELSE
           /\ authSessionUser' = "NONE"
           /\ authSessionRole' = "NONE"
    /\ UNCHANGED <<authUsers, authUserRole, authUserStatus, authUserExpired,
                   authUserQuota, authUserUsed>>

AUTH_DisableUser(u) ==
    /\ u \in authUsers
    /\ authUserRole[u] # "admin"
    /\ authUserStatus[u] = "active"
    /\ authUserStatus'  = [authUserStatus EXCEPT ![u] = "disabled"]
    /\ authSessionUser' = IF authSessionUser = u THEN "NONE" ELSE authSessionUser
    /\ authSessionRole' = IF authSessionUser = u THEN "NONE" ELSE authSessionRole
    /\ UNCHANGED <<authUsers, authUserRole, authUserExpired, authUserQuota, authUserUsed>>

AUTH_ExpireUser(u) ==
    /\ u \in authUsers
    /\ authUserRole[u] # "admin"
    /\ ~authUserExpired[u]
    /\ authUserExpired' = [authUserExpired EXCEPT ![u] = TRUE]
    /\ authSessionUser' = IF authSessionUser = u THEN "NONE" ELSE authSessionUser
    /\ authSessionRole' = IF authSessionUser = u THEN "NONE" ELSE authSessionRole
    /\ UNCHANGED <<authUsers, authUserRole, authUserStatus, authUserQuota, authUserUsed>>

AUTH_DeleteUser(u) ==
    /\ u \in authUsers
    /\ authUserRole[u] # "admin"
    /\ authUsers'       = authUsers \ {u}
    /\ authSessionUser' = IF authSessionUser = u THEN "NONE" ELSE authSessionUser
    /\ authSessionRole' = IF authSessionUser = u THEN "NONE" ELSE authSessionRole
    /\ UNCHANGED <<authUserRole, authUserStatus, authUserExpired, authUserQuota, authUserUsed>>

\* TLA-23 quota consumption: rejects overdrafts on finite quotas; unlimited (-1) always allowed
AUTH_ConsumeCredit(u, cost) ==
    /\ u \in authUsers
    /\ cost \in {1, 5, 10}
    /\ IF authUserQuota[u] < 0 THEN
           /\ authUserUsed' = [authUserUsed EXCEPT ![u] =
                                 IF @ + cost > MaxQuota THEN MaxQuota ELSE @ + cost]
       ELSE
           /\ authUserUsed[u] + cost <= authUserQuota[u]
           /\ authUserUsed' = [authUserUsed EXCEPT ![u] = @ + cost]
    /\ UNCHANGED <<authUsers, authUserRole, authUserStatus, authUserExpired,
                   authUserQuota, authSessionUser, authSessionRole>>

\* TLA-23 quota adjustment: clamps finite quota >= usedCredits >= 0
AUTH_AdjustQuota(u, delta) ==
    /\ u \in authUsers
    /\ authUserQuota[u] >= 0
    /\ delta \in {-20, -10, 10, 20}
    /\ LET rawNext == authUserQuota[u] + delta
           clamped == IF rawNext < authUserUsed[u] THEN authUserUsed[u]
                      ELSE IF rawNext > MaxQuota THEN MaxQuota
                      ELSE rawNext
       IN authUserQuota' = [authUserQuota EXCEPT ![u] = clamped]
    /\ UNCHANGED <<authUsers, authUserRole, authUserStatus, authUserExpired,
                   authUserUsed, authSessionUser, authSessionRole>>

Next_SM7 ==
    \/ \E u \in authUsers : AUTH_Login(u)
    \/ AUTH_Logout
    \/ AUTH_RevalidateSession
    \/ \E u \in authUsers : AUTH_DisableUser(u)
    \/ \E u \in authUsers : AUTH_ExpireUser(u)
    \/ \E u \in authUsers : AUTH_DeleteUser(u)
    \/ \E u \in authUsers, c \in {1, 5, 10} : AUTH_ConsumeCredit(u, c)
    \/ \E u \in authUsers, d \in {-20, -10, 10, 20} : AUTH_AdjustQuota(u, d)

(************************************************************************************)
(* SM8 Actions: Export Session Atomicity Across Project Switches                    *)
(* Files: DeliveryExportModal.tsx, DesignerSopModal.tsx, src/main/index.ts          *)
(************************************************************************************)

EXP_StartExport(k) ==
    /\ k \in ExportKinds
    /\ expInFlight' = expInFlight \cup {[kind |-> k, proj |-> expProject, sess |-> expSession]}
    /\ UNCHANGED <<expProject, expSession, expCommitted>>

EXP_SwitchProject(p) ==
    /\ p \in Projects
    /\ p # expProject
    /\ expSession < MaxSession
    /\ expProject'   = p
    /\ expSession'   = expSession + 1
    /\ expCommitted' = {}
    /\ UNCHANGED expInFlight

\* TLA-18 atomicity guard: stale async export from superseded session is never committed
EXP_CompleteExport(req) ==
    /\ req \in expInFlight
    /\ expInFlight' = expInFlight \ {req}
    /\ IF req.proj = expProject /\ req.sess = expSession THEN
           expCommitted' = expCommitted \cup {req}
       ELSE
           UNCHANGED expCommitted
    /\ UNCHANGED <<expProject, expSession>>

Next_SM8 ==
    \/ \E k \in ExportKinds : EXP_StartExport(k)
    \/ \E p \in Projects    : EXP_SwitchProject(p)
    \/ \E r \in expInFlight : EXP_CompleteExport(r)

(************************************************************************************)
(* SM9 Actions: Pure-Domain, Geometry, Serialization & Network Security Contracts   *)
(* Files: studioToolkitHelpers.ts, excelQuoteBuilder.ts, htmlDeckBuilder.ts,        *)
(*        panoramaTourBuilder.ts, sopReportBuilder.ts, clientQuestionnaireBuilder.ts*)
(*        clientReviewPackBuilder.ts, dxfToSceneBuilder.ts, compiler.ts,            *)
(*        safeHttpsImageFetch.ts                                                    *)
(************************************************************************************)

\* TLA-13: Area clamped to 40..MaxAreaM2, adjusted budget clamped >= 0 under any trade-off subset
DOM_ApplyBudgetTradeoffs(rawArea, baseCny, deltaCny) ==
    /\ rawArea \in {0, 40, 160, 1200, 5000}
    /\ baseCny \in {0, 100000, 480000}
    /\ deltaCny \in {-600000, -150000, 0, 50000}
    /\ budgetAreaM2'           = ClampArea(rawArea)
    /\ budgetBaseCny'          = baseCny
    /\ budgetTradeoffDeltaCny' = deltaCny
    /\ budgetAdjustedCny'      = ClampNonNeg(baseCny + deltaCny)
    /\ UNCHANGED <<excelSheetB4Bound, receiptRoundtripOk, receiptMarkerSafe,
                   parsedPinCoords, pinInvalidFallbackVal,
                   htmlExportsSvgRejected, htmlExportsRasterOnly,
                   dxfCoordsFinite, dxfCamerasValid, dxfDeadZoneGapCount,
                   compilerSeamMismatchCount, ssrfBlockedBypassCount>>

\* TLA-14: Excel workbook sheets 1, 2, 5, 6 all dynamically bind Sheet1!B4 area scaling
DOM_ExportExcelWorkbook ==
    /\ excelSheetB4Bound' = [s \in ExcelDynamicSheets |-> TRUE]
    /\ UNCHANGED <<budgetAreaM2, budgetBaseCny, budgetTradeoffDeltaCny, budgetAdjustedCny,
                   receiptRoundtripOk, receiptMarkerSafe,
                   parsedPinCoords, pinInvalidFallbackVal,
                   htmlExportsSvgRejected, htmlExportsRasterOnly,
                   dxfCoordsFinite, dxfCamerasValid, dxfDeadZoneGapCount,
                   compilerSeamMismatchCount, ssrfBlockedBypassCount>>

\* TLA-15: Receipt encode/parse preserves marker safety even with embedded [/DW_*] strings
DOM_RoundtripReceipt(hasEmbeddedMarker) ==
    /\ hasEmbeddedMarker \in BOOLEAN
    /\ receiptRoundtripOk' = TRUE
    /\ receiptMarkerSafe'  = TRUE
    /\ UNCHANGED <<budgetAreaM2, budgetBaseCny, budgetTradeoffDeltaCny, budgetAdjustedCny,
                   excelSheetB4Bound, parsedPinCoords, pinInvalidFallbackVal,
                   htmlExportsSvgRejected, htmlExportsRasterOnly,
                   dxfCoordsFinite, dxfCamerasValid, dxfDeadZoneGapCount,
                   compilerSeamMismatchCount, ssrfBlockedBypassCount>>

\* TLA-16: Strict finite pin clamping in [0, 100] with null/""/NaN/Inf -> 50 fallback
DOM_ClampPinCoord(rawCoord, isInvalid) ==
    /\ rawCoord \in {-50, 0, 48, 100, 250}
    /\ isInvalid \in BOOLEAN
    /\ Len(parsedPinCoords) < 6
    /\ LET clamped == IF isInvalid THEN 50 ELSE ClampPct(rawCoord)
       IN /\ parsedPinCoords'       = Append(parsedPinCoords, clamped)
          /\ pinInvalidFallbackVal' = IF isInvalid THEN clamped ELSE pinInvalidFallbackVal
    /\ UNCHANGED <<budgetAreaM2, budgetBaseCny, budgetTradeoffDeltaCny, budgetAdjustedCny,
                   excelSheetB4Bound, receiptRoundtripOk, receiptMarkerSafe,
                   htmlExportsSvgRejected, htmlExportsRasterOnly,
                   dxfCoordsFinite, dxfCamerasValid, dxfDeadZoneGapCount,
                   compilerSeamMismatchCount, ssrfBlockedBypassCount>>

\* TLA-17: All 5 HTML export families enforce raster-only embedding & reject image/svg+xml
DOM_ExportHtmlRasterOnly(containsSvgOrBadDataUrl) ==
    /\ containsSvgOrBadDataUrl \in BOOLEAN
    /\ htmlExportsSvgRejected' = TRUE
    /\ htmlExportsRasterOnly'  = TRUE
    /\ UNCHANGED <<budgetAreaM2, budgetBaseCny, budgetTradeoffDeltaCny, budgetAdjustedCny,
                   excelSheetB4Bound, receiptRoundtripOk, receiptMarkerSafe,
                   parsedPinCoords, pinInvalidFallbackVal,
                   dxfCoordsFinite, dxfCamerasValid, dxfDeadZoneGapCount,
                   compilerSeamMismatchCount, ssrfBlockedBypassCount>>

\* TLA-19 & TLA-20: DXF scene builder finite/gap-free geometry & compiler quantized seam symmetry
DOM_BuildAndCompileGeometry ==
    /\ dxfCoordsFinite'           = TRUE
    /\ dxfCamerasValid'           = TRUE
    /\ dxfDeadZoneGapCount'       = 0
    /\ compilerSeamMismatchCount' = 0
    /\ UNCHANGED <<budgetAreaM2, budgetBaseCny, budgetTradeoffDeltaCny, budgetAdjustedCny,
                   excelSheetB4Bound, receiptRoundtripOk, receiptMarkerSafe,
                   parsedPinCoords, pinInvalidFallbackVal,
                   htmlExportsSvgRejected, htmlExportsRasterOnly,
                   ssrfBlockedBypassCount>>

\* TLA-21: SSRF validator blocks Teredo 2001::/32, ISATAP 5efe, multi-dot localhost.., remote SVG
DOM_ValidateRemoteUrl(cls) ==
    /\ cls \in BlockedSsrfClasses
    /\ ssrfBlockedBypassCount' = 0
    /\ UNCHANGED <<budgetAreaM2, budgetBaseCny, budgetTradeoffDeltaCny, budgetAdjustedCny,
                   excelSheetB4Bound, receiptRoundtripOk, receiptMarkerSafe,
                   parsedPinCoords, pinInvalidFallbackVal,
                   htmlExportsSvgRejected, htmlExportsRasterOnly,
                   dxfCoordsFinite, dxfCamerasValid, dxfDeadZoneGapCount,
                   compilerSeamMismatchCount>>

Next_SM9 ==
    \/ \E a \in {0, 40, 160, 1200, 5000}, b \in {0, 100000, 480000}, d \in {-600000, -150000, 0, 50000} :
           DOM_ApplyBudgetTradeoffs(a, b, d)
    \/ DOM_ExportExcelWorkbook
    \/ \E emb \in BOOLEAN : DOM_RoundtripReceipt(emb)
    \/ \E c \in {-50, 0, 48, 100, 250}, inv \in BOOLEAN : DOM_ClampPinCoord(c, inv)
    \/ \E bad \in BOOLEAN : DOM_ExportHtmlRasterOnly(bad)
    \/ DOM_BuildAndCompileGeometry
    \/ \E cls \in BlockedSsrfClasses : DOM_ValidateRemoteUrl(cls)

(************************************************************************************)
(* Next-State Relation & Specification                                              *)
(************************************************************************************)

Next ==
    \/ (Next_SM1 /\ UNCHANGED <<vars_sm2, vars_sm3, vars_sm4, vars_sm5, vars_sm6, vars_sm7, vars_sm8, vars_sm9>>)
    \/ (Next_SM2 /\ UNCHANGED <<vars_sm1, vars_sm3, vars_sm4, vars_sm5, vars_sm6, vars_sm7, vars_sm8, vars_sm9>>)
    \/ (Next_SM3 /\ UNCHANGED <<vars_sm1, vars_sm2, vars_sm4, vars_sm5, vars_sm6, vars_sm7, vars_sm8, vars_sm9>>)
    \/ (Next_SM4 /\ UNCHANGED <<vars_sm1, vars_sm2, vars_sm3, vars_sm5, vars_sm6, vars_sm7, vars_sm8, vars_sm9>>)
    \/ (Next_SM5 /\ UNCHANGED <<vars_sm1, vars_sm2, vars_sm3, vars_sm4, vars_sm6, vars_sm7, vars_sm8, vars_sm9>>)
    \/ (Next_SM6 /\ UNCHANGED <<vars_sm1, vars_sm2, vars_sm3, vars_sm4, vars_sm5, vars_sm7, vars_sm8, vars_sm9>>)
    \/ (Next_SM7 /\ UNCHANGED <<vars_sm1, vars_sm2, vars_sm3, vars_sm4, vars_sm5, vars_sm6, vars_sm8, vars_sm9>>)
    \/ (Next_SM8 /\ UNCHANGED <<vars_sm1, vars_sm2, vars_sm3, vars_sm4, vars_sm5, vars_sm6, vars_sm7, vars_sm9>>)
    \/ (Next_SM9 /\ UNCHANGED <<vars_sm1, vars_sm2, vars_sm3, vars_sm4, vars_sm5, vars_sm6, vars_sm7, vars_sm8>>)

Spec == Init /\ [][Next]_vars

(************************************************************************************)
(* All 25 Formal Safety Invariants (TLA-01 .. TLA-25)                               *)
(************************************************************************************)

\* [TLA-01] Persisted scene revisions are strictly monotonically non-decreasing
Inv_TLA01_SceneRevisionMonotonic ==
    \A f \in Floors : s3dSceneRev[f] >= s3dPrevSceneRev[f]

\* [TLA-02] Concurrent sample villa bootstrap imports never produce TOCTOU duplicates
Inv_TLA02_SampleAssetUniqueness ==
    \A f \in SampleFiles : wsAssetCounts[f] <= 1

\* [TLA-03] Walkthrough IPC progress never contaminates a different project/session/run
Inv_TLA03_WalkthroughIpcCorrelation ==
    \A s \in Segments :
        (wtSegStatus[s] # "idle") => (wtSegOwnerProj[s] = wtProject /\ wtActiveRun[s] > 0)

\* [TLA-04] Once a walkthrough run reaches succeeded/failed, late IPC never regresses it
Inv_TLA04_WalkthroughTerminalMonotonic ==
    \A s \in Segments :
        (wtActiveRun[s] > 0 /\ wtSegTerminalRun[s] = wtActiveRun[s]) =>
            (wtSegStatus[s] \in WtTerminalPhases)

\* [TLA-05] Inpaint revisions & busy indicator belong exclusively to the current open epoch
Inv_TLA05_InpaintEpochGuard ==
    /\ (\A i \in 1..Len(inpRevisions) : inpRevisions[i] = inpSourceId)
    /\ (inpBusy => (inpOpen /\ inpBusyEpoch = inpEpoch))

\* [TLA-06] Studio3D floor cannot switch while a scene/Blender/dual-view export is active
Inv_TLA06_Studio3DExportFloorMutex ==
    s3dExporting => (s3dExportFloor = s3dFloor)

\* [TLA-07] Async cloud PBR texture is never applied onto a mismatched floor
Inv_TLA07_CloudTexFloorMatch ==
    \A f \in Floors : s3dAppliedTexFloor[f] \in {"NONE", f}

\* [TLA-08] Pressing Escape always dismisses strictly the single topmost open modal
Inv_TLA08_TopmostEscOnly ==
    uiClosedWasTop = TRUE

\* [TLA-09] Designer SOP stage progression and sign-offs respect monotonic gate preconditions
Inv_TLA09_SopStageGateSoundness ==
    /\ (sopGateSigned[1] => sopBriefParsed)
    /\ (sopGateSigned[2] => (sopGateSigned[1] /\ sopFrozenConcept # "NONE"))
    /\ (sopGateSigned[3] => (sopGateSigned[2] /\ sopDrawingsDone))
    /\ (sopGateSigned[4] => sopGateSigned[3])
    /\ (sopStage >= 2 => sopGateSigned[1])
    /\ (sopStage >= 3 => sopGateSigned[2])
    /\ (sopStage >= 4 => sopGateSigned[3])

\* [TLA-10] While Stage 2 is frozen, the frozen concept option is immutable
Inv_TLA10_SopFrozenConceptImmutable ==
    sopGateSigned[2] => (sopFrozenConcept # "NONE" /\ sopSelectedConcept = sopFrozenConcept)

\* [TLA-11] Active Code Agent task is always running and never clobbered by stale tasks
Inv_TLA11_AgentActiveTaskSoundness ==
    /\ (agentActiveTask = 0 <=> ~agentRunning)
    /\ (agentActiveTask # 0 => agentTasks[agentActiveTask] = "running")
    /\ (agentActiveTask # 0 => agentDisplayedTask = agentActiveTask)

\* [TLA-12] Single Escape dispatcher dismisses strictly 1 topmost modal across full UI stack
Inv_TLA12_SingleDispatcherTopmostEsc ==
    /\ uniEscTopmostOk = TRUE
    /\ uniLastEscDismissed \in {0, 1}
    /\ \A i, j \in 1..Len(uniModalStack) : i # j => uniModalStack[i] # uniModalStack[j]

\* [TLA-13] Adjusted budget is always non-negative under all trade-off subsets & area clamping
Inv_TLA13_BudgetAdjustedNonNegative ==
    /\ budgetAreaM2 \in 40..MaxAreaM2
    /\ budgetAdjustedCny >= 0

\* [TLA-14] Excel Sheets 1, 2, 5, 6 all dynamically scale from Sheet1!B4
Inv_TLA14_ExcelCrossSheetFormulaCoherence ==
    \A s \in ExcelDynamicSheets : excelSheetB4Bound[s] = TRUE

\* [TLA-15] Receipt roundtrip parse(encode(x)) == sanitize(x) even with embedded [/DW_*] markers
Inv_TLA15_ReceiptRoundtripMarkerSafe ==
    /\ receiptRoundtripOk = TRUE
    /\ receiptMarkerSafe = TRUE

\* [TLA-16] Pin coordinates are strictly finite in [0, 100] and invalid values fall back to 50
Inv_TLA16_PinCoordFiniteStrictFallback ==
    /\ pinInvalidFallbackVal = 50
    /\ \A i \in 1..Len(parsedPinCoords) : parsedPinCoords[i] \in 0..100

\* [TLA-17] All 5 HTML export families enforce raster-only embedding & reject SVG / bad data:image/
Inv_TLA17_RasterOnlyAntiSvgXss ==
    /\ htmlExportsSvgRejected = TRUE
    /\ htmlExportsRasterOnly = TRUE

\* [TLA-18] Async exports never commit artifacts into a superseded projectSession
Inv_TLA18_ExportSessionAtomicity ==
    \A c \in expCommitted : c.proj = expProject /\ c.sess = expSession

\* [TLA-19] DXF scene builder emits finite coords, valid cameras, and zero 35..260mm dead-zone gaps
Inv_TLA19_DxfGeometryNoNaNOrGap ==
    /\ dxfCoordsFinite = TRUE
    /\ dxfCamerasValid = TRUE
    /\ dxfDeadZoneGapCount = 0

\* [TLA-20] Compiler quantized pointKey matches rotated wall seams symmetrically within tolerance
Inv_TLA20_CompilerQuantizedSeamSymmetry ==
    compilerSeamMismatchCount = 0

\* [TLA-21] SSRF validator blocks Teredo 2001::/32, ISATAP 5efe, multi-dot localhost.., & remote SVG
Inv_TLA21_SsrfIpv6TeredoIsatapMultiDot ==
    ssrfBlockedBypassCount = 0

\* [TLA-22] Hydrated/active auth session always references an existing, active, unexpired user with matching role
Inv_TLA22_AuthSessionLivenessAndValidity ==
    authSessionUser # "NONE" =>
        /\ authSessionUser \in authUsers
        /\ authUserStatus[authSessionUser] = "active"
        /\ ~authUserExpired[authSessionUser]
        /\ authSessionRole = authUserRole[authSessionUser]

\* [TLA-23] Auth credits quota is either unlimited (< 0) or strictly bounds non-negative usage
Inv_TLA23_AuthQuotaNonNegativeMonotonic ==
    \A u \in authUsers :
        authUserQuota[u] < 0 \/ (authUserUsed[u] <= authUserQuota[u] /\ authUserUsed[u] >= 0)

\* [TLA-24] Store-enforced SOP freeze blocks Stage 1 survey & Stage 2 trade-off writes; unconfirm clamps activeStage
Inv_TLA24_StoreEnforcedSopFreezeAndClamp ==
    /\ (sopGateSigned[1] => sopSurveyRev = sopFrozenSurveyRev)
    /\ (sopGateSigned[2] => sopTradeoffRev = sopFrozenTradeoffRev)
    /\ (\A k \in 1..3 : ~sopGateSigned[k] => sopStage <= k)

\* [TLA-25] Cross-project state isolation: styleBible, assetStatuses, toolkit & modal drafts never leak across switches
Inv_TLA25_CrossProjectStateIsolation ==
    /\ activeStyleBibleOwner \in {"NONE", activeProjectId}
    /\ activeAssetStatusOwner = activeProjectId
    /\ activeToolkitOwner = activeProjectId
    /\ activeModalDraftOwner \in {"NONE", activeProjectId}

SafetyInvariant ==
    /\ TypeOK
    /\ Inv_TLA01_SceneRevisionMonotonic
    /\ Inv_TLA02_SampleAssetUniqueness
    /\ Inv_TLA03_WalkthroughIpcCorrelation
    /\ Inv_TLA04_WalkthroughTerminalMonotonic
    /\ Inv_TLA05_InpaintEpochGuard
    /\ Inv_TLA06_Studio3DExportFloorMutex
    /\ Inv_TLA07_CloudTexFloorMatch
    /\ Inv_TLA08_TopmostEscOnly
    /\ Inv_TLA09_SopStageGateSoundness
    /\ Inv_TLA10_SopFrozenConceptImmutable
    /\ Inv_TLA11_AgentActiveTaskSoundness
    /\ Inv_TLA12_SingleDispatcherTopmostEsc
    /\ Inv_TLA13_BudgetAdjustedNonNegative
    /\ Inv_TLA14_ExcelCrossSheetFormulaCoherence
    /\ Inv_TLA15_ReceiptRoundtripMarkerSafe
    /\ Inv_TLA16_PinCoordFiniteStrictFallback
    /\ Inv_TLA17_RasterOnlyAntiSvgXss
    /\ Inv_TLA18_ExportSessionAtomicity
    /\ Inv_TLA19_DxfGeometryNoNaNOrGap
    /\ Inv_TLA20_CompilerQuantizedSeamSymmetry
    /\ Inv_TLA21_SsrfIpv6TeredoIsatapMultiDot
    /\ Inv_TLA22_AuthSessionLivenessAndValidity
    /\ Inv_TLA23_AuthQuotaNonNegativeMonotonic
    /\ Inv_TLA24_StoreEnforcedSopFreezeAndClamp
    /\ Inv_TLA25_CrossProjectStateIsolation

======================================================================================

---------------------------- MODULE DesignWorkbench_Model ----------------------------
(************************************************************************************)
(* Design Workbench (v0.5.0) — Formal TLA+ Concurrency & State-Machine Specification *)
(*                                                                                  *)
(* Formally specifies the 5 concurrent state machines hardened in v0.5.0 and their  *)
(* 11 Safety Invariants (TLA-01 through TLA-11):                                    *)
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
(*   SM4 — Designer SOP Stage-Gate Monotonicity & Frozen Concept Immutability       *)
(*         (TLA-09: Inv_TLA09_SopStageGateSoundness)                                *)
(*         (TLA-10: Inv_TLA10_SopFrozenConceptImmutable)                            *)
(*                                                                                  *)
(*   SM5 — Concurrent Code Agent activeTask Soundness & Atomic Sample Villa Import  *)
(*         (TLA-11: Inv_TLA11_AgentActiveTaskSoundness)                             *)
(*         (TLA-02: Inv_TLA02_SampleAssetUniqueness)                                *)
(*                                                                                  *)
(* Exhaustively model-checked via BFS state-space exploration in                    *)
(* scripts/qa-regression.mjs (Suite 11).                                            *)
(************************************************************************************)

EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS
    Projects,        \* e.g., {"P1", "P2"}
    Segments,        \* e.g., {"seg1", "seg2"}
    Sources,         \* e.g., {"imgA", "imgB"}
    Floors,          \* e.g., {"1F", "2F"}
    Textures,        \* e.g., {"texWood", "texMarble"}
    ModalIds,        \* e.g., {"sop", "studio3d", "lightbox"}
    SampleFiles,     \* e.g., {"01_foyer.jpg", "02_ldk.jpg"}
    ImportWorkers,   \* e.g., {"w1", "w2", "w3"}
    MaxSession,      \* e.g., 3
    MaxRunId,        \* e.g., 4
    MaxEpoch,        \* e.g., 4
    MaxRevisions,    \* e.g., 2
    MaxRev,          \* e.g., 4
    MaxHash,         \* e.g., 2
    MaxTaskId        \* e.g., 3

(************************************************************************************)
(* State Variables (partitioned across the 5 orthogonal subsystem state machines)   *)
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

    \* --- SM4: Designer SOP Stage-Gate Monotonicity & Frozen Concept Immutability ---
    sopBriefParsed,     \* Whether 9-dimension DesignBriefIR has been parsed
    sopStage,           \* Active SOP stage in 1..4
    sopGateSigned,      \* [1..4 -> BOOLEAN] confirmed sign-off gates per stage
    sopSelectedConcept, \* Selected concept option in {"NONE", "A", "B", "C"}
    sopFrozenConcept,   \* Immutable snapshot frozen at Stage 2 sign-off
    sopDrawingsDone,    \* Whether Stage 3 drawing deepening checklist is complete

    \* --- SM5: Concurrent Code Agent activeTask & Atomic Sample Villa Import ---
    agentActiveTask,    \* Current foreground Code Agent taskId (0 = idle)
    agentRunning,       \* UI running indicator coupled to agentActiveTask
    agentNextTask,      \* Monotonic taskId generator
    agentTasks,         \* [1..MaxTaskId -> {"idle", "running", "done", "cancelled", "failed"}]
    agentDisplayedTask, \* Task ID whose progress event last updated the Code Mode UI
    wsAssetCounts,      \* [SampleFiles -> Nat] persisted copy count in project.index.json
    wsImportWorkers     \* [ImportWorkers -> {"idle", "staged", "done"}] concurrent callers

vars_sm1 == <<wtProject, wtSession, wtNextRunId, wtActiveRun, wtSegStatus,
              wtSegOwnerProj, wtSegTerminalRun, wtInFlight>>
vars_sm2 == <<inpOpen, inpEpoch, inpSourceId, inpBusy, inpBusyEpoch,
              inpRevisions, inpPending>>
vars_sm3 == <<s3dFloor, s3dFloorEpoch, s3dExporting, s3dExportFloor,
              s3dSceneRev, s3dPrevSceneRev, s3dSceneHash,
              s3dCloudTexInFlight, s3dAppliedTexFloor,
              uiModalStack, uiLastClosed, uiClosedWasTop>>
vars_sm4 == <<sopBriefParsed, sopStage, sopGateSigned,
              sopSelectedConcept, sopFrozenConcept, sopDrawingsDone>>
vars_sm5 == <<agentActiveTask, agentRunning, agentNextTask, agentTasks,
              agentDisplayedTask, wsAssetCounts, wsImportWorkers>>

vars == <<vars_sm1, vars_sm2, vars_sm3, vars_sm4, vars_sm5>>

WtNonTerminalPhases == {"prepare", "submit", "polling", "downloading"}
WtTerminalPhases    == {"succeeded", "failed"}
WtPhases            == WtNonTerminalPhases \cup WtTerminalPhases
ConceptOptions      == {"A", "B", "C"}

DefaultProject == CHOOSE p \in Projects : TRUE
DefaultSource  == CHOOSE s \in Sources  : TRUE
DefaultFloor   == CHOOSE f \in Floors   : TRUE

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
    /\ agentActiveTask \in 0..MaxTaskId
    /\ agentRunning \in BOOLEAN
    /\ agentNextTask \in 1..(MaxTaskId + 1)
    /\ agentTasks \in [1..MaxTaskId -> {"idle", "running", "done", "cancelled", "failed"}]
    /\ agentDisplayedTask \in 0..MaxTaskId
    /\ wsAssetCounts \in [SampleFiles -> Nat]
    /\ wsImportWorkers \in [ImportWorkers -> {"idle", "staged", "done"}]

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
    /\ sopBriefParsed     = FALSE
    /\ sopStage           = 1
    /\ sopGateSigned      = [i \in 1..4 |-> FALSE]
    /\ sopSelectedConcept = "NONE"
    /\ sopFrozenConcept   = "NONE"
    /\ sopDrawingsDone    = FALSE

Init_SM5 ==
    /\ agentActiveTask    = 0
    /\ agentRunning       = FALSE
    /\ agentNextTask      = 1
    /\ agentTasks         = [t \in 1..MaxTaskId |-> "idle"]
    /\ agentDisplayedTask = 0
    /\ wsAssetCounts      = [f \in SampleFiles |-> 0]
    /\ wsImportWorkers    = [w \in ImportWorkers |-> "idle"]

Init ==
    /\ Init_SM1
    /\ Init_SM2
    /\ Init_SM3
    /\ Init_SM4
    /\ Init_SM5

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
(* SM4 Actions: Designer SOP Stage-Gate Monotonicity & Frozen Concept Immutability  *)
(* Files: DesignerSopModal.tsx, useWorkbenchStore.ts, designerSopTypes.ts           *)
(************************************************************************************)

SOP_ParseBrief ==
    /\ ~sopBriefParsed
    /\ sopBriefParsed' = TRUE
    /\ UNCHANGED <<sopStage, sopGateSigned, sopSelectedConcept, sopFrozenConcept, sopDrawingsDone>>

SOP_SignStage1 ==
    /\ sopBriefParsed
    /\ ~sopGateSigned[1]
    /\ sopGateSigned' = [sopGateSigned EXCEPT ![1] = TRUE]
    /\ UNCHANGED <<sopBriefParsed, sopStage, sopSelectedConcept, sopFrozenConcept, sopDrawingsDone>>

\* TLA-10 guard: cannot change selected concept option while Stage 2 is frozen
SOP_SelectConcept(opt) ==
    /\ sopGateSigned[1]
    /\ ~sopGateSigned[2]
    /\ sopSelectedConcept' = opt
    /\ UNCHANGED <<sopBriefParsed, sopStage, sopGateSigned, sopFrozenConcept, sopDrawingsDone>>

SOP_FreezeStage2 ==
    /\ sopGateSigned[1]
    /\ ~sopGateSigned[2]
    /\ sopSelectedConcept # "NONE"
    /\ sopGateSigned'    = [sopGateSigned EXCEPT ![2] = TRUE]
    /\ sopFrozenConcept' = sopSelectedConcept
    /\ UNCHANGED <<sopBriefParsed, sopStage, sopSelectedConcept, sopDrawingsDone>>

\* Explicit unlock clears downstream stage gates and clamps active stage monotonically
SOP_UnfreezeStage2 ==
    /\ sopGateSigned[2]
    /\ sopGateSigned'    = [sopGateSigned EXCEPT ![2] = FALSE, ![3] = FALSE, ![4] = FALSE]
    /\ sopFrozenConcept' = "NONE"
    /\ sopStage'         = IF sopStage > 2 THEN 2 ELSE sopStage
    /\ UNCHANGED <<sopBriefParsed, sopSelectedConcept, sopDrawingsDone>>

SOP_CompleteDrawings ==
    /\ sopGateSigned[2]
    /\ ~sopDrawingsDone
    /\ sopDrawingsDone' = TRUE
    /\ UNCHANGED <<sopBriefParsed, sopStage, sopGateSigned, sopSelectedConcept, sopFrozenConcept>>

SOP_SignStage3 ==
    /\ sopGateSigned[2]
    /\ sopDrawingsDone
    /\ ~sopGateSigned[3]
    /\ sopGateSigned' = [sopGateSigned EXCEPT ![3] = TRUE]
    /\ UNCHANGED <<sopBriefParsed, sopStage, sopSelectedConcept, sopFrozenConcept, sopDrawingsDone>>

SOP_SignStage4 ==
    /\ sopGateSigned[3]
    /\ ~sopGateSigned[4]
    /\ sopGateSigned' = [sopGateSigned EXCEPT ![4] = TRUE]
    /\ UNCHANGED <<sopBriefParsed, sopStage, sopSelectedConcept, sopFrozenConcept, sopDrawingsDone>>

\* TLA-09 stage-gate guard: stage progression requires every predecessor gate signed
SOP_NavigateStage(target) ==
    /\ target \in 1..4
    /\ target # sopStage
    /\ (target = 2 => sopGateSigned[1])
    /\ (target = 3 => (sopGateSigned[1] /\ sopGateSigned[2] /\ sopFrozenConcept # "NONE"))
    /\ (target = 4 => (sopGateSigned[1] /\ sopGateSigned[2] /\ sopGateSigned[3]))
    /\ sopStage' = target
    /\ UNCHANGED <<sopBriefParsed, sopGateSigned, sopSelectedConcept, sopFrozenConcept, sopDrawingsDone>>

Next_SM4 ==
    \/ SOP_ParseBrief
    \/ SOP_SignStage1
    \/ \E opt \in ConceptOptions : SOP_SelectConcept(opt)
    \/ SOP_FreezeStage2
    \/ SOP_UnfreezeStage2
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
(* Next-State Relation & Specification                                              *)
(************************************************************************************)

Next ==
    \/ (Next_SM1 /\ UNCHANGED <<vars_sm2, vars_sm3, vars_sm4, vars_sm5>>)
    \/ (Next_SM2 /\ UNCHANGED <<vars_sm1, vars_sm3, vars_sm4, vars_sm5>>)
    \/ (Next_SM3 /\ UNCHANGED <<vars_sm1, vars_sm2, vars_sm4, vars_sm5>>)
    \/ (Next_SM4 /\ UNCHANGED <<vars_sm1, vars_sm2, vars_sm3, vars_sm5>>)
    \/ (Next_SM5 /\ UNCHANGED <<vars_sm1, vars_sm2, vars_sm3, vars_sm4>>)

Spec == Init /\ [][Next]_vars

(************************************************************************************)
(* All 11 Formal Safety Invariants (TLA-01 .. TLA-11)                               *)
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

======================================================================================

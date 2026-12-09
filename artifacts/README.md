# 개발·검증 기록

이 디렉터리는 Phase별 개발 범위, 설계 결정, 구현 결과, 검증 근거와 실행 파일 승격 기록을
보관한다. 제품 사용 방법은 [사용 설명서](../docs/USER_GUIDE.md), 상세 계약과 진행 상태는
[제품 명세](../docs/PROJECT_SPEC.md)와 [개발 계획](../docs/DEVELOPMENT_PLAN.md)을 따른다.

## 현재 상태

### Phase 26 — Data Viewer Notebook · v0.26.0

분석 작업을 `.dvnb`로 저장·복원하고, 원본을 동봉하거나 이동한 파일을 재연결할 수 있다.
한 창의 여러 Notebook에서 Data·SQL·Charts를 독립적으로 관리하며, 여러 차트 시트를
오프라인 HTML이나 수정·실행 가능한 Jupyter 노트북으로 내보낸다. 사용자 안내와 빈 시작
화면, 긴 본문을 스크롤해도 계속 보이는 모달 하단 버튼까지 반영했다.

- [Phase 26 전체 기록](phase-26/README.md): 공통 모델과 저장 형식, 구현 순서 및 후속 변경의 색인.
- [구현 범위](phase-26/00-scope.md) · [테스트 계획](phase-26/10-test-plan.md) · [통합 결과](phase-26/50-integration.md) · [독립 검토](phase-26/90-review.md).
- [최신 UI 개선 검증](phase-26/multi-notebook/friendly-ui/90-review.md): 프런트엔드1,152건과 적용 대상 브라우저456건을 전체·실패·영향 범위 검증으로 확인했다. 실제 Windows 저장·재시작 복원·내보내기, 오프라인 HTML과 세 화면 크기의 모달 동작도 검증했다. 최초 실패와 수정·재검증 이력을 함께 보존한다.

현재 로컬 정식 실행 파일은 **v0.26.0**의
[data-viewer.exe](../src-tauri/target/release/data-viewer.exe)다. 2026-12-09 사용자 승인으로
검증본을 재빌드 없이 승격했으며, 크기·SHA256·이전 파일 백업은
[승격 기록](phase-26/release-promotion.json)에서 확인한다. 로컬 EXE 승격과 GitHub 릴리스
게시는 별도로 관리한다.

**Phase 26 전체 상태는 진행 중**이다. 위 구현·후속 검증과 정식 EXE 승격이 실제 OS 드롭의
남은 사람 확인, 설치된 `.dvnb` 파일 연결, 추가 Windows 배율 검증의 완료를 뜻하지는 않는다.

## 이전 Phase 기록

| Phase | 기록 |
| --- | --- |
| **25 — Data·SQL·Charts 작업 공간 개편** | [완료 기록과 검증](phase-25/README.md). 2026-12-06 완료했으며, 당시 v0.25 EXE의 승격 이력은 별도로 보존한다. |
| **24** | [차트 구현·검증](phase-24/50-integration.md) |
| **23** | [통합 검증](phase-23/50-integration.md) |
| **22** | [SQL 작업 공간 통합 기록](phase-22/50-integration.md) |
| **21** | [통합 기록](phase-21/50-integration.md) |
| **20 — CSV 변환 경량화와 Storage 안정화** | [전체 색인](phase-20/README.md). 주요 기록은 아래에 정리한다. |

과거 문서의 실행 파일 경로와 버전은 해당 검증 당시의 정보다. 현재 정식 EXE와 해시는
위 Phase 26 승격 기록을 따른다. Phase 0~19 역시 과거 이력으로 유지하며, 각 완료 여부는
해당 Phase의 검토 기록과 개발 계획을 기준으로 확인한다.

### Phase 20 주요 기록 (2026-11-04)

사용자 지시로 경량화와 Storage 수정 전체를 [Phase 20](phase-20/README.md)에 통합했다.
당시 대응 번호·실제 내장 버전은 0.20.0이며, 현재 정식 실행 파일은 위 v0.26.0으로 교체됐다.
전용 입력은 `fixtures/phase-20/`에 있다.
이동 전 기록은 [기존 승격 목록](phase-20/prior-promotion-manifest.json), 당시 경로·무결성은
[이동 목록](phase-20/30-relocation.json)과 [빌드 기록](phase-20/20-build.json)을 따른다.
승격 뒤 사용자 지시에 따라 원래 위치의 동일 사본 380개(129.78MiB)를 삭제했다.
[삭제·보존 경로와 해시](phase-20/prior-duplicate-cleanup.json)를 기록했으며, 현재 빌드에 필요한 소스와 harness는 유지했다.

- [개발 실행·작업 효율 규칙](development-workflow/README.md): 고정 검증 진입점과 범위·승인·종료 기준.
- [Storage 소수 GiB 입력 수정](phase-20/storage-decimal/90-results.md): 0.3GiB 저장·재열기 및 실제 앱 적용, frontend 414개와 3개 viewport 검증.
- [작은 저장 한도에서 여러 CSV 준비 오류 수정](phase-20/storage-pressure/90-results.md): 0.5~1GiB 예약,
  원본 hardlink 과금·캐시 재열기·외부 변환기 예산 검사를 수정했다. Rust 314개와 실제 두 한도 검증 PASS.
  [독립 검토](phase-20/storage-pressure/95-review.md)에서 이번 버그 수정 범위를 승인했다.
- [CSV native Parquet 변환 정식 artifacts](phase-20/native/README.md): 구현 snapshot, 확대 테스트,
  성능·수정된 EXE 크기, 실제 Tauri 증거, 실행 파일 해시와 Timestamp fixture를 보존한다.
  검증된 비교 구현이며 제품 반영·Phase 완료·외부 배포를 뜻하지 않는다.

## Phase별 파일

| 파일 | 소유자 | 내용 |
| --- | --- | --- |
| `phase-N/README.md` | 루트 Orchestrator | 현재 상태, 실행 파일 정보와 상세 기록 링크 |
| `phase-N/00-scope.md` | 루트 Orchestrator | 목표, 계약, Agent, 파일 소유권, 테스트 |
| `phase-N/10-test-plan.md` | 루트 Orchestrator | 테스트 ID, 계층, fixture, 기대 결과, 담당 역할 |
| `phase-N/50-integration.md` | 루트 Orchestrator | 구현 결과, 변경 파일, 통합 테스트, 위험 |
| `phase-N/90-review.md` | 루트 Orchestrator | 독립 검증 결과와 Phase 완료 판정 근거 |
| `phase-N/ui/visual-review.md` | Quality Agent | screenshot 이미지 검토 결과 |
| `phase-N/ui/interaction-results.md` | Quality Agent | 키보드·마우스·상태 전환 결과 |
| `phase-N/release-promotion.json` | 루트 Orchestrator | 승인된 정식 EXE의 버전·경로·해시와 검증 출처 |

세부 파일 이름과 배치는 해당 Phase의 색인을 따른다. 스크린샷, DOM geometry 원본과
네이티브 실행의 중간 JSON은 `phase-N/ui/` 또는 `.tmp/phase-N/` 등에 로컬 증거로 보관하며
Git에 추가하지 않는다. 실행 파일도 artifacts에 넣지 않는다. 정식 승격 기록 등 유지 대상
메타데이터는 `.gitignore`의 예외 규칙을 따른다.

Agent는 같은 파일을 동시에 수정하지 않는다. 조정 Markdown은 루트 Orchestrator가 기록하고,
UI 증거는 지정된 Agent가 고유 파일에 기록한다. 루트는 증거의 완전성과 최종 판정을
통합한다.

## 기록 원칙

- 코드와 요구사항의 source of truth는 저장소 소스와 `docs/` 문서다.
- artifact에는 재현 명령, 실제 결과, 실행하지 못한 테스트를 기록한다.
- 구현 완료, 독립 검증 PASS, 로컬 EXE 승격, Phase 전체 완료와 외부 배포를 구분한다.
- 정식 기록 편입과 EXE 교체는 사용자 승인을 따른다. 임시 로그 저장이나 일반 빌드만으로 승격하지 않는다.
- 이전 기록을 덮어써야 하면 `artifacts/archive/`에 보존한다.
- 반복된 실패와 하네스 규칙 변경은 `improvement-log.md`에 남긴다.

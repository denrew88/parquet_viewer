# 개발 계획

## Phase 26 — Data Viewer Notebook · 진행 중

완료된 Phase 25를 기반으로 `.dvnb` 분석 작업 저장·복원, 원본 동봉·재연결,
독립 HTML과 Jupyter `.ipynb` ZIP 내보내기를 하나의 Phase로 구현한다.
형식 이름은 **Data Viewer Notebook**이며 Jupyter 파일과 구분한다.

공통 영구 ID·출처 모델 → 저장·복원 → 원본 동봉·재연결 → HTML → Jupyter →
통합 검증 순서로 진행한다. 실행 결과의 SQL·소스 구성과 현재 편집기 초안을 분리한다.
선택 블록·고정 결과는 타입 보존 Parquet를 필수 저장하며 일반 마지막 결과는 옵션이다.
복원은 SQL을 자동 실행하지 않는다. 정확한 범위와 사전 43개 검증 항목은
[정식 Phase 기록](../artifacts/phase-26/README.md)의 [범위](../artifacts/phase-26/00-scope.md)와
[테스트 계획](../artifacts/phase-26/10-test-plan.md)에 둔다.

공통 모델과 저장·복원·재연결·두 공유 형식의 구현을 마쳤다. 전체 회귀와 관련 재검증,
실제 Tauri 저장·열기·재시작·수명·취소, 오프라인 HTML, 독립 Jupyter 환경의 전체 실행과
SQL·차트 변경 후 재실행을 확인했다. 100만·1,000만 행과 1GiB 원본을 측정했고,
발견한 CSV 복원 재탐색을 수정한 뒤 1GiB 저장·열기·취소를 다시 확인했다.
정확한 개수·크기 상한과 초과값, ZIP64의 희소 파일 경계, 실제 생성한 Python 문자열
공격 사례의 보완 검증도 통과했다. 일반 앱 ID 후보에서도 CSV·Parquet의 외부 참조 저장,
프로세스 재시작 후 복원, 동봉본에서 외부 참조로 재저장을 확인했다. 설치된 `.dvnb` OS
연결·실제 추가 Windows 배율과 다중 Notebook의 실제 OS 드롭에 대한 남은 사람 확인이 있다.
필수 관문을 모두 충족하기 전에는 완료로 바꾸지 않는다.
2026-12-09 사용자 지시로 기존 설계·검증 요약을 `artifacts/phase-26`에 정식 편입했다.
이어서 사용자 승인으로 검증된0.26.0 EXE를 `src-tauri/target/release/data-viewer.exe`로
승격했다. [승격 기록](../artifacts/phase-26/release-promotion.json)에 동일성 해시와 이전 파일
백업 경로를 남겼다. 미실행 관문은 그대로 유지하며 외부 릴리스를 게시하지 않았다.

2026-12-07 후속 요청으로 Jupyter 내보내기의 핵심 분석을 별도 계산 모듈에서 노트북
셀로 옮겼다. 성공 SQL, 필터·변환, 집계·통계와 Plotly 생성 코드를 직접 수정·실행하며
타입 보존 읽기만 보조 모듈에 둔다. 사용자는 앱과 완전히 같은 통계·표본보다 분석 과정을
이해하고 바꾸는 것을 우선했다. 고정 결과·선택 블록과 최신 결과 추종은 구분한다.
실제 Windows 후보에서 6종 차트와 사용자 SUM·violin 분석을 두 모드로 내보낸 ZIP4개,
각 전체 실행과 SQL·차트 수정 실행, 계산 경계21건과 타입·공격 문자열을 검증했다.
관련 Rust70건, 중단 전 결과와 미완료 항목 재개를 합친 전체580건(기존19건 제외),
Clippy와 Python IO9건을 확인했다. 자세한 결과는
[가독성 개선 검증 초안](../artifacts/phase-26/readable-notebook/50-integration.md)과
[독립 검토](../artifacts/phase-26/readable-notebook/90-review.md)에 둔다.
후보는 `src-tauri/target/release/candidates/phase-26-notebook-readable/data-viewer.exe`이며
정식 EXE와 이전 SUM 수정 후보는 보존한다. 위 설치·배율 관문과 Phase 전체 상태는 유지한다.

2026-12-08 후속 요청은 `.ipynb`를 독립적으로 읽는 사람을 위한 추가 정리다. `.dvnb`의
영구 ID는 유지하되 내보내기 단계에서 연결을 해소하고, 노트북의 앱 ID·복원 그래프·
저장 확대 호환성 코드를 제거한다. 실제 이름과 성공 SQL, 선택된 처리·통계와 직접
Plotly 코드를 순서대로 생성한다. `.dvnb`·앱 UI의 재설계와 정식 승격은 포함하지 않는다.
검증 범위는 [후속 범위](../artifacts/phase-26/human-notebook/00-scope.md)와
[추적 계획](../artifacts/phase-26/human-notebook/10-test-plan.md)에 따라 통합 검증을 마쳤다.
실제 Windows 내보내기 4개와 각 기본·관측·편집 노트북의 새 커널 실행을 확인했다.
SQL 열 추가·역순 출력 후 실제 스키마와 Arrow 타입·NULL·값·명시된 행 순서를 비교했고,
고정 결과·선택 블록 불변, 타입 경계, 계산23건·문자열8건·공격 문자열 실행을 확인했다.
사용자 SUM·violin 예제는 코드317행에서107행으로 줄었다. 전체 Rust586건 중567건 통과,
기존19건 제외이며 Clippy와 Python IO11건도 통과했다. 결과와 Python 실행 비용은
[추가 정리 검증 초안](../artifacts/phase-26/human-notebook/50-integration.md)에 기록한다.
새 후보는 `src-tauri/target/release/candidates/phase-26-notebook-human/data-viewer.exe`다.
기존 정식 산출물과 전체 Phase의 설치·배율 관문은 유지한다.

### 2026-12-08 — 여러 Notebook과 여러 시트 내보내기

사용자 선택에 따라 한 창의 Notebook 탭마다 Data·SQL·Charts와 미저장 상태를 독립 보존한다.
New/Open은 작업을 추가하고, 이미 열린 저장 경로는 기존 탭으로 이동한다. Ctrl+S는 현재
Notebook에 적용하며 기존 Ctrl+W의 Data 파일 닫기는 유지한다. Notebook 닫기는
Ctrl+Shift+W와 탭의 닫기 버튼을 사용한다. 창 닫기는 모든 작업의 저장 결정을 먼저 모으고
취소 시 어느 탭도 폐기하지 않는다. 저장 경로 충돌과 늦게 도착한 응답도 작업별로 처리한다.

HTML·Jupyter 내보내기에서 여러 시트를 선택하며 시트·카드의 원래 순서를 유지한다.
Jupyter는 공통 입력·성공 SQL 다음에 실제 시트 이름과 카드 제목·입력 설명을 표시한다.
선택하지 않은 시트만의 의존성은 포함하지 않는다. 같은 SQL 문자열이라도 서로 다른
과거 결과와 소스 구성은 합치지 않는다. 기존 12시트·288카드 내보내기 상한을 유지한다.

Notebook 최대64개는 방어적 개수 상한이며 대용량 작업64개의 성능 보장이 아니다.
문서·결과·선택 블록·임시 공간 한도는 프로세스 전체에서 공유한다. 탭 목록 자체의 앱
재시작 자동 복원은 포함하지 않으며 각 작업은 `.dvnb`로 저장한다. 포맷 버전은 바꾸지 않는다.
정확한 계약과 검증은 [범위](../artifacts/phase-26/multi-notebook/00-scope.md),
[계획](../artifacts/phase-26/multi-notebook/10-test-plan.md),
[실행 기록](../artifacts/phase-26/multi-notebook/50-integration.md)에 둔다.
구현과 자동 검증을 마쳤다. Rust577건(기존19건 제외), 최종 프런트엔드1120건,
전체 브라우저401건(기존4건 제외)과 수정 영향 범위51건을 확인했다. 실제 Tauri에서
두 작업의 동일 영구 ID 복원·서로 다른 CSV 설정·저장 충돌·창 닫기 취소·한 작업 닫기 후
다른 작업 조회·전체 닫기 후 자원 해제를 확인했다. 100만 행 Parquet를 각각 연 상태의
20회 전환은 약2.01초이며 활성 조회12개와 SQL 조회 임시 공간1,128,826바이트는 그대로였다.
메모리는 전환 전후 값으로만 기록하며 최대 사용량이나64개 대형 작업 성능으로 해석하지 않는다.
두 Jupyter 모드의 전체 셀·SQL 및 차트 수정 실행과 HTML 차트6종의 실제 오프라인 검증도
통과했다. 실제 OS 드롭은 후보 창을 준비해 사람의 확인을 요청한 상태이며, 그 항목을
검증하기 전에는 이 후속 범위도 최종 완료 처리하지 않는다.
별도 후보는 `src-tauri/target/release/candidates/phase-26-notebook-multi/data-viewer.exe`다.
정식 EXE와 이전 후보, Phase 전체의 설치·배율·승격 관문은 유지한다.

### 2026-12-09 — Notebook 상단 메뉴와 탭 표시 조정

Notebook 탭을 파일 탭과 같은12px 글꼴로 맞추고 선택·미저장·닫기 표시를 정리했다.
Notebook 메뉴는 탭 줄 왼쪽으로 옮기며 현재 작업의 메뉴 하나만 표시한다. 중복된 아래
작업 이름은 접근성 상태로 유지하고 시각적으로 숨겨 Data·SQL·Charts 버튼이 수정 상태
변경에 따라 움직이지 않게 한다. 검증용 공격 문자열을 표시한 원본 fixture는 보존하고,
일반 제목의 별도 예제 복사본을 준비했다. 실제 사용자 제목을 자동 변환하는 기능은 아니다.

범위·소유권과 NUI01–09 사전 계획은
[UI 후속 기록](../artifacts/phase-26/multi-notebook/ui-followup/50-integration.md)에 연결한다.
전체 프런트엔드1122건, 관련 브라우저15건과 세 화면 크기의 실제 이미지 검토가 통과했다.
전체 브라우저413건(기존4건 제외)과 최종 버튼 외형의 영향 범위15건도 통과했다.
메뉴와 `+`를 문서 탭과 구분하는 여백·테두리·둥근 모서리 버튼으로 추가 조정했다.
이 외형의 최종 후보 빌드와 실제 native 검증도 통과했으며, 후보 경로는
`src-tauri/target/release/candidates/phase-26-notebook-ui/data-viewer.exe`다.
기존 후보·정식 EXE·원래 수동 드롭 확인 창과 전체 Phase의 남은 관문은 보존한다.

### 2026-12-09 — Notebook 전역 탐색을 왼쪽으로 분리

사용자 요청에 따라 위쪽 Notebook 줄을 전역 왼쪽 사이드바로 대체한다. New/Open은 위에,
작업 목록은 세로로 두고 각 행의 `⋯`에서 저장·원본·공유·닫기를 선택한다. 오른쪽은 선택한
작업의 Data·SQL·Charts이며 기존 런타임과 독립 상태를 재사용한다. 기본220px, 조절160–320px,
접힘40px이며 좁은 창에서는 펼친 목록이 분석 화면을 덮는다. 폭·접힘은 창 UI 상태로만 유지한다.

구현 전 SB01–12 계획과 소유권을 고정했다. 범위와 회귀 수정·실행 결과는
[사이드바 통합 기록](../artifacts/phase-26/multi-notebook/sidebar/50-integration.md),
[독립 검토](../artifacts/phase-26/multi-notebook/sidebar/90-review.md)에 둔다.
이번 UI 범위의 구현·검증을 마쳤다. 관련 단위197건을 기본 실행과 실패 범위 재검증으로
확인했고, 정적 검사도 통과했다. 전체 브라우저 실행에서 발견한 포커스 복귀·최소 화면
원본 탭 넘침을 수정했으며, 핵심18건과 나머지 영향 범위67건을 재검증했다. 적용 대상
423건의 회귀와 세 화면 크기의 실제 이미지 검토를 완료했다. 기존 제외4건과 최소 창에서만
적용하는 목록 스크롤의 나머지2건은 구분해 기록한다.
최종 Windows 후보에서 실제 열기·Save as·Ctrl+S 옵션 취소·HTML 취소·닫기 취소와 행 포커스,
너비 조절·접기·작업 상태 보존을 확인했다. 후보 경로는
`src-tauri/target/release/candidates/phase-26-notebook-sidebar-final/data-viewer.exe`다.
정식 EXE와 이전 후보·사용 중인 예제 창은 보존하며 별도 후보 경로를 사용한다.
전체 Phase의 OS 드롭·설치 연결·추가 배율·정식 승격 관문은 이 UI 변경과 구분한다.

### 2026-12-09 — Notebook 행 메뉴·바로 닫기와 차트 빈 공간 선택

Notebook 행 우클릭과 ContextMenu·Shift+F10에서 기존 작업 메뉴를 열며, 펼친 행에는 바로
닫는 버튼을 둔다. 접힌 레일에서도 메뉴를 사용할 수 있고, 취소는 실제 눌렀던 행·버튼으로
초점을 돌린다. 차트는 실제 그래프와 컨트롤을 제외한 머리글·원본 설명·하단·빈 대기 영역·
확대 안내 여백에서 선택한다. 제목·설정·확대·내보내기·크기 조절의 고유 동작은 유지한다.

전체 프런트엔드1142건, 전체 브라우저438건(제외6건)을 확인했다. 실제 Windows 검증에서
이전 작업의 그리드 스크롤 복원이 현재 메뉴를 닫는 결함을 찾아 기준 위치에 영향을 주는
스크롤만 처리하도록 수정했다. 추가 단위 테스트와 세 화면 크기 회귀3건, 영향 범위79건을
통과했다. 최종 후보에서 같은 이전 작업 스크롤이 실제 재발해도 메뉴가 유지되는 것과,
원본 열기·저장·닫기 취소·차트 빈 공간 선택 및 선택한 임시 카드만 삭제하는 동작을 확인했다.
정확한 실행·독립 판정은 [후속 통합 기록](../artifacts/phase-26/multi-notebook/sidebar-actions/50-integration.md)과
[독립 검토](../artifacts/phase-26/multi-notebook/sidebar-actions/90-review.md)에 둔다.
후보는 `src-tauri/target/release/candidates/phase-26-workspace-actions-fixed/data-viewer.exe`이며
기존 정식 EXE·이전 후보·사용 중인 창은 보존한다. 전체 Phase와 정식 승격 관문은 유지한다.

### 2026-12-09 — 사용자 안내·빈 시작 화면과 정식 기록 편입

저장·복원·원본 재연결·열 대응 검토·HTML·Jupyter 안내를 영어로 다듬었다. 저장할
데이터와 외부 원본의 필요성, SQL 초안과 결과를 만든 SQL, 표본·집계와 원본 전체,
확대 초기 보기와 실제 공유 범위의 차이를 설명한다. Jupyter에는 적용되지 않는 HTML
초기 보기 선택을 숨기고 Plotly 계산·표시 차이와 환경 준비를 안내한다.

시작과 마지막 Notebook 닫기는 작업이 없는 시작 화면으로 돌아간다. 명시적 New/Open,
데이터 열기·드롭에서 작업을 만들고 선택 취소는 빈 탭을 남기지 않는다. `Untitled N`은
현재 열린 표시 이름에서 가장 작은 빈 번호를 사용하며 런타임·원본 소유권은 새로 만든다.
긴 설명으로 작은 창의 Save 버튼이 처음 화면 밖으로 밀리는 회귀를 찾아, Notebook 모달을
고정 제목·스크롤 본문·항상 보이는 하단 버튼으로 고쳤다. 기존 초기 hit-test 기준은 유지한다.

전체·실패 항목·영향 범위 재검증과 실제 Windows/오프라인 검증은
[후속 통합 기록](../artifacts/phase-26/multi-notebook/friendly-ui/50-integration.md)과
[독립 검토](../artifacts/phase-26/multi-notebook/friendly-ui/90-review.md)에 연결한다.
사용자 지시에 따라 이 Phase의 설계·계획·검증 요약을 `artifacts/phase-26`에 정식 편입했다.
테스트 이미지와 중간 JSON, 대형 입력은 커밋 대상으로 추가하지 않는다. 실행 파일의 정식
교체 및 Phase 전체 완료와는 구분하며 기존 정식 EXE·사용 중인 후보 창은 보존한다.

후속 범위 FU01–12는 독립 검토 PASS다. 전체와 실패·영향 범위 재검증을 합쳐 프런트엔드
1,152건, 적용 대상 브라우저456건을 통과했다(기존 브라우저 제외6건 유지). 수정된 새 EXE의
실제 Windows 파일 선택·저장·완전 재시작 복원·두 공유 형식, 오프라인 HTML과 초기 버튼
hit-test를 확인했다. 검증 후보를 사용자 승인으로 재빌드 없이 정식 경로
`src-tauri/target/release/data-viewer.exe`에 승격했다. 버전0.26.0과 검증된 해시가 일치한다.
이전 정식 EXE는 rollback 폴더에 보관하며 전체 Phase의 별도 수동 관문은 유지한다.

## Phase 25 — Data·SQL·Charts 작업 공간 개편 · 완료 (2026-12-06)

### 2026-12-06 — 최종 완료 검증

현재 정식 EXE에서 사용자가 Data·SQL·Charts 각각의 실제 파일 드롭, 같은 파일 중복 방지,
Esc 취소와 Open file의 네이티브 파일 선택 창 열기를 확인했다. 준비한 SQL 초안과
`OS Drop Sheet` 이름도 유지됐다. Agent는 native 접근성 트리에서 서로 다른 6개 문서의
행 수와 실제 값을 확인했고 입력 파일 해시가 변하지 않은 것을 확인했다.

기존 자동 회귀와 실제 WebView2 검증에 이 확인을 합쳐 독립 검토를 PASS로 마무리했다.
별도의 native drag-out leave는 추가 관찰로서 미실행이며 기존 browser/component leave 검증과
구분한다. 이번 완료 처리에서는 제품 코드·정식 EXE를 변경하거나 재빌드하지 않았다.
[전체 통합 결과](../artifacts/phase-25/50-integration.md)와
[최종 독립 검토](../artifacts/phase-25/90-review.md)에 검증 범위와 한계를 기록한다.

### Settings 개편과 관리 폴더 열기 — 정식 EXE 반영

CSV·SQL·Copy·Display·Storage의 category 탐색, 공통 글꼴·control 크기와 읽을 수 있는 표시
예제를 적용한다. SQL heading 배치와 Reset formats 위치를 정리하고 category 전환 중 초안·
오류·캐시 이동을 유지한다. Storage의 각 실제 경로에 Open folder를 제공하며 backend가
현재 설정으로 대상 폴더를 검증한다. 경로 조회·열기는 폴더를 만들거나 SQL 엔진을 초기화하지 않는다.

범위·테스트 계획·검증과 독립 검토는 [Settings 기록](../artifacts/phase-25/settings/50-integration.md)에
보관한다. 브라우저 전체 실행과 실패 항목 재실행으로359건을 확인했고 기존4건은 건너뛰었다.
Rust491건과 최종 Settings 단위 테스트50건을 통과했다. 동일 후보의 실제 두 버튼을 클릭한 뒤
탐색기 주소 표시줄에서 CSV 캐시와 query-temp 경로를 각각 확인했다. 자동 검사의 창 재사용
판정 실패는 그대로 보존하고 실제 조작 결과를 별도 기록했다.

2026-11-16 사용자 승인으로 v0.25.0 EXE를 재빌드 없이 정식 경로에 복사했다. 실행 파일은
`src-tauri/target/release/data-viewer.exe`,62,542,848바이트이며 SHA-256은
`176B5037FED2F67F8C518BB66B10988B43F07426FA8A61643CEC650B14F3F07E`다.
후속 수정으로 SQL 임시 저장 공간 설명과 Reset 버튼 사이에12px 여백을 추가했다. 정적 검사와
세 화면 크기의 Settings 검사를 통과한 재빌드 후보를 사용자 승인으로 그대로 승격했다.
이 CSS 수정본의 native 검사는 재실행하지 않았으며, 이전 EXE의 탐색기 검증은 이전 해시의
증거로 보존한다. 이전 승격 기록은 보존했다. 당시 남았던 OS 파일 드롭 gate는 상단의
2026-12-06 최종 확인으로 해소했다.

### 2026-11-16 — 이전 SQL 결과 탐색·선택 EXE 반영

사용자 승인으로 검증한 v0.25.0 후보를 `src-tauri/target/release/data-viewer.exe`에 그대로 복사했다.
재빌드 없이 SHA-256 일치를 확인했으며, 실행 파일은 62,455,808바이트다.
[당시 승격 기록](../artifacts/phase-25/promotion-history/2026-11-16-sql-scale-ctrl-a.json)에 해시·이전 실행 파일 해시·검증 결과를 보관한다.
이번 반영은 로컬 정식 EXE 교체이며 설치 파일 생성이나 외부 릴리스 게시는 포함하지 않는다.

### SQL 결과 Ctrl+A — 정식 EXE 반영

열 헤더·너비 조절 손잡이·표 도구 모음에 초점이 남으면 Ctrl+A가 무시되던 동작을 수정했다.
입력칸·SQL 편집기·대화상자의 텍스트 선택은 유지하며, 현재 SQL 결과/필터 보기의 전체 논리
범위를 선택한다. 끝 열이 세로 스크롤바에 가려지는 경우도 끝 여백으로 보정했다.
프런트엔드 전체 942건, 세 창 크기의 전체 브라우저 회귀 350건을 통과했고 기존 4건은 건너뛰었다.
최종 후보의 실제 Windows WebView2에서도 헤더 초점에서 1,000,257행 전체 선택을 확인했다.
아래 정식 EXE에 반영했다.

### SQL 원본 전체 탐색과 큰 결과 선택 — 정식 EXE 반영

현재 후속 범위는 SQL의 Tables/Query/Source Data 두 경계 크기 조절, 원본 파일 전체 페이지
탐색과 Data/Schema·파일 전환, SQL 결과 100만 행 고정 상한 제거다. 결과는 기존 디스크·배치·시간
한도로 관리하며 행 수·좌표는 JavaScript 정밀도 범위 안에서 전달한다. 큰 SQL 선택 차트는
메모리에 셀을 복사하지 않고 결과·정렬/필터 보기와 선택 범위를 보관한다. 마지막 차트가 해제될 때까지
스냅샷 수명을 유지하고 6종 차트·확대 상세·SVG에서 같은 범위를 읽는다. 클립보드 한도는 유지한다.
초안 범위와 사전 테스트 계획은 `.tmp/phase-25/sql-scale/`에 기록했으며, 검증한 후보를
2026-11-16 사용자 승인으로 정식 실행 경로에 반영했다.

브라우저 전체 실행과 실패 범위 재실행으로 347건을 확인했으며 기존 4건은 건너뛰었다.
새 원본 패널로 좁아진 결과 영역의 필터 팝업·검색 버튼과 상태 표시·첫 행 잘림도 수정했다.
100만 행 초과 SQL의 페이지·경계 이동·전체 Parquet 내보내기, 메타데이터만 보관하는 선택과
정렬/필터 보기 수명은 Rust에서 검증했다. 마지막 화면을 포함한 Windows 후보와 실제 WebView2
검증도 통과했다. 1,000,257행 원본·SQL 결과, 67,017,219바이트 이상의 선택 범위, 6종 차트와
재실행·탭/원본 닫기·복제 후 결과 유지를 확인했다. 후속 Ctrl+A 수정본에서 이 fixture의 선택
캡처는 UI 동작을 포함해 372ms였다. 셀 배열을 만들지 않는 증거는 별도 Rust 읽기 감사와 함께 기록했다.
당시 SQL 후속 정식 EXE는 `src-tauri/target/release/data-viewer.exe`이며 SHA-256은
`F303CC4808A98724088529B7A546C4EF249117481E5AD7CBFB826FC6D0CE5D59`다.
현재 정식 EXE의 해시와 해소된 OS 파일 드롭 검증은 상단 완료 기록을 따른다.

상단 공통 탐색과 **Files** 목록을 사용해 파일, SQL 탭, 차트 시트 사이를 오간다.
Data의 **Open in New SQL Tab**, **Create Chart from Selection**, **Related Work**를
각 작업의 진입점으로 둔다. SQL의 Tables에서 선택한 파일과 Charts에서 선택한 카드의
데이터 소스는 **Source Reference**로 확인한다.

Data와 SQL 결과 그리드의 열 헤더에 Shift 연속 선택과 Ctrl 개별 선택을 적용한다.
사용자가 고른 열 ID만 차트와 복사에 전달한다. 전체 파일 선택은 기존 배치 읽기 경로를
사용한다. UI 문구는 영어로 제공하고 창 전체 파일 드래그 앤 드롭을 검증한다.

완료 조건은 작업 공간을 왕복할 때 탭·시트·선택 상태 유지, 파일·실행 결과 식별자 일치,
선택 열의 정확한 투영, 세 창 크기의 브라우저 검증과 실제 Windows WebView2 검증이다.
개발 중 검증 후보는 0.25.0으로 식별한다. 정식 산출물 승격은 후보 검증 뒤 별도로 기록한다.

세 창 크기에서 브라우저 회귀 테스트 320건을 통과했다. 전체 실행에서 실패한 항목은 수정 후
대상 테스트로 확인했다. 기존 조건에 따른 건너뜀은 4건이다. Rust SQL 테스트 44건을 통과했다.
별도 후보 EXE는 Windows Application Control에 차단됐다. 이후
`src-tauri/target/release/data-viewer.exe`에 v0.25.0을 직접 빌드하고 해당 경로에서
실제 WebView2의 작업 공간 전환, SQL 결과·파일 미리보기, 다중 열 차트 생성과 실행 상태를
검증했다. 당시 대기했던 탐색기 파일 드롭의 실제 OS 입력 검증은 2026-12-06 완료 기록으로 해소했다.

### 희소 데이터 표현과 SQL 탭 인라인 이름 편집

산점도 격자, 선 그래프의 관측 구간, 작은 분포 그룹의 원본값과 양쪽 이상치 극값을 보존한다.
정확한 히스토그램 빈과 막대의 작은 집계값에는 표식을 표시하고, 표시 목록 밖 범주는
검색하거나 페이지를 넘겨 확인할 수 있게 한다. 확정된 확대와 그룹 상세는 원본 세대에
귀속된 임시 투영 인덱스를 재사용한다. SQL 탭 이름은 더블클릭 또는 F2로 제목 위치에서 편집한다.

Rust 테스트 471건을 통과했다. 브라우저 전체 실행의 314건과 수정 후 대상 재실행의 12건을
통과했으며 기존 4건은 건너뛰었다. Rust 읽기 감사에서는 두 번째 상세 조회부터 원본을 추가로
읽지 않았고, 화면 검증에서는 표본에 없던 점과 목록 밖의 단일 관측 그룹을 복원했다.
최종 Windows 검증 후보의 WebView2에서 SQL 탭 인라인 편집과 차트 상세 IPC를 확인했다.
100만 행 Parquet 두 개와 CSV 한 개에서 첫 상세 인덱스 준비는 3.0~7.0초였고, 이후 좁은
범위 조회의 p95는 41~46ms였다. 이 수치는 각 fixture에서 좁은 범위 20건을 측정한 결과다.

### 차트 원본 미리보기와 카드 조작

캡처한 선택 범위의 원본 셀을 Source Reference에서 최대 6행·8열로 조회한다. 원본이 닫힌
뒤에도 저장된 값을 표시하고, 차트 열을 강조하며 전체 행 수를 함께 확인한다. 그래프 바깥의
카드 영역으로 선택하고 Delete 또는 우클릭 메뉴로 삭제한다. 우클릭 메뉴에는 설정과 복제도
제공하며 키보드 탐색, 편집 중 Delete, 화면 경계와 초점 복귀를 검증한다.

프런트엔드 923건과 Rust 475건을 전체 실행과 실패 범위 재실행으로 확인했다. 기존 파일
접근 테스트 14건은 동일한 바이너리로 샌드박스 밖에서 재검증했다. 세 화면 크기의 전체
브라우저 회귀는 332건을 통과했고 기존 4건은 건너뛰었다.
최종 Windows 후보의 WebView2에서 저장된 셀 값 미리보기, 카드 선택, 복제 후 즉시 Delete,
우클릭 삭제와 메뉴 키보드 조작을 확인했다. 검증 후보와 NSIS 설치 파일을 빌드했다.

### 조밀한 산점도 툴팁

점진 렌더링으로 점들이 별도 Canvas 레이어에 놓일 때 툴팁이 아래에 가려지는 문제를
수정했다. 산점도 툴팁은 HTML을 이스케이프한 텍스트로 Canvas 위에 표시하고 차트 안에
배치한다. 12,000점 격자의 실제 포인터 호버로 가려짐, 레이블과 확대 입력을 검증했다.
세 화면 크기의 회귀는 전체 실행과 대상 재실행을 합쳐 335건을 통과했으며 기존 4건은
건너뛰었다. 실제 Windows WebView2에서도 12,000점 툴팁과 이스케이프한 레이블 표시를
확인했다. 수정 실행 파일은 `src-tauri/target/release/candidates/phase-25-scatter-tooltip/`에 있다.

후속 표시 조정은 배경 불투명도를 85%로 낮추고 글자는 100%로 표시한다. 세 화면 크기에서
일반 상품명으로 시인성을 확인했으며 HTML 형태 레이블의 문자 표시 검증도 통과했다.
85% 배경의 새 후보는 `src-tauri/target/release/candidates/phase-25-scatter-tooltip-opacity/`에
빌드했다. Windows Enterprise 서명 정책이 해당 후보의 실행을 차단해 이 수정본의 실제
WebView2 검증은 대기 상태다.
배경 조정 후 전체 브라우저 회귀와 실패 범위 재실행으로 335건을 확인했으며 기존 4건은
건너뛰었다. SQL 자동완성의 일시적 실패 한 건은 동일 테스트의 세 화면 크기 재실행을 통과했다.
이후 요청받은 release 경로 직접 재빌드도 Cargo 빌드 스크립트의 Windows 앱 제어 오류
4551로 중단됐다. 당시 기존 release EXE를 해시 검증해 백업했다.
2026-11-12 Windows 업데이트 후 사용자 환경에서 직접 Release 재빌드가 성공했다. v0.25.0 EXE와
실제 WebView2의 12,000점 산점도·85% 배경 툴팁 검증을 통과했다. SHA-256은
`04886549455B8F9628C3AF6247969AEA758EB388BE00D1560C9B888AD3C52FE2`다.

## 2026-11-09 Phase 24 — 정식 EXE 반영

SQL을 여러 탭으로 열고 쿼리, 실행, 마지막 성공 결과를 분리한다. 독립 Charts 작업 공간에
Sheet를 여러 개 열고, 각 카드에 파일 또는 SQL 결과를 연결한다. 파일·SQL 표의 선택 블록을
현재 커밋된 보기에서 타입 보존 스냅샷으로 캡처할 수 있다. 산점도, 바이올린, 히스토그램,
박스 플롯, 시계열, 가로 막대를 지원한다.

초기 구현은 별도 Windows 검증 후보에서 확인했다. Release Rust 424건, 브라우저 인수 테스트
6건과 대상 회귀 재실행을 통과했다.

[구현 범위](../artifacts/phase-24/00-scope.md) · [통합 결과](../artifacts/phase-24/50-integration.md) ·
[독립 검토](../artifacts/phase-24/90-review.md)

후속 차트 설정은 카드별 로그 척도, 히스토그램 구간 수·폭, 바이올린 대역폭과 표시 크기를
지원한다. 프런트엔드 테스트 882건과 브라우저 회귀 테스트 255건을 통과했다. 브라우저
회귀에는 세 화면 크기의 차트 설정 인수 테스트 9건이 포함된다. 최신 변경으로 v0.24.0
초기 제품 EXE와 x64 NSIS 설치 파일을 빌드했다. 후보 경로에서 제품 EXE의 Windows 검증 13건을
통과했다. 같은 EXE가 정식 경로에서 Windows 앱 제어 정책에 차단되어 v0.23.0을 복구했다.
최신 Rust 테스트 실행 파일도 컴파일됐으나 Windows 앱 제어 오류 4551로 시작이 차단됐다.
[v0.24.0 구현·검증 기록](../artifacts/phase-24/50-integration.md)

후속 분석 기능은 사각형 확대와 카드별 보기 기록, 원본값 툴팁, 시계열 집계와 시간 구간,
수치 구간 히스토그램, 가로·세로 막대와 상위 범주, 바이올린·박스 플롯 이상치 표시를
추가한다. 프런트엔드 테스트 886건을 통과했다. 전체 브라우저 회귀에서 267건을 통과했고,
기존 막대 렌더러를 가정하던 히스토그램 검증 3건은 테스트를 갱신해 모두 통과했다.
추가 브라우저 검증에서 12,000점 산점도의 확대 전후 실제 포인터 호버와 재조회 0건을 확인했다.
Rust 포맷·Clippy를 통과했다. Windows 앱 제어 정책이 Rust 테스트 실행을 차단했다.
기본 드래그 확대와 Shift+드래그 이동을 반영한 후보 EXE는 실제 Windows에서 검증 5건을
통과했다. 100만 행 Parquet 산점도는 IPC 요청에서 3.87초 만에 20,000점을 반환했다.
이 후보를 정식 실행 경로에 반영했고, 동일한 SHA-256의 EXE로 해당 경로에서 Windows 검증
13건을 통과했다. [정식 실행 파일 기록](../artifacts/phase-24/product-exe.json)

### 차트 이미지 내보내기 검증 후보

카드별 클립보드 이미지 복사와 PNG·SVG 저장을 추가했다. 산점도 SVG는 표시 점과 전체 유효 점,
현재 확대 영역과 전체 범위를 독립적으로 선택한다. 전체 점은 배치로 저장하며 진행률과 취소를
제공한다. 세 창 크기의 인수 테스트 9건을 포함해 브라우저 회귀 286건을 통과했다.
검증용 Windows EXE와 Rust 단위 테스트는 빌드됐으며, Windows 기업 서명 정책이 두 실행
파일을 차단했다. 실제 Windows 클립보드·저장 대화상자와 Rust 단위 테스트 실행은 검증 대기 상태다.
2026-11-10에 제품 식별자로 v0.24.0 Release EXE와 x64 NSIS 설치 파일을 다시 빌드했다.
Windows Code Integrity 이벤트 3077·3033에서 제품용 EXE의 실행 차단을 확인했다.
빌드 결과는 `src-tauri/target/release/candidates/phase-24-chart-image-release/`에 두고 정식 경로 반영을 보류했다.
이후 요청에 따라 Cargo가 `src-tauri/target/release/data-viewer.exe`를 직접 빌드했다. 새 EXE는
후보와 SHA-256이 다르며, Windows 스마트 앱 컨트롤이 이 실행도 차단했다.
별도 출력 경로 `src-tauri/target/chart-image-rebuild/release/data-viewer.exe`에 다시 빌드한
파일은 같은 스마트 앱 컨트롤 설정에서 실행됐다. 실제 Windows 클립보드, PNG·SVG 저장과
덮어쓰기, 전체 32,768점·확대 12,096점의 SVG, 50만 행 내보내기 도중 취소와 기존 파일
보존을 확인했다. 직전에 직접 빌드한 정식 경로 EXE는 같은 시간대의 재확인에서도 차단됐다.

## 2026-11-08 Phase 23 — 완료

SQL Results에서 파일 뷰어의 정렬, 타입별 필터와 Find를 재사용한다. 작업 기준은 완료된 SQL
결과 스냅샷이다. 전체 결과와 현재 보기를 구분해 CSV·TSV·Parquet·Clipboard 내보내기를 제공한다.
Query와 Results·Execution plan·Messages 사이의 높이는 드래그와 키보드로 조정한다.
프런트엔드 841건, 브라우저 234건, Rust 404건, 실제 Windows 앱 6건을 검증했다.
실제 Windows 앱에서 현재 보기 230행과 전체 460행의 저장 범위, 정렬 순서와 타입 보존을 확인했다.
현재 보기의 내보내기에서 DuckDB 왕복 시 표현이 달라지는 초·밀리초 타임스탬프만 복원하도록 경량화했다.
동일 JOIN 결과 180,000행으로 CSV·Parquet의 속도와 값·타입·행 순서를 검증했다.
제품 Release 0.23.0은 정식 경로에 반영했으며, 이전 Phase 23 제품 EXE보다 6,570,496바이트 작다.
[Phase 23 구현·검증 기록](../artifacts/phase-23/50-integration.md)

Phase 23 후속 검증에서는 타임스탬프 필터를 24시간제 직접 입력으로 바꾸고 Rust·TypeScript가 같은
경계값을 검증한다. SQL Results 헤더의 필터·정렬 버튼은 파일 뷰어와 같은 스타일을 사용한다.
세 화면 크기의 브라우저와 Windows 검증용 EXE로 확인했다. 실제 커머스 JOIN에서
`2024-07-01 00:00`부터 `2024-07-02 00:00`까지 필터링한 118행은 원본 파일 집계와 일치했다.
커머스 JOIN의 결과 124,769행이 904개 파일로 분할됐고, 별도 재생에서 반복 용량 확인이
저장 시간 대부분을 차지했다. 2,048행씩 묶어 61개 파일로 줄이는 방법을 별도 실험에서 확인했다.

후속 후보는 결과 파일을 최대 32,768행·디코딩 데이터 16MiB로 묶고, Parquet row group은
2,048행으로 유지한다. 동일 커머스 JOIN 124,769행의 첫 그리드 표시 시간은 Windows 비교에서
기존 후보 52.0–70.1초, 새 후보 1.09–1.10초였으며 새 후보는 파일 4개를 생성했다.
CSV 나노초·SQL `TIMESTAMP_S` 필터 8건, 70,000행 경계 조회·CSV 전체 내보내기, 임시 공간 초과·취소를
Windows 후보에서 확인했다. Rust 전체 테스트 바이너리는 컴파일됐으나 Windows 앱 제어 오류 4551로
실행하지 못했다. 사용자 승인 후 제품 식별자로 빌드한 Release 0.23.0을 정식 EXE 경로에 반영했다.
[후속 제품 EXE와 검증 기록](../artifacts/phase-23/storage-followup/product-exe.json)

SQL Results에서 기존 파일의 덮어쓰기를 승인하면 완성된 내보내기 파일로 교체하도록 수정했다.
Windows 저장 대화상자에서 CSV·TSV·Parquet 교체, 거절 시 이전 파일 보존, 원본 보호를 확인했고
수정한 Release 0.23.0을 정식 EXE 경로에 반영했다.
[덮어쓰기 수정 제품 EXE 기록](../artifacts/phase-23/export-overwrite/product-exe.json)

## 2026-11-06 Phase 22 시작 — 진행 중

2026-11-08 HAVING에 같은 SELECT의 출력 별칭을 추천하고, CSV·TSV에 UTF-8 BOM을 추가했다.
SQL 화면 단위283건, 브라우저3건, Windows7건을 검증한 뒤 제품 Release 0.22.0을 정식 경로에 반영했다.
[변경·검증 기록](../artifacts/phase-22/92-sql-editor-results.md#2026-11-08-후속-반영)

2026-11-07 SQL 화면 후속. HAVING 자동 추천, Enter 후보 적용, 커서 문장 실행을 추가했다.
실행 계획은 두 영역을 독립 스크롤하고 Analyze의 최장 연산자와 실측 비중을 표시한다.
Results는 보관된 결과 전체를 CSV·TSV·Parquet로 저장하거나 TSV로 복사한다.
100만 행 주문 fixture에서 문자열 캐시의 `ordered_at`을 SQL에서 `TIMESTAMP_NS`로 비교함을 확인했다.
같은 단일 컬럼의 월 범위 집계에서 문자열 CAST 경로 중앙값은61.29ms, 물리 timestamp는21.51ms였다.
양쪽 모두29,898행을 반환했다. 현재 앱 캐시의 물리 형식은 그대로다.
프런트엔드832건, Rust401건, 브라우저 전체223/225건과 최종 커서 회귀 재검증9/9건,
Windows 검증용 EXE의 편집기·계획·내보내기7/7건을 확인했다. 실제 저장한 Parquet를
다시 열어 타입과 값을 검사했다.
제품 Release 0.22.0을 정식 경로에 반영했다. 크기는60,677,632바이트다.
[변경·검증 기록](../artifacts/phase-22/92-sql-editor-results.md)

2026-11-07 테이블 자동 추천 후속. 기본 모드에서 FROM·JOIN 뒤와 테이블 목록 쉼표 뒤에
등록된 테이블을 제안한다. 세 화면 크기와 실제 Windows 검증용 EXE에서 확인했다.
실제 앱 검증 기록은 [stress-tables.json](../artifacts/phase-22/native/stress-tables.json)에 있다.

2026-11-07 SQL 화면 후속: Tables/Columns 사이 높이 조절 경계(드래그/키보드/취소·초기화),
Query 긴 줄의 내부 가로 스크롤·도움말 접힘 너비, Enter의 수동 들여쓰기만 유지하는 동작을 추가했다.
전체frontend823/browser213 및 실제EXE 분할·스크롤바/끝노출·Enter·4모드JOIN 검증이 통과했다.
초기 native Home 좌표0 가정은 실제 문자 가시성으로 하네스만 보정했으며 별도 이력을 남긴다.
기존 Release0.22.0 EXE를 교체했다.60,490,752bytes이며 이번 수정의 증가는512bytes다.
[기록](../artifacts/phase-22/89-editor-layout.md). Phase 전체 승격은 별개다.

2026-11-07 식별자 삽입 후속: 단순 ASCII 이름은 큰따옴표 없이 넣고, 내장 DuckDB parser의489키워드와
공백·특수문자 등은 인용/escape를 유지한다. 자동완성·JOIN·컬럼/테이블 삽입·예제에 같은 규칙을
적용하며 기존 SQL 전체를 다시 쓰지 않는다. 전체frontend805/browser204 및 실제EXE4모드JOIN이
통과했다. 기존 Release0.22.0 EXE를 교체했다.60,490,240bytes로 이번 수정의 증가는2KiB다.
[기록](../artifacts/phase-22/88-identifier-insertion.md).
Phase 전체 완료·승격은 별개다.

2026-11-07 직접 입력 사용성 후속: 후보 중복 정보를 줄이고 JOIN 근거를 명시적으로 펼치도록 했다.
미선언 별칭 안내, 도움말 접힘 선호 저장, 실행 당시 SQL/테이블 구성과 비교하는 이전 결과·계획
표시를 추가했다. Plan에서 시작한 첫 페이지 오류의 Retry 노출과 늦은 재시도 오류 보호도 보강했다.
전체프런트775통과 후 최종관련17통과, 전체브라우저200통과/1이미지파일오류 후 무수정3뷰포트
재검증통과, 실제EXE4모드·표시원복·도움말재시작 검증통과. 기존Release0.22.0 EXE를 교체했다.
60,488,192bytes로 이번 수정의 증가는512bytes다.
[변경·검증 기록](../artifacts/phase-22/85-editor-usability.md). Phase 전체 완료·승격은 별개다.

2026-11-07 JOIN 제안/자동완성 후속: 새 ON에 원본 이름·호환 타입으로 추정한 JOIN 조건을 제안한다.
기본 자동 팝업은 점/ON만이며 Settings에서2글자 자동/수동으로 전환한다. 자동 팝업의 Enter는 줄바꿈,
Tab 또는 탐색 후 Enter는 삽입, Esc는 같은 단어 재개방을 억제한다. 설정V7은V1~6을 보존 이전한다.
Rust398, 전체브라우저189 및 실제EXE4모드JOIN·입력중SQL0·설정재시작 검증이 통과했다.
프런트전체762통과/기존App1시간초과 후 무수정 단독65통과 기록을 구분한다.
[변경·검증 기록](../artifacts/phase-22/80-join-completion.md). Phase 전체 완료·승격은 별개다.
기존 Release 경로의0.22.0 EXE를 교체했다.60,487,680bytes이며 이번 수정의 증가는17.5KiB다.

2026-11-07 후속: SQL의 실제 참조 파일만 준비·lease·취소 대상으로 삼고, 파일 닫기/시작 등록 경쟁과
미공개 결과 회수를 보강했다. 테이블 선택은 경로·모드·여백을 포함한 카드 전체이며 연필은 분리한다.
Rust394/프런트703/전체브라우저180 및 최종관련9검사, 실제EXE lifecycle4개가 통과했다.
[변경·검증 기록](../artifacts/phase-22/75-source-lifecycle.md). Phase 전체 완료·승격은 별개다.
기존 Release 경로의0.22.0 EXE를 교체했다.60,469,760bytes이며 이번 수정의 증가는12.5KiB다.

CodeMirror6 SQL 편집기와 로컬 metadata 기반 자동완성을 추가했다. 테이블별 이름/c번호 모드,
별칭·컬럼·허용 함수, 함수 인수 도움말, 실행·완성 단축키와 조합 입력 보호를 포함한다.
CTE·파생 테이블 출력 컬럼 추론은 범위 밖이다. 검증·실행 파일 크기와 제한은
[IntelliSense 기록](../artifacts/phase-22/70-intellisense.md)에 모은다.
관련 SQL163개·브라우저15개·실제 EXE의 두 모드 조회가 통과했고, Release0.22.0을 교체했다.
EXE는60,456,960bytes로118.5KiB(0.2011%) 증가했다. 실제 검증 중 발견한 쉼표 문맥과
native SQL 결과 페이지 ID 연결도 수정했다. Phase 전체 완료 판정은 별개다.

SQL 작업당 임시 공간 설정 추가 검증 PASS: Settings에서0.0625~10GiB(기본0.5GiB)를 설정하며 새 쿼리부터
적용한다. SchemaV6 자동 이전과 현재 설정 검증,390Rust/633frontend/159E2E, 실제 EXE9개 조합이 통과했다.
같은 정렬 window 쿼리가64MiB에서 실패하고1GiB에서743MB spill을 사용하며 성공했다. 실행 중 한도
유지·전체 Storage 우선·재시작 유지도 확인했다. [상세](../artifacts/phase-22/65-sql-storage-setting.md),
[독립 검토](../artifacts/phase-22/quality/sql-storage-setting-review.md). Phase 전체 완료·정식 승격은 별개다.

로컬 CSV·Parquet에 대한 읽기 전용 SQL 작업 공간을 구현한다. 파일별 별칭과 단일 컬럼명 모드
(원본 이름 또는 c번호), 예제·작성 가이드, 결과 탐색·복사, 예상 계획·실제 분석을 포함한다.
전체 원본 헤더의 중복·빈 이름이 없으면 이름 모드, 있으면 c번호 모드가 기본이다.
테이블 하나에 두 모드를 동시에 노출하지 않는다. 작업 검사·별도 worker·결과 저장·취소와
공통 storage 예산을 연결하며, 모든 필수 gate 전에는 완료로 판정하지 않는다.
[범위](../artifacts/phase-22/00-scope.md), [DTO 계약](../artifacts/phase-22/05-contract.md),
[검증 계획](../artifacts/phase-22/10-test-plan.md)을 따른다. 소스 버전은0.22.0이며 기존 EXE와
Phase21 기록은 보존한다. candidate 검증과 정식 EXE 교체·승격·외부 배포는 구분한다.

구현 통합 후 frontend593개와 브라우저153개 검증, Rust format 및 컴파일 전용 Clippy·테스트 코드
타입 검사가 통과했다. 정상 Cargo 빌드는 Smart App Control 오류4551로 차단되었고 사용자가
켜짐 상태를 확인했다. 실제 Rust 테스트·EXE 빌드·Tauri/worker/보안/성능 검증은 미실행이므로
완료하지 않는다. [통합 근거](../artifacts/phase-22/50-integration.md)와
[BLOCKED 판정](../artifacts/phase-22/90-review.md)에 재개할 gate를 기록했다.

2026-11-06 17:25 재시도에서는 정상 Release 빌드가 통과했다. 최신 UI를 포함한0.22.0 EXE를 사용자
지시에 따라 `src-tauri/target/release/data-viewer.exe`로 교체했다. 이전4551은 재현되지 않았으며
에이전트가 보안 설정을 바꾸지는 않았다. 실제 Rust 테스트·native 인수 검증은 여전히 남아 있다.

2026-11-06 19:55 실제 EXE 부하 검증10개가 통과했다.585만 행 Parquet의 비효율 CROSS JOIN,
전체 정렬, 고유값 집계, 메모리·임시 공간 한도, 실행 중 취소와 실패 후 정상 쿼리 복구를 확인했다.
Arrow C API 포인터 오류·Windows 열린 파일 크기 집계·임시 공간 오류 분류를 수정하고0.22.0
Release EXE를 교체했다. [상세 검증](../artifacts/phase-22/60-sql-stress.md),
[독립 검토](../artifacts/phase-22/quality/stress-review.md). 전체 Rust는383통과/1실패/18기존 제외였고,
실패한 CSV 캐시 손상 복구 검사는 변경 없이 단독 통과했다. 이 불안정성과 남은 Phase 전체 인수
항목이 있어 Phase 완료로 판정하지 않는다.256MiB는 DuckDB 버퍼 한도이며 프로세스 RSS 강제 상한은 아니다.

## 2026-11-04 Phase 21 시작 — 진행 중

컬럼별 정확한 고유값 수·검색·정렬·전체 결과 복사, CSV 캐시 전용 용량 한도,
네이티브 위치 선택과 다른 드라이브로의 안전한 캐시 이전을 구현한다.
프로젝트 버전은 0.21.0이며 정식 Phase 20 EXE는 승격 전까지 유지한다.
[범위](../artifacts/phase-21/00-scope.md)와 [테스트 계획](../artifacts/phase-21/10-test-plan.md)을 따른다.
최종 전체 회귀·실제 Tauri·다른 volume 이전과 독립 검토 전에는 완료로 판정하지 않는다.

2026-11-06 추가 검증: 1GiB 설정에서 `distinct-pages.csv`와 585만 행 CSV를 함께 열고
`category` 고유값 집계가 작업별 512MiB 한도를 초과하는 오류를 재현했다.
문자열 그룹의 중복 MIN 상태를 제거한 뒤 실제 앱에서 정확한 5,850,000개 집계와 기본 빈도순
첫 페이지가 두 번 통과했다. Rust 353개, clippy와 512MiB 대용량 비교도 통과했다.
후속 커서 전환으로 마지막 페이지의 128MiB 메모리 오류도 해결했다. 이전·다음과 복사의 OFFSET을
제거했고, 임의 중간 위치는 작은 표본·정확한 개수로 기준 행을 선택한다. 실제 585만 행의 네 정렬
첫·중간·끝 조회가 128MiB/512MiB 한도에서 통과했다. frontend 495개, 세 viewport E2E 135개와
최종 영향 Rust 21개가 통과했다. 실제 앱의 UI 왕복·대용량 중간/끝·토큰 검증·복사 진행 후 취소도 통과했다.
실제 Windows clipboard 쓰기는 잠금 화면에서 OS 접근 거부(오류 5)로 차단됐으나,
2026-11-06 사용자 잠금 해제 후 동일 빌드의 해당 복사만 재검증해 통과했다.
1GiB·두 CSV 조건에서 검색 결과 1,407행·2,814셀·40,814바이트의 실제 clipboard TSV가 기대값과 일치하고
원래 설정·클립보드 텍스트도 복원됐다. 이번 커서·복사 수정 범위의 검증은 마쳤다.
2026-11-06 실제 C:→D: 이전 추가 검증도 통과했다. 두 cache 약388MiB의 해시 보존,
복사 중 취소와 대상 충돌 실패 시 원본·설정 보존, 재시작 후 두 CSV의 원본 읽기0을 확인했다.
이전 후 새10만 행 CSV의 D: cache 생성과 재시작 재사용도 통과했다.
디스크 고갈·설정 저장 실패·강제 종료·offline 복구의 실제 native 검증과 정식 승격은 별개다.
상세 결과는 [통합 기록](../artifacts/phase-21/50-integration.md)에 둔다.

## 2026-11-04 Phase 20 정식 등록

CSV 변환 경량화, 작은 Storage 한도의 여러 CSV 오류, 소수 GiB UI 수정을
**Phase 20**으로 통합했다. [범위](../artifacts/phase-20/00-scope.md),
[검증 대응표](../artifacts/phase-20/10-test-plan.md), [등록 판정](../artifacts/phase-20/90-review.md)을 따른다.
기존 검증된 EXE를 src-tauri/target/release/data-viewer.exe로 옮겼다.
최초 등록 이후 사용자의 명시적 재빌드 지시로 프로젝트·실제 EXE 버전을 모두 0.20.0으로 정렬했다.
Rust/React 동작 코드는 유지하고 기존 경량화 빌드 경로를 한 번 재빌드했다. Phase 20 fixture는 fixtures/phase-20/로 이동했다.
Windows 속성·health_check·Tauri 버전과 fixture 실제 page를 확인했다. 이후 Utf8View 표시·전체 값·빈 셀 탐색 수정도 Phase 20에 반영했다.
후속 Rust 319개와 실제 앱의 cache Parquet 직접 열기가 PASS다. [결과](../artifacts/phase-20/utf8-view/90-results.md). 전체 gate 미실행 사항은 기존 기록에 유지한다.

## 2026-07-24 최신 실행 상태

- Phase 0~8 제품 구현과 실행 가능한 자동 gate를 모두 실행했다.
- frontend 266 tests, Playwright 24 tests, Rust 127 tests, format/lint/typecheck/clippy/build가 PASS했다.
- Phase 8은 single-instance를 제거하고 5개 프로세스 x 20 cycle의 총 100 invocation을
  같은 파일로 실행해 독립 PID/window를 확인했다.
- 저·고카디널리티 1,000만 행 x 10열 Parquet fixture 생성·감사, Rust 데이터 계층
  release benchmark와 100회 open/read/close soak가 PASS했다.
- 실제 Tauri에서 다중 탭, 8-tab overflow, 컨텍스트 메뉴, Windows clipboard 복사를 확인했다.
- browser mock과 Playwright Chromium의 24개 시나리오가 1440x900, 1024x768, 800x600에서
  PASS했다. 150% DPI, 실제 Excel, clean VM installer/association 검증은 아직 BLOCKED다.
- 제품 코드와 자동 테스트의 알려진 FAIL은 없다. 각 단계의 최신 판정은 `artifacts/phase-N/90-review.md`를 따른다.
- Phase 9의 9A~9F 제품 구현, 10M 저·고카디널리티 제품 query, 100 invocation
  multi-process와 최종 release/NSIS build가 PASS했다.
- Phase 9 구현과 실행 가능한 Browser/Rust/native gate는 PASS다. 일부 OS/8-tab 필수 gate
  미실행 때문에 전체 완료 판정은 BLOCKED다.
- Phase 10은 단일 `time`/`wavelength` attribute와 `intensity` dataset을 사용하는 OES HDF5
  source, bounded projection, generic grid와 static HDF5/Blosc runtime 구현을 완료했다. 실제 기준
  파일과 Windows clipboard native smoke, release/NSIS build와 static binary import audit는 PASS했다.
  adversarial vlen allocation, large/performance, DPI와 clean installer gate가 남아 전체 Phase 판정은
  BLOCKED다.
- 64열 source projection 상한을 copy 상한으로 잘못 사용하던 회귀를 수정했다. 65열 이상 선택은
  64열 이하 projection으로 분할하고, 설정 V2의 app-global hard limit(기본 1,000,000셀/64 MiB)을
  적용한다. browser 480x65와 실제 OES 128x65의 전체 Windows clipboard 복사가 PASS했다.
- Phase 11은 실제 OES H5 version 3 구조, 5,850,000행 Parquet scroll/query 회귀, 마지막 행 geometry,
  source-native Ctrl 경계 탐색, column auto-fit과 타입별 전역 display/raw/copy 분리를 확정했다.
  제품 구현과 현재 fixture의 자동·native 검증은 완료했으며 high-cardinality query 성능 근거,
  실제 Excel, 150% DPI와 clean-machine installer 검증은 gate로 남아 있다.
- Phase 12는 5,850,000행 `group_id` 정렬 결과를 source row identity 1열로 줄이고 physical
  rowid를 logical position으로 사용하는 구조로 완료했다. 최대 200개 identity를 먼저 제한한 뒤
  요청 projection만 sparse read하며, query-aware streaming copy, Find, 다중 정렬, 탭·컬럼 순서,
  focus/geometry와 H5 구조 판별을 같은 snapshot 계약으로 통합했다. release 성능, 100회 lifecycle,
  100%·150% WebView2, Windows clipboard/Excel 한도와 NSIS build까지 통과했다.
- Phase 13은 Phase 12 후속 요구사항으로 시작했다. adaptive Ctrl boundary와 query-order occupancy
  bitmap, CSV prepared source, 직접 tab/column drag, Shift 없는 multi-sort panel, transient surface
  lifecycle, Timestamp 설정 완성과 Arrow Duration 지원을 구현한다.
- Phase 14는 CSV Arrow/Parquet persistent cache와 2-bit state bitmap, OS file identity·process lock·lease,
  blank-first multi-sort, Settings inline accordion, mounted-cell live column drag와 source-order restore를
  구현했다. 전체 frontend/Rust/Playwright와 실제 Tauri, release/NSIS build는 PASS했다. 다만 physical
  raw/typed cache 분리, preparation frontier, page p95 20ms와 계획된 성능 표본이 남아 완료 판정은
  BLOCKED다.
- Phase 15는 `states.bin` 소량 반복 write와 persistent cache 재복사를 제거하고 compact-v3를
  확정했다. Rust 1.97.1과 Polars 0.54.4 streaming helper를 기본 CSV preparation provider로 연결했으며
  5,850,000행 high CSV 5회 median 14.701초, p95 14.931초, peak process-tree RSS 약 1.150GiB를
  확인했다. EXE·NSIS 증가량과 dependency/license audit 뒤 사용자의 최종 연결 지시를 채택 결정으로
  기록했다. 구현은 완료했지만 native CDP·DPI·100-cycle·fault·clean-install 필수 gate가 남아 있다.
- Phase 16은 cold CSV preparation 중 해당 문서 Data view를 실제 상호작용 불가 상태로 전환해
  filter·sort·Find·copy·navigation·distinct 신규 요청을 차단한다. preparation 진행·취소와 문서
  전환·닫기·Settings는 유지하며, warm Ready의 gate flash 0과 native Ctrl boundary target focus
  visibility 회귀를 함께 검증한다.
- Phase 17은 빠른 scrollbar·wheel 이동을 scrub mode로 처리해 중간 cache-miss page와 prefetch를
  만들지 않고 최종 visible page 하나만 조회한다. 느린 탐색과 cache hit는 즉시 반응하며 기존
  segmented scroll, query logical position과 keyboard/focus 계약을 유지한다.
- Phase 18은 대용량 filter/sort의 query spill과 persistent CSV cache가 같은 disk budget을 안전하게
  공유하도록 bounded allowance와 동시 query reservation을 적용한다. query 시작·실행 중에는 검증된
  비활성 cache만 LRU로 회수하고 disk-full/temp I/O는 경로를 숨긴 typed actionable 오류로 정규화한다.
- Phase 19는 Arrow dictionary 컬럼의 key/code가 아니라 재귀 해제한 value 타입과 decoded value를
  기준으로 표시, filter, stable sort, distinct, Find, boundary, copy와 full-value를 일치시킨다.

이 문서는 구현 순서, 단계별 작업, 테스트, 완료 조건을 관리한다. 상세 제품 계약은
`docs/PROJECT_SPEC.md`를 따른다.

## 진행 규칙

- 단계는 Phase 0부터 Phase 21까지 관리한다. 이후 정식 승격도 해당 Phase 번호에 맞춰 문서·경로·버전 기록을 함께 정리한다.
- 사용자 요청이 우선하지만, 선행 단계의 계약과 테스트 기반 없이 후속 기능을 임시로
  구현하지 않는다.
- 각 Phase를 시작할 때 상태를 `진행 중`으로 바꾸고 시작 날짜를 기록한다.
- 구현 전에 Quality Agent가 완료 조건을 테스트 ID, 계층, fixture, 기대 결과로 구체화한다.
- 각 구현 Agent는 소유 모듈의 단위 테스트를 코드와 함께 작성한다.
- Quality Agent는 fixture, E2E, 인수, 성능 테스트를 준비하고 통합 후 독립 검증한다.
- UI 변경은 `docs/UI_VALIDATION.md`의 browser, geometry, screenshot, 실제 Tauri 증거를
  준비해야 한다.
- 필수 테스트와 완료 조건을 모두 충족한 뒤에만 `완료`로 바꾼다.
- 실행하지 못한 테스트가 있으면 완료로 표시하지 않고 이유와 남은 위험을 기록한다.
- 구현 중 확정된 성능 제한과 설계 결정은 이 문서와 상세 명세에 반영한다.

## 현재 상태

| 단계     | 상태                                                     | 결과물                                                       |
| -------- | -------------------------------------------------------- | ------------------------------------------------------------ |
| Phase 0  | 구현 완료, UI gate BLOCKED                               | 프로젝트 기반과 품질 검사                                    |
| Phase 1  | 구현 완료, UI gate BLOCKED                               | 작은 Parquet 파일 수직 기능                                  |
| Phase 2  | 구현 및 자동 검증 완료                                   | 대용량 Parquet와 타입 지원                                   |
| Phase 3  | 구현 및 자동 검증 완료                                   | CSV 데이터 소스                                              |
| Phase 4  | 구현 및 자동 검증 완료                                   | 모든 파일 열기 경로                                          |
| Phase 5  | 구현 및 자동 검증 완료                                   | 가상화 그리드와 탐색 UI                                      |
| Phase 6  | 구현 및 자동 검증 완료                                   | Excel 방식 선택과 클립보드                                   |
| Phase 7  | 구현 및 자동 검증 완료, 일부 native/UI gate BLOCKED      | 성능, 안정성, 패키징                                         |
| Phase 8  | 구현 및 자동/native 검증 완료, 일부 UI·설치 gate BLOCKED | 컨텍스트 메뉴, 다중 실행, 다중 문서 탭                       |
| Phase 9  | 구현 완료, 필수 UI·soak gate BLOCKED                     | 포맷 registry, copy 설정, CSV profile, filter·search·sort    |
| Phase 10 | 구현 완료, 필수 security·performance·installer gate BLOCKED | OES HDF5 source, static Blosc decode와 bounded matrix paging |
| Phase 11 | 구현 완료, 필수 performance·외부 gate BLOCKED (2026-07-20) | OEF H5 v3, 대용량 grid/query, 경계 탐색과 값 표현 안정화     |
| Phase 12 | 완료 (2026-07-21)                                      | query/page, streaming copy, Find·reorder·tab/H5 안정화       |
| Phase 13 | 구현 완료, 필수 performance·external native gate BLOCKED (2026-07-23) | boundary·CSV cache·직접 drag·정렬 UX·Duration·설정 안정화    |
| Phase 14 | 구현 완료, 필수 performance·architecture gate BLOCKED (2026-07-23) | CSV 단일 scan columnar cache·Ctrl bitmap·정렬/설정/live drag UX |
| Phase 15 | 구현 완료, 필수 native·soak gate BLOCKED (2026-07-24) | CSV 준비 병목 제거·Polars 제품 연결·compact cache 재설계 |
| Phase 16 | 완료 (2026-07-29)                                  | CSV preparation Data gate·요청 누적 방지·Ctrl focus visibility |
| Phase 17 | 완료 (2026-07-30)                                  | 적응형 scrollbar·wheel page scheduling                         |
| Phase 18 | 구현 완료, 필수 large native spill·soak gate BLOCKED (2026-10-05) | query/cache 공통 disk budget·LRU 회수·typed storage 오류 |
| Phase 19 | 완료 (2026-10-05) | Arrow dictionary value-type query parity |

Phase 0~7의 제품 코드와 자동 검증은 완료했지만 미실행 Browser 범위, 실제 Excel,
clean VM이 필요한 필수 품질 gate는 BLOCKED다. 단계별 근거는 각
`artifacts/phase-N/90-review.md`를 따른다. Phase 8의 확정 범위와 테스트 기준은
`artifacts/phase-8/00-scope.md`와 `artifacts/phase-8/10-test-plan.md`를 따른다.
Phase 9 결과는 `artifacts/phase-9/50-integration.md`와 `90-review.md`를 따른다.
Phase 10의 확정 범위와 구현 gate는 `artifacts/phase-10/00-scope.md`부터
`40-implementation-plan.md`까지를 따른다. Phase 9의 외부 환경 BLOCKED 항목은 Phase 10을
시작해도 해소된 것으로 간주하지 않으며 공통 회귀와 최종 배포 판정에서 계속 추적한다.
Phase 11의 확정 범위와 구현 gate는 `artifacts/phase-11/00-scope.md`부터
`40-implementation-plan.md`까지를 따른다. Phase 10의 구현 기록은 보존하지만 실제 OEF H5 입력
계약은 Phase 11이 대체한다. 이전 Phase의 BLOCKED 항목은 Phase 11에서도 계속 추적한다.
Phase 12 계약은 `artifacts/phase-12/00-scope.md`부터 `40-implementation-plan.md`까지다.
2026-07-21 사용자 승인으로 Phase 12를 시작했고 12A~12H 구현과 필수 자동·release·native gate를
완료했다. Phase 11의 high-cardinality 성능과 150% DPI 항목은 Phase 12 증거로 해소했다. 이전
Phase의 clean-machine installer처럼 별도 환경이 필요한 항목은 해당 Phase 기록에서 계속 추적한다.
Phase 13의 확정 범위는 `artifacts/phase-13/00-scope.md`이며 구현 전 Quality 계획부터 시작한다.
Phase 15의 계획은 `artifacts/phase-15/00-scope.md`부터 `40-implementation-plan.md`까지다.
Phase 14의 미충족 performance·architecture gate를 숨기지 않고 Phase 15에서 원인별로 승계한다.
Polars Rust는 2026-07-24 사용자의 최종 연결 지시에 따라 제품 기본 dependency로 채택했다. 최신
구현·성능·package 근거는 `artifacts/phase-15/50-integration.md`와 `60-dependency-package-audit.md`,
남은 필수 gate는 `90-review.md`를 따른다.
Phase 16의 확정 범위와 완료 조건은 `artifacts/phase-16/00-scope.md`를 따르며, Phase 15의 backend
wait/reuse/cancel 안전장치를 제거하지 않고 문서별 UI interaction gate를 추가한다.
Phase 17의 확정 범위와 완료 조건은 `artifacts/phase-17/00-scope.md`를 따르며, backend DTO를 바꾸지
않고 frontend가 빠른 scroll 중 불필요한 page 요청을 시작하지 않도록 scheduling을 조정한다.
Phase 18의 확정 범위와 테스트는 `artifacts/phase-18/00-scope.md`와 `10-test-plan.md`를 따른다.
제품 구현과 자동 회귀, release/NSIS는 통과했지만 생성된 5.85M fixture를 사용한 별도 Windows
forced-spill·100-cycle native soak는 fixture 부재로 BLOCKED이며 `90-review.md`에서 계속 추적한다.
Phase 19의 확정 범위와 테스트는 `artifacts/phase-19/00-scope.md`와 `10-test-plan.md`를 따른다.
서로 다른 row-group local dictionary를 가진 fixture로 decoded-value filter/sort/query parity를
고정하고, required `valueLogicalType` wire 계약을 Rust와 TypeScript 양쪽에서 검증한다.

## Phase 0. 프로젝트 기반

**목표:** 반복 개발과 자동 검증이 가능한 Tauri 2 애플리케이션 기반을 만든다.

### 해야 할 일

- Tauri 2, React, TypeScript, Vite 프로젝트 생성
- Rust와 프런트엔드 디렉터리 책임 경계 설정
- Rust formatting, clippy, unit test 명령 구성
- 프런트엔드 formatting, lint, typecheck, unit test 명령 구성
- Tauri command 호출이 동작하는 최소 IPC smoke 기능 작성
- 빈 뷰어 workspace와 기본 오류 경계 작성
- Cargo와 프런트엔드 lockfile 커밋 대상 확인

### 테스트

- `cargo fmt --check`
- `cargo clippy --all-targets --all-features -- -D warnings`
- `cargo test`
- 프런트엔드 lint, typecheck, unit test, production build
- Tauri 개발 앱 실행과 IPC smoke command 확인
- 빈 상태가 작은 창과 일반 데스크톱 창에서 잘리지 않는지 확인

### 완료 조건

- 새 환경에서 문서화된 명령으로 앱을 빌드하고 실행할 수 있다.
- Rust와 프런트엔드의 기본 품질 검사가 모두 통과한다.
- 앱이 빈 workspace를 표시하고 최소 command 호출 결과를 받을 수 있다.

## Phase 1. Parquet 수직 기능

**목표:** 작은 Parquet 파일을 선택해 메타데이터와 첫 데이터 페이지를 실제 UI에 표시한다.

### 해야 할 일

- 파일 세션, 공통 응답 DTO, 타입이 명확한 오류 모델 작성
- 네이티브 파일 대화상자와 `open_data_file` command 연결
- Parquet 형식 판별, footer, 스키마, 파일 요약 읽기
- 첫 페이지를 읽는 제한된 `read_page` 구현
- Data, Schema, Metadata 기본 화면 작성
- 파일 선택 취소, 손상 파일, 지원하지 않는 파일 오류 표시

### 테스트

- primitive 타입과 null이 있는 작은 fixture 열기
- 파일 이름, 행 수, 컬럼 수, row group 수 검증
- 첫 페이지 행과 컬럼 값 검증
- 취소된 파일 대화상자가 오류를 만들지 않는지 확인
- 존재하지 않는 파일, 잘린 파일, 잘못된 확장자와 내용 조합 검증
- Rust unit test와 실제 Tauri UI smoke test

### 완료 조건

- 사용자가 대화상자에서 작은 Parquet 파일을 열어 첫 페이지를 볼 수 있다.
- 오류가 panic이나 빈 화면이 아닌 사용자 메시지로 표시된다.
- 핵심 Parquet 로직이 Tauri 없이 unit test에서 검증된다.

## Phase 2. 대용량 Parquet

**목표:** Parquet를 파일 크기에 비례해 메모리에 올리지 않고 정확하게 탐색한다.

### 해야 할 일

- row group 위치를 이용한 페이지 조회
- 컬럼 projection, offset, limit 구현
- 요청 세대 번호 또는 cancellation을 이용한 stale response 방지
- 크기가 제한된 페이지와 row group cache 구현
- 64비트 정수, unsigned 정수, decimal, date, timestamp 정밀도 보존
- binary와 list, struct, map 표시 모델 구현
- row group 통계와 압축 메타데이터 표시

### 테스트

- 여러 row group 경계를 가로지르는 페이지
- 처음, 중간, 마지막 offset과 파일 끝을 넘는 요청
- 선택한 컬럼만 반환하는 projection
- JavaScript 안전 정수 범위를 벗어난 값의 왕복
- decimal scale, timestamp 단위와 timezone, nested 값 검증
- 빠른 페이지 변경에서 오래된 응답이 표시되지 않는지 확인
- 큰 fixture에서 메모리 사용량이 파일 크기에 비례해 증가하지 않는지 확인

### 완료 조건

- 임의의 페이지와 컬럼을 정확하게 조회할 수 있다.
- 지원 타입이 정밀도 손실 없이 표시된다.
- cache와 요청 크기에 명시적인 상한이 있고 테스트로 검증된다.

## Phase 3. CSV 데이터 소스

**목표:** 같은 파일 세션과 그리드 계약으로 CSV를 안전하게 탐색한다.

### 해야 할 일

- 공통 데이터 소스 인터페이스에 CSV 구현 추가
- UTF-8과 UTF-8 BOM, header 설정, preview 구현
- quoted delimiter, newline, escape를 처리하는 표준 parser 연결
- 백그라운드 행 수 계산과 진행 상태, 취소 구현
- 크기가 제한된 checkpoint index와 랜덤 페이지 접근 구현
- CSV 파싱 정보와 구조 문제를 Metadata 화면에 표시
- 타입 추론과 원문 문자열 보존을 분리

### 테스트

- header가 있는 파일과 없는 파일
- 빈 파일, 빈 필드, 마지막 빈 컬럼
- quoted comma, quoted newline, escaped quote
- UTF-8 BOM과 지원하지 않는 encoding 오류
- 매우 긴 record와 일관되지 않은 컬럼 수
- index checkpoint 전후와 파일 마지막 페이지 조회
- 행 수 계산 취소와 닫힌 세션 결과 무시

### 완료 조건

- 사용자가 CSV를 빠르게 열어 preview를 먼저 볼 수 있다.
- 전체 행 수 계산 중에도 UI가 응답하고 취소할 수 있다.
- CSV 원문 값이 타입 추론 때문에 변경되지 않는다.

## Phase 4. 파일 열기 통합

**목표:** 모든 파일 열기 진입점이 같은 검증과 세션 생명주기를 사용하게 한다.

이 단계는 당시의 단일 세션과 single-instance 계약으로 완료되었다. 아래 교체·다중 파일 제한
항목은 Phase 8의 `DocumentRegistry`, batch open, 다중 프로세스 계약으로 대체한다.

### 해야 할 일

- 창 전체 drag and drop과 drop target 구현
- 운영체제 파일 연결과 시작 경로 처리
- 실행 중인 앱에 전달된 파일 열기 처리
- 새 파일 성공 후 기존 세션을 안전하게 교체
- 여러 파일이 전달된 경우 명확한 제한 메시지 표시
- 최근 열기 실패와 세션 교체 중 UI 상태 정리

### 테스트

- 대화상자, drag and drop, 파일 더블클릭, 시작 인자 각각으로 CSV와 Parquet 열기
- 모든 진입점이 같은 형식 검증과 오류 코드를 사용하는지 확인
- 지원하지 않는 파일 drop과 여러 파일 drop
- 새 파일 열기 실패 시 기존 파일이 유지되는지 확인
- 새 파일 성공 후 이전 handle, index, cache가 해제되는지 확인
- Windows installer 또는 개발용 등록 환경에서 파일 연결 검증

### 완료 조건

- 지원되는 모든 진입점에서 동일한 결과와 오류 경험을 제공한다.
- 파일을 반복해서 교체해도 handle과 세션이 누적되지 않는다.
- 파일을 drag하는 동안 drop 가능 상태가 명확히 보인다.

## Phase 5. 가상화 그리드

**목표:** 대량 데이터 탐색에 적합한 안정적이고 반응성 있는 작업 화면을 완성한다.

### 해야 할 일

- 행과 컬럼 가상화
- 고정 header와 안정적인 grid 치수
- 컬럼 크기 조절, 숨기기, 이름 검색
- 긴 값 축약과 전체 값 확인 UI
- 현재 행 범위, 로딩, 행 수 계산 상태 표시
- Data, Schema, Metadata 화면 완성
- 빠른 스크롤의 요청 병합, 선행 읽기, stale response 처리 조정

### 테스트

- 많은 논리 행과 컬럼에서 렌더링 DOM 수가 제한되는지 확인
- 첫 행부터 마지막 행까지 빠른 스크롤
- 컬럼 resize, hide, search 이후 레이아웃 안정성
- 로딩, 빈 파일, 오류, 부분 메타데이터 상태
- 긴 문자열, 긴 컬럼 이름, nested 값이 주변 UI를 덮지 않는지 확인
- 일반 데스크톱과 작은 창 크기의 screenshot 검증
- 스크롤 중 UI thread 장시간 block 여부 확인

### 완료 조건

- 데이터 크기와 무관하게 렌더링되는 셀 수가 제한된다.
- 동적 상태 변화가 그리드와 주변 레이아웃을 불필요하게 움직이지 않는다.
- 빠른 탐색 중 잘못된 페이지가 순간적으로 표시되지 않는다.

## Phase 6. Excel 방식 선택과 클립보드

**목표:** 가상화와 페이지 경계를 넘어 일관된 셀 선택과 복사를 제공한다.

### 해야 할 일

- anchor, active cell, 직사각형 범위를 갖는 논리 선택 모델 작성
- 클릭, drag, `Shift+클릭`, 행·컬럼 header 선택 구현
- 화살표, `Shift`, `Ctrl`, `Ctrl+Shift`, `Ctrl+Alt`, `Ctrl+Alt+Shift`, `Home`, `End`,
  `PageUp`, `PageDown` 구현
- `Ctrl+A`, `Escape`, macOS `Command` 대응
- 선택 영역과 focus 시각 상태 및 자동 스크롤 구현
- TSV quoting과 clipboard 기록 구현
- 미로딩 페이지의 chunk 조회와 복사 진행 상태, 취소 구현
- 측정 결과를 바탕으로 복사 soft limit와 hard limit 확정

### 테스트

- 선택 reducer의 anchor, active cell, 범위 정규화 unit test
- 모든 키 조합의 이동과 확장 table-driven test
- 비어 있는 셀과 연속 데이터 영역에서 `Ctrl+화살표` 경계 동작
- `Ctrl+Alt+화살표`의 전체 표 경계 이동과 두 단축키의 `Shift` 범위 확장
- 미로딩 page와 projection을 넘는 경계 탐색, unknown row count의 EOF 탐색, 오래된 탐색 취소
- source/query backend가 target 좌표를 1회 응답하고 frontend가 중간 page 없이 target page만
  cache miss 시 읽는 경계 탐색 fast path
- `large-csv.csv` 250,000×40 release native Ctrl+Down p95 2초 이하 성능 회귀
- 가상 스크롤과 페이지 교체 후 선택 유지
- tab, CRLF, quote, null, 빈 문자열이 있는 TSV 직렬화
- TSV를 다시 파싱했을 때 원래 직사각형 구조와 일치하는지 확인
- 큰 범위의 확인, 진행 상태, 취소, soft/hard limit
- 검색 input에 focus가 있을 때 그리드 단축키가 입력을 가로채지 않는지 확인

### 완료 조건

- 명세된 마우스와 키보드 선택 동작이 가상화 여부와 무관하게 일치한다.
- 복사한 범위를 Excel에 붙여넣었을 때 행과 컬럼 구조가 유지된다.
- 큰 선택 범위가 무제한 메모리 사용이나 UI 정지를 만들지 않는다.

## Phase 7. 안정화와 배포

**목표:** 대표적인 실제 파일에서 성능과 안정성을 검증하고 설치 가능한 앱을 만든다.

### 해야 할 일

- 대표 크기와 타입 조합의 benchmark fixture와 생성 도구 작성
- 열기 시간, 페이지 응답 시간, 스크롤, cache, 메모리 측정
- 파일 교체와 취소 반복 시 handle, task, memory leak 점검
- 오류 메시지, logging, crash 대응 정리
- 최소 Tauri capability와 배포 설정 검토
- Windows installer와 파일 연결 구성
- 사용자 README와 지원 범위, 알려진 제한 작성
- 전체 회귀 테스트와 실제 UI 검증

### 테스트

- 작은 파일과 대용량 CSV·Parquet benchmark
- 반복적인 열기, 닫기, 교체, 취소 soak test
- 손상되거나 의도적으로 큰 metadata와 record를 가진 입력
- clipboard hard limit과 메모리 상한 회귀 테스트
- production build와 깨끗한 환경의 installer 설치·제거
- 설치 후 파일 더블클릭, drag and drop, 일반 파일 열기
- 데스크톱과 작은 창 크기의 최종 screenshot 검증

### 완료 조건

- 합의된 성능 예산과 메모리 상한을 만족한다.
- 지원 기능의 전체 자동 테스트와 실제 데스크톱 검증이 통과한다.
- installer에서 CSV와 Parquet 파일 연결 및 실행이 동작한다.
- 알려진 제한과 실행하지 못한 테스트가 문서화되어 있다.

## Phase 8. 컨텍스트 메뉴, 다중 실행, 다중 문서

**목표:** 선택과 복사 계약을 유지하는 셀 컨텍스트 메뉴를 추가하고, 독립적인 다중
프로세스와 한 창의 CSV·Parquet 다중 문서 탭을 제공한다.

구현은 `artifacts/phase-8/40-implementation-plan.md`의 8A~8E 순서를 따른다.

### 해야 할 일

- `documentId`와 `sessionId`를 분리한 `DocumentRegistry`와 batch open API 구현
- 문서별 source, page cache, CSV worker, cancel, close, stale response 수명주기 격리
- native dialog multi-select, multi-drop, multi-path startup argv의 입력 순서와 부분 성공 지원
- single-instance plugin과 두 번째 실행 전달 경로 제거, invocation별 독립 PID/window 보장
- 문서 탭 store, 64개 방어 상한, batch 32개, canonical path dedupe, close와 overflow UI 구현
- 문서별 Data/Schema/Metadata, page/scroll, selection, column, loading/error 상태 보존
- `Ctrl+Tab`, `Ctrl+Shift+Tab`, `Ctrl+W`와 접근 가능한 tablist 구현
- 선택 내부/외부 우클릭 계약과 네 액션의 셀 컨텍스트 메뉴 구현
- 컨텍스트 메뉴 viewport collision, keyboard, focus 복원, lifecycle close 구현
- cache, 동시 open, CSV worker의 프로세스 단위 자원 상한 적용
- 1,000만 행×10열 저카디널리티·반복 데이터와 고카디널리티 Parquet release fixture를 같은
  논리 스키마·row-group 설정으로 생성하고 manifest/checksum/실제 byte size/압축률 기록

### 테스트

- registry 8개 일반 사용과 64/65개 경계, 중복 경로 재사용, 부분 실패, deterministic order,
  slot race
- 여러 문서의 page/cache/worker/selection/copy/error 격리와 close 후 정확한 자원 해제
- context menu 선택 보존, 네 액션, Ctrl+C byte 동일성, keyboard와 clipboard fault
- dialog/drop/startup argv로 CSV와 Parquet 여러 파일 열기와 파일별 오류
- release 설치본 2~5개 PID/window, association invocation 독립성, Unicode·공백 경로
- 1440×900, 1024×768, 800×600 Browser interaction·geometry·screenshot
- 실제 Tauri 100%/150% scale, 시스템 clipboard hash, 8-tab overflow screenshot
- 단일 프로세스 100-cycle과 총 100 invocation 다중 프로세스 soak
- 저카디널리티와 고카디널리티 1,000만 행 Parquet 각각의 cold open, 첫·중간·row-group
  경계·마지막 page, projection, random jump, steady memory 검증
- frontend 전체 gate, Rust 전체 gate, release Tauri와 NSIS build/install 회귀

### 완료 조건

- 컨텍스트 메뉴가 마우스와 키보드에서 같은 논리 선택과 기존 복사 파이프라인을 사용한다.
- 한 창에서 8개 문서의 일반 사용 상태와 backend 자원이 격리되고, 64개까지 열 수 있으며
  65번째 파일만 비파괴적으로 거부된다.
- 앱과 파일 연결의 각 invocation이 실제 독립 PID/window를 만들며 서로 영향을 주지 않는다.
- close, configure, page, copy, worker 경쟁에서 wrong-tab 또는 닫힌 탭 late update가 없다.
- 합의된 cache·worker·memory 상한과 soak 기준을 만족한다.
- 저카디널리티와 고카디널리티 1,000만 행 Parquet를 모두 전체 materialize하지 않고
  성능·메모리 예산 안에서 탐색한다.
- `artifacts/phase-8/10-test-plan.md`의 자동, Browser, native, installer 증거가 모두 존재한다.
  필수 환경 때문에 실행하지 못한 항목은 완료로 표시하지 않고 `BLOCKED`로 기록한다.

## Phase 9. 입력 포맷 구조, CSV profile과 전체 query

**목표:** 입력 포맷을 확장 가능한 공통 source 계약으로 정리하고, configurable copy, CSV typed
profile과 전체 파일 대상 filter·search·stable sort를 bounded memory/disk로 제공한다.

**상태:** 구현 완료, 필수 UI·soak gate BLOCKED (2026-07-15)

구현은 `artifacts/phase-9/40-implementation-plan.md`의 9A~9F 순서를 따른다. 제품 기본값과
세부 동작은 `00-scope.md`, UI는 `20-ux-design.md`, source/query/temp 계약은
`30-query-engine-design.md`를 따른다.

### 해야 할 일

- compile-time `FormatRegistry`, `FormatDescriptor`, `TabularSource`와 capability 계약 구현
- CSV/Parquet handler 이전, generic metadata fallback과 runtime supported-format 목록 연결
- Excel/TSV/CSV/Custom clipboard preset, preview와 atomic 전역 settings 구현
- CSV Auto/All Text/Ask 기본 열기와 사후 Parsing Profile 변경
- profile column 다중 선택, bulk apply/undo, sample preview와 전체 파일 검증
- invalid 원문, source null과 empty string을 구별하는 typed CSV 변환 계층 구현
- engine-neutral QueryPlan/QueryResult/QueryBudget와 document/session/query/task generation 구현
- 동일 fixture로 DataFusion/DuckDB/direct spike 후 query engine 선택과 dependency 승인
- 전체 source/result 대상 typed filter, global/column search와 distinct paging 구현
- nulls-last multi-column stable sort, result paging, progress와 cancel 구현
- app-local-data의 process/document/query temp, owner lock, startup janitor와 disk budget 구현
- 세 viewport UI, 실제 Tauri, 8-tab/5-process와 10M low/high cardinality 통합 검증

### 테스트

- 모든 format handler의 공통 summary/schema/page/projection/precision/error contract
- test-only handler가 DocumentRegistry/query/grid 핵심 분기 변경 없이 generic UI에 표시되는지 확인
- copy preset/custom serializer round-trip, null/empty/정밀도와 실제 clipboard
- CSV inference, bulk selection, invalid/null, preview generation, validation cancel과 apply rollback
- filter/search/sort가 현재 page가 아닌 전체 결과에 적용되는지 cross-format checksum으로 검증
- 늦은 preview/query/page/status의 wrong-document/session/result 적용 0
- forced spill, disk cap/free-space, 정상/취소/실패/crash cleanup과 다른 process temp 보호
- 1,000만 행 x 10열 저·고카디널리티 Parquet와 대용량 CSV 성능/resource budget
- frontend/Rust 전체 gate, release/NSIS build와 Phase 1~8 regression
- Playwright Chromium으로 1440x900, 1024x768, 800x600 interaction·geometry·screenshot
- `docs/UI_VALIDATION.md`의 Browser interaction, geometry, screenshot과 실제 Tauri/native gate

### 완료 조건

- `artifacts/phase-9/10-test-plan.md`의 필수 FMT/CPY/CSV/QRY/LIFE/TMP/PERF/UI 테스트가 PASS다.
- 새 tabular handler 추가가 reader, registry, 선택적 metadata renderer와 contract fixture로 제한된다.
- CSV profile 변경이 원본을 수정하지 않고 invalid/null/empty와 typed precision을 보존한다.
- filter/search/sort가 10M low/high fixture에서 정확하고 memory/spill/cancel budget 안에 동작한다.
- query/profile/tab/process 종료 후 active resource와 temporary data가 누적되지 않는다.
- query engine 선택, dependency 승인과 측정 결과가 `engine-spike.md`와 최종 설계에 기록된다.
- HIGH/MEDIUM 결함과 필수 BLOCKED가 없고 `50-integration.md`, `90-review.md`, UI 증거가 완성된다.

## Phase 10. OES HDF5 읽기 지원

> 이 절은 2026-07-17 당시 구현 계약과 결과를 보존한다. 실제 OEF H5 v3 입력 구조는 Phase 11과
> `docs/PROJECT_SPEC.md` 12절이 대체한다.

**목표:** 루트의 `time`, `wavelength` attribute와 2차원 int32 `intensity` dataset을 사용하는
OES HDF5를 정적 HDF5/Blosc runtime으로 안전하게 열고, 기존 tabular grid에서 bounded page와
projection으로 탐색한다.

**상태:** 구현 완료, 필수 security·performance·installer gate BLOCKED (2026-07-17)

구현은 `artifacts/phase-10/40-implementation-plan.md`의 10A~10E 순서를 따른다. 제품 동작은
`00-scope.md`, 검증은 `10-test-plan.md`, UI는 `20-ux-design.md`, native/source 설계는
`30-hdf5-design.md`를 따른다.

### 해야 할 일

- `hdf5-metno 0.13.0` static+blosc-zstd와 `ndarray 0.17` dependency/build/license spike
- process 최초 HDF5 초기화, dynamic filter/VOL/VFD plugin 차단과 static Blosc availability 확인
- `OES HDF5` format descriptor, handler와 typed structure/error 계약
- local hard-linked `/intensity` 검증과 external link/VDS/external storage 거부
- numeric/UTF-8 time·wavelength axis, optional datetime hint와 deterministic unique column binding
- 파일당 128 MiB/process 256 MiB axis lease, 4,096 wavelength와 64 MiB decoded chunk 상한
- 200행 x 64열 hyperslab page/projection, time-only intensity I/O 0과 coalesced column slice
- 64열을 넘는 source의 공통 bounded initial projection과 actual projection cache key
- generic Data/Schema/Metadata, virtual grid, selection과 clipboard 연결
- `.h5/.hdf5` dialog/drop/startup 지원과 broad Windows file association 제외
- actual Python hdf5plugin golden, corrupt/security/large fixture와 release/NSIS clean-runtime 검증

### 테스트

- profile attribute 없이 핵심 세 객체만 있는 OES와 axis type/precision matrix
- missing object, rank/dtype/shape/filter mismatch, truncated chunk와 arbitrary HDF5 typed error
- duplicate/blank/time wavelength label의 deterministic projection 이름
- first/middle/chunk boundary/last/EOF와 1/64/65열 projection
- wide 4,096 wavelength initial page와 10M x 64 low/high release fixture
- 전체 intensity materialize 0, axis/chunk/page cache/process memory 상한
- dynamic plugin, soft/external link, VDS와 external storage 차단
- mixed CSV/Parquet/OES batch, 8-tab lifecycle와 2~5 release process
- 세 viewport Browser interaction·geometry·screenshot과 실제 Tauri dialog/drop/startup/clipboard
- static binary import, license notice, release/NSIS clean install과 기존 format 회귀

### 완료 조건

- `artifacts/phase-10/10-test-plan.md`의 모든 필수 OES 테스트 ID가 PASS다.
- 실제 Blosc filter 32001/Zstd 파일을 Python, system HDF5, plugin env와 loose native DLL 없이 읽는다.
- page와 projection이 전체 intensity를 materialize하지 않고 axis/chunk/cache/process 상한을 지킨다.
- unknown attribute는 무시하고 현재 계약 밖의 layout과 외부 참조는 안전한 typed error로 거부한다.
- OES가 전용 grid 분기 없이 generic UI, selection과 clipboard에 표시된다.
- CSV/Parquet와 Phase 9 query의 정확성·성능·native packaging 회귀가 없다.
- HIGH/MEDIUM 결함, 필수 BLOCKED가 없고 integration/review/UI/native 증거가 완성된다.

## Phase 11. OEF H5 v3와 대용량 탐색·값 표현 안정화

**목표:** 실제 OES H5 version 3의 dataset/transpose 구조를 지원하고, WebView scroll 한계와 마지막
행 geometry를 수정한다. 대용량 Parquet filter/sort와 Ctrl 경계 탐색을 source-native bounded
algorithm으로 가속하며 raw typed value, 타입별 전역 display와 copy 표현을 분리한다.

**상태:** 구현 완료, 필수 performance·외부 gate BLOCKED (2026-07-20)

구현은 `artifacts/phase-11/40-implementation-plan.md`의 11A~11F 순서를 따른다. 제품 동작은
`00-scope.md`, 검증은 `10-test-plan.md`, UI는 `20-ux-design.md`, source/value/grid/query 설계는
`30-technical-design.md`를 따른다.

### 해야 할 일

- writer 권장 `format=oesh5`는 판별에서 제외하고 `format_version=3`,
  `shape=[n_time,n_wavelength]`와 실제 dataset 구조 검증
- `/time`, `/wavelength` 1차원 dataset과 `/oes[wavelength,time]` int32/int64 transpose paging
- Blosc filter 32001/Zstd static decode, decoded 64 MiB 이하의 임의 chunk shape와 unknown compression typed error
- source typed payload, display/copy formatter와 Settings V3 atomic migration
- timestamp `YYYY-MM-DD HH24:MI:SS.F...`, timezone annotation 제거와 raw metadata 보존
- 실제 문자열 개행, 최대 2줄의 고정 row 높이와 전체 값 보기
- 열 header separator 더블클릭/menu의 loaded·cached display 기준 너비 auto-fit과 80..800 px clamp
- logical/physical offset을 분리한 segmented/anchored row virtualization
- 실제 마지막 row의 content/border와 horizontal scrollbar geometry 수정
- OEF/Parquet/CSV/query source-native boundary scanner, cache, cancellation과 target-only IPC
- Parquet predicate/projection pushdown, 최소 result index와 late page materialization
- temp warning의 estimated bytes, 기본 5 GiB safety reserve와 10 GiB hard cap 구분
- 세 viewport, 실제 WebView2 100%/150% DPI, Windows clipboard와 release/NSIS 회귀 검증

### 테스트

- OEF H5 v3 attribute/dataset/type/shape/filter/link matrix와 `/oes[w,t]` transpose checksum
- time/wavelength integer/float/string, oes int32/int64 경계와 string time `""` empty 판정
- decoded 64 MiB 이하의 서로 다른 chunk shape와 초과 chunk limit 오류, first/middle/chunk-boundary/last/EOF projection
- 5,850,000행의 986,803 전후와 실제 마지막 행, 기존 10M first/middle/last scroll
- 마지막 row full geometry, fixed two-line string과 세 viewport screenshot
- header/menu auto-fit의 font/padding/icon 측정, no-backend-scan과 document별 width 보존
- Ctrl/Ctrl+Shift/Ctrl+Alt/Ctrl+Alt+Shift target, focus, stale cancellation과 page-call count
- OEF no-empty O(1), Parquet vector scan과 반복 boundary cache release 성능
- 5.85M/10M Parquet filter/sort count/checksum, plan pushdown, memory/temp/cleanup
- timestamp unit/timezone, 모든 scalar의 raw/display/copy와 Rust/TypeScript parity
- Settings V2→V3 migration, copy snapshot, actual Windows clipboard와 Excel round-trip
- frontend/Rust 전체 gate, release/NSIS clean runtime과 Phase 1~10 regression

### 완료 조건

- `artifacts/phase-11/10-test-plan.md`의 H5V3/VIRT/GEO/AFIT/NAV/QRY/VAL/UI/PKG 필수 항목이 PASS다.
- 실제 OEF H5 v3를 전체 `/oes` materialization 없이 정확한 transpose mapping으로 읽는다.
- 5.85M과 10M Parquet의 실제 마지막 행을 완전히 표시하고 선택·복사할 수 있다.
- 대용량 filter/sort가 정확하고 전체 display/raw 문자열 복제나 26 GiB 오인 경고가 없다.
- Ctrl 경계 탐색이 empty 의미를 보존하고 중간 page request 없이 성능 예산을 만족한다.
- timestamp, multiline string과 모든 scalar가 raw/display/copy 정밀도 계약을 지킨다.
- column auto-fit이 전체 파일 scan 없이 현재 표시 후보로 동작하고 수동 resize·문서 상태를 보존한다.
- HIGH/MEDIUM 결함과 필수 BLOCKED가 없고 integration/review/UI/native 증거가 완성된다.

## Phase 12. 대용량 query·복사와 grid 작업 흐름 안정화

**목표:** 정렬 결과 index의 불필요한 ordered window/position materialization을 제거하고, query
page가 필요한 source row identity와 column projection만 bounded하게 읽도록 수정한다. 정렬 뒤
scroll/navigation, tab 복귀, logical focus, Find, 파일/컬럼 reorder와 filtered/sorted bulk copy를
하나의 query snapshot 계약으로 안정화한다. H5는 `format` 값 대신 확장자·signature·실제 구조로 판별한다.

**상태:** 완료 (2026-07-21)

구현은 사용자 승인 뒤 `artifacts/phase-12/40-implementation-plan.md`의 12A~12H 순서로 완료했다.
제품 동작은 `00-scope.md`, 검증은 `10-test-plan.md`, UI는 `20-ux-design.md`, query/source/grid 설계는
`30-technical-design.md`를 따른다.

### 해야 할 일

- query result를 정렬된 source row identity 한 열의 물리 table로 축소
- 수정하지 않는 table의 연속 physical rowid를 logical result position으로 사용하고 invariant 검증
- 최대 200개 position/source identity를 먼저 읽고 query connection lock 해제
- `ReadQueryPageRequest.columns`와 query logical columns/page projection 분리
- Parquet ProjectionMask+RowSelection sparse read와 CSV checkpoint sparse read
- foreground page 우선, prefetch 억제, same-key dedupe와 stale generation 폐기
- find, copy, boundary와 first/middle/last page를 새 position 계약으로 이전
- 정렬된 query 순서의 Ctrl boundary, Ctrl+Alt absolute와 PageUp/PageDown target-only navigation
- filter/sort 뒤 logical row·column focus 보존·clamp와 rectangular range의 active cell 축소
- inactive tab virtualizer/request pause와 cache-valid tab 복귀 zero-IPC geometry restore
- 전역 match-only Filter 제거, `Ctrl+F` draft와 명시적 조회, multi-sort priority UI
- 파일 tab과 document별 column ID order의 drag·keyboard reorder
- query-aware 부분/전체 copy의 filtered row, sorted order, visible reordered column 계약
- 5.85M행×1열 backend streaming copy, wide H5 adaptive hyperslab과 copy attempt history/error
- `.h5/.hdf5` signature/version/shape/dataset 구조 판별과 `format` attribute 검사 제거
- low/high 5.85M fixture의 sort/page/pending/RSS/temp/cancel/lifecycle 검증

### 테스트

- 1열 result index schema, physical rowid 0..count-1과 source identity 1:1
- asc/desc/3-column stable sort, 원본 row identity tie-breaker와 양방향 nulls-last
- first/middle/986,803/last/EOF와 deterministic random page checksum
- page당 identity 200, projection 64, source-before-limit 전체 join 0
- Parquet high-cardinality sparse row selection과 CSV checkpoint grouping decode audit
- Ctrl/Ctrl+Shift/Ctrl+Alt/Ctrl+Alt+Shift, Home/End, PageUp/PageDown의 query logical target
- 빠른 scroll, projection 변경, query replace/cancel/tab close의 permanent pending·stale page 0
- release에서 low sort p95 1.5초, 첫 visible page p95 2초, low prepared page p95 250ms,
  high random page p95 1초 이하
- query peak RSS 1.5 GiB, process temp 10 GiB 이하와 cleanup
- 5.85M×1 query copy page/value IPC 0, wide H5 fixed 64-column group 제거와 clipboard atomicity
- Find explicit execution, tab/column reorder, focus 보존과 tab 왕복 zero-IPC/flash E2E
- H5 `format` missing/임의 값 구조-valid matrix와 unknown compression typed error
- 세 viewport Playwright interaction/geometry/screenshot과 실제 5.85M Parquet/WebView2 clipboard smoke
- frontend/Rust 전체 gate와 final release/NSIS 회귀

### 완료 조건

- `artifacts/phase-12/10-test-plan.md`의 IDX/PAGE/NAV/RACE/PERF/LIFE/QUX/COPY/H5/UI 필수 항목이 PASS다.
- result index가 source identity 한 열만 저장하고 별도 ordered window position/value 복사본이 없다.
- 모든 query page는 source value 전에 최대 200개 identity를 제한하고 요청 projection만 decode한다.
- 정렬 후 first/middle/last와 연속 scroll/PageDown에서 빈 row 또는 영구 pending이 없다.
- query logical 좌표에서 모든 navigation, Shift selection과 focus visibility가 정확하다.
- low/high cardinality의 correctness, 성능, RSS, temp, cancel과 cleanup 예산을 만족한다.
- filtered/sorted 부분·전체 copy가 backend streaming과 typed operation state로 정확히 동작한다.
- Find, tab/column reorder, logical focus와 H5 구조 판별이 승인된 UX·기술 계약과 일치한다.
- HIGH/MEDIUM 결함과 필수 BLOCKED가 없고 integration/review/UI/native 증거가 완성된다.

## Phase 13. 후속 대용량 탐색·CSV 준비·정렬 UX와 시간 타입 안정화

**목표:** 필터·정렬 결과의 Ctrl 경계 탐색을 adaptive batch와 query-order bitmap으로 가속하고,
CSV를 profile generation마다 한 번 준비해 page/query/copy가 재사용하게 한다. 파일 탭과 컬럼을
직접 pointer drag로 재정렬하고 Shift 의존성이 없는 multi-sort panel을 제공한다. transient UI의
lifecycle을 정리하고 Timestamp 설정과 Arrow Duration을 raw/display/copy/query 전 계층에서 지원한다.

**상태:** 구현 완료, 필수 performance·external native gate BLOCKED (2026-07-23)

구현 범위와 순서, 제외 항목과 완료 조건은 `artifacts/phase-13/00-scope.md`를 따른다. Phase 12의
발견 사항과 상세 계약은 `artifacts/phase-12/95-follow-up-requests.md`가 근거다.

### 해야 할 일

- one-column adaptive occupancy scan과 query logical known/occupied bitmap
- CSV background prepared source, generation invalidation, cleanup과 release 성능 gate
- 파일 탭·컬럼 header 직접 pointer drag와 external file drop state 분리
- Shift 기능이 없는 draft/apply multi-sort editor와 criteria row drag
- Copy history, Column chooser와 transient status의 outside/Esc/focus lifecycle
- Timestamp preset/advanced 설정과 Value display formats 내부 summary/detail 전환
- Arrow Duration/CSV Duration profile의 signed count·unit·precision·query/copy 지원
- 세 viewport와 실제 Tauri/Release/NSIS 통합 검증

### 완료 조건

- `artifacts/phase-13/10-test-plan.md`의 필수 테스트가 PASS다.
- 5.85M filtered/sorted Ctrl boundary와 prepared CSV가 정확성·성능·자원 상한을 만족한다.
- pointer drag, multi-sort, transient surface와 설정 상세가 세 viewport와 실제 Tauri에서 동작한다.
- Timestamp와 Duration의 source/display/default/raw copy 및 filter/sort 의미가 일치한다.
- HIGH/MEDIUM 결함과 필수 BLOCKED가 없고 integration/review/UI/native 증거가 완성된다.

## Phase 14. CSV 단일 스캔 columnar cache와 UI 재구성

**목표:** 5,850,000행 CSV의 row index와 query preparation 중복 scan, 행 단위 DuckDB 적재와
unfiltered Ctrl 200행 반복을 제거한다. 같은 scan에서 Arrow RecordBatch 기반 raw/typed Parquet,
cell-state bitmap, checkpoint와 manifest를 만들고 DuckDB는 typed cache의 filter/multi-sort에 사용한다.
multi-sort blank level, Settings inline accordion, column live reflow와 source-order restore를 함께 구현한다.

**상태:** 구현 완료, 필수 performance·architecture gate BLOCKED (2026-07-23)

Arrow/Parquet persistent cache, 2-bit cell-state bitmap, OS file identity와 process 공용 lock·lease,
bitmap Ctrl 탐색, blank-first multi-sort, Settings inline accordion, mounted-cell live column drag와
source-order restore를 구현했다. 전체 frontend/Rust/Playwright, 실제 Tauri smoke, release executable과
NSIS build는 PASS했다. 최신 측정과 미충족 gate는 `artifacts/phase-14/40-implementation.md`,
`50-integration.md`, `90-review.md`에 기록한다.

확정 범위는 `artifacts/phase-14/00-scope.md`, UI는 `20-ui-design.md`, CSV 준비 아키텍처는
`30-csv-preparation-architecture.md`를 따른다.

### 해야 할 일

- session별 `CsvPrepareCoordinator`와 단일 source scan lifecycle
- Arrow RecordBatch→raw/typed Parquet, 2-bit state bitmap, row checkpoint와 atomic manifest
- source read/decoded/cache byte 계수와 temporary storage budget
- unfiltered source bitmap Ctrl, filtered/sorted query logical bitmap gather
- persistent fingerprint cache와 profile generation invalidation
- blank-first searchable multi-sort draft
- Settings typography와 Value display formats inline accordion
- full mounted-column floating strip과 live reflow drag
- source schema column order restore
- 5.85M low/high release benchmark, 세 viewport와 실제 Tauri/NSIS 검증

### 완료 조건

- `artifacts/phase-14/10-test-plan.md`의 필수 테스트가 PASS다.
- 원본 CSV background scan 1회, preparation 60초/2.5배 개선, RSS/temp/cancel 상한을 만족한다.
- Ready 이후 Ctrl navigation source read 0과 네 방향 latency/correctness gate를 만족한다.
- sort/settings/drag/reset UI가 세 viewport와 실제 WebView2에서 동작한다.
- 전체 frontend/Rust/E2E/release/NSIS gate가 PASS하고 HIGH/MEDIUM 결함과 필수 BLOCKED가 없다.

## Phase 15. CSV 준비 경로 성능 재설계

**목표:** 5,850,000행 high-cardinality CSV의 약 58.38초 준비 시간을 구성 단계별로 줄이고,
raw·typed·empty·invalid 의미와 DuckDB query 계약을 유지하면서 bounded-memory 병렬 준비 경로를
확정한다. 타입은 제한된 표본으로 자동 결정하며 기본 Auto 흐름에서 사용자 확인을 요구하지 않는다.

**상태:** 구현 완료, 필수 native·soak gate BLOCKED (2026-07-24)

측정 근거는 `artifacts/phase-14/csv-high-stage-profile.md`와
`artifacts/phase-14/polars-high-stage-profile.md`다. 확정 범위와 비범위는
`artifacts/phase-15/00-scope.md`, 추적 가능한 gate는 `10-test-plan.md`, 데이터 경로는
`30-csv-polars-architecture.md`, 작업 순서는 `40-implementation-plan.md`, 최신 Polars 제품 통합의
세부 구현과 rollback 기준은 `41-polars-product-integration-plan.md`를 따른다.

### 해야 할 일

- `states.bin`을 연속 buffer 또는 큰 buffered chunk로 저장해 274만 회 8-byte write 제거
- query temp에서 persistent cache로 약 767MB를 다시 복사하지 않는 partial→atomic publish
- bounded sample 기반 자동 타입 추론과 확인 modal 없는 Auto 흐름
- compact typed/raw/state partition schema와 preparation frontier
- Polars Rust minimal-feature POC의 속도·RSS·취소·parity·EXE/NSIS 크기 측정
- Polars 0.51 POC의 약 4.55GB RSS 원인을 구 in-memory sink로 확정하고, Rust 1.97.1 + Polars 0.54.4
  최신 streaming sink 재측정에서 8스레드 5회 wall 중앙값 12.206초·최악 12.938초·peak RSS 최악
  1.103GiB·출력 parity PASS를 확인
- 최신 Polars 경로를 same-EXE hard-cancel helper로 연결하고 CSV preparation provider 기본값으로
  채택했으며 DuckDB filter/sort/query는 유지
- Rust 1.97.1 toolchain 전환은 양쪽 252 test, Clippy, release/NSIS, EXE·DLL import와 native query/H5를
  통과했으며 상세 결과는 `artifacts/phase-15/42-rust-1.97-migration-validation.md`에 기록함. 재부팅 뒤
  1.97 full native smoke와 실제 5.85M×1 clipboard를 검증했다. 이후 Polars 제품 경로는 high CSV
  5회 median 14.701초·p95 14.931초·peak RSS 약 1.150GiB를 통과하고 default feature로 연결했다.
  linker warning 0, 최종 default-Polars native·clean install·soak/fault 증거는 남아 있음
- source read, decoded bytes, writer queue, cache 구성, stage progress 계측
- Settings에 query temporary data와 persistent CSV cache의 사용량을 분리해 표시하고, 경로·항목 수·삭제
  영향을 설명하는 비활성 CSV cache 삭제 기능 제공
- warm cache 복원 시 row count/index 상태를 `Complete`로 함께 게시해 preparation/row-count UI와 polling이
  나타나지 않도록 하고 release 재열기 회귀 검증
- Phase 14의 page p95, cold 5회, fault, soak, copy와 native 증거 공백 재검증

### 완료 조건

- `artifacts/phase-15/10-test-plan.md`의 필수 gate가 모두 PASS다.
- high-cardinality 5.85M cold preparation 5회 median이 15초 이하이고 p95가 20초 이하다.
- peak RSS 1.5GiB, decoded batch 64MiB, cancel terminal 1초 상한을 지킨다.
- direct preview와 Ready cache의 typed/raw/empty/invalid, profile 변경, page/query/copy 결과가 같다.
- Ready page p95 20ms, warm cache Ready 1초, Ready 이후 navigation source read 0을 만족한다.
- persistent cache 사용량·경로·삭제 결과가 Settings에서 명확하고 active lease와 app-owned 경계를 지킨다.
- 같은 cache schema/layout의 warm hit는 앱 버전과 무관하게 source scan 및 준비 UI 없이 즉시 Ready다.
- 이전 release의 version 포함 directory key로 남은 호환 compact-v3 entry도 manifest로 발견해 즉시
  재사용하며, cache 삭제 뒤 storage 사용량은 backend에서 전체 snapshot을 다시 조회한다.
- Polars 실행 파일·installer 증가량과 dependency audit, 사용자의 runtime dependency 채택 결정을
  기록한다. 이 조건은 `60-dependency-package-audit.md`에서 충족했다.
- 전체 Rust/frontend/E2E/release/native gate와 Phase 14에서 승계한 필수 증거가 PASS다.

## Phase 16. CSV preparation 상호작용과 navigation focus 안정화

**목표:** cold CSV preparation 중 해당 문서 Data view에서 새 query·distinct·copy·navigation 작업을
시작하지 못하게 하면서 진행·취소와 문서 수명주기 동작은 유지한다. warm cache Ready는 차단 화면 없이
즉시 열고, native boundary 이동 뒤 active cell과 focus가 viewport 밖에 남는 회귀를 수정한다.

**상태:** 완료 (2026-07-29)

확정 범위와 상태 계약은 `artifacts/phase-16/00-scope.md`, 추적 가능한 검증은
`artifacts/phase-16/10-test-plan.md`를 따른다.

### 해야 할 일

- `Preparing`인 문서의 Data view를 inert 처리하고 명시적인 progress overlay 제공
- filter, multi-sort, Find, copy, grid keyboard/pointer, column 작업과 CSV Profile 진입 차단
- 다른 문서 탭 이동·닫기, view 전환, Settings와 preparation Cancel 유지
- Ready/Failed/Cancelled terminal 상태에서 gate 해제와 prepared/direct source 계약 보존
- warm 즉시 Ready의 gate·spinner·Cancel DOM frame 0
- preparing 전환 전 열려 있던 transient surface와 focus를 안전하게 정리
- 반복 distinct/query 요청과 stale session 응답 누적 방지, backend wait/reuse/cancel 회귀 검증
- Ctrl boundary target page commit 뒤 active cell·selection·focus visibility 수정
- 세 viewport와 실제 5.85M cold/warm Tauri, release/NSIS 회귀 검증

### 완료 조건

- `artifacts/phase-16/10-test-plan.md`의 필수 테스트가 PASS다.
- preparing 중 신규 Data 작업은 0건이고 허용된 문서·진행·취소·Settings 동작은 정상이다.
- terminal 상태와 warm cache hit에서 차단 해제, direct/prepared source와 UI 상태가 정확하다.
- 반복 요청, tab close와 session 교체에서 worker·query·distinct·late update가 누적되지 않는다.
- native 연속 Ctrl boundary 이동 뒤 target cell과 grid focus가 viewport 안에서 검증된다.
- 전체 frontend/Rust/E2E/release/native gate가 PASS하고 HIGH/MEDIUM 결함과 필수 BLOCKED가 없다.

## Phase 17. 적응형 대용량 스크롤 page scheduling

**목표:** 느린 스크롤과 cache hit의 즉시 반응은 유지하면서 빠른 scrollbar·wheel 이동 중 거쳐 가는
uncached page를 조회하지 않고 최종 visible page만 foreground로 읽는다.

**상태:** 완료 (2026-07-30)

확정 범위와 상태·성능 계약은 `artifacts/phase-17/00-scope.md`, 추적 가능한 검증은
`artifacts/phase-17/10-test-plan.md`를 따른다.

### 해야 할 일

- logical row delta와 elapsed time 기반 scrub mode 및 hysteresis helper
- 빠른 이동 중 cache miss foreground와 adjacent prefetch 억제
- `scrollend` 또는 120ms quiet period에서 최종 page 단일 요청
- cache hit, 느린 이동, keyboard navigation과 segmented recenter fast path 유지
- stale response, source/query, projection과 마지막 행 geometry 회귀 검증
- 세 viewport와 실제 5.85M WebView2, release/NSIS 회귀 검증

### 완료 조건

- 빠른 uncached 이동의 중간 page 요청 0, 최종 foreground page 요청 1을 만족한다.
- 느린 탐색과 cache hit의 즉시 표시·prefetch 동작이 회귀하지 않는다.
- source/query의 논리 row, selection, focus, stale generation과 segment 경계가 정확하다.
- 전체 frontend/E2E/native/release gate가 PASS하고 HIGH/MEDIUM 결함과 필수 BLOCKED가 없다.

## Phase 18. query disk-pressure와 temporary storage 오류 안정화

**목표:** 대용량 filter/sort와 CSV preparation이 query temp와 persistent cache의 공통 disk budget을
초과하지 않게 하고, 회수 가능한 cache가 있으면 작업을 계속하며 부족하면 사용자가 조치할 수 있는
typed 오류를 반환한다.

**상태:** 구현 완료, 필수 large native spill·soak gate BLOCKED (2026-10-05)

### 해야 할 일

- 현재 query/cache byte, 동시 reservation과 free-space reserve를 반영한 DuckDB allowance
- 0.5~1 GiB 한도의 여러 CSV: 대기 작업의 조기 reservation 방지 및 검증된 원본 hardlink의 중복 과금 방지
- query 시작과 100ms monitor에서 검증된 inactive CSV cache의 deterministic LRU 최소 회수
- 같은 process와 다른 process의 active cache lease, foreign directory와 원본 파일 보호
- temp limit, disk-full과 temp directory I/O의 `QueryTempLimitExceeded` 정규화 및 경로 비노출
- cancel, replacement, failure와 shutdown의 reservation·query directory 정리
- 전체 Rust 회귀, release/NSIS와 실제 대용량 Windows forced-spill·lifecycle soak

### 완료 조건

- `artifacts/phase-18/10-test-plan.md`의 실행 가능한 자동 gate가 PASS다.
- 회수 가능한 inactive cache가 있으면 필요한 예산을 확보하고 query가 계속된다.
- active cache만 남거나 safety reserve가 부족하면 원본과 lease를 보존하고 typed actionable 오류가 난다.
- 동시 query allowance 합계가 hard cap과 5 GiB safety reserve를 침범하지 않는다.
- 빠른 query 교체·cancel·failure 뒤 reservation, active query와 temp directory가 기준선으로 복귀한다.
- 생성된 5.85M fixture의 별도 Windows release forced-spill·100-cycle soak를 포함한 필수 gate에
  BLOCKED가 없어야 Phase를 `완료`로 바꿀 수 있다.

## Phase 19. Arrow dictionary value-type query parity

**목표:** row group마다 다른 dictionary key/code를 비교하지 않고 decoded value와 실제 value 타입을
기준으로 categorical 컬럼의 표시, filter, sort와 모든 query 보조 기능을 일치시킨다.

**상태:** 완료 (2026-10-05)

### 해야 할 일

- 원래 `logicalType`과 재귀 해제한 required `valueLogicalType`의 Rust/TypeScript DTO 계약
- query scalar validation, result kind, duration, boundary/statistics/occupancy의 value-type 판정
- 서로 다른 local dictionary mapping을 가진 두 row-group fixture의 실제 key/value audit
- decoded native value filter, stable asc/desc null-last sort, distinct, Find, page와 copy parity
- dictionary binary와 nested value의 preview/full-value 재귀 처리
- categorical text/numeric filter UI, 세 viewport interaction과 실제 Tauri 회귀 검증

### 완료 조건

- row-group code가 달라도 같은 decoded value는 filter, sort와 distinct에서 같은 값으로 처리된다.
- 문자열 dictionary는 text 연산자, numeric dictionary는 native numeric order를 사용한다.
- null, empty, duplicate, binary와 nested dictionary 값이 직접 value 타입과 같은 계약을 지킨다.
- Rust 전체 suite, frontend unit/E2E, 실제 Tauri smoke와 release/NSIS가 통과한다.

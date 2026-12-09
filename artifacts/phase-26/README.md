# Phase 26 — Data Viewer Notebook

2026-12-09 사용자 지시에 따라 정식 Phase 기록으로 편입했다. **Phase 전체 상태는 진행 중**이다.
기록의 정식 편입과 필수 관문의 완료, 정식 실행 파일 교체는 별개의 사항이다.

## 범위와 검증 기록

- [공통 설계·범위](00-scope.md), [추적 가능한 테스트 계획](10-test-plan.md)
- [통합 결과](50-integration.md), [독립 검토·완료 조건별 상태](90-review.md)
- [남은 관문과 과거 계획의 구분](91-remaining-gates.md)
- [Jupyter 분석 셀 가독성](readable-notebook/50-integration.md), [앱 내부 ID 제거와 사람이 읽는 노트북](human-notebook/50-integration.md)
- [다중 Notebook·다중 시트](multi-notebook/50-integration.md), [UI 후속 조정](multi-notebook/ui-followup/50-integration.md)
- [Notebook 사이드바](multi-notebook/sidebar/50-integration.md), [행 메뉴·바로 닫기·차트 선택](multi-notebook/sidebar-actions/50-integration.md)
- [친절한 설명·빈 시작 화면의 범위](multi-notebook/friendly-ui/00-scope.md), [테스트 계획](multi-notebook/friendly-ui/10-test-plan.md), [통합 결과](multi-notebook/friendly-ui/50-integration.md), [독립 검토 PASS](multi-notebook/friendly-ui/90-review.md)

검토 문서에는 초기 실패와 그 뒤의 수정·재검증 이력을 함께 보존한다. 앞부분의 과거
BLOCKED나 계획만으로 최신 상태를 판단하지 않고, 각 문서의 후속 결과와 개발 계획을
함께 확인한다. 실제 OS 파일 연결·추가 Windows 배율 및 해당 수동 검증은 브라우저
성공으로 대체하지 않는다. 친절한 설명·빈 시작 화면·고정 모달 버튼의 후속 범위는
독립 검토 FU01–12 PASS로 마쳤다. 이것이 Phase 전체의 남은 수동 관문 완료를 뜻하지는 않는다.

## 실행 파일과 증거 보관

2026-12-09 사용자 승인으로 검증된 버전0.26.0을
`src-tauri/target/release/data-viewer.exe`에 정식 승격했다. 재빌드 없이 동일한 바이트를
복사하고 원자적으로 교체한 뒤 SHA256을 확인했다. [승격 기록](release-promotion.json)에
검증 출처와 이전 파일 정보를 보관한다. 실행 파일은 이 artifacts 폴더에 복제하지 않는다.

현재 정식 실행 파일은 `src-tauri/target/release/data-viewer.exe`다.
크기65,751,552bytes, SHA256
`76ba75700ecbb93d52d064304baf874befd4b9e7a50a1bb7049d1f4cf9649967`.
적용 대상 브라우저456건·프런트엔드1,152건은 전체·실패 범위·영향 범위 검증을 합쳐
통과했다. 실제 새 Windows EXE에서 저장·재시작 복원·공유, 오프라인 HTML과 처음부터
보이는 하단 버튼을 확인하고 독립 검토를 마쳤다. 최초 실패와 수정·재검증 이력도 유지한다.
이전 정식 v0.25 EXE는 `src-tauri/target/release/rollback/phase-25-176b5037/data-viewer.exe`에
보관했다. 사용 중인 후보 창과 그 실행 파일은 유지한다. 외부 배포·설치 파일 생성은
수행하지 않았으며, 이번 로컬 승격이 Phase 전체의 남은 수동 관문 완료를 뜻하지는 않는다.

테스트 스크린샷·대형 원본·생성 노트북·캐시·중간 JSON을 커밋 대상에 추가하지 않는다.
원시 로컬 증거와 `.tmp/phase-26`의 기존 기록은 삭제하지 않고 유지한다. 이곳에는
설계·계획·검증 요약과 증거 경로를 편입했다. 후속 완료 전 초안은 검증 중 경로에 남는다.

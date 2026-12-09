# Phase 25 범위

Data·SQL·Charts 작업 공간을 개편하고 대용량 탐색과 차트 연결, Settings 사용성을 개선한다.

- Files 목록과 Related Work, Source Reference를 통해 파일·SQL 탭·차트 시트를 연결한다.
- Data와 SQL 결과에서 Shift·Ctrl 다중 열 선택을 차트와 복사에 반영한다.
- 희소값·작은 그룹과 확대 상세 조회, 캡처한 원본 값 미리보기, 카드 선택·삭제를 개선한다.
- SQL 탭 이름을 인라인 편집하고 Tables/Query/Source Data 크기 조절과 원본 전체 탐색을 제공한다.
- SQL 결과의 100만 행 고정 제한을 제거하고 큰 선택은 셀 배열 복사 대신 결과 참조로 차트에 전달한다.
- Settings를 CSV·SQL·Copy·Display·Storage로 개편하고 실제 관리 폴더 열기를 제공한다.
- 세 작업 공간의 실제 OS 파일 드롭과 기존 상태 보존을 확인한다.

정식 실행 파일은 `src-tauri/target/release/data-viewer.exe`, v0.25.0이다.
최종 SHA-256은 `176B5037FED2F67F8C518BB66B10988B43F07426FA8A61643CEC650B14F3F07E`다.
2026-12-06 완료 작업은 사용자 수동 검증과 기존 검증 결과를 대조하는 작업이며 제품 변경이나
재빌드를 포함하지 않는다. 설치 파일 생성, 외부 릴리스 게시와 다른 Phase의 미실행 검증은 범위 밖이다.

제품 계약은 `docs/PROJECT_SPEC.md`, 결과는 [통합 기록](50-integration.md)과 [독립 검토](90-review.md)를 따른다.

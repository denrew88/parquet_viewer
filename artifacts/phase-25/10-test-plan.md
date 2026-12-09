# Phase 25 완료 조건과 검증 근거

기존 구현 중 계획과 후속 검증을 정리한 최종 추적표다. 실제 실행 결과와 제한은
[통합 기록](50-integration.md), [독립 검토](90-review.md)에 기록한다.

| 범위 | 완료 조건 | 검증 계층 |
| --- | --- | --- |
| T-P25-001–008 | 작업 공간 전환·연결·다중 열 선택·원본 참조의 정확성과 상태 보존 | component, 세 viewport browser, 실제 WebView2 |
| T-P25-009 | Data·SQL·Charts의 외부 다중 파일 drop 표시와 enter/leave 처리 | 세 viewport browser |
| T-P25-010 | 실제 Windows 파일 대화상자 열기와 Explorer 파일 드롭 | 실제 OS 입력의 사용자 수동 확인, native AX 후속 관찰 |
| T-P25-011 | 정적 검사·단위 테스트·브라우저 회귀·Release 빌드와 실제 앱 실행 | 기존 전체 실행 및 실패 범위 재실행 기록 |
| 희소 데이터·카드 조작 후속 | 확대 상세, 작은 그룹·이상치, 원본 값, 카드 선택·Delete·메뉴 | Rust/프런트엔드 테스트, browser, native |
| SQL 탐색·선택 후속 | 원본 전체 탐색, 크기 조절, 큰 결과와 선택 수명, Ctrl+A | 단위·통합·browser·100만 행 초과 native |
| T-P25-S01–S12 | Settings 탐색·초안·표시·경로·실제 탐색기 열기 | [Settings 계획](settings/10-test-plan.md)과 [검토](settings/90-review.md) |

2026-12-06의 OS 드롭 확인은 화면별로 서로 다른 CSV·Parquet 두 파일을 사용한다.
6개 경로가 각각 한 번 열리고 CSV 3행·Parquet 5행의 실제 값이 일치하는지 확인한다.
중복 재드롭·Esc 취소, 준비한 SQL 초안과 이름 있는 차트 시트의 보존은 사용자에게 명시적으로 확인한다.
기존 성공 SQL 결과나 설정된 차트 카드가 이 수동 검증의 준비 상태였다고 주장하지 않는다.

자동화 도구의 창 밖 좌표 제한은 실제 OS 드롭 성공의 증거가 아니다. 사용자 실제 입력 확인과
agent의 native AX 관찰을 구분한다. 별도의 native drag-out leave 동작은 수행하지 않았으며,
이 추가 관찰을 실제 수행했다고 기록하지 않는다. 기존 browser/component의 leave 검증은 유지한다.
원시 screenshot·JSON은 로컬 생성물로 유지하고 저장소에는 요약과 정식 승격 기록을 남긴다.

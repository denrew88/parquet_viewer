# Phase 25 통합 결과

완료일: 2026-12-06. 제품 범위는 [00-scope.md](00-scope.md), 최종 판정은 [90-review.md](90-review.md)다.

## 구현과 기존 검증

Data·SQL·Charts 탐색, 파일·쿼리·차트의 원본 연결, 다중 열 선택, 희소 차트와 상세 조회,
SQL 탭 인라인 이름, 큰 결과·선택, 원본 전체 탐색, 카드 조작과 Settings 개편을 반영했다.
각 변경의 진행·재실행 내역과 수치는 `docs/DEVELOPMENT_PLAN.md`에 보존한다.

- Settings 전까지 검증한 SQL 탐색·선택 EXE의 실제 1,000,257행·큰 선택·6종 차트·수명 검증은
  [이전 SQL 승격 기록](promotion-history/2026-11-16-sql-scale-ctrl-a.json)에 남겼다.
- Settings 통합은 전체 프런트엔드 실행979건 통과 후 실패한 Copy 진입 테스트를 수정·재실행했다.
  최종 Settings 단위 테스트50건, backend88건, 경로 DTO28건을 확인했다.
- Rust491건 통과·기존19건 ignored, 포맷·Clippy 통과. 전체 browser358건 통과·기존4건 skipped 후
  실패했던 계산 취소 항목은 변경 없이 세 viewport 재실행을 통과했다. 확인한 고유 runnable 항목은359건이다.
- 마지막 12px 간격 수정은 정적 검사와 세 viewport Settings 검사3건을 통과한 뒤 재빌드·승격했다.
  이 CSS 수정 직후 native 전체 검증을 반복하지 않았다는 당시 제한은 승격 기록에 보존한다.
- 실제 두 저장 폴더 열기는 [Settings 검토](settings/90-review.md)와
  [당시 승격 기록](promotion-history/2026-11-16-settings-folders.json)에서 확인한다.

## 마지막 OS 입력 검증

자동화의 실제 창 간 드래그 호출은 source window 밖 좌표를 허용하지 않아 입력 전에 거부됐다.
이를 앱 실패나 OS 입력 성공으로 처리하지 않았다. 이후 사용자가 정식 EXE에서 다음을 직접 확인했다.

- Data·SQL·Charts 각각에서 전용 CSV·Parquet 두 파일의 실제 드롭 성공
- 같은 파일 재드롭의 중복 방지와 Esc 취소의 드롭 표시 해제
- SQL `Query 1`의 `SELECT 'os-drop-preserve' AS marker;` 초안과 Charts의 `OS Drop Sheet` 이름 유지
- Open file의 실제 Windows 파일 선택 창으로 파일 열기 성공

Agent는 실제 앱의 native 접근성 트리에서 6개 고유 경로와 document 탭을 확인했다.
CSV 세 개는 각3행·첫 행 `1,alpha,10`, Parquet 세 개는 각5행·첫 행
`1,Alice,Seoul,1970-01-01,a@example.invalid`로 확인했다. 테스트 입력6개의 파일 해시는 변하지 않았다.
드롭 후 screenshot 요청은 도구에서 중단되어 새 이미지를 근거로 주장하지 않는다.
기존 성공 SQL 결과·설정된 카드의 보존, backend callback 횟수, 별도 native drag-out leave는
이 수동 확인에서 관찰했다고 주장하지 않는다. 기존 자동 회귀의 해당 범위는 별도 근거로 유지한다.

## 산출물

정식 EXE는 v0.25.0,62,542,848바이트이며 SHA-256은
`176B5037FED2F67F8C518BB66B10988B43F07426FA8A61643CEC650B14F3F07E`다.
이번 완료 처리에서 제품 코드·EXE를 변경하거나 테스트 전체를 재실행하지 않았다.
기존 환경 차단·자동화 실패는 과거 기록으로 남기고 사용자 수동 확인으로 해소한 범위를 구분했다.
현재 메타데이터는 [release-promotion.json](release-promotion.json)에 기록한다.
